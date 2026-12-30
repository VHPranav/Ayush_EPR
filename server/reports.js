// Management reports and KPIs for a period at the current location: attendance (appointments and therapy sessions,
// per day), revenue, programme (package) sales and completion, pharmacy sales, outstanding invoices, therapist and
// room utilisation, and outcome summaries (how many patients improved on each scale).
import { requirePerm } from './permissions.js';
import { userLocations } from './locations.js';
import { transactional } from './transaction.js';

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

// For each patient and scale: the baseline (a BASELINE score, else the first score) and the latest score in the
// period ($2..$3), for this location's patients ($1). On the same day a score "after a session" counts as later
// than the one "before" it (they are saved together). A patient needs two different scores to be counted.
const OUTCOME_PAIRS = `sc AS (
             SELECT o.id, o.patient_id, o.scale_id, o.score::float AS score, o.assessment_date, o.created_at,
                    row_number() OVER (PARTITION BY o.patient_id, o.scale_id
                      ORDER BY (o.timepoint='BASELINE') DESC, o.assessment_date, (o.timepoint='AFTER'), o.created_at, o.id) AS first_rank,
                    row_number() OVER (PARTITION BY o.patient_id, o.scale_id
                      ORDER BY o.assessment_date DESC, (o.timepoint='AFTER') DESC, o.created_at DESC, o.id DESC) AS last_rank
               FROM outcomes o JOIN patients pt ON pt.patient_id=o.patient_id
              WHERE o.scale_id IS NOT NULL AND o.score IS NOT NULL AND pt.location_id=$1 AND o.assessment_date <= $3),
           pairs AS (
             SELECT b.patient_id, b.scale_id, b.score AS baseline, l.score AS latest, b.assessment_date AS baseline_date, l.assessment_date AS latest_date
               FROM sc b JOIN sc l ON l.patient_id=b.patient_id AND l.scale_id=b.scale_id
              WHERE b.first_rank=1 AND l.last_rank=1 AND l.assessment_date BETWEEN $2 AND $3 AND l.id <> b.id)`;
// Counts per group of pairs: improved / unchanged / worse (by the scale's direction) and averages.
// A change only counts as improved / worse when it is at least the scale's meaningful change ($4: jsonb of
// scale_id -> points, set under KPI targets); smaller changes count as unchanged. Without one, any change counts.
const GAIN = `(CASE WHEN s.higher_is_better THEN latest - baseline ELSE baseline - latest END)`;
const MCID = `GREATEST(COALESCE(($4::jsonb->>s.scale_id::text)::float, 0), 0.000001)`;
const OUTCOME_COUNTS = `count(*)::int AS patients,
                round(avg(baseline)::numeric, 2)::float AS avg_baseline, round(avg(latest)::numeric, 2)::float AS avg_latest,
                round(avg(latest - baseline)::numeric, 2)::float AS avg_change,
                count(*) FILTER (WHERE s.higher_is_better IS NOT NULL AND ${GAIN} >= ${MCID})::int AS improved,
                count(*) FILTER (WHERE CASE WHEN s.higher_is_better IS NULL THEN latest = baseline ELSE abs(${GAIN}) < ${MCID} END)::int AS unchanged,
                count(*) FILTER (WHERE s.higher_is_better IS NOT NULL AND -${GAIN} >= ${MCID})::int AS worse`;

