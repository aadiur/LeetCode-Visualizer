"use strict";
/* ===================== EXTENSION CONTROLLER =====================
   Keeps one button on the page, opens the panel inside the same tab, and follows LeetCode's
   in-page navigation. The panel is an extension page in an iframe: this script talks to it with
   extension messages, which the web page can neither read nor send. */
(function(){
  const A = LCAdapter, log = (...a) => console.info('[LCVisualizer]', ...a), warn = (...a) => console.warn('[LCVisualizer]', ...a);
  const LABEL = '🎨 Visualize Execution';
  let slug = null, btn = null, failBtn = null, host = null, frame = null, ready = false, queue = [], busy = false, failure = null, failureKey = '', original = null, mode = 'case', lastCase = '', lastCode = null, caseTimer = 0, scanTimer = 0;
  const alive = () => { try { return !!chrome.runtime.id; } catch (e){ return false; } };

  /* ---------- panel ---------- */
  function openPanel(keep){
    if (host) { if (!keep) host.classList.remove('is-collapsed'); return; }
    host = document.createElement('div'); host.id = 'lcv-host'; host.dataset.side = pref('side') === 'right' ? 'right' : 'left';
    const w = parseFloat(pref('width')); if (w >= 20 && w <= 90) host.style.setProperty('--lcv-w', w + '%');
    const grip = document.createElement('div'); grip.className = 'lcv-grip'; grip.title = 'Drag to resize'; grip.tabIndex = 0; grip.setAttribute('role', 'separator'); grip.setAttribute('aria-label', 'Resize the visualizer'); grip.setAttribute('aria-orientation', 'vertical');
    const size = x => { const r = Math.max(22, Math.min(88, host.dataset.side === 'left' ? x / innerWidth * 100 : (innerWidth - x) / innerWidth * 100)); host.style.setProperty('--lcv-w', r + '%'); pref('width', r.toFixed(1)); };
    grip.addEventListener('pointerdown', e => { e.preventDefault(); grip.setPointerCapture(e.pointerId); host.classList.add('is-dragging'); const mv = m => size(m.clientX), up = () => { host.classList.remove('is-dragging'); grip.removeEventListener('pointermove', mv); }; grip.addEventListener('pointermove', mv); grip.addEventListener('lostpointercapture', up, { once: true }); });
    grip.addEventListener('keydown', e => { const d = { ArrowLeft: -30, ArrowRight: 30 }[e.key]; if (d){ const r = grip.getBoundingClientRect(); size(r.left + r.width / 2 + d); e.preventDefault(); } });
    const tab = document.createElement('button'); tab.type = 'button'; tab.className = 'lcv-tab'; tab.textContent = 'Show visualizer'; tab.addEventListener('click', () => host.classList.remove('is-collapsed'));
    frame = document.createElement('iframe'); frame.title = 'Visualizer'; frame.src = chrome.runtime.getURL('panel.html'); ready = false; queue = [];
    host.append(frame, grip, tab); document.body.append(host); log('panel opened');
  }
  function closePanel(){ if (!host) return; host.remove(); host = frame = null; ready = false; queue = []; setState('idle'); mode = 'case'; original = null; lastCode = null; }
  function send(m){ if (!frame) return; if (!ready){ queue.push(m); return; } chrome.runtime.sendMessage(Object.assign({ to: 'lcv-panel' }, m)).catch(e => warn('panel did not receive a message:', e.message)); }
  function pref(k, v){ try { if (v === undefined) return localStorage.getItem('lcv-' + k); localStorage.setItem('lcv-' + k, v); } catch (e){ /* storage off */ } return null; }

  chrome.runtime.onMessage.addListener((m, sender) => {
    if (sender.id !== chrome.runtime.id || !m || m.to !== 'lcv-content' || !frame) return;
    switch (m.type){
      case 'ready': ready = true; for (const q of queue.splice(0)) send(q); break;
      case 'state': setState(m.state); if (m.state !== 'running') log(m.state === 'error' ? 'execution ended with an error:' : 'execution finished:', String(m.info || '')); break;
      case 'rerun': visualize({ input: typeof m.input === 'string' ? m.input : null }); break;
      case 'generate': visualize({ generate: true }); break;
      case 'original': mode = 'case'; visualize({}); break;
      case 'failed': replay(Number.isInteger(m.index) ? m.index : null); break;
      case 'close': closePanel(); break;
      case 'collapse': host.classList.add('is-collapsed'); break;
      case 'side': host.dataset.side = host.dataset.side === 'left' ? 'right' : 'left'; pref('side', host.dataset.side); break;
      case 'rendered': log('rendered', m.steps, 'steps'); break;
    }
  });

  /* ---------- actions ---------- */
  function setState(s){
    busy = s === 'loading' || s === 'running'; if (!btn) return;
    btn.dataset.state = s; btn.setAttribute('aria-busy', String(busy)); btn.disabled = busy; btn.textContent = s === 'loading' ? 'Reading your code…' : s === 'running' ? 'Running…' : LABEL;
    btn.title = s === 'error' ? 'The last run stopped with an error. Open the panel to see it, or click to run again.' : 'Run your code on the selected testcase, step by step';
  }
  const describeFailure = () => failure && { status: failure.status, kind: failure.kind, cases: failure.cases, readable: !!failure.current, hidden: failure.hidden };
  // Reads the live code and hands everything to the panel, which runs it.
  async function visualize({ input = null, generate = false, failed = null, quiet = false }){
    if (busy) return; if (!alive()){ alertStale(); return; }
    setState('loading'); openPanel(quiet); const at = slug;
    const ed = await A.readEditor(); if (at !== slug) return;
    const base = { type: 'run', problem: A.title(), theme: A.isDark() ? 'dark' : 'light', failure: describeFailure(), quiet };
    if (!ed.ok){ warn(ed.error, ed.why); setState('error'); send(Object.assign(base, { type: 'fail', message: ed.error, hint: 'Wait for the editor to finish loading, or click inside it, and try again.' })); return; }
    log('code received:', ed.language || 'unknown language', ed.code.length, 'characters'); lastCode = ed.code + '\0' + ed.language;
    let given = null, problem = null, name = '', all = false;
    if (failed) { given = { text: failed.input, source: 'failed' }; name = failed.name || ''; mode = 'failed'; }
    else if (input !== null) { given = { text: input, source: 'custom' }; mode = 'custom'; }
    else if (generate) mode = 'custom';
    else {
      mode = 'case'; const t = A.readTestcase();
      if (t.ok){ given = { text: t.text, source: 'leetcode' }; name = t.name; all = t.all; lastCase = t.text; log('testcase read:', name || 'selected case', t.text.split('\n').length, 'lines'); }
      else { problem = t.error; lastCase = ''; warn(t.error, t.why); }
    }
    if (given && given.source === 'leetcode') original = given.text;
    log('execution started'); setState(problem ? 'error' : 'running');
    send(Object.assign(base, { code: ed.code, language: ed.language, input: given, inputError: problem, generate, all, caseName: name, expected: failed ? failed.expected : '', actual: failed ? failed.actual : '', status: failed ? failure && failure.status : '', canGoBack: mode === 'failed' }));
  }
  async function replay(index){
    const f = failure; if (!f || busy) return; openPanel();
    const got = index === null && f.current ? f.current : f.cases.length ? await A.readFailedCase(index === null ? (f.cases.find(c => c.selected) || f.cases[0]).index : index) : f.current;
    if (!got){ log('failed testcase: the input is not shown by LeetCode'); send({ type: 'hidden', status: f.status, theme: A.isDark() ? 'dark' : 'light' }); return; }
    log('replaying failed testcase'); visualize({ failed: got });
  }
  function alertStale(){ setState('error'); if (btn){ btn.textContent = 'Reload the page to use the updated extension'; } }

  /* ---------- keeping up with the page ---------- */
  function makeButton(cls, text, fn){ const b = document.createElement('button'); b.type = 'button'; b.className = 'lcv-btn ' + cls; b.textContent = text; b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); }); return b; }
  function placeButtons(){
    if (!btn){ btn = makeButton('lcv-main', LABEL, () => visualize({})); btn.id = 'lcv-visualize'; setState('idle'); }
    for (const x of document.querySelectorAll('.lcv-btn')) if (x !== btn && x !== failBtn) x.remove(); // left by an earlier copy of this script
    const spot = A.buttonSpot(), parent = spot ? spot.parent : document.body;
    btn.classList.toggle('is-floating', !spot);
    if (btn.parentElement !== parent) spot ? spot.after.after(btn) : parent.append(btn);
    if (failure){ if (!failBtn) failBtn = makeButton('lcv-fail', 'Visualize Failed Testcase', () => replay(null)); failBtn.classList.toggle('is-floating', !spot); if (btn.nextSibling !== failBtn) btn.after(failBtn); }
    else if (failBtn){ failBtn.remove(); failBtn = null; }
  }
  function leave(){ closePanel(); for (const b of [btn, failBtn]) if (b) b.remove(); btn = failBtn = null; busy = false; failure = null; failureKey = ''; lastCase = ''; clearTimeout(caseTimer); }
  function scan(){
    scanTimer = 0; if (!alive()){ stop(); return; }
    const now = A.slug();
    if (now !== slug){ if (slug) log('left problem', slug); leave(); slug = now; if (slug) log('problem page:', slug); }
    if (!slug) return;
    const f = A.readFailure(), key = f ? JSON.stringify(f) : '';
    if (key !== failureKey){ failureKey = key; failure = f; if (f) log('failed testcase detected:', f.status, f.hidden ? '(input not shown)' : ''); send({ type: 'failure', failure: describeFailure() }); }
    placeButtons();
    if (host && mode === 'case'){ // the person picked another case, or edited it
      const t = A.readTestcase(); if (t.ok && t.text !== lastCase){ lastCase = t.text; clearTimeout(caseTimer); const follow = () => { if (!host || mode !== 'case') return; if (busy) caseTimer = setTimeout(follow, 200); else visualize({ quiet: true }); }; caseTimer = setTimeout(follow, 500); }
    }
  }
  const soon = () => { if (!scanTimer) scanTimer = setTimeout(scan, 120); };
  const obs = new MutationObserver(ms => { if (ms.some(m => !(m.target.closest ? m.target : m.target.parentElement || document.body).closest('#lcv-host, .lcv-btn, .monaco-editor'))) soon(); });
  const theme = new MutationObserver(() => send({ type: 'theme', theme: A.isDark() ? 'dark' : 'light' }));
  const edited = async () => { if (!host || lastCode === null) return; const ed = await A.readEditor(); if (ed.ok && host && lastCode !== null) send({ type: 'stale', stale: ed.code + '\0' + ed.language !== lastCode }); };
  function stop(){ obs.disconnect(); theme.disconnect(); clearTimeout(scanTimer); document.removeEventListener('lcvisualizer:changed', edited); if (window.navigation) navigation.removeEventListener('navigatesuccess', soon); removeEventListener('popstate', soon); removeEventListener('input', soon, true); }

  log('content script loaded');
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
  document.addEventListener('lcvisualizer:changed', edited); addEventListener('popstate', soon); addEventListener('input', soon, true);
  if (window.navigation) navigation.addEventListener('navigatesuccess', soon);
  A.readEditor(400).then(r => log('editor bridge', r.ok ? 'ready' : 'waiting for the editor')); scan();
})();
