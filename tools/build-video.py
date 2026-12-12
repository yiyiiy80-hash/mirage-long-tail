#!/usr/bin/env python3
"""Build the MIRAGE demo video (<=3 min, EN narration + burned captions).
Frames: PIL title/closing cards + crops of real site screenshots.
Audio: /opt/hatch/bin/tts per segment. Assembly: ffmpeg."""
import subprocess, json, os, textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), '..')
SRC = os.path.join(ROOT, 'video', 'src')
FRAMES = os.path.join(ROOT, 'video', 'frames')
os.makedirs(FRAMES, exist_ok=True)
W, H = 1920, 1080
INK = (7, 9, 13); AMBER = (245, 176, 65); TEAL = (45, 212, 191); TEXT = (232, 236, 244); MUTED = (152, 162, 184)

SERIF = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'
SERIF_I = '/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf'
SANS = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'

SEGMENTS = [
    ("title", "Beyond Solana's top one hundred, every tracker ranks tokens by volume. But volume is the easiest number in crypto to fake. MIRAGE asks a different question: is that volume real?"),
    ("radar", "The radar audits Solana's long tail live, using CoinGecko onchain data: trending and new pools, filtered outside the top one hundred. Each pool gets a Mirage Score, from zero, solid ground, to one hundred, pure mirage."),
    ("heat", "Narrative heat shows which story is manufacturing the most mirage today: memecoins, AI agents, real-world assets, DeFi yield, gaming, or prediction markets. And every card explains itself in one sentence, generated from the data."),
    ("report", "Open any token and you get a shareable audit report. This one scores eighty-seven: volume is twenty-two times the entire liquidity reserve, and twelve hundred wallets generated over ten thousand trades. Classic mirage pattern."),
    ("factors", "The audit is factor by factor, with raw inputs shown: volume against liquidity, trades against unique traders, holder concentration, exit depth, trust signals, and pool age. Plus forty-eight hours of OHLCV, who holds the supply, and a trades tape that marks repeat wallets."),
    ("method", "And the methodology is fully public: exact formula, weights, endpoints, and honest limitations. Missing data is excluded, never guessed. Audit the auditor."),
    ("closing", "MIRAGE. A liquidity audit for Solana's long tail, built on CoinGecko API data. Is that volume real? Now you can check."),
]

def card(path, lines):
    img = Image.new('RGB', (W, H), INK)
    d = ImageDraw.Draw(img)
    # heat-haze arcs
    for i, col in enumerate([AMBER, TEAL]):
        d.arc([W//2-340, 150+i*46, W//2+340, 560+i*46], start=180, end=360, fill=col, width=10)
    y = 470
    for text, font_path, size, color in lines:
        f = ImageFont.truetype(font_path, size)
        bbox = d.textbbox((0, 0), text, font=f)
        d.text(((W-(bbox[2]-bbox[0]))/2, y), text, font=f, fill=color)
        y += size + 34
    img.save(path)

def frame_from_shot(src, y0, y1, out):
    img = Image.open(src).convert('RGB')
    crop = img.crop((0, y0, img.width, min(y1, img.height)))
    scale = W / crop.width
    crop = crop.resize((W, int(crop.height * scale)), Image.LANCZOS)
    canvas = Image.new('RGB', (W, H), INK)
    canvas.paste(crop, (0, max(0, (H - crop.height)//2)))
    canvas.save(out)

# Frames
card(os.path.join(FRAMES, 'title.png'), [
    ("M I R A G E", SERIF, 120, TEXT),
    ("Is that volume real?", SERIF_I, 64, AMBER),
    ("A LIQUIDITY AUDIT FOR SOLANA'S LONG TAIL", MONO, 30, MUTED),
])
frame_from_shot(os.path.join(ROOT, 'screenshots', '01-radar.png'), 0, 1100, os.path.join(FRAMES, 'radar.png'))
frame_from_shot(os.path.join(SRC, 'radar-tall.png'), 1180, 2260, os.path.join(FRAMES, 'heat.png'))
frame_from_shot(os.path.join(ROOT, 'screenshots', '02-token-report.png'), 0, 1100, os.path.join(FRAMES, 'report.png'))
frame_from_shot(os.path.join(SRC, 'report-tall.png'), 1250, 2330, os.path.join(FRAMES, 'factors.png'))
frame_from_shot(os.path.join(ROOT, 'screenshots', '03-methodology.png'), 0, 1100, os.path.join(FRAMES, 'method.png'))
card(os.path.join(FRAMES, 'closing.png'), [
    ("M I R A G E", SERIF, 110, TEXT),
    ("Is that volume real? Now you can check.", SERIF_I, 52, AMBER),
    ("DATA BY COINGECKO API · BUILT ON SOLANA", MONO, 30, MUTED),
])

def probe(path):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', path])
    return float(json.loads(out)['format']['duration'])

def ass_time(t):
    h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"

segments = []
for name, text in SEGMENTS:
    audio = os.path.join(FRAMES, f'{name}.mp3')
    subprocess.run(['/opt/hatch/bin/tts', 'speak', '--output', audio, '--language', 'en',
                    '--speed', '102', '--text', text], check=True, capture_output=True)
    dur = probe(audio) + 0.55
    seg = os.path.join(FRAMES, f'{name}.mp4')
    subprocess.run(['ffmpeg', '-y', '-loop', '1', '-i', os.path.join(FRAMES, f'{name}.png'),
                    '-i', audio, '-t', f'{dur:.2f}', '-r', '30',
                    '-vf', f'fade=t=in:st=0:d=0.35,fade=t=out:st={dur-0.35:.2f}:d=0.35,format=yuv420p',
                    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19',
                    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', seg],
                   check=True, capture_output=True)
    segments.append((name, text, dur, seg))
    print(name, f'{dur:.1f}s')

total = sum(d for _, _, d, _ in segments)
print(f'total {total:.1f}s')
assert total <= 180, 'video over 3 minutes'

# Captions
ass = os.path.join(FRAMES, 'captions.ass')
with open(ass, 'w') as f:
    f.write("""[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV
Style: Cap,DejaVu Sans,44,&H00FFFFFF,&H00000000,&H99000000,0,1,3,1,2,120,120,54
[Events]
Format: Layer, Start, End, Style, Text
""")
    t = 0.0
    for name, text, dur, _ in segments:
        wrapped = '\\N'.join(textwrap.wrap(text, 62))
        f.write(f"Dialogue: 0,{ass_time(t+0.15)},{ass_time(t+dur-0.2)},Cap,{wrapped}\n")
        t += dur

concat = os.path.join(FRAMES, 'concat.txt')
with open(concat, 'w') as f:
    for _, _, _, seg in segments:
        f.write(f"file '{os.path.abspath(seg)}'\n")
joined = os.path.join(FRAMES, 'joined.mp4')
subprocess.run(['ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', concat, '-c', 'copy', joined],
               check=True, capture_output=True)
out = os.path.join(ROOT, 'video', 'mirage-demo.mp4')
subprocess.run(['ffmpeg', '-y', '-i', joined, '-vf', f"ass={ass}",
                '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-c:a', 'copy', out],
               check=True, capture_output=True)
print('video:', out, f"{probe(out):.1f}s", os.path.getsize(out), 'bytes')
