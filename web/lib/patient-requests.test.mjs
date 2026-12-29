import test from 'node:test';
import assert from 'node:assert/strict';
import { changesChart, PatientRequests } from './patient-requests.ts';

test('only the last patient selection can complete, including A to B to A', () => {
  const requests = new PatientRequests();
  const first = requests.select('A');
  const second = requests.select('B');
  const third = requests.select('A');
  assert.equal(first(), false);
  assert.equal(second(), false);
  assert.equal(third(), true);
});
test('close invalidates restoration, selection and refresh', () => {
  const requests = new PatientRequests();
  const open = requests.select('A');
  const refresh = requests.refresh('A');
  requests.select(null);
  assert.equal(open(), false);
  assert.equal(refresh(), false);
});
test('old chart refresh cannot overwrite a new chart, and latest refresh wins', () => {
  const requests = new PatientRequests();
  requests.select('A');
  const old = requests.refresh('A');
  requests.select('B');
  const first = requests.refresh('B');
  const latest = requests.refresh('B');
  assert.equal(old(), false);
  assert.equal(first(), false);
  assert.equal(latest(), true);
  assert.equal(requests.refresh('A')(), false);
});

test('only saves that change the open chart load it again', () => {
  for (const p of ['/api/appointments/1', '/api/patients/1/appointments', '/api/prescriptions/1/dispense', '/api/patients/1/prescriptions/2/cancel', '/api/patients/1/discharge', '/api/alerts/1']) assert.equal(changesChart(p), true, p);
  for (const p of ['/api/patients/1/drafts/NOTE', '/api/patients/1/clinical-records', '/api/treatment-master/1', '/api/patients/1/billing', '/api/prescription-treatments/1/book', '/api/settings/prescription']) assert.equal(changesChart(p), false, p);
});
