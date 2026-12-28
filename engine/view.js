"use strict";
(function(){
/* ===================== PLAYER =====================
   Shows a result step by step: playback, structures, variables, call stack, output, step list.
   Used by the standalone page and by the LeetCode panel. */
const E = self.PyEngine, R = self.PyRenderer, { h } = R;
const ICON = {
  first: 'M5 4v12M16 4 8 10l8 6z', prev: 'M14 4 6 10l8 6z', play: 'M6 3.5v13l11-6.5z', pause: 'M6 4h3v12H6zM11 4h3v12h-3z', next: 'M6 4l8 6-8 6z', last: 'M15 4v12M4 4l8 6-8 6z',
};
function icon(n){ const e = R.svg('svg', { viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': 'true' }); e.append(R.svg('path', { d: ICON[n], fill: 'currentColor', stroke: 'currentColor', 'stroke-width': 1.4, 'stroke-linejoin': 'round' })); return e; }
const KINDS = { START: 'start', END: 'end', ASSIGN: 'assign', DECLARE: 'declare', IF_CHECK: 'if', LOOP_START: 'loop', LOOP_CHECK: 'loop test', LOOP_ITER: 'next item', PUSH: 'add', POP: 'remove', UPDATE: 'update', SORT: 'reorder', CALL: 'call', RETURN: 'return', BREAK: 'break', CONTINUE: 'continue', EXPR: 'run', ERROR: 'error' };
const TONE = { CALL: 'call', RETURN: 'call', IF_CHECK: 'test', LOOP_CHECK: 'test', LOOP_START: 'test', LOOP_ITER: 'test', ERROR: 'error' };
const ROW = 26;

function createView(root, { onLine = () => {}, onStep = null, showInput = true } = {}){
  root.classList.add('viz');
  const btn = (name, label, fn) => { const b = h('button', 'icon-btn', icon(name)); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };
  const bFirst = btn('first', 'Restart (Home)', () => go(0)), bPrev = btn('prev', 'Previous step (←)', () => go(at - 1)), bPlay = btn('play', 'Play (Space)', toggle), bNext = btn('next', 'Next step (→)', () => go(at + 1)), bLast = btn('last', 'Last step (End)', () => go(Infinity)); bPlay.classList.add('is-main');
  const scrub = h('input', 'scrub'); scrub.type = 'range'; scrub.min = 0; scrub.max = 0; scrub.value = 0; scrub.setAttribute('aria-label', 'Step');
  const depth = R.svg('svg', { class: 'depth', preserveAspectRatio: 'none', 'aria-hidden': 'true' }), track = h('div', 'track', depth, scrub), count = h('output', 'count', '');
  const speed = h('select', 'speed'); speed.setAttribute('aria-label', 'Playback speed'); for (const [v, t] of [[1200, '0.5×'], [600, '1×'], [300, '2×'], [120, '5×'], [40, '15×']]){ const o = h('option', '', t); o.value = v; speed.append(o); } speed.value = 600;
  const bar = h('div', 'bar', h('div', 'bar-btns', bFirst, bPrev, bPlay, bNext, bLast), track, count, speed);
  const alert = h('div', 'alert'); alert.hidden = true; alert.setAttribute('role', 'alert');
  const facts = h('dl', 'facts'); facts.hidden = true;
  const say = h('p', 'say'), stage = h('div', 'stage'), vars = h('div', 'vars'), stack = h('ol', 'stack-list'), varsBox = h('section', 'side-sec', h('h2', '', 'Variables'), vars), stackBox = h('section', 'side-sec', h('h2', '', 'Call stack'), stack);
  const out = h('pre', 'out'), list = h('div', 'steps'), inner = h('div', 'steps-in'); list.append(inner); list.tabIndex = 0; list.setAttribute('aria-label', 'All steps');
  const tabOut = h('button', 'tab', 'Output'), tabSteps = h('button', 'tab', 'All steps'); let tab = 'out';
  for (const [t, k] of [[tabOut, 'out'], [tabSteps, 'steps']]){ t.type = 'button'; t.addEventListener('click', () => { tab = k; tabs(); }); }
  const foot = h('section', 'foot', h('div', 'tabs', tabOut, tabSteps), out, list);
  root.append(bar, alert, facts, say, h('div', 'work', h('div', 'main-col', stage), h('aside', 'side', varsBox, stackBox)), foot);

  let res = null, steps = [], at = 0, timer = null, words = {}, drawn = new Map(), order = new Map(), lastSide = '';
  const playing = () => timer !== null;
  function tabs(){ tabOut.setAttribute('aria-pressed', String(tab === 'out')); tabSteps.setAttribute('aria-pressed', String(tab === 'steps')); out.hidden = tab !== 'out'; list.hidden = tab !== 'steps'; if (tab === 'steps') paintList(true); }

  function message(type, text, tone){ alert.hidden = !type; alert.className = 'alert is-' + (tone || 'error'); alert.replaceChildren(h('strong', '', type || ''), ' ', h('span', '', text || '')); }
  function clear(note){
    pause(); res = null; steps = []; at = 0; drawn.clear(); order.clear(); stage.replaceChildren(h('p', 'hint', note || 'Run your code to see it here.')); vars.replaceChildren(); stack.replaceChildren(); say.replaceChildren(); out.textContent = ''; inner.replaceChildren(); inner.style.height = '0'; depth.replaceChildren(); lastSide = '';
    message(null); facts.hidden = true; varsBox.hidden = stackBox.hidden = true; count.textContent = ''; scrub.max = 0; onLine(null); buttons();
  }
  // extra: { expected, actual, platform } from a failed LeetCode test
  function show(result, { play = false, extra = null } = {}){
    clear(' '); R.resetFlags(); res = result; steps = result.steps; words = (E.LANGS[result.language] || {}).words || {};
    if (result.error){ const e = result.error, ln = e.line === null || e.line === undefined ? '' : ` Line ${e.line + 1}${e.column !== undefined ? `, column ${e.column + 1}` : ''}.`; message(e.type, e.message.replace(/ on line \d+$/, '') + (/[.!?]$/.test(e.message) ? '' : '.') + ln + (steps.length > 1 && e.limit ? ' The steps up to that point are below.' : ''), result.limit ? 'limit' : 'error'); }
    paintFacts(extra);
    scrub.max = Math.max(0, steps.length - 1); paintDepth(); inner.style.height = steps.length * ROW + 'px';
    if (!steps.length){ stage.replaceChildren(h('p', 'hint', result.error ? 'No steps were recorded, because the program did not start.' : 'The program ran without executing any statement, so there is nothing to show.')); buttons(); return; }
    if (steps.length <= 2 && !result.error) message('Nothing to step through', 'The code only defines things and no function was called. Add an input, or call your function.', 'limit');
    tabs(); go(0, true);
    if (play && steps.length > 2 && !matchMedia('(prefers-reduced-motion: reduce)').matches) start();
  }
  function paintFacts(extra){
    const rows = [], src = res.input && res.input.source;
    if (showInput && src && src !== 'program') rows.push([E.INPUT_LABELS[src], res.input.text, src === 'synthetic' ? 'warn' : '']);
    if (res.returned !== null && res.returned !== undefined) rows.push([res.entry && res.entry.name && !res.entry.design ? `${res.entry.name}() returned` : 'Result', res.returned, extra && extra.expected ? (same(extra.expected, res.returned) ? 'good' : 'bad') : '']);
    if (extra && extra.expected) rows.push(['Expected', extra.expected]);
    if (extra && extra.actual) rows.push(['LeetCode got', extra.actual]);
    if (extra && extra.expected && !res.error && res.returned !== null) rows.push(['Verdict', same(extra.expected, res.returned) ? 'This run matches the expected output, so the failure LeetCode reported did not happen here.' : 'The failure also happens here.', same(extra.expected, res.returned) ? 'warn' : 'bad']);
    facts.hidden = !rows.length; facts.replaceChildren(...rows.map(([k, v, t]) => h('div', t ? 'is-' + t : '', h('dt', '', k), h('dd', '', v))));
  }
  const same = (a, b) => { const n = s => { s = String(s).replace(/\s+/g, ''); return /^-?\d+\.\d+$/.test(s) ? String(parseFloat(s)) : s; }; return n(a) === n(b); };

  // How deep the calls go over the whole run, drawn behind the slider.
  function paintDepth(){
    const n = steps.length, max = Math.max(1, ...steps.map(s => s.depth || 0)); depth.replaceChildren(); if (n < 2 || max < 2) return;
    depth.setAttribute('viewBox', `0 0 ${n - 1} ${max}`); let d = `M0,${max}`; steps.forEach((s, i) => { d += ` L${i},${max - (s.depth || 0)}`; }); depth.append(R.svg('path', { d: d + ` L${n - 1},${max} Z` }));
  }
  function buttons(){ const n = steps.length; bFirst.disabled = bPrev.disabled = at <= 0; bNext.disabled = bLast.disabled = at >= n - 1; bPlay.disabled = n < 2; scrub.disabled = n < 2; const p = playing(); bPlay.replaceChildren(icon(p ? 'pause' : 'play')); bPlay.title = p ? 'Pause (Space)' : 'Play (Space)'; bPlay.setAttribute('aria-label', bPlay.title); }

  function go(i, force){
    if (!steps.length) return; i = Math.max(0, Math.min(steps.length - 1, i)); if (i === at && !force) return; const near = Math.abs(i - at) <= 1; at = i;
    const st = steps[i];
    try { paint(st, near); }
    catch (e){ pause(); console.error('[LCVisualizer] drawing failed at step', i, e); message('Drawing error', `Step ${i + 1} could not be drawn: ${e.message}.`); }
    scrub.value = i; count.textContent = `${i + 1} / ${steps.length}`; scrub.setAttribute('aria-valuetext', `Step ${i + 1} of ${steps.length}: ${st.desc}`);
    say.replaceChildren(h('span', 'tag t-' + (TONE[st.kind] || 'plain'), KINDS[st.kind] || 'line'), st.kind === 'START' || st.kind === 'END' ? '' : h('span', 'ln', 'line ' + (st.line + 1)), h('code', '', st.desc));
    const o = st.output.join('\n'); if (out.textContent !== o){ out.textContent = o; out.scrollTop = out.scrollHeight; } out.classList.toggle('is-empty', !o);
    onLine(st.kind === 'START' || st.kind === 'END' ? null : st.line, st.kind === 'ERROR'); if (tab === 'steps') paintList(true); buttons(); if (onStep) onStep(i, st);
  }
  function paint(st, near){
    const d = R.describe(st, res.meta, { words }), ms = playing() ? Math.min(260, +speed.value * .6) : 220;
    for (const b of d.blocks) if (!order.has(b.key)) order.set(b.key, order.size);
    d.blocks.sort((a, b) => order.get(a.key) - order.get(b.key));
    const next = new Map(); let prev = null;
    if (!d.blocks.length) stage.replaceChildren(h('p', 'hint', d.scalars.length ? 'Only simple variables so far.' : 'Nothing has been created yet.'));
    else for (const n of [...stage.children]) if (n.classList.contains('hint')) n.remove();
    for (const b of d.blocks){ // only blocks whose description changed are redrawn
      const sig = JSON.stringify(b), old = drawn.get(b.key); let el;
      if (old && old.sig === sig) el = old.el;
      else { const was = old && near ? R.flipCapture(old.el) : new Map(), sl = old ? [...old.el.querySelectorAll('.block-body')].map(x => x.scrollLeft)[0] : 0; el = R.draw(b); if (old) old.el.replaceWith(el); else if (prev) prev.after(el); else stage.prepend(el); if (sl) el.querySelector('.block-body').scrollLeft = sl; keepInSight(el); R.flipApply(el, was, ms); }
      if (prev ? prev.nextSibling !== el : stage.firstChild !== el) prev ? prev.after(el) : stage.prepend(el);
      next.set(b.key, { sig, el }); prev = el;
    }
    for (const [k, v] of drawn) if (!next.has(k)) v.el.remove(); drawn = next;
    const side = JSON.stringify([d.scalars, d.stack, d.hiddenFrames]); if (side === lastSide) return; lastSide = side;
    varsBox.hidden = !d.scalars.length; vars.replaceChildren(...d.scalars.map(v => h('div', 'var' + (v.m ? ' m-' + v.m : ''), h('span', 'var-k', v.name), h('span', 'var-v k-' + v.k, v.t))));
    stackBox.hidden = !d.stack.length; stackBox.firstChild.textContent = d.depth > 1 ? `Call stack, ${d.depth} deep` : 'Call stack';
    stack.replaceChildren(...d.stack.map(f => h('li', f.active ? 'is-active' : '', h('div', 'fr', h('span', 'fr-n', f.name), h('span', 'fr-l', f.line === null || f.line === undefined ? '' : 'line ' + (f.line + 1))), f.vars.length ? h('div', 'fr-v', ...f.vars.map(v => h('span', v.m ? 'm-' + v.m : '', h('b', '', v.name), ' ' + v.t))) : null, f.ret ? h('div', 'fr-r', f.ret) : null)), ...(d.hiddenFrames ? [h('li', 'is-more', `${d.hiddenFrames} more calls below`)] : []));
  }
  function keepInSight(el){ const box = el.querySelector('.block-body'), hot = el.querySelector('.is-active, .m-write, .is-at, .m-read'); if (!box || !hot || box.scrollWidth <= box.clientWidth) return; const b = box.getBoundingClientRect(), c = hot.getBoundingClientRect(); if (c.left < b.left + 30 || c.right > b.right - 30) box.scrollLeft += c.left - b.left - b.width / 2; }

  // Only the rows on screen exist, so ten thousand steps cost nothing.
  function paintList(follow){
    if (list.hidden) return; if (follow){ const y = at * ROW; if (y < list.scrollTop || y > list.scrollTop + list.clientHeight - ROW) list.scrollTop = y - list.clientHeight / 2; }
    const a = Math.max(0, Math.floor(list.scrollTop / ROW) - 4), b = Math.min(steps.length, a + Math.ceil(list.clientHeight / ROW) + 9);
    inner.replaceChildren(...steps.slice(a, b).map((s, k) => { const i = a + k, r = h('button', 'step' + (i === at ? ' is-now' : ''), h('span', 'step-i', String(i + 1)), h('span', 'tag t-' + (TONE[s.kind] || 'plain'), KINDS[s.kind] || 'line'), h('span', 'step-t', s.desc)); r.type = 'button'; r.tabIndex = -1; r.style.top = i * ROW + 'px'; r.style.paddingLeft = 8 + Math.min(10, Math.max(0, (s.depth || 1) - 1)) * 10 + 'px'; r.addEventListener('click', () => { pause(); go(i); }); return r; }));
  }
  list.addEventListener('scroll', () => paintList(false));

  function tick(){ if (at >= steps.length - 1){ pause(); return; } go(at + 1); if (timer !== null) timer = setTimeout(tick, +speed.value); }
  function start(){ if (steps.length < 2) return; if (at >= steps.length - 1) go(0); clearTimeout(timer); timer = setTimeout(tick, +speed.value); buttons(); }
  function pause(){ clearTimeout(timer); timer = null; buttons(); }
  function toggle(){ playing() ? pause() : start(); }
  scrub.addEventListener('input', () => { pause(); go(+scrub.value); });
  function key(e){ // returns true when handled
    if (e.ctrlKey || e.metaKey || e.altKey || !steps.length) return false; const t = e.target, tag = t && t.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && t !== scrub) || (t && t.isContentEditable)) return false;
    if (e.key === ' ' && tag === 'BUTTON') return false;
    const f = { ArrowRight: () => { pause(); go(at + 1); }, ArrowLeft: () => { pause(); go(at - 1); }, ' ': toggle, Home: () => { pause(); go(0); }, End: () => { pause(); go(Infinity); } }[e.key]; if (!f) return false; e.preventDefault(); f(); return true;
  }
  for (const b of [bFirst, bPrev, bNext, bLast]) b.addEventListener('click', pause);
  clear(); tabs();
  return { show, clear, go, start, pause, toggle, key, message, get index(){ return at; }, get result(){ return res; }, get playing(){ return playing(); } };
}
self.VizView = { createView };
})();
