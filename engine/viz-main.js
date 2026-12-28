"use strict";
(function(){
/* ===================== STANDALONE PAGE ===================== */
const E = self.PyEngine, EX = self.VizExamples, $ = id => document.getElementById(id);
const store = { get(k){ try { return localStorage.getItem(k); } catch (e){ return null; } }, set(k, v){ try { localStorage.setItem(k, v); } catch (e){ /* private mode */ } } };
const editor = self.VizEditor.createEditor($('editor'), { label: 'Your code', onChange: () => { $('example').value = ''; save(); } });
const view = self.VizView.createView($('view'), { onLine: (l, bad) => { editor.setError(bad ? l : null, true); editor.setLine(bad ? null : l, true); } });
// The worker is built from the engine code already in this page, so the single file works offline.
let blobUrl = null;
const runner = self.VizRunner.createRunner(() => { if (!blobUrl) blobUrl = URL.createObjectURL(new Blob([$('engine').textContent], { type: 'text/javascript' })); return new Worker(blobUrl); });
let lang = 'python', source = 'custom';

for (const l of Object.values(E.LANGS)) $('lang').append(new Option(l.label, l.id));
$('example').append(new Option('Your own code', '')); for (const e of EX) $('example').append(new Option(e.title, e.id));

function save(){ store.set('viz-code-' + lang, editor.getText()); store.set('viz-input-' + lang, $('input').value); store.set('viz-lang', lang); }
function setSource(s){ source = s; const t = $('inputSrc'); t.hidden = !s || s === 'program'; t.textContent = E.INPUT_LABELS[s] || ''; t.className = 'src-tag is-' + s; }
function setLang(l){ lang = E.LANGS[l] ? l : 'python'; $('lang').value = lang; editor.setLang(lang); }
function loadExample(id){ const e = EX.find(x => x.id === id); if (!e) return false; $('example').value = id; editor.setText(e.code[lang]); $('input').value = e.input; setSource('custom'); $('inputSrc').hidden = true; save(); return true; }

async function run(play = true){
  const text = $('input').value, given = text.trim() !== '' && source !== 'synthetic';
  $('stop').hidden = false; $('run').disabled = true; $('run').textContent = 'Running…'; view.clear('Running…');
  const r = await runner.run({ language: lang, code: editor.getText(), input: given ? { text, source: 'custom' } : null });
  $('stop').hidden = true; $('run').disabled = false; $('run').textContent = 'Visualize';
  if (r.input && r.input.source === 'synthetic'){ $('input').value = r.input.text; setSource('synthetic'); } else setSource(given ? 'custom' : 'program');
  view.show(r, { play }); editor.setError(r.error && !r.steps.length ? r.error.line : null, true);
  window.__viz = { result: r, view, runner, editor };
}
$('run').addEventListener('click', () => run()); $('stop').addEventListener('click', () => runner.cancel());
$('input').addEventListener('input', () => { setSource('custom'); $('inputSrc').hidden = true; save(); });
$('lang').addEventListener('change', e => { const ex = $('example').value; setLang(e.target.value); if (!loadExample(ex)){ editor.setText(store.get('viz-code-' + lang) || ''); $('input').value = store.get('viz-input-' + lang) || ''; } save(); run(false); });
$('example').addEventListener('change', e => { if (loadExample(e.target.value)) run(); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); if (!$('run').disabled) run(); return; } view.key(e); });
const themed = () => { $('theme').textContent = document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode'; };
$('theme').addEventListener('click', () => { const d = document.documentElement.dataset; d.theme = d.theme === 'dark' ? 'light' : 'dark'; store.set('viz-theme', d.theme); themed(); }); themed();
if (location.protocol === 'chrome-extension:') $('brand').removeAttribute('href'); // the landing page is not part of the extension

// #lang=cpp&example=islands opens that example; otherwise continue where the user left off.
const q = new URLSearchParams(location.hash.slice(1)), saved = store.get('viz-lang');
setLang(E.languageId(q.get('lang') || saved || 'python'));
if (!loadExample(q.get('example'))){ const c = q.get('lang') ? null : store.get('viz-code-' + lang), known = c && EX.find(e => e.code[lang] === c); if (c && !known){ editor.setText(c); $('input').value = store.get('viz-input-' + lang) || ''; $('example').value = ''; } else loadExample(known ? known.id : 'islands'); }
run(!!q.get('example') || !saved);
})();