// KPIs the clinic can switch on and give a target (KPI targets page). "unit" is how the value is shown; "better"
// says whether a value at or above the target (higher) or at or below it (lower) meets it.
export const KPI_CATALOGUE = [
  { id: 'appointmentAttendance', label: 'Appointment attendance', unit: '%', better: 'higher', target: 90 },
  { id: 'noShowRate', label: 'No-show rate', unit: '%', better: 'lower', target: 10 },
  { id: 'clinicianUtilisation', label: 'Clinician utilisation (average)', unit: '%', better: 'higher', target: 60 },
  { id: 'therapistUtilisation', label: 'Therapist utilisation (average)', unit: '%', better: 'higher', target: 60 },
  { id: 'roomUtilisation', label: 'Room utilisation (average)', unit: '%', better: 'higher', target: 50 },
  { id: 'programmeCompletion', label: 'Programme completion', unit: '%', better: 'higher', target: 80 },
  { id: 'programmeAttendance', label: 'Programme session attendance', unit: '%', better: 'higher', target: 90 },
  { id: 'patientsImproved', label: 'Patients improved (all scales)', unit: '%', better: 'higher', target: 70 },
  { id: 'newPatients', label: 'New patients', unit: 'patients', better: 'higher', target: 20 },
  { id: 'revenueReceived', label: 'Received (net of refunds)', unit: '€', better: 'higher', target: null },
];
const KPI_IDS = KPI_CATALOGUE.map(k => k.id);

/** The saved KPI settings merged over the defaults: { kpis: { id: { enabled, target } }, meaningfulChange: { scale_id: points } }. */
export async function kpiSettings(db) {
  const saved = (await db.query("SELECT value FROM app_settings WHERE key='kpi_targets'")).rows[0]?.value ?? {};
  const kpis = {};
  for (const k of KPI_CATALOGUE) {
    const s = saved.kpis?.[k.id] ?? {};
    kpis[k.id] = { enabled: s.enabled ?? k.target !== null, target: s.target === undefined ? k.target : s.target };
  }
  return { kpis, meaningfulChange: saved.meaningfulChange ?? {} };
}
const withRate = r => ({ ...r, improvedRate: r.higher_is_better === null || !r.patients ? null : round((r.improved / r.patients) * 100, 1) });

/** Every KPI's actual value for a report (null when there is no data), whether or not it is switched on. */
function kpiActuals(d, workingDayCount) {
  const ratio = (a, b) => (b > 0 ? round((a / b) * 100, 1) : null);
  const sum = (rows, k) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const staffAvailable = rows => rows.reduce((n, r) => n + Math.max(0, workingDayCount - (r.leave_days ?? r.closed_days ?? 0)) * HOURS_PER_DAY, 0);
  const booked = d.clinicians.filter(c => c.total > 0);
  const directional = d.outcomes.filter(o => o.higher_is_better !== null);
  return {
    appointmentAttendance: d.appointments.attendanceRate,
    noShowRate: ratio(d.appointments.noShow, d.appointments.attended + d.appointments.noShow),
    clinicianUtilisation: ratio(sum(booked, 'hours'), sum(booked, 'available')),
    therapistUtilisation: ratio(sum(d.therapists, 'hours'), staffAvailable(d.therapists)),
    roomUtilisation: ratio(sum(d.rooms, 'hours'), staffAvailable(d.rooms)),
    programmeCompletion: ratio(d.programmes.completed, d.programmes.completed + (d.programmes.stopped ?? 0)),
    programmeAttendance: d.programmes.attendanceRate,
    patientsImproved: ratio(sum(directional, 'improved'), sum(directional, 'patients')),
    newPatients: d.newPatients,
    revenueReceived: d.revenue.received,
  };
}

/**
 * What each KPI was worked out from (T-14), so a figure from very little data can be told apart:
 * { text: "18 of 22 appointments", n: the count it rests on }.
 */
