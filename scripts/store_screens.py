"""RuStore screenshots: real app UI (demo data) + caption, 1080×1920. Output: store/screens/*.png"""
from pathlib import Path
import base64, json, subprocess, sys, time
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "store/screens"; OUT.mkdir(parents=True, exist_ok=True)
PORT = 8150
ANDROID = """window.Android={status:()=>JSON.stringify({notifications:true,exact:true,fullScreen:true,battery:true,
 tone:'Будильник',pinWidget:true,quiet:true}),isDarkMode:()=>DARK,setDarkTheme(){},scheduleAlarms(){},applyBars(){}};"""

SHOTS = [  # file, caption, subcaption, theme, nav, scroll-to selector, android
    ("01-obzor", "Сколько заработал —<br>видно сразу", "Начислено, получено и сколько ещё должны", "light", "home", None, False),
    ("02-kalendar", "График смен<br>за одну минуту", "2/2, сутки через трое, 5/2, день-ночь или свой", "light", "calendar", ".calendar-layout", False),
    ("03-dengi", "Зарплата<br>считается сама", "Ночные, премии, НДФЛ — видно, из чего сумма", "light", "money", ".money-stats", False),
    ("04-budilnik", "Будильник<br>перед сменой", "Звонит на заблокированном экране", "light", "settings", None, True),
    ("05-smena", "Новая смена<br>за пару нажатий", "Ночная сама перейдёт на следующий день", "light", "home", "SHIFT", False),
    ("06-raboty", "Несколько работ —<br>у каждой своя ставка", "Подработка, отпуск, дни выплат", "light", "jobs", None, False),
    ("07-temnaya", "Тёмная тема<br>для ночных смен", "Без регистрации и рекламы", "dark", "calendar", ".calendar-layout", False),
]

def frame(browser, png, cap, sub, dark):
    page = browser.new_page()
    bg = "#0f1a17" if dark else "#182522"
    b64 = base64.b64encode(png).decode()
    page.set_viewport_size({"width": 1080, "height": 1920})
    page.set_content(f"""<html><body style="margin:0;width:1080px;height:1920px;overflow:hidden;background:{bg};font-family:Inter,sans-serif">
<div style="padding:96px 80px 0;color:#fff"><div style="font-size:76px;font-weight:800;line-height:1.08;letter-spacing:-1.5px">{cap}</div>
<div style="font-size:38px;color:#c5ef6c;margin-top:26px;font-weight:500">{sub}</div></div>
<div style="position:absolute;left:110px;top:520px;width:860px;height:1500px;border-radius:56px;overflow:hidden;
 box-shadow:0 30px 80px rgba(0,0,0,.45);border:10px solid #2b3a35;background:#fff">
<img src="data:image/png;base64,{b64}" style="width:860px;display:block"></div></body></html>""")
    page.wait_for_timeout(300)
    out = page.screenshot(); page.close(); return out

def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(ROOT / "dist")],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(args=["--no-sandbox", "--lang=ru-RU"], env={**__import__("os").environ, "LANG": "ru_RU.UTF-8", "LANGUAGE": "ru"})
            # demo data → real mode so nothing says «пример»
            ctx = b.new_context(locale="ru-RU", timezone_id="Europe/Moscow", accept_downloads=True)
            p = ctx.new_page(); p.goto(f"http://localhost:{PORT}/")
            p.evaluate("localStorage.setItem('smena.mode','demo')"); p.reload(); p.wait_for_selector(".shell")
            demo = json.loads(p.evaluate("localStorage.getItem('smena.demo.v1')") or "null")
            if demo is None:  # demo lives in memory until edited: take it through «Резервная копия»
                p.evaluate("document.querySelector('#modal')?.open&&document.querySelector('#modal').close()")
                p.evaluate("document.querySelector('.bottom-nav [data-nav=settings]').click()"); p.wait_for_timeout(300)
                with p.expect_download() as dl: p.evaluate("document.querySelector('[data-action=backup]').click()")
                demo = json.loads(Path(dl.value.path()).read_text())
            demo["reminders"] = {"enabled": True, "leadMinutes": 60, "sound": True, "calendarAlarm": True, "byLabel": {}, "quiet": True}
            ctx.close()
            for name, cap, sub, theme, nav, sel, android in SHOTS:
                ctx = b.new_context(locale="ru-RU", timezone_id="Europe/Moscow", viewport={"width": 390, "height": 680}, device_scale_factor=2.2)
                if android: ctx.add_init_script("const DARK=false;" + ANDROID)
                ctx.add_init_script(f"""localStorage.setItem('smena.mode','real');localStorage.setItem('smena.theme','{theme}');
localStorage.setItem('smena.hints',JSON.stringify({{home:1,calendar:1,money:1,jobs:1}}));
if(!localStorage.getItem('smena.real.v1'))localStorage.setItem('smena.real.v1',{json.dumps(json.dumps(demo))});""")
                p = ctx.new_page(); p.goto(f"http://localhost:{PORT}/"); p.wait_for_selector(".shell")
                p.evaluate("document.querySelector('#modal')?.open&&document.querySelector('#modal').close()")
                if nav != "home": p.click(f".bottom-nav [data-nav={nav}]")
                if nav in ("home", "money", "calendar") and sel != "SHIFT": p.click("[data-month='-1']")  # demo: last month is fully worked
                if sel == "SHIFT":
                    p.click(".topbar [data-action=shift]"); p.wait_for_selector("#modal[open]"); sel = None
                p.wait_for_timeout(400)
                if sel:
                    p.evaluate(f"(()=>{{const e=document.querySelector('{sel}');if(e)window.scrollTo(0,e.getBoundingClientRect().top+scrollY-90)}})()")
                p.wait_for_timeout(300)
                shot = p.screenshot()
                (OUT / f"{name}.png").write_bytes(frame(b, shot, cap, sub, theme == "dark"))
                ctx.close(); print("ok", name)
            b.close()
    finally:
        srv.terminate()

main()
