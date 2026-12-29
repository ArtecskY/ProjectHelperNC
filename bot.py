"""โปรแกรมช่วยทำเควส Night Camp"""
import json
import os
import queue
import subprocess
import sys
import threading
from datetime import datetime
from pathlib import Path

from playwright.sync_api import Error as PWError, sync_playwright

import update
from game import INIT, Game
from logic import DEFAULT, WAITING, fresh, gate, message, quest_name, script_config, stop_reason

HERE = Path(__file__).parent


class Control:
    """สถานะร่วมระหว่างหน้าต่างควบคุมกับบอท"""

    def __init__(self):
        self.stop = threading.Event()
        self.paused = threading.Event()
        self.resume = threading.Event()
        self.lines = queue.Queue()
        self.status, self.quest = "กำลังเปิดเกม", "-"
        self.new_cfg = None
        self.update = None               # รุ่นใหม่ที่รออัปเดต
        self.editing = False             # เปิดหน้าตั้งค่าค้างอยู่
        self.restart = threading.Event()

    def log(self, text, alert=False):
        line = f"{datetime.now():%H:%M:%S}  {text}"
        self.lines.put((line, alert))
        with open(HERE / "log.txt", "a", encoding="utf8") as f:
            f.write(line + "\n")


class Bot:
    TICK = 1000                      # มิลลิวินาทีระหว่างการตรวจหน้าเกมแต่ละรอบ

    def __init__(self, cfg, ctl, page):
        self.ctl, self.page, self.game = ctl, page, Game(page)
        self.cfg = cfg
        self.seen = []               # บันทึกของสคริปต์ที่ส่งต่อไปแล้ว
        self.hold = None             # เหตุผลที่สคริปต์หยุดเอง
        self.told = None             # ข้อความแจ้งล่าสุด กันแจ้งซ้ำทุกรอบ

    # ---------- วงหลัก ----------
    def run(self):
        while not self.ctl.stop.is_set():
            try:
                if self.ctl.new_cfg:
                    self.cfg, self.ctl.new_cfg = self.ctl.new_cfg, None
                    if self.game.snap()["loaded"]:
                        self.game.configure(script_config(self.cfg))
                    self.ctl.log("ใช้การตั้งค่าใหม่แล้ว")
                self.tick()
            except PWError as e:
                if self.page.is_closed():
                    self.ctl.log("หน้าต่างเกมถูกปิด โปรแกรมหยุดแล้ว", True)
                    break
                self.ctl.status = "หน้าเกมกำลังโหลด"       # เปลี่ยนหน้าระหว่างอ่าน รอบถัดไปจะลองใหม่
                self.tell(f"อ่านหน้าเกมไม่ได้ จะลองใหม่ ({str(e).splitlines()[0][:120]})")
            try:
                self.page.wait_for_timeout(self.TICK)
            except PWError:
                break
        try:
            self.game.stop("โปรแกรมหยุด")
        except PWError:
            pass
        self.ctl.status = "หยุดแล้ว"

    def tell(self, text, alert=False):
        if text != self.told:
            self.told = text
            self.ctl.log(text, alert)

    def pause(self, why, status):
        """หยุดสคริปต์ไว้ก่อน โดยปล่อย AUTO ของเกมทำงานตามเดิม"""
        self.game.stop(why)
        self.ctl.status = status

    def tick(self):
        s, ctl = self.game.snap(), self.ctl
        if not s["ready"]:
            ctl.status, ctl.quest = "รอให้ล็อกอินและเลือกตัวละครในหน้าต่าง Chrome", "-"
            return self.tell("ยังไม่อยู่ในเกม ล็อกอินและเลือกตัวละครเอง บอทไม่แตะรหัสผ่าน", True)
        if not s["loaded"]:
            self.game.inject(script_config(self.cfg))
            self.seen, self.hold = [], None
            return ctl.log("เข้าเกมแล้ว ใส่สคริปต์แล้ว")
        self.relay(s)
        ctl.quest = quest_name(s["quest"])
        if ctl.paused.is_set():
            return self.pause("พักให้เจ้าของใช้จอ", "พักอยู่ กด 'ให้บอททำต่อ' เมื่อใช้จอเสร็จ")
        if ctl.resume.is_set():
            ctl.resume.clear()
            self.game.forget_owner()
            self.hold, s["idle"] = None, 1e9
        left = self.cfg["owner_idle_seconds"] - s["idle"]
        if left > 0:
            return self.pause("พักให้เจ้าของใช้จอ", f"เจ้าของใช้จออยู่ จะทำต่อใน {left + 1:.0f} วินาที")
        if ctl.update and not ctl.editing:
            ctl.log(f"กำลังอัปเดตเป็นรุ่น {ctl.update} แล้วเปิดกลับมาเอง")
            ctl.restart.set()
            return ctl.stop.set()
        if self.hold == "potions":
            if s["red"] is None or s["red"] < self.cfg["min_red_potions"]:
                ctl.status = f"รอเติมยาแดง เหลือ {s['red'] or 0} ขวด (AUTO ของเกมยังทำงานอยู่)"
                return
            self.hold = None
            ctl.log("ยาแดงพอแล้ว ทำต่อ")
        if self.hold:
            ctl.status = f"พัก: {WAITING[self.hold]} · กด 'ให้บอททำต่อ' เมื่อพร้อม"
            return
        level = gate(s["quest"])
        if level:
            self.tell(f"เควสถัดไปต้องถึง Lv {level} ก่อน เปิด AUTO ฟาร์มในเกมไว้ได้เลย ถึงแล้วบอทจะทำเควสต่อเอง", True)
            return self.pause(f"รอเลเวลถึง {level}", f"รอเลเวลถึง {level} (ฟาร์มในเกมไปก่อน)")
        if not s["running"]:
            self.game.start()
        ctl.status = "กำลังทำเควส"
        self.told = None

    def relay(self, s):
        """ส่งบันทึกใหม่ของสคริปต์เข้าหน้าต่างควบคุมและ log.txt และจำเหตุผลถ้าสคริปต์หยุดเอง"""
        for line in fresh(self.seen, s["history"]):
            why = stop_reason(line)
            self.hold = why or self.hold
            self.ctl.log(message(line), bool(why))
        self.seen = s["history"]


