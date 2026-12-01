// ISO 4217 active currencies with defined minor units that fit NUMERIC(12,2).
const zero = 'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF';
const one = '';
const two = 'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE CHF CHW CNY COP COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD HKD HNL HTG HUF IDR ILS INR IRR JMD KES KGS KHR KPW KYD KZT LAK LBP LKR LRD LSL MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD XCD XCG YER ZAR ZMW ZWG';
const exponents = new Map([zero,one,two].flatMap((group,n) => group.split(' ').filter(Boolean).map(code => [code,n])));
function invalid(message) { throw Object.assign(new Error(message), { status: 422 }); }
export function currencyExponent(code) {
  return exponents.get(code) ?? invalid('unsupported_currency');
}
export function invoiceAmount(minor, currency) {
  const exponent = currencyExponent(currency);
  if (!Number.isSafeInteger(minor) || minor < 0) invalid('invalid_amount');
  const cents = BigInt(minor) * 10n ** BigInt(2 - exponent);
  if (cents > 999999999999n) invalid('invalid_amount');
  return (cents / 100n).toString() + '.' + (cents % 100n).toString().padStart(2, '0');
}
export function minorAmount(decimal, currency) {
  const exponent = currencyExponent(currency);
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(decimal));
  if (!match) invalid('invalid_amount');
  const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2,'0'));
  const factor = 10n ** BigInt(2 - exponent);
  if (cents % factor) invalid('invalid_amount');
  return Number(cents / factor);
}
