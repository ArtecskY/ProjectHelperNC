"""ทดสอบส่วนขยายกับเกมจำลอง: โหลดสำเนาที่เปลี่ยน match เป็น localhost แล้วสั่งผ่านหน้า popup จริง
รัน: python tests/test_extension.py"""
import functools, http.server, json, os, pathlib, shutil, subprocess, sys, tempfile, threading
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
    # แพตช์จากเซิร์ฟเวอร์: ชี้ไปที่เกมจำลอง และใช้กุญแจชั่วคราวของ test
    served = ROOT / "tests" / "patch-test"
    shutil.rmtree(served, ignore_errors=True)
    def tool(*a, key="key.pem"):
        return subprocess.run(["node", str(ROOT / "tools/patch.mjs"), *a], env={**os.environ, "NC_PATCH_KEY": str(tmp / key)}, check=True, capture_output=True, text=True).stdout.strip()
    def bundle(version, key="key.pem"):
        src = tmp / "src"
        shutil.rmtree(src, ignore_errors=True); shutil.copytree(ROOT / "extension", src)
        for name in ("manifest.json", "helper.js"):
            f = src / name
            f.write_text(f.read_text(encoding="utf-8").replace("2.3.12", version), encoding="utf-8")
        tool("release", str(src), str(served), key=key)
    bg = ext / "background.js"
    text = bg.read_text(encoding="utf-8")
    assert "NM445ngp3xrTm3dZi6e/Z4gwSYmTQm6ldvkllpQeYEw=" in text and "https://raw.githubusercontent.com/ArtecskY/ProjectHelperNC/main/patch/" in text
    bg.write_text(text.replace("NM445ngp3xrTm3dZi6e/Z4gwSYmTQm6ldvkllpQeYEw=", tool("keygen"))
                  .replace("https://raw.githubusercontent.com/ArtecskY/ProjectHelperNC/main/patch/", origin + "/patch-test/"), encoding="utf-8")
    tool("keygen", key="other.pem")

    fails = []
    def check(name, ok, detail=""):
        print(("PASS " if ok else "FAIL ") + name, detail if not ok else "")
        if not ok: fails.append(name)

    with sync_playwright() as p:
        args = ["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}",
                "--disable-features=DisableLoadExtensionCommandLineSwitch"]
        # Chrome รุ่น 137 ขึ้นไปไม่รับ --load-extension แล้ว จึงลอง Chromium ของ playwright กับ Edge ก่อน
        for channel in ("chromium", "msedge", "chrome"):
            try: ctx = p.chromium.launch_persistent_context(str(tmp / "profile"), channel=channel, headless=False, args=args); break
            except Exception:
                if channel == "chrome": raise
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
        # แผนสเตตัสตั้งต้น dex agi luk vit: ลบสองขั้นท้าย แล้วเลื่อน agi ขึ้นบน
        popup.click("#statPlan .item:nth-child(4) .del"); popup.click("#statPlan .item:nth-child(3) .del")
        popup.click("#statPlan .item:nth-child(2) .up")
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
        game.evaluate("G.rest = true; draw()")
        check("skips rest after moving map", until("!G.rest"), dump())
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
          const e = [p('x', 'ง่าย 10 Lv 20–28'), p('y', 'พอดีตัว 10 Lv 26–34')];
          return [m[0].name, m[0].walk, m[1].walk, m[2].reachable, c(m, 40, '').id, c([m[2]], 40, ''), c(e, 34, '').id, c(e, 34, '', {}, Date.now(), -6).id]; }""")
        check("map parsing", M == ["ต้นลำธาร", 0, 4, False, "a", None, "y", "x"], str(M))
        game.evaluate("document.querySelector('[data-f=coins]').textContent = '800'; G.lv = 34; G.maps = { marsh2: 'ต้นลำธาร 80 Lv 20–28', steps: 'น้ำตกขั้นบันได 90 Lv 26–34' }; G.map = 'steps'; Object.assign(G, { auto: false, gate: 50, hideGate: false, red: 100, dead: false }); draw(); void window.__ncHelper.start()")
        check("low coins pick easier map", until("G.map === 'marsh2' && window.__ncHelper.history.some(l => l.includes('ประหยัดยา'))", 40000), dump())
        game.evaluate("document.querySelector('[data-f=coins]').textContent = '9,234'; window.__ncHelper.stop()")
        # เควสให้พกยาแดง 20 ขวด มีอยู่ 11: ร้านเปิดอยู่ต้องซื้อ 9 ขวดเอง
        game.evaluate("Object.assign(G, { potq: 1, stage: 'shop', gate: 0, auto: true, questAuto: true, red: 100, dead: false, deadly: false }); document.querySelector('#shop').style.display = ''; draw(); localStorage.removeItem('ncQuestHelper'); void window.__ncHelper.start()")
        check("buys potions a quest asks for", until("window.bought === 9 && window.__ncHelper.history.some(l => l.includes('ซื้อยาแดง 9 ขวด'))", 15000), dump())
        # เกมเตะกลับหน้าเลือกตัวละคร: ต้องกดเข้าเล่นใหม่ครั้งเดียว
        game.evaluate("delete document.querySelector('#b-auto').dataset.a; document.querySelector('#b-enter').style.display = ''")
        check("re-enters from character screen", until("window.entered === 1 && window.__ncHelper.history.some(l => l.includes('กดเข้าเล่นใหม่'))", 15000), dump())
        game.evaluate("window.__ncHelper.stop()")
        # แพ้เควสเดิมซ้ำ: รอบแรกรอ 1 เลเวล รอบสองรอ 2 เลเวลและนานขึ้น
        W = game.evaluate("""() => { const h = window.__ncHelper, r = []; for (let i = 0; i < 2; i++) { h.test.giveUp(); const s = h.status(); r.push(s.fails, s.questLevel, Math.round((s.questAt - Date.now()) / 60000)); } return r; }""")
        check("waits longer after repeated quest defeat", W[0] == 1 and W[3] == 2 and W[4] == W[1] + 1 and W[5] == 2 * W[2], str(W))
        # วางสกิล: ถือธนูอยู่สกิลปืนไม่มีผล ต้องไม่วาง พอถือปืนต้องวางแทนช่องที่สกิลธนูใช้ไม่ได้
        game.evaluate("window.__ncHelper.test.addSkills()")
        check("skill kept off bar without gun", not any(s.startswith("gs_") for s in game.evaluate("G.bar")), str(game.evaluate("G.bar")))
        game.evaluate("G.gun = true; draw()")
        game.evaluate("window.__ncHelper.test.addSkills()")
        check("skill placed on bar with gun", game.evaluate("G.bar.slice(0, 2).join()") == "gs_triple,gs_ricochet" and game.evaluate("G.open") == "", str(game.evaluate("[G.bar, G.open, window.__ncHelper.history.slice(-3)]")))
        game.evaluate("G.gun = false; G.bar = ['gale', 'shower', 'ar_owl', 'ar_concentrate', '', '', '', '']; draw()")
        # แผนสเตตัส: AGI ถึง 8 ก่อน แล้วแต้มที่เหลือลง DEX
        popup.fill("#statPlan .item:nth-child(1) input", "0")
        popup.click("#save")
        check("bad stat target rejected", "1-999" in popup.inner_text("#error"), popup.inner_text("#error"))
        popup.fill("#statPlan .item:nth-child(1) input", "8")
        popup.click("#save")
        popup.wait_for_timeout(600)
        check("stat plan reaches game", game.evaluate("window.__ncHelper.config.statOrder") == [["agi", 8], "dex"], str(game.evaluate("window.__ncHelper.config.statOrder")))
        game.evaluate("Object.assign(G.stats, { agi: 5, dex: 30 }); G.statPoints = 20; draw()")
        game.evaluate("window.__ncHelper.test.addStats()")
        S = game.evaluate("[G.stats.agi, G.stats.dex, G.statPoints]")
        check("stat plan followed in order", S == [8, 32, 4], str(S) + dump())
        # รายชื่อสกิล: อ่านจากหน้าต่างสกิล แล้วกดชื่อใน popup เพื่อเพิ่มลงแผน
        game.evaluate("localStorage.removeItem('ncSkills'); for (const k in window.__ncHelper.skills) delete window.__ncHelper.skills[k]")
        popup.click("#scan")
        check("skill names read from game", until("window.__ncHelper.skills.shower && window.__ncHelper.skills.shower[0] === 'ห่าฝนธนู' && window.__ncHelper.skills.shower[2] === 10 && G.open === ''", 8000), str(game.evaluate("window.__ncHelper.skills")))
        check("skill icon address kept", str(game.evaluate("window.__ncHelper.skills.shower[3]")).endswith("assets/sk_shower.png"), str(game.evaluate("window.__ncHelper.skills.shower")))
        popup.locator("#skillList button", has_text="ห่าฝนธนู").click(timeout=5000)
        popup.locator("#skillPlan .item:last-child input").evaluate("e => { e.value = 7; e.dispatchEvent(new Event('input')); }")
        row = popup.inner_text("#skillPlan .item:last-child")
        popup.click("#save")
        popup.wait_for_timeout(600)
        last = game.evaluate("window.__ncHelper.config.skillOrder.at(-1)")
        check("skill added to plan from list", last == ["shower", 7] and "ห่าฝนธนู" in row and "Lv 7" in row, str([last, row]))
        # สกิลทุกอาชีพจากตารางของเกม: เลือกอาชีพอื่นใน popup แล้วเพิ่มสกิลของอาชีพนั้นได้
        C = game.evaluate("window.__ncHelper.catalog()")
        check("reads every job's skills", [j["id"] for j in C] == ["archer", "knight"] and C[0]["skills"][0][:3] == ["gale", "ธนูพายุทะลวง", 10] and len(C[0]["skills"]) == 2
              and C[1]["skills"][0][2] == 7 and C[1]["skills"][0][3].endswith("/assets/sk_bash.png"), json.dumps(C, ensure_ascii=False))
        check("popup picks the character's job", popup.input_value("#job1") == "archer", popup.input_value("#job1"))
        popup.select_option("#job1", "knight")
        popup.locator("#skillList button", has_text="ทุบ").click(timeout=5000)
        popup.click("#save")
        popup.wait_for_timeout(600)
        last = game.evaluate("window.__ncHelper.config.skillOrder.at(-1)")
        check("adds another job's skill", last == ["bash", 7] and "ทุบ" in popup.inner_text("#skillPlan .item:last-child"), str(last))
        popup.click("#skillPlan .item:last-child .del"); popup.click("#save")
        J = game.evaluate("[window.__ncHelper.journal.length, JSON.parse(localStorage.ncJournal).length, window.__ncHelper.journal.at(-1)]")
        check("journal saved", J[0] > 5 and J[0] == J[1] and J[2]["zone"] == "ทุ่งทดสอบ" and J[2]["xp"] == 12.5 and J[2]["coins"] == 9234, str(J))
        popup.click("#journal")
        popup.locator("#journal", has_text="คัดลอกแล้ว").wait_for(timeout=5000)
        check("journal copied from popup", True)
        # หลบมอน: ปิดอยู่ต้องไม่ก้าว เปิดแล้วต้องก้าวหนีไปทางซ้าย ปล่อยปุ่มครบ และเปิด AUTO กลับ
        game.evaluate("Object.assign(G, { dead: false, gate: 50, auto: true, red: 100, mob: { x: 156, y: 136 } }); draw(); void window.__ncHelper.start()")
        popup.wait_for_timeout(2500)
        check("kite off by default", game.evaluate("window.__ncKite.stats.steps") == 0)
        popup.select_option("#kite", "on"); popup.click("#save")
        check("kite steps away", until("window.__ncKite.stats.steps >= 1 && G.walked.includes('KeyA') && !G.walked.includes('KeyD')", 30000), str(game.evaluate("[window.__ncKite.config.mode, G.walked, G.auto]")))
        check("keys released, AUTO back on", until("!Object.keys(G.keys).length && G.auto", 3000))
        popup.select_option("#kite", "off"); popup.click("#save"); game.evaluate("G.mob = null; window.__ncHelper.stop()")
        # แพตช์จากเซิร์ฟเวอร์: ก้อนที่เซ็นด้วยกุญแจอื่นต้องไม่ถูกใช้ ก้อนที่เซ็นถูกต้องต้องถูกใช้และทำงานต่อ ก้อนที่เก่ากว่าต้องไม่ทับ
        game.evaluate("void window.__ncHelper.start()")
        game.wait_for_timeout(1500)
        bundle("9.9.7", key="other.pem")
        game.reload(); game.wait_for_function("window.__ncPage", timeout=10000); game.wait_for_timeout(4000)
        check("rejects patch with wrong signature", game.evaluate("window.__ncHelper.version") == "2.3.12", game.evaluate("window.__ncHelper.version"))
        bundle("9.9.8")
        game.reload()
        check("applies signed patch", until("window.__ncHelper && window.__ncHelper.version === '9.9.8'", 15000), "")
        check("patched helper keeps running", until("window.__ncHelper.version === '9.9.8' && window.__ncHelper.status().running && window.__ncHelper.config.minRedPotions === 7", 8000), str(game.evaluate("[window.__ncHelper.version, window.__ncHelper.status().running, window.__ncHelper.config.minRedPotions]")))
        bundle("9.9.6")
        game.reload()
        check("keeps newer patch over older one", until("window.__ncHelper && window.__ncHelper.version === '9.9.8'", 15000) and not until("window.__ncHelper.version !== '9.9.8'", 4000), "")
        game.evaluate("window.__ncHelper.stop()")
        # อัปเดตเอง: เปลี่ยนไฟล์บนดิสก์ แล้วส่วนขยายต้องโหลดใหม่และทำต่อโดยหน้าเกมไม่รีเฟรช
        game.evaluate("window.__sameTab = true; void window.__ncHelper.start()")
        for name in ("manifest.json", "helper.js"):
            f = ext / name
            f.write_text(f.read_text(encoding="utf-8").replace("2.3.12", "9.9.9"), encoding="utf-8")
        check("self-updates from disk", until("window.__ncHelper.version === '9.9.9'", 100000), str([w.url for w in ctx.service_workers]))
        check("resumes without page refresh", until("window.__sameTab && window.__ncHelper.status().running", 8000), str(game.evaluate("[!!window.__sameTab, window.__ncHelper.version, window.__ncHelper.status().running, localStorage.ncQuestHelper, window.__ncHelper.history.slice(-8)]")))
        check("no forbidden clicks", game.evaluate("G.bad") == 0, str(game.evaluate("G.bad")))
        ctx.close()
    server.shutdown()
    shutil.rmtree(served, ignore_errors=True)
    shutil.rmtree(tmp, ignore_errors=True)
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
