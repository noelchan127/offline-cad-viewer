// Smoke test for the Windows app (and the HTML file in Chrome, for comparison).
// usage: node windows.mjs app <exe> <model> <out> <label>   (opens the model by command-line argument)
//        node windows.mjs app-picker <exe> <model> <out> <label>  (starts empty, then opens via the Open button)
//        node windows.mjs chrome <chrome.exe> <html> <model> <out> <label>
import { _electron as electron, chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [mode, ...rest] = process.argv.slice(2);
const GL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const report = [];
const log = (s) => { console.log(s); report.push(s); };
const errors = [];
let ok = false, out, label;
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s';

async function watch(page) {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
}
async function waitLoaded(page) {
  await page.locator('body.has-model').waitFor({ state: 'attached', timeout: 180000 });
  await page.locator('#loading').waitFor({ state: 'hidden', timeout: 180000 });
  await page.waitForTimeout(500);
}
async function engineWarm(page) {
  await page.waitForFunction(() => /STEP engine loaded/.test(document.getElementById('status-msg').textContent), null, { timeout: 180000 });
}

try {
  if (mode === 'app' || mode === 'app-picker') {
    const [exe, model] = rest; [out, label] = rest.slice(2);
    const args = mode === 'app' ? [...GL, path.resolve(model)] : GL;
    const app = await electron.launch({ executablePath: exe, args, timeout: 120000 });
    const win = await app.firstWindow();
    await watch(win);
    log(`${label}: window shown after ${secs()}`);
    if (mode === 'app-picker') {
      await engineWarm(win);
      log(`${label}: STEP engine ready after ${secs()}`);
      const t1 = Date.now();
      await win.setInputFiles('#file', path.resolve(model), { timeout: 180000 });
      await waitLoaded(win);
      log(`${label}: model opened ${((Date.now() - t1) / 1000).toFixed(1)} s after choosing it`);
    } else {
      await waitLoaded(win);
      log(`${label}: model open after ${secs()}`);
    }
    log(`${label}: status = ${await win.locator('#status-msg').innerText()}`);
    log(`${label}: edition = ${await win.locator('#edition').innerText()}`);
    await win.screenshot({ path: `${out}/${label}.png` });
    ok = true;
    await app.close();
  } else if (mode === 'chrome') {
    const [chromeExe, html, model] = rest; [out, label] = rest.slice(3);
    const browser = await chromium.launch({ executablePath: chromeExe, args: GL });
    const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
    await watch(page);
    await page.goto('file:///' + path.resolve(html).replace(/\\/g, '/'));
    await engineWarm(page);
    log(`${label}: STEP engine ready after ${secs()}`);
    const t1 = Date.now();
    await page.setInputFiles('#file', path.resolve(model), { timeout: 180000 });
    await waitLoaded(page);
    log(`${label}: model opened ${((Date.now() - t1) / 1000).toFixed(1)} s after choosing it`);
    log(`${label}: status = ${await page.locator('#status-msg').innerText()}`);
    await page.screenshot({ path: `${out}/${label}.png` });
    ok = true;
    await browser.close();
  }
} catch (e) {
  log(`${label}: FAILED ${e.message.split('\n')[0]}`);
}
log(`${label}: page errors = ${JSON.stringify(errors)}`);
fs.mkdirSync(out, { recursive: true });
fs.appendFileSync(`${out}/report.md`, report.map((l) => `- ${l}`).join('\n') + '\n');
process.exit(ok ? 0 : 1);
