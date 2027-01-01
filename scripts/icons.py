"""Redraws every icon from web/public/app/icon.svg. Only needed if you change the logo (needs Playwright)."""
import pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
svg = (root / 'web/public/app/icon.svg').read_text()
app, res = root / 'web/public/app', root / 'android/app/src/main/res'
square = svg.replace(' rx="116"', '')
inner = square.replace('viewBox="0 0 512 512"', 'viewBox="-44 -44 600 600"').replace('<rect width="512" height="512"', '<rect x="-44" y="-44" width="600" height="600"')
mono = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M6 5h12a2.500 2.500 0 0 1 2.500 2.500v10A2.500 2.500 0 0 1 18 20H6a2.500 2.500 0 0 1-2.500-2.500v-10A2.500 2.500 0 0 1 6 5zM8 2.500V6M16 2.500V6"/><path stroke-width="2.400" d="M8 12.500l3 3 5-5.500"/></svg>'
jobs = [(svg, 192, app / 'icon-192.png'), (svg, 512, app / 'icon-512.png'), (inner, 512, app / 'icon-maskable-512.png'), (square, 180, app / 'apple-touch-icon.png'), (mono, 96, app / 'badge-96.png'), (svg, 1024, root / 'src-tauri/icon-source.png')]
for name, k in dict(xxhdpi=3).items():
    jobs += [(svg, int(48 * k), res / f'mipmap-{name}/ic_launcher.png'), (inner, int(108 * k), res / f'mipmap-{name}/ic_foreground.png'),
             (svg, int(160 * k), res / f'drawable-{name}/splash.png'), (mono, int(24 * k), res / f'drawable-{name}/ic_notification_icon.png')]
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    for source, size, out in jobs:
        out.parent.mkdir(parents=True, exist_ok=True)
        pg.set_viewport_size({'width': size, 'height': size})
        pg.set_content(f'<style>*{{margin:0}}svg{{display:block;width:{size}px;height:{size}px}}</style>{source}')
        pg.screenshot(path=str(out), omit_background=True)
