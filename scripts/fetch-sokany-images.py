import json, os, re, time, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor

SRC = '/tmp/sokany_all.json'
OUT = '/vercel/sandbox/repo/sokany-images'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

CODE_RE = re.compile(r'(?<![A-Z0-9])([A-Z]{2,4})[\s\-_]?([A-Z]{0,2}[0-9]{1,6}[A-Z0-9]{0,4})(?![A-Z0-9])')


def model_code(p):
    name = (p.get('name') or '').upper()
    # Arabic words often run straight into the code ("موديلSK-09128"), which
    # hides it from a word-boundary match, so pad the non-Latin runs first.
    name = re.sub(r'([^\x00-\x7F]+)', r' \1 ', name)
    for m in CODE_RE.finditer(name):
        if len(m.group(2)) >= 2 and re.search(r'\d', m.group(2)):
            return f'{m.group(1)}-{m.group(2)}'
    sku = (p.get('sku') or '').strip()
    m = re.search(r'موديل\s*([A-Z0-9][A-Z0-9\-]{2,9})', name)
    if m:
        return m.group(1)
    if sku:
        return 'SKU-' + re.sub(r'\W+', '', sku)
    return 'ID-' + str(p.get('id'))


def fetch(url, path, tries=4):
    # Some upload paths contain non-ASCII characters; encode them for the request.
    safe = urllib.parse.urlsplit(url)
    url = urllib.parse.urlunsplit((
        safe.scheme, safe.netloc,
        urllib.parse.quote(safe.path, safe='/%'),
        safe.query, safe.fragment,
    ))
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
        except Exception:
            if i == tries - 1:
                return 0
            time.sleep(1.5 * (i + 1))
    return 0


def main():
    products = json.load(open(SRC))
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
            ext = os.path.splitext(urllib.parse.urlparse(src).path)[1].lower()
            if ext not in ('.jpg', '.jpeg', '.png', '.webp', '.gif'):
                ext = '.jpg'
            jobs.append((src, os.path.join(folder, f'{code}-{idx}{ext}')))

    total = len(jobs)
    print('products', len(products), 'folders', len(os.listdir(OUT)), 'images', total, flush=True)
    done = ok = 0
    last_report = 0.0
    failed = []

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
            failed.append(path)
        now = time.monotonic()
        if now - last_report >= 1.0:
            last_report = now
            print(f'progress {done}/{total} ok {ok}', flush=True)

    with ThreadPoolExecutor(max_workers=10) as ex:
        list(ex.map(work, jobs))

    for path in list(failed):
        src = next(s for s, p in jobs if p == path)
        if fetch(src, path, tries=5):
            ok += 1
            failed.remove(path)

    print(f'DONE images {total} ok {ok} failed {len(failed)}', flush=True)
    if failed:
        print('FAILED_SAMPLE', failed[:10], flush=True)
    json.dump({'total': total, 'ok': ok, 'failed': failed}, open('/tmp/sokany_images_report.json', 'w'))


if __name__ == '__main__':
    main()
