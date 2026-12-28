"use strict";
/* The standalone page and the landing page in Chromium. Needs playwright (npm i --no-save playwright). */
const fs = require('fs'), http = require('http'), path = require('path'), { chromium } = require('playwright'), ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0; const ok = (n, c, got) => { if (c) pass++; else { fail++; console.log('FAIL', n, got === undefined ? '' : JSON.stringify(got)); } };
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { const f = path.join(ROOT, path.normalize(decodeURI(new URL(q.url, 'http://x').pathname))); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f)); });
server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}/`, b = await chromium.launch(), watchdog = setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 60000);
  const open = async (url, o = {}) => { const p = await b.newPage(Object.assign({ viewport: { width: 1300, height: 800 }, reducedMotion: 'reduce' }, o)); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.on('console', m => m.type() === 'error' && p.errs.push(m.text())); await p.goto(url); return p; };
  const res = async p => (await p.waitForFunction(() => window.__viz && window.__viz.result, null, { timeout: 15000 })).evaluate(() => ({ ret: __viz.result.returned, err: __viz.result.error, n: __viz.result.steps.length, src: __viz.result.input && __viz.result.input.source, worker: __viz.runner.inWorker }));
  const again = async (p, act) => { await p.evaluate(() => { window.__viz = null; }); await act(); return res(p); };
  const flows = {
    async standalone(){
      const p = await open(base + 'leetcode-visualizer.html'); let r = await res(p); ok('opens with a running example', r.ret === '2' && r.worker, r);
      for (const l of ['cpp', 'java', 'javascript', 'python']){ r = await again(p, () => p.selectOption('#lang', l)); ok('language ' + l, r.ret === '2' && !r.err, r); }
      const count = () => p.locator('.count').textContent(); await p.locator('.say').click(); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); ok('arrow keys step', (await count()).startsWith('3 /'), await count()); await p.keyboard.press('ArrowLeft'); ok('back one', (await count()).startsWith('2 /')); await p.keyboard.press('End'); await p.keyboard.press('Home'); ok('home', (await count()).startsWith('1 /'));
      await p.locator('.speed').selectOption('40'); await p.locator('.is-main').click(); await p.waitForTimeout(500); await p.locator('.is-main').click(); const c = parseInt(await count()); ok('play and pause', c > 3 && c < 140, c); await p.waitForTimeout(200); ok('stays paused', parseInt(await count()) === c);
      await p.evaluate(() => { const v = __viz.view; v.go(40); window.sig = document.querySelector('.stage').innerHTML; v.go(100); v.go(3); v.go(40); }); ok('jumping gives the same picture', await p.evaluate(() => document.querySelector('.stage').innerHTML === window.sig));
      await p.evaluate(() => { __viz.view.go(20); }); const kept = await p.evaluate(() => { let k = 0; for (let i = 21; i < 60; i++){ const a = document.querySelector('.block'); __viz.view.go(i); if (document.querySelector('.block') === a) k++; } return k; }); ok('unchanged blocks are not redrawn', kept > 0, kept);
      await p.locator('.tab', { hasText: 'All steps' }).click(); ok('step list is virtual', await p.locator('.step').count() < 30); await p.locator('.step').nth(3).click();
      r = await again(p, async () => { await p.locator('#editor textarea').fill('while True:\n    x = 1\n'); await p.locator('#input').fill(''); await p.locator('#run').click(); }); ok('infinite loop stops at the limit', r.err && r.err.limit === 'steps' && r.n > 5000, r);
      const t = await p.evaluate(() => { const s = performance.now(); for (let i = 0; i < 50; i++) __viz.view.go((i * 1999) % 10000); return (performance.now() - s) / 50; }); ok('seeking in 10,000 steps is quick', t < 30, t);
      r = await again(p, async () => { await p.locator('#editor textarea').fill('class Solution:\n    def f(self, nums: List[int], k: int) -> int:\n        return k\n'); await p.locator('#run').click(); }); ok('generated input is labelled', r.src === 'synthetic' && await p.locator('#inputSrc').textContent() === 'Generated example', r);
      r = await again(p, async () => { await p.locator('#editor textarea').fill('x = (1\ny = 2'); await p.locator('#input').fill(''); await p.locator('#run').click(); }); ok('syntax error shown', r.err && /Line \d/.test(await p.locator('.alert').textContent()), r); ok('no page errors', !p.errs.length, p.errs);
    },
    async cancel(){
      const p = await open(base + 'leetcode-visualizer.html'); await res(p); const r = await p.evaluate(async () => { const run = VizRunner.createRunner(() => new Worker(URL.createObjectURL(new Blob(['postMessage({type:"ready"});onmessage=()=>{for(;;);}'])))), q = run.run({ language: 'python', code: '1' }); await new Promise(s => setTimeout(s, 150)); const t = performance.now(); run.cancel(); const x = await q; return { type: x.error.type, ms: performance.now() - t }; }); ok('a stuck worker can be stopped', r.type === 'Stopped' && r.ms < 200, r);
      const f = await open('file://' + path.join(ROOT, 'leetcode-visualizer.html')); const s = await res(f); ok('works as a local file, in a worker', s.ret === '2' && s.worker, s);
      const h = await open(base + 'leetcode-visualizer.html#lang=java&example=kth'); const k = await res(h); ok('link to an example', k.ret === '5', k); await h.locator('#theme').click(); ok('theme button', await h.evaluate(() => ['dark', 'light'].includes(document.documentElement.dataset.theme) && !!localStorage.getItem('viz-theme')));
    },
    async landing(){
      const p = await open(base + 'index.html'); await p.waitForFunction(() => window.__demo); ok('demo ran', await p.evaluate(() => __demo.result.returned === '2' && __demo.runner.inWorker)); await p.locator('#figs').scrollIntoViewIfNeeded(); await p.waitForFunction(() => document.querySelectorAll('.fig-stage .block').length === 5, null, { timeout: 8000 }); ok('figures drawn', true);
      const before = await p.locator('.fig-stage').first().innerHTML(); await p.locator('.fig .scrub').first().fill('0'); ok('figure slider', await p.locator('.fig-stage').first().innerHTML() !== before); const links = await p.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href'))); for (const h of new Set(links.filter(x => !/^(https:|#)/.test(x)))) ok('link ' + h, fs.existsSync(path.join(ROOT, h.split('#')[0]))); for (const h of links.filter(x => x.startsWith('#'))) ok('anchor ' + h, await p.locator(h).count() === 1);
      for (const w of [360, 768]){ await p.setViewportSize({ width: w, height: 800 }); ok('no sideways scroll at ' + w, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); } ok('no page errors (landing)', !p.errs.length, p.errs);
    },
  };
  await Promise.all(Object.entries(flows).map(([n, f]) => f().catch(e => { fail++; console.log('FAIL', n, 'stopped:', e.message.split('\n')[0]); })));
  clearTimeout(watchdog); await b.close(); server.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
});
