// Clinical documents generated from the electronic record: a consultation report, a clinical assessment report,
// an Ayurveda assessment and a treatment plan, in English or Montenegrin. The content is taken from the patient's latest signed records
// (integrated assessment, Ayurveda assessment, treatment plan, initial exam, vitals, active allergies, latest
// prescription, active programmes and the next appointment); the title, opening and closing text come from editable templates (app_settings key
// 'document_templates'). "Create" renders the PDF and files it under the patient's documents (type REPORT);
// "Preview" only returns the PDF. The letterhead is the one set under Prescription settings.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, degrees, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { prescriptionSettings } from './prescription-settings.js';

export const DOC_KINDS = ['CONSULTATION_REPORT', 'CLINICAL_ASSESSMENT', 'AYURVEDA_ASSESSMENT', 'TREATMENT_PLAN'];
const LANGS = ['en', 'me'];
/** Kinds with an editable template: the generated documents plus the discharge summary (printed in the browser). */
export const TEMPLATE_KINDS = [...DOC_KINDS, 'DISCHARGE_SUMMARY'];
const TEMPLATE_KEYS = ['title', 'intro', 'closing'];
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

export const DEFAULT_TEMPLATES = {
  CONSULTATION_REPORT: {
    en: { title: 'CONSULTATION REPORT', intro: 'The patient was seen at our centre. The findings of the consultation are summarised below.', closing: 'Please contact us if you have any questions about this report.' },
    me: { title: 'IZVJEŠTAJ SA KONSULTACIJE', intro: 'Pacijent je pregledan u našem centru. Nalazi konsultacije su sažeti u nastavku.', closing: 'Za sva pitanja u vezi sa ovim izvještajem obratite nam se.' },
  },
  CLINICAL_ASSESSMENT: {
    en: { title: 'CLINICAL ASSESSMENT REPORT', intro: 'Clinical assessment of the patient at our centre: history, examination, investigation results and diagnosis.', closing: 'Please contact us if you have any questions about this assessment.' },
    me: { title: 'IZVJEŠTAJ O KLINIČKOJ PROCJENI', intro: 'Klinička procjena pacijenta u našem centru: anamneza, pregled, rezultati pretraga i dijagnoza.', closing: 'Za sva pitanja u vezi sa ovom procjenom obratite nam se.' },
  },
  AYURVEDA_ASSESSMENT: {
    en: { title: 'AYURVEDA ASSESSMENT', intro: 'Ayurvedic assessment of the patient\'s constitution and present state, based on the examination at our centre.', closing: '' },
    me: { title: 'AJURVEDSKA PROCJENA', intro: 'Ajurvedska procjena konstitucije i trenutnog stanja pacijenta, na osnovu pregleda u našem centru.', closing: '' },
  },
  DISCHARGE_SUMMARY: {
    en: { title: 'DISCHARGE SUMMARY', intro: 'The patient was treated at our centre. The course of treatment and the advice on discharge are summarised below.', closing: 'Please contact us if the symptoms return or if you have any questions.' },
    me: { title: 'OTPUSNA LISTA', intro: 'Pacijent je liječen u našem centru. Tok liječenja i savjeti pri otpustu navedeni su u nastavku.', closing: 'Javite nam se ako se simptomi vrate ili ako imate bilo kakvih pitanja.' },
  },
  TREATMENT_PLAN: {
    en: { title: 'TREATMENT PLAN', intro: 'The treatment plan agreed with the patient is set out below.', closing: 'The plan will be reviewed at each follow-up and adjusted to the patient\'s progress.' },
    me: { title: 'PLAN LIJEČENJA', intro: 'Plan liječenja dogovoren sa pacijentom naveden je u nastavku.', closing: 'Plan će se preispitati na svakoj kontroli i prilagoditi napretku pacijenta.' },
  },
};

