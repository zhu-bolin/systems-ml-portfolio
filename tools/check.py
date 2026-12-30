"""Open the site in Chrome and check the routes, the demos' numbers and the terminal.

    python3 -m http.server 8000 &
    python3 tools/check.py http://localhost:8000/

Needs Playwright. Also accepts a file:// address, to check the offline export.
"""
import sys

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000/'
VIEW = "[...document.querySelectorAll('#pane > [data-view]')].find(e => !e.hidden).dataset.view"
ROUTES = {'#/projects': 'projects', '#/projects/sentiment': 'sentiment', '#/projects/fraud': 'fraud', '#/blog': 'blog',
          '#/blog/001': 'post001', '#/about': 'about', '#/': 'home', '#/nope': 'missing',
          # addresses from the previous version of the site
          '#llm-evaluation': 'sentiment', '#fraud-uncertainty': 'fraud', '#work': 'projects', '#experience': 'about', '#about': 'about',
          '#kpi-catalog': 'projects', '#delivery-pipeline': 'projects', '#audio-pipeline': 'projects', '#roblox-games': 'about', '#top': 'home'}
# From results/ in financial-llm-eval and results/corrected/metrics.json in conformal-fraud-detection.
SENTIMENT = {'fin': '324 / 339', 'dis': '321 / 339', 'gpt': '331 / 339', 'one': '269 / 339', 'tun': '309 / 339', 'jsn': '308 / 339'}
# all payments, fraud, fraud in the next six months, then both labels (99 separate) or neither label
FRAUD = {'90 shared': '90.0 3.9 2.7 10.0', '90 separate': '90.0 90.1 87.3 9.8', '95 shared': '95.0 13.9 10.0 5.0',
         '95 separate': '95.0 95.0 93.1 4.4', '99 shared': '99.0 42.5 36.6 1.0', '99 separate': '99.0 99.1 98.6 3.8'}
COMMANDS = {'help': 'this list', 'whoami': 'Bolin Zhu', 'ls projects': 'sentiment/', 'cat motd': 'average hide', 'cat 001': 'GEPA',
            'contact': 'bolinzhu701@gmail.com', 'neofetch': 'violet phosphor', 'scan s': 'JSON first', 'pwd': '~/',
            'nope': 'command not found', 'cd nope': 'no such file or directory'}

failed = []


def check(name, passed, detail=''):
    print('ok  ' if passed else 'FAIL', name, '' if passed else detail)
    if not passed:
        failed.append(name)


with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', args=['--no-proxy-server'])
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('requestfailed', lambda r: errors.append(r.url[:120]))
    page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
    page.goto(URL)
    page.wait_for_timeout(4500)
    check('the title screen shows', page.evaluate("document.querySelector('.app').classList.contains('title')"))
    page.keyboard.press('Enter')
    page.wait_for_timeout(3000)
    check('a key opens the site', not page.evaluate("document.querySelector('.app').classList.contains('title')"))

    for address, view in ROUTES.items():
        page.evaluate('a => { location.hash = a }', address)
        page.wait_for_timeout(1500)
        check(address, page.evaluate(VIEW) == view, page.evaluate(VIEW))

    def run(command, wait=400):
        page.fill('#cmd', command)
        page.press('#cmd', 'Enter')
        page.wait_for_timeout(wait)
        return page.inner_text('#scrollback')

    for command, answer in COMMANDS.items():
        run('clear')
        check('$ ' + command, answer in run(command), page.inner_text('#scrollback'))
    for model, score in SENTIMENT.items():
        run('model ' + model, 1300)
        check('$ model ' + model, score in page.inner_text('#modelResults'), page.inner_text('#modelResults'))
        check('  one square per sentence', page.locator('#modelResults .matrix i').count() == 339)
    for setting, numbers in FRAUD.items():
        run('fraud ' + setting, 1300)
        shown = [w.rstrip('%') for w in page.inner_text('#fraudResults').split() if w.endswith('%')]
        check('$ fraud ' + setting, shown[:4] == numbers.split(), shown)
    check('no errors or missing files', not errors, errors)
    browser.close()

raise SystemExit(f'{len(failed)} failed' if failed else 0)
