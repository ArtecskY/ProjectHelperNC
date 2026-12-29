'use strict';
const GAME = 'https://play.nightcamp.app/*';
const STATS = ['str', 'agi', 'vit', 'int', 'dex', 'luk'];
const DEFAULT = {
  autopilot: true, autoEquip: true, sellCommon: true, sellMaxPrice: 100, mapMargin: 5, kite: 'off',
  autoPoints: true, minRedPotions: 20, maxDeaths: 2, stuckMinutes: 10,
  statOrder: ['dex', 'agi', 'luk', 'vit'],
  skillOrder: [['ar_bowmastery', 10], ['gale', 10], ['ar_owl', 10], ['ar_concentrate', 5], ['shower', 10],
    ['gs_mastery', 3], ['gs_triple', 5], ['gs_ricochet', 5], ['gs_triple', 10], ['gs_sixth', 10],
    ['gs_mastery', 10], ['gs_rapid', 10], ['gs_eye', 5], ['gs_stars', 5],
    ['ar_doubleshot', 10], ['double', 10], ['starshot', 5]],
};
const FLAGS = ['autopilot', 'autoPoints', 'autoEquip', 'sellCommon'];
const $ = id => document.getElementById(id);
let config = DEFAULT, history = [];

function show(c) {
  for (const k of FLAGS) $(k).checked = c[k];
  $('kite').value = c.kite;
  $('stats').value = c.statOrder.join(', ');
  $('skills').value = c.skillOrder.map(s => s.join(':')).join(', ');
  for (const k of ['minRedPotions', 'maxDeaths', 'stuckMinutes', 'sellMaxPrice', 'mapMargin']) $(k).value = c[k];
}

// อ่านค่าจากฟอร์ม ถ้าผิดรูปแบบให้โยนข้อความบอกผู้ใช้
function read() {
  const parts = s => s.split(',').map(p => p.trim()).filter(Boolean);
  const statOrder = parts($('stats').value.toLowerCase());
  for (const k of statOrder) if (!STATS.includes(k)) throw new Error(`สเตตัส "${k}" ต้องเป็น ${STATS.join(' ')}`);
  const skillOrder = parts($('skills').value).map(p => {
    const m = /^([A-Za-z0-9_]+)\s*:\s*(\d+)$/.exec(p);
    if (!m || +m[2] < 1 || +m[2] > 20) throw new Error(`สกิล "${p}" ต้องเป็น รหัส:เลเวล เช่น gale:10`);
    return [m[1], +m[2]];
  });
  const number = (k, lo, hi, name) => {
    const v = Number($(k).value);
    if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`${name} ต้องเป็นจำนวนเต็ม ${lo}-${hi}`);
    return v;
  };
  return { ...Object.fromEntries(FLAGS.map(k => [k, $(k).checked])), statOrder, skillOrder, kite: $('kite').value,
    sellMaxPrice: number('sellMaxPrice', 0, 200, 'ราคาขายสูงสุด'),
    mapMargin: number('mapMargin', 0, 20, 'เผื่อเลเวลแมพ'),
    minRedPotions: number('minRedPotions', 0, 999, 'ยาแดงขั้นต่ำ'),
    maxDeaths: number('maxDeaths', 1, 99, 'จำนวนครั้งที่ตายได้'),
    stuckMinutes: number('stuckMinutes', 1, 600, 'นาทีที่เควสค้าง') };
}

async function send(cmd) {
  const [tab] = await chrome.tabs.query({ url: GAME });
  if (!tab) return { tab: false };
  try { return { tab: true, ...(await chrome.tabs.sendMessage(tab.id, { cmd, config })) }; }
  catch { return { tab: true, stale: true }; }      // แท็บเปิดก่อนติดตั้งส่วนขยาย ยังไม่มีสคริปต์
}

function paint(s) {
  let state, ready = false;
  if (!s.tab) state = 'ยังไม่ได้เปิดเกม เปิด play.nightcamp.app แล้วล็อกอินเอง';
  else if (s.stale || !s.loaded) state = 'เจอแท็บเกมแต่สคริปต์ยังไม่โหลด กด F5 ที่แท็บเกมหนึ่งครั้ง';
  else {
    ready = true;
    state = s.running ? (s.mode === 'farm' ? `กำลังฟาร์ม${s.map ? ` ${s.map}` : ''}` : 'กำลังทำเควส') : s.gate ? `เควสรอ Lv ${s.gate} ฟาร์มให้ถึงก่อน` : 'หยุดอยู่';
    if (s.level) state += ` · Lv ${s.level}`;
    state += ` · AUTO ${s.auto ? 'เปิด' : 'ปิด'} · ยาแดง ${Number.isNaN(s.red) || s.red == null ? '?' : s.red}`;
    history = s.history || [];
    $('quest').textContent = s.quest ? `เควส: ${s.quest}` : '';
    const box = $('log'), atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    box.textContent = history.join('\n');
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  $('state').textContent = state;
  $('start').disabled = !ready || s.running;
  $('stop').disabled = !ready || !s.running;
}

const refresh = cmd => send(cmd).then(paint);

$('start').onclick = () => refresh('start');
$('stop').onclick = () => refresh('stop');
$('archer').onclick = () => show(DEFAULT);
$('copy').onclick = () => navigator.clipboard.writeText(history.join('\n'));
$('save').onclick = async () => {
  try { config = read(); } catch (e) { $('error').textContent = e.message; return; }
  $('error').textContent = '';
  await chrome.storage.local.set({ config });
  await refresh('configure');
  $('save').textContent = 'บันทึกแล้ว';
  setTimeout(() => { $('save').textContent = 'บันทึก'; }, 1200);
};

chrome.storage.local.get('config').then(({ config: saved }) => {
  config = { ...DEFAULT, ...saved };
  // ค่าที่บันทึกจากรุ่น 1 ไม่มีสกิลชุดหลัง เติมต่อท้ายให้
  if (saved && saved.autopilot === undefined) config.skillOrder = [...config.skillOrder, ...DEFAULT.skillOrder.filter(d => !config.skillOrder.some(s => s[0] === d[0]))];
  show(config);
  refresh('status');
  setInterval(() => refresh('status'), 1000);
});
