// Unit tests for the content of the generated clinical documents (no database).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContent, missingSource, DOC_KINDS, renderClinicalPdf, DEFAULT_TEMPLATES, DEFAULT_LETTER_TEMPLATES, LETTER_PLACEHOLDERS, letterTemplates } from './clinical-documents.js';

const src = {
  patient: { name: 'Test Patient', uhid: '1/2026', dob: '1980-01-01', sex: 'F' },
  assessment: { payload: { chiefComplaints: 'TEST knee pain', hpi: 'TEST two weeks', findings: 'TEST swelling', modernDiagnosis: 'TEST osteoarthritis', integratedImpression: 'TEST impression' } },
  ayurveda: { payload: { prakriti: 'Vata-Pitta', ayurvedaDiagnosis: 'TEST Sandhigata vata' } },
  plan: null,
  exam: { payload: { observations: 'TEST gait slow', medicines: [{ name: 'TEST Paracetamol', reason: 'pain' }] } },
  vitals: { payload: { bp: '120/80', pulse: '72' } },
  allergies: [{ allergen: 'Penicillin', reaction: 'Rash', severity: 'Severe' }],
  rx: { diet: 'TEST light diet' }, medicines: [{ medicine_name: 'TEST Triphala', form: 'POWDER', dose: '5 g', frequency: 'Twice daily' }], treatments: [{ treatment_name: 'TEST Abhyanga' }],
  programmes: [], next: null,
  investigations: [
    { test_name: 'TEST TSH', investigation_type: 'Lab', result_date: '2026-12-10', result_summary: '6.2 mIU/L', abnormal_flag: true, status: 'REVIEWED', reviewer: 'Dr. Test', review_note: 'repeat in 6 weeks' },
    { test_name: 'TEST X-ray knee', result_date: '2026-12-01', result_summary: 'joint space narrowing', abnormal_flag: false, status: 'RESULTED' },
  ],
};
const headings = s => s.map(x => x.heading);
const text = s => JSON.stringify(s);

test('the clinical assessment report has history, exam, investigations and diagnosis but no medicines or plan', () => {
  assert.ok(DOC_KINDS.includes('CLINICAL_ASSESSMENT'));
  const s = buildContent('CLINICAL_ASSESSMENT', 'en', src, '');
  const h = headings(s);
  for (const want of ['Chief complaints', 'History of present illness', 'Allergies', 'Current medicines', 'Vital signs', 'Examination findings', 'Findings', 'Investigation results', 'Diagnosis', 'Clinical impression']) assert.ok(h.includes(want), want);
  for (const not of ['Medicines', 'Therapies', 'Diet', 'Next appointment', 'Constitution and present state']) assert.ok(!h.includes(not), not);
  const inv = s.find(x => x.heading === 'Investigation results').text;
  assert.match(inv, /10\.12\.2026\. — TEST TSH · Lab/);
  assert.match(inv, /6\.2 mIU\/L \(abnormal\)/);
  assert.match(inv, /reviewed by Dr\. Test: repeat in 6 weeks/);
  assert.match(inv, /TEST X-ray knee/);
  assert.doesNotMatch(text(s), /TEST Triphala|TEST Abhyanga|TEST light diet/);
  const me = headings(buildContent('CLINICAL_ASSESSMENT', 'me', src, ''));
  assert.ok(me.includes('Rezultati pretraga') && me.includes('Trenutni lijekovi'));
});

test('bold, underline and letter sizes of the assessment boxes reach the report', async () => {
  const cc = '  TEST knee pain\nsince May', long = 'TEST ' + 'word '.repeat(900) + 'x'.repeat(300);
  const styled = { ...src, assessment: { payload: { chiefComplaints: cc, hpi: long, modernDiagnosis: 'TEST osteoarthritis',
    textStyle: { chiefComplaints: [[2, 11, 'b'], [7, 16, 'x'], [0, 5, 'zz'], null], hpi: [[0, 4000, 'l'], [10, 60, 'i']], modernDiagnosis: [[5, 19, 'u']], findings: 'bad' } } } };
  const s = buildContent('CLINICAL_ASSESSMENT', 'en', styled, '');
  assert.deepEqual(s.find(x => x.heading === 'Chief complaints'), { heading: 'Chief complaints', text: 'TEST knee pain\nsince May', marks: [[0, 9, 'b'], [5, 14, 'x']] });
  assert.deepEqual(s.find(x => x.heading === 'Diagnosis').rows[0], ['Diagnosis / assessment', 'TEST osteoarthritis', [[5, 19, 'u']]]);
  const pdf = await renderClinicalPdf({ lang: 'en', template: DEFAULT_TEMPLATES.CLINICAL_ASSESSMENT.en, letterhead: 'AYUSH TEST CENTRE', patient: src.patient, sections: s, doctor: 'Dr. Test', createdAt: new Date('2026-12-15T10:00:00Z') });
  assert.equal(Buffer.from(pdf).subarray(0, 5).toString(), '%PDF-');
  // Unformatted text is laid out exactly as before.
  assert.ok(buildContent('CLINICAL_ASSESSMENT', 'en', src, '').every(x => !x.marks));
});

test('the clinical assessment report needs an exam or assessment', () => {
  assert.match(missingSource('CLINICAL_ASSESSMENT', { ...src, assessment: null, exam: null }), /clinical assessment report needs/);
  assert.equal(missingSource('CLINICAL_ASSESSMENT', { ...src, assessment: null }), null);
});

test('a clinical PDF renders with the logo in both languages', async () => {
  for (const lang of ['en', 'me']) {
    const pdf = await renderClinicalPdf({ lang, template: DEFAULT_TEMPLATES.CLINICAL_ASSESSMENT[lang], letterhead: 'AYUSH TEST CENTRE\nTest street 1', patient: src.patient,
      sections: buildContent('CLINICAL_ASSESSMENT', lang, src, ''), doctor: 'Dr. Test', createdAt: new Date('2026-12-15T10:00:00Z') });
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.ok(pdf.includes(Buffer.from('/Subtype /Image')), 'logo image embedded');
  }
});

test('the treatment letter is a default letter template and is added to templates saved before it existed', async () => {
  const tl = DEFAULT_LETTER_TEMPLATES.find(t => t.id === 'treatment-letter');
  assert.ok(tl && tl.en.body.includes('{medicines}') && tl.me.body.includes('{next_review}'));
  for (const p of ['medicines', 'treatments', 'programme', 'plan_goals', 'next_review']) assert.ok(LETTER_PLACEHOLDERS.includes(p), p);
  const db = row => ({ query: async () => ({ rows: row ? [row] : [] }) });
  const own = [{ id: 'own', name: 'Own letter', en: { subject: 'a', body: 'b' }, me: { subject: '', body: '' } }];
  assert.equal((await letterTemplates(db(null))).length, DEFAULT_LETTER_TEMPLATES.length);
  const before = await letterTemplates(db({ value: own, updated_at: new Date('2026-12-01T00:00:00Z') }));
  assert.deepEqual(before.map(t => t.id), ['own', 'treatment-letter']);
  const after = await letterTemplates(db({ value: own, updated_at: new Date('2026-12-20T00:00:00Z') }));
  assert.deepEqual(after.map(t => t.id), ['own'], 'a list saved after the release is kept as the clinic left it');
});
