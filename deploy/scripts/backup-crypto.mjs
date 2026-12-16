import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, readFile, writeFile, rename, rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

const magic = Buffer.from('AYUSHBK1');
// AYUSHBK2: a backup downloaded from the EPR (System health > Download backup), encrypted with a passphrase the
// administrator typed: header = magic(8) + scrypt salt(16) + iv(12). For these, the "key file" holds the passphrase.
const magic2 = Buffer.from('AYUSHBK2');
export const PASSPHRASE_KDF = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const passphraseKey = (passphrase, salt) => scryptSync(String(passphrase).normalize('NFC'), salt, 32, PASSPHRASE_KDF);
export async function keygen(file) {
  await writeFile(file, randomBytes(32).toString('hex') + '\n', { mode: 0o600, flag: 'wx' });
}
export async function crypt(mode, input, output, keyPath) {
  if (!['encrypt','decrypt'].includes(mode)) throw new Error('Invalid mode');
  const keyText = (await readFile(keyPath, 'utf8')).replace(/\r?\n$/, '');
  // A passphrase-encrypted download (AYUSHBK2) is only ever decrypted; encryption here always uses the hex key file.
  let passphrase = false;
  if (mode === 'decrypt') {
    const f = await open(input, 'r'), m = Buffer.alloc(8);
    try { await f.read(m, 0, 8, 0); } finally { await f.close(); }
    passphrase = m.equals(magic2);
  }
  if (!passphrase && !/^[0-9a-f]{64}$/i.test(keyText.trim())) throw new Error('Expected a 32-byte hex key file');
  let key = passphrase ? null : Buffer.from(keyText.trim(), 'hex');
  const part = output + '.' + randomBytes(8).toString('hex') + '.partial';
  let handle, created = false;
  try {
    // Refuse overwrite, including concurrent invocations.
    handle = await open(output, 'wx', 0o600);
    created = true;
    if (mode === 'encrypt') {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(magic);
      await writeFile(part, Buffer.concat([magic,iv]), { mode: 0o600, flag: 'wx' });
      await pipeline(createReadStream(input), cipher, createWriteStream(part, { flags: 'a', mode: 0o600 }));
      const file = await open(part, 'a');
      try { await file.write(cipher.getAuthTag()); await file.sync(); } finally { await file.close(); }
    } else {
      const size = (await stat(input)).size;
      const headLen = passphrase ? 36 : 20;
      if (size < headLen + 16) throw new Error('Truncated backup');
      const file = await open(input, 'r');
      const header = Buffer.alloc(headLen), tag = Buffer.alloc(16);
      try { await file.read(header,0,headLen,0); await file.read(tag,0,16,size-16); } finally { await file.close(); }
      if (!header.subarray(0,8).equals(passphrase ? magic2 : magic)) throw new Error('Unknown backup format');
      if (passphrase) key = passphraseKey(keyText, header.subarray(8, 24));
      const cipher = createDecipheriv('aes-256-gcm', key, header.subarray(headLen - 12));
      // AYUSHBK2 authenticates the salt as well, so a changed salt fails like a wrong passphrase.
      cipher.setAAD(passphrase ? header.subarray(0, 24) : magic); cipher.setAuthTag(tag);
      await pipeline(createReadStream(input,{start:headLen,end:size-17}),cipher,createWriteStream(part,{flags:'wx',mode:0o600}));
    }
    await handle.close(); handle = null;
    await rename(part, output);
  } catch (error) {
    if (handle) await handle.close();
    if (created) await rm(output,{force:true});
    await rm(part,{force:true});
    throw error;
  } finally { key?.fill(0); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [mode,input,output,key] = process.argv.slice(2);
    if (mode === 'keygen' && input && !output) await keygen(input);
    else if (['encrypt','decrypt'].includes(mode) && input && output && key) await crypt(mode,input,output,key);
    else throw new Error('Usage: node backup-crypto.mjs keygen KEY | encrypt/decrypt INPUT OUTPUT KEY');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
