#!/usr/bin/env python3
"""RuStore reviews <-> GitHub issues.

  fetch              new/changed RuStore reviews -> issues labelled «RuStore-отзыв»
  reply ISSUE_NUMBER  send the approved reply (comment with <!-- rustore-reply -->) to RuStore

Secrets (GitHub → Settings → Secrets → Actions):
  RUSTORE_KEY_ID       key ID from RuStore Console → RuStore API
  RUSTORE_PRIVATE_KEY  private key from the same place (base64 string or PEM)
Nothing is ever sent to RuStore without the owner's «ответ-одобрен» label.
"""
import base64, json, os, re, ssl, subprocess, sys, urllib.error, urllib.request
from datetime import datetime, timezone

PACKAGE = os.environ.get("RUSTORE_PACKAGE", "ru.smenapay.app")
HOSTS = ["https://public-api-m.rustore.ru", "https://public-api.rustore.ru"]
EXTRA_CA = os.environ.get("RUSTORE_EXTRA_CA")  # Минцифры root, needed for the -m domain
LABEL_REVIEW, LABEL_OK, LABEL_SENT = "RuStore-отзыв", "ответ-одобрен", "ответ-отправлен"
REPLY_MARK = "<!-- rustore-reply -->"

ctx = ssl.create_default_context()
if EXTRA_CA and os.path.exists(EXTRA_CA):
    ctx.load_verify_locations(cafile=EXTRA_CA)


def http(method, url, token=None, body=None):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"})
    if token:
        req.add_header("Public-Token", token)
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"RuStore {method} {url.split('?')[0]} -> HTTP {e.code}: {e.read().decode()[:500]}")


def load_key():
    from cryptography.hazmat.primitives import serialization
    raw = os.environ.get("RUSTORE_PRIVATE_KEY", "").strip()
    kid = os.environ.get("RUSTORE_KEY_ID", "").strip()
    # diagnostics without revealing the secrets: only lengths and character classes
    print(f"secret check: KEY_ID length {len(kid)}, digits only: {kid.isdigit()}; "
          f"PRIVATE_KEY length {len(raw)}, has PEM header: {'BEGIN' in raw}, "
          f"base64 chars only: {bool(re.fullmatch(r'[A-Za-z0-9+/=\\s]*', raw))}")
    if len(raw) < 500:
        raise SystemExit("RUSTORE_PRIVATE_KEY looks empty or cut off (a real key is ~1600+ characters). "
                         "Paste the whole private key from RuStore Console again.")
    if "BEGIN" in raw:
        return serialization.load_pem_private_key(raw.encode(), None)
    der = base64.b64decode(re.sub(r"\s+", "", raw))
    try:
        return serialization.load_der_private_key(der, None)
    except ValueError:
        return serialization.load_pem_private_key(
            b"-----BEGIN RSA PRIVATE KEY-----\n" + base64.encodebytes(der) + b"-----END RSA PRIVATE KEY-----\n", None)


def auth():
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding
    key_id = os.environ["RUSTORE_KEY_ID"].strip()
    ts = datetime.now(timezone.utc).astimezone().isoformat(timespec="milliseconds")
    sig = load_key().sign((key_id + ts).encode(), padding.PKCS1v15(), hashes.SHA512())
    body = {"keyId": key_id, "timestamp": ts, "signature": base64.b64encode(sig).decode()}
    last = None
    for host in HOSTS:
        try:
            r = http("POST", f"{host}/public/auth/", body=body)
            if r.get("code") == "OK":
                print(f"auth OK via {host}")
                return host, r["body"]["jwe"]
            last = r
        except (urllib.error.URLError, ssl.SSLError, OSError) as e:
            last = e
            print(f"{host}: {e}")
    raise SystemExit(f"RuStore auth failed: {last}")


def gh(*args, input=None):
    return subprocess.run(["gh", *args], check=True, capture_output=True, text=True, input=input).stdout


def ensure_labels():
    for name, color in [(LABEL_REVIEW, "1d76db"), (LABEL_OK, "0e8a16"), (LABEL_SENT, "c2e0c6")]:
        subprocess.run(["gh", "label", "create", name, "--color", color, "--force"], capture_output=True)


def stars(n):
    n = int(n or 0)
    return "★" * n + "☆" * (5 - n)


def issue_body(c):
    dev = c.get("deviceInfo") or {}
    answers = "\n".join(f"> {a.get('text','')}" for a in c.get("devResponses") or [])
    return (
        f"**{stars(c.get('appRating'))}**  ·  {c.get('userName') or 'без имени'}  ·  {c.get('commentDateIso') or c.get('commentDate')}\n\n"
        f"{(c.get('commentText') or '(без текста)').strip()}\n\n"
        f"---\nВерсия: {c.get('appVersionName','?')} ({c.get('appVersionCode','?')})  ·  "
        f"Устройство: {dev.get('model') or dev.get('device') or '?'}, Android {dev.get('osVersion','?')}\n"
        f"Статус в RuStore: {c.get('commentStatus','?')}\n"
        + (f"\nУже есть ответ разработчика:\n{answers}\n" if answers else "")
        + f"\n<!-- rustore-comment-id: {c['commentId']} -->\n<!-- rustore-updated: {c.get('updatedAt')} -->\n"
    )


