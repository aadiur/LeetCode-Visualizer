"use strict";
/* The landing page runs the real engine: the demo and every figure are recorded in the visitor's browser. */
(function(){
  const E = self.PyEngine, R = self.PyRenderer, EX = self.VizExamples, $ = id => document.getElementById(id), ex = id => EX.find(e => e.id === id);
  const runner = self.VizRunner.createRunner(location.protocol === 'file:' ? null : () => new Worker('engine/worker.js'));

  /* the demo */
  const code = self.VizEditor.createEditor($('demoCode'), { readOnly: true, label: 'Number of Islands' });
  const view = self.VizView.createView($('demoView'), { showInput: false, onLine: l => code.setLine(l, true) }), demo = ex('islands');
  async function show(lang, play){
    for (const b of $('demoLangs').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
    $('demoOpen').href = `leetcode-visualizer.html#lang=${lang}&example=islands`; code.setLang(lang); code.setText(demo.code[lang]); view.clear('Running…');
    const r = await runner.run({ language: lang, code: demo.code[lang], input: { text: demo.input, source: 'custom' } }); if (r.cancelled) return;
    view.show(r, { play }); const i = r.steps.findIndex(s => s.world.frames.length >= 4 && s.kind === 'CALL'); if (!view.playing && i > 0) view.go(i); // with reduced motion, start somewhere worth looking at
    window.__demo = { result: r, view, runner };
  }
  for (const l of Object.values(E.LANGS)){ const b = R.h('button', '', l.label); b.type = 'button'; b.dataset.lang = l.id; b.addEventListener('click', () => show(l.id, true)); $('demoLangs').insertBefore(b, $('demoOpen')); }
  $('demoView').addEventListener('keydown', e => view.key(e)); show('python', true);

  /* the figures */
  const FIGS = [
    { id: 'reverse', lang: 'java', pick: b => b.kind === 'linked', h: 'Pointers', p: 'A linked list being reversed. Each name shows where that variable points.', at: .55 },
    { id: 'levels', lang: 'cpp', pick: b => b.key === '#tree', h: 'Trees', p: 'A level order traversal. The marker follows the node being visited.', want: b => b.trees[0].kids[1].flags.includes('node') },
    { id: 'path', lang: 'cpp', pick: b => b.kind === 'graph', h: 'Graphs', p: 'A breadth-first search. Visited and waiting nodes are read from your own set and queue.', at: .72 },
    { id: 'kth', lang: 'javascript', pick: b => b.kind === 'heap', h: 'Heaps', p: 'A priority queue, as a tree and as the array underneath.', want: b => b.total === 3 },
    { id: 'parens', lang: 'cpp', pick: b => b.kind === 'stack', h: 'Stacks', p: 'Matching brackets. The list is drawn as a stack because it is used as one.', at: .4 },
  ];
  function figure(f){
    const e = ex(f.id), stage = R.h('div', 'fig-stage'), say = R.h('code', ''), sl = R.h('input', 'scrub'), el = R.h('figure', 'fig', R.h('h3', '', f.h), R.h('p', '', f.p), stage, R.h('div', 'fig-bar', sl, say)); sl.type = 'range'; sl.setAttribute('aria-label', f.h + ': step'); $('figs').append(el);
    return () => {
      const r = E.runSource({ language: f.lang, code: e.code[f.lang], input: { text: e.input } }), words = E.LANGS[f.lang].words, steps = []; let was = '';
      for (const s of r.steps){ const b = R.describe(s, r.meta, { words }).blocks.find(f.pick); if (!b) continue; const sig = JSON.stringify(b); if (sig !== was) steps.push({ b, s }); was = sig; }
      const go = i => { stage.replaceChildren(R.draw(steps[i].b)); say.textContent = steps[i].s.desc; }; const first = f.want ? steps.findIndex(x => f.want(x.b)) : -1; sl.max = steps.length - 1; sl.value = first >= 0 ? first : Math.round((steps.length - 1) * (f.at || .5)); sl.addEventListener('input', () => go(+sl.value)); go(+sl.value);
    };
  }
  // Recorded when they come near the screen.
  const jobs = new Map(), io = new IntersectionObserver(es => { for (const x of es) if (x.isIntersecting){ io.unobserve(x.target); jobs.get(x.target)(); } }, { rootMargin: '400px' });
  for (const f of FIGS){ const job = figure(f), el = $('figs').lastElementChild; jobs.set(el, job); io.observe(el); }
})();
