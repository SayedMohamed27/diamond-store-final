import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function grabFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `function ${name} not found`);
  let depth = 0;
  const open = source.indexOf('{', start);
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

function loadTitleApi(file, extra) {
  const source = fs.readFileSync(file, 'utf8');
  const context = {
    normalizeDigits: (value) => String(value ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))),
    valueWithUnit: () => ''
  };
  vm.createContext(context);
  vm.runInContext([extra, grabFunction(source, 'clipWords'), grabFunction(source, 'productSeoTitle')].join('\n'), context);
  return (product) => context.productSeoTitle(product);
}

const generatorTitle = loadTitleApi('tools/build-sitemap.mjs', "const TITLE_MAX = 60;\nconst TITLE_WARRANTY = ' | ضمان سنة';");
const appTitle = loadTitleApi('app.js', '');
const products = JSON.parse(fs.readFileSync('data/catalog.json', 'utf8')).products.filter((p) => p.is_active !== false);

test('every active product title is at most 60 characters', () => {
  assert.equal(products.length > 0, true);
  const long = products.map((p) => [p.id, generatorTitle(p)]).filter(([, title]) => title.length > 60);
  assert.deepEqual(long, []);
});

test('titles carry no store-name suffix and stay non-empty', () => {
  for (const p of products) {
    const title = generatorTitle(p);
    assert.ok(title.length > 0, `${p.id} empty title`);
    assert.equal(title.includes('Diamond Store'), false, `${p.id} has store name`);
  }
});

test('generator and app.js build the same title for every active product', () => {
  for (const p of products) {
    assert.equal(appTitle(p), generatorTitle(p), `title mismatch for ${p.id}`);
  }
});

test('model code moves to the end and missing spaces after موديل are fixed', () => {
  const title = generatorTitle({ name: 'CS-8288 مكواه شعر سوكاني', model: 'CS-8288' });
  assert.match(title, /^مكواه شعر سوكاني CS-8288/);
  const spaced = generatorTitle({ name: 'مضرب بيض سوكاني 800وات موديلCX-6651W', model: 'CX-6651W' });
  assert.match(spaced, /موديل CX-6651W/);
});
