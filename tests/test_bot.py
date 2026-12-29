"""รันบอทจริงกับเกมจำลอง (Chrome แบบไม่แสดงหน้าต่าง): python tests/test_bot.py [ชื่อเคส,ชื่อเคส]"""
import sys
import time
from pathlib import Path

R = Path(__file__).parents[1]
sys.path.insert(0, str(R))
from playwright.sync_api import sync_playwright
import bot as B
from game import INIT
from logic import DEFAULT

CFG = {**DEFAULT, "owner_idle_seconds": 4, "skills": "gale:10, ar_owl:10"}


def case(name, setup, until, check, limit=40, during=None, cfg=None):
    if len(sys.argv) > 1 and not any(x in name for x in sys.argv[1].split(",")):
        return True
    with sync_playwright() as p:
        br = p.chromium.launch(channel="chrome", headless=True)
        pg = br.new_page(viewport={"width": 1280, "height": 900})
        pg.add_init_script(INIT)
        pg.goto((R / "tests/mock.html").as_uri())
        pg.evaluate(setup)
        ctl, lines, st, t0 = B.Control(), [], {}, time.time()
        ctl.log = lambda t, alert=False: lines.append(("[!] " if alert else "") + t)
        b = B.Bot({**CFG, **(cfg or {}), "url": pg.url}, ctl, pg)
        b.TICK = 300
        orig = pg.wait_for_timeout

        def tick(ms):
            orig(ms)
            if during:
                during(pg, ctl, st, time.time() - t0)
            if time.time() - t0 > limit or pg.evaluate(until):
                ctl.stop.set()
        pg.wait_for_timeout = tick
        b.run()
        g = pg.evaluate("G")
        running = pg.evaluate("!!window.__ncHelper && window.__ncHelper.status().running")
        br.close()
    ok = bool(check(g, lines, st, ctl)) and not running and g["bad"] == 0      # หยุดบอทแล้วสคริปต์ต้องหยุดด้วย และไม่กดปุ่มต้องห้าม
    print("PASS" if ok else "FAIL", name, f"{time.time() - t0:.0f}s")
    if not ok:
        print("   ", g, f"status={ctl.status}", *lines, sep="\n    ")
    return ok


def at(sec, js):
    def f(pg, ctl, st, t):
        if t > sec and "a" not in st:
            st["a"] = 1
            pg.evaluate(js)
    return f


def touch(pg, ctl, st, t):
    """เจ้าของคลิกในเกมเอง 1 ครั้ง"""
    if t > 4 and "a" not in st:
        st["a"] = 1
        pg.mouse.click(900, 700)
        st["done"] = pg.evaluate("G.done")


def button(pg, ctl, st, t):
    """กดปุ่ม 'ฉันจะใช้จอ' แล้วกด 'ให้บอททำต่อ'"""
    if t > 4 and "a" not in st:
        st["a"] = 1
        ctl.paused.set()
    if t > 6 and "n" not in st:
        st["n"] = pg.evaluate("G.clicks")
    if t > 10 and "m" not in st:
        st["m"] = pg.evaluate("G.clicks")
        ctl.paused.clear()
        ctl.resume.set()


def reload(pg, ctl, st, t):
    if t > 5 and "a" not in st:
        st["a"] = 1
        pg.reload()


def new_cfg(pg, ctl, st, t):
    if t > 3 and "a" not in st:
        st["a"] = 1
        ctl.new_cfg = {**CFG, "stats": "agi"}


def has(lines, text):
    return sum(text in x for x in lines)


