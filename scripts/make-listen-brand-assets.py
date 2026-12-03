#!/usr/bin/env python3
"""Generate Listening Room brand assets from the owner-approved masters.
usage: make-brand-assets.py <app-icon.png (square emblem on flat background)> <logo-card 16:9 .png> <out-dir> <share-card ~1.9:1 .png>
Outputs (relative to listen/): icon-192.png icon-512.png icon-maskable-192.png icon-maskable-512.png
apple-touch-icon.png favicon-16.png favicon-32.png favicon-48.png favicon.ico hm-emblem-96.webp
brand/heavy-moose-cinema-1024.webp brand/heavy-moose-cinema-640.webp og-card.jpg  + sources.json"""
import sys, os, json, hashlib, io
from PIL import Image, ImageDraw, ImageFilter
BG=(9,6,15)  # fallback only; replaced below by the master's sampled corner colour
emb_p, card_p, out, share_p = sys.argv[1:5]
os.makedirs(os.path.join(out,'brand'),exist_ok=True)
sha=lambda p:hashlib.sha256(open(p,'rb').read()).hexdigest()
E=Image.open(emb_p).convert('RGB'); C=Image.open(card_p).convert('RGB')
assert E.size[0]==E.size[1], 'emblem must be square: %s'%(E.size,)
# pad colour = the master's own flat background (median of the four corner pixels), not an assumed #09060F
_c=[E.getpixel(p) for p in ((2,2),(E.size[0]-3,2),(2,E.size[1]-3),(E.size[0]-3,E.size[1]-3))]
BG=tuple(sorted(v[i] for v in _c)[1] for i in range(3))
# small sizes (favicons, 46px nav emblem): crop the outer 10% of empty background for legibility (glyph spans 12%-88%)
_m=int(E.size[0]*0.10); ET=E.crop((_m,_m,E.size[0]-_m,E.size[1]-_m))
def png(im,name,colors=None):
    p=os.path.join(out,name)
    if colors: im=im.quantize(colors=colors,method=Image.Quantize.FASTOCTREE)
    im.save(p,optimize=True); return p
def fit(im,s): return im.resize((s,s),Image.LANCZOS)
made={}
# any-purpose icons: full bleed (master already sits on its own dark background)
for s in (192,512): made[f'icon-{s}.png']=png(fit(E,s),f'icon-{s}.png',256)
# maskable: the app-icon master is already centred at ~70%, but its antler tips reach 0.427 of the width from centre,
# just past the 0.40 safe circle; scaling to 92% on the master's own background brings them to ~0.393.
def maskable(s,scale=0.92):
    inner=int(round(s*scale)); c=Image.new('RGB',(s,s),BG); o=(s-inner)//2; c.paste(fit(E,inner),(o,o)); return c
for s in (192,512): made[f'icon-maskable-{s}.png']=png(maskable(s),f'icon-maskable-{s}.png',256)
made['apple-touch-icon.png']=png(fit(E,180),'apple-touch-icon.png',256)
for s in (16,32,48): made[f'favicon-{s}.png']=png(fit(ET,s),f'favicon-{s}.png')
ico=os.path.join(out,'favicon.ico'); fit(ET,48).save(ico,sizes=[(16,16),(32,32),(48,48)]); made['favicon.ico']=ico
p=os.path.join(out,'hm-emblem-96.webp'); fit(ET,96).save(p,'WEBP',quality=88,method=6); made['hm-emblem-96.webp']=p
# cinematic logo card: hero (desktop 1024 / mobile 640), keep the approved 16:9 art uncropped
for w in (1024,640):
    p=os.path.join(out,'brand',f'heavy-moose-cinema-{w}.webp'); C.resize((w,round(w*C.size[1]/C.size[0])),Image.LANCZOS).save(p,'WEBP',quality=76,method=6); made[f'brand/heavy-moose-cinema-{w}.webp']=p
# Open Graph / Twitter 1200x630 from the share card: scale to 1200 wide, then centre-crop (or pad with the card's own
# edge colour) to 630 tall. The share card is 1.904:1, so at most a pixel or two is trimmed; all text and the emblem keep wide margins.
S=Image.open(share_p).convert('RGB'); sh=round(S.size[1]*1200/S.size[0]); ss=S.resize((1200,sh),Image.LANCZOS)
if sh>=630: og=ss.crop((0,(sh-630)//2,1200,(sh-630)//2+630))
else:
    edge=tuple(int(v) for v in ss.crop((0,0,1200,3)).resize((1,1),Image.BOX).getpixel((0,0))); og=Image.new('RGB',(1200,630),edge); og.paste(ss,(0,(630-sh)//2))
p=os.path.join(out,'og-card.jpg'); og.save(p,'JPEG',quality=80,optimize=True,progressive=True); made['og-card.jpg']=p
rep={'padColor':'#%02x%02x%02x'%BG,'sources':{'appIcon':{'file':os.path.basename(emb_p),'size':E.size,'bytes':os.path.getsize(emb_p),'sha256':sha(emb_p)},
 'logoCard':{'file':os.path.basename(card_p),'size':C.size,'bytes':os.path.getsize(card_p),'sha256':sha(card_p)},
 'shareCard':{'file':os.path.basename(share_p),'size':S.size,'bytes':os.path.getsize(share_p),'sha256':sha(share_p)}},
 'outputs':{k:{'bytes':os.path.getsize(v),'size':Image.open(v).size,'sha256':sha(v)} for k,v in made.items()}}
rep['totalBytes']=sum(o['bytes'] for o in rep['outputs'].values())
json.dump(rep,open(os.path.join(out,'sources.json'),'w'),indent=1); print(json.dumps({k:v['bytes'] for k,v in rep['outputs'].items()}),'TOTAL',rep['totalBytes'])
