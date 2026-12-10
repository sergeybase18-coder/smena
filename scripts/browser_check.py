"""End-to-end check of the browser version in real Chrome (Playwright). Optional: not part of `npm test`.

Usage: python3 scripts/browser_check.py [path-to-chrome]
Needs: pip install playwright; a Chrome/Chromium binary. Starts its own localhost server, nothing is published.
"""
import json, shutil, subprocess, sys, tempfile, time
from datetime import datetime, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROME = sys.argv[1] if len(sys.argv) > 1 else shutil.which("google-chrome") or shutil.which("chromium")
results = []
def check(name, cond, extra=""):
    results.append(("OK   " if cond else "FAIL ") + name + (f" · {extra}" if extra != "" else ""))

def serve(directory, port):
    proc = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(directory)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    return proc

def store(p):
    return p.evaluate("(() => { try { return JSON.parse(localStorage['smena.real.v1']) } catch { return null } })()")

def scenario(pw, url, server):
    b = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    ctx = b.new_context(locale="ru-RU", timezone_id="Europe/Moscow", accept_downloads=True)
    p = ctx.new_page(); p.set_default_timeout(6000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("dialog", lambda d: d.accept())
    p.goto(url); p.wait_for_selector(".shell"); p.evaluate("navigator.serviceWorker.ready")
    f = p.locator("#modal-form")

    check("первый запуск: сразу форма своей работы, без демо", p.evaluate("document.querySelector('#modal').open") and p.locator(".demo").count() == 0)
    f.locator("[name=name]").fill("Склад"); f.locator("[name=rate]").fill("350"); f.locator("[name=from]").fill("2026-11-01")
    f.locator("button[type=submit]").click()
    p.wait_for_selector("[data-preset]")
    check("после первой работы: выбор графика (7 вариантов)", p.locator("[data-preset]").count() == 7)
    p.click("#cancel-modal")
    p.click(".nav [data-nav=jobs] >> nth=0"); p.click("[data-rate]")
    f.locator("[name=from]").fill("2026-12-01"); f.locator("[name=cents]").fill("400"); f.locator("button[type=submit]").click()

    # Back-dated shift entered from «Добавить смену»: rate must follow the start date.
    p.click("[data-action=shift] >> nth=0")
    f.locator("#sh-date").fill("2026-11-20"); f.locator("#sh-from").fill("08:00"); f.locator("#sh-to").fill("20:00")
    check("новая смена: ставка по дате начала (350, не 400)", f.locator("[name=rate]").input_value() == "350.00", f.locator("[name=rate]").input_value())
    p.locator("summary:has-text('Дополнительно')").click()
    f.locator("[name=breakMinutes]").fill("60"); f.locator("[name=status]").select_option("done")
    p.click("#save-template")
    check("«Сохранить как шаблон» не закрывает несохранённую смену", p.evaluate("document.querySelector('#modal').open"))
    f.locator("button[type=submit]").click(); p.wait_for_timeout(150)

    # Overnight shift across the month boundary with exact break and 20 % night premium.
    p.click("[data-action=shift] >> nth=0")
    f.locator("#sh-date").fill("2026-11-30"); f.locator("#sh-from").fill("20:00"); f.locator("#sh-to").fill("08:00")
    check("ночная смена: конец на следующий день", f.locator("[name=end]").input_value() == "2026-12-01T08:00", f.locator("[name=end]").input_value())
    f.locator("[name=status]").select_option("done")
    p.locator("summary:has-text('Дополнительно')").click(); p.locator("summary:has-text('Перерывы')").click(); f.locator("[name=breakMode]").select_option("exact"); p.click("#add-break")
    f.locator("[name=breakStart]").fill("2026-12-01T02:00"); f.locator("[name=breakEnd]").fill("2026-12-01T03:00")
    f.locator("[name=nightPercent]").fill("20")
    est = p.locator("#shift-estimate").inner_text().replace(" ", " ")
    check("ночная смена: 11 ч × 350 + 7 ночных ч × 70 = 4 340 ₽", "4 340" in est, est.replace("\n", " "))
    f.locator("button[type=submit]").click(); p.wait_for_timeout(150)

    p.click(".bottom-nav [data-nav=money], .nav [data-nav=money] >> nth=0")
    while "ноябрь" not in p.locator(".month-switch strong").inner_text().lower(): p.click("[data-month='-1']")
    p.click("[data-action=payment] >> nth=0")
    f.locator("[name=period]").fill("2026-11"); f.locator("[name=date]").fill("2026-12-05"); f.locator("[name=amount]").fill("5000")
    f.locator("button[type=submit]").click(); p.wait_for_timeout(150)
    txt = p.locator(".money-stats").inner_text().replace(" ", " ").replace("\n", " | ")
    check("ноябрь: начислено 5 390 ₽, НДФЛ 13 % → на руки 4 689 ₽, выплачено 5 000 ₽ → получено вперёд 311 ₽", "5 390 ₽" in txt and "Получено вперёд | 311 ₽" in txt, txt)

    p.click("[data-tab=payments]"); p.click("tr[data-payment]"); p.click("#delete-record")
    p.locator("#modal-form button[type=submit]").click(); p.click("#undo-action"); p.wait_for_timeout(150)
    check("удаление выплаты + «Отменить» пальцем: одна выплата", len(store(p)["payments"]) == 1)

    # Two tabs: a stale form must not overwrite a newer save.
    p2 = ctx.new_page(); p2.goto(url); p2.wait_for_selector(".shell")
    p.click("[data-action=adjustment] >> nth=0")
    p2.click("[data-action=payment] >> nth=0"); p2.locator("#modal-form [name=amount]").fill("100")
    p2.locator("#modal-form button[type=submit]").click(); p2.wait_for_timeout(150)
    f.locator("[name=amount]").fill("777"); f.locator("button[type=submit]").click(); p.wait_for_timeout(150)
    d = store(p)
    check("две вкладки: устаревшая форма не затирает новую запись", len(d["payments"]) == 2 and not d["adjustments"], p.locator("#form-error").inner_text())
    p2.close(); p.click("#cancel-modal"); p.reload(); p.wait_for_selector(".shell")

    # Reminders: enabled by the user, shown once, not repeated after reload.
    soon = (datetime.now() + timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M")
    p.click("[data-action=shift] >> nth=0")
    f.locator("#sh-date").fill(soon[:10]); f.locator("#sh-from").fill(soon[11:]); f.locator("#sh-to").fill((datetime.now() + timedelta(hours=8)).strftime("%H:%M"))
    f.locator("button[type=submit]").click()
    p.click(".bottom-nav [data-nav=settings], .nav [data-nav=settings] >> nth=0"); p.click("[data-companion=settings]")
    f.locator("[name=remindEnabled]").select_option("yes"); f.locator("button[type=submit]").click()
    p.wait_for_selector("#reminder-panel", timeout=5000)
    check("напоминание за 60 мин показано в открытом приложении", True)
    p.reload(); p.wait_for_selector(".shell"); p.wait_for_timeout(1500)
    check("после перезагрузки напоминание не повторяется", p.locator("#reminder-panel").count() == 0)

    p.click(".bottom-nav [data-nav=settings], .nav [data-nav=settings] >> nth=0")
    with p.expect_download() as dl: p.click("[data-action=backup]")
    backup = dl.value.path()
    p.evaluate("localStorage['smena.real.v1'] = '{broken'"); p.reload(); p.wait_for_selector(".shell")
    check("повреждённые данные: предупреждение", p.locator(".copy-guard").count() == 1)
    p.click(".bottom-nav [data-nav=settings], .nav [data-nav=settings] >> nth=0")
    p.set_input_files("#import-file", backup); p.locator("#modal-form button[type=submit]").click(); p.wait_for_timeout(200)
    d = store(p)
    check("восстановление из файла поверх повреждённых данных", d is not None and len(d["shifts"]) == 3, p.locator("#toast").inner_text())
    check("повреждённый оригинал сохранён в .damaged", p.evaluate("localStorage['smena.real.v1.damaged']") == "{broken")

    p.set_viewport_size({"width": 360, "height": 740})
    for v in ["home", "calendar", "money", "jobs", "settings"]:
        p.click(f".bottom-nav [data-nav={v}]")
        check(f"360 px, «{v}»: нет горизонтальной прокрутки", p.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        cut = p.evaluate("[...document.querySelectorAll('.stat strong, .money-stats strong')].filter(s => s.scrollWidth > s.clientWidth + 1).map(s => s.textContent)")
        check(f"360 px, «{v}»: суммы и часы не обрезаны", not cut, cut)

    server.terminate(); server.wait(); time.sleep(0.3)
    p.reload(); p.wait_for_selector(".shell", timeout=5000)
    check("перезагрузка при выключенном сервере (офлайн-кэш)", True)
    check("нет ошибок JavaScript", not errors, errors[:2])
    b.close()

def update_check(pw):
    """New SW version while a form is open: page must not reload by itself; update only by button."""
    tmp = Path(tempfile.mkdtemp()); shutil.copytree(ROOT / "dist", tmp / "dist")
    server = serve(tmp / "dist", 8131)
    try:
        b = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        p = b.new_page(locale="ru-RU"); p.set_default_timeout(8000)
        p.goto("http://localhost:8131/"); p.wait_for_selector(".shell"); p.evaluate("navigator.serviceWorker.ready")
        p.reload(); p.wait_for_selector(".shell")
        sw = tmp / "dist/sw.js"; sw.write_text(sw.read_text().replace("const CACHE='smena-v1.1.0-", "const CACHE='smena-v1.1.0-next-", 1))
        if p.evaluate("document.querySelector('#modal').open"): p.click("#cancel-modal")
        p.evaluate("window.__marker = 1")
        p.click(".nav [data-nav=settings] >> nth=0")
        p.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
        p.wait_for_function("navigator.serviceWorker.getRegistration().then(r => !!r.waiting)")
        p.click("[data-action=shift] >> nth=0"); p.wait_for_timeout(500)
        check("новая версия при открытой форме: страница не перезагрузилась", p.evaluate("window.__marker === 1"))
        p.click("#cancel-modal")
        p.wait_for_selector("#pwa-update:not([hidden])")
        with p.expect_navigation(): p.click("[data-companion=update]")
        p.wait_for_selector(".shell")
        check("обновление по кнопке активирует новую версию", p.evaluate("caches.keys().then(k => k.some(x => x.includes('next')))"))
        b.close()
    finally:
        server.terminate(); shutil.rmtree(tmp, ignore_errors=True)

def year_and_theme_check(pw):
    server = serve(ROOT / "dist", 8132)
    try:
        b = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        p = b.new_page(locale="ru-RU", viewport={"width": 360, "height": 800}, color_scheme="dark"); p.set_default_timeout(6000)
        p.goto("http://localhost:8132/"); p.wait_for_selector(".shell")
        check("тёмная тема: «Как в телефоне» следует системе", p.evaluate("document.documentElement.classList.contains('dark')"))
        p.click("#cancel-modal"); p.click(".bottom-nav [data-nav=settings]"); p.click("[data-action=demo]")
        p.click("[data-theme=light]")
        check("тёмная тема: выбор «Светлая» запоминается", not p.evaluate("document.documentElement.classList.contains('dark')") and p.evaluate("localStorage['smena.theme']") == "light")
        p.click(".bottom-nav [data-nav=calendar]"); p.click("[data-calmode=year]")
        check("год: 12 месяцев, без горизонтальной прокрутки на 360 px", p.locator(".mini-month").count() == 12 and p.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        p.click("[data-open-month='2026-11']")
        check("год: нажатие открывает месяц", "ноябрь" in p.locator(".month-switch strong").inner_text().lower())
        chip = p.evaluate("(()=>{const c=document.querySelector('.wide-cal .chip .cl-short');return c&&getComputedStyle(c).display!=='none'?c.textContent:''})()")
        check("календарь на телефоне: полные названия смен", chip in ("Дневная", "Ночная", "Сутки", "Подработка"), chip)
        p.click(".bottom-nav [data-nav=jobs]"); p.click("[data-action=person]")
        p.locator("#modal-form [name=name]").fill("Оля"); p.locator("#modal-form [name=pattern]").select_option("1/3")
        p.locator("#modal-form [name=start]").fill("2026-11-02")
        check("близкие: сутки через трое → 24 часа", p.locator("#modal-form [name=hours]").input_value() == "24")
        p.locator("#modal-form button[type=submit]").click()
        p.click(".bottom-nav [data-nav=calendar]")
        marks = p.evaluate("[...document.querySelectorAll('.day:not(.faded) .pmark')].map(m=>m.closest('.day').dataset.day.slice(8)).join(',')")
        check("близкие: отметки в календаре каждые 4 дня", marks.startswith("02,06,10,14"), marks)
        p.evaluate("window.__img=null;window.Android=Object.assign(window.Android||{},{shareImage:(b,n)=>{window.__img=[b.length,n]}})")
        p.click("[data-action=share]"); p.click("#share-image"); p.wait_for_timeout(300)
        img = p.evaluate("window.__img")
        check("календарь картинкой: PNG передан в Android", bool(img) and img[0] > 20000 and img[1] == "smena-2026-11.png", img)
        b.close()
    finally:
        server.terminate()

def money_extras_check(pw):
    """Premium in percent, vacation pay as income, vacation balance, hints, per-type reminder time."""
    server = serve(ROOT / "dist", 8133)
    try:
        b = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        p = b.new_page(locale="ru-RU", timezone_id="Europe/Moscow", viewport={"width": 411, "height": 860}); p.set_default_timeout(6000)
        p.on("dialog", lambda d: d.accept())
        p.goto("http://localhost:8133/"); p.wait_for_selector(".shell"); f = p.locator("#modal-form")
        f.locator("[name=name]").fill("Завод"); f.locator("[name=rate]").fill("400"); f.locator("[name=from]").fill("2026-11-01"); f.locator("[name=vacationDays]").fill("28")
        f.locator("button[type=submit]").click(); p.wait_for_selector("[data-preset]"); p.click("#cancel-modal")
        check("подсказка «Как пользоваться» на Обзоре закрывается", p.locator(".hint-card").count() == 1 and (p.click("[data-hint-close=home]") or p.locator(".hint-card").count() == 0))
        p.click(".topbar [data-action=shift]"); f.locator("#sh-date").fill("2026-11-10"); f.locator("#sh-from").fill("08:00"); f.locator("#sh-to").fill("18:00")
        f.locator("[name=status]").select_option("done"); f.locator("button[type=submit]").click()
        p.click(".bottom-nav [data-nav=money]"); p.evaluate("document.querySelector('[data-action=adjustment]').click()")
        f.locator("[name=period]").fill("2026-11"); f.locator("[name=percent]").fill("25"); f.locator("button[type=submit]").click()
        p.click(".bottom-nav [data-nav=calendar]"); p.evaluate("document.querySelector('[data-action=absence]').click()")
        f.locator("[name=startDate]").fill("2026-11-16"); f.locator("[name=endDate]").fill("2026-11-29"); f.locator("[name=pay]").fill("20000"); f.locator("button[type=submit]").click()
        p.click(".bottom-nav [data-nav=money]")
        while "ноябрь" not in p.locator(".month-switch strong").inner_text().lower(): p.click("[data-month='-1']")
        txt = p.locator(".money-stats").inner_text().replace("\u00a0", " ").replace("\n", " | ")
        check("премия 25 % + отпускные 20 000: начислено 25 000, на руки 21 750", "25 000 ₽" in txt and "Осталось получить | 21 750 ₽" in txt, txt)
        p.click(".bottom-nav [data-nav=jobs]")
        check("отпуск: использовано 14 из 28", "использовано 14 из 28" in p.locator(".vacation-line").inner_text())
        p.click(".bottom-nav [data-nav=settings]"); p.click("[data-companion=settings]")
        f.locator("[name=remindEnabled]").select_option("yes"); p.select_option("[data-label='Ночная']", "120"); f.locator("button[type=submit]").click()
        check("напоминание: у ночной смены своё время", p.evaluate("JSON.parse(localStorage['smena.real.v1']).reminders.byLabel['ночная']") == 120)
        p.click(".bottom-nav [data-nav=settings]"); p.click("[data-action=privacy]"); pol = p.locator("#modal").inner_text()
        check("политика конфиденциальности открывается в Настройках", "Политика конфиденциальности" in pol and "Как удалить данные" in pol and "${" not in pol)
        b.close()
    finally:
        server.terminate()

def offline_file_check(pw):
    b = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
    p = b.new_page(locale="ru-RU"); requests = []
    p.on("request", lambda r: requests.append(r.url))
    p.add_init_script("window.__swCalls = 0; try { const sw = navigator.serviceWorker; if (sw) sw.register = (...a) => { window.__swCalls++; return Promise.reject(Error('blocked')) } } catch {}")
    p.goto((ROOT / "dist/Smena_Offline.html").as_uri()); p.wait_for_selector(".shell")
    check("автономный HTML: открылся из файла", True)
    check("автономный HTML: нет сетевых запросов", all(u.startswith(("file:", "data:", "blob:")) for u in requests), [u for u in requests if not u.startswith(("file:", "data:"))][:3])
    check("автономный HTML: Service Worker не регистрируется", p.evaluate("window.__swCalls === 0"))
    b.close()

def plus_check(pw):
    """«Смена Плюс» in the Android app (bridge mocked): trial, free tier, paywall, purchase, early users."""
    server = serve(ROOT / "dist", 8134)
    mock = """window.__plus = 'null'; window.__bought = null; window.__payload = null;
window.Android = {scheduleAlarms(p){window.__payload=JSON.parse(p)}, status(){return JSON.stringify({notifications:true,exact:true,fullScreen:true,battery:true,tone:'Будильник',pinWidget:true,quiet:true})},
  plusStatus(){return window.__plus}, buyPlus(id){window.__bought=id}, restorePlus(){}, isDarkMode(){return false}, setDarkTheme(){}, applyBars(){},
  requestNotifications(){}, testAlarm(){}, pinWidget(){return true}, pinMonthWidget(){return true}, pinWeeksWidget(){return true}};"""
    def page(b, plus_state, data=None):
        ctx = b.new_context(locale="ru-RU", timezone_id="Europe/Moscow", viewport={"width": 411, "height": 860})
        init = mock + f"localStorage.setItem('smena.mode','real');localStorage.setItem('smena.hints',JSON.stringify({{home:1,calendar:1,money:1,jobs:1,settings:1}}));"
        if plus_state is not None: init += f"if(!localStorage.getItem('smena.plus'))localStorage.setItem('smena.plus',{json.dumps(json.dumps(plus_state))});"
        if data is not None: init += f"if(!localStorage.getItem('smena.real.v1'))localStorage.setItem('smena.real.v1',{json.dumps(json.dumps(data))});"
        ctx.add_init_script(init)
        p = ctx.new_page(); p.set_default_timeout(6000); p.on("dialog", lambda d: d.accept())
        p.goto("http://localhost:8134/"); p.wait_for_selector(".shell")
        return p
    try:
        b = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        # New install: trial starts today, not an early user.
        p = page(b, None)
        st = json.loads(p.evaluate("localStorage.getItem('smena.plus')") or "{}")
        check("Плюс: новая установка — пробный месяц с сегодняшнего дня, без подарка", st.get("trialStart") == datetime.now().strftime("%Y-%m-%d") and st.get("early") is False, st)
        f = p.locator("#modal-form"); f.locator("[name=name]").fill("Склад"); f.locator("[name=rate]").fill("300"); f.locator("button[type=submit]").click(); p.wait_for_selector("[data-preset]"); p.click("#cancel-modal")
        p.click(".bottom-nav [data-nav=settings]")
        check("Плюс: в Настройках «Пробный месяц: … 30 дней»", "Пробный месяц" in p.locator(".plus-card").inner_text() and "30 дней" in p.locator(".plus-card").inner_text())
        p.click(".bottom-nav [data-nav=jobs]"); p.evaluate("document.querySelector('[data-action=job]').click()")
        check("Плюс: в пробный месяц вторая работа открывается без оплаты", "Смена Плюс" not in p.locator("#modal h2").inner_text())
        data = p.evaluate("JSON.parse(localStorage.getItem('smena.real.v1'))")
        p.context.close()
        # Trial over (started 40 days ago), not early.
        old = (datetime.now() - timedelta(days=40)).strftime("%Y-%m-%d")
        p = page(b, {"trialStart": old, "early": False}, data)
        p.click(".bottom-nav [data-nav=jobs]"); p.evaluate("document.querySelector('[data-action=job]').click()")
        check("Плюс: после пробного месяца вторая работа → экран «Смена Плюс»", p.locator("#modal h2").inner_text() == "Смена Плюс" and p.locator("[data-buy]").count() == 3)
        p.click("[data-buy=smena_plus_year]")
        check("Плюс: кнопка «Год» вызывает оплату RuStore", p.evaluate("window.__bought") == "smena_plus_year")
        p.click("#cancel-modal")
        p.click(".bottom-nav [data-nav=calendar]"); p.evaluate("document.querySelector('[data-action=absence]').click()")
        check("Плюс: отпуск/больничный закрыт", p.locator("#modal h2").inner_text() == "Смена Плюс"); p.click("#cancel-modal")
        p.click(".topbar [data-action=shift]")
        check("Плюс: новая смена остаётся бесплатной", p.locator("#modal h2").inner_text() != "Смена Плюс"); p.click("#cancel-modal")
        p.click(".bottom-nav [data-nav=money]")
        check("Плюс: деньги и расчёт остаются бесплатными", p.locator(".money-stats, .stat").count() > 0 and p.locator("#modal[open]").count() == 0)
        p.click(".bottom-nav [data-nav=settings]"); p.evaluate("document.querySelector('[data-companion=settings]').click()")
        check("Плюс: настройка будильника закрыта", p.locator("#modal h2").inner_text() == "Смена Плюс"); p.click("#cancel-modal")
        pl = p.evaluate("window.__payload")
        check("Плюс: без Плюса будильники и виджеты не получают данных", pl is not None and pl.get("locked") is True and pl.get("alarms") == [] and pl.get("shifts") == [], {k: pl.get(k) for k in ("locked", "enabled")} if pl else None)
        p.click(".bottom-nav [data-nav=home]")
        check("Плюс: на Обзоре баннер «Пробный месяц закончился»", "Пробный месяц закончился" in p.locator(".plus-banner").inner_text())
        p.evaluate("window.__plus = JSON.stringify({active:true,product:'smena_plus_year'}); window.smenaPlusChanged('Смена Плюс подключена')")
        p.click(".bottom-nav [data-nav=jobs]"); p.evaluate("document.querySelector('[data-action=job]').click()")
        check("Плюс: после оплаты вторая работа открывается", p.locator("#modal h2").inner_text() != "Смена Плюс"); p.click("#cancel-modal")
        p.click(".bottom-nav [data-nav=home]")
        check("Плюс: после оплаты баннера нет, будильники снова получают данные", p.locator(".plus-banner").count() == 0 and p.evaluate("window.__payload.locked") is False)
        p.context.close()
        # Early user: data existed before the Plus version → gift.
        p = page(b, None, data)
        st = json.loads(p.evaluate("localStorage.getItem('smena.plus')") or "{}")
        p.click(".bottom-nav [data-nav=settings]")
        check("Плюс: у кого были записи до этой версии — Плюс навсегда в подарок", st.get("early") is True and "подарок" in p.locator(".plus-card").inner_text())
        b.close()
    finally:
        server.terminate()

with sync_playwright() as pw:
    server = serve(ROOT / "dist", 8130)
    try:
        scenario(pw, "http://localhost:8130/", server)
    except Exception as ex:
        results.append("STOP " + " ".join(l.strip() for l in str(ex).splitlines()[:3]))
    finally:
        server.terminate()
    for fn in (update_check, year_and_theme_check, money_extras_check, plus_check, offline_file_check):
        try: fn(pw)
        except Exception as ex: results.append(f"STOP {fn.__name__}: " + " ".join(l.strip() for l in str(ex).splitlines()[:3]))
print("\n".join(results))
sys.exit(1 if any(not r.startswith("OK") for r in results) else 0)
