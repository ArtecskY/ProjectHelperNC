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
let config = DEFAULT, history = [], known = {}, catalog = [], cat = {};
// ข้อมูลสกิล [ชื่อ, เลเวลตอนนี้, เลเวลสูงสุด, รูป]: ของตัวละครนี้ (known) มาก่อน ไม่มีก็ใช้ตารางทุกอาชีพของเกม (cat)
const info = id => known[id] || cat[id] || [id, 0, 0, ''];
const plan = { stats: [], skills: [] };      // แผนที่กำลังแก้ในหน้านี้: [สเตตัส, เป้าหมายหรือ undefined] และ [รหัสสกิล, เลเวล]

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
function tools(list, i, draw) {
  const move = d => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; draw(); };
  return [el('button', { className: 'mini up', textContent: '▲', title: 'เลื่อนขึ้น', onclick: () => move(-1) }),
    el('button', { className: 'mini down', textContent: '▼', title: 'เลื่อนลง', onclick: () => move(1) }),
    el('button', { className: 'mini del', textContent: '✕', title: 'ลบขั้นนี้', onclick: () => { list.splice(i, 1); draw(); } })];
}
function icon(id) {
  const img = el('img', { className: 'ico', alt: '' }), hide = () => { img.style.visibility = 'hidden'; };
  img.onerror = hide;
  const src = known[id]?.[3] || cat[id]?.[3];
  if (src) img.src = src; else hide();
  return img;
}
function drawStats() {
  $('statPlan').replaceChildren(...plan.stats.map((s, i) => {
    const pick = el('select', { onchange: () => { s[0] = pick.value; } }, ...STATS.map(k => el('option', { value: k, textContent: k.toUpperCase() })));
    pick.value = s[0];
    const goal = el('input', { type: 'number', min: 1, max: 999, placeholder: 'จนชนเพดาน', value: s[1] ?? '',
      oninput: () => { s[1] = goal.value === '' ? undefined : Number(goal.value); } });
    return el('div', { className: 'item' }, el('span', { className: 'no', textContent: i + 1 }), pick, 'ถึง', goal, ...tools(plan.stats, i, drawStats));
  }));
}
function drawSkills() {
  $('skillPlan').replaceChildren(...plan.skills.map((s, i) => {
    const [name, , max] = info(s[0]);
    const lv = el('b', { className: 'lv', textContent: `Lv ${s[1]}` });
    const bar = el('input', { type: 'range', min: 1, max: Math.max(max || 10, s[1]), value: s[1], oninput: () => { s[1] = +bar.value; lv.textContent = `Lv ${s[1]}`; } });
    return el('div', { className: 'item' }, el('span', { className: 'no', textContent: i + 1 }), icon(s[0]),
      el('span', { className: 'name', textContent: name, title: s[0] }), bar, lv, ...tools(plan.skills, i, drawSkills));
  }));
}

function show(c) {
  for (const k of FLAGS) $(k).checked = c[k];
  $('kite').value = c.kite;
  plan.stats = c.statOrder.map(s => [].concat(s));
  plan.skills = c.skillOrder.map(s => [...s]);
  drawStats(); drawSkills();
  for (const k of ['minRedPotions', 'maxDeaths', 'stuckMinutes', 'sellMaxPrice', 'mapMargin']) $(k).value = c[k];
}

// อ่านค่าจากฟอร์ม ถ้าผิดรูปแบบให้โยนข้อความบอกผู้ใช้
function read() {
  const statOrder = plan.stats.map(([k, goal], i) => {
    if (goal === undefined) return k;
    if (!Number.isInteger(goal) || goal < 1 || goal > 999) throw new Error(`เป้าหมายสเตตัสขั้นที่ ${i + 1} ต้องเป็นจำนวนเต็ม 1-999 หรือเว้นว่าง`);
    return [k, goal];
  });
  const skillOrder = plan.skills.map(s => [s[0], s[1]]);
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
    if (s.version) $('version').textContent = `รุ่น ${s.version}`;
    state += ` · AUTO ${s.auto ? 'เปิด' : 'ปิด'} · ยาแดง ${Number.isNaN(s.red) || s.red == null ? '?' : s.red}`;
    history = s.history || [];
    listSkills(s.skills || {});
    if (s.catalog?.length) { setCatalog(s.catalog); chrome.storage.local.set({ catalog: s.catalog }); }
    $('quest').textContent = s.quest ? `เควส: ${s.quest}` : '';
    const box = $('log'), atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
    box.textContent = history.join('\n');
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  $('state').textContent = state;
  $('start').disabled = !ready || s.running;
  $('stop').disabled = !ready || !s.running;
}

