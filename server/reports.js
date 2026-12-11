// Management reports and KPIs for a period at the current location: attendance (appointments and therapy sessions,
// per day), revenue, programme (package) sales and completion, pharmacy sales, outstanding invoices, therapist and
// room utilisation, and outcome summaries (how many patients improved on each scale).
import { requirePerm } from './permissions.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const round = (n, d = 2) => Math.round(Number(n || 0) * 10 ** d) / 10 ** d;
// Utilisation assumes an 8-hour working day, Monday to Saturday, less any whole days of leave or room closure.
const HOURS_PER_DAY = 8;
// Roles counted as clinicians when they wrote a clinical record (anyone booked with appointments counts too).
const CLINICIAN_ROLES = ['DOCTOR', 'AYURVEDA_PHYSICIAN', 'MODERN_MEDICAL_CONSULTANT', 'MEDICAL_DIRECTOR'];

/** Working days (Mon–Sat) in [from, to]. */
function workingDays(from, to) {
  let n = 0;
  for (let d = new Date(from + 'T12:00:00Z'); d <= new Date(to + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() !== 0) n++;
  return n;
}

export function registerReports({ app, pool, auth, audit }) {
  app.get('/api/reports/kpis', auth, requirePerm('reports.read'), async (req, res) => {
    const from = String(req.query.from || ''), to = String(req.query.to || '');
    if (!DATE.test(from) || !DATE.test(to) || to < from) return res.status(400).json({ error: 'Choose a valid period' });
    if ((new Date(to) - new Date(from)) / 864e5 > 366) return res.status(400).json({ error: 'Choose a period of at most a year' });
    const loc = req.auth.location_id;
    const p = [loc, from, to];
    const q = (sql, params = p) => pool.query(sql, params).then(r => r.rows);

    const [appts, sessions, days, revenue, programmes, progStatus, pharmacy, owed, therapists, rooms, outcomes, newPatients, clinicians, progByName] = await Promise.all([
      q(`SELECT status, count(*)::int AS n FROM appointments WHERE location_id=$1 AND appointment_at >= $2::date AND appointment_at < $3::date + 1 GROUP BY status`),
      q(`SELECT upper(COALESCE(status,'COMPLETED')) AS status, count(*)::int AS n, count(DISTINCT patient_id)::int AS patients
           FROM treatment_sessions WHERE location_id=$1 AND session_date BETWEEN $2 AND $3 GROUP BY 1`),
      q(`SELECT to_char(d,'YYYY-MM-DD') AS date,
                (SELECT count(*)::int FROM appointments a WHERE a.location_id=$1 AND a.appointment_at >= d AND a.appointment_at < d + interval '1 day' AND a.status NOT IN ('CANCELLED','NO_SHOW')) AS appointments,
                (SELECT count(*)::int FROM treatment_sessions s WHERE s.location_id=$1 AND s.session_date=d::date AND upper(COALESCE(s.status,'COMPLETED'))='COMPLETED') AS sessions,
                (SELECT count(DISTINCT x.patient_id)::int FROM (
                   SELECT patient_id FROM appointments a WHERE a.location_id=$1 AND a.appointment_at >= d AND a.appointment_at < d + interval '1 day' AND a.status IN ('CHECKED_IN','IN_CONSULTATION','COMPLETED')
                   UNION SELECT patient_id FROM treatment_sessions s WHERE s.location_id=$1 AND s.session_date=d::date AND upper(COALESCE(s.status,'COMPLETED'))='COMPLETED') x) AS patients
           FROM generate_series($2::date, $3::date, interval '1 day') d ORDER BY d`),
      q(`SELECT (SELECT COALESCE(sum(total),0)::float FROM billing_accounts WHERE location_id=$1 AND status<>'VOID' AND account_date BETWEEN $2 AND $3) AS invoiced,
                (SELECT COALESCE(sum(CASE WHEN kind='PAYMENT' THEN amount ELSE -amount END),0)::float FROM receipts WHERE location_id=$1 AND received_at >= $2::date AND received_at < $3::date + 1) AS received`),
      q(`SELECT pr.name, count(*)::int AS sold, COALESCE(sum(e.price),0)::float AS revenue
           FROM patient_programmes e JOIN programmes pr ON pr.programme_id=e.programme_id
          WHERE e.location_id=$1 AND e.status<>'CANCELLED' AND e.start_date BETWEEN $2 AND $3 GROUP BY pr.name ORDER BY 2 DESC, 1`),
      // Programmes running in the period: their status and how many of their sessions were attended.
      q(`SELECT count(*)::int AS enrolments, count(*) FILTER (WHERE e.status='COMPLETED')::int AS completed, count(*) FILTER (WHERE e.status='CANCELLED')::int AS cancelled, count(*) FILTER (WHERE e.status='STOPPED')::int AS stopped,
                count(*) FILTER (WHERE e.status='ACTIVE')::int AS active,
                COALESCE(sum(s.done),0)::int AS sessions_done, COALESCE(sum(s.missed),0)::int AS sessions_missed, COALESCE(sum(s.total),0)::int AS sessions_total
           FROM patient_programmes e LEFT JOIN LATERAL (
             SELECT count(*) FILTER (WHERE upper(status)='COMPLETED') AS done, count(*) FILTER (WHERE upper(status)='MISSED') AS missed,
                    count(*) FILTER (WHERE upper(status)<>'CANCELLED') AS total FROM treatment_sessions WHERE enrolment_id=e.enrolment_id) s ON true
          WHERE e.location_id=$1 AND e.start_date <= $3 AND e.end_date >= $2`),
      // Medicines dispensed in the period, valued at the stock's selling price, and pharmacy lines invoiced.
      q(`SELECT (SELECT count(DISTINCT di.prescription_id)::int FROM dispensing_items di JOIN pharmacy_stock ps ON ps.stock_id=di.stock_id WHERE ps.location_id=$1 AND di.created_at >= $2::date AND di.created_at < $3::date + 1) AS prescriptions,
                (SELECT COALESCE(sum(di.quantity),0)::float FROM dispensing_items di JOIN pharmacy_stock ps ON ps.stock_id=di.stock_id WHERE ps.location_id=$1 AND di.created_at >= $2::date AND di.created_at < $3::date + 1) AS units,
                (SELECT COALESCE(sum(di.quantity * COALESCE(ps.sale_price,0)),0)::float FROM dispensing_items di JOIN pharmacy_stock ps ON ps.stock_id=di.stock_id
                  WHERE ps.location_id=$1 AND di.created_at >= $2::date AND di.created_at < $3::date + 1) AS value,
                (SELECT COALESCE(sum(bi.amount + COALESCE(bi.vat_amount,0)),0)::float FROM billing_items bi JOIN billing_accounts ba ON ba.id=bi.account_id
                  WHERE ba.location_id=$1 AND ba.status<>'VOID' AND ba.account_date BETWEEN $2 AND $3 AND bi.category='Pharmacy') AS invoiced`),
      q(`SELECT count(*)::int AS invoices, COALESCE(sum(ba.total - COALESCE(x.net,0)),0)::float AS owed,
                count(*) FILTER (WHERE ba.due_date < CURRENT_DATE)::int AS overdue
           FROM billing_accounts ba LEFT JOIN LATERAL (SELECT sum(CASE WHEN kind='PAYMENT' THEN amount ELSE -amount END) AS net FROM receipts WHERE account_id=ba.id) x ON true
          WHERE ba.location_id=$1 AND ba.status='OPEN'`, [loc]),
      q(`SELECT u.user_id, u.display_name AS name,
                count(*) FILTER (WHERE upper(s.status)='COMPLETED')::int AS done, count(*) FILTER (WHERE upper(s.status)='MISSED')::int AS missed,
                COALESCE(sum(EXTRACT(EPOCH FROM (s.end_time - s.start_time))/3600) FILTER (WHERE upper(s.status) IN ('COMPLETED','PLANNED') AND s.end_time > s.start_time),0)::float AS hours,
                -- Completed sessions by session type (no type = Other), and physiotherapy pain before → after.
                count(*) FILTER (WHERE upper(s.status)='COMPLETED' AND s.session_type='PANCHAKARMA')::int AS panchakarma,
                count(*) FILTER (WHERE upper(s.status)='COMPLETED' AND s.session_type='YOGA')::int AS yoga,
                count(*) FILTER (WHERE upper(s.status)='COMPLETED' AND s.session_type='PHYSIOTHERAPY')::int AS physio,
                count(*) FILTER (WHERE upper(s.status)='COMPLETED' AND COALESCE(s.session_type,'OTHER')='OTHER')::int AS other,
                avg((s.details->>'painBefore')::numeric) FILTER (WHERE upper(s.status)='COMPLETED' AND s.session_type='PHYSIOTHERAPY' AND s.details ? 'painBefore' AND s.details ? 'painAfter')::float AS pain_before,
                avg((s.details->>'painAfter')::numeric) FILTER (WHERE upper(s.status)='COMPLETED' AND s.session_type='PHYSIOTHERAPY' AND s.details ? 'painBefore' AND s.details ? 'painAfter')::float AS pain_after,
                count(*) FILTER (WHERE upper(s.status)='COMPLETED' AND s.session_type='PHYSIOTHERAPY' AND s.details ? 'painBefore' AND s.details ? 'painAfter')::int AS pain_sessions,
                (SELECT count(*)::int FROM resource_blocks b WHERE b.user_id=u.user_id AND b.start_time IS NULL AND b.block_date BETWEEN $2 AND $3 AND extract(dow FROM b.block_date)<>0) AS leave_days
           FROM treatment_sessions s JOIN users u ON u.user_id=s.therapist_id
          WHERE s.location_id=$1 AND s.session_date BETWEEN $2 AND $3 AND upper(s.status)<>'CANCELLED' GROUP BY u.user_id, u.display_name ORDER BY hours DESC`),
      q(`SELECT r.room_id, r.name, count(s.id) FILTER (WHERE upper(s.status)='COMPLETED')::int AS done,
                COALESCE(sum(EXTRACT(EPOCH FROM (s.end_time - s.start_time))/3600) FILTER (WHERE upper(s.status) IN ('COMPLETED','PLANNED') AND s.end_time > s.start_time),0)::float AS hours,
                (SELECT count(*)::int FROM resource_blocks b WHERE b.room_id=r.room_id AND b.start_time IS NULL AND b.block_date BETWEEN $2 AND $3 AND extract(dow FROM b.block_date)<>0) AS closed_days
           FROM treatment_rooms r LEFT JOIN treatment_sessions s ON s.room_id=r.room_id AND s.session_date BETWEEN $2 AND $3 AND upper(s.status)<>'CANCELLED'
          WHERE r.location_id=$1 AND r.active GROUP BY r.room_id, r.name, r.sort_order ORDER BY r.sort_order, r.name`),
      // For each scale: patients with a baseline (first score) and a later score in the period; did they improve?
      q(`WITH sc AS (
             SELECT o.patient_id, o.scale_id, o.score::float AS score, o.assessment_date, o.created_at,
                    row_number() OVER (PARTITION BY o.patient_id, o.scale_id ORDER BY (o.timepoint='BASELINE') DESC, o.assessment_date, o.created_at) AS first_rank,
                    row_number() OVER (PARTITION BY o.patient_id, o.scale_id ORDER BY o.assessment_date DESC, o.created_at DESC) AS last_rank
               FROM outcomes o JOIN patients pt ON pt.patient_id=o.patient_id
              WHERE o.scale_id IS NOT NULL AND o.score IS NOT NULL AND pt.location_id=$1 AND o.assessment_date <= $3),
           pairs AS (
             SELECT b.patient_id, b.scale_id, b.score AS baseline, l.score AS latest FROM sc b JOIN sc l ON l.patient_id=b.patient_id AND l.scale_id=b.scale_id
              WHERE b.first_rank=1 AND l.last_rank=1 AND l.assessment_date BETWEEN $2 AND $3 AND (l.assessment_date > b.assessment_date OR l.created_at > b.created_at))
         SELECT s.name, s.unit, s.higher_is_better, count(*)::int AS patients, round(avg(latest - baseline)::numeric, 2)::float AS avg_change,
                count(*) FILTER (WHERE s.higher_is_better IS NOT NULL AND ((latest > baseline) = s.higher_is_better) AND latest <> baseline)::int AS improved,
                count(*) FILTER (WHERE latest = baseline)::int AS unchanged,
                count(*) FILTER (WHERE s.higher_is_better IS NOT NULL AND ((latest > baseline) <> s.higher_is_better) AND latest <> baseline)::int AS worse
           FROM pairs JOIN assessment_scales s ON s.scale_id=pairs.scale_id GROUP BY s.scale_id, s.name, s.unit, s.higher_is_better, s.sort_order ORDER BY s.sort_order, s.name`),
      q(`SELECT count(*)::int AS n FROM patients WHERE location_id=$1 AND registered_at >= $2::date AND registered_at < $3::date + 1`),
      // Clinicians: everyone with appointments here in the period, and doctors who wrote assessments, exams or
      // prescriptions for this location's patients. Available hours come from the doctor's weekly hours (online
      // booking set-up) when they have them, else HOURS_PER_DAY on Mon–Sat; all-day leave is left out either way.
      q(`WITH docs AS (
             SELECT provider_user AS user_id FROM appointments
              WHERE location_id=$1 AND provider_user IS NOT NULL AND appointment_at >= $2::date AND appointment_at < $3::date + 1
             UNION
             SELECT cr.authored_by FROM clinical_records cr JOIN patients pt ON pt.patient_id=cr.patient_id
              WHERE pt.location_id=$1 AND cr.created_at >= $2::date AND cr.created_at < $3::date + 1
                AND cr.section IN ('INTEGRATED_CLINICAL_ASSESSMENT','INITIAL_EXAM','AYURVEDA_ASSESSMENT','TREATMENT_PLAN')
                AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.role_id=ur.role_id WHERE ur.user_id=cr.authored_by AND r.name = ANY($4))
             UNION
             SELECT rx.prescriber_user FROM prescriptions rx JOIN patients pt ON pt.patient_id=rx.patient_id
              WHERE pt.location_id=$1 AND rx.prescriber_user IS NOT NULL AND rx.prescribed_at >= $2::date AND rx.prescribed_at < $3::date + 1)
         SELECT u.user_id, u.display_name AS name,
                a.total, a.attended, a.no_show, a.cancelled, a.scheduled, a.hours,
                c.assessments, c.exams, c.ayurveda, c.plans, rx.prescriptions,
                av.has_hours, av.scheduled_hours, av.work_days
           FROM docs JOIN users u ON u.user_id=docs.user_id
           CROSS JOIN LATERAL (
             SELECT count(*) FILTER (WHERE status<>'CANCELLED')::int AS total,
                    count(*) FILTER (WHERE status IN ('COMPLETED','CHECKED_IN','IN_CONSULTATION'))::int AS attended,
                    count(*) FILTER (WHERE status='NO_SHOW')::int AS no_show,
                    count(*) FILTER (WHERE status='CANCELLED')::int AS cancelled,
                    count(*) FILTER (WHERE status='SCHEDULED')::int AS scheduled,
                    COALESCE(sum(duration_minutes) FILTER (WHERE status NOT IN ('CANCELLED','NO_SHOW')), 0)::float / 60 AS hours
               FROM appointments WHERE provider_user=u.user_id AND location_id=$1 AND appointment_at >= $2::date AND appointment_at < $3::date + 1) a
           CROSS JOIN LATERAL (
             SELECT count(*) FILTER (WHERE cr.section='INTEGRATED_CLINICAL_ASSESSMENT')::int AS assessments,
                    count(*) FILTER (WHERE cr.section='INITIAL_EXAM')::int AS exams,
                    count(*) FILTER (WHERE cr.section='AYURVEDA_ASSESSMENT')::int AS ayurveda,
                    count(*) FILTER (WHERE cr.section='TREATMENT_PLAN')::int AS plans
               FROM clinical_records cr JOIN patients pt ON pt.patient_id=cr.patient_id
              WHERE cr.authored_by=u.user_id AND pt.location_id=$1 AND cr.created_at >= $2::date AND cr.created_at < $3::date + 1) c
           CROSS JOIN LATERAL (
             SELECT count(*)::int AS prescriptions FROM prescriptions rx JOIN patients pt ON pt.patient_id=rx.patient_id
              WHERE rx.prescriber_user=u.user_id AND pt.location_id=$1 AND rx.status<>'CANCELLED' AND rx.prescribed_at >= $2::date AND rx.prescribed_at < $3::date + 1) rx
           CROSS JOIN LATERAL (
             SELECT EXISTS (SELECT 1 FROM doctor_hours WHERE doctor_id=u.user_id) AS has_hours,
                    COALESCE(sum(EXTRACT(EPOCH FROM (h.ends - h.starts)) / 3600 * CASE WHEN h.is_break THEN -1 ELSE 1 END), 0)::float AS scheduled_hours,
                    count(DISTINCT d) FILTER (WHERE extract(dow FROM d) <> 0)::int AS work_days
               FROM generate_series($2::date, $3::date, interval '1 day') d
               LEFT JOIN doctor_hours h ON h.doctor_id=u.user_id AND h.weekday=extract(dow FROM d)
              WHERE NOT EXISTS (SELECT 1 FROM resource_blocks b WHERE b.user_id=u.user_id AND b.start_time IS NULL AND b.block_date=d::date)) av
          ORDER BY a.total DESC, c.assessments DESC, u.display_name`, [...p, CLINICIAN_ROLES]),
      // The same programme figures as above, for each programme (by the name the patient was enrolled under).
      q(`SELECT e.name, count(*)::int AS enrolments, count(*) FILTER (WHERE e.status='COMPLETED')::int AS completed,
                count(*) FILTER (WHERE e.status='STOPPED')::int AS stopped, count(*) FILTER (WHERE e.status='CANCELLED')::int AS cancelled,
                count(*) FILTER (WHERE e.status='ACTIVE')::int AS active,
                COALESCE(sum(s.done),0)::int AS sessions_done, COALESCE(sum(s.missed),0)::int AS sessions_missed, COALESCE(sum(s.total),0)::int AS sessions_total
           FROM patient_programmes e LEFT JOIN LATERAL (
             SELECT count(*) FILTER (WHERE upper(status)='COMPLETED') AS done, count(*) FILTER (WHERE upper(status)='MISSED') AS missed,
                    count(*) FILTER (WHERE upper(status)<>'CANCELLED') AS total FROM treatment_sessions WHERE enrolment_id=e.enrolment_id) s ON true
          WHERE e.location_id=$1 AND e.start_date <= $3 AND e.end_date >= $2
          GROUP BY e.name ORDER BY count(*) DESC, e.name`),
    ]);

    const count = (rows, status) => rows.find(r => r.status === status)?.n ?? 0;
    const apptTotal = appts.reduce((n, r) => n + r.n, 0);
    const attended = count(appts, 'COMPLETED') + count(appts, 'CHECKED_IN') + count(appts, 'IN_CONSULTATION');
    const noShow = count(appts, 'NO_SHOW');
    const wd = workingDays(from, to);
    const util = (hours, offDays) => {
      const available = Math.max(0, wd - offDays) * HOURS_PER_DAY;
      return available ? round((hours / available) * 100, 1) : null;
    };
    const ps = progStatus[0];
    const summary = {
      from, to, workingDays: wd, hoursPerDay: HOURS_PER_DAY,
      appointments: { total: apptTotal, attended, noShow, cancelled: count(appts, 'CANCELLED'), scheduled: count(appts, 'SCHEDULED'),
        attendanceRate: attended + noShow ? round((attended / (attended + noShow)) * 100, 1) : null },
      sessions: { completed: count(sessions, 'COMPLETED'), missed: count(sessions, 'MISSED'), planned: count(sessions, 'PLANNED'), cancelled: count(sessions, 'CANCELLED'),
        patients: sessions.find(r => r.status === 'COMPLETED')?.patients ?? 0 },
      newPatients: newPatients[0].n,
      days,
      revenue: { invoiced: round(revenue[0].invoiced), received: round(revenue[0].received) },
      programmes: { sales: programmes, sold: programmes.reduce((n, r) => n + r.sold, 0), revenue: round(programmes.reduce((n, r) => n + r.revenue, 0)),
        running: ps.enrolments, completed: ps.completed, cancelled: ps.cancelled, stopped: ps.stopped, active: ps.active,
        sessionsDone: ps.sessions_done, sessionsMissed: ps.sessions_missed, sessionsTotal: ps.sessions_total,
        attendanceRate: ps.sessions_done + ps.sessions_missed ? round((ps.sessions_done / (ps.sessions_done + ps.sessions_missed)) * 100, 1) : null,
        // Completion: of the enrolments that have ended (completed or stopped by the doctor), how many were completed.
        byProgramme: progByName.map(r => ({ ...r,
          completionRate: r.completed + r.stopped ? round((r.completed / (r.completed + r.stopped)) * 100, 1) : null,
          attendanceRate: r.sessions_done + r.sessions_missed ? round((r.sessions_done / (r.sessions_done + r.sessions_missed)) * 100, 1) : null })) },
      pharmacy: { ...pharmacy[0], value: round(pharmacy[0].value), invoiced: round(pharmacy[0].invoiced) },
      outstanding: { ...owed[0], owed: round(owed[0].owed) },
      therapists: therapists.map(t => ({ ...t, hours: round(t.hours, 1), utilisation: util(t.hours, t.leave_days),
        pain_before: t.pain_before === null ? null : round(t.pain_before, 1), pain_after: t.pain_after === null ? null : round(t.pain_after, 1) })),
      rooms: rooms.map(r => ({ ...r, hours: round(r.hours, 1), utilisation: util(r.hours, r.closed_days) })),
      clinicians: clinicians.map(({ has_hours: hasHours, scheduled_hours: sched, work_days: days, ...c }) => {
        const available = hasHours ? sched : days * HOURS_PER_DAY;
        return { ...c, hours: round(c.hours, 1), available: round(available, 1), availableFrom: hasHours ? 'weekly hours' : 'standard',
          utilisation: available > 0 ? round((c.hours / available) * 100, 1) : null,
          attendanceRate: c.attended + c.no_show ? round((c.attended / (c.attended + c.no_show)) * 100, 1) : null };
      }),
      outcomes,
    };
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_REPORTS', tableName: 'reports', req, details: { from, to } });
    res.json(summary);
  });
}
