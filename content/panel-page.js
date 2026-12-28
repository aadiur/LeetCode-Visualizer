"use strict";
/* ===================== PANEL PAGE =====================
   An extension page shown in an iframe on the LeetCode tab. Gets { code, language, input } from
   the content script of the same tab, runs it in a worker and shows it in the shared player. */
(function(){
  const E = self.PyEngine, $ = id => document.getElementById(id);
  const code = self.VizEditor.createEditor($('code'), { readOnly: true, label: 'The code that was run' });
  const view = self.VizView.createView($('view'), { showInput: false, onLine: (l, bad) => { code.setError(bad ? l : null, true); code.setLine(bad ? null : l, true); } });
  const runner = self.VizRunner.createRunner(() => new Worker('engine/worker.js'));
  let tab = null, last = null;
  const tell = (type, more) => { if (tab !== null) chrome.tabs.sendMessage(tab, Object.assign({ to: 'lcv-content', type }, more)).catch(() => {}); };
  const theme = t => { if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t; };

  function setSource(kind, name){ const t = $('src'); t.hidden = !kind; t.className = 'src-tag is-' + kind; t.textContent = kind ? E.INPUT_LABELS[kind] + (name ? ': ' + name : '') : ''; }
  function showFailure(f){
    $('fail').hidden = !f; if (!f) return;
    $('failText').textContent = `LeetCode reported ${f.status}.` + (f.hidden ? ' It does not show the failing input. If you know it, paste it into the input box.' : '');
    $('jump').hidden = !!f.hidden; const s = $('failCase'), keep = s.value; s.hidden = f.cases.length < 2; s.replaceChildren(...f.cases.map(c => new Option(c.name, c.index))); if (f.cases.some(c => String(c.index) === keep)) s.value = keep; else { const x = f.cases.find(c => c.selected); if (x) s.value = x.index; }
  }
  function fail(message, hint){ view.clear(hint || ''); view.message(message, ''); }

  async function run(m){
    last = m; code.setLang(E.languageId(m.language)); code.setText(m.code); $('stale').hidden = true; $('cases').hidden = true;
    $('original').hidden = !m.input || m.input.source === 'leetcode'; $('generate').hidden = !m.inputError;
    if (m.inputError){ setSource(null); $('input').value = ''; fail(m.inputError, 'Type or paste an input above and run it, or generate an example from the function’s parameters. Nothing has been run.'); tell('state', { state: 'error', info: m.inputError }); return; }
    if (m.input){ $('input').value = m.input.text; setSource(m.input.source, m.caseName); }
    view.clear('Running…'); $('stop').hidden = false;
    let r = await runner.run({ language: m.language, code: m.code, input: m.input }); if (last !== m) return;
    // LeetCode's raw testcase box holds every case, one after another: split it and let the person choose.
    const n = r.entry && !r.entry.design && r.entry.params ? r.entry.params.length : 0, lines = m.input ? m.input.text.split('\n').filter(l => l.trim()) : [];
    if (m.all && r.error && r.error.type === 'Input error' && n && lines.length > n && lines.length % n === 0){
      const parts = []; for (let i = 0; i < lines.length; i += n) parts.push(lines.slice(i, i + n).join('\n'));
      const pick = async i => { $('input').value = parts[i]; setSource('leetcode', ''); view.clear('Running…'); $('stop').hidden = false; tell('state', { state: 'running' }); const x = await runner.run({ language: m.language, code: m.code, input: { text: parts[i], source: 'leetcode' } }); if (last === m) finish(x, m); };
      const s = $('cases'); s.replaceChildren(...parts.map((_, i) => new Option(`Case ${i + 1}`, i))); s.hidden = false; s.onchange = () => pick(+s.value); return pick(0);
    }
    finish(r, m);
  }
  function finish(r, m){
    $('stop').hidden = true; if (r.input && r.input.source === 'synthetic'){ $('input').value = r.input.text; setSource('synthetic'); $('original').hidden = false; }
    view.show(r, { play: !m.quiet, extra: m.expected || m.actual ? { expected: m.expected, actual: m.actual } : null });
    if (r.error && !r.steps.length) code.setError(r.error.line, true);
    if (r.steps.length) tell('rendered', { steps: r.steps.length });
    tell('state', { state: r.error && !r.cancelled ? 'error' : 'idle', info: r.error ? r.error.type : `${r.steps.length} steps` });
    self.__viz = { result: r, view, runner };
  }

  $('run').addEventListener('click', () => tell('rerun', { input: $('input').value })); $('refresh').addEventListener('click', () => { const s = last && last.input && last.input.source; if (s === 'leetcode' || !s) tell('original'); else tell('rerun', { input: $('input').value }); });
  $('input').addEventListener('input', () => setSource('custom')); $('input').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('run').click(); });
  $('original').addEventListener('click', () => tell('original')); $('generate').addEventListener('click', () => tell('generate'));
  $('jump').addEventListener('click', () => tell('failed', { index: $('failCase').hidden ? null : +$('failCase').value }));
  $('stop').addEventListener('click', () => runner.cancel()); for (const k of ['side', 'collapse', 'close']) $(k).addEventListener('click', () => tell(k));
  document.addEventListener('keydown', e => view.key(e));

  chrome.runtime.onMessage.addListener((m, sender) => {
    if (sender.id !== chrome.runtime.id || !m || m.to !== 'lcv-panel' || !sender.tab || sender.tab.id !== tab) return;
    if (m.theme) theme(m.theme); if (m.problem) $('problem').textContent = m.problem; if ('failure' in m) showFailure(m.failure);
    if (m.type === 'run') run(m);
    else if (m.type === 'fail'){ last = null; runner.cancel(); $('stop').hidden = true; fail(m.message, m.hint); }
    else if (m.type === 'hidden'){ $('input').value = ''; setSource(null); $('input').focus(); fail('Failing input not shown', `LeetCode reported ${m.status} but does not show the input that failed. Paste it into the input box to replay it.`); }
    else if (m.type === 'stale') $('stale').hidden = !m.stale;
  });
  view.clear('Reading your code…');
  chrome.tabs.getCurrent(t => { if (!t) return; tab = t.id; tell('ready'); });
})();