// ปุ่มสกิลที่เกมแสดงให้ตัวละครนี้ (รูป ชื่อ เลเวลตอนนี้) กดแล้วเพิ่มเป็นขั้นใหม่ท้ายแผนที่เลเวลสูงสุด
let listed = '';
function listSkills(skills) {
  const key = JSON.stringify(skills);
  if (key === listed) return;
  listed = key; known = skills;
  drawSkills(); drawJobs();
}
// เส้นทางอาชีพ ขั้น 1 ถึง 3: ขั้นถัดไปโชว์เฉพาะอาชีพที่ต่อจากขั้นก่อนได้ ช่องที่ผู้ใช้ยังไม่เคยเลือกจะเดาจากสกิลที่ตัวละครมี
const JOBSEL = ['job1', 'job2', 'job3'];
let path = [];
function drawJobs() {
  $('jobRow').hidden = !catalog.length;
  const score = j => j.skills.filter(s => s[0] in known).length;
  let parent = '';
  JOBSEL.forEach((sel, i) => {
    const box = $(sel), kids = catalog.filter(j => j.tier === i + 1 && (i === 0 || j.from === parent));
    box.replaceChildren(el('option', { value: '', textContent: `ขั้น ${i + 1}: ยังไม่เลือก` }), ...kids.map(j => el('option', { value: j.id, textContent: j.name })));
    const best = [...kids].sort((a, b) => score(b) - score(a))[0];
    box.value = path[i] !== undefined && (path[i] === '' || kids.some(j => j.id === path[i])) ? path[i] : best && score(best) ? best.id : '';
    box.disabled = !kids.length;
    parent = box.value || '-';
  });
  drawTiles();
}
// ปุ่มสกิลแยกตามอาชีพในเส้นทาง ถ้ายังไม่มีตารางของเกมก็โชว์เฉพาะสกิลที่ตัวละครนี้มี
function drawTiles() {
  const jobs = [catalog.find(j => j.tier === 0), ...JOBSEL.map(sel => catalog.find(j => j.id === $(sel).value))].filter(Boolean);
  const groups = jobs.length ? jobs.map(j => [j.name, j.skills.map(s => s[0])]) : [['สกิลของตัวละครนี้', Object.keys(known)]];
  $('skillList').replaceChildren(...groups.filter(g => g[1].length).flatMap(([title, ids]) => [el('div', { className: 'grp', textContent: title }),
    el('div', { className: 'tiles' }, ...ids.map(id => {
      const [name, lv, max] = info(id), mine = id in known;
      return el('button', { title: id, className: mine && max && lv >= max ? 'done' : '', onclick: () => { plan.skills.push([id, max || 10]); drawSkills(); } },
        icon(id), mine ? `${name} ${lv}/${max || '?'}` : `${name} (สูงสุด ${max || '?'})`);
    }))]));
}
function setCatalog(list) {
  if (!Array.isArray(list) || !list.length) return;
  catalog = list;
  cat = Object.fromEntries(list.flatMap(j => j.skills.map(([id, name, max, pic]) => [id, [name, 0, max, pic]])));
  drawSkills(); drawJobs();
}

const refresh = cmd => send(cmd).then(paint);

$('start').onclick = () => refresh('start');
$('stop').onclick = () => refresh('stop');
$('archer').onclick = () => show(DEFAULT);
$('scan').onclick = () => refresh('skills');
JOBSEL.forEach((sel, i) => { $(sel).onchange = () => { path[i] = $(sel).value; path.length = i + 1; chrome.storage.local.set({ jobPath: path }); drawJobs(); }; });
$('addStat').onclick = () => { plan.stats.push(['dex', undefined]); drawStats(); };
$('copy').onclick = () => navigator.clipboard.writeText(history.join('\n'));
// บันทึกย้อนหลังเป็นตาราง วางลง Excel หรือส่งให้คนช่วยดูได้
$('journal').onclick = async () => {
  const rows = (await send('journal')).journal || [], cols = ['lv', 'xp', 'job', 'hp', 'red', 'coins', 'zone', 'mode', 'auto', 'ev'];
  await navigator.clipboard.writeText(['time', ...cols].join('\t') + '\n' + rows.map(r => [new Date(r.t).toLocaleString('sv'), ...cols.map(c => r[c] ?? '')].join('\t')).join('\n'));
  $('journal').textContent = `คัดลอกแล้ว ${rows.length} แถว`;
};
$('save').onclick = async () => {
  try { config = read(); } catch (e) { $('error').textContent = e.message; return; }
  $('error').textContent = '';
  await chrome.storage.local.set({ config });
  await refresh('configure');
  $('save').textContent = 'บันทึกแล้ว';
  setTimeout(() => { $('save').textContent = 'บันทึก'; }, 1200);
};

chrome.storage.local.get(['config', 'catalog', 'jobPath']).then(({ config: saved, catalog: list, jobPath }) => {
  if (Array.isArray(jobPath)) path = jobPath;
  setCatalog(list);
  config = { ...DEFAULT, ...saved };
  // ค่าที่บันทึกจากรุ่น 1 ไม่มีสกิลชุดหลัง เติมต่อท้ายให้
  if (saved && saved.autopilot === undefined) config.skillOrder = [...config.skillOrder, ...DEFAULT.skillOrder.filter(d => !config.skillOrder.some(s => s[0] === d[0]))];
  show(config);
  refresh('status');
  setInterval(() => refresh('status'), 1000);
});