// Labels printed in the document, per language.
const L = {
  en: {
    patient: 'Patient', uhid: 'Patient no.', dob: 'Date of birth', sex: 'Sex', date: 'Date', notes: 'Additional notes',
    complaints: 'Chief complaints', hpi: 'History of present illness', past: 'Past history', family: 'Family history',
    allergies: 'Allergies', vitals: 'Vital signs', observations: 'Examination findings', findings: 'Findings', modernFindings: 'Modern medicine findings',
    ayurvedaFindings: 'Ayurveda findings', diagnosis: 'Diagnosis', modernDiagnosis: 'Diagnosis / assessment', ayurvedaDiagnosis: 'Ayurveda diagnosis',
    impression: 'Clinical impression', differential: 'Differential diagnosis', correlation: 'Correlation', goals: 'Goals and safety',
    medicines: 'Medicines', therapies: 'Therapies', diet: 'Diet', lifestyle: 'Lifestyle and exercise', programmes: 'Treatment programmes',
    followUp: 'Next appointment', constitution: 'Constitution and present state', ashtavidha: 'Ashtavidha pariksha (eightfold examination)',
    medicine: 'Medicine', dose: 'Dose', when: 'When', duration: 'Duration', signed: 'Doctor', generated: 'Generated from the electronic patient record',
    page: 'Page', none: 'None recorded',
    vitalNames: { bp: 'Blood pressure', pulse: 'Pulse', temp: 'Temperature', spo2: 'SpO2', rr: 'Respiratory rate', height: 'Height', weight: 'Weight', bmi: 'BMI' },
    ayur: { prakriti: 'Prakriti', vikriti: 'Vikriti', agni: 'Agni', ama: 'Ama', koshta: 'Koshta', dhatu: 'Dhatu', srotas: 'Srotas', ojas: 'Ojas', nidra: 'Nidra (sleep)' },
    parts: { nadi: 'Nadi (pulse)', mutra: 'Mutra (urine)', mala: 'Mala (stool)', jihwa: 'Jihwa (tongue)', shabda: 'Shabda (voice)', sparsha: 'Sparsha (touch)', drik: 'Drik (eyes)', akriti: 'Akriti (build)' },
    sexes: { M: 'Male', F: 'Female', MALE: 'Male', FEMALE: 'Female' },
    until: 'until', liquids: 'Liquids',
    panchakarma: 'Panchakarma', yoga: 'Yoga', physio: 'Physiotherapy', speech: 'Speech therapy', neuro: 'Neuro-rehabilitation', review: 'Review date',
    currentMedicines: 'Current medicines', investigations: 'Investigation results', abnormal: 'abnormal', reviewedBy: 'reviewed by',
  },
  me: {
    patient: 'Pacijent', uhid: 'Broj pacijenta', dob: 'Datum rođenja', sex: 'Pol', date: 'Datum', notes: 'Dodatne napomene',
    complaints: 'Glavne tegobe', hpi: 'Anamneza sadašnje bolesti', past: 'Lična anamneza', family: 'Porodična anamneza',
    allergies: 'Alergije', vitals: 'Vitalni znaci', observations: 'Nalaz pregleda', findings: 'Nalazi', modernFindings: 'Nalazi moderne medicine',
    ayurvedaFindings: 'Ajurvedski nalazi', diagnosis: 'Dijagnoza', modernDiagnosis: 'Dijagnoza / procjena', ayurvedaDiagnosis: 'Ajurvedska dijagnoza',
    impression: 'Klinički utisak', differential: 'Diferencijalna dijagnoza', correlation: 'Korelacija', goals: 'Ciljevi i bezbjednost',
    medicines: 'Lijekovi', therapies: 'Terapije', diet: 'Ishrana', lifestyle: 'Način života i vježbe', programmes: 'Programi liječenja',
    followUp: 'Sljedeći termin', constitution: 'Konstitucija i trenutno stanje', ashtavidha: 'Ashtavidha pariksha (osmostruki pregled)',
    medicine: 'Lijek', dose: 'Doza', when: 'Kada', duration: 'Trajanje', signed: 'Doktor', generated: 'Izrađeno iz elektronskog zdravstvenog kartona',
    page: 'Strana', none: 'Nije evidentirano',
    vitalNames: { bp: 'Krvni pritisak', pulse: 'Puls', temp: 'Temperatura', spo2: 'SpO2', rr: 'Frekvencija disanja', height: 'Visina', weight: 'Težina', bmi: 'BMI' },
    ayur: { prakriti: 'Prakriti', vikriti: 'Vikriti', agni: 'Agni', ama: 'Ama', koshta: 'Koshta', dhatu: 'Dhatu', srotas: 'Srotas', ojas: 'Ojas', nidra: 'Nidra (san)' },
    parts: { nadi: 'Nadi (puls)', mutra: 'Mutra (urin)', mala: 'Mala (stolica)', jihwa: 'Jihwa (jezik)', shabda: 'Shabda (glas)', sparsha: 'Sparsha (dodir)', drik: 'Drik (oči)', akriti: 'Akriti (građa)' },
    sexes: { M: 'Muški', F: 'Ženski', MALE: 'Muški', FEMALE: 'Ženski' },
    until: 'do', liquids: 'Tečnosti',
    panchakarma: 'Panchakarma', yoga: 'Joga', physio: 'Fizioterapija', speech: 'Logopedska terapija', neuro: 'Neurorehabilitacija', review: 'Datum kontrole',
    currentMedicines: 'Trenutni lijekovi', investigations: 'Rezultati pretraga', abnormal: 'odstupa od normale', reviewedBy: 'pregledao/la',
  },
};

// Letter templates (referral, certificates…), each with a subject and body in English and Montenegrin. The body may
// use placeholders that the Letters screen fills from the record: see LETTER_PLACEHOLDERS.
export const LETTER_PLACEHOLDERS = ['patient_name', 'dob', 'uhid', 'sex', 'date', 'doctor', 'diagnosis', 'recipient',
  'medicines', 'treatments', 'programme', 'plan_goals', 'next_review'];
/** The treatment letter, added in Dec 2026: also offered to clinics that had saved their own templates before it. */
const TREATMENT_LETTER = { id: 'treatment-letter', name: 'Treatment letter',
  en: { subject: 'Treatment letter: {patient_name}', body: 'To whom it may concern,\n\n{patient_name} (born {dob}, patient no. {uhid}) is under treatment at the Ayush Ayurveda and Yoga Therapy Centre.\n\nDiagnosis: {diagnosis}\n\nCurrent medicines:\n{medicines}\n\nTreatments:\n{treatments}\n\nTreatment programme: {programme}\n\nGoals of treatment:\n{plan_goals}\n\nNext review: {next_review}\n\n\n{doctor}' },
  me: { subject: 'Pismo o liječenju: {patient_name}', body: 'Za koga se tiče,\n\n{patient_name} (rođen/a {dob}, broj pacijenta {uhid}) je na liječenju u Ayush centru za ajurvedu i jogu.\n\nDijagnoza: {diagnosis}\n\nTrenutni lijekovi:\n{medicines}\n\nTerapije:\n{treatments}\n\nProgram liječenja: {programme}\n\nCiljevi liječenja:\n{plan_goals}\n\nSljedeća kontrola: {next_review}\n\n\n{doctor}' } };
