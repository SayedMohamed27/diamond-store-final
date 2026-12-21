import json, os, re, sys, time, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor

SRC = '/tmp/taka_all.json'
OUT = '/vercel/sandbox/repo/product-images'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

CODE_RE = re.compile(r'\b([A-Z]{2,4})[\s\-_]?([A-Z]{0,2}[0-9]{1,6}[A-Z0-9]{0,4})\b')

def model_code(p):
    title = (p.get('title') or '').upper()
    for m in CODE_RE.finditer(title):
        if len(m.group(2)) >= 2:
            return f'{m.group(1)}-{m.group(2)}'
    m = re.search(r'MODEL\s+([0-9]{2,6})', title) or re.search(r'موديل\s+([0-9A-Z\-]{2,8})', (p.get('title') or ''))
    if m:
        raw = re.sub(r'\s+', '', m.group(1))
        return raw if re.fullmatch(r'[0-9]{2,6}', raw) else 'MODEL-' + raw
    sku = (p.get('variants') or [{}])[0].get('sku') or ''
    digits = re.sub(r'\D', '', sku)
    return ('SKU-' + digits) if digits else 'UNKNOWN'

def fetch(url, path, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'image/*,*/*'})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            if not data:
                raise ValueError('empty')
            tmp = path + '.part'
            with open(tmp, 'wb') as f:
                f.write(data)
            os.replace(tmp, path)
            return len(data)
        except Exception as e:
            if i == tries - 1:
                return 0
            time.sleep(1.5 * (i + 1))
    return 0

def main():
    data = json.load(open(SRC))
    products = data if isinstance(data, list) else data.get('products', [])
    os.makedirs(OUT, exist_ok=True)

    jobs, used = [], {}
    for p in products:
        code = model_code(p)
        used[code] = used.get(code, 0) + 1
        if used[code] > 1:
            code = f'{code}-{used[code]}'
        folder = os.path.join(OUT, code)
        os.makedirs(folder, exist_ok=True)
        for idx, img in enumerate(p.get('images') or [], start=1):
            src = img.get('src') or ''
            if not src:
                continue
            ext = os.path.splitext(urllib.parse.urlparse(src).path)[1].lower() or '.jpg'
            if ext not in ('.jpg', '.jpeg', '.png', '.webp', '.gif'):
                ext = '.jpg'
            name = f'{code}-{idx}{ext}'
            jobs.append((src, os.path.join(folder, name)))

    total = len(jobs)
    print('products', len(products), 'folders', len(os.listdir(OUT)), 'images', total, flush=True)
    done = ok = 0
    last_report = 0.0
    lock_fail = []

    def work(job):
        nonlocal done, ok, last_report
        src, path = job
        if os.path.exists(path) and os.path.getsize(path) > 1024:
            done += 1
            ok += 1
            return
        size = fetch(src, path)
        done += 1
        if size:
            ok += 1
        else:
            lock_fail.append(path)
        now = time.monotonic()
        if now - last_report >= 1.0:
            last_report = now
            print(f'progress {done}/{total} ok {ok}', flush=True)

    with ThreadPoolExecutor(max_workers=12) as ex:
        list(ex.map(work, jobs))

    # retry failures once, serially
    retried = 0
    for path in list(lock_fail):
        src = next(s for s, p in jobs if p == path)
        if fetch(src, path, tries=5):
            ok += 1
            lock_fail.remove(path)
            retried += 1
    print(f'DONE images {total} ok {ok} retried {retried} failed {len(lock_fail)}', flush=True)
    if lock_fail:
        print('FAILED_SAMPLE', lock_fail[:10], flush=True)
    json.dump({'total': total, 'ok': ok, 'failed': lock_fail}, open('/tmp/taka_images_report.json', 'w'))

if __name__ == '__main__':
    main()
