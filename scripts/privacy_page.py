"""Build store/privacy.html (page for the RuStore card) from the policy text inside dist/app.js."""
from pathlib import Path
import re
root=Path(__file__).resolve().parents[1]
src=(root/'dist/app.js').read_text()
block=src[src.index('/* policy:begin */'):src.index('/* policy:end */')]
email=re.search(r"const SUPPORT_EMAIL='([^']*)'",block).group(1)
date=re.search(r"const POLICY_DATE='([^']*)'",block).group(1)
body=re.search(r"const POLICY=`(.*?)`;",block,re.S).group(1)
body=body.replace('${POLICY_DATE}',date)
body=re.sub(r"\$\{SUPPORT_EMAIL\?`(.*?)`:''\}",(lambda m:m.group(1).replace('${SUPPORT_EMAIL}',email)) if email else '',body,flags=re.S)
assert '${' not in body
html=f'''<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Смена — политика конфиденциальности</title>
<style>body{{font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1d2433;max-width:760px;margin:0 auto;padding:24px 18px 48px}}h1{{font-size:24px}}h3{{font-size:17px;margin:22px 0 6px}}ul{{padding-left:22px}}li{{margin:4px 0}}a{{color:#2f5bd3}}</style>
</head><body><h1>Политика конфиденциальности приложения «Смена»</h1>
{body}
</body></html>
'''
out=root/'store/privacy.html';out.write_text(html);print('Built',out.relative_to(root))
