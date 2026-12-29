// ==UserScript==
// @name         Night Camp Quest Helper
// @namespace    nightcamp-quest-helper
// @version      1.1.0
// @description  ช่วยกดบทสนทนา รับ/ส่งเควส เดินเควส และลงแต้ม โดยใช้ AUTO ของเกม
// @match        https://play.nightcamp.app/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
(() => {
  'use strict';
  if (window.__ncHelper) window.__ncHelper.destroy();

  // ---------- ตั้งค่า ----------
  const CONFIG = {
    tickMs: 900,            // ตรวจหน้าจอทุกกี่มิลลิวินาที
    goCooldownMs: 8000,     // เว้นระยะก่อนกด "พาไป" ซ้ำ
    pointsEveryMs: 20000,   // ตรวจแต้มทุกกี่มิลลิวินาที
    autoPoints: true,       // ลงสเตตัสและสกิลให้
    minRedPotions: 20,      // ยาแดงต่ำกว่านี้ให้หยุดและแจ้ง
    maxDeaths: 2,           // ตายครบกี่ครั้งให้หยุด
    stuckMinutes: 10,       // เควสไม่ขยับกี่นาทีให้หยุด (ไม่นับเควสที่รอกลางวัน/กลางคืน)
    statOrder: ['dex', 'agi', 'luk', 'vit'],   // ลงตัวแรกที่ยังไม่ชนเพดานของเลเวล
    skillOrder: [           // [รหัสสกิล, เลเวลเป้าหมาย] ค่าตั้งต้นสำหรับนักธนู
      ['ar_bowmastery', 10], ['gale', 10], ['ar_owl', 10],
      ['ar_concentrate', 5], ['shower', 10],
    ],
  };

  // กดได้เฉพาะปุ่มที่ข้อความตรงกับรายการนี้ทั้งข้อความ
  const TALK = /^(ต่อไป|ไปต่อ|รับเควส|ส่งเควส|รับรางวัล)( ?[▷▶►])?$/;

  // ---------- ตัวช่วย ----------
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const text = e => (e?.innerText || e?.textContent || '').replace(/\s+/g, ' ').trim();
  const num = s => { const m = /-?\d+(\.\d+)?/.exec(String(s).replace(/,/g, '')); return m ? +m[0] : NaN; };
  const visible = e => {
    if (!e) return false;
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const buttons = () => [...document.querySelectorAll('button')].filter(b => !b.disabled && visible(b));
  const byLabel = l => buttons().find(b => (b.getAttribute('aria-label') || '').startsWith(l));
  const waitFor = async (fn, ms = 3000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = fn(); if (v) return v; }
    return null;
  };

  // ---------- อ่านสถานะ ----------
  const autoOn = () => { const b = byLabel('ออโต้ฟาร์ม'); return !!b && b.classList.contains('on'); };
  const questText = () => text(document.querySelector('.wkr.step'));
  const waitingForTime = q => /(ดรอปเฉพาะ(กลางวัน|กลางคืน))/.test(q);
  // ตัดเวลาที่เปลี่ยนตลอดออก เหลือเฉพาะความคืบหน้าจริง
  const progress = q => q.replace(/อีก(ไม่ถึง)?\s*\d+\s*นาที\S*/g, '');
  const redPotions = () => {
    const b = byLabel('ยาแดง');
    if (!b) return null;
    const found = [...b.getAttribute('aria-label').matchAll(/ยาแดง(?:เล็ก|กลาง|ใหญ่)\s+([\d,]+)/g)];
    return found.length ? found.reduce((s, m) => s + num(m[1]), 0) : null;
  };
  const badge = l => { const m = /\+(\d+)/.exec(text(byLabel(l))); return m ? +m[1] : 0; };
  const deathButton = () => /หมดแรง/.test(document.body.innerText)
    ? buttons().find(b => /^กลับค่าย( \d+)?$/.test(text(b))) : null; // ปุ่มมีเลขนับถอยหลังต่อท้าย
  const humanCheck = () => [...document.querySelectorAll('iframe')]
    .some(f => visible(f) && /captcha|turnstile|challenges\.cloudflare/i.test(f.src));

  // ---------- ลงแต้ม ----------
  async function withWindow(label, selector, work) {
    const wasOpen = visible(document.querySelector(selector));
    if (!wasOpen) { byLabel(label)?.click(); }
    const win = await waitFor(() => { const e = document.querySelector(selector); return visible(e) && e; });
    if (!win) return false;
    try { return await work(win); }
    finally { if (!wasOpen && visible(document.querySelector(selector))) byLabel(label)?.click(); }
  }

  // หน้าต่างสเตตัสจริงคือ .ws-stats ส่วน .sw-win เป็นแผงเก่าที่ซ่อนอยู่และไม่มีตัวเลข
  const addStats = () => withWindow('สเตตัส', '.ws-stats', async page => {
    const read = k => {
      const row = page.querySelector(`.sr[data-k="${k}"]`);
      return { total: num(text(row?.querySelector('.v'))) + (num(text(row?.querySelector('.gv'))) || 0),
        cost: num(text(row?.querySelector('.cs'))), plus: row?.querySelector('[data-plus]') };
    };
    const left = () => num(text(page.querySelector('.ws-left')));
    const cap = num((/เพดานสเตตัส[^:]*:\s*([\d.]+)/.exec(text(page.closest('.win') || page)) || [])[1]);
    const added = [];
    for (const k of CONFIG.statOrder) {
      let n = 0, capped = false;
      for (; n < 30 && state.running; n++) {
        const s = read(k), had = left();
        if (!s.plus || Number.isNaN(s.cost) || (cap && s.total >= cap)) { capped = true; break; }
        if (!(had >= s.cost)) break;
        s.plus.click(); await sleep(400);
        if (left() === had) break;
      }
      if (n) added.push(`${k.toUpperCase()} +${n}`);
      if (!capped) break;        // ตัวนี้ยังไม่ชนเพดาน เก็บแต้มที่เหลือไว้ให้ตัวนี้ ไม่ข้ามไปตัวรอง
    }
    if (added.length) log(`ลงสเตตัส ${added.join(' ')}`);
    return true;
  });

  const addSkills = () => withWindow('สกิล (K)', '.sk', async () => {
    const level = id => num((/Lv\s*(\d+)/.exec(text(document.querySelector(`.sk[data-id="${id}"] .lv`))) || [])[1]);
    for (const [id, target] of CONFIG.skillOrder) {
      for (let i = 0; i < 10 && state.running; i++) {
        const before = level(id), plus = document.querySelector(`.sk [data-plus="${id}"]`);
        if (!plus || plus.disabled || !(before < target)) break;
        plus.click(); await sleep(350);
        if (level(id) === before) break;
        log(`อัปสกิล ${text(document.querySelector(`.sk[data-id="${id}"] .n`))} เป็น Lv ${level(id)}`);
        if (!badge('สกิล (K)')) return true;
      }
    }
    return true;
  });

  // ---------- วงจรหลัก ----------
  const state = { running: false, run: 0, deaths: 0, lastGo: 0, needGo: false, lastPoints: 0, seen: '', seenAt: 0, badge: '' };

  async function tick() {
    if (humanCheck()) return stop('มีหน้าตรวจว่าเป็นมนุษย์ กรุณาทำเอง');

    const dead = deathButton();
    if (dead) {
      state.deaths++;
      dead.click();
      state.needGo = true;
      log(`หมดแรง ครั้งที่ ${state.deaths} กลับค่าย`);
      await sleep(5000);
      if (state.deaths >= CONFIG.maxDeaths) return stop('ตายครบกำหนด ลองเติมยาหรือเพิ่มเลเวลก่อน');
      return;
    }

    const talk = buttons().find(b => TALK.test(text(b)));
    if (talk) { log(`กด ${text(talk)}`); talk.click(); return; }

    const red = redPotions();
    if (red !== null && red < CONFIG.minRedPotions) return stop(`ยาแดงเหลือ ${red} ขวด กลับไปเติมก่อน (AUTO ของเกมยังทำงานอยู่)`);

    const q = questText();
    if (progress(q) !== state.seen || waitingForTime(q)) { state.seen = progress(q); state.seenAt = Date.now(); }
    else if (Date.now() - state.seenAt > CONFIG.stuckMinutes * 60000) return stop('เควสไม่ขยับ อาจต้องทำเอง เช่น เลือกคำตอบหรือซื้อของ');

    if (CONFIG.autoPoints && Date.now() - state.lastPoints > CONFIG.pointsEveryMs) {
      state.lastPoints = Date.now();
      const now = `${badge('สเตตัส')}/${badge('สกิล (K)')}`;
      if (now !== state.badge) {          // เปิดหน้าต่างเฉพาะตอนแต้มเปลี่ยน
        if (badge('สเตตัส')) await addStats();
        if (badge('สกิล (K)')) await addSkills();
        state.badge = `${badge('สเตตัส')}/${badge('สกิล (K)')}`;
      }
    }

    // needGo = ยังไม่ได้สลับจากโหมดฟาร์มมาเป็นเควส
    if ((state.needGo || !autoOn()) && Date.now() - state.lastGo > CONFIG.goCooldownMs) go();
  }

  function go() {
    const b = buttons().find(e => e.classList.contains('wkb') && text(e) === 'พาไป');
    if (b) { b.click(); state.lastGo = Date.now(); state.needGo = false; log('พาไปจุดเควส'); }
  }

  async function start() {
    if (state.running) return;
    const run = ++state.run;
    Object.assign(state, { running: true, needGo: true, lastGo: 0, deaths: 0, seen: '', seenAt: Date.now(), lastPoints: 0, badge: '' });
    paint(); log('เริ่มทำเควส');
    while (state.running && run === state.run) {
      try { await tick(); } catch (e) { console.error('[NC Helper]', e); stop(`ผิดพลาด: ${e.message}`); }
      await sleep(CONFIG.tickMs);
    }
  }
  function stop(why = 'หยุดแล้ว') { state.running = false; log(why); paint(); }

  // ---------- แผงควบคุม ----------
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:64px;bottom:12px;z-index:2147483000;width:250px;padding:8px;background:#141c3ce6;color:#fff;font:12px/1.5 sans-serif;border:1px solid #5b74c9;border-radius:6px';
  const toggle = document.createElement('button');
  toggle.style.cssText = 'width:100%;padding:5px;border:0;border-radius:4px;font-weight:700;cursor:pointer;color:#14203f';
  const lines = document.createElement('div');
  lines.style.cssText = 'margin-top:6px;white-space:pre-wrap';
  panel.append(toggle, lines);
  const history = [];
  function log(m) {
    history.push(`${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} ${m}`);
    if (history.length > 200) history.shift();
    lines.textContent = history.slice(-4).join('\n');
  }
  function paint() {
    toggle.textContent = state.running ? 'หยุดสคริปต์ (Alt+Q)' : 'เริ่มทำเควส (Alt+Q)';
    toggle.style.background = state.running ? '#ff9c9c' : '#ffcf4d';
  }
  const flip = () => state.running ? stop() : start();
  const onKey = e => { if (e.altKey && e.code === 'KeyQ') { e.preventDefault(); flip(); } };
  toggle.addEventListener('click', flip);
  // กันไม่ให้คลิกบนแผงทะลุไปสั่งตัวละคร
  ['pointerdown', 'mousedown', 'click', 'contextmenu'].forEach(t => panel.addEventListener(t, e => e.stopPropagation()));
  addEventListener('keydown', onKey);
  document.body.append(panel);
  paint();

  window.__ncHelper = {
    start, stop, config: CONFIG, history,
    status: () => ({ ...state, auto: autoOn(), red: redPotions(), quest: questText() }),
    test: { addStats: () => { state.running = true; return addStats().finally(() => { state.running = false; }); },
            addSkills: () => { state.running = true; return addSkills().finally(() => { state.running = false; }); } },
    destroy() { state.running = false; removeEventListener('keydown', onKey); panel.remove(); },
  };
})();
