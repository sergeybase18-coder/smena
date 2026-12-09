"""Build PNG icons, content-version the offline shell, generate standalone file."""
from pathlib import Path
import hashlib,json,re,subprocess,sys
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parents[1];d=root/'dist'
for size,name in [(192,'icon-192.png'),(512,'icon-512.png'),(512,'icon-maskable.png')]:
 im=Image.new('RGB',(size,size),'#182522');draw=ImageDraw.Draw(im);k=size/128
 for y,w in [(40,52),(64,36),(88,52)]:
  draw.line([(38*k,y*k),((38+w)*k,y*k)],fill='#c5ef6c',width=round(12*k))
  for x in [38,38+w]:draw.ellipse([(x-6)*k,(y-6)*k,(x+6)*k,(y+6)*k],fill='#c5ef6c')
 draw.ellipse([84*k,58*k,96*k,70*k],fill='#c5ef6c');im.save(d/name)
subprocess.run([sys.executable,str(root/'scripts/dark_theme.py')],check=True)  # regenerate html.dark rules from the light styles
assets=['index.html','app.js','core.js','reminders.js','pwa.js','style.css','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','icon-maskable.png']
h=hashlib.sha256()
for name in assets:h.update(name.encode());h.update((d/name).read_bytes())
p=d/'sw.js';p.write_text(re.sub(r"const CACHE='[^']+';",f"const CACHE='smena-v1.1.0-{h.hexdigest()[:12]}';",p.read_text(),count=1))
subprocess.run([sys.executable,str(root/'scripts/offline.py'),str(d/'Smena_Offline.html')],check=True)