CASES = [
    ("quest", "0", "G.done>=2", lambda g, l, s, c: g["done"] >= 2 and g["go"] >= 1 and has(l, "กด รับเควส") and has(l, "กด ส่งเควส") and has(l, "กด รับรางวัล")),
    # DEX 30+10 เพดาน 43.8: ลง DEX ได้ 4 แต้ม (แต้มละ 5) แล้วที่เหลือไป AGI (แต้มละ 2)
    ("points", "G.statPoints=27;G.skillPoints=2", "G.stats.agi>=8 && G.skills.ar_owl[0]>=6 && G.open===''",
     lambda g, l, s, c: g["stats"]["dex"] == 34 and g["stats"]["agi"] >= 8 and g["stats"]["luk"] == 5 and g["skills"]["gale"][0] == 10 and has(l, "ลงสเตตัส DEX +4 AGI +")),
    ("points_few", "G.statPoints=4;G.skillPoints=0;G.need=60", "false", lambda g, l, s, c: g["stats"]["dex"] == 30 and g["stats"]["agi"] == 5 and g["statPoints"] == 4, 30),
    ("no_points", "G.statPoints=6;G.skillPoints=2", "G.done>=1", lambda g, l, s, c: g["stats"]["dex"] == 30 and g["skills"]["gale"][0] == 9, 40, None, {"stats": "", "skills": ""}),
    ("new_cfg", "G.statPoints=0;G.skillPoints=0", "G.stats.agi>5 || G.stats.dex>30", lambda g, l, s, c: g["stats"]["agi"] > 5 and g["stats"]["dex"] == 30 and has(l, "ใช้การตั้งค่าใหม่แล้ว"), 60, new_cfg),
    ("owner_touch", "G.need=60", "false", lambda g, l, s, c: has(l, "พักให้เจ้าของใช้จอ") == 1 and has(l, "เริ่มทำเควส") == 2 and g["go"] == 2, 14, touch),
    ("owner_button", "G.need=6", "G.done>=1", lambda g, l, s, c: s.get("n") == s.get("m") and g["done"] >= 1 and has(l, "พักให้เจ้าของใช้จอ") == 1, 40, button),
    ("potions", "G.red=25;G.burn=10", "G.done>=1", lambda g, l, s, c: has(l, "[!] ยาแดงเหลือ") == 1 and has(l, "ยาแดงพอแล้ว ทำต่อ") == 1 and g["done"] >= 1, 40, at(8, "G.red=80;G.burn=0")),
    ("potions_wait", "G.red=25;G.burn=10", "false", lambda g, l, s, c: has(l, "[!] ยาแดงเหลือ") == 1 and g["go"] == 1 and "รอเติมยาแดง" in s["status"], 12,
     lambda pg, ctl, st, t: st.update(status=ctl.status)),
    ("gate", "G.gate=26;draw()", "G.done>=1", lambda g, l, s, c: has(l, "[!] เควสถัดไปต้องถึง Lv 26") == 1 and s["go"] == 0 and g["done"] >= 1, 40,
     lambda pg, ctl, st, t: (st.setdefault("go", pg.evaluate("G.go")) if t > 5 else None, at(6, "G.gate=0")(pg, ctl, st, t))),
    ("deaths", "G.deadly=true", "false", lambda g, l, s, c: g["back"] == 2 and has(l, "[!] ตายครบกำหนด") == 1 and g["go"] == 2 and "ให้บอททำต่อ" in s["status"], 25,
     lambda pg, ctl, st, t: st.update(status=ctl.status)),
    ("deaths_resume", "G.deadly=true", "G.done>=1", lambda g, l, s, c: g["back"] == 2 and g["done"] >= 1, 45,
     lambda pg, ctl, st, t: (pg.evaluate("G.deadly=false"), ctl.resume.set(), st.update(a=1)) if "ให้บอททำต่อ" in ctl.status and "a" not in st else None),
    ("reload", "G.need=4", "G.done>=1", lambda g, l, s, c: has(l, "ใส่สคริปต์แล้ว") == 2 and g["done"] >= 1, 40, reload),
    ("login", "G.out(true)", "G.done>=1", lambda g, l, s, c: has(l, "[!] ยังไม่อยู่ในเกม") == 1 and s["go"] == 0 and g["done"] >= 1, 40,
     lambda pg, ctl, st, t: (st.setdefault("go", pg.evaluate("G.go")) if t > 4 else None, at(5, "G.out(false)")(pg, ctl, st, t))),
]

if __name__ == "__main__":
    results = [case(*c) for c in CASES]
    sys.exit(0 if all(results) else 1)
