// เซ็นแพตช์ให้ส่วนขยายโหลดจาก GitHub ได้เองโดยผู้ใช้ไม่ต้องรับไฟล์ใหม่
//   node tools/patch.mjs keygen            สร้างกุญแจ (ครั้งเดียว) แล้วพิมพ์กุญแจสาธารณะไว้ใส่ใน extension/background.js
//   node tools/patch.mjs release           สร้าง patch/bundle.json และ patch/bundle.sig จากโฟลเดอร์ extension
//   node tools/patch.mjs release <ext> <out>   ระบุโฟลเดอร์เอง (ใช้ใน test)
// กุญแจลับอยู่นอก repo ที่ ~/.nightcamp-helper/patch-key.pem (หรือ NC_PATCH_KEY) ห้ามส่งให้ใครและห้าม commit
// ใครมีกุญแจนี้สั่งโค้ดในเกมของทุกคนที่ติดตั้งส่วนขยายได้ ถ้าหายต้องออกกุญแจใหม่และแจก zip ใหม่
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = process.env.NC_PATCH_KEY || join(homedir(), '.nightcamp-helper', 'patch-key.pem');
const FILES = ['helper.js', 'kite.js', 'page.js'];      // สคริปต์ที่รันในหน้าเกม ส่วน popup และ background ต้องมากับ zip
const publicKey = pem => createPublicKey(createPrivateKey(pem)).export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'keygen') {
  if (existsSync(KEY)) { console.log(publicKey(readFileSync(KEY))); process.exit(0); }     // มีแล้วไม่สร้างทับ
  mkdirSync(dirname(KEY), { recursive: true });
  const pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' });
  writeFileSync(KEY, pem, { mode: 0o600 });
  console.log(publicKey(pem));
} else if (cmd === 'release') {
  const ext = a ? resolve(a) : join(HOME, 'extension'), out = b ? resolve(b) : join(HOME, 'patch');
  const version = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8')).version;
  const body = Buffer.from(JSON.stringify({ version, code: Object.fromEntries(FILES.map(f => [f, readFileSync(join(ext, f), 'utf8')])) }));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'bundle.json'), body);
  writeFileSync(join(out, 'bundle.sig'), sign(null, body, createPrivateKey(readFileSync(KEY))).toString('base64'));
  console.log(`patch ${version} (${body.length} bytes) -> ${out}`);
} else {
  console.error('ใช้: node tools/patch.mjs keygen | release [โฟลเดอร์ extension] [โฟลเดอร์ปลายทาง]');
  process.exit(1);
}
