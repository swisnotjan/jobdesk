"""Local-only cover-letter PDF using the companion's bundled Chromium."""
import base64
import html
import os
from pathlib import Path
import re


def render_letter(payload):
    from playwright.sync_api import sync_playwright
    data = Path(os.environ.get('JOBDESK_DATA', Path(__file__).parent / 'data')).resolve()
    os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', str(data / 'reader-browsers'))
    body = str(payload.get('body', '')).strip()[:30000]
    if not body:
        raise ValueError('Add a cover letter first.')
    title = str(payload.get('title', '')).strip()[:500]
    company = str(payload.get('company', '')).strip()[:500]
    paragraphs = ''.join('<p>' + html.escape(p).replace('\n', '<br>') + '</p>' for p in re.split(r'\n\s*\n', body))
    metadata=payload.get('document') if isinstance(payload.get('document'),dict) else {}
    name=str(metadata.get('name','')).strip()[:500]
    contact=str(metadata.get('contact','')).strip()[:500]
    heading=str(metadata.get('heading','')).strip()[:500]
    header=(('<h1>'+html.escape(name)+'</h1>') if name else '')+(('<p class="contact">'+html.escape(contact)+'</p>') if contact else '')
    if header:header='<header>'+header+'</header>'
    if heading:header+='<p class="heading">'+html.escape(heading)+'</p>'
    document = '''<!doctype html><html><head><meta charset="utf-8"><style>
    @page{size:A4;margin:25mm}
    *{box-sizing:border-box}body{font:11pt/1.45 Arial,sans-serif;color:#27272a;margin:0}
    header{margin:0 0 14mm}h1{font-size:17pt;line-height:1.3;font-weight:600;margin:0 0 2mm;overflow-wrap:anywhere;color:#18181b}
    p.contact{font-size:9.5pt;line-height:1.4;color:#52525b;margin:0}.heading{font-weight:600;margin:0 0 8mm}
    main p{margin:0 0 4mm;orphans:3;widows:3;overflow-wrap:anywhere}
    </style></head><body>''' + header + '<main>' + paragraphs + '</main></body></html>'
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, chromium_sandbox=True, timeout=15000)
        try:
            page = browser.new_page()
            page.route('**/*', lambda route: route.abort())
            page.set_content(document, wait_until='load', timeout=10000)
            pdf = page.pdf(format='A4', print_background=True, prefer_css_page_size=True)
        finally:
            browser.close()
    filename = '-'.join(x for x in [name, company, 'cover-letter'] if x)
    filename = re.sub(r'[\x00-\x1f/\\:*?"<>|]', '', filename).strip(' .').lower()
    filename = re.sub(r'\s+','-',filename)
    filename = re.sub(r'-+','-',filename).strip('-')[:170] or 'cover-letter'
    return {'data': base64.b64encode(pdf).decode('ascii'), 'filename': filename + '.pdf'}
