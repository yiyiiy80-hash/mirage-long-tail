#!/usr/bin/env python3
"""MIRAGE demo video FINAL — live data captures, EN narration + burned captions."""
import subprocess, json, os, textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), '..')
SRC = os.path.join(ROOT, 'video', 'src-live')
FRAMES = os.path.join(ROOT, 'video', 'frames-live')
os.makedirs(FRAMES, exist_ok=True)
W, H = 1920, 1080
INK=(7,9,13); AMBER=(245,176,65); TEAL=(45,212,191); TEXT=(232,236,244); MUTED=(152,162,184)
SERIF='/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'
SERIF_I='/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf'
SANS='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
MONO='/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'

SEGMENTS=[
 ("title","Beyond Solana's top one hundred, every tracker ranks tokens by volume. But volume is the easiest number in crypto to fake. MIRAGE asks a different question: is that volume real?"),
 ("radar","This is the live radar, running on CoinGecko onchain data. Right now it audits twenty-four long-tail pools. Median Mirage Score: fifty-two. And thirty-two percent of today's volume sits in mirage-risk pools."),
 ("heat","Narrative heat shows which story is manufacturing the most mirage today, and every card explains itself in one sentence, generated from the data. No raw tables. A verdict you can read."),
 ("report","Open the worst offender and you get a shareable audit report. Remember Punch scores seventy-seven: its volume is thirty-six times the entire liquidity reserve, and thirty-eight hundred wallets generated nearly twelve thousand trades."),
 ("factors","The audit is factor by factor, with raw inputs shown: volume against liquidity, trades against unique traders, holder concentration — the top ten wallets hold fifty-nine percent — exit depth, trust signals, and pool age."),
 ("tape","Plus forty-eight hours of OHLCV, who holds the supply, and a trades tape that marks repeat wallets. Fifty-one of one hundred fifty wallets here traded more than once. Loops leave fingerprints."),
 ("method","And the methodology is fully public: exact formula, weights, CoinGecko endpoints, and honest limitations. Missing data is excluded, never guessed. Audit the auditor."),
 ("closing","MIRAGE. A liquidity audit for Solana's long tail, live at mirage-long-tail dot pages dot dev. Data by CoinGecko API. Is that volume real? Now you can check."),
]

def card(path, lines):
    img=Image.new('RGB',(W,H),INK); d=ImageDraw.Draw(img)
    for i,col in enumerate([AMBER,TEAL]):
        d.arc([W//2-340,130+i*46,W//2+340,540+i*46],start=180,end=360,fill=col,width=10)
    y=450
    for text,fp,size,color in lines:
        f=ImageFont.truetype(fp,size); bb=d.textbbox((0,0),text,font=f)
        d.text(((W-(bb[2]-bb[0]))/2,y),text,font=f,fill=color); y+=size+34
    img.save(path)

def frame_from_shot(src,y0,out):
    img=Image.open(src).convert('RGB')
    crop=img.crop((0,y0,img.width,y0+900)).resize((W,H),Image.LANCZOS)
    crop.save(out)

card(os.path.join(FRAMES,'title.png'),[
 ("M I R A G E",SERIF,120,TEXT),
 ("Is that volume real?",SERIF_I,64,AMBER),
 ("A LIQUIDITY AUDIT FOR SOLANA'S LONG TAIL",MONO,30,MUTED),
 ("LIVE DATA · DATA BY COINGECKO API",MONO,28,TEAL),
])
frame_from_shot(os.path.join(SRC,'radar-tall.png'),0,os.path.join(FRAMES,'radar.png'))
frame_from_shot(os.path.join(SRC,'radar-tall.png'),980,os.path.join(FRAMES,'heat.png'))
frame_from_shot(os.path.join(SRC,'report-tall.png'),40,os.path.join(FRAMES,'report.png'))
frame_from_shot(os.path.join(SRC,'report-tall.png'),1010,os.path.join(FRAMES,'factors.png'))
frame_from_shot(os.path.join(SRC,'report-tall.png'),2080,os.path.join(FRAMES,'tape.png'))
frame_from_shot(os.path.join(SRC,'method-tall.png'),0,os.path.join(FRAMES,'method.png'))
card(os.path.join(FRAMES,'closing.png'),[
 ("M I R A G E",SERIF,110,TEXT),
 ("Is that volume real? Now you can check.",SERIF_I,52,AMBER),
 ("MIRAGE-LONG-TAIL.PAGES.DEV",MONO,34,TEXT),
 ("DATA BY COINGECKO API · BUILT ON SOLANA",MONO,28,MUTED),
])

def probe(p):
    out=subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','json',p])
    return float(json.loads(out)['format']['duration'])
def ass_time(t):
    return f"{int(t//3600)}:{int(t%3600//60):02d}:{t%60:05.2f}"

segments=[]
for name,text in SEGMENTS:
    audio=os.path.join(FRAMES,f'{name}.mp3')
    subprocess.run(['/opt/hatch/bin/tts','speak','--output',audio,'--language','en','--speed','100','--text',text],check=True,capture_output=True)
    dur=probe(audio)+0.55
    seg=os.path.join(FRAMES,f'{name}.mp4')
    # slow Ken Burns zoom-in (frame-by-frame via scale+crop, no zoompan tremble)
    vf=(f"scale=2112:1188,crop=1920:1080:x='(iw-ow)*t/{dur:.2f}':y='(ih-oh)/2',"
        f"fade=t=in:st=0:d=0.35,fade=t=out:st={dur-0.35:.2f}:d=0.35,format=yuv420p")
    subprocess.run(['ffmpeg','-y','-loop','1','-i',os.path.join(FRAMES,f'{name}.png'),
                    '-i',audio,'-t',f'{dur:.2f}','-r','30','-vf',vf,
                    '-c:v','libx264','-preset','medium','-crf','19',
                    '-c:a','aac','-b:a','160k','-ar','48000',seg],check=True,capture_output=True)
    segments.append((name,text,dur,seg)); print(name,f'{dur:.1f}s',flush=True)

total=sum(d for _,_,d,_ in segments); print(f'total {total:.1f}s')
assert total<=180,'over 3 minutes'

ass=os.path.join(FRAMES,'captions.ass')
with open(ass,'w') as f:
    f.write("[Script Info]\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\n[V4+ Styles]\n"
            "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV\n"
            "Style: Cap,DejaVu Sans,44,&H00FFFFFF,&H00000000,&H99000000,0,1,3,1,2,120,120,54\n"
            "[Events]\nFormat: Layer, Start, End, Style, Text\n")
    t=0.0
    for name,text,dur,_ in segments:
        wrapped='\\N'.join(textwrap.wrap(text,62))
        f.write(f"Dialogue: 0,{ass_time(t+0.15)},{ass_time(t+dur-0.2)},Cap,{wrapped}\n"); t+=dur

concat=os.path.join(FRAMES,'concat.txt')
with open(concat,'w') as f:
    for _,_,_,seg in segments: f.write(f"file '{os.path.abspath(seg)}'\n")
joined=os.path.join(FRAMES,'joined.mp4')
subprocess.run(['ffmpeg','-y','-f','concat','-safe','0','-i',concat,'-c','copy',joined],check=True,capture_output=True)
out=os.path.join(ROOT,'video','mirage-demo-live.mp4')
subprocess.run(['ffmpeg','-y','-i',joined,'-vf',f'ass={ass}','-c:v','libx264','-preset','medium','-crf','19','-c:a','copy',out],check=True,capture_output=True)
print('video:',out,f"{probe(out):.2f}s",os.path.getsize(out),'bytes')
