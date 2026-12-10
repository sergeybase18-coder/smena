#!/usr/bin/env python3
"""Telegram bot for RuStore reviews of «Смена» (runs inside GitHub Actions, no server).

  setup   print the chats that wrote /start to the bot (to find the owner's chat id)
  run     process button presses / text replies from the owner, then post cards for reviews
          that Claude has analysed (label «разобран») and that were not sent to Telegram yet

Only the chat id in scripts/telegram.json is obeyed; everyone else is ignored.
Card buttons:  ✅ Отправить ответ  ·  🔧 Принять исправление  ·  🙈 Не отвечать
To change the reply text: answer the card in Telegram (swipe → Ответить) with the new text.
"""
import html, json, os, re, subprocess, sys, time, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(__file__))
TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
REPO = os.environ.get("GITHUB_REPOSITORY", "sergeybase18-coder/smena")
CFG = os.path.join(os.path.dirname(__file__), "telegram.json")
L_REVIEW, L_DONE, L_TG, L_SENT, L_SKIP = "RuStore-отзыв", "разобран", "в-telegram", "ответ-отправлен", "без-ответа"
REPLY_MARK, ANALYSIS_MARK = "<!-- rustore-reply -->", "<!-- rustore-analysis -->"


def tg(method, **params):
    data = json.dumps(params).encode()
    req = urllib.request.Request(f"https://api.telegram.org/bot{TOKEN}/{method}", data=data,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=70) as r:
            return json.loads(r.read().decode()).get("result")
    except urllib.error.HTTPError as e:
        print(f"telegram {method}: HTTP {e.code} {e.read().decode()[:300]}")
        return None


def gh(*args, input=None, check=True):
    return subprocess.run(["gh", *args], check=check, capture_output=True, text=True, input=input).stdout


def owner_chat():
    try:
        return int(json.load(open(CFG))["chat_id"])
    except Exception:
        return None


def esc(s):
    return html.escape(s or "", quote=False)


def issue(n):
    return json.loads(gh("issue", "view", str(n), "--json", "number,title,body,comments,labels,state"))


def draft_of(i):
    d = [c["body"] for c in i["comments"] if REPLY_MARK in c["body"]]
    if not d:
        return ""
    t = d[-1].replace(REPLY_MARK, "").strip()
    return re.sub(r"^\*\*Черновик ответа[^\n]*\n", "", t).strip()


def analysis_of(i):
    a = [c["body"] for c in i["comments"] if ANALYSIS_MARK in c["body"]]
    return a[-1].replace(ANALYSIS_MARK, "").strip() if a else ""


def pr_of(i):
    m = re.search(r"PR:?\s*#(\d+)", analysis_of(i))
    return int(m.group(1)) if m else None


def review_text(i):
    body = (i["body"] or "").split("\n---\n")[0]
    return body.replace("**", "").strip()


def card(i, note=""):
    n = i["number"]
    text = (f"<b>Отзыв #{n} · «Смена»</b>\n{esc(review_text(i))[:1500]}\n\n"
            + (f"<b>Разбор:</b> {esc(re.sub(r'PR:?\s*#\d+', '', analysis_of(i)).strip())[:800]}\n\n" if analysis_of(i) else "")
            + f"<b>Ответ клиенту:</b>\n{esc(draft_of(i))[:600] or '— черновика нет —'}"
            + (f"\n\n{note}" if note else "")
            + "\n\n<i>Изменить ответ — ответьте на это сообщение новым текстом.</i>")
    rows = [[{"text": "✅ Отправить ответ", "callback_data": f"send:{n}"}]]
    if pr_of(i):
        rows.append([{"text": f"🔧 Принять исправление (PR #{pr_of(i)})", "callback_data": f"merge:{n}"}])
    rows.append([{"text": "🙈 Не отвечать", "callback_data": f"skip:{n}"}])
    return text, {"inline_keyboard": rows}


def final_edit(chat, msg_id, old_text, status):
    tg("editMessageText", chat_id=chat, message_id=msg_id, parse_mode="HTML",
       text=esc(old_text)[:3500] + f"\n\n<b>{esc(status)}</b>")


def handle_callback(cq, chat):
    data, msg = cq.get("data", ""), cq.get("message") or {}
    tg("answerCallbackQuery", callback_query_id=cq["id"], text="Принято, выполняю…")
    action, _, num = data.partition(":")
    n = int(num)
    i = issue(n)
    if action == "send":
        if L_SENT in [l["name"] for l in i["labels"]]:
            status = "Ответ уже был отправлен раньше."
        else:
            import rustore_reviews
            try:
                rustore_reviews.reply(n)
                status = "✅ Ответ отправлен клиенту в RuStore."
            except SystemExit as e:
                status = f"⚠️ Не отправлено: {e}"
        if pr_of(i) and status.startswith("✅"):
            text, kb = card(issue(n), status)
            tg("editMessageText", chat_id=chat, message_id=msg["message_id"], parse_mode="HTML", text=text,
               reply_markup={"inline_keyboard": [r for r in kb["inline_keyboard"] if r[0]["callback_data"].startswith("merge")]})
            return
        final_edit(chat, msg["message_id"], msg.get("text", ""), status)
        if status.startswith("✅"):
            gh("issue", "close", str(n), check=False)
    elif action == "merge":
        pr = pr_of(i)
        out = subprocess.run(["gh", "api", "-X", "PUT", f"repos/{REPO}/pulls/{pr}/merge", "-f", "merge_method=squash"],
                             capture_output=True, text=True)
        if out.returncode == 0:
            subprocess.run(["gh", "api", "-X", "POST", f"repos/{REPO}/actions/workflows/android.yml/dispatches",
                            "-f", "ref=main"], capture_output=True)
            gh("issue", "comment", str(n), "--body", f"🔧 Исправление PR #{pr} принято владельцем через Telegram.")
            status = (f"🔧 Исправление PR #{pr} принято. Новая сборка для RuStore будет готова примерно через "
                      "10 минут (релиз «rustore» на GitHub) — её нужно загрузить в RuStore Консоль.")
        else:
            status = f"⚠️ Не удалось принять PR #{pr}: {out.stderr.strip()[:200]}"
        final_edit(chat, msg["message_id"], msg.get("text", ""), status)
    elif action == "skip":
        gh("issue", "edit", str(n), "--add-label", L_SKIP, check=False)
        gh("issue", "close", str(n), check=False)
        final_edit(chat, msg["message_id"], msg.get("text", ""), "🙈 Оставлено без ответа.")


