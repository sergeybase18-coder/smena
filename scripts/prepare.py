"""Build PNG icons, content-version the offline shell, generate standalone file."""
from pathlib import Path
import hashlib,json,re,subprocess,sys
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parents[1];d=root/'dist'
subprocess.run([sys.executable,str(root/'scripts/app_icon.py')],check=True)  # store, web and Android icons from assets/icon-source.png
subprocess.run([sys.executable,str(root/'scripts/dark_theme.py')],check=True)  # regenerate html.dark rules from the light styles
assets=['index.html','app.js','core.js','reminders.js','pwa.js','style.css','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','icon-maskable.png']
h=hashlib.sha256()
for name in assets:h.update(name.encode());h.update((d/name).read_bytes())
p=d/'sw.js';p.write_text(re.sub(r"const CACHE='[^']+';",f"const CACHE='smena-v1.1.0-{h.hexdigest()[:12]}';",p.read_text(),count=1))
subprocess.run([sys.executable,str(root/'scripts/offline.py'),str(d/'Smena_Offline.html')],check=True)
