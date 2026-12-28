"use strict";
/* ===================== PAGE-WORLD BRIDGE =====================
   Runs in the page's own JavaScript world, the only place where the live editor can be read.
   It answers one question, "what is in the editor?", with text the page already has.
   It never evaluates anything it receives and has no access to extension APIs.
   Requests:  CustomEvent 'lcvisualizer:request'   detail = JSON { id }
   Replies:   CustomEvent 'lcvisualizer:response'  detail = JSON { id, ok, code, language, editor }
   Changes:   CustomEvent 'lcvisualizer:changed'   (the text, the model or its language changed) */
(function(){
  if (window.__lcVisualizerBridge) return;
  Object.defineProperty(window, '__lcVisualizerBridge', { value: true });
  const NOT_CODE = /^(plaintext|text|json|markdown|)$/i, watched = new WeakSet();
  const area = el => { if (!el || !el.isConnected) return 0; const r = el.getBoundingClientRect(); return r.width * r.height; };
  let timer = 0; const changed = () => { clearTimeout(timer); timer = setTimeout(() => document.dispatchEvent(new CustomEvent('lcvisualizer:changed')), 250); };

  // The page can hold several editors (testcase box, read-only submissions). Take the largest writable one with code.
  function fromMonaco(){
    const m = window.monaco && window.monaco.editor; if (!m || typeof m.getEditors !== 'function') return null;
    let best = null, score = 0;
    for (const e of m.getEditors()){
      const model = e.getModel && e.getModel(); if (!model || typeof model.getValue !== 'function') continue;
      const lang = String(model.getLanguageId ? model.getLanguageId() : ''), a = area(e.getDomNode && e.getDomNode()); if (!a || NOT_CODE.test(lang)) continue;
      let ro = false; try { ro = !!e.getRawOptions().readOnly; } catch (err){ /* older editor */ }
      const s = a * (ro ? 0.001 : 1); if (s > score){ score = s; best = { e, model, lang }; }
    }
    if (!best) return null;
    if (!watched.has(best.e)){ watched.add(best.e); for (const f of ['onDidChangeModelContent', 'onDidChangeModel', 'onDidChangeModelLanguage']) if (typeof best.e[f] === 'function') best.e[f](changed); }
    return { code: best.model.getValue(1 /* line ends as \n */), language: best.lang, editor: 'monaco' };
  }
  // LeetCode uses CodeMirror 6 on small screens.
  function fromCodeMirror(){
    let best = null, score = 0;
    for (const el of document.querySelectorAll('.cm-content')){
      const v = (el.cmView && el.cmView.view) || (el.cmTile && el.cmTile.view); if (!v || !v.state || el.closest('[data-e2e-locator^="console"]')) continue;
      const a = area(el); if (a > score){ score = a; best = v; }
    }
    return best ? { code: best.state.doc.toString(), language: '', editor: 'codemirror' } : null;
  }
  document.addEventListener('lcvisualizer:request', ev => {
    let id; try { id = JSON.parse(ev.detail).id; } catch (e){ return; }
    if (typeof id !== 'string' || id.length > 64) return;
    let r = null, why = 'no editor found'; try { r = fromMonaco() || fromCodeMirror(); } catch (e){ why = String(e && e.message); }
    document.dispatchEvent(new CustomEvent('lcvisualizer:response', { detail: JSON.stringify(r ? Object.assign({ id, ok: true }, r) : { id, ok: false, why }) }));
  });
})();
