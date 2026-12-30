"""Draw preview.png (1200 x 630), the picture LinkedIn, Discord and iMessage show, from the site's own title screen.

    python3 -m http.server 8000 &
    python3 tools/social.py http://localhost:8000/

Needs Playwright and Pillow. Update the preview version in index.html and systems-ml-portfolio/index.html after changing the picture.
"""
import io
from pathlib import Path
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

OUTPUT = Path(__file__).resolve().parent.parent / 'preview.png'
# The buttons can't be pressed in a picture, so they are left out and the rest is drawn larger.
STYLE = '#t-press, .tframe .j { display: none !important } #tcard { zoom: 1.32 }'

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', args=['--no-proxy-server'])
    page = browser.new_page(viewport={'width': 720, 'height': 378}, device_scale_factor=5)
    page.goto(sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000/')
    page.add_style_tag(content=STYLE)
    page.wait_for_timeout(6000)
    shot = Image.open(io.BytesIO(page.screenshot())).convert('RGB')
    browser.close()

shot.resize((1200, 630), Image.LANCZOS).save(OUTPUT, optimize=True)
print('Wrote', OUTPUT, OUTPUT.stat().st_size, 'bytes')
