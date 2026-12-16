// The passphrase-encrypted backup made by System health > Download backup opens with deploy/scripts/backup-crypto.mjs
// (and so with verify-backup.mjs and restore-encrypted.sh); a wrong passphrase or a changed byte does not.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encryptWithPassphrase } from './monitoring.js';
import { crypt } from '../deploy/scripts/backup-crypto.mjs';

test('a downloaded backup decrypts with its passphrase only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayush-bk2-'));
  const f = n => path.join(dir, n);
  try {
    const source = Buffer.alloc(300 * 1024 + 7, 7);
    fs.writeFileSync(f('source'), source);
    await encryptWithPassphrase(f('source'), f('backup.ayushbak'), 'TEST passphrase 2026');
    assert.equal(fs.readFileSync(f('backup.ayushbak')).subarray(0, 8).toString(), 'AYUSHBK2');
    fs.writeFileSync(f('pass.txt'), 'TEST passphrase 2026\n');
    fs.writeFileSync(f('wrong.txt'), 'TEST passphrase 2027\n');
    await crypt('decrypt', f('backup.ayushbak'), f('restored'), f('pass.txt'));
    assert.deepEqual(fs.readFileSync(f('restored')), source);
    await assert.rejects(crypt('decrypt', f('backup.ayushbak'), f('wrong'), f('wrong.txt')));
    assert.equal(fs.existsSync(f('wrong')), false);
    const bad = fs.readFileSync(f('backup.ayushbak')); bad[12] ^= 1; // inside the salt
    fs.writeFileSync(f('bad.ayushbak'), bad);
    await assert.rejects(crypt('decrypt', f('bad.ayushbak'), f('damaged'), f('pass.txt')));
    await assert.rejects(encryptWithPassphrase(f('source'), f('backup.ayushbak'), 'x'.repeat(12)), /EEXIST/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
