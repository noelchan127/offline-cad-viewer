// Interface regression check for the built page, run on every build.
//   node tests/ui/check.mjs <chrome> <built html> <step model> <stl model>
// Fails (exit 1) if a toolbar button is off-screen, a menu can't be clicked, picking/measuring break,
// screenshots ignore "Include measurements", the page logs an error, or anything touches the network.
import { chromium, devices } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const [chromePath, html, stepFile, stlFile] = process.argv.slice(2);
const ENCLOSURE = new URL('./fixtures/enclosure-test.step', import.meta.url).pathname;
const url = 'file://' + path.resolve(html);
const failures = [];
const check = (ok, msg) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) failures.push(msg); };

const browser = await chromium.launch({ executablePath: chromePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
async function openPage(ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [], net = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) net.push(r.url()); });
  await page.goto(url);
  await page.waitForTimeout(500);
  return { ctx, page, errors, net };
}
async function load(page, file) {
  const n = await page.evaluate(() => window.__ocv.loadCount);
  await page.setInputFiles('#file', path.resolve(file));
  await page.waitForFunction((k) => window.__ocv.loadCount > k && document.getElementById('loading').hidden, n, { timeout: 120000 });
  await page.waitForTimeout(400);
}
const toolbarOk = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth;
  const sel = ['#btn-sidebar', '#btn-open', '#btn-theme', '#btn-about', 'summary[title=Settings]'];
  if (!matchMedia('(max-width: 760px)').matches) sel.push('#btn-fit', '#btn-proj', '#display', '#btn-section', '#btn-measure', '#btn-shot', '#btn-fs', '#color-menu summary', 'summary[title="Standard views"]');
  return sel.filter((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.width < 4 || r.left < 0 || r.right > W + 0.5; });
});
async function menuClickable(page, summarySel) {
  await page.click(summarySel);
  await page.waitForTimeout(150);
  const ok = await page.evaluate((s) => {
    const pop = document.querySelector(s).parentElement.querySelector('.pop');
    const b = pop.getBoundingClientRect();
    if (b.width < 20 || b.height < 20) return false;
    const el = document.elementFromPoint(b.left + b.width / 2, b.top + Math.min(30, b.height / 2));
    return pop.contains(el);
  }, summarySel);
  await page.click(summarySel); // close again
  return ok;
}

