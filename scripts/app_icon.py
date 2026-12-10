"""App icon from assets/icon-source.png (rounded-square artwork): store 512, web PNGs, Android adaptive icon."""
from pathlib import Path
import numpy as np
from PIL import Image,ImageFilter
root=Path(__file__).resolve().parents[1]
src=Image.open(root/'assets/icon-source.png').convert('RGB')
W=src.width;C=W/2
R=0.415*W  # circle that holds the clock artwork, inside the source's own glass frame
def master(n,art):
    """n×n opaque icon; artwork circle diameter = art × n, on a seamless dark-green radial gradient."""
    y,x=np.mgrid[0:n,0:n];r=np.hypot(x-n/2,y-n/2)/(n/2)
    c0=np.array([6,46,28]);c1=np.array([1,22,11])
    bg=(c0+(c1-c0)*np.clip(r,0,1.2)[...,None]/1.2).astype(np.uint8)
    out=Image.fromarray(bg,'RGB')
    d=round(art*n);crop=src.crop((round(C-R),round(C-R),round(C+R),round(C+R))).resize((d,d),Image.LANCZOS)
    m=Image.new('L',(d,d),0);yy,xx=np.mgrid[0:d,0:d];rr=np.hypot(xx-d/2,yy-d/2)/(d/2)
    m=Image.fromarray((np.clip((1-rr)/0.10,0,1)*255).astype(np.uint8),'L')
    out.paste(crop,((n-d)//2,(n-d)//2),m);return out
(root/'store').mkdir(exist_ok=True)
master(1024,0.82).resize((512,512),Image.LANCZOS).save(root/'store/icon-512.png')
d=root/'dist'
for size,name,art in [(192,'icon-192.png',0.82),(512,'icon-512.png',0.82),(512,'icon-maskable.png',0.66)]:
    master(size*2,art).resize((size,size),Image.LANCZOS).save(d/name)
res=root/'android/app/src/main/res'
big=master(864,0.60)  # adaptive layer 108dp; artwork ≈ 73dp so the clock stays inside the 72dp visible area
for q,px in [('mdpi',108),('hdpi',162),('xhdpi',216),('xxhdpi',324),('xxxhdpi',432)]:
    (res/f'mipmap-{q}').mkdir(exist_ok=True)
    big.resize((px,px),Image.LANCZOS).save(res/f'mipmap-{q}/ic_launcher_fg.png')
(res/'mipmap-anydpi-v26').mkdir(exist_ok=True)
(res/'mipmap-anydpi-v26/ic_launcher.xml').write_text('''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/ic_launcher_bg"/>
  <foreground android:drawable="@mipmap/ic_launcher_fg"/>
</adaptive-icon>
''')
(res/'values/ic_launcher.xml').write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_bg">#01160B</color></resources>\n')
import base64,io
buf=io.BytesIO();master(256,0.86).resize((128,128),Image.LANCZOS).save(buf,'PNG')
(d/'icon.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 128 128"><clipPath id="r"><rect width="128" height="128" rx="30"/></clipPath><image clip-path="url(#r)" width="128" height="128" href="data:image/png;base64,'+base64.b64encode(buf.getvalue()).decode()+'"/></svg>')
print('icons built')
