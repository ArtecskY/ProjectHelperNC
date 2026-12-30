// อัปเดตตัวเอง: เมื่อไฟล์ในโฟลเดอร์เป็นรุ่นใหม่ (เช่นหลัง git pull) ให้โหลดส่วนขยายใหม่
// แล้วใส่สคริปต์รุ่นใหม่ลงแท็บเกมที่เปิดอยู่โดยไม่รีเฟรชหน้า
const GAME = 'https://play.nightcamp.app/*';

// แพตช์จากเซิร์ฟเวอร์: ผู้ใช้ไม่ต้องรับ zip ใหม่เมื่อแก้สคริปต์ที่รันในหน้าเกม (helper kite page)
// รับเฉพาะก้อนที่เซ็นด้วยกุญแจของเจ้าของ (tools/patch.mjs) และรุ่นใหม่กว่าที่มีอยู่ โหลดไม่ได้หรือลายเซ็นไม่ตรงก็ใช้รุ่นที่ติดมากับส่วนขยายต่อ
const PATCH = 'https://raw.githubusercontent.com/ArtecskY/ProjectHelperNC/main/patch/';
const PATCH_KEY = 'NM445ngp3xrTm3dZi6e/Z4gwSYmTQm6ldvkllpQeYEw=';
const FILES = ['helper.js', 'kite.js', 'page.js'];
const b64 = s => Uint8Array.from(atob(s.trim()), c => c.charCodeAt(0));
function newer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
// แพตช์ที่เก็บไว้ ใช้ได้เมื่อใหม่กว่ารุ่นที่ติดมากับส่วนขยาย (ติดตั้ง zip ใหม่กว่าแล้วแพตช์เก่าหมดผลเอง)
async function patch() {
  const { patch: p } = await chrome.storage.local.get('patch');
  return p && newer(p.version, chrome.runtime.getManifest().version) ? p : null;
}
// คืน true เมื่อได้แพตช์รุ่นใหม่มาเก็บ
async function fetchPatch() {
  try {
    const get = f => fetch(PATCH + f, { cache: 'no-store' }).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${f} ${r.status}`)));
    const [body, sig] = await Promise.all([get('bundle.json'), get('bundle.sig')]);
    const key = await crypto.subtle.importKey('raw', b64(PATCH_KEY), 'Ed25519', false, ['verify']);
    if (!await crypto.subtle.verify('Ed25519', key, b64(new TextDecoder().decode(sig)), body)) throw new Error('ลายเซ็นไม่ตรง');
    const p = JSON.parse(new TextDecoder().decode(body));
    if (!/^\d+(\.\d+){1,3}$/.test(p.version) || !FILES.every(f => typeof p.code?.[f] === 'string')) throw new Error('รูปแบบไม่ถูกต้อง');
    const old = await patch();
    if (!newer(p.version, old ? old.version : chrome.runtime.getManifest().version)) return false;
    await chrome.storage.local.set({ patch: { version: p.version, code: Object.fromEntries(FILES.map(f => [f, p.code[f]])) } });
    return true;
  } catch (e) { console.warn('[NC Helper] patch', e.message); return false; }
}
// ใส่แพตช์ทับสคริปต์ในแท็บเกม แล้วให้ทำงานต่อจากเดิม
async function applyPatch(tabId) {
  const p = await patch();
  if (!p) return;
  const { config } = await chrome.storage.local.get('config');
  try {
    await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', args: [FILES.map(f => p.code[f]), p.version, config || null],
      func: (codes, version, config) => {
        if (window.__ncHelper?.version === version) return;
        for (const c of codes) (0, eval)(c);
        window.postMessage({ from: 'nc-ext', id: 0, cmd: 'resume', config }, location.origin);
      } });
  } catch (e) { console.warn('[NC Helper] patch', e.message); }
}
const patchTabs = async () => { for (const tab of await chrome.tabs.query({ url: GAME })) await applyPatch(tab.id); };

async function check() {
  try {
    const r = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
    const { version } = await r.json();
    if (version && version !== chrome.runtime.getManifest().version) {
      await chrome.storage.local.set({ reloaded: true });
      chrome.runtime.reload();
    }
  } catch { /* ไฟล์กำลังถูกเขียนอยู่ รอบหน้าลองใหม่ */ }
}

async function inject() {
  for (const tab of await chrome.tabs.query({ url: GAME })) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: ['helper.js', 'kite.js', 'page.js'] });
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['bridge.js'] });
    } catch (e) { console.warn('[NC Helper]', e.message); }
    await applyPatch(tab.id);
  }
}

async function boot(first) {
  if (!await chrome.alarms.get('update')) await chrome.alarms.create('update', { periodInMinutes: 1 });
  const { reloaded } = await chrome.storage.local.get('reloaded');
  if (!first && !reloaded) return;
  await chrome.storage.local.remove('reloaded');
  await inject();
}
chrome.runtime.onInstalled.addListener(() => boot(true));
boot(false);            // หลัง runtime.reload() บางครั้ง onInstalled ไม่ถูกเรียก จึงดูธงที่ตั้งไว้ด้วย
chrome.alarms.onAlarm.addListener(async () => {
  await check();
  const { patchAt = 0 } = await chrome.storage.local.get('patchAt');      // ถามเซิร์ฟเวอร์ไม่เกิน 5 นาทีครั้ง
  if (Date.now() - patchAt < 5 * 60000) return;
  await chrome.storage.local.set({ patchAt: Date.now() });
  if (await fetchPatch()) await patchTabs();
});
// แท็บเกมเพิ่งโหลด: ใส่แพตช์ที่เก็บไว้ทันที แล้วถามเซิร์ฟเวอร์ว่ามีรุ่นใหม่กว่าไหม
chrome.runtime.onMessage.addListener((m, sender) => {
  if (!m || !m.hello || !sender.tab) return;
  applyPatch(sender.tab.id).then(fetchPatch).then(got => got && patchTabs());
});
