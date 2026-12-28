"use strict";
/* ===================== LEETCODE ADAPTER =====================
   Everything that depends on how LeetCode's page is built is in this file. It only reads what
   the page shows; it never calls LeetCode's API and cannot see hidden testcases. */
const LCAdapter = (function(){
  const ERR = { editor: 'Could not read LeetCode editor.', testcase: 'Could not read the selected LeetCode testcase.' };
  const loc = n => `[data-e2e-locator="${n}"]`;
  const SEL = {
    submit: [loc('console-submit-button'), '[data-cy="submit-code-btn"]', '[data-testid="submit-code-btn"]'],
    run: [loc('console-run-button'), '[data-cy="run-code-btn"]'],
    caseInput: loc('console-testcase-input'), caseTag: loc('console-testcase-tag'),
    result: [loc('submission-result'), loc('console-result')],
  };
  const LABEL = {
    input: /^(last executed input|input|最后执行的输入|输入)\s*[:：]?$/i,
    actual: /^(output|your output|输出)\s*[:：]?$/i,
    expected: /^(expected|expected output|预期结果|预期输出)\s*[:：]?$/i,
    other: /^(stdout|std output|标准输出|code|notes?|runtime|memory|contribute a testcase|diff|use testcase|input \/ output)\s*[:：]?$/i,
  };
  const FAILED = /^(wrong answer|runtime error|time limit exceeded|memory limit exceeded|output limit exceeded|解答错误|执行出错|超出时间限制|超出内存限制|超出输出限制)/i;
  const NO_CASE = /^(accepted|compile error|通过|编译出错|finished|已完成)/i;
  const LANG = /^(python3?|c\+\+|java|javascript|typescript|c|c#|go|kotlin|swift|rust|ruby|php|dart|scala|elixir|erlang|racket|pythondata|pandas|react|mysql|ms sql server|oracle|postgresql|bash)$/i;
  const first = (list, root = document) => { for (const s of list) for (const e of root.querySelectorAll(s)) if (shown(e)) return e; return null; };
  const shown = e => !!e && e.isConnected && e.getClientRects().length > 0;
  const slug = () => { const m = /^\/problems\/([\w-]+)/.exec(location.pathname); return m ? m[1] : null; };
  const title = () => { const s = slug(); return s ? s.replace(/-/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/ (Of|And|The|In|To|A|An|For|With|By|From|On|Or) (?=\w)/g, m => m.toLowerCase()) : ''; };
  const isDark = () => document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark';

  /* ---------- editor ---------- */
  let n = 0;
  function readEditor(ms = 1500){
    return new Promise(resolve => {
      const id = `lcv-${Date.now()}-${n++}`, done = r => { clearTimeout(t); document.removeEventListener('lcvisualizer:response', on); resolve(r); };
      const on = ev => {
        let m; try { m = JSON.parse(ev.detail); } catch (e){ return; }
        if (!m || m.id !== id) return;
        if (m.ok !== true || typeof m.code !== 'string' || typeof m.language !== 'string' || m.code.length > 1e6) return done({ ok: false, error: ERR.editor, why: String(m.why || 'invalid reply').slice(0, 200) });
        done({ ok: true, code: m.code, language: language(m.language), editor: String(m.editor).slice(0, 20) });
      };
      const t = setTimeout(() => done({ ok: false, error: ERR.editor, why: 'the page did not answer' }), ms);
      document.addEventListener('lcvisualizer:response', on);
      document.dispatchEvent(new CustomEvent('lcvisualizer:request', { detail: JSON.stringify({ id }) }));
    });
  }
  // The editor knows its language; the language button is used when it does not say.
  function language(id){
    if (id && !/^(plaintext|text)$/i.test(id)) return id;
    for (const b of document.querySelectorAll('button')) if (shown(b) && LANG.test(b.textContent.trim())) return b.textContent.trim();
    return id;
  }

  /* ---------- text of the page, line by line ---------- */
  function fieldText(el){
    if ('value' in el && typeof el.value === 'string') return el.value;
    const parts = []; let line = '';
    (function walk(e){ for (const c of e.childNodes){ if (c.nodeType === 3) line += c.data; else if (c.nodeName === 'BR'){ parts.push(line); line = ''; } else if (c.nodeType === 1){ const block = /^(DIV|P|LI)$/.test(c.nodeName); if (block && line){ parts.push(line); line = ''; } walk(c); if (block){ parts.push(line); line = ''; } } } })(el);
    if (line) parts.push(line);
    return parts.join('\n').replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '');
  }
  function blockOf(node, root){ let e = node.parentElement; while (e && e !== root && /^inline/.test(getComputedStyle(e).display) && !/^(BUTTON|A)$/.test(e.nodeName)) e = e.parentElement; return e || root; }
  function linesOf(root){
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), out = []; let last = null;
    for (let t = w.nextNode(); t; t = w.nextNode()){
      if (!t.data || /^(SCRIPT|STYLE)$/.test(t.parentElement.nodeName) || !shown(t.parentElement) || t.parentElement.closest('#lcv-host, .lcv-btn')) continue;
      const b = blockOf(t, root); if (last && last.b === b) last.t += t.data; else out.push(last = { b, t: t.data });
    }
    return out.map(x => x.t.replace(/\u00a0/g, ' ').replace(/^\n+|\n+$/g, '')).filter(x => x.trim());
  }
  // Splits a result pane into its labelled parts.
  function sections(root){
    const out = {}; let cur = null;
    for (const l of linesOf(root)){
      const k = ['input', 'actual', 'expected', 'other'].find(k => LABEL[k].test(l.trim()));
      if (k){ cur = k === 'other' || out[k] !== undefined ? null : k; if (cur) out[cur] = []; continue; }
      if (cur && !(cur === 'input' && /^[A-Za-z_]\w*\s*=$/.test(l.trim()))) out[cur].push(cur === 'input' ? l.replace(/^[A-Za-z_]\w*\s*=\s*(?=[\[{"\d-])/, '') : l);
    }
    for (const k in out) out[k] = out[k].join('\n');
    return out;
  }

  /* ---------- testcase ---------- */
  const caseTags = root => [...(root || document).querySelectorAll(SEL.caseTag)].filter(shown);
  // The selected tag is the one drawn differently from the others.
  function activeTag(tags){
    const said = tags.find(t => t.getAttribute('aria-selected') === 'true' || /^(active|on|checked)$/.test(t.dataset.state || '')); if (said) return said;
    if (tags.length < 2) return tags[0] || null;
    const look = t => { const e = [t, ...t.querySelectorAll('*')].map(x => getComputedStyle(x).backgroundColor).find(c => c && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(c)) || ''; return e; };
    const looks = tags.map(look), odd = looks.map((l, i) => looks.filter(x => x === l).length === 1 ? i : -1).filter(i => i >= 0);
    if (tags.length > 2) return odd.length === 1 ? tags[odd[0]] : null;
    return looks[0] && !looks[1] ? tags[0] : looks[1] && !looks[0] ? tags[1] : null;
  }
  const tagName = t => t ? t.textContent.replace(/\s+/g, ' ').trim().slice(0, 20) : '';
  function readTestcase(){
    const fields = [...document.querySelectorAll(SEL.caseInput)].filter(e => !e.closest('#lcv-host'));
    const live = fields.filter(shown), use = live.length ? live : fields; // the Testcase tab may be behind the Test Result tab
    if (use.length){
      const vals = use.map(f => { const inner = f.matches('textarea, input, [contenteditable]') ? f : f.querySelector('textarea, input, [contenteditable]') || f; return fieldText(inner).replace(/\n+$/, ''); });
      if (vals.every(v => v.trim() === '')) return { ok: false, error: ERR.testcase, why: 'the testcase boxes are empty' };
      return { ok: true, text: vals.join('\n'), name: live.length ? tagName(activeTag(caseTags().filter(t => !resultPane() || !resultPane().contains(t)))) : '', all: use.length === 1 };
    }
    const pane = resultPane(); if (pane){ const s = sections(pane); if (s.input) return { ok: true, text: s.input, name: tagName(activeTag(caseTags(pane))), all: false }; }
    return { ok: false, error: ERR.testcase, why: 'no testcase is shown on the page' };
  }

  /* ---------- results ---------- */
  function resultPane(){
    const st = first(SEL.result); if (!st) return null;
    let e = st; // widen until the labelled parts are inside, without swallowing the editor or the testcase boxes
    for (let i = 0; i < 9 && e.parentElement && e.parentElement !== document.body; i++){
      if (e.querySelector && linesOf(e).some(l => LABEL.input.test(l.trim()))) return e;
      const p = e.parentElement; if (p.querySelector(`.monaco-editor .inputarea, ${SEL.caseInput}, ${SEL.submit[0]}`) && !p.matches('[data-lcv-result]')) break; e = p;
    }
    return e;
  }
  // null: nothing failed. Otherwise what LeetCode reported, with the input only if the page shows it.
  function readFailure(){
    const st = first(SEL.result); if (!st) return null;
    const status = st.textContent.replace(/\s+/g, ' ').trim(); if (NO_CASE.test(status) || !FAILED.test(status)) return null;
    const pane = resultPane(), s = sections(pane), tags = caseTags(pane), at = activeTag(tags), bad = t => !!t.querySelector('[class*="red"], [class*="fail"], [class*="wrong"]') || /red|fail|wrong/.test(t.className);
    const norm = x => (x || '').replace(/\s+/g, '');
    const kind = st.matches(SEL.result[0]) ? 'submission' : 'run';
    const cases = tags.length ? tags.map((t, i) => ({ index: i, name: tagName(t) || `Case ${i + 1}`, selected: t === at, failed: bad(t) || (t === at && s.expected !== undefined && norm(s.expected) !== norm(s.actual)) })).filter(c => c.failed) : [];
    const cur = s.input && s.input.trim() ? { input: s.input, expected: s.expected || '', actual: s.actual || '' } : null;
    const curFailed = !tags.length || !at || cases.some(c => c.selected) || !cases.length;
    return { status: status.slice(0, 60), kind, cases, current: cur && curFailed ? cur : null, hidden: !cur && !cases.length };
  }
  // Only on the person's request: open that failed case in LeetCode's own result tab and read it.
  async function readFailedCase(index){
    const pane = resultPane(), t = pane && caseTags(pane)[index]; if (!t) return null;
    const before = sections(pane).input; if (activeTag(caseTags(pane)) !== t){ t.click(); for (let i = 0; i < 20; i++){ await new Promise(r => setTimeout(r, 50)); const p = resultPane(); if (p && sections(p).input && sections(p).input !== before) break; } }
    const p = resultPane(), s = p ? sections(p) : {}; return s.input ? { input: s.input, expected: s.expected || '', actual: s.actual || '', name: tagName(caseTags(p)[index]) } : null;
  }

  /* ---------- where the button goes ---------- */
  function buttonSpot(){
    const b = first(SEL.submit) || first(SEL.run); if (!b) return null;
    let e = b; for (let i = 0; i < 4 && e.parentElement; i++){ const p = e.parentElement; if (/flex/.test(getComputedStyle(p).display) && getComputedStyle(p).flexDirection.startsWith('row') && p.children.length > 1) return { parent: p, after: e }; e = p; }
    return { parent: b.parentElement, after: b };
  }
  return { ERR, slug, title, isDark, readEditor, readTestcase, readFailure, readFailedCase, buttonSpot, SEL, sections };
})();