// Desktop sizes, including the Windows app's default window (1400 x 900).
for (const [w, h] of [[1920, 1080], [1400, 900], [1000, 760], [780, 700]]) {
  const { ctx, page, errors, net } = await openPage({ viewport: { width: w, height: h } });
  check((await toolbarOk(page)).length === 0, `${w}px: all toolbar buttons on screen ${JSON.stringify(await toolbarOk(page))}`);
  if (w >= 1400) check(await page.isVisible('#btn-open .lbl'), `${w}px: toolbar labels shown`);
  await load(page, stepFile);
  for (const [name, sel] of [['Views', 'summary[title="Standard views"]'], ['Colour', '#color-menu summary'], ['Settings', 'summary[title=Settings]']]) {
    check(await menuClickable(page, sel), `${w}px: ${name} menu opens and can be clicked`);
  }
  if (w === 1400) {
    const c = await page.locator('#c').boundingBox();
    const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
    check(await page.evaluate(([x, y]) => !!window.__ocv.pick(x, y), [cx, cy]), 'picking works (shaded)');
    await page.selectOption('#display', 'wire');
    check(await page.evaluate(([x, y]) => !!window.__ocv.pick(x, y), [cx, cy]), 'picking works (edges only)');
    await page.selectOption('#display', 'shaded-edges');
    await page.keyboard.press('m');
    await page.mouse.click(c.x + c.width * 0.42, c.y + c.height * 0.55);
    await page.mouse.click(c.x + c.width * 0.6, c.y + c.height * 0.45);
    check((await page.innerText('#measure-result')).includes('Distance'), 'measuring gives a distance');
    await page.keyboard.press('m');
    const pink = await page.evaluate(async () => {
      const r = await window.__ocv.captureImage({ scale: 1, format: 'png', quality: 1, bg: 'white', measures: false });
      const im = await createImageBitmap(r.blob);
      const cv = new OffscreenCanvas(im.width, im.height); const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, im.width, im.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] < 90 && d[i + 2] > 80 && d[i + 2] < 140) n++;
      return n;
    });
    check(pink === 0, `screenshot without measurements has no measurement marks (${pink} marked pixels)`);
    await load(page, stlFile);
    check((await page.innerText('#status-msg')).startsWith('Loaded'), 'STL opens');
    // A bad file among several must not stop the good ones from opening.
    const bad = path.join(os.tmpdir(), 'ocv-empty.stl');
    fs.writeFileSync(bad, 'solid empty\nendsolid empty\n');
    const n = await page.evaluate(() => window.__ocv.loadCount);
    await page.setInputFiles('#file', [path.resolve(stlFile), bad]);
    await page.waitForFunction((k) => window.__ocv.loadCount > k && document.getElementById('loading').hidden, n, { timeout: 60000 });
    check((await page.evaluate(() => window.__ocv.parts.length)) === 1 && (await page.innerText('#toast')).includes('ocv-empty.stl'),
      'a bad file among several is skipped and reported');
    // Volume, mass and enclosed air on a test enclosure with known answers (exact values from Open CASCADE):
    // body 120x80x50 with 3 mm walls + 5 mm lid, a 20x20x10 block and a D16x30 cylinder inside.
    await load(page, ENCLOSURE);
    const props = await page.evaluate(() => window.__ocv.combinedProps());
    const partsVol = (120 * 80 * 50 - 114 * 74 * 47) + 120 * 80 * 5 + 20 * 20 * 10 + Math.PI * 64 * 30;
    check(Math.abs(props.vol / partsVol - 1) < 0.003 && props.openEdges === 0, `model volume within 0.3 % of exact (${props.vol.toFixed(0)} vs ${partsVol.toFixed(0)} mm³), all parts closed`);
    const info = await page.innerText('#info');
    check(/Volume/.test(info) && /Mass/.test(info) && /Centre of mass/.test(info), 'Properties shows volume, mass and centre of mass');
    await page.click('#btn-air');
    await page.click('#air-run');
    await page.waitForFunction(() => document.getElementById('air-result').textContent.length > 0, null, { timeout: 120000 });
    const airTxt = await page.innerText('#air-result');
    const air = parseFloat((airTxt.match(/Air inside\s+([\d.,]+)\s*cm³/) || [])[1]?.replace(/,/g, '') || 'NaN');
    const airExact = (114 * 74 * 47 - 20 * 20 * 10 - Math.PI * 64 * 30) / 1000;
    check(Math.abs(air / airExact - 1) < 0.002, `air inside within 0.2 % of exact (${air} vs ${airExact.toFixed(2)} cm³)`);
  }
  check(errors.length === 0, `${w}px: no page errors ${JSON.stringify(errors)}`);
  check(net.length === 0, `${w}px: no network requests ${JSON.stringify(net)}`);
  await ctx.close();
}

// Phones.
for (const name of ['Galaxy S9+', 'iPhone 13', 'Pixel 7']) {
  const d = devices[name];
  const { ctx, page, errors } = await openPage({ ...d });
  check((await toolbarOk(page)).length === 0, `${name} (${d.viewport.width}px): header buttons on screen ${JSON.stringify(await toolbarOk(page))}`);
  await load(page, stepFile);
  check(await menuClickable(page, '#color-menu summary'), `${name}: Colour sheet opens and can be clicked`);
  check(await menuClickable(page, 'summary[title=Settings]'), `${name}: Settings opens and can be clicked`);
  const sel = await page.evaluate(() => { const s = document.getElementById('display'); const cs = getComputedStyle(s); return parseFloat(cs.paddingRight) >= 20; });
  check(sel, `${name}: display-style menu leaves room for its arrow`);
  check(errors.length === 0, `${name}: no page errors ${JSON.stringify(errors)}`);
  await ctx.close();
}

await browser.close();
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll interface checks passed');
process.exit(failures.length ? 1 : 0);
