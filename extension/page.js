// รันในหน้าเกม (MAIN world) ต่อจาก helper.js: รับคำสั่งจาก bridge.js แล้วสั่ง window.__ncHelper
(() => {
  'use strict';
  window.__ncPage?.abort?.();             // รุ่นใหม่ถูกใส่ทับ ให้ตัวเก่าเลิกฟังคำสั่ง
  const life = window.__ncPage = new AbortController();
  const H = () => window.__ncHelper;
  H().config.autopilot = true;          // ส่วนขยายทำงานเองเป็นค่าเริ่มต้น ปิดได้ในหน้าตั้งค่า
  const STATS = ['str', 'agi', 'vit', 'int', 'dex', 'luk'];
  const int = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;

  // รับเฉพาะค่าที่รูปแบบถูกต้อง ค่าที่ผิดใช้ค่าเดิมของสคริปต์
  function configure(c) {
    const cfg = H().config;
    if (!c || typeof c !== 'object') return;
    // ขั้นของแผนสเตตัส: 'dex' (ลงจนชนเพดาน) หรือ ['dex', 50] (ลงจนค่าพื้นฐานถึง 50)
    if (Array.isArray(c.statOrder)) cfg.statOrder = c.statOrder.filter(k => STATS.includes(k) ||
      (Array.isArray(k) && STATS.includes(k[0]) && Number.isInteger(k[1]) && k[1] > 0 && k[1] <= 999));
    if (Array.isArray(c.skillOrder)) cfg.skillOrder = c.skillOrder
      .filter(s => Array.isArray(s) && /^[A-Za-z0-9_]+$/.test(s[0]) && Number.isInteger(s[1]) && s[1] > 0 && s[1] <= 20);
    for (const k of ['autoPoints', 'autopilot', 'autoEquip', 'sellCommon']) if (typeof c[k] === 'boolean') cfg[k] = c[k];
    if (['off', 'danger', 'on'].includes(c.kite) && window.__ncKite) window.__ncKite.config.mode = c.kite;
    cfg.sellMaxPrice = int(c.sellMaxPrice, 0, 200, cfg.sellMaxPrice);
    cfg.mapMargin = int(c.mapMargin, 0, 20, cfg.mapMargin);
    cfg.minRedPotions = int(c.minRedPotions, 0, 999, cfg.minRedPotions);
    cfg.maxDeaths = int(c.maxDeaths, 1, 99, cfg.maxDeaths);
    cfg.stuckMinutes = int(c.stuckMinutes, 1, 600, cfg.stuckMinutes);
  }

  function status(full) {
    const h = H();
    if (!h) return { loaded: false };
    if (full) return { loaded: true, journal: h.journal };
    const s = h.status(), gate = h.logic.gateLevel(s.quest || "");
    return { loaded: true, running: s.running, auto: s.auto, red: s.red, quest: s.quest, deaths: s.deaths,
      mode: s.mode, map: s.mapName, level: s.level, version: h.version, skills: h.skills,
      kite: window.__ncKite && { mode: window.__ncKite.config.mode, ...window.__ncKite.stats },
      gate, history: h.history.slice(-200) };
  }

  addEventListener('message', e => {
    const m = e.data;
    if (e.source !== window || !m || m.from !== 'nc-ext') return;
    const h = H();
    if (h) {
      if (m.cmd === 'configure') configure(m.config);
      if (m.cmd === 'resume') { configure(m.config); h.resume(); }
      if (m.cmd === 'start') { configure(m.config); h.start(); }
      if (m.cmd === 'stop') h.stop('หยุดจากหน้าต่างส่วนขยาย');
      if (m.cmd === 'skills') void h.scanSkills();      // เปิดหน้าต่างสกิลอ่านรายชื่อ ผลไปกับ status รอบถัดไป
    }
    const s = status(m.cmd === 'journal');
    if (m.cmd === 'skills' && h) s.catalog = h.catalog();      // สกิลทุกอาชีพ ส่งเฉพาะตอนขอเพราะก้อนใหญ่
    window.postMessage({ from: 'nc-page', id: m.id, status: s }, location.origin);
  }, { signal: life.signal });
})();