def known_issues():
    out = json.loads(gh("issue", "list", "--label", LABEL_REVIEW, "--state", "all", "--limit", "1000",
                        "--json", "number,body"))
    res = {}
    for i in out:
        m = re.search(r"rustore-comment-id: (\d+)", i["body"] or "")
        u = re.search(r"rustore-updated: (.*?) -->", i["body"] or "")
        if m:
            res[int(m.group(1))] = (i["number"], u.group(1) if u else None)
    return res


def fetch():
    host, token = auth()
    ensure_labels()
    known = known_issues()
    new = changed = 0
    for page in range(0, 50):
        r = http("GET", f"{host}/public/v1/application/{PACKAGE}/comment?page={page}&size=100", token)
        items = r.get("body") or []
        if isinstance(items, dict):
            items = items.get("content") or []
        if not items:
            break
        for c in items:
            cid = int(c["commentId"])
            text = (c.get("commentText") or "").strip()
            title = f"{stars(c.get('appRating'))} {c.get('userName') or ''}: {text[:60] or 'оценка без текста'}"
            if cid not in known:
                gh("issue", "create", "--title", title, "--label", LABEL_REVIEW, "--body-file", "-", input=issue_body(c))
                new += 1
            elif known[cid][1] != str(c.get("updatedAt")):
                num = str(known[cid][0])
                gh("issue", "comment", num, "--body-file", "-", input="**Отзыв изменён или появился ответ:**\n\n" + issue_body(c))
                gh("issue", "edit", num, "--body-file", "-", input=issue_body(c))
                gh("issue", "reopen", num)
                changed += 1
        if len(items) < 100:
            break
    print(f"new reviews: {new}, changed: {changed}")
    total = len(known) + new
    if new or changed:
        notify(f"📥 «Смена»: новых отзывов в RuStore — {new}, изменённых — {changed}. "
               "Разбираю, карточки с ответами придут сюда в течение часа.")
    else:
        notify(f"✅ Утренняя проверка RuStore: новых отзывов по «Смене» нет "
               f"(всего получено за всё время: {total}). Бот работает.")


def notify(text):
    """Short status line to the owner's Telegram (if the bot is set up)."""
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    try:
        chat = json.load(open(os.path.join(os.path.dirname(__file__), "telegram.json")))["chat_id"]
    except Exception:
        chat = None
    if not token or not chat:
        return
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage",
                                 data=json.dumps({"chat_id": chat, "text": text}).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        urllib.request.urlopen(req, timeout=30).read()
    except Exception as e:
        print("telegram notify failed:", e)


def reply(number):
    issue = json.loads(gh("issue", "view", str(number), "--json", "body,comments,labels"))
    m = re.search(r"rustore-comment-id: (\d+)", issue["body"] or "")
    if not m:
        raise SystemExit("issue has no rustore-comment-id")
    drafts = [c["body"] for c in issue["comments"] if REPLY_MARK in c["body"]]
    if not drafts:
        raise SystemExit("no comment with the reply marker <!-- rustore-reply -->")
    text = drafts[-1].replace(REPLY_MARK, "")
    text = re.sub(r"^\*\*Черновик ответа[^\n]*\n", "", text.strip()).strip()
    if not 1 <= len(text) <= 500:
        raise SystemExit(f"reply must be 1–500 characters, now {len(text)}")
    host, token = auth()
    r = http("POST", f"{host}/public/v1/application/{PACKAGE}/feedback?commentId={m.group(1)}", token, {"message": text})
    if r.get("code") != "OK":
        raise SystemExit(f"RuStore refused: {r}")
    gh("issue", "comment", str(number), "--body", f"✅ Ответ отправлен в RuStore (id {r['body']['id']}):\n\n> {text}")
    subprocess.run(["gh", "label", "create", LABEL_SENT, "--color", "c2e0c6", "--force"], capture_output=True)
    subprocess.run(["gh", "issue", "edit", str(number), "--add-label", LABEL_SENT], capture_output=True)
    subprocess.run(["gh", "issue", "edit", str(number), "--remove-label", LABEL_OK], capture_output=True)
    print("reply sent")


if __name__ == "__main__":
    if sys.argv[1:2] == ["fetch"]:
        fetch()
    elif sys.argv[1:2] == ["reply"] and len(sys.argv) == 3:
        reply(int(sys.argv[2]))
    else:
        raise SystemExit(__doc__)