const TREATMENT_LETTER_ADDED = new Date('2026-12-16T00:00:00Z');
export const DEFAULT_LETTER_TEMPLATES = [
  { id: 'referral', name: 'Referral letter',
    en: { subject: 'Referral: {patient_name}', body: 'Dear colleague,\n\nI am referring {patient_name} (born {dob}, patient no. {uhid}), who has been under our care at the Ayush Ayurveda and Yoga Therapy Centre.\n\nDiagnosis: {diagnosis}\n\nReason for referral:\n\nTreatment so far:\n\nI would be grateful for your assessment and advice.\n\nKind regards,\n{doctor}' },
    me: { subject: 'Uput: {patient_name}', body: 'Poštovani kolega,\n\nUpućujem pacijenta {patient_name} (rođen/a {dob}, broj pacijenta {uhid}), koji je liječen u Ayush centru za ajurvedu i jogu.\n\nDijagnoza: {diagnosis}\n\nRazlog upućivanja:\n\nDosadašnje liječenje:\n\nBio bih zahvalan na Vašoj procjeni i savjetu.\n\nSrdačan pozdrav,\n{doctor}' } },
  { id: 'medical-certificate', name: 'Medical certificate',
    en: { subject: 'Medical certificate', body: 'This is to certify that {patient_name}, born {dob}, was examined at our centre on {date}.\n\nDiagnosis: {diagnosis}\n\nFindings and recommendation:\n\n{doctor}' },
    me: { subject: 'Ljekarsko uvjerenje', body: 'Ovim se potvrđuje da je {patient_name}, rođen/a {dob}, pregledan/a u našem centru dana {date}.\n\nDijagnoza: {diagnosis}\n\nNalaz i preporuka:\n\n{doctor}' } },
  { id: 'fitness-for-work', name: 'Sick leave / fitness for work',
    en: { subject: 'Sick leave / fitness for work', body: '{patient_name}, born {dob}, is under treatment at our centre.\n\nIn my opinion the patient is unfit for work from ________ to ________ / fit to return to work from ________.\n\nRestrictions or advice:\n\n{doctor}' },
    me: { subject: 'Bolovanje / radna sposobnost', body: '{patient_name}, rođen/a {dob}, je na liječenju u našem centru.\n\nPo mom mišljenju pacijent je nesposoban za rad od ________ do ________ / sposoban za povratak na posao od ________.\n\nOgraničenja ili savjeti:\n\n{doctor}' } },
  TREATMENT_LETTER,
  { id: 'to-whom-it-may-concern', name: 'To whom it may concern',
    en: { subject: 'To whom it may concern', body: 'To whom it may concern,\n\nThis letter confirms that {patient_name}, born {dob}, is a patient of the Ayush Ayurveda and Yoga Therapy Centre.\n\n\n\n{doctor}' },
    me: { subject: 'Za koga se tiče', body: 'Za koga se tiče,\n\nOvim pismom potvrđujemo da je {patient_name}, rođen/a {dob}, pacijent Ayush centra za ajurvedu i jogu.\n\n\n\n{doctor}' } },
];

/** The clinic's letter templates (the defaults until they are changed). */
export async function letterTemplates(db) {
  const row = (await db.query("SELECT value,updated_at FROM app_settings WHERE key='letter_templates'")).rows[0];
  const saved = row?.value;
  if (!(Array.isArray(saved) && saved.length)) return DEFAULT_LETTER_TEMPLATES;
  // Templates saved before the treatment letter existed get it added; once saved after that, the clinic's list is kept as is.
  if (!saved.some(t => t?.id === TREATMENT_LETTER.id) && !(row.updated_at >= TREATMENT_LETTER_ADDED)) return [...saved, TREATMENT_LETTER];
  return saved;
}

/** Checks a list of letter templates sent by the editor; returns the cleaned list or throws a 400. */
function readLetterTemplates(list) {
  if (!Array.isArray(list) || !list.length || list.length > 30) fail(400, 'Keep between 1 and 30 letter templates');
  const ids = new Set();
  return list.map((t, i) => {
    const name = typeof t?.name === 'string' ? t.name.trim().slice(0, 100) : '';
    if (!name) fail(400, `Letter template ${i + 1} needs a name`);
    let id = typeof t.id === 'string' && /^[a-z0-9-]{1,60}$/.test(t.id) ? t.id : name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || `letter-${i + 1}`;
    while (ids.has(id)) id = `${id}-${i + 1}`;
    ids.add(id);
    const lang = l => {
      const subject = typeof t[l]?.subject === 'string' ? t[l].subject.replace(/\r\n/g, '\n').trim() : '';
      const body = typeof t[l]?.body === 'string' ? t[l].body.replace(/\r\n/g, '\n').trim() : '';
      if (subject.length > 200 || body.length > 6000) fail(400, `${name}: subject up to 200 and text up to 6000 characters`);
      return { subject, body };
    };
    const out = { id, name, en: lang('en'), me: lang('me') };
    if (!out.en.body) fail(400, `${name}: write the English text`);
    return out;
  });
}

export async function documentTemplates(db) {
  const saved = (await db.query("SELECT value FROM app_settings WHERE key='document_templates'")).rows[0]?.value ?? {};
  const out = {};
  for (const kind of TEMPLATE_KINDS) {
    out[kind] = {};
    for (const lang of LANGS) out[kind][lang] = { ...DEFAULT_TEMPLATES[kind][lang], ...(saved[kind]?.[lang] ?? {}) };
  }
  return out;
}

const txt = v => (v == null ? '' : String(v).replace(/\r\n/g, '\n').trim());
/** The doctor's bold, italic, underline and letter sizes (payload.textStyle: [start, end, style]) for a text after `txt`. */
const marksFor = (payload, key) => {
  const raw = payload[key], list = payload.textStyle?.[key];
  if (typeof raw !== 'string' || raw.includes('\r') || !Array.isArray(list)) return undefined;
  const lead = raw.length - raw.trimStart().length, len = raw.trim().length;
  const marks = list.filter(m => Array.isArray(m) && Number.isInteger(m[0]) && Number.isInteger(m[1]) && ['b', 'i', 'u', 'l', 'x'].includes(m[2]))
    .map(([s, e, k]) => [Math.max(0, s - lead), Math.min(len, e - lead), k]).filter(([s, e]) => e > s);
  return marks.length ? marks : undefined;
};
const fmtDay = d => {
  if (!d) return '';
  const iso = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  const [y, m, day] = iso.split('-');
  return `${day}.${m}.${y}.`;
};

