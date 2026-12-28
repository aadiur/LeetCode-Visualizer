"use strict";
(function(){
/* ===================== CODE VIEW =====================
   A plain textarea over a highlighted copy of its text, with line numbers and a marker on the
   line being executed. readOnly turns it into a listing (used by the LeetCode panel). */
const KW = {
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return self True try while with yield',
  cpp: 'auto bool break case catch char class const constexpr continue default delete do double else enum explicit false float for friend if inline int long namespace new nullptr operator override private protected public return short signed sizeof static string struct switch template this throw true try typedef typename unsigned using vector virtual void while',
  java: 'abstract boolean break byte case catch char class continue default do double else enum extends false final finally float for if implements import instanceof int interface long new null package private protected public record return short static super switch this throw throws true try var void while yield String',
  javascript: 'async await break case catch class const continue default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield',
};
const RES = {};
function regexFor(lang){
  if (RES[lang]) return RES[lang];
  const com = lang === 'python' ? '#[^\\n]*' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)';
  const str = (lang === 'python' ? '"""[\\s\\S]*?(?:"""|$)|\'\'\'[\\s\\S]*?(?:\'\'\'|$)|' : lang === 'javascript' ? '`(?:\\\\[\\s\\S]|[^`])*`?|' : '') + '"(?:\\\\.|[^"\\\\\\n])*"?|\'(?:\\\\.|[^\'\\\\\\n])*\'?';
  return RES[lang] = new RegExp(`(${com})|(${str})|\\b(${KW[lang].split(' ').join('|')})\\b|\\b(\\d[\\w.]*)\\b|([A-Za-z_]\\w*)(?=\\s*\\()`, 'g');
}
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function highlight(text, lang){
  if (!KW[lang] || text.length > 60000) return esc(text);
  let out = '', at = 0;
  text.replace(regexFor(lang), (m, c, st, k, n, f, i) => { out += esc(text.slice(at, i)) + `<i class="${c !== undefined ? 'c' : st !== undefined ? 's' : k !== undefined ? 'k' : n !== undefined ? 'n' : 'f'}">${esc(m)}</i>`; at = i + m.length; return m; });
  return out + esc(text.slice(at));
}
function createEditor(root, { readOnly = false, onChange = null, label = 'Code' } = {}){
  root.classList.add('code'); if (readOnly) root.classList.add('is-readonly');
  root.innerHTML = '<div class="code-in"><div class="code-gutter" aria-hidden="true"></div><div class="code-text"><div class="code-mark" hidden></div><div class="code-mark is-error" hidden></div><pre aria-hidden="true"></pre></div></div>';
  const [mark, bad] = root.querySelectorAll('.code-mark'), gutter = root.querySelector('.code-gutter'), pre = root.querySelector('pre'), body = root.querySelector('.code-text');
  let lang = 'python', text = '', lines = 0, ta = null, line = null;
  if (readOnly){ pre.removeAttribute('aria-hidden'); root.tabIndex = 0; root.setAttribute('role', 'region'); root.setAttribute('aria-label', label); }
  else {
    ta = document.createElement('textarea'); ta.spellcheck = false; ta.setAttribute('aria-label', label); ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocomplete', 'off'); ta.wrap = 'off'; body.append(ta);
    ta.addEventListener('input', () => { text = ta.value; paint(); setError(null); setLine(null); if (onChange) onChange(text); });
    ta.addEventListener('keydown', e => {
      const a = ta.selectionStart, b = ta.selectionEnd, insert = s => { if (!document.execCommand('insertText', false, s)){ ta.setRangeText(s, ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); } };
      if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey && !ta.dataset.escape){
        e.preventDefault(); const from = text.lastIndexOf('\n', a - 1) + 1;
        if (a === b && !e.shiftKey) insert('    ');
        else { const seg = text.slice(from, b), out = e.shiftKey ? seg.replace(/^ {1,4}/gm, '') : seg.replace(/^/gm, '    '); ta.setSelectionRange(from, b); insert(out); ta.setSelectionRange(a === b ? Math.max(from, a - (seg.length - out.length)) : from, from + out.length); if (a === b) ta.setSelectionRange(ta.selectionStart, ta.selectionStart); }
      } else if (e.key === 'Enter' && a === b && !e.ctrlKey && !e.metaKey){
        e.preventDefault(); const cur = text.slice(text.lastIndexOf('\n', a - 1) + 1, a), ind = /^\s*/.exec(cur)[0]; insert('\n' + ind + (/[:{([]\s*$/.test(cur) ? '    ' : ''));
      }
      ta.dataset.escape = e.key === 'Escape' ? '1' : ''; // Escape, then Tab: leaves the editor by keyboard
    });
  }
  function paint(){
    pre.innerHTML = highlight(text, lang) + '\n'; const n = text.split('\n').length;
    if (n !== lines){ lines = n; gutter.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); }
  }
  const LH = () => parseFloat(getComputedStyle(pre).lineHeight) || 20, PAD = () => parseFloat(getComputedStyle(pre).paddingTop) || 0;
  function place(el, i){ el.hidden = i === null || i === undefined || i >= lines; if (!el.hidden) el.style.transform = `translateY(${PAD() + i * LH()}px)`; }
  function reveal(i){ const top = PAD() + i * LH(), v = root.clientHeight; if (top < root.scrollTop + LH() || top > root.scrollTop + v - 2.5 * LH()) root.scrollTop = Math.max(0, top - v / 2.5); }
  function setLine(i, follow){ line = i; place(mark, i); if (i !== null && follow) reveal(i); }
  function setError(i, follow){ place(bad, i); if (i !== null && i !== undefined && follow) reveal(i); }
  return { setText(t){ text = t; if (ta) ta.value = t; paint(); setLine(null); setError(null); }, getText: () => text, setLang(l){ lang = l; paint(); }, setLine, setError, focus(){ (ta || root).focus(); }, get line(){ return line; } };
}
const exportObj = { createEditor, highlight };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.VizEditor = exportObj;
})();
