"""Bundle the Systems & ML source as a self-contained HTML file with Python 3.9+."""
import argparse
import base64
from html.parser import HTMLParser
from pathlib import Path
import re

SOURCE = Path(__file__).resolve().parent.parent
OUTPUT = SOURCE / 'build' / 'Bolin-Zhu-Systems-ML.html'


def get(name):
    path = (SOURCE / name).resolve()
    if not path.is_relative_to(SOURCE):
        raise ValueError('Asset outside the repository')
    return path.read_bytes()


def encode(name):
    return base64.b64encode(get(name)).decode('ascii')


def stylesheet(match):
    def embed_asset(asset):
        mime = 'image/webp' if asset[1].endswith('.webp') else 'font/woff2'
        return f'url("data:{mime};base64,{encode(asset[1])}")'
    css = re.sub(r'url\("\.\./((?:fonts/.*?\.woff2|img/avatar\.webp))(?:\?[^"]*)?"\)', embed_asset, get(match[1].split('?')[0]).decode())
    return '<style>\n' + css + '\n</style>'


def script(match):
    code = get(match[1].split('?')[0]).decode()
    if match[1] == 'js/site.js':
        code = code.replace('href:"Bolin-Zhu-Resume.pdf"', 'href:offlineCVLink')
    if '</script' in code.lower():
        raise ValueError('Escape the closing script tag in ' + match[1])
    return '<script>\n' + code + '\n</script>'


class Links(HTMLParser):
    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ('href','src') and value and not value.startswith(('#', 'data:', 'https://', 'mailto:', 'http://')):
                raise ValueError('Unbundled link: ' + value[:120])


def build():
    page = get('index.html').decode()
    # Only the public address needs these.
    page = re.sub(r' *<!-- What LinkedIn.*?-->\n', '', page, flags=re.S)
    page = re.sub(r' *<(?:link rel="(?:preload|canonical|apple-touch-icon)"|link rel="icon" sizes|meta (?:property="og:|name="twitter:)).*?/>\n', '', page)
    page = page.replace('href="img/mark.svg"', 'href="data:image/svg+xml;base64,' + encode('img/mark.svg') + '"')
    page = re.sub(r'<link rel="stylesheet" href="([^"]+)" />', stylesheet, page)
    page = page.replace('href="Bolin-Zhu-Resume.pdf"', 'href="#resume" data-local-cv')
    extras = """<!-- Offline export of Bolin Zhu — Systems & ML, version 1. Adapted from Kelvin Chang's portfolio, https://github.com/kelvinchangw/kelvinchang --> \n<script type="text/plain" id="font-license">""" + get('fonts/LICENSE').decode() + """</script>
<script>
const offlineCVLink = URL.createObjectURL(new Blob([Uint8Array.from(atob(\"""" + encode('Bolin-Zhu-Resume.pdf') + """\"), c=>c.charCodeAt(0))], {type:'application/pdf'}));
document.querySelectorAll('[data-local-cv]').forEach(a=>a.href=offlineCVLink);
</script>
"""
    page = page.replace('<script src="js/site.js">', extras + '<script src="js/site.js">')
    page = re.sub(r'<script src="([^"]+)"></script>', script, page)
    Links().feed(page)
    return page.encode('utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compare', type=Path, help='Check the output against a separate reference HTML file.')
    args = parser.parse_args()
    data = build()
    if args.compare and args.compare.resolve() == OUTPUT:
        parser.error('Compare with a separate copy of the reference.')
    OUTPUT.parent.mkdir(exist_ok=True)
    OUTPUT.write_bytes(data)
    print('Wrote', OUTPUT, len(data), 'bytes')
    if args.compare:
        if args.compare.read_bytes() != data:
            raise SystemExit('The export differs from the reference file.')
        print('The exported HTML is byte-for-byte identical to the reference.')
