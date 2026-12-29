"""อ่านหน้าเกมและสั่งสคริปต์ในหน้าเกม ตัวกดปุ่มคือ nightcamp-quest-helper.user.js ที่ทดสอบกับเกมจริงแล้ว"""
from pathlib import Path

SCRIPT = Path(__file__).with_name("nightcamp-quest-helper.user.js")

# จำเวลาที่เจ้าของกดจอเอง สคริปต์กดด้วย element.click() ซึ่งไม่นับ เพราะ isTrusted เป็น false
INIT = """
(() => { if (window.__nc) return;
  window.__nc = {ownerAt: 0};
  const mark = e => { if (e.isTrusted) window.__nc.ownerAt = Date.now(); };
  for (const t of ['pointerdown','keydown','wheel']) window.addEventListener(t, mark, {capture:true, passive:true});
})()
"""

SNAP = """
() => {
  const h = window.__ncHelper, s = h ? h.status() : null;
  const auto = document.querySelector('button[data-a="autoT"], button[aria-label^="ออโต้ฟาร์ม"]');
  return { ready: !!auto && auto.getClientRects().length > 0,       // เข้าเกมถึงหน้าเล่นแล้ว
    loaded: !!h, running: !!s && s.running, red: s ? s.red : null, quest: s ? s.quest : '',
    history: h ? h.history.slice(-60) : [],
    idle: window.__nc ? (Date.now() - window.__nc.ownerAt) / 1000 : 1e9 };
}
"""


class Game:
    def __init__(self, page):
        self.page = page

    def snap(self):
        return self.page.evaluate(SNAP)

    def inject(self, config):
        """ใส่สคริปต์ (ถ้ามีตัวเก่าในหน้า สคริปต์จะเก็บตัวเก่าออกเอง) แล้วตั้งค่า ยังไม่เริ่มทำงาน"""
        self.page.evaluate(SCRIPT.read_text(encoding="utf8"))
        self.configure(config)

    def configure(self, config):
        self.page.evaluate("c => { Object.assign(window.__ncHelper.config, c) }", config)

    def start(self):
        # start() จบเมื่อสคริปต์หยุด จึงต้องไม่รอผล
        self.page.evaluate("() => { window.__ncHelper.start() }")

    def stop(self, why):
        self.page.evaluate("w => { const h = window.__ncHelper; if (h && h.status().running) h.stop(w) }", why)

    def forget_owner(self):
        self.page.evaluate("() => { window.__nc && (window.__nc.ownerAt = 0) }")

    def load(self, url):
        self.page.goto(url, wait_until="domcontentloaded")
