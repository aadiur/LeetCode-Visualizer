"use strict";
/* Loads the unpacked extension in Chromium and drives it on a stand-in LeetCode page.
   Needs playwright and monaco-editor (0.52): npm i --no-save playwright monaco-editor@0.52.2
   MONACO_DIR can point at an existing copy of monaco-editor. */
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const ROOT = process.env.EXTENSION_DIR || path.join(__dirname, '..'), MONACO = process.env.MONACO_DIR || path.dirname(require.resolve('monaco-editor/package.json')), SHOTS = process.env.SHOTS;
let pass = 0, fail = 0; const ok = (name, c, got) => { if (c) pass++; else { fail++; console.log('FAIL', name, got === undefined ? '' : JSON.stringify(got)); } };
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf', '.html': 'text/html' }, LABEL = '🎨 Visualize Execution';

(async () => {
  const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1440, height: 860 }, args: [`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`] });
  await ctx.route('https://leetcode.com/**', r => {
    const u = new URL(r.request().url()); if (u.pathname.startsWith('/_monaco/')){ const f = path.join(MONACO, 'min', u.pathname.slice(9)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' }); }
    return r.fulfill({ body: fs.readFileSync(path.join(__dirname, 'fixtures/leetcode_mock.html')), contentType: 'text/html', headers: { 'content-security-policy': "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; frame-src 'none'" } });
  });
  let opened = 0;
  async function visit(slug, wait = true){
    const p = await ctx.newPage(); opened++; p.logs = []; p.errs = [];
    p.on('console', m => { if (m.text().startsWith('[LCVisualizer]')) p.logs.push(m.text()); else if (m.type() === 'error' && /chrome-extension/.test(m.location().url + m.text())) p.errs.push(m.text()); }); p.on('pageerror', e => { if (/lcv|chrome-extension/i.test(e.stack || '')) p.errs.push(e.message); });
    await p.goto(`https://leetcode.com/problems/${slug}/`); if (wait){ await p.waitForFunction(() => window.mockReady); await p.locator('#bar #lcv-visualize').waitFor(); } return p;
  }
  const panel = async p => { await p.locator('#lcv-host iframe').waitFor(); return p.frameLocator('#lcv-host iframe'); };
  const pf = p => p.frames().find(f => f.url().endsWith('/panel.html'));
  const until = async (f, ms = 6000) => { const t = Date.now(); for (;;){ let v = null; try { v = await f(); } catch (e){ /* page is changing */ } if (v) return v; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 60)); } };
  const state = p => pf(p).evaluate(() => self.__viz && { ret: __viz.result.returned, err: __viz.result.error, n: __viz.result.steps.length, input: __viz.result.input, lang: __viz.result.language, worker: __viz.runner.inWorker });
  const fresh = async p => { const f = pf(p); if (f) await f.evaluate(() => { self.__viz = null; }); };
  const press = async p => { await fresh(p); await p.locator('#lcv-visualize').click(); return until(() => state(p)); };

  const flows = {
    async islands(){
      const p = await visit('number-of-islands');
      ok('B content script active', p.logs.some(l => l.includes('content script loaded')) && p.logs.some(l => l.includes('problem page: number-of-islands')), p.logs);
      ok('C button once', await p.locator('#lcv-visualize').count() === 1 && await p.locator('#lcv-visualize').textContent() === LABEL);
      for (let i = 0; i < 5; i++){ await p.evaluate(() => mountBar()); await p.waitForTimeout(40); }
      ok('C button once after rerenders', !!await until(async () => await p.locator('.lcv-main').count() === 1 && await p.locator('#bar #lcv-visualize').count() === 1));
      const s = await press(p), v = await panel(p);
      ok('G example 1 returns 1', s && s.ret === '1' && s.lang === 'python' && s.worker, s);
      ok('D one panel, no new tab', await p.locator('#lcv-host').count() === 1 && ctx.pages().length <= opened + 1 && p.url().includes('/problems/number-of-islands/'));
      ok('F source label', (await v.locator('#src').textContent()) === 'LeetCode testcase: Case 1', await v.locator('#src').textContent());
      ok('milestones logged', await until(() => ['code received', 'testcase read', 'execution started', 'rendered', 'execution finished'].every(t => p.logs.some(l => l.includes(t)))), p.logs);
      const deep = await pf(p).evaluate(() => { const V = __viz.view, st = __viz.result.steps, i = st.findIndex(s => s.world.frames.length >= 4 && s.kind === 'CALL'); V.pause(); V.go(i); const q = x => [...document.querySelectorAll(x)].map(e => e.textContent); const line = st[i].line; return { cells: document.querySelectorAll('.b-grid .cell').length, active: document.querySelectorAll('.b-grid .is-active').length, frames: q('.fr-n'), depth: st[i].world.frames.length, zero: q('.b-grid .cell').filter(x => x === '0').length, mark: Math.round((new DOMMatrix(getComputedStyle(document.querySelector('.code-mark')).transform).m42 - 12) / 20) === line }; });
      ok('G grid and call stack in step', deep.cells === 20 && deep.active === 1 && deep.frames.filter(x => x === 'dfs').length >= 2 && deep.mark, deep);
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'ext-islands.png') });
      const before = await v.locator('.count').textContent(); await v.locator('[title^="Next"]').click(); await v.locator('[title^="Previous"]').click(); ok('next then previous', await v.locator('.count').textContent() === before);
      await v.locator('.scrub').fill('0'); ok('scrub to start', (await v.locator('.count').textContent()).startsWith('1 /')); await v.locator('[title^="Last"]').click(); ok('jump to end', /^(\d+) \/ \1$/.test(await v.locator('.count').textContent()));
      // selecting another case while the panel is open
      await fresh(p); await p.locator('#console button', { hasText: 'Case 2' }).click(); const s2 = await until(() => state(p));
      ok('F follows Case 2', s2 && s2.ret === '3' && s2.input.source === 'leetcode' && (await v.locator('#src').textContent()).endsWith('Case 2'), s2);
      await fresh(p); await p.evaluate(() => { const f = document.querySelector('[data-e2e-locator="console-testcase-input"]'); f.textContent = '[["1","0","1"]]'; f.dispatchEvent(new InputEvent('input', { bubbles: true })); }); const s3 = await until(() => state(p));
      ok('F custom case typed in LeetCode', s3 && s3.ret === '2' && s3.input.text === '[["1","0","1"]]', s3);
      // live, unsaved edits
      await p.evaluate(() => editor.setValue(editor.getValue().replace('return islands', 'return islands * 100'))); ok('stale notice', !!await until(() => v.locator('#stale').isVisible()));
      const s4 = await press(p); ok('E live edit used', s4 && s4.ret === '200', s4); ok('stale notice gone', !await v.locator('#stale').isVisible());
      // own input in the panel, then back
      await fresh(p); await v.locator('#input').fill('[["1"]]'); await v.locator('#run').click(); const s5 = await until(() => state(p)); ok('custom input in panel', s5 && s5.ret === '100' && s5.input.source === 'custom', s5);
      await fresh(p); await v.locator('#original').click(); const s6 = await until(() => state(p)); ok('back to selected case', s6 && s6.ret === '200' && s6.input.source === 'leetcode', s6);
      // dock
      const settle = () => p.waitForTimeout(700); // Chrome ignores clicks on a frame that has just moved
      const box = () => p.locator('#lcv-host').boundingBox(), a = await box(); const g = await p.locator('.lcv-grip').boundingBox(); await p.mouse.move(g.x + 5, 400); await p.mouse.down(); await p.mouse.move(g.x - 200, 400, { steps: 4 }); await p.mouse.up(); const b = await box(); ok('resize', b.width < a.width - 150, [a, b]);
      await settle(); await v.locator('#collapse').click(); ok('collapse', !!await until(() => p.locator('.lcv-tab').isVisible(), 3000) && !await p.locator('#lcv-host iframe').isVisible(), [await p.locator('#lcv-host').getAttribute('class'), await p.locator('#lcv-host').getAttribute('data-side'), p.logs.slice(-6)]); await fresh(p); await p.locator('#console button', { hasText: 'Case 1' }).click(); ok('case change updates a collapsed panel without opening it', !!await until(async () => { const s = await state(p); return s && s.ret === '100'; }) && await p.locator('.lcv-tab').isVisible()); await p.locator('.lcv-tab').click({ timeout: 3000 }); ok('expand', await p.locator('#lcv-host iframe').isVisible());
      await settle(); await v.locator('#side').click(); ok('move side', !!await until(async () => (await box()).x > 400)); await settle(); await v.locator('#close').click(); ok('close', !!await until(async () => await p.locator('#lcv-host').count() === 0) && await p.locator('#lcv-visualize').count() === 1);
      ok('A no extension errors', !p.errs.length, p.errs);
    },
    async navigation(){
      const p = await visit('two-sum'); const s = await press(p); ok('two-sum C++', s && s.ret === '[0,1]' && s.lang === 'cpp', s);
      await p.evaluate(() => nav('number-of-islands')); ok('panel cleared on navigation', !!await until(async () => await p.locator('#lcv-host').count() === 0)); await p.locator('#bar #lcv-visualize').waitFor();
      const t = await press(p); ok('new problem, new code', t && t.ret === '1' && t.lang === 'python', t);
      await p.evaluate(() => nav('valid-parentheses')); await until(async () => await p.locator('#lcv-host').count() === 0); await p.locator('#bar #lcv-visualize').waitFor();
      const u = await press(p); ok('third problem Java', u && u.ret === 'true' && u.lang === 'java' && u.input.text === '"()"', u); ok('one button, one panel', await p.locator('.lcv-main').count() === 1 && await p.locator('#lcv-host').count() === 1);
      await p.evaluate(() => { history.pushState({}, '', '/problemset/'); document.getElementById('bar').innerHTML = ''; }); ok('button removed off problem pages', !!await until(async () => await p.locator('.lcv-btn').count() === 0 && await p.locator('#lcv-host').count() === 0));
      await p.goBack(); await p.evaluate(() => mountBar()); ok('button returns', !!await until(async () => await p.locator('#bar .lcv-main').count() === 1)); ok('A no extension errors (nav)', !p.errs.length, p.errs);
    },
    async languages(){
      const p = await visit('two-sum'), v = p.frameLocator('#lcv-host iframe'), errText = () => v.locator('.alert').textContent();
      const code = { javascript: 'var twoSum = function(nums, target) {\n  const m = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    if (m.has(target - nums[i])) return [m.get(target - nums[i]), i];\n    m.set(nums[i], i);\n  }\n};', java: 'class Solution {\n  public int[] twoSum(int[] nums, int target) {\n    for (int i = 0; i < nums.length; i++)\n      for (int j = i + 1; j < nums.length; j++)\n        if (nums[i] + nums[j] == target) return new int[]{i, j};\n    return null;\n  }\n}', python: 'class Solution:\n    def twoSum(self, nums, target):\n        seen = {}\n        for i, x in enumerate(nums):\n            if target - x in seen:\n                return [seen[target - x], i]\n            seen[x] = i' };
      await p.locator('#console button', { hasText: 'Case 2' }).click();
      for (const l in code){ await p.evaluate(([l, c]) => setLang(l, c), [l, code[l]]); const s = await press(p); ok('E language ' + l, s && s.lang === l && s.ret === '[1,2]', s); }
      await p.evaluate(() => { cases = [['[]', '0']]; sel = 0; mountCases(); }); const e = await press(p); ok('F empty list', e && !e.err && e.input.text === '[]\n0', e);
      await p.evaluate(() => setLang('typescript', 'function twoSum(){}')); await press(p); ok('unsupported language', /not supported yet for typescript/i.test(await errText()), await errText());
      await p.evaluate(() => setLang('python', 'class Solution:\n    def twoSum(self, nums, target)\n        return 1')); await press(p); ok('syntax error with line', /line 2/i.test(await errText()), await errText()); ok('button shows error', await p.locator('#lcv-visualize').getAttribute('data-state') === 'error');
      await p.evaluate(() => setLang('python', 'class Solution:\n    def twoSum(self, nums, target):\n        return nums[99]')); await press(p); ok('runtime error with line', /IndexError.*line 3/i.test(await errText()), await errText());
      await p.evaluate(() => setLang('python', 'class Solution:\n    def twoSum(self, nums, target):\n        while True:\n            target += 1')); const lim = await press(p); ok('step limit', lim && lim.err && lim.err.limit && lim.n > 1000, lim && lim.err); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'ext-limit.png') });
      await p.evaluate(() => { for (const f of document.querySelectorAll('[data-e2e-locator="console-testcase-input"]')) f.remove(); document.getElementById('console').textContent = ''; }); await p.waitForTimeout(300); await p.locator('#lcv-visualize').click();
      ok('H testcase error', !!await until(async () => (await errText()).includes('Could not read the selected LeetCode testcase.')), await errText()); ok('nothing substituted', await v.locator('#input').inputValue() === '' && await v.locator('#generate').isVisible());
      await p.evaluate(() => setLang('python', 'class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        return [target]')); await fresh(p); await v.locator('#generate').click(); const g = await until(() => state(p)); ok('generated example is labelled', g && g.input.source === 'synthetic' && await v.locator('#src').textContent() === 'Generated example', g);
      await p.evaluate(() => { editor.dispose(); }); await p.locator('#lcv-visualize').click(); ok('H editor error', !!await until(async () => (await errText()).includes('Could not read LeetCode editor.')), await errText());
      ok('A no extension errors (languages)', !p.errs.length, p.errs);
    },
    async failures(){
      const p = await visit('two-sum'), v = p.frameLocator('#lcv-host iframe'); ok('no failure button at first', await p.locator('.lcv-fail').count() === 0);
      await p.evaluate(() => { editor.setValue(editor.getValue().replace('return {};', 'return {-1};').replace('int i = 0', 'int i = 1')); runResult({ status: 'Wrong Answer', cases: [{ ok: true, input: ['[3,2,4]', '6'], out: '[1,2]', exp: '[1,2]' }, { ok: false, input: ['[2,7,11,15]', '9'], out: '[-1]', exp: '[0,1]' }, { ok: false, input: ['[3,3]', '6'], out: '[-1]', exp: '[0,1]' }] }); });
      await p.locator('.lcv-fail').waitFor(); await p.locator('.lcv-fail').click(); let s = await until(() => state(p));
      ok('failed case replayed', s && s.input.source === 'failed' && s.input.text === '[2,7,11,15]\n9' && s.ret === '[-1]', s);
      let f = await v.locator('.facts').textContent(); ok('expected and actual shown', f.includes('Expected[0,1]') && f.includes('LeetCode got[-1]') && f.includes('also happens here'), f); if (SHOTS) await p.bringToFront(), await p.waitForTimeout(400), await p.screenshot({ path: path.join(SHOTS, 'ext-failed.png'), timeout: 5000 });
      ok('selector lists failures', await v.locator('#failCase option').allTextContents().then(x => x.join() === 'Case 2,Case 3')); await fresh(p); await v.locator('#failCase').selectOption('2'); await v.locator('#jump').click(); s = await until(() => state(p)); ok('second failure replayed', s && s.input.text === '[3,3]\n6', s);
      await p.evaluate(() => editor.setValue(P['two-sum'].code)); await fresh(p); await p.locator('.lcv-fail').click(); s = await until(() => state(p)); f = await v.locator('.facts').textContent(); ok('not reproduced is said', s && s.ret === '[0,1]' && f.includes('did not happen here'), f);
      await p.evaluate(() => mountCases()); await fresh(p); await v.locator('#original').click(); s = await until(() => state(p)); ok('back to original case', s && s.input.source === 'leetcode' && s.input.text === '[2,7,11,15]\n9', s);
      await p.evaluate(() => submitResult({ status: 'Wrong Answer', input: ['[5,75,25]', '100'], out: '[]', exp: '[1,2]' })); await until(() => p.locator('.lcv-fail').isVisible()); await p.waitForTimeout(250); await fresh(p); await p.locator('.lcv-fail').click(); s = await until(() => state(p)); ok('submission failure', s && s.input.text === '[5,75,25]\n100' && s.input.source === 'failed', s);
      await p.evaluate(() => submitResult({ status: 'Time Limit Exceeded', last: ['[1,2]', '3'] })); await p.waitForTimeout(300); await fresh(p); await p.locator('.lcv-fail').click(); s = await until(() => state(p)); ok('last executed input', s && s.input.text === '[1,2]\n3', s);
      await p.evaluate(() => submitResult({ status: 'Runtime Error' })); await p.waitForTimeout(300); await p.locator('.lcv-fail').click(); ok('hidden input is said', !!await until(async () => (await v.locator('.alert').textContent()).includes('Failing input not shown'))); await fresh(p); await v.locator('#input').fill('[4,4]\n8'); await v.locator('#run').click(); s = await until(() => state(p)); ok('pasted input runs', s && s.ret === '[0,1]' && s.input.source === 'custom', s);
      await p.evaluate(() => submitResult({ status: 'Accepted' })); ok('failure cleared', !!await until(async () => await p.locator('.lcv-fail').count() === 0)); ok('A no extension errors (failures)', !p.errs.length, p.errs);
    },
    async edges(){
      const p = await visit('valid-parentheses'), v = p.frameLocator('#lcv-host iframe');
      await p.evaluate(() => { cases = [['"a\\"b\\\\n[ ]"']]; sel = 0; cur.names = ['s']; mountCases(); setLang('python', 'class Solution:\n    def f(self, s: str) -> int:\n        return len(s)'); }); let s = await press(p); ok('F escaped string', s && s.ret === '8', s);
      await p.evaluate(() => { cur = P['two-sum']; cases = [['[2,7]\n9\n[1,5,3]\n8']]; sel = 0; mountCases(); setLang('python', 'class Solution:\n    def f(self, nums: List[int], t: int) -> int:\n        return len(nums) * 10 + t'); }); s = await press(p); ok('raw box: first case', s && s.ret === '29', s); await fresh(p); await v.locator('#cases').selectOption('1'); s = await until(() => state(p)); ok('raw box: second case', s && s.ret === '38', s);
      // cancelling, and a page script that tries to drive the panel
      await p.evaluate(() => setLang('python', 'class Solution:\n    def f(self, nums, t):\n        x = 0\n        for i in range(10**9):\n            pass\n        return x')); await fresh(p); await p.locator('#lcv-visualize').dblclick().catch(() => {}); s = await until(() => state(p), 16000); ok('long run ends', s && s.err, s && s.err); ok('double click: one panel', await p.locator('#lcv-host').count() === 1);
      const u = await pf(p).evaluate(() => document.getElementById('input').value); await p.evaluate(() => { const f = document.querySelector('#lcv-host iframe'); f.contentWindow.postMessage({ to: 'lcv-panel', type: 'run', code: 'x', language: 'python' }, '*'); }); await p.waitForTimeout(150); ok('page messages ignored', await pf(p).evaluate(() => document.getElementById('input').value) === u);
      await p.evaluate(() => setLang('python', 'class Solution:\n    def f(self, nums, t):\n        for i in range(3000):\n            t += 0\n        return t')); await p.evaluate(() => { cases = [['[1]', '5'], ['[1]', '7']]; sel = 0; mountCases(); }); await p.waitForTimeout(900); await fresh(p); await p.locator('#lcv-visualize').click(); await p.evaluate(() => { sel = 1; mountCases(); }); ok('case change during a run is not lost', !!await until(async () => { const s = await state(p); return s && s.ret === '7'; }));
      await p.evaluate(() => document.documentElement.classList.replace('light', 'dark')); ok('theme follows', !!await until(() => pf(p).evaluate(() => document.documentElement.dataset.theme === 'dark'))); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'ext-dark.png') }); ok('A no extension errors (edges)', !p.errs.length, p.errs);
    },
  };
  const only = process.argv.slice(2), names = Object.keys(flows).filter(n => !only.length || only.includes(n));
  opened = 0; const watchdog = setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 90000);
  await Promise.all(names.map(n => flows[n]().catch(e => { fail++; console.log('FAIL', n, 'stopped:', e.message.split('\n').slice(0, 4).join(' ')); })));
  ok('no tab was opened by the extension', ctx.pages().length === opened + 1, ctx.pages().map(p => p.url()));
  clearTimeout(watchdog); await ctx.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
