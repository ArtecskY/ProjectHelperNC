// รันในหน้าเกม (MAIN world) ต่อจาก helper.js: รับคำสั่งจาก bridge.js แล้วสั่ง window.__ncHelper
(() => {
  'use strict';
  if (window.__ncPage) return;
  window.__ncPage = true;
  const GATE = /(?:ฝึก|ฟาร์ม)ให้ถึง\s*Lv\s*(\d+)\s*ก่อน/;
  const STATS = ['str', 'agi', 'vit', 'int', 'dex', 'luk'];
  const H = () => window.__ncHelper;
  const int = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;

  // รับเฉพาะค่าที่รูปแบบถูกต้อง ค่าที่ผิดใช้ค่าเดิมของสคริปต์
  function configure(c) {
    const cfg = H().config;
    if (!c || typeof c !== 'object') return;
    if (Array.isArray(c.statOrder)) cfg.statOrder = c.statOrder.filter(k => STATS.includes(k));
    if (Array.isArray(c.skillOrder)) cfg.skillOrder = c.skillOrder
      .filter(s => Array.isArray(s) && /^[A-Za-z0-9_]+$/.test(s[0]) && Number.isInteger(s[1]) && s[1] > 0 && s[1] <= 20);
    if (typeof c.autoPoints === 'boolean') cfg.autoPoints = c.autoPoints;
    cfg.minRedPotions = int(c.minRedPotions, 0, 999, cfg.minRedPotions);
    cfg.maxDeaths = int(c.maxDeaths, 1, 99, cfg.maxDeaths);
    cfg.stuckMinutes = int(c.stuckMinutes, 1, 600, cfg.stuckMinutes);
  }

  function status() {
    const h = H();
    if (!h) return { loaded: false };
    const s = h.status(), gate = GATE.exec(s.quest || '');
    return { loaded: true, running: s.running, auto: s.auto, red: s.red, quest: s.quest, deaths: s.deaths,
      gate: gate ? +gate[1] : 0, history: h.history.slice(-200) };
  }

  // เควสหลักบังคับเลเวล: หยุดสคริปต์ ไม่ให้ AUTO เดินเข้าแมพที่เก่งเกิน
  setInterval(() => {
    const h = H(); if (!h) return;
    const s = h.status(), gate = GATE.exec(s.quest || '');
    if (s.running && gate) h.stop(`เควสรอ Lv ${gate[1]} หยุดไว้ก่อน ฟาร์มให้ถึงแล้วกดเริ่มใหม่`);
  }, 2000);

  addEventListener('message', e => {
    const m = e.data;
    if (e.source !== window || !m || m.from !== 'nc-ext') return;
    const h = H();
    if (h) {
      if (m.cmd === 'configure') configure(m.config);
      if (m.cmd === 'start') { configure(m.config); h.start(); }
      if (m.cmd === 'stop') h.stop('หยุดจากหน้าต่างส่วนขยาย');
    }
    window.postMessage({ from: 'nc-page', id: m.id, status: status() }, location.origin);
  });
})();
