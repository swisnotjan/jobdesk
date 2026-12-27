#!/usr/bin/env python3
"""Render public job pages without opening windows or touching the user's browser."""
import asyncio
import json
import os
from pathlib import Path
import sys
import traceback
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
DATA=Path(os.environ.get('JOBDESK_DATA',ROOT/'data')).resolve()
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH', str(DATA / 'reader-browsers'))
from playwright.async_api import async_playwright
from server import public_url


async def main(jobs):
    source = (ROOT / 'extension' / 'browser.js').read_text().split('\nexport function fillPage')[0].replace('export async function', 'async function', 1)
    gate = asyncio.Semaphore(2)
    checked = {}
    async def allowed(url):
        parsed = urlsplit(url)
        if parsed.scheme in ('data', 'blob', 'about'):
            return True
        origin = (parsed.scheme, parsed.hostname, parsed.port)
        if origin not in checked:
            try:
                await asyncio.to_thread(public_url, url)
                checked[origin] = True
            except Exception:
                checked[origin] = False
        return checked[origin]
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, chromium_sandbox=True, timeout=15000)
        context = await browser.new_context(accept_downloads=False, service_workers='block')
        if not jobs:
            page=await context.new_page()
            await page.goto('about:blank')
            await browser.close()
            return []
        async def route(request_route):
            request = request_route.request
            if request.resource_type in ('image', 'media', 'font') or not await allowed(request.url):
                await request_route.abort()
            else:
                await request_route.continue_()
        await context.route('**/*', route)
        async def read(job):
            async with gate:
                page = None
                try:
                    await asyncio.to_thread(public_url, job['url'])
                    page = await context.new_page()
                    response = await page.goto(job['url'], wait_until='domcontentloaded', timeout=25000)
                    if response and response.status in (401, 403, 429):
                        return {'id':job['id'],'error_code':'access_blocked','error':'The site blocked background reading.'}
                    if response and response.status in (404, 410):
                        return {'id': job['id'], 'error_code': 'unavailable', 'error': 'This job is no longer available.'}
                    try:
                        await page.wait_for_function('''() => document.querySelector('script[type="application/ld+json"],[data-qa="vacancy-description"],.jobs-description__content,.show-more-less-html__markup,[itemprop="description"],#job-description,.job-description') || (document.querySelector('h1') && (document.querySelector('main,article,[role="main"]')?.innerText.length || 0)>400)''', timeout=10000)
                    except Exception:
                        pass
                    result = await asyncio.wait_for(page.evaluate('async job => { const read = ' + source + '; return await read("job", {strict:true,expectedTitle:job.title}); }', job), timeout=22000)
                    if result.get('error'):
                        return {'id': job['id'], **result}
                    if not result.get('verified') or len(result.get('description', '')) < 100:
                        return {'id': job['id'], 'error_code': 'description_missing', 'error': 'The full job description could not be found.'}
                    return {'id': job['id'], 'description': result['description'], 'source_title': result.get('title', ''), 'source_company': result.get('company', ''), 'source_fields': {k: result[k] for k in ('location', 'facts', 'published_at', 'expires_at') if result.get(k)}, 'description_source': 'headless'}
                except Exception as error:
                    code = 'reader_unavailable' if 'Executable doesn' in str(error) else 'load_failed'
                    return {'id': job['id'], 'error_code': code, 'error': 'The background reader is unavailable.' if code == 'reader_unavailable' else 'The page could not be loaded in the background.'}
                finally:
                    if page:
                        await page.close()
        try:
            async def bounded(job):
                try:
                    # Include the semaphore wait separately: at most two pages render at once.
                    return await read(job)
                except Exception:
                    return {'id':job['id'],'error_code':'load_failed','error':'The page could not be loaded.'}
            return await asyncio.gather(*(bounded(j) for j in jobs))
        finally:
            await browser.close()

def cli():
    try:
        print(json.dumps({'jobs': asyncio.run(main([] if '--diagnose' in sys.argv else json.load(sys.stdin)))}, ensure_ascii=False))
    except Exception:
        (DATA/'reader-last-error.log').write_text(traceback.format_exc())
        print(json.dumps({'error': 'The background browser could not start. Launch Jobdesk from its launcher, then retry.', 'error_code': 'reader_unavailable'}))
        return 1

if __name__=='__main__':sys.exit(cli())