def work(cfg, ctl):
    try:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                str(HERE / "profile"), channel="chrome", headless=False, no_viewport=True,
                args=["--disable-background-timer-throttling", "--disable-renderer-backgrounding",
                      "--disable-backgrounding-occluded-windows"])
            ctx.add_init_script(INIT)
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            try:
                page.goto(cfg["url"], wait_until="domcontentloaded")
            except PWError:
                ctl.log("เปิดหน้าเกมไม่ได้ เช็กอินเทอร์เน็ตแล้วโหลดหน้าเกมใหม่ในหน้าต่าง Chrome", True)
            Bot(cfg, ctl, page).run()
            ctx.close()
    except Exception as e:
        ctl.log(f"โปรแกรมหยุด: {str(e).splitlines()[0][:200] if str(e) else type(e).__name__}", True)
        ctl.status = "หยุดแล้ว"


def watch_updates(ctl, every=300):
    """เจอรุ่นใหม่แล้วแจ้งบอท บอทจะเปิดใหม่เองตอนที่เจ้าของไม่ได้ใช้จอ"""
    seen = update.current()["version"]
    if os.environ.get("NC_UPDATE_FAILED") and ctl.stop.wait(3600):      # เพิ่งโหลดไม่สำเร็จ เว้น 1 ชั่วโมง
        return
    while not ctl.stop.wait(every):
        try:
            new = update.latest()["version"]
            if update.number(new) > update.number(seen):
                seen = new
                ctl.update = new
                ctl.log(f"มีรุ่นใหม่ {new} จะอัปเดตเองตอนไม่มีคนใช้จอ")
        except Exception:
            pass                     # เน็ตหลุดหรืออ่านไม่ได้ ค่อยเช็กรอบหน้า


def title(info):
    """ชื่อหน้าต่าง: รุ่นและเวลาที่ปล่อยรุ่นนั้น (เวลาไทย)"""
    text = f"บอทช่วยทำเควส Night Camp v{info['version']}"
    try:
        t = datetime.strptime(info["released"], "%Y-%m-%d %H:%M")
    except (KeyError, ValueError):
        return text
    month = "ม.ค. ก.พ. มี.ค. เม.ย. พ.ค. มิ.ย. ก.ค. ส.ค. ก.ย. ต.ค. พ.ย. ธ.ค.".split()[t.month - 1]
    return f"{text} · อัปเดตล่าสุด {t.day} {month} {t.year} {t:%H:%M} น."


def main():
    from ui import Panel
    path = HERE / "config.json"
    try:
        cfg = json.loads(path.read_text(encoding="utf8"))
    except (OSError, ValueError):
        cfg = {}
    cfg = {**DEFAULT, **cfg}
    ctl = Control()

    def start(c):
        ctl.status = "กำลังเปิดเกม"
        t = threading.Thread(target=work, args=(c, ctl), daemon=True)
        t.start()
        return t

    threading.Thread(target=watch_updates, args=(ctl,), daemon=True).start()
    panel = Panel(cfg, ctl, start, path)
    panel.root.title(title(update.current()))
    panel.root.mainloop()
    return RESTART if ctl.restart.is_set() else 0


RESTART = 75


def launch():
    """เปิดบอทเป็นโปรแกรมย่อย ถ้าจบด้วยรหัส RESTART ให้อัปเดตแล้วเปิดใหม่"""
    env = dict(os.environ)
    while True:
        code = subprocess.call([sys.executable, str(HERE / "bot.py"), "--child"], env=env)
        if code != RESTART:
            return code
        before = update.current()["version"]
        subprocess.call([sys.executable, str(HERE / "update.py")])
        env.pop("NC_UPDATE_FAILED", None)
        if update.current()["version"] == before:
            env["NC_UPDATE_FAILED"] = "1"


if __name__ == "__main__":
    sys.exit(main() if "--child" in sys.argv else launch())
