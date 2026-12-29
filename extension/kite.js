// หลบมอน (kiting) แบบทดลอง: อ่านจุดแดงบนมินิแมพที่ผู้เล่นเห็น ก้าวหนีสั้น ๆ ด้วยปุ่ม WASD แล้วเปิด AUTO กลับทันที
// ไม่อ่านหรือแก้ข้อมูลภายในเกม ไม่ส่งคำสั่งไปเซิร์ฟเวอร์เอง
(() => {
  'use strict';
  window.__ncKite?.destroy();
  const CONFIG = {
    mode: 'off',        // off | danger = หลบเมื่อเลือดลดเร็ว | on = หลบทุกครั้งที่มอนประชิด
    near: 34,           // ระยะ (พิกเซลบนมินิแมพ) ที่ถือว่าประชิด
    sense: 70,          // จุดไกลกว่านี้ไม่เอามาคิดทิศ
    stepMs: 450,        // ก้าวครั้งละกี่มิลลิวินาที
    gapMs: 3500,        // เว้นให้ AUTO ยิงก่อนก้าวครั้งต่อไป
    minHp: 0.3,         // เลือดต่ำกว่านี้ไม่ก้าว ปล่อยให้ AUTO ดื่มยา
    dropHp: 0.12,       // โหมด danger: เลือดหายเกินสัดส่วนนี้ใน 2 วินาที
  };
  const DIRS = [['KeyD'], ['KeyD', 'KeyS'], ['KeyS'], ['KeyA', 'KeyS'], ['KeyA'], ['KeyA', 'KeyW'], ['KeyW'], ['KeyD', 'KeyW']]; // ทุก 45 องศา เริ่มจากขวา
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const q = s => document.querySelector(s);
  const auto = () => q('button[data-a="autoT"]');
  const autoOn = () => !!auto()?.classList.contains('on');
  const hp = () => { const m = /([\d,]+)\s*\/\s*([\d,]+)/.exec(q('[data-f="hpt"]')?.textContent || ''); return m ? +m[1].replace(/,/g, '') / +m[2].replace(/,/g, '') : NaN; };

  // จุดแดงบนมินิแมพ เทียบกับตัวเราที่อยู่กลางภาพ
  function dots() {
    const c = q('canvas[data-f="map"]');
    if (!c?.width) return [];
    const { width: w, height: h } = c, d = c.getContext('2d').getImageData(0, 0, w, h).data, found = [];
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (!(d[i] > 190 && d[i + 1] < 90 && d[i + 2] < 90)) continue;
      const g = found.find(p => Math.hypot(p.x - x, p.y - y) < 9);
      if (g) { g.x = (g.x * g.n + x) / (g.n + 1); g.y = (g.y * g.n + y) / (g.n + 1); g.n++; } else found.push({ x, y, n: 1 });
    }
    return found.filter(g => g.n > 2).map(g => ({ x: g.x - w / 2, y: g.y - h / 2 }));
  }

  // เลือกทิศที่จบแล้วห่างจากมอนมากที่สุด มอนใกล้มีน้ำหนักกว่า ข้ามทิศที่เพิ่งเดินแล้วติด
  function pickDir(list, banned = -1, step = 22) {
    let best = -1, low = Infinity;
    for (let k = 0; k < 8; k++) {
      if (k === banned) continue;
      const a = k * Math.PI / 4, px = Math.cos(a) * step, py = Math.sin(a) * step;
      const cost = list.reduce((s, p) => s + 1 / Math.max(4, Math.hypot(p.x - px, p.y - py)) ** 2, 0);
      if (cost < low) { low = cost; best = k; }
    }
    return best;
  }

  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { key: code[3].toLowerCase(), code, keyCode: code.charCodeAt(3), which: code.charCodeAt(3), bubbles: true }));
  const typing = () => /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  const stats = { steps: 0, blocked: 0, redUsed: 0, since: Date.now() };
  let alive = true, last = 0, banned = -1, trail = [], red = null;

  async function step(list) {
    const dir = pickDir(list, banned), keys = DIRS[dir];
    const before = Math.min(...list.map(p => Math.hypot(p.x, p.y)));
    try { keys.forEach(k => key('keydown', k)); await sleep(CONFIG.stepMs); }
    finally { keys.forEach(k => key('keyup', k)); }
    if (!autoOn()) auto()?.click();        // เดินแล้ว AUTO หลุดเสมอ ต้องเปิดกลับ
    stats.steps++;
    const after = Math.min(Infinity, ...dots().map(p => Math.hypot(p.x, p.y)));
    banned = after <= before ? dir : -1;   // ไม่ห่างขึ้น อาจติดกำแพง รอบหน้าเปลี่ยนทิศ
    if (banned >= 0) stats.blocked++;
  }

  const potions = () => { const l = [...document.querySelectorAll('button[aria-label^="ยาแดง"]')][0]?.getAttribute('aria-label') || '';
    const m = [...l.matchAll(/ยาแดง(?:เล็ก|กลาง|ใหญ่)\s+([\d,]+)/g)]; return m.length ? m.reduce((s, x) => s + +x[1].replace(/,/g, ''), 0) : null; };

  (async () => {
    while (alive) {
      await sleep(250);
      try {
        const n = potions(); if (n !== null) { if (red !== null && n < red) stats.redUsed += red - n; red = n; }
        const now = Date.now(), v = hp();
        trail = [...trail, { now, v }].filter(t => now - t.now < 2000);
        if (CONFIG.mode === 'off' || !window.__ncHelper?.status().running || !autoOn() || typing() || document.hidden) continue;
        if (now - last < CONFIG.gapMs || !(v > CONFIG.minHp)) continue;
        if (CONFIG.mode === 'danger' && !(Math.max(...trail.map(t => t.v)) - v > CONFIG.dropHp)) continue;
        const list = dots().filter(p => Math.hypot(p.x, p.y) < CONFIG.sense);
        if (!list.some(p => Math.hypot(p.x, p.y) < CONFIG.near)) continue;
        last = now;
        await step(list);
      } catch (e) { console.warn('[NC Kite]', e.message); await sleep(3000); }
    }
  })();

  window.__ncKite = { config: CONFIG, stats, logic: { dots, pickDir },
    reset() { Object.assign(stats, { steps: 0, blocked: 0, redUsed: 0, since: Date.now() }); },
    destroy() { alive = false; } };
})();
