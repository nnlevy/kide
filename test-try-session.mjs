// The guide's try-it is a real session: find red, tuck Pip in, and the ending stays.
//
//   node test-try-session.mjs
//
// Red darkens the sky and offers "Tuck Pip in". Tucking closes Pip's eyes and
// shows the ending. Later color taps cannot rewrite that ending.

import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import assert from 'node:assert';
import { browserOrSkip } from './test-browser.mjs';

const chromium = await browserOrSkip('test-try-session');
const root = join(process.cwd(), 'public');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml',
};

function resolve(pathname) {
  const rel = decodeURIComponent(pathname.split('?')[0]).replace(/^\/+/, '');
  if (rel.split('/').includes('..')) return null;
  const file = join(root, rel);
  const candidates = rel.endsWith('/')
    ? [join(file, 'index.html')]
    : [file, `${file}.html`, join(file, 'index.html')];
  for (const c of candidates) {
    try { if (statSync(c).isFile()) return c; } catch { /* next */ }
  }
  return null;
}

const server = createServer((req, res) => {
  const file = resolve(new URL(req.url || '/', 'http://127.0.0.1').pathname);
  if (!file) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const url = `http://127.0.0.1:${port}/guides/toddler-learning-games-that-end-calmly/`;

let pass = 0, fail = 0;
const t = async (name, fn) => {
  try { await fn(); console.log(`  ok   ${name}`); pass++; }
  catch (e) { console.log(`  FAIL ${name}\n       ${e.message}`); fail++; }
};

const scaleY = (transform) => {
  if (!transform || transform === 'none') return 1;
  const m = String(transform).match(/matrix\(([^)]+)\)/);
  if (!m) return 1;
  return parseFloat(m[1].split(',')[3]);
};

async function eyesClosed(page) {
  const scales = await page.locator('.try-eye').evaluateAll((els) => els.map((el) => getComputedStyle(el).transform));
  assert.equal(scales.length, 2);
  for (const transform of scales) assert.ok(scaleY(transform) < 0.4, `eye still open: ${transform}`);
}

const browser = await chromium.launch({
  ...(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  console.log('\ntry-it on the toddler guide');

  await t('red, then tuck, stays asleep after later color taps and the eyes are closed', async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(url, { waitUntil: 'load' });
    const tuck = page.locator('#tryTuck');
    await page.getByRole('button', { name: 'Red' }).click();
    await assert.equal(await tuck.isVisible(), true);
    assert.match(await page.locator('#tryAsk').innerText(), /Tuck Pip in/);
    assert.equal(await page.locator('#trySky').evaluate((el) => el.classList.contains('asleep')), false);
    const open = await page.locator('.try-eye').first().evaluate((el) => getComputedStyle(el).transform);
    assert.ok(scaleY(open) > 0.9, `eyes already shut before tuck: ${open}`);

    const box = await tuck.boundingBox();
    assert.ok(box && box.height >= 44 && box.width >= 44, `tuck target ${box && Math.round(box.width)}x${box && Math.round(box.height)}`);
    await tuck.click();
    await page.waitForFunction(() => {
      const t = getComputedStyle(document.querySelector('.try-eye')).transform;
      const m = String(t).match(/matrix\(([^)]+)\)/);
      return m && parseFloat(m[1].split(',')[3]) < 0.4;
    });

    const ask = await page.locator('#tryAsk').innerText();
    const ending = await page.locator('#tryResult').innerText();
    assert.match(ask, /Pip is asleep/);
    assert.match(ending, /Pip is asleep\. That's the end of the session\./);
    assert.equal(await page.locator('#trySky').evaluate((el) => el.classList.contains('asleep')), true);
    const bg = await page.locator('#trySky').evaluate((el) => getComputedStyle(el).backgroundImage);
    assert.match(bg, /rgb\(35,\s*43,\s*77\)/);
    assert.match(bg, /rgb\(58,\s*62,\s*114\)/);
    await eyesClosed(page);
    for (const name of ['Red', 'Blue', 'Yellow']) {
      const btn = page.getByRole('button', { name });
      assert.equal(await btn.isDisabled(), true);
      assert.equal(await btn.getAttribute('aria-disabled'), 'true');
    }

    await page.getByRole('button', { name: 'Blue' }).click({ force: true });
    await page.getByRole('button', { name: 'Yellow' }).click({ force: true });
    assert.equal(await page.locator('#tryAsk').innerText(), ask);
    assert.equal(await page.locator('#tryResult').innerText(), ending);
    assert.equal(await page.locator('#trySky').evaluate((el) => el.classList.contains('asleep')), true);
    await eyesClosed(page);
    await page.close();
  });

  await t('reduced motion still closes the eyes and skips the fade', async () => {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    await page.goto(url, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Red' }).click();
    await page.locator('#tryTuck').click();
    await eyesClosed(page);
    const motion = await page.locator('#tryResult').evaluate((el) => {
      const s = getComputedStyle(el);
      return { name: s.animationName, transition: s.transitionDuration };
    });
    assert.equal(motion.name, 'none');
    assert.ok(motion.transition === '0s' || motion.transition === '0ms', motion.transition);
    await page.close();
  });
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}

console.log(`\n${pass} passed, ${fail} failed\n`);
if (fail) process.exit(1);
