import json, os, re, shutil, time, zipfile, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITEMAP = os.environ.get('SOKANY_COM_SITEMAP', '/tmp/sokprod.xml')
OUT = os.environ.get('SOKANY_COM_OUT', os.path.join(HERE, 'sokany-com-images'))
ZIP_PATH = os.environ.get('SOKANY_COM_ZIP', os.path.join(HERE, 'downloads', 'sokany-com-images.zip'))
REPORT = os.environ.get('SOKANY_COM_REPORT', '/tmp/sokany_com_report.json')
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

LOGO = '1752562051977-1.png'
IMG_RE = re.compile(r'img\.yfisher\.com/m6289/([A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpg|jpeg|png|webp))', re.I)
TITLE_RE = re.compile(r'<title>\s*([^<]*)</title>', re.I)
CODE_RE = re.compile(r'\b(?:SK|KJ)[-_ ]?([A-Z0-9][A-Z0-9\-]{1,18})', re.I)
MODEL_RE = re.compile(r'\b((?:[A-Z]{1,3}[- ]?)?\d{2,5}[A-Z]{0,2}(?:[- ]?[A-Z0-9]{1,6})?)\b')
BODY_RE = re.compile(r'\bSK-\d{2,5}[A-Z]?\b', re.I)


def slug_code(url):
    slug = url.rstrip('/').rsplit('/', 1)[-1]
    if slug.endswith('.html'):
        slug = slug[:-5]
    m = re.search(r'\b(sk|kj)-([a-z]{1,4}-\d{2,5}[a-z]{0,2}|\d{2,5}[a-z]{0,2})\b', slug, re.I)
    if m:
        return (m.group(1) + '-' + m.group(2)).upper()
    m = re.search(r'\b([a-z]{1,3})-(\d{2,5}[a-z]{0,2})\b', slug, re.I)
    if m:
        return (m.group(1) + '-' + m.group(2)).upper()
    return None


def title_code(title):
    text = re.sub(r'\bSOKANY\b', ' ', title, flags=re.I)
    m = CODE_RE.search(text)
    if m:
        return ('SK-' + m.group(1)).upper().strip('-')
    m = MODEL_RE.search(text)
    if m:
        code = re.sub(r'\s+', '-', m.group(1).strip()).upper()
        if len(code) >= 3 and not code.isdigit():
            return code
    return None


def body_code(html):
    hits = BODY_RE.findall(html)
    if not hits:
        return None
    best = max(set(hits), key=lambda c: (hits.count(c), c))
    return best.upper()


def get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception:
            if i == tries - 1:
                return None
            time.sleep(1.5 * (i + 1))
    return None


def save(url, path, tries=4):
    p = urllib.parse.urlsplit(url)
    url = urllib.parse.urlunsplit((p.scheme, p.netloc, urllib.parse.quote(p.path, safe='/%'), p.query, p.fragment))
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


def build_zip(src_dir, zip_path):
    os.makedirs(os.path.dirname(zip_path) or '.', exist_ok=True)
    tmp = zip_path + '.part'
    count = 0
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as zf:
        for root, _dirs, files in os.walk(src_dir):
            for name in sorted(files):
                full = os.path.join(root, name)
                zf.write(full, os.path.relpath(full, src_dir))
                count += 1
    os.replace(tmp, zip_path)
    return count


def main():
    global ZIP_PATH, REPORT
    if not os.environ.get('SOKANY_COM_ZIP'):
        ZIP_PATH = os.path.join(os.path.dirname(OUT.rstrip('/')) or '.', 'sokany-com-images.zip')
    if not os.environ.get('SOKANY_COM_REPORT'):
        REPORT = os.path.join(os.path.dirname(OUT.rstrip('/')) or '.', 'sokany_com_report.json')
    with open(SITEMAP, encoding='utf-8', errors='ignore') as fh:
        xml = fh.read()
    urls = re.findall(r'<loc>\s*([^<\s]+)\s*</loc>', xml)
    print('pages', len(urls), flush=True)

    products, missing, bad = [], [], []
    counter = [0]
    last_report = [time.monotonic()]

    def scrape(url):
        html = get(url)
        if html is None:
            bad.append(url)
            return
        text = html.decode('utf-8', 'ignore')
        files, seen = [], set()
        for name in IMG_RE.findall(text):
            if name == LOGO or name.lower().startswith('enhancer'):
                continue
            if name in seen:
                continue
            seen.add(name)
            files.append('https://img.yfisher.com/m6289/' + name)
        t = TITLE_RE.search(text)
        code = slug_code(url) or (title_code(t.group(1)) if t else None) or body_code(text)
        if not code:
            code = re.sub(r'[^A-Za-z0-9]+', '-', url.rstrip('/').rsplit('/', 1)[-1]).strip('-').upper()[:40]
        if not files:
            missing.append({'code': code, 'url': url})
            return
        products.append((code, url, files))
        counter[0] += 1
        now = time.monotonic()
        if now - last_report[0] >= 1.0:
            last_report[0] = now
            print(f'scraped {counter[0]}', flush=True)

    with ThreadPoolExecutor(max_workers=10) as ex:
        list(ex.map(scrape, urls))

    products.sort(key=lambda p: p[0])
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)

    jobs, used = [], {}
    for code, url, files in products:
        used[code] = used.get(code, 0) + 1
        folder_code = code if used[code] == 1 else f'{code}-{used[code]}'
        folder = os.path.join(OUT, folder_code)
        os.makedirs(folder, exist_ok=True)
        for idx, src in enumerate(files, start=1):
            ext = os.path.splitext(urllib.parse.urlparse(src).path)[1].lower() or '.jpg'
            jobs.append((src, os.path.join(folder, f'{folder_code}-{idx}{ext}')))

    total = len(jobs)
    print(f'products {len(products)} folders {len(used)} images {total}', flush=True)
    done = [0]
    ok = [0]
    failed = []

    def work(job):
        src, path = job
        if os.path.exists(path) and os.path.getsize(path) > 1024:
            done[0] += 1
            ok[0] += 1
            return
        size = save(src, path)
        done[0] += 1
        if size:
            ok[0] += 1
        else:
            failed.append((src, path))
        if done[0] % 100 == 0:
            print(f'progress {done[0]}/{total} ok {ok[0]}', flush=True)

    with ThreadPoolExecutor(max_workers=10) as ex:
        list(ex.map(work, jobs))

    still = []
    for src, path in list(failed):
        if save(src, path, tries=5):
            ok[0] += 1
            failed.remove((src, path))
        else:
            still.append(path)

    print(f'DONE images {total} ok {ok[0]} failed {len(still)} pages_bad {len(bad)} no_images {len(missing)}', flush=True)
    zipped = build_zip(OUT, ZIP_PATH) if total else 0
    print(f'ZIP {ZIP_PATH} files {zipped} bytes {os.path.getsize(ZIP_PATH) if zipped else 0}', flush=True)
    report = {'pages': len(urls), 'products': len(products), 'folders': len(used), 'images': total,
              'ok': ok[0], 'failed': still, 'bad_pages': bad, 'missing': missing,
              'zip': ZIP_PATH if zipped else None, 'zip_files': zipped}
    with open(REPORT, 'w', encoding='utf-8') as fh:
        json.dump(report, fh, ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