/** The patient's latest signed records that the documents are built from. */
export async function collectSources(db, patientId) {
  const patient = (await db.query('SELECT patient_id,uhid,name,dob,sex FROM patients WHERE patient_id=$1 AND archived_at IS NULL', [patientId])).rows[0];
  if (!patient) fail(404, 'Patient not found');
  const latest = async section => (await db.query(
    `SELECT cr.record_id,cr.payload,cr.created_at,u.display_name AS author FROM clinical_records cr LEFT JOIN users u ON u.user_id=cr.authored_by
      WHERE cr.patient_id=$1 AND cr.section=$2 AND NOT EXISTS (SELECT 1 FROM clinical_records n WHERE n.amended_from=cr.record_id)
      ORDER BY cr.created_at DESC LIMIT 1`, [patientId, section])).rows[0] ?? null;
  const assessment = await latest('INTEGRATED_CLINICAL_ASSESSMENT');
  // Since Dec 2026 the Ayurveda assessment and the treatment plan are records of their own (patient > More).
  const ayurveda = await latest('AYURVEDA_ASSESSMENT');
  const plan = await latest('TREATMENT_PLAN');
  const exam = await latest('INITIAL_EXAM');
  const vitals = await latest('VITALS');
  const allergies = (await db.query(
    "SELECT allergen,reaction,severity FROM allergies WHERE patient_id=$1 AND COALESCE(status,'ACTIVE')='ACTIVE' ORDER BY created_at", [patientId])).rows;
  const rx = (await db.query(
    `SELECT prescription_id,prescription_no,prescribed_at,diagnosis,diet,medication_changes,notes FROM prescriptions
      WHERE patient_id=$1 AND status<>'CANCELLED' AND cancelled_at IS NULL ORDER BY prescribed_at DESC LIMIT 1`, [patientId])).rows[0] ?? null;
  let medicines = [], treatments = [];
  if (rx) {
    medicines = (await db.query('SELECT * FROM prescription_medicines WHERE prescription_id=$1 ORDER BY sort_order', [rx.prescription_id])).rows;
    treatments = (await db.query('SELECT * FROM prescription_treatments WHERE prescription_id=$1 ORDER BY sort_order', [rx.prescription_id])).rows;
  }
  const programmes = (await db.query(
    "SELECT enrolment_id,name,start_date,end_date FROM patient_programmes WHERE patient_id=$1 AND status='ACTIVE' ORDER BY start_date", [patientId])).rows;
  const next = (await db.query(
    `SELECT a.appointment_id,to_char(a.appointment_at,'YYYY-MM-DD HH24:MI') AS at,a.type,u.display_name AS provider FROM appointments a
      LEFT JOIN users u ON u.user_id=a.provider_user WHERE a.patient_id=$1 AND a.status='SCHEDULED' AND a.appointment_at>now()
      ORDER BY a.appointment_at LIMIT 1`, [patientId])).rows[0] ?? null;
  // Investigation results (not requests still waiting, not cancelled ones), newest first.
  const investigations = (await db.query(
    `SELECT i.test_name,i.investigation_type,i.result_date,i.requested_date,i.result_summary,i.abnormal_flag,i.status,i.review_note,u.display_name AS reviewer
       FROM investigations i LEFT JOIN users u ON u.user_id=i.reviewed_by
      WHERE i.patient_id=$1 AND i.status IN ('RESULTED','REVIEWED') ORDER BY COALESCE(i.result_date,i.requested_date) DESC NULLS LAST LIMIT 30`, [patientId])).rows;
  return { patient, assessment, ayurveda, plan, exam, vitals, allergies, rx, medicines, treatments, programmes, next, investigations };
}

