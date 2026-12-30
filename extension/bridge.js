// รันฝั่งส่วนขยาย (isolated world): ส่งคำสั่งจาก popup เข้าหน้าเกม และส่งค่าที่บันทึกไว้ให้สคริปต์
(() => {
  'use strict';
  let seq = 0;
  const waiting = new Map();

  addEventListener('message', e => {
    const m = e.data;
    if (e.source !== window || !m || m.from !== 'nc-page') return;
    const done = waiting.get(m.id);
    if (done) { waiting.delete(m.id); done(m.status); }
  });

  function ask(cmd, config) {
    return new Promise(resolve => {
      const id = ++seq;
      waiting.set(id, resolve);
      window.postMessage({ from: 'nc-ext', id, cmd, config }, location.origin);
      setTimeout(() => { if (waiting.delete(id)) resolve({ loaded: false }); }, 1500);
    });
  }

  chrome.runtime.onMessage.addListener((m, _sender, reply) => {
    if (!m || !['status', 'start', 'stop', 'configure', 'journal', 'skills'].includes(m.cmd)) return;
    ask(m.cmd, m.config).then(reply);
    return true;
  });

  chrome.storage.local.get('config').then(({ config }) => ask('resume', config))   // โหลดหน้าใหม่แล้วทำต่อเองถ้าก่อนหน้านี้เปิดไว้
    .then(() => chrome.runtime.sendMessage({ hello: true })).catch(() => {});       // บอก background ให้ใส่แพตช์จากเซิร์ฟเวอร์ (ถ้ามี)
})();
