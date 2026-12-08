"""Build standalone HTML. Keep module order dependency-first, no external requests."""
from pathlib import Path
import base64,re,sys
root=Path(__file__).resolve().parents[1];d=root/'dist'
logo='data:image/svg+xml;base64,'+base64.b64encode((d/'icon.svg').read_bytes()).decode()
code=[]
for name in ['core.js','reminders.js','pwa.js','app.js']:
 source=(d/name).read_text()
 source=re.sub(r'^import .*?;\s*','',source,flags=re.M)
 source=re.sub(r'^export ','',source,flags=re.M)
 source=source.replace('const OFFLINE_BUNDLE=false;','const OFFLINE_BUNDLE=true;').replace('./icon.svg',logo)
 code.append(source)
html=(d/'index.html').read_text().replace('href="./icon.svg"',f'href="{logo}"')
html=re.sub(r'<link[^>]*rel="(?:manifest|apple-touch-icon)"[^>]*>','',html)
html=html.replace('<link rel="stylesheet" href="./style.css">','<style>'+(d/'style.css').read_text()+'</style>')
html=html.replace('<script type="module" src="./app.js"></script>','<script type="module">'+'\n'.join(code).replace('</script','<\\/script')+'</script>')
html=html.replace('<title>Смена — часы и зарплата</title>','<title>Смена 1.1 — автономная версия</title>')
assert 'src="./app.js"' not in html and "from './" not in html
out=Path(sys.argv[1]).resolve();out.write_text(html)
print(f'Built {out.name}: {out.stat().st_size} bytes')
