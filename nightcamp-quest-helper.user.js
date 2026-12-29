// ==UserScript==
// @name         Night Camp Quest Helper
// @namespace    nightcamp-quest-helper
// @version      2.3.0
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
      // มือปืน (ปืนพกคู่) อาชีพอื่นไม่มีรหัสพวกนี้ สคริปต์จะข้ามไปเอง
      ['gs_mastery', 3], ['gs_triple', 5], ['gs_ricochet', 5], ['gs_triple', 10], ['gs_sixth', 10],
      ['gs_mastery', 10], ['gs_rapid', 10], ['gs_eye', 5], ['gs_stars', 5],
      ['ar_doubleshot', 10], ['double', 10], ['starshot', 5],
    ],
    autopilot: false,       // true = ไม่หยุดเมื่อเควสติด แต่สลับไปฟาร์มเก็บเลเวลแล้วกลับมาลองเควสใหม่ (ต้องมี AUTO Premium)
    autoEquip: true,        // ใส่ชุดที่เกมขึ้นว่าดีกว่า
    sellCommon: true,       // ตั้งให้ AUTO ขายของมีค่าทั่วไป
    sellMaxPrice: 100,      // ขายเฉพาะชนิดที่ราคาต่อชิ้นไม่เกินนี้ ของหายากเก็บไว้
    mapMargin: 5,           // เลเวลเราต้องสูงกว่าเลเวลต่ำสุดของแมพอย่างน้อยเท่านี้
    mapAhead: -2,           // เลเวลกลางของแมพต้องต่ำกว่าเราอย่างน้อย 2 (ค่าลบ = ต่ำกว่า) แมพช่วงกว้างมีมอนเก่งปน
    maxWalkMaps: 2,         // แมพที่วาร์ปไม่ได้ ยอมเดินผ่านไม่เกินกี่แมพ
    farmDeaths: 3,          // ตายครบใน 20 นาที ให้ย้ายแมพ
    retryQuestMinutes: 45,  // เควสติดแล้วฟาร์มกี่นาทีจึงลองใหม่ (หรือเลเวลขึ้น)
    upkeepMinutes: 6,       // ตรวจชุด รายการขาย และแมพ ทุกกี่นาที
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
  // เกมรุ่นปัจจุบันระบุปุ่มหลักด้วย data-a ส่วน aria-label เป็นของรุ่นเก่า
  const hud = (key, label) => { const b = document.querySelector(`button[data-a="${key}"]`); return visible(b) ? b : byLabel(label); };
  const waitFor = async (fn, ms = 3000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = fn(); if (v) return v; }
    return null;
  };

  // ---------- อ่านสถานะ ----------
  const autoOn = () => { const b = hud('autoT', 'ออโต้ฟาร์ม'); return !!b && b.classList.contains('on'); };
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
  const HUD = { 'สเตตัส': 'C', 'สกิล (K)': 'K' };
  const badge = l => { const m = /\+(\d+)/.exec(text(hud(HUD[l], l))); return m ? +m[1] : 0; };
  const deathButton = () => /หมดแรง/.test(document.body.innerText)
    ? buttons().find(b => /^กลับค่าย( \d+)?$/.test(text(b))) : null; // ปุ่มมีเลขนับถอยหลังต่อท้าย
  const humanCheck = () => [...document.querySelectorAll('iframe')]
    .some(f => visible(f) && /captcha|turnstile|challenges\.cloudflare/i.test(f.src));

  // ---------- ลงแต้ม ----------
  async function withWindow(label, selector, work) {
    const wasOpen = visible(document.querySelector(selector));
    if (!wasOpen) hud(HUD[label], label)?.click();
    const win = await waitFor(() => { const e = document.querySelector(selector); return visible(e) && e; });
    if (!win) return false;
    try { return await work(win); }
    finally { if (!wasOpen && visible(document.querySelector(selector))) hud(HUD[label], label)?.click(); }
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
    // หน้าต่างแสดงทีละอาชีพ จึงต้องจดว่าสกิลไหนอยู่แท็บไหน
    const win = document.querySelector('.sk').closest('.win') || document, where = {};
    const tabs = [...win.querySelectorAll('[data-tab]')].map(t => t.dataset.tab).filter(t => t !== 'jobs' && t !== 'shared');
    const open = async t => { win.querySelector(`[data-tab="${t}"]`)?.click(); await sleep(350); };
    for (const t of tabs) { await open(t); for (const e of document.querySelectorAll('.sk[data-id]')) where[e.dataset.id] = t; }
    for (const [id, target] of CONFIG.skillOrder) {
      if (tabs.length) { if (!where[id]) continue; if (!document.querySelector(`.sk[data-id="${id}"]`)) await open(where[id]); }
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

  // ---------- ฟาร์มเอง (autopilot) ----------
  const wins = () => [...document.querySelectorAll('.win')].filter(visible);
  const myLevel = () => num((/Lv\s*(\d+)/.exec(text(document.querySelector('[data-f="lvs"]'))) || [])[1]);
  const gateLevel = q => num((/(?:ฝึก|ฟาร์ม)ให้ถึง\s*Lv\s*(\d+)/.exec(q) || [])[1]) || 0;
  const autoWin = () => wins().find(w => w.querySelector('[data-pg="farm"]'));
  const bagWin = () => wins().find(w => /^กระเป๋า/.test(text(w)));

  // ปุ่มปิดของเกมไม่รับ click() อย่างเดียว ต้องส่งลำดับเมาส์ครบ
  async function closeWin(win) {
    const x = win?.querySelector('[data-sqb="close"]');
    if (!x) return;
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
      x.dispatchEvent(new (t[0] === 'p' ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, view: window, button: 0 }));
    await sleep(300);
  }
  async function inAuto(work) {
    if (!autoWin()) hud('autoS', 'ตั้งค่า AUTO')?.click();
    if (!await waitFor(autoWin)) return null;
    const tap = async (sel, wait = 500) => { const e = autoWin()?.querySelector(sel); if (!e) return false; e.click(); await sleep(wait); return true; };
    try { return await work(tap); } finally { await closeWin(autoWin()); }
  }

  // แถวแมพ: "ต้นลำธาร 80 Lv 20–28" วาร์ปได้, "ลำธารซุงติด 2 แมพ Lv 20–28" ต้องเดิน 2 แมพ
  function parseMap(id, t) {
    const lv = /Lv\s*(\d+)\s*[–-]\s*(\d+)/.exec(t);
    if (!lv) return null;
    const head = t.slice(0, lv.index).trim(), walk = /(\d+)\s*แมพ$/.exec(head);
    return { id, name: head.replace(/\s*\d+\s*(แมพ)?$/, ''), min: +lv[1], max: +lv[2], walk: walk ? +walk[1] : 0,
      reachable: !!walk || /\s\d+$/.test(head), dungeon: /ดันเจี้ยน/.test(t) };
  }
  function chooseMap(maps, level, current, banned = {}, now = Date.now()) {
    const score = m => (m.min + m.max) / 2 - m.walk;
    const ok = maps.filter(m => m && m.reachable && !m.dungeon && m.walk <= CONFIG.maxWalkMaps &&
      level >= m.min + CONFIG.mapMargin && (m.min + m.max) / 2 <= level + CONFIG.mapAhead && !(banned[m.id] > now));
    const best = ok.sort((a, b) => score(b) - score(a))[0], cur = ok.find(m => m.id === current);
    return cur && best && score(best) < score(cur) + 2 ? cur : best || null;   // ต่างกันนิดเดียวไม่ต้องย้าย
  }

  const farmMap = () => inAuto(async tap => {
    if (!await tap('[data-pg="farm"]')) return false;
    const list = () => autoWin()?.querySelector('[data-ap="mapf"]');
    if (!list()) await tap('[data-ap="farmpick"][data-ap-v="main"]', 800);
    if (!list()) return false;
    await tap('[data-ap="mapf"][data-ap-v="go"]', 700);
    const rows = [...autoWin().querySelectorAll('[data-ap="farmmap"]:not([data-ap-for])')];
    const seen = new Map();
    for (const e of rows) { const m = parseMap(e.dataset.apV, text(e)); if (m) seen.set(m.id, m); }
    const current = autoWin().querySelector('[data-ap="farmfav"]')?.dataset.apV || state.map;
    const pick = chooseMap([...seen.values()], myLevel(), current, state.banned);
    if (!pick) { log('ไม่พบแมพที่เหมาะ ใช้แมพเดิม'); state.map = current; }
    else {
      if (pick.id !== current) {
        await tap(`[data-ap="farmmap"][data-ap-v="${pick.id}"]:not([data-ap-for])`, 900);
        log(`ย้ายไปฟาร์ม ${pick.name} (Lv ${pick.min}-${pick.max})`);
      }
      state.map = pick.id; state.mapName = pick.name;
    }
    if (state.restart && autoOn()) { hud('autoT', 'ออโต้ฟาร์ม')?.click(); await waitFor(() => !autoOn()); }   // ออกจาก "AUTO เควส"
    state.restart = false;
    if (!autoOn()) { if (!await tap('.aw-go.start', 1500)) hud('autoT', 'ออโต้ฟาร์ม')?.click(); log('เริ่ม AUTO ฟาร์ม'); }
    return true;
  });

  // ตั้งให้รอบกลับเมืองขาย "ของมีค่า" ทั่วไป ไม่แตะของหายาก การ์ด รูน หรืออุปกรณ์
  const sellRules = () => inAuto(async tap => {
    if (!await tap('[data-pg="sfilter"]') || !await tap('[data-ap="ftab"][data-ap-v="mats"]')) return false;
    await tap('[data-ap="fscope"][data-ap-v="bag"]', 700);
    const SELL = '[data-ap="fate"][data-ap-v="sell"]';
    const price = e => {
      let row = e;
      while (row.parentElement && row.parentElement.querySelectorAll(SELL).length === 1) row = row.parentElement;
      return /หายาก|มหากาพย์|ตำนาน/.test(text(row)) ? NaN : num((/([\d,]+)\s*เหรียญ/.exec(text(row)) || [])[1]);
    };
    let n = 0;
    for (; n < 60; n++) {
      const e = [...autoWin()?.querySelectorAll(SELL) || []].find(x => /^mat_vp_/.test(x.dataset.apId) && !x.classList.contains('on') && price(x) <= CONFIG.sellMaxPrice);
      if (!e) break;
      const id = e.dataset.apId; e.click(); await sleep(250);
      if (!autoWin()?.querySelector(`${SELL}[data-ap-id="${id}"]`)?.classList.contains('on')) break;
    }
    if (n) log(`ตั้งขายของมีค่าเพิ่ม ${n} ชนิด`);
    return true;
  });

  async function equipBetter() {
    const wasOpen = !!bagWin();
    if (!wasOpen) hud('I', 'กระเป๋า')?.click();
    if (!await waitFor(bagWin)) return;
    bagWin().querySelector('[data-tab="gear"]')?.click(); await sleep(500);
    const tried = new Set();
    for (let i = 0; i < 8; i++) {
      const e = [...bagWin()?.querySelectorAll('button.sl') || []].find(x => visible(x) && x.querySelector('img[src*="wc_up"]') && !tried.has(x.dataset.k));
      if (!e) break;
      tried.add(e.dataset.k);
      const name = (e.getAttribute('aria-label') || '').split(' คะแนนชิ้น')[0].split(' · ')[0];
      e.click(); await sleep(800);
      const tip = wins().find(w => text(w).startsWith(name) && /ดีกว่าที่ใส่อยู่/.test(text(w)));
      const wear = tip && [...tip.querySelectorAll('button')].find(b => text(b) === 'สวมใส่' && !b.disabled);
      if (wear) { wear.click(); await sleep(900); log(`ใส่ ${name}`); }
      const left = wins().find(w => text(w).startsWith(name) && w.querySelector('[data-sqb="close"]'));
      if (left) await closeWin(left);
    }
    if (!wasOpen) { await closeWin(bagWin()); await closeWin(wins().find(w => /^สวมใส่/.test(text(w)))); }
  }

  async function spendPoints() {
    if (!CONFIG.autoPoints || Date.now() - state.lastPoints <= CONFIG.pointsEveryMs) return;
    state.lastPoints = Date.now();
    const now = `${badge('สเตตัส')}/${badge('สกิล (K)')}`;
    if (now === state.badge) return;      // เปิดหน้าต่างเฉพาะตอนแต้มเปลี่ยน
    if (badge('สเตตัส')) await addStats();
    if (badge('สกิล (K)')) await addSkills();
    state.badge = `${badge('สเตตัส')}/${badge('สกิล (K)')}`;
  }

  function toFarm(why, wait = true, gate = 0) {
    Object.assign(state, { mode: 'farm', lastUpkeep: 0, offAt: 0, deadSeen: false, restart: true, gate,
      questAt: wait ? Date.now() + CONFIG.retryQuestMinutes * 60000 : 0, questLevel: wait ? (myLevel() || 0) + 1 : 0 });
    log(`${why} ไปฟาร์มก่อน`); save(); paint();
  }
  function toQuest() {
    Object.assign(state, { mode: 'quest', needGo: true, lastGo: 0, deaths: 0, seen: '', seenAt: Date.now() });
    log('กลับไปทำเควส'); save(); paint();
  }
  const lowRed = () => { const red = redPotions(); return red !== null && red < Math.max(CONFIG.minRedPotions, 5); };

  async function farmTick() {
    const now = Date.now(), dead = !!deathButton();
    // AUTO Premium ฟื้นและเดินกลับเอง สคริปต์แค่นับ ถ้าค้างเกินนาทีหรือ AUTO ปิดอยู่จึงกดให้
    if (dead) {
      if (!state.deadSeen) {
        state.deadSeen = true; state.deadAt = now; state.deaths++;
        state.recent = [...state.recent, now].filter(t => now - t < 20 * 60000);
        log(`ตายตอนฟาร์ม ${state.recent.length} ครั้งใน 20 นาที`);
        if (state.recent.length >= CONFIG.farmDeaths && state.map) {
          state.banned[state.map] = now + 3 * 3600000; state.recent = []; state.lastUpkeep = 0;
          log(`${state.mapName || state.map} ยากไป พักแมพนี้ 3 ชั่วโมง`); save();
        }
      } else if (now - state.deadAt > (autoOn() ? 60000 : 3000)) { deathButton().click(); state.deadAt = now; }
      return;
    }
    state.deadSeen = false;

    await spendPoints();
    const level = myLevel();
    if (level && state.level && level > state.level) { log(`เลเวลอัปเป็น ${level}`); state.lastUpkeep = 0; }
    if (level) state.level = level;

    state.offAt = autoOn() ? 0 : state.offAt || now;
    const off = state.offAt && now - state.offAt > 20000;   // รอบกลับเมืองอาจปิด AUTO ชั่วครู่
    if (off || now - state.lastUpkeep > CONFIG.upkeepMinutes * 60000) {
      state.lastUpkeep = now; state.offAt = 0;
      const idle = !autoOn() || state.restart;
      if (idle) await farmMap();            // ให้ตัวละครสู้และดื่มยาก่อน แล้วค่อยเปิดหน้าต่างอื่น
      if (CONFIG.autoEquip) await equipBetter();
      if (CONFIG.sellCommon) await sellRules();
      if (state.running && !idle) await farmMap();
      save();
    }

    const gate = Math.max(gateLevel(questText()), state.gate);   // เกมซ่อนข้อความเลเวลเมื่อออกจากโหมดเควส จึงต้องจำไว้
    if (questText() && !lowRed() && level >= gate && (now > state.questAt || (state.questLevel && level >= state.questLevel))) toQuest();
  }

  // ---------- วงจรหลัก ----------
  const KEY = 'ncQuestHelper';
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ on: state.running, mode: state.mode, questAt: state.questAt,
    questLevel: state.questLevel, gate: state.gate, banned: state.banned, map: state.map, mapName: state.mapName })); } catch { /* เก็บไม่ได้ก็ทำงานต่อ */ } };
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const state = { running: false, run: 0, deaths: 0, lastGo: 0, needGo: false, lastPoints: 0, seen: '', seenAt: 0, badge: '',
    mode: 'quest', questAt: 0, questLevel: 0, banned: {}, map: '', mapName: '', recent: [], lastUpkeep: 0, offAt: 0, level: 0, deadSeen: false, deadAt: 0, restart: false, gate: 0, outAt: 0, enterAt: 0 };
  // autopilot สลับไปฟาร์ม ถ้าปิดอยู่ให้หยุดแบบเดิม
  const blocked = why => CONFIG.autopilot ? toFarm(why) : stop(why);

  // ยังไม่เห็นหน้าเล่น: ถ้าค้างหน้าเลือกตัวละครเกิน 8 วินาที กด "เข้าเล่น" ด้วยตัวที่เกมเลือกไว้ ไม่แตะหน้าล็อกอิน
  function enterGame() {
    const now = Date.now(), b = buttons().find(e => text(e) === 'เข้าเล่น');
    state.seenAt = now; state.level = 0; state.offAt = 0;
    if (!CONFIG.autopilot || !b) { state.outAt = 0; return; }
    state.outAt = state.outAt || now;
    if (now - state.outAt < 8000 || now - state.enterAt < 60000) return;
    state.enterAt = now; b.click(); log('กดเข้าเล่น');
  }

  async function tick() {
    if (humanCheck()) return stop('มีหน้าตรวจว่าเป็นมนุษย์ กรุณาทำเอง');
    if (!hud('autoT', 'ออโต้ฟาร์ม')) return enterGame();
    state.outAt = 0;
    if (state.mode === 'farm' && CONFIG.autopilot) {
      const talk = buttons().find(b => TALK.test(text(b)));
      if (talk) { talk.click(); return; }
      return farmTick();
    }

    const dead = deathButton();
    if (dead) {
      state.deaths++;
      dead.click();
      state.needGo = true;
      log(`หมดแรง ครั้งที่ ${state.deaths} กลับค่าย`);
      await sleep(5000);
      if (state.deaths >= CONFIG.maxDeaths) return blocked('ตายครบกำหนด ต้องเติมยาหรือเพิ่มเลเวล');
      return;
    }

    const talk = buttons().find(b => TALK.test(text(b)));
    if (talk) { log(`กด ${text(talk)}`); talk.click(); return; }

    const red = redPotions();
    if (CONFIG.autopilot && lowRed()) return toFarm(`ยาแดงเหลือ ${red} ขวด`, false);
    if (red !== null && red < CONFIG.minRedPotions) return stop(`ยาแดงเหลือ ${red} ขวด กลับไปเติมก่อน (AUTO ของเกมยังทำงานอยู่)`);

    const q = questText(), gate = gateLevel(q);
    if (CONFIG.autopilot && gate > myLevel()) return toFarm(`เควสรอ Lv ${gate}`, false, gate);
    if (progress(q) !== state.seen || waitingForTime(q)) { state.seen = progress(q); state.seenAt = Date.now(); }
    else if (Date.now() - state.seenAt > CONFIG.stuckMinutes * 60000) return blocked('เควสไม่ขยับ อาจต้องทำเอง เช่น เลือกคำตอบหรือซื้อของ');

    await spendPoints();

    // needGo = ยังไม่ได้สลับจากโหมดฟาร์มมาเป็นเควส
    if ((state.needGo || !autoOn()) && Date.now() - state.lastGo > CONFIG.goCooldownMs) go();
  }

  function go() {
    const b = buttons().find(e => e.classList.contains('wkb') && text(e) === 'พาไป');
    if (b) { b.click(); state.lastGo = Date.now(); state.needGo = false; log('พาไปจุดเควส'); }
  }

  async function start(resume = false) {
    if (state.running) return;
    const old = CONFIG.autopilot ? saved() : {};
    Object.assign(state, { mode: resume === true && old.mode === 'farm' ? 'farm' : 'quest', questAt: old.questAt || 0, questLevel: old.questLevel || 0, gate: old.gate || 0,
      banned: old.banned || {}, map: old.map || '', mapName: old.mapName || '', recent: [], lastUpkeep: 0, offAt: 0, level: 0 });
    const run = ++state.run;
    Object.assign(state, { running: true, needGo: true, lastGo: 0, deaths: 0, seen: '', seenAt: Date.now(), lastPoints: 0, badge: '' });
    paint(); save(); log(resume === true ? 'ทำต่อจากเดิม' : 'เริ่มทำเควส');
    let errors = 0;
    while (state.running && run === state.run) {
      try { await tick(); errors = 0; } catch (e) { console.error('[NC Helper]', e); if (++errors >= 5 || !CONFIG.autopilot) stop(`ผิดพลาด: ${e.message}`); else log(`ผิดพลาด: ${e.message} ลองใหม่`); }
      await sleep(CONFIG.tickMs);
    }
  }
  function stop(why = 'หยุดแล้ว') { state.running = false; save(); log(why); paint(); }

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
    toggle.textContent = state.running ? `หยุดสคริปต์ (Alt+Q) · ${state.mode === 'farm' ? 'ฟาร์ม' : 'เควส'}` : 'เริ่มทำเควส (Alt+Q)';
    toggle.style.background = state.running ? '#ff9c9c' : '#ffcf4d';
  }
  const flip = () => state.running ? stop() : start();
  const onKey = e => { if (e.altKey && e.code === 'KeyQ') { e.preventDefault(); flip(); } };
  toggle.addEventListener('click', () => flip());
  // กันไม่ให้คลิกบนแผงทะลุไปสั่งตัวละคร
  ['pointerdown', 'mousedown', 'click', 'contextmenu'].forEach(t => panel.addEventListener(t, e => e.stopPropagation()));
  addEventListener('keydown', onKey);
  document.body.append(panel);
  paint();

  window.__ncHelper = {
    start, stop, config: CONFIG, history, version: '2.3.0',
    resume() { if (!state.running && CONFIG.autopilot && saved().on) start(true); },
    status: () => ({ ...state, auto: autoOn(), red: redPotions(), quest: questText(), level: myLevel() }),
    logic: { parseMap, chooseMap, gateLevel },
    test: { addStats: () => { state.running = true; return addStats().finally(() => { state.running = false; }); },
            addSkills: () => { state.running = true; return addSkills().finally(() => { state.running = false; }); } },
    destroy() { state.running = false; removeEventListener('keydown', onKey); panel.remove(); },
  };
})();