def handle_text(m, chat):
    text = (m.get("text") or "").strip()
    rep = m.get("reply_to_message") or {}
    num = re.search(r"Отзыв #(\d+)", rep.get("text", ""))
    if text.startswith("/start"):
        tg("sendMessage", chat_id=chat, text="Бот отзывов «Смены» на связи. Карточки с новыми отзывами будут приходить сюда.")
        return
    if not num:
        tg("sendMessage", chat_id=chat, text="Чтобы изменить ответ клиенту, ответьте (свайп → «Ответить») на карточку отзыва новым текстом.")
        return
    n = int(num.group(1))
    if not 1 <= len(text) <= 500:
        tg("sendMessage", chat_id=chat, text=f"Ответ в RuStore должен быть до 500 символов, сейчас {len(text)}. Сократите, пожалуйста.")
        return
    gh("issue", "comment", str(n), "--body-file", "-", input=f"**Черновик ответа (текст владельца):**\n{text}\n{REPLY_MARK}")
    t, kb = card(issue(n), "✏️ Текст ответа заменён на ваш.")
    tg("sendMessage", chat_id=chat, text=t, parse_mode="HTML", reply_markup=kb)


def process_updates(chat, wait):
    """Handle everything the owner sent; returns True if anything was handled."""
    acted, offset = False, None
    ups = tg("getUpdates", timeout=wait, allowed_updates=["message", "callback_query"]) or []
    while ups:
        for u in ups:
            offset = u["update_id"] + 1
            src = (u.get("callback_query") or {}).get("message", {}).get("chat", {}).get("id") \
                or (u.get("message") or {}).get("chat", {}).get("id")
            if src != chat:
                continue
            acted = True
            try:
                if "callback_query" in u:
                    handle_callback(u["callback_query"], chat)
                elif "message" in u:
                    handle_text(u["message"], chat)
            except Exception as e:  # keep the bot alive, report in Telegram
                print("error:", repr(e))
                tg("sendMessage", chat_id=chat, text=f"⚠️ Ошибка при обработке: {str(e)[:300]}")
        ups = tg("getUpdates", offset=offset, timeout=0) or []  # confirms handled updates
    return acted


def post_cards(chat):
    out = json.loads(gh("issue", "list", "--label", L_REVIEW, "--label", L_DONE, "--state", "open",
                        "--limit", "50", "--json", "number,labels"))
    sent = 0
    for it in sorted(out, key=lambda x: x["number"]):
        names = [l["name"] for l in it["labels"]]
        if L_TG in names or L_SENT in names:
            continue
        t, kb = card(issue(it["number"]))
        if tg("sendMessage", chat_id=chat, text=t, parse_mode="HTML", reply_markup=kb):
            gh("issue", "edit", str(it["number"]), "--add-label", L_TG)
            sent += 1
    return sent


def main():
    if not TOKEN:
        raise SystemExit("TELEGRAM_BOT_TOKEN secret is missing")
    mode = sys.argv[1] if len(sys.argv) > 1 else "run"
    if mode == "setup":
        me = tg("getMe") or {}
        print(f"token belongs to bot @{me.get('username')} ({me.get('first_name')})")
        wh = tg("getWebhookInfo") or {}
        print(f"webhook: {wh.get('url') or 'none'}, pending updates: {wh.get('pending_update_count')}")
        for u in tg("getUpdates", timeout=0) or []:
            c = (u.get("message") or {}).get("chat") or {}
            if c:
                print(f"chat id {c.get('id')}  name {c.get('first_name','')} {c.get('last_name','')} @{c.get('username','')}  text {(u['message'].get('text') or '')[:20]}")
        return
    chat = owner_chat()
    if not chat:
        raise SystemExit("owner chat id is not set in scripts/telegram.json")
    subprocess.run(["gh", "label", "create", L_TG, "--color", "bfdadc", "--force"], capture_output=True)
    subprocess.run(["gh", "label", "create", L_SKIP, "--color", "eeeeee", "--force"], capture_output=True)
    subprocess.run(["gh", "label", "create", L_DONE, "--color", "fbca04", "--force"], capture_output=True)
    acted = process_updates(chat, 0)
    n = post_cards(chat)
    print(f"cards sent: {n}, owner actions: {acted}")
    # stay a few minutes after activity so that the next button presses are handled quickly
    deadline = time.time() + (240 if (n or acted) else 0)
    while time.time() < deadline:
        if process_updates(chat, 50):
            deadline = time.time() + 240


if __name__ == "__main__":
    main()