/** Builds the document as a title plus a list of sections: { heading, rows?: [label,value][], text?, table? }. */
export function buildContent(kind, lang, src, notes) {
  const l = L[lang];
  const a = src.assessment?.payload ?? {};
  const e = src.exam?.payload ?? {};
  // Ayurveda fields: the Ayurveda assessment record when there is one, else those kept in older doctor assessments.
  const ay = src.ayurveda?.payload ?? a;
  const plan = src.plan?.payload ?? null;
  const v = { ...(src.vitals?.payload ?? {}), ...(a.vitals ?? {}) };
  const sections = [];
  const para = (heading, value, marks) => { const t = txt(value); if (t) sections.push({ heading, text: t, ...(marks ? { marks } : {}) }); };
  const rows = (heading, list) => { const r = list.map(([k, val, marks]) => (marks ? [k, txt(val), marks] : [k, txt(val)])).filter(([, val]) => val); if (r.length) sections.push({ heading, rows: r }); };

  const vitalRows = Object.entries(l.vitalNames).map(([k, name]) => [name, v[k]]);
  const allergyText = src.allergies.map(x => [x.allergen, x.reaction, x.severity].filter(Boolean).join(' — ')).join('\n');
  const medicineTable = () => {
    const meds = src.medicines.length
      ? src.medicines.map(m => [[m.medicine_name, m.form].filter(Boolean).join(' · '), [m.dose, m.route].filter(Boolean).join(' '), [m.frequency, m.timing, m.anupana].filter(Boolean).join(', '), txt(m.duration)])
      : (Array.isArray(e.medicines) ? e.medicines : []).filter(m => m?.name).map(m => [[m.name, m.generic].filter(Boolean).join(' · '), '', txt(m.reason), '']);
    if (meds.length) sections.push({ heading: l.medicines, table: { head: [l.medicine, l.dose, l.when, l.duration], rows: meds } });
  };
  const therapyText = () => src.treatments.map(t => {
    const head = [t.treatment_name, [t.frequency, t.duration].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
    return [head, txt(t.instructions), txt(t.precautions)].filter(Boolean).join('\n   ');
  }).join('\n');
  const followUp = src.next ? `${fmtDay(src.next.at.slice(0, 10))} ${src.next.at.slice(11)}${src.next.type ? ` · ${src.next.type}` : ''}${src.next.provider ? ` · ${src.next.provider}` : ''}` : '';
  const diagnosis = [a.modernDiagnosis, ay.ayurvedaDiagnosis].some(txt)
    ? null : txt(e.diagnosis) || txt(src.rx?.diagnosis);

  if (kind === 'CONSULTATION_REPORT') {
    para(l.complaints, a.chiefComplaints, marksFor(a, 'chiefComplaints'));
    para(l.hpi, a.hpi, marksFor(a, 'hpi'));
    para(l.past, a.pastHistory, marksFor(a, 'pastHistory'));
    para(l.family, a.familyHistory, marksFor(a, 'familyHistory'));
    para(l.allergies, allergyText);
    rows(l.vitals, vitalRows);
    para(l.observations, e.observations);
    // One findings box since Dec 2026; older assessments still print their two separate boxes.
    para(l.findings, a.findings, marksFor(a, 'findings'));
    para(l.modernFindings, a.modernFindings);
    para(l.ayurvedaFindings, a.ayurvedaFindings);
    rows(l.diagnosis, [[l.modernDiagnosis, a.modernDiagnosis, marksFor(a, 'modernDiagnosis')], [l.ayurvedaDiagnosis, ay.ayurvedaDiagnosis], [l.diagnosis, diagnosis], [l.differential, a.differentialDiagnosis, marksFor(a, 'differentialDiagnosis')]]);
    para(l.impression, a.integratedImpression, marksFor(a, 'integratedImpression'));
    medicineTable();
    para(l.therapies, therapyText());
    para(l.diet, src.rx?.diet || e.diet);
    para(l.followUp, followUp);
  } else if (kind === 'CLINICAL_ASSESSMENT') {
    // History, examination, investigation results and diagnosis: no medicines, therapies or plan.
    para(l.complaints, a.chiefComplaints, marksFor(a, 'chiefComplaints'));
    para(l.hpi, a.hpi, marksFor(a, 'hpi'));
    para(l.past, a.pastHistory, marksFor(a, 'pastHistory'));
    para(l.family, a.familyHistory, marksFor(a, 'familyHistory'));
    para(l.allergies, allergyText);
    para(l.currentMedicines, (Array.isArray(e.medicines) ? e.medicines : []).filter(m => txt(m?.name))
      .map(m => [[txt(m.name), txt(m.generic)].filter(Boolean).join(' · '), txt(m.reason)].filter(Boolean).join(' — ')).join('\n'));
    rows(l.vitals, vitalRows);
    para(l.observations, e.observations);
    para(l.findings, a.findings, marksFor(a, 'findings'));
    para(l.modernFindings, a.modernFindings);
    para(l.ayurvedaFindings, a.ayurvedaFindings);
    para(l.investigations, (src.investigations ?? []).map(i => {
      const head = [fmtDay(i.result_date || i.requested_date), [txt(i.test_name), txt(i.investigation_type)].filter(Boolean).join(' · ')].filter(Boolean).join(' — ');
      const res = [txt(i.result_summary), i.abnormal_flag ? `(${l.abnormal})` : ''].filter(Boolean).join(' ');
      const rev = i.status === 'REVIEWED' ? [`${l.reviewedBy} ${txt(i.reviewer)}`.trim(), txt(i.review_note)].filter(Boolean).join(': ') : '';
      return [head, res && `   ${res}`, rev && `   ${rev}`].filter(Boolean).join('\n');
    }).join('\n'));
    rows(l.diagnosis, [[l.modernDiagnosis, a.modernDiagnosis, marksFor(a, 'modernDiagnosis')], [l.diagnosis, diagnosis], [l.differential, a.differentialDiagnosis, marksFor(a, 'differentialDiagnosis')]]);
    para(l.impression, a.integratedImpression, marksFor(a, 'integratedImpression'));
  } else if (kind === 'AYURVEDA_ASSESSMENT') {
    rows(l.constitution, Object.entries(l.ayur).map(([k, name]) => [name, ay[k]]));
    const parts = ay.ashtavidhaParts ?? {};
    rows(l.ashtavidha, Object.entries(l.parts).map(([k, name]) => [name, parts[k]]));
    para(l.ashtavidha, Object.values(parts).some(txt) ? '' : ay.ashtavidha);
    para(l.findings, a.findings, marksFor(a, 'findings'));
    para(l.ayurvedaFindings, a.ayurvedaFindings);
    rows(l.diagnosis, [[l.ayurvedaDiagnosis, ay.ayurvedaDiagnosis], [l.modernDiagnosis, a.modernDiagnosis, marksFor(a, 'modernDiagnosis')], [l.diagnosis, diagnosis]]);
    para(l.correlation, a.correlation, marksFor(a, 'correlation'));
    para(l.differential, a.differentialDiagnosis, marksFor(a, 'differentialDiagnosis'));
    para(l.impression, a.integratedImpression, marksFor(a, 'integratedImpression'));
  } else if (plan) {
    // A saved treatment plan: printed with the assessment it was based on, copied into the plan when it was saved.
    const b = plan.basedOn ?? {};
    const items = list => (Array.isArray(list) ? list : []).filter(i => txt(i?.name)).map(i => {
      const head = [txt(i.name), [txt(i.frequency), txt(i.duration)].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
      return txt(i.notes) ? `${head}\n   ${txt(i.notes)}` : head;
    }).join('\n');
    rows(l.diagnosis, [[l.modernDiagnosis, b.diagnosis || a.modernDiagnosis], [l.ayurvedaDiagnosis, b.ayurvedaDiagnosis || ay.ayurvedaDiagnosis], [l.diagnosis, diagnosis]]);
    rows(l.constitution, [[l.ayur.prakriti, b.prakriti], [l.ayur.vikriti, b.vikriti]]);
    para(l.goals, plan.goals || a.goalsSafety);
    para(l.panchakarma, items(plan.panchakarma));
    para(l.yoga, items(plan.yoga));
    para(l.physio, items(plan.physio));
    para(l.speech, items(plan.speech));
    para(l.neuro, items(plan.neuro));
    // No therapies in the plan itself: print those of the latest prescription, as before.
    if (![plan.panchakarma, plan.yoga, plan.physio, plan.speech, plan.neuro].some(x => items(x))) para(l.therapies, therapyText());
    para(l.programmes, src.programmes.map(p => `${p.name} — ${fmtDay(p.start_date)} ${l.until} ${fmtDay(p.end_date)}`).join('\n'));
    medicineTable();
    para(l.diet, plan.diet || src.rx?.diet || e.diet);
    para(l.lifestyle, plan.lifestyle);
    para(l.review, plan.reviewDate ? fmtDay(plan.reviewDate) : '');
    para(l.allergies, allergyText);
    para(l.followUp, followUp);
  } else {
    rows(l.diagnosis, [[l.modernDiagnosis, a.modernDiagnosis, marksFor(a, 'modernDiagnosis')], [l.ayurvedaDiagnosis, ay.ayurvedaDiagnosis], [l.diagnosis, diagnosis]]);
    para(l.goals, a.goalsSafety);
    para(l.programmes, src.programmes.map(p => `${p.name} — ${fmtDay(p.start_date)} ${l.until} ${fmtDay(p.end_date)}`).join('\n'));
    para(l.therapies, therapyText());
    medicineTable();
    para(l.diet, src.rx?.diet || e.diet);
    rows(l.lifestyle, [[l.liquids, e.liquids], [l.lifestyle, e.exercise]]);
    para(l.allergies, allergyText);
    para(l.followUp, followUp);
  }
  para(l.notes, notes);
  return sections;
}

/** Which records a kind needs before it can be generated; returns an error message or null. */
export function missingSource(kind, src) {
  if (kind === 'AYURVEDA_ASSESSMENT' && !src.assessment && !src.ayurveda) return 'An Ayurveda assessment needs a saved Ayurveda or clinical assessment for this patient';
  if (kind === 'TREATMENT_PLAN' && !src.plan && !src.assessment && !src.exam && !src.rx && !src.programmes.length) return 'A treatment plan needs an assessment, exam, prescription or programme for this patient';
  if (kind === 'CLINICAL_ASSESSMENT' && !src.assessment && !src.exam) return 'A clinical assessment report needs a saved exam or clinical assessment for this patient';
  if (kind === 'CONSULTATION_REPORT' && !src.assessment && !src.exam) return 'A consultation report needs a saved exam or clinical assessment for this patient';
  return null;
}

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts');
let fontBytes;
const fonts = () => (fontBytes ??= {
  regular: fs.readFileSync(path.join(FONT_DIR, 'NotoSans-Regular.ttf')),
  bold: fs.readFileSync(path.join(FONT_DIR, 'NotoSans-Bold.ttf')),
  logo: brandLogo(),
});
/** The Ayush logo printed on every generated document (server/assets/ayush-logo.png), or null when it is missing. */
export function brandLogo() {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets', 'ayush-logo.png');
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}
/** The Ayush brand green of the logo, used for the letterhead rule and the footer. */
export const BRAND_GREEN = rgb(0.36, 0.66, 0.22);

/** Renders the document as an A4 PDF. */
export async function renderClinicalPdf({ lang, template, letterhead, patient, sections, doctor, createdAt }) {
  const l = L[lang];
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(fonts().regular, { subset: false });
  const bold = await doc.embedFont(fonts().bold, { subset: false });
  const logo = fonts().logo ? await doc.embedPng(fonts().logo) : null;
  doc.setTitle(`${template.title} — ${patient.name}`);
  doc.setSubject(template.title);
  doc.setCreationDate(createdAt);

  const W = 595.28, H = 841.89, M = 50, ink = rgb(0.1, 0.1, 0.13), muted = rgb(0.42, 0.42, 0.47), line = rgb(0.85, 0.85, 0.88);
  const green = rgb(0.09, 0.32, 0.24), band = rgb(0.91, 0.95, 0.93);
  let page, y;

  const wrap = (text, font, size, width) => {
    const out = [];
    for (const para of String(text).split(/\n/)) {
      const indent = para.match(/^\s*/)[0];
      let cur = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = cur ? `${cur} ${word}` : indent + word;
        if (font.widthOfTextAtSize(next, size) <= width) { cur = next; continue; }
        if (cur) out.push(cur);
        let w = word;
        while (font.widthOfTextAtSize(w, size) > width) {
          let n = w.length;
          while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), size) > width) n--;
          out.push(w.slice(0, n));
          w = w.slice(n);
        }
        cur = indent + w;
      }
      out.push(cur);
    }
    return out;
  };
  const centre = (text, font, size, color = ink) => page.drawText(text, { x: (W - font.widthOfTextAtSize(text, size)) / 2, y, size, font, color });
  const head = letterhead.split('\n').map(s => s.trim()).filter(Boolean);
  const newPage = () => {
    page = doc.addPage([W, H]);
    y = H - 46;
    // Letterhead: the Ayush logo on the left, the clinic's letterhead text beside it, a brand-green rule below.
    const top = y, logoH = 64, logoW = logo ? (logo.width / logo.height) * logoH : 0;
    if (logo) page.drawImage(logo, { x: M, y: top - logoH + 12, width: logoW, height: logoH });
    const tx = logo ? M + logoW + 14 : M, tw = W - M - tx;
    head.forEach((t, i) => {
      const font = i < 2 ? bold : regular, size = i === 0 ? 13 : i === 1 ? 10 : 8;
      for (const part of wrap(t, font, size, tw)) {
        if (logo) page.drawText(part, { x: tx, y, size, font, color: i === 0 ? green : i < 2 ? ink : muted });
        else centre(part, font, size, i < 2 ? ink : muted);
        y -= size + 4;
      }
    });
    if (logo) y = Math.min(y, top - logoH + 4);
    y += 2;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.2, color: BRAND_GREEN });
    y -= 22;
  };
  const ensure = h => { if (y - h < 70) newPage(); };
  const lines = (list, font, size, x, width, color = ink) => {
    for (const t of wrap(list, font, size, width)) {
      ensure(size + 4);
      page.drawText(t, { x, y, size, font, color });
      y -= size + 4;
    }
  };

  // Text with the doctor's formatting: cut into words that each keep their style, then set line by line.
  const styledLines = (text, marks, base, width) => {
    const out = [];
    let cur = [], used = 0;
    const flush = () => { out.push({ runs: cur, h: Math.max(base, ...cur.map(r => r.size)) + 4 }); cur = []; used = 0; };
    const cuts = [...new Set([0, text.length, ...marks.flatMap(([s, e]) => [s, e])])].sort((p, q) => p - q);
    const pieces = cuts.slice(1).flatMap((end, i) => {
      const has = k => marks.some(([s, e, m]) => m === k && s <= cuts[i] && e >= end);
      const style = { font: has('b') ? bold : regular, size: has('x') ? base * 1.7 : has('l') ? base * 1.3 : base, italic: has('i'), underline: has('u') };
      return (text.slice(cuts[i], end).match(/\n|[^\S\n]+|\S+/g) ?? []).map(t => ({ t, ...style, w: t === '\n' ? 0 : style.font.widthOfTextAtSize(t, style.size) }));
    });
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (p.t === '\n') { flush(); continue; }
      // A word can be made of several styles ("knee" bold + "s"): it moves to the next line as a whole.
      let word = p.w;
      const starts = i === 0 || !/\S$/.test(pieces[i - 1].t);
      if (/\S/.test(p.t) && starts) for (let j = i + 1; j < pieces.length && /^\S/.test(pieces[j].t); j++) word += pieces[j].w;
      if (used && starts && used + word > width) flush();
      if (!/\S/.test(p.t) && !used && out.length && pieces[i - 1]?.t !== '\n') continue;
      let rest = p;
      while (used + rest.w > width && rest.t.length > 1) {
        let n = rest.t.length - 1;
        while (n > 1 && used + rest.font.widthOfTextAtSize(rest.t.slice(0, n), rest.size) > width) n--;
        cur.push({ ...rest, t: rest.t.slice(0, n), x: used, w: rest.font.widthOfTextAtSize(rest.t.slice(0, n), rest.size) });
        flush();
        rest = { ...rest, t: rest.t.slice(n), w: rest.font.widthOfTextAtSize(rest.t.slice(n), rest.size) };
      }
      cur.push({ ...rest, x: used });
      used += rest.w;
    }
    flush();
    return out;
  };
  const drawStyled = (list, x, base) => {
    for (const { runs, h } of list) {
      ensure(h);
      const by = y - (h - base - 4); // bigger letters need the room above the line
      for (const r of runs) {
        page.drawText(r.t, { x: x + r.x, y: by, size: r.size, font: r.font, color: ink, ...(r.italic ? { ySkew: degrees(12) } : {}) });
        if (r.underline) page.drawLine({ start: { x: x + r.x, y: by - 1.6 }, end: { x: x + r.x + r.w, y: by - 1.6 }, thickness: r.size / 16, color: ink });
      }
      y = by - base - 4;
    }
  };

  newPage();
  for (const t of wrap(template.title, bold, 14, W - 2 * M)) { centre(t, bold, 14); y -= 19; }
  y -= 4;
  // Patient block
  const sex = patient.sex ? (l.sexes[String(patient.sex).toUpperCase()] ?? patient.sex) : '';
  const facts = [[l.patient, patient.name], [l.uhid, patient.uhid], [l.dob, patient.dob_estimated ? `~${String(patient.dob).slice(0, 4)}` : fmtDay(patient.dob)], [l.sex, sex], [l.date, fmtDay(createdAt)]].filter(([, val]) => val);
  const colW = (W - 2 * M) / 2;
  facts.forEach(([k, val], i) => {
    const x = M + (i % 2) * colW;
    page.drawText(`${k}:`, { x, y, size: 9, font: bold, color: muted });
    page.drawText(String(val).slice(0, 60), { x: x + 85, y, size: 10, font: regular, color: ink });
    if (i % 2 === 1 || i === facts.length - 1) y -= 15;
  });
  y -= 4;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.4, color: line });
  y -= 18;
  if (txt(template.intro)) { lines(txt(template.intro), regular, 10, M, W - 2 * M); y -= 8; }

  const labelW = 150, valueX = M + labelW + 10, valueW = W - M - valueX;
  for (const s of sections) {
    ensure(48);
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: band });
    page.drawText(s.heading, { x: M + 8, y, size: 10.5, font: bold, color: green });
    y -= 24;
    if (s.text && s.marks) drawStyled(styledLines(s.text, s.marks, 10, W - 2 * M - 8), M + 4, 10);
    else if (s.text) lines(s.text, regular, 10, M + 4, W - 2 * M - 8);
    if (s.rows) for (const [k, val, marks] of s.rows) {
      if (marks) {
        const list = styledLines(val, marks, 10, valueW), ks = wrap(k, bold, 9, labelW);
        const total = Math.max(ks.length * 12, list.reduce((n, q) => n + q.h, 0));
        ensure(total < H - 200 ? total : 40);
        const from = page;
        let ky = y;
        for (const t of ks) { page.drawText(t, { x: M + 4, y: ky, size: 9, font: bold, color: muted }); ky -= 12; }
        drawStyled(list, valueX, 10);
        y = (page === from ? Math.min(y, ky) : y) - 2;
        continue;
      }
      const ks = wrap(k, bold, 9, labelW), vs = wrap(val, regular, 10, valueW);
      const rowH = Math.max(ks.length * 12, vs.length * 14);
      if (rowH < H - 200) ensure(rowH);
      let ky = y;
      for (const t of ks) { page.drawText(t, { x: M + 4, y: ky, size: 9, font: bold, color: muted }); ky -= 12; }
      for (const t of vs) { if (y < 60) { newPage(); ky = y; } page.drawText(t, { x: valueX, y, size: 10, font: regular, color: ink }); y -= 14; }
      y = Math.min(y, ky) - 2;
    }
    if (s.table) {
      const widths = [0.38, 0.18, 0.27, 0.17].map(f => f * (W - 2 * M - 8));
      const drawRow = (cells, font, size, color) => {
        const wrapped = cells.map((c, i) => wrap(c || '—', font, size, widths[i] - 6));
        const h = Math.max(...wrapped.map(w => w.length)) * (size + 4);
        ensure(h + 4);
        let x = M + 4;
        wrapped.forEach((w, i) => { w.forEach((t, j) => page.drawText(t, { x, y: y - j * (size + 4), size, font, color })); x += widths[i]; });
        y -= h + 2;
        page.drawLine({ start: { x: M + 4, y: y + 8 }, end: { x: W - M - 4, y: y + 8 }, thickness: 0.4, color: line });
      };
      drawRow(s.table.head, bold, 9, muted);
      for (const r of s.table.rows) drawRow(r, regular, 9.5, ink);
    }
    y -= 10;
  }
  if (txt(template.closing)) { y -= 4; lines(txt(template.closing), regular, 10, M, W - 2 * M); }

  // Signature block, kept together.
  // It needs about 52pt above the footer; only then a new page.
  if (y - 52 < 45) newPage();
  y -= 24;
  page.drawLine({ start: { x: W - M - 200, y }, end: { x: W - M, y }, thickness: 0.8, color: ink });
  y -= 13;
  page.drawText(`${l.signed}: ${doctor}`.slice(0, 70), { x: W - M - 200, y, size: 9.5, font: bold, color: ink });
  y -= 13;
  page.drawText(`${l.date}: ${fmtDay(createdAt)}`, { x: W - M - 200, y, size: 9, font: regular, color: muted });

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawLine({ start: { x: M, y: 42 }, end: { x: W - M, y: 42 }, thickness: 0.6, color: BRAND_GREEN });
    p.drawText(`${l.generated} · ${createdAt.toISOString().replace('T', ' ').slice(0, 16)} UTC`, { x: M, y: 30, size: 7.5, font: regular, color: muted });
    const t = `${patient.uhid} · ${l.page} ${i + 1} / ${pages.length}`;
    p.drawText(t, { x: W - M - regular.widthOfTextAtSize(t, 8), y: 30, size: 8, font: regular, color: muted });
  });
  return Buffer.from(await doc.save());
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerClinicalDocuments({ app, pool, auth, audit, storageDir }) {
  // POST /api/patients/:id/clinical-documents { kind, language, notes?, preview? }
  // preview: returns the PDF only. Otherwise the PDF is saved to the patient's documents (also needs documents.write).
  app.post('/api/patients/:id/clinical-documents', auth, requirePerm('clinical.write'), transactional(pool, async (req, res, c) => {
    const b = req.body || {};
    if (!UUID_RE.test(req.params.id)) fail(400, 'Patient id must be a valid identifier');
    if (!DOC_KINDS.includes(b.kind)) fail(400, `kind must be one of ${DOC_KINDS.join(', ')}`);
    const lang = b.language ?? 'en';
    if (!LANGS.includes(lang)) fail(400, 'language must be en or me');
    if (b.notes != null && (typeof b.notes !== 'string' || b.notes.length > 4000)) fail(400, 'Notes: up to 4000 characters');
    const preview = b.preview === true;
    if (!preview && !req.auth.permissions.includes('documents.write')) fail(403, 'Insufficient permission');

    const src = await collectSources(c, req.params.id);
    const missing = missingSource(b.kind, src);
    if (missing) fail(400, missing);
    const template = (await documentTemplates(c))[b.kind][lang];
    const letterhead = (await prescriptionSettings(c))[lang].letterhead;
    const createdAt = new Date();
    const sections = buildContent(b.kind, lang, src, b.notes);
    const pdf = await renderClinicalPdf({ lang, template, letterhead, patient: src.patient, sections, doctor: req.auth.display_name || req.auth.username, createdAt });
    const fileName = `${b.kind.toLowerCase().replace(/_/g, '-')}_${src.patient.uhid.replace(/[^\w.-]+/g, '-')}_${createdAt.toISOString().slice(0, 10)}${lang === 'me' ? '_me' : ''}.pdf`;
    const sourceIds = {
      assessment: src.assessment?.record_id ?? null, ayurveda: src.ayurveda?.record_id ?? null, plan: src.plan?.record_id ?? null, exam: src.exam?.record_id ?? null, vitals: src.vitals?.record_id ?? null,
      prescription: src.rx?.prescription_id ?? null, programmes: src.programmes.map(p => p.enrolment_id), appointment: src.next?.appointment_id ?? null,
    };

    if (preview) {
      await audit(req, 'PREVIEW_CLINICAL_DOCUMENT', 'patients', src.patient.patient_id, src.patient.patient_id, { kind: b.kind, language: lang });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
      // Sent after the commit, so the preview's audit entry is kept.
      req.sendAfterCommit = pdf;
      return;
    }
    const storageKey = crypto.randomUUID() + '.pdf';
    const file = path.join(storageDir, storageKey);
    await fs.promises.writeFile(file, pdf);
    req.onRollback = () => fs.promises.unlink(file).catch(() => {});
    const row = (await c.query(
      `INSERT INTO documents(patient_id,document_type,file_name,storage_key,mime_type,uploaded_by,title,report_date)
       VALUES($1,'REPORT',$2,$3,'application/pdf',$4,$5,$6::date) RETURNING id,patient_id,document_type,file_name,mime_type,uploaded_at,title,report_date`,
      [src.patient.patient_id, fileName, storageKey, req.auth.user_id, template.title.slice(0, 200), createdAt.toISOString().slice(0, 10)])).rows[0];
    await audit(req, 'CREATE_CLINICAL_DOCUMENT', 'documents', row.id, src.patient.patient_id, { kind: b.kind, language: lang, sources: sourceIds });
    res.status(201).json(row);
  }));

  app.get('/api/document-templates', auth, requirePerm('clinical.read'), async (_req, res) => res.json(await documentTemplates(pool)));

  app.get('/api/letter-templates', auth, requirePerm('clinical.read'), async (_req, res) =>
    res.json({ templates: await letterTemplates(pool), placeholders: LETTER_PLACEHOLDERS }));
  // PUT { templates: [{ id?, name, en: { subject, body }, me: { subject, body } }] }: the whole list, in order.
  app.put('/api/letter-templates', auth, requirePerm('templates.write'), transactional(pool, async (req, res, c) => {
    const templates = readLetterTemplates(req.body?.templates);
    await c.query(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES('letter_templates',$1,$2,now())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [JSON.stringify(templates), req.auth.user_id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'UPDATE_LETTER_TEMPLATES', tableName: 'app_settings', recordId: 'letter_templates', req, details: { count: templates.length } });
    res.json({ templates, placeholders: LETTER_PLACEHOLDERS });
  }));

  app.put('/api/document-templates', auth, requirePerm('templates.write'), transactional(pool, async (req, res, c) => {
    const value = {};
    for (const kind of TEMPLATE_KINDS) {
      value[kind] = {};
      for (const lang of LANGS) {
        const src = req.body?.[kind]?.[lang];
        if (!src || typeof src !== 'object') fail(400, `Template ${kind} (${lang}) is required`);
        value[kind][lang] = {};
        for (const k of TEMPLATE_KEYS) {
          const v = src[k] ?? '';
          if (typeof v !== 'string' || v.length > 3000) fail(400, `${kind}.${lang}.${k}: enter text (up to 3000 characters)`);
          value[kind][lang][k] = v.replace(/\r\n/g, '\n').trim();
        }
        if (!value[kind][lang].title) fail(400, `Template ${kind} (${lang}) needs a title`);
      }
    }
    await c.query(`INSERT INTO app_settings(key,value,updated_by,updated_at) VALUES('document_templates',$1,$2,now())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`, [JSON.stringify(value), req.auth.user_id]);
    await audit(c, { userId: req.auth.user_id, sessionId: req.auth.session_id, action: 'UPDATE_DOCUMENT_TEMPLATES', tableName: 'app_settings', recordId: 'document_templates', req });
    res.json(value);
  }));
}