function kpiBasis(d, workingDayCount) {
  const sum = (rows, k) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const h = v => `${round(v, 1)} h`;
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const staffAvailable = rows => rows.reduce((n, r) => n + Math.max(0, workingDayCount - (r.leave_days ?? r.closed_days ?? 0)) * HOURS_PER_DAY, 0);
  const booked = d.clinicians.filter(c => c.total > 0);
  const directional = d.outcomes.filter(o => o.higher_is_better !== null);
  const seen = d.appointments.attended + d.appointments.noShow;
  const ended = d.programmes.completed + (d.programmes.stopped ?? 0);
  const given = d.programmes.sessionsDone + d.programmes.sessionsMissed;
  const onScales = sum(directional, 'patients');
  return {
    appointmentAttendance: { text: `${d.appointments.attended} of ${plural(seen, 'appointment')} due`, n: seen },
    noShowRate: { text: `${d.appointments.noShow} of ${plural(seen, 'appointment')} due`, n: seen },
    clinicianUtilisation: { text: `${plural(booked.length, 'clinician')} · ${h(sum(booked, 'hours'))} of ${h(sum(booked, 'available'))}`, n: booked.length },
    therapistUtilisation: { text: `${plural(d.therapists.length, 'therapist')} · ${h(sum(d.therapists, 'hours'))} of ${h(staffAvailable(d.therapists))}`, n: d.therapists.length },
    roomUtilisation: { text: `${plural(d.rooms.length, 'room')} · ${h(sum(d.rooms, 'hours'))} of ${h(staffAvailable(d.rooms))}`, n: d.rooms.length },
    programmeCompletion: { text: `${d.programmes.completed} of ${plural(ended, 'ended programme')}`, n: ended },
    programmeAttendance: { text: `${d.programmes.sessionsDone} of ${plural(given, 'session')} due`, n: given },
    patientsImproved: { text: `${sum(directional, 'improved')} of ${plural(onScales, 'patient')} with a before and after score`, n: onScales },
    newPatients: { text: 'patients registered in the period', n: null },
    revenueReceived: { text: 'payments less refunds', n: null },
  };
}
/** Below this many cases a percentage is marked as a small sample. */
export const SMALL_SAMPLE = 5;

/** The switched-on KPIs for a report: actual value, target and whether it is met (null when there is no data). */
function kpiResults(d, settings, workingDayCount) {
  const actual = kpiActuals(d, workingDayCount);
  const basis = kpiBasis(d, workingDayCount);
  return KPI_CATALOGUE.filter(k => settings.kpis[k.id]?.enabled && settings.kpis[k.id].target !== null).map(k => {
    const target = settings.kpis[k.id].target, value = actual[k.id] ?? null;
    const b = basis[k.id];
    return { id: k.id, label: k.label, unit: k.unit, better: k.better, target, actual: value,
      met: value === null ? null : k.better === 'higher' ? value >= target : value <= target,
      basis: b.text, sample: b.n, smallSample: value !== null && b.n !== null && b.n < SMALL_SAMPLE };
  });
}

/** The period from ?from&to, or an error message. */
function readPeriod(query) {
  const from = String(query.from || ''), to = String(query.to || '');
  if (!DATE.test(from) || !DATE.test(to) || to < from) return { error: 'Choose a valid period' };
  if ((new Date(to) - new Date(from)) / 864e5 > 366) return { error: 'Choose a period of at most a year' };
  return { from, to };
}

