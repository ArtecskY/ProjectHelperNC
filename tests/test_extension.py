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
    for name in ("manifest.json", "popup.js"):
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

        game.evaluate("G.gate = 32; draw()")
        popup.click("#start")
        popup.locator("#state", has_text="เควสรอ Lv 32").wait_for(timeout=8000)
        check("level gate stops script", not game.evaluate("window.__ncHelper.status().running"))
        check("no forbidden clicks", game.evaluate("G.bad") == 0, str(game.evaluate("G.bad")))
        ctx.close()
    server.shutdown()
    shutil.rmtree(tmp, ignore_errors=True)
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
