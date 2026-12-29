"""ทดสอบส่วนขยายกับเกมจำลอง: โหลดสำเนาที่เปลี่ยน match เป็น localhost แล้วสั่งผ่านหน้า popup จริง
รัน: python tests/test_extension.py"""
import functools, http.server, json, pathlib, shutil, sys, tempfile, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main():
    assert (ROOT / "extension/helper.js").read_bytes() == (ROOT / "nightcamp-quest-helper.user.js").read_bytes(), \
        "extension/helper.js ไม่ตรงกับ nightcamp-quest-helper.user.js"
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT / "tests"))
    handler.log_message = lambda *a: None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"

    tmp = pathlib.Path(tempfile.mkdtemp())
    ext = tmp / "ext"
    shutil.copytree(ROOT / "extension", ext)
    for name in ("manifest.json", "popup.js", "background.js"):
        p = ext / name
        p.write_text(p.read_text(encoding="utf-8").replace("https://play.nightcamp.app/*", origin + "/*"), encoding="utf-8")

    fails = []
    def check(name, ok, detail=""):
        print(("PASS " if ok else "FAIL ") + name, detail if not ok else "")
        if not ok: fails.append(name)

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(tmp / "profile"), channel="chrome", headless=False, args=[
            "--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}",
            "--disable-features=DisableLoadExtensionCommandLineSwitch"])
        sw = ctx.service_workers[0] if ctx.service_workers else None
        game = ctx.new_page()
        game.goto(origin + "/mock.html")
        game.wait_for_function("window.__ncHelper && window.__ncPage", timeout=10000)
        check("content scripts loaded", True)
        ext_id = None
        probe = ctx.new_page()
        probe.goto("chrome://extensions")
        probe.evaluate("chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true })")   # ไม่เปิดแล้ว Chrome จะปิดส่วนขยายตอนโหลดใหม่
        probe.wait_for_timeout(800)
        ext_id = probe.evaluate("""async () => (await chrome.management.getAll()).find(e => e.name === 'Night Camp Quest Helper')?.id""") \
            if probe.evaluate("typeof chrome.management") != "undefined" else None
        if not ext_id:
            ext_id = probe.evaluate("""() => document.querySelector('extensions-manager').shadowRoot
                .querySelector('extensions-item-list').shadowRoot.querySelector('extensions-item').id""")
        probe.close()
        popup = ctx.new_page()
        popup.goto(f"chrome-extension://{ext_id}/popup.html")
        popup.locator("#state", has_text="หยุดอยู่").wait_for(timeout=8000)
        check("popup sees game", True)

        popup.click("summary")
        popup.fill("#stats", "dex, wis")
        popup.click("#save")
        check("bad stat rejected", "wis" in popup.inner_text("#error"), popup.inner_text("#error"))
        popup.fill("#stats", "agi, dex")
        popup.fill("#minRedPotions", "7")
        popup.click("#save")
        popup.wait_for_timeout(600)
        cfg = game.evaluate("window.__ncHelper.config")
        check("config reaches game", cfg["statOrder"] == ["agi", "dex"] and cfg["minRedPotions"] == 7, json.dumps(cfg))

        popup.click("#start")
        game.wait_for_function("window.__ncHelper.status().running", timeout=5000)
        popup.locator("#state", has_text="กำลังทำเควส").wait_for(timeout=5000)
        check("start from popup", True)
        game.wait_for_function("window.__ncHelper.history.some(l => l.includes('พาไปจุดเควส'))", timeout=15000)
        popup.locator("#log", has_text="พาไปจุดเควส").wait_for(timeout=5000)
        check("log shown in popup", True)
        popup.click("#stop")
        game.wait_for_function("!window.__ncHelper.status().running", timeout=5000)
        check("stop from popup", True)

        game.reload()
        game.wait_for_function("window.__ncPage", timeout=10000)
        game.wait_for_function("window.__ncHelper.config.minRedPotions === 7", timeout=5000)
        check("saved config applied after reload", True)

        # autopilot: เควสติดเลเวล -> ใส่ชุด ตั้งขาย เริ่มฟาร์ม -> เลเวลถึง -> กลับไปทำเควส
        game.evaluate("Object.assign(G, { gate: 36, hideGate: true, auto: false, red: 100, stage: 'idle' }); draw()")
        popup.click("#start")
        try: popup.locator("#state", has_text="กำลังฟาร์ม").wait_for(timeout=8000)
        except Exception: pass
        H = "window.__ncHelper"
        def until(js, ms=25000):
            try: game.wait_for_function(js, timeout=ms); return True
            except Exception: return False
        dump = lambda: str(game.evaluate(H + ".history.slice(-14)"))
        check("level gate switches to farm", game.evaluate(H + ".status().mode") == "farm", dump())
        check("equips only better gear", until("G.worn.length") and game.evaluate("G.worn.join()") == "good", dump())
        check("starts game AUTO", until("G.auto"), dump())
        check("leaves quest AUTO", until("G.auto && !G.questAuto"), dump())
        go = game.evaluate("G.go")
        popup.wait_for_timeout(4000)
        check("remembers hidden level gate", game.evaluate("G.go") == go, dump())
        check("sells common only", game.evaluate("Object.keys(G.sell).join()") == "mat_vp_fluff", str(game.evaluate("G.sell")))
        check("keeps map in level range", game.evaluate("G.map") == "marsh2")
        check("windows closed", until("!G.autoWin && !G.bag", 5000))
        game.evaluate("G.lv = 30")
        popup.wait_for_timeout(9000)
        check("skips map that is too hard", game.evaluate("G.map") == "marsh2", dump())
        game.evaluate("G.lv = 35")
        check("moves map on level up", until("G.map === 'woods'"), dump())
        game.evaluate("""async () => { for (let i = 0; i < 3; i++) { G.dead = true; draw(); await new Promise(r => setTimeout(r, 6000)); G.dead = false; draw(); await new Promise(r => setTimeout(r, 4000)); } }""")
        check("leaves map after 3 deaths", until("G.map !== 'woods'"), dump())
        game.evaluate("G.auto = false; draw()")
        check("restarts AUTO when off", until("G.auto", 40000), dump())
        popup.wait_for_timeout(800)
        keep = game.evaluate("({ lv: G.lv })")
        game.reload()
        check("resumes after reload", until("window.__ncHelper && window.__ncHelper.status().running"), "")
        game.evaluate("G.lv = 37; G.red = 100; G.gate = 0; G.hideGate = false")
        check("returns to quest", until(H + ".status().mode === 'quest'", 40000), dump())
        game.evaluate("G.red = 2; draw()")
        check("low potions go farm", until(H + ".status().mode === 'farm'"), dump())
        popup.click("#stop")
        check("stop works in farm", until("!window.__ncHelper.status().running", 5000))
        M = game.evaluate("""() => { const { parseMap: p, chooseMap: c } = window.__ncHelper.logic;
          const m = [p('a', 'ต้นลำธาร 80 Lv 20–28 เหมาะ EXP 81%'), p('b', 'ยอดน้ำตก 4 แมพ Lv 26–34'), p('c', 'ลับ Lv 26–34'), p('d', 'เหมืองมด 69 Lv 15–25 ดันเจี้ยน')];
          return [m[0].name, m[0].walk, m[1].walk, m[2].reachable, c(m, 40, '').id, c([m[2]], 40, '')]; }""")
        check("map parsing", M == ["ต้นลำธาร", 0, 4, False, "a", None], str(M))
        # หลุดไปหน้าเลือกตัวละคร: ต้องกดเข้าเล่นเอง
        game.evaluate("G.out(true); document.body.insertAdjacentHTML('beforeend', '<button id=enter>เข้าเล่น</button>'); document.getElementById('enter').onclick = e => { e.target.remove(); G.entered = 1; G.out(false); }; void window.__ncHelper.start()")
        check("re-enters game", until("G.entered === 1", 20000), dump())
        game.evaluate("window.__ncHelper.stop()")
        # หลบมอน: ปิดอยู่ต้องไม่ก้าว เปิดแล้วต้องก้าวหนีไปทางซ้าย ปล่อยปุ่มครบ และเปิด AUTO กลับ
        game.evaluate("Object.assign(G, { dead: false, gate: 50, auto: true, red: 100, mob: { x: 156, y: 136 } }); draw(); void window.__ncHelper.start()")
        popup.wait_for_timeout(2500)
        check("kite off by default", game.evaluate("window.__ncKite.stats.steps") == 0)
        popup.select_option("#kite", "on"); popup.click("#save")
        check("kite steps away", until("window.__ncKite.stats.steps >= 1 && G.walked.includes('KeyA') && !G.walked.includes('KeyD')", 30000), str(game.evaluate("[window.__ncKite.config.mode, G.walked, G.auto]")))
        check("keys released, AUTO back on", until("!Object.keys(G.keys).length && G.auto", 3000))
        popup.select_option("#kite", "off"); popup.click("#save"); game.evaluate("G.mob = null; window.__ncHelper.stop()")
        # อัปเดตเอง: เปลี่ยนไฟล์บนดิสก์ แล้วส่วนขยายต้องโหลดใหม่และทำต่อโดยหน้าเกมไม่รีเฟรช
        game.evaluate("window.__sameTab = true; void window.__ncHelper.start()")
        for name in ("manifest.json", "helper.js"):
            f = ext / name
            f.write_text(f.read_text(encoding="utf-8").replace("2.3.0", "9.9.9"), encoding="utf-8")
        check("self-updates from disk", until("window.__ncHelper.version === '9.9.9'", 100000), str([w.url for w in ctx.service_workers]))
        check("resumes without page refresh", until("window.__sameTab && window.__ncHelper.status().running", 8000))
        check("no forbidden clicks", game.evaluate("G.bad") == 0, str(game.evaluate("G.bad")))
        ctx.close()
    server.shutdown()
    shutil.rmtree(tmp, ignore_errors=True)
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