/** The full report of one location for a period, with its KPI results. */
async function buildReport(pool, loc, from, to, settings) {
    const p = [loc, from, to];
    const q = (sql, params = p) => pool.query(sql, params).then(r => r.rows);
    const thresholds = JSON.stringify(settings.meaningfulChange);

    const [appts, sessions, days, revenue, programmes, progStatus, pharmacy, owed, therapists, rooms, outcomes, newPatients, clinicians, progByName, neuro] = await Promise.all([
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
      q(`SELECT (SELECT count(DISTINCT di.prescription_id)::int FROM dispensing_items di LEFT JOIN pharmacy_stock ps ON ps.stock_id=di.stock_id WHERE COALESCE(ps.location_id,di.location_id)=$1 AND di.created_at >= $2::date AND di.created_at < $3::date + 1) AS prescriptions,
                (SELECT COALESCE(sum(di.quantity),0)::float FROM dispensing_items di LEFT JOIN pharmacy_stock ps ON ps.stock_id=di.stock_id WHERE COALESCE(ps.location_id,di.location_id)=$1 AND di.created_at >= $2::date AND di.created_at < $3::date + 1) AS units,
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
                count(*) FILTER (WHERE upper(s.status)='COMPLETED' AND s.session_type='SPEECH_THERAPY')::int AS speech,
                count(*) FILTER (WHERE upper(s.status)='COMPLETED' AND s.session_type='NEURO_REHAB')::int AS neuro,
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
      q(`WITH ${OUTCOME_PAIRS}
         SELECT s.scale_id, s.name, s.unit, s.higher_is_better, ${OUTCOME_COUNTS}
           FROM pairs JOIN assessment_scales s ON s.scale_id=pairs.scale_id GROUP BY s.scale_id, s.name, s.unit, s.higher_is_better, s.sort_order ORDER BY s.sort_order, s.name`, [...p, thresholds]),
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
              WHERE pt.location_id=$1 AND rx.prescriber_user IS NOT NULL AND rx.prescribed_at >= $2::date AND rx.prescribed_at < $3::date + 1
                -- T-14: a prescription alone counts only for clinical roles (an administrator who wrote one is not a clinician).
                AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.role_id=ur.role_id WHERE ur.user_id=rx.prescriber_user AND r.name = ANY($4)))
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
      // Neuro-rehabilitation: patients with two or more completed sessions in the period that record an assistance
      // level; their first and last level compared (Independent best … Dependent worst).
      q(`WITH lv AS (
             SELECT s.patient_id, s.session_date, s.start_time, s.created_at,
                    array_position(ARRAY['Independent','Supervision','Minimal assistance','Moderate assistance','Maximal assistance','Dependent'], s.details->>'assistance') AS level
               FROM treatment_sessions s
              WHERE s.location_id=$1 AND s.session_date BETWEEN $2 AND $3 AND upper(s.status)='COMPLETED'
                AND s.session_type='NEURO_REHAB' AND s.details ? 'assistance'),
           fl AS (
             SELECT patient_id,
                    (array_agg(level ORDER BY session_date, start_time NULLS FIRST, created_at))[1] AS first_level,
                    (array_agg(level ORDER BY session_date DESC, start_time DESC NULLS LAST, created_at DESC))[1] AS last_level
               FROM lv WHERE level IS NOT NULL GROUP BY patient_id HAVING count(*) >= 2)
         SELECT count(*)::int AS patients, count(*) FILTER (WHERE last_level < first_level)::int AS improved,
                count(*) FILTER (WHERE last_level = first_level)::int AS same, count(*) FILTER (WHERE last_level > first_level)::int AS worse
           FROM fl`),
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
      outcomes: outcomes.map(withRate),
      neuroRehab: neuro[0] ?? { patients: 0, improved: 0, same: 0, worse: 0 },
    };
    summary.kpis = kpiResults(summary, settings, wd);
    summary.actuals = kpiActuals(summary, wd);
    return summary;
}

export function registerReports({ app, pool, auth, audit }) {
  app.get('/api/reports/kpis', auth, requirePerm('reports.read'), async (req, res) => {
    const { error, from, to } = readPeriod(req.query);
    if (error) return res.status(400).json({ error });
    const summary = await buildReport(pool, req.auth.location_id, from, to, await kpiSettings(pool));
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_REPORTS', tableName: 'reports', req, details: { from, to } });
    res.json(summary);
  });

  // GET /api/reports/locations?from&to: the key figures of every location the user works at, side by side.
  // A Super Administrator sees every open location; others only the ones assigned to them.
  app.get('/api/reports/locations', auth, requirePerm('reports.read'), async (req, res) => {
    const { error, from, to } = readPeriod(req.query);
    if (error) return res.status(400).json({ error });
    const locations = await userLocations(pool, req.auth.user_id, req.auth.roles);
    const settings = await kpiSettings(pool);
    const rows = [];
    // One location at a time: each report runs a dozen queries, so this keeps the pool free for other requests.
    for (const l of locations) {
      const r = await buildReport(pool, l.id, from, to, settings);
      const hours = list => round(list.reduce((n, x) => n + (Number(x.hours) || 0), 0), 1);
      rows.push({
        id: l.id, name: l.name, code: l.code, current: l.id === req.auth.location_id,
        appointments: r.appointments, sessions: r.sessions, newPatients: r.newPatients, revenue: r.revenue,
        outstanding: r.outstanding,
        programmes: { running: r.programmes.running, completed: r.programmes.completed, stopped: r.programmes.stopped,
          attendanceRate: r.programmes.attendanceRate, completionRate: r.actuals.programmeCompletion },
        // Utilisation as on the KPI tiles: hours booked against hours available, over all staff (or rooms) of the location.
        noShowRate: r.actuals.noShowRate, patientsImproved: r.actuals.patientsImproved,
        clinicians: { hours: hours(r.clinicians.filter(c => c.total > 0)), utilisation: r.actuals.clinicianUtilisation },
        therapists: { hours: hours(r.therapists), utilisation: r.actuals.therapistUtilisation },
        rooms: { hours: hours(r.rooms), utilisation: r.actuals.roomUtilisation },
        kpis: r.kpis,
        kpisMet: r.kpis.filter(k => k.met === true).length, kpisWithData: r.kpis.filter(k => k.met !== null).length,
      });
    }
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_LOCATION_REPORTS', tableName: 'reports', req, details: { from, to, locations: rows.length } });
    res.json({ from, to, locations: rows });
  });

  // KPI targets and the meaningful change of each outcome scale.
  app.get('/api/reports/kpi-settings', auth, requirePerm('reports.read'), async (req, res) => {
    const settings = await kpiSettings(pool);
    const scales = (await pool.query('SELECT scale_id, name, unit, min_score, max_score, higher_is_better FROM assessment_scales WHERE active ORDER BY sort_order, name')).rows;
    res.json({ catalogue: KPI_CATALOGUE, ...settings, scales });
  });

  app.put('/api/reports/kpi-settings', auth, requirePerm('reports.manage'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!b.kpis || typeof b.kpis !== 'object' || Array.isArray(b.kpis)) return res.status(400).json({ error: 'KPI settings are not valid' });
    const kpis = {};
    for (const [id, v] of Object.entries(b.kpis)) {
      if (!KPI_IDS.includes(id) || !v || typeof v !== 'object') return res.status(400).json({ error: 'Unknown KPI' });
      const target = v.target === null || v.target === '' || v.target === undefined ? null : Number(v.target);
      if (target !== null && (!Number.isFinite(target) || target < 0)) return res.status(400).json({ error: 'A target must be a number of 0 or more' });
      const kpi = KPI_CATALOGUE.find(k => k.id === id);
      if (kpi.unit === '%' && target !== null && target > 100) return res.status(400).json({ error: `${kpi.label}: a percentage target cannot be above 100` });
      if (v.enabled && target === null) return res.status(400).json({ error: `${kpi.label}: give a target to show it` });
      kpis[id] = { enabled: !!v.enabled, target };
    }
    const meaningfulChange = {};
    const scales = new Map((await c.query('SELECT scale_id, name, min_score, max_score FROM assessment_scales')).rows.map(r => [r.scale_id, r]));
    for (const [id, v] of Object.entries(b.meaningfulChange ?? {})) {
      if (v === null || v === '') continue;
      const sc = scales.get(id);
      const n = Number(v);
      if (!sc) return res.status(400).json({ error: 'Unknown scale' });
      if (!Number.isFinite(n) || n <= 0 || n > Number(sc.max_score) - Number(sc.min_score))
        return res.status(400).json({ error: `${sc.name}: the meaningful change must be more than 0 and at most the scale's range` });
      meaningfulChange[id] = n;
    }
    const value = { kpis, meaningfulChange };
    await c.query(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES('kpi_targets',$1,$2,now())
      ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [JSON.stringify(value), req.auth.user_id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'UPDATE_KPI_TARGETS', tableName: 'app_settings', recordId: 'kpi_targets', req });
    res.json(await kpiSettings(c));
  }));

  // GET /api/reports/outcomes?from&to: the outcome summary in detail. For each scale: the totals, split by the
  // programme the patient was on in the period and by the kind of sessions they had (Panchakarma, Yoga…), and the
  // patients themselves (names only for users who may read clinical records). A patient can be in several groups.
  app.get('/api/reports/outcomes', auth, requirePerm('reports.read'), async (req, res) => {
    const from = String(req.query.from || ''), to = String(req.query.to || '');
    if (!DATE.test(from) || !DATE.test(to) || to < from) return res.status(400).json({ error: 'Choose a valid period' });
    if ((new Date(to) - new Date(from)) / 864e5 > 366) return res.status(400).json({ error: 'Choose a period of at most a year' });
    const settings = await kpiSettings(pool);
    const p = [req.auth.location_id, from, to, JSON.stringify(settings.meaningfulChange)];
    const q = sql => pool.query(sql, p).then(r => r.rows);
    const [scales, byProgramme, byType, patients] = await Promise.all([
      q(`WITH ${OUTCOME_PAIRS}
         SELECT s.scale_id, s.name, s.unit, s.higher_is_better, ${OUTCOME_COUNTS}
           FROM pairs JOIN assessment_scales s ON s.scale_id=pairs.scale_id GROUP BY s.scale_id, s.name, s.unit, s.higher_is_better, s.sort_order ORDER BY s.sort_order, s.name`),
      q(`WITH ${OUTCOME_PAIRS}
         SELECT s.scale_id, s.higher_is_better, e.name AS grp, ${OUTCOME_COUNTS}
           FROM pairs JOIN assessment_scales s ON s.scale_id=pairs.scale_id
           JOIN (SELECT DISTINCT patient_id, name FROM patient_programmes
                  WHERE location_id=$1 AND status<>'CANCELLED' AND start_date <= $3 AND end_date >= $2) e ON e.patient_id=pairs.patient_id
          GROUP BY s.scale_id, s.higher_is_better, e.name ORDER BY s.scale_id, count(*) DESC, e.name`),
      q(`WITH ${OUTCOME_PAIRS}
         SELECT s.scale_id, s.higher_is_better, t.kind AS grp, ${OUTCOME_COUNTS}
           FROM pairs JOIN assessment_scales s ON s.scale_id=pairs.scale_id
           JOIN (SELECT DISTINCT patient_id, COALESCE(session_type,'OTHER') AS kind FROM treatment_sessions
                  WHERE location_id=$1 AND upper(status)='COMPLETED' AND session_date BETWEEN $2 AND $3) t ON t.patient_id=pairs.patient_id
          GROUP BY s.scale_id, s.higher_is_better, t.kind ORDER BY s.scale_id, t.kind`),
      q(`WITH ${OUTCOME_PAIRS}
         SELECT pairs.scale_id, pt.patient_id, pt.uhid, pt.name, pairs.baseline, pairs.latest, round((pairs.latest - pairs.baseline)::numeric, 2)::float AS change,
                to_char(pairs.baseline_date,'YYYY-MM-DD') AS baseline_date, to_char(pairs.latest_date,'YYYY-MM-DD') AS latest_date
           FROM pairs JOIN patients pt ON pt.patient_id=pairs.patient_id WHERE $4::jsonb IS NOT NULL ORDER BY pairs.scale_id, pt.name`),
    ]);
    const names = req.auth.permissions.includes('clinical.read');
    // Rows of one scale, without the scale columns.
    const part = (rows, id) => rows.filter(r => r.scale_id === id).map(r => { const { scale_id: _id, higher_is_better: _hib, ...rest } = withRate(r); return rest; });
    await audit(pool, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'VIEW_OUTCOME_REPORT', tableName: 'reports', req, details: { from, to } });
    res.json({
      from, to,
      scales: scales.map(s => ({ ...withRate(s), meaningfulChange: settings.meaningfulChange[s.scale_id] ?? null,
        byProgramme: part(byProgramme, s.scale_id),
        byType: part(byType, s.scale_id),
        patientList: patients.filter(r => r.scale_id === s.scale_id).map(({ scale_id: _id, name, ...r }) => (names ? { ...r, name } : r)),
      })),
    });
  });
}
