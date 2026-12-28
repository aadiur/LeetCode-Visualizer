"use strict";
(function(){
/* ===================== console.log FORMATTING =====================
   Prints runtime values the way Node's util.inspect does (default options). */
const req = (f, g) => typeof require !== 'undefined' ? require(f) : self[g];
const { PyList, PyDict, PySet, PyObject } = req('./runtime.js', 'PyRuntime');
const { HOLE } = req('./clike-runtime.js', 'CLikeRuntime');
const { Fn, NativeFn, CClass } = req('./clike-exec.js', 'CLikeExec');
const BREAK = 80, COMPACT = 3, MAX_ITEMS = 100;

function quote(s){
  const q = !s.includes("'") ? "'" : !s.includes('"') ? '"' : !s.includes('`') && !s.includes('${') ? '`' : "'";
  return q + s.replace(/[\x00-\x1f\\]/g, c => ({ '\n': '\\n', '\t': '\\t', '\r': '\\r', '\b': '\\b', '\f': '\\f', '\v': '\\v', '\\': '\\\\' }[c] || '\\x' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))).split(q === "'" ? "'" : '\0').join(q === "'" ? "\\'" : '\0') + q;
}
function scalar(v){ return typeof v === 'string' ? quote(v) : typeof v === 'bigint' ? v + 'n' : Object.is(v, -0) ? '-0' : String(v); }
function keyText(k){ return /^[A-Za-z_$][\w$]*$/.test(k) ? k : quote(k); }

function inspect(v, eng){
  const ctx = { indent: 0, depth: 0, seen: [] };
  return value(v, 0);

  function value(v, level){
    if (v === null || typeof v !== 'object' && typeof v !== 'function') return scalar(v);
    if (v === HOLE) return 'undefined';
    if (v instanceof CClass) return `[class ${v.name || '(anonymous)'}${v.base ? ` extends ${v.base.name}` : ''}]`;
    if (v instanceof Fn || v instanceof NativeFn) return v.name && v.name !== '(anonymous)' ? `[Function: ${v.name}]` : '[Function (anonymous)]';
    if (v instanceof RegExp) return String(v);
    if (ctx.seen.includes(v)) return '[Circular *1]';
    if (v.isError) return errorText(v);
    const cls = v instanceof PyList ? (v.ta || 'Array') : v instanceof PySet ? 'Set' : v instanceof PyDict ? (v.isMap ? 'Map' : 'Object') : v instanceof PyObject ? v.klass.name : v.constructor.name;
    if (level > 2) return `[${cls}]`;
    ctx.depth = level; ctx.seen.push(v);
    const out = []; let open = '{', close = '}', array = false, base = '';
    if (v instanceof PyList){
      array = true; open = '['; close = ']'; if (v.ta) base = `${v.ta}(${v.items.length})`;
      const n = v.items.length; let holes = 0, shown = 0;
      const flush = () => { if (holes){ out.push(`<${holes} empty item${holes > 1 ? 's' : ''}>`); holes = 0; shown++; } };
      let i = 0;
      for (; i < n && shown < MAX_ITEMS; i++){ const x = v.items[i].value; if (x === HOLE){ holes++; continue; } flush(); if (shown < MAX_ITEMS){ out.push(nested(x, level)); shown++; } }
      flush();
      if (i < n) out.push(`... ${n - i} more item${n - i > 1 ? 's' : ''}`);
      if (v.props) for (const [k, x] of v.props) out.push(`${keyText(k)}: ${nested(x, level)}`);
    } else if (v instanceof PySet){ base = `Set(${v.items.length})`; for (const it of v.items) out.push(nested(it.value, level)); }
    else if (v instanceof PyDict && v.isMap){ base = `Map(${v.entries.length})`; for (const e of v.entries) out.push(`${nested(e.key, level)} => ${nested(e.value, level)}`); }
    else {
      const ents = v instanceof PyDict ? v.entries.map(e => [e.key, e.value]) : [...v.attrs];
      if (v instanceof PyObject && !v.klass.plain) base = v.klass.name;
      if (v.nullProto) base = '[Object: null prototype]';
      for (const [k, x] of ents) out.push(`${keyText(String(k))}: ${nested(x, level)}`);
    }
    ctx.seen.pop();
    if (!out.length) return (base ? base + ' ' : '') + open + close;
    return assemble(out, base, open, close, array, level, v);
  }
  function nested(x, level){ ctx.indent += 2; const s = value(x, level + 1); ctx.indent -= 2; return s; }
  function errorText(v){ const m = v.attrs.get('message'), n = v.attrs.has('name') ? v.attrs.get('name') : v.klass.name; return `${n}${m === undefined || m === '' ? '' : ': ' + m}\n    at <anonymous>`; }
  function assemble(output, base, open, close, array, level, v){
    const entries = output.length;
    if (array && entries > 6) output = group(output, v);
    if (ctx.depth - level < COMPACT && entries === output.length){
      const start = output.length + ctx.indent + open.length + base.length + 10;
      let total = output.length + start;
      if (total + output.length <= BREAK){
        for (const s of output) total += s.length;
        if (total <= BREAK){ const j = output.join(', '); if (!j.includes('\n')) return `${base ? base + ' ' : ''}${open} ${j} ${close}`; }
      }
    }
    const ind = '\n' + ' '.repeat(ctx.indent);
    return `${base ? base + ' ' : ''}${open}${ind}  ${output.join(`,${ind}  `)}${ind}${close}`;
  }
  function group(output, v){
    const extra = v.items.length > MAX_ITEMS ? 1 : 0, n = output.length - extra, len = [];
    let total = 0, max = 0;
    for (let i = 0; i < n; i++){ len.push(output[i].length); total += len[i] + 2; if (len[i] > max) max = len[i]; }
    const actual = max + 2;
    if (!(actual * 3 + ctx.indent < BREAK && (total / actual > 5 || max <= 6))) return output;
    const bias = Math.sqrt(actual - total / output.length), biased = Math.max(actual - 3 - bias, 1);
    const cols = Math.min(Math.round(Math.sqrt(2.5 * biased * n) / biased), Math.floor((BREAK - ctx.indent) / actual), COMPACT * 4, 15);
    if (cols <= 1) return output;
    const widths = [];
    for (let i = 0; i < cols; i++){ let w = 0; for (let j = i; j < n; j += cols) if (len[j] > w) w = len[j]; widths.push(w + 2); }
    const nums = v.items.every(it => typeof it.value === 'number' || typeof it.value === 'bigint');
    const out = [];
    for (let i = 0; i < n; i += cols){
      const end = Math.min(i + cols, n); let s = '', j = i;
      for (; j < end - 1; j++) s += nums ? `${output[j]}, `.padStart(widths[j - i]) : `${output[j]}, `.padEnd(widths[j - i]);
      s += nums ? output[j].padStart(widths[j - i] - 2) : output[j];
      out.push(s);
    }
    if (extra) out.push(output[n]);
    return out;
  }
}
// console.log(...args)
function formatLog(args, eng){
  const out = []; let i = 0;
  if (typeof args[0] === 'string'){
    i = 1; let s = args[0];
    if (args.length > 1) s = s.replace(/%([sdifjoO%])/g, (m, c) => { if (c === '%') return '%'; if (i >= args.length) return m; const v = args[i++]; return c === 's' ? (typeof v === 'string' ? v : inspect(v, eng)) : c === 'd' ? String(typeof v === 'object' ? NaN : Number(v)) : c === 'i' ? String(parseInt(v)) : c === 'f' ? String(parseFloat(v)) : inspect(v, eng); });
    out.push(s);
  }
  for (; i < args.length; i++) out.push(typeof args[i] === 'string' ? args[i] : inspect(args[i], eng));
  return out.join(' ');
}
const exportObj = { inspect, formatLog, quote };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.JsInspect = exportObj;
})();
