// อัปเดตตัวเอง: เมื่อไฟล์ในโฟลเดอร์เป็นรุ่นใหม่ (เช่นหลัง git pull) ให้โหลดส่วนขยายใหม่
// แล้วใส่สคริปต์รุ่นใหม่ลงแท็บเกมที่เปิดอยู่โดยไม่รีเฟรชหน้า ไม่ดาวน์โหลดโค้ดเอง
const GAME = 'https://play.nightcamp.app/*';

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
chrome.alarms.onAlarm.addListener(check);
