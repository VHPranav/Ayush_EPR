import test from 'node:test';
import assert from 'node:assert/strict';
import { invoiceAmount, minorAmount, currencyExponent } from './integration-currency.js';
test('invoice conversion preserves EUR cents and whole JPY', () => {
  for (const [code, stored] of [['EUR','15.00'], ['JPY','1500.00']]) {
    assert.equal(invoiceAmount(1500, code), stored);
    assert.equal(minorAmount(stored, code), 1500);
  }
  assert.equal(invoiceAmount(1, 'EUR'), '0.01');
});
test('unsupported precision, fractional minor units and overflow fail validation', () => {
  for (const code of ['KWD','BHD','OMR','TND','XXX']) assert.throws(() => currencyExponent(code), {status:422});
  assert.throws(() => invoiceAmount(1.25, 'EUR'), {status:422});
  assert.throws(() => minorAmount('1500.01', 'JPY'), {status:422});
  assert.throws(() => invoiceAmount(10000000000, 'JPY'), {status:422});
});

test('webhook signature matches Web Crypto HMAC over the exact UTF-8 body', async () => {
  const {signature}=await import('./waflo-admin.js');
  const raw=Buffer.from('{"name":"Miloš","event_id":"sample"}');
  const key=await crypto.subtle.importKey('raw',Buffer.from('test secret'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  assert.equal(signature('test secret',raw),Buffer.from(await crypto.subtle.sign('HMAC',key,raw)).toString('hex'));
});
