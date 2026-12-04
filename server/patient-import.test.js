import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDate, parseSex } from './patient-import.js';

test('dates as old systems write them', () => {
  assert.equal(parseDate('2025-03-14'), '2025-03-14');
  assert.equal(parseDate('14.03.2025'), '2025-03-14');
  assert.equal(parseDate('14.03.2025.'), '2025-03-14');
  assert.equal(parseDate('5.7.1975'), '1975-07-05');
  assert.equal(parseDate('14/03/2025'), '2025-03-14');
  assert.equal(parseDate('2025-03-14T10:00:00Z'), '2025-03-14');
  assert.equal(parseDate(''), '');
  assert.equal(parseDate(undefined), '');
  assert.equal(parseDate('31.02.1990'), null);
  assert.equal(parseDate('yesterday'), null);
  assert.equal(parseDate('01.01.1800'), null);
});

test('sex in English and Montenegrin', () => {
  for (const v of ['M', 'male', 'Muško', 'muski']) assert.equal(parseSex(v), 'Male', v);
  for (const v of ['F', 'Female', 'Ž', 'žensko', 'Zenski']) assert.equal(parseSex(v), 'Female', v);
  assert.equal(parseSex(''), '');
  assert.equal(parseSex('Other'), 'Other');
});
