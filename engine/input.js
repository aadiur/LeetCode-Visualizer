"use strict";
(function(){
/* ===================== TESTCASE INPUT =====================
   Turns testcase text into runtime arguments, and results back into text.
   Text is LeetCode's own format: one JSON value per parameter, in order, usually one per
   line. "nums = [2,7], target = 9" also works. Language modules supply a small `mk`
   adapter; everything about nodes, cycles and design problems is shared here.

   Type descriptor: { k: 'int'|'long'|'double'|'bool'|'str'|'char'|'list'|'tree'|'linked'|'node'|'void'|'any', of? } */
const RT = typeof require !== 'undefined' ? require('./runtime.js') : self.PyRuntime;
const { PyList, PyDict, PySet, PyObject, PyTuple, PyClass, NativeFunction } = RT;

class InputError extends Error { constructor(m){ super(m); this.name = 'InputError'; } }
class Float { constructor(v){ this.v = v; } } // a number written with a decimal point or exponent

function parseValues(text){
  let i = 0;
  const n = text.length, names = [], values = [];
  const where = () => { const pre = text.slice(0, i), l = pre.split('\n'); return `line ${l.length}, column ${l[l.length-1].length + 1}`; };
  const fail = m => { throw new InputError(`Could not read the input: ${m} at ${where()}.`); };
  const ws = extra => { while (i < n && (/\s/.test(text[i]) || (extra && text[i] === ','))) i++; };
  function string(q){
    let s = ''; i++;
    while (i < n && text[i] !== q){
      if (text[i] === '\n') fail('unterminated string');
      if (text[i] === '\\'){
        const c = text[++i];
        if (c === 'u'){ const h = text.slice(i+1, i+5); if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('bad \\u escape'); s += String.fromCharCode(parseInt(h, 16)); i += 5; continue; }
        const m = { n:'\n', t:'\t', r:'\r', b:'\b', f:'\f', '0':'\0' }[c];
        s += m !== undefined ? m : c; i++; continue;
      }
      s += text[i++];
    }
    if (i >= n) fail('unterminated string');
    i++;
    return s;
  }
  function value(){
    ws();
    if (i >= n) fail('a value is missing');
    const c = text[i];
    if (c === '['){
      const out = []; i++; ws();
      if (text[i] === ']'){ i++; return out; }
      for (;;){
        out.push(value()); ws();
        if (text[i] === ','){ i++; ws(); if (text[i] === ']'){ i++; return out; } continue; }
        if (text[i] === ']'){ i++; return out; }
        fail(i >= n ? "missing ']'" : `unexpected '${text[i]}'`);
      }
    }
    if (c === '"' || c === "'") return string(c);
    const num = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
    if (num){
      i += num[0].length;
      if (/[.eE]/.test(num[0])) return new Float(parseFloat(num[0]));
      const x = Number(num[0]); return Number.isSafeInteger(x) ? x : BigInt(num[0].replace('+', ''));
    }
    const w = /^[A-Za-z_]+/.exec(text.slice(i, i + 40));
    if (w){
      const v = { true: true, True: true, false: false, False: false, null: null, None: null, nullptr: null, NULL: null }[w[0]];
      if (v !== undefined){ i += w[0].length; return v; }
      fail(`unexpected '${w[0]}' (put strings in double quotes)`);
    }
    fail(`unexpected '${c}'`);
  }
  for (ws(true); i < n; ws(true)){
    const nm = /^([A-Za-z_]\w*)\s*[=:]\s*/.exec(text.slice(i, i + 200));
    if (nm && !/^(true|false|null|none)$/i.test(nm[1])){ i += nm[0].length; names.push(nm[1]); } else names.push(null);
    values.push(value());
  }
  return { names, values };
}

/* ---------- building arguments ---------- */
const NODE_FIELDS = {
  graph: ['val', 'neighbors'], nary: ['val', 'children'], random: ['val', 'next', 'random'],
  connect: ['val', 'left', 'right', 'next'], tree: ['val', 'left', 'right'], linked: ['val', 'next'],
};
// LeetCode's `Node` differs per problem. The declaration (often only in a comment) tells which.
function nodeVariety(code){
  const m = /\b(?:class|struct)\s+(?:_)?Node\b([\s\S]{0,900})/.exec(code) || /function\s+_?Node\s*\(([\s\S]{0,400})/.exec(code);
  const s = m ? m[1] : code;
  if (/\bneighbors\b/.test(s)) return 'graph';
  if (/\bchildren\b/.test(s)) return 'nary';
  if (/\brandom\b/.test(s)) return 'random';
  if (/\bleft\b/.test(s)) return /\bnext\b/.test(s) ? 'connect' : 'tree';
  return 'linked';
}
function nodeClass(name, fields){
  const k = new PyClass(name, [], new Map());
  k.fields = fields;
  k.methods.set('__init__', new NativeFunction('__init__', (a, kw) => {
    fields.forEach((f, i) => { const v = i + 1 < a.length ? a[i + 1] : kw && kw[f]; a[0].attrs.set(f, v !== undefined ? v : f === 'val' ? 0 : f === 'neighbors' || f === 'children' ? new PyList([]) : null); });
    return null;
  }));
  return k;
}

// mk: { scalar(value, type), list(values, type), classOf('TreeNode'|'ListNode'|'Node'), ptr(obj) }
function makeBuilder(mk, code){
  const wrap = mk.ptr || (o => o);
  const node = (klass, attrs) => { const o = new PyObject(klass); for (const k in attrs) o.attrs.set(k, attrs[k]); return o; };
  const flat = (v, what) => { if (v === null) return []; if (!Array.isArray(v)) throw new InputError(`Expected a list like [1,2,3] for ${what}, got ${show(v)}.`); return v; };
  const scalar = v => mk.scalar(v, { k: 'any' });

  function tree(v, klass, extra){
    const vals = flat(v, 'a binary tree');
    if (!vals.length || vals[0] === null) return null;
    const mkNode = x => node(klass, Object.assign({ val: scalar(x), left: null, right: null }, extra));
    const root = mkNode(vals[0]), q = [root];
    for (let h = 0, i = 1; h < q.length && i < vals.length; h++)
      for (const side of ['left', 'right']){
        if (i >= vals.length) break;
        const x = vals[i++];
        if (x !== null){ const c = mkNode(x); q[h].attrs.set(side, wrap(c)); q.push(c); }
      }
    return root;
  }
  function linked(v, klass, pos){
    const ns = flat(v, 'a linked list').map(x => node(klass, { val: scalar(x), next: null }));
    ns.forEach((n, i) => { if (i + 1 < ns.length) n.attrs.set('next', wrap(ns[i + 1])); });
    if (pos !== undefined && pos >= 0 && ns.length){
      if (pos >= ns.length) throw new InputError(`pos = ${pos} is outside the list.`);
      ns[ns.length - 1].attrs.set('next', wrap(ns[pos]));
    }
    return ns[0] || null;
  }
  function special(v){
    const klass = mk.classOf('Node'), kind = nodeVariety(code);
    if (kind === 'tree') return tree(v, klass);
    if (kind === 'connect') return tree(v, klass, { next: null });
    if (kind === 'linked') return linked(v, klass);
    const rows = flat(v, 'a Node');
    if (!rows.length) return null;
    if (kind === 'graph'){
      const ns = rows.map((_, i) => node(klass, { val: scalar(i + 1), neighbors: null }));
      ns.forEach((n, i) => n.attrs.set('neighbors', mk.list(flat(rows[i], 'neighbors').map(j => { if (!ns[j - 1]) throw new InputError(`Node ${j} does not exist in the adjacency list.`); return wrap(ns[j - 1]); }), { k: 'any' })));
      return ns[0];
    }
    if (kind === 'random'){
      const ns = rows.map(r => node(klass, { val: scalar(r[0]), next: null, random: null }));
      ns.forEach((n, i) => { if (ns[i + 1]) n.attrs.set('next', wrap(ns[i + 1])); if (rows[i][1] !== null) n.attrs.set('random', wrap(ns[rows[i][1]])); });
      return ns[0];
    }
    // N-ary: level order, each group of children closed by null
    const mkN = x => { const o = node(klass, { val: scalar(x) }); o._kids = []; return o; };
    const root = mkN(rows[0]), q = [root]; let h = -1;
    for (let i = 1; i < rows.length; i++){ if (rows[i] === null){ h++; continue; } const c = mkN(rows[i]); q[Math.max(0, h)]._kids.push(c); q.push(c); }
    for (const o of q) o.attrs.set('children', mk.list(o._kids.map(wrap), { k: 'any' }));
    return root;
  }
  function build(type, v, name){
    const t = type || { k: 'any' };
    switch (t.k){
      case 'tree': { const r = tree(v, mk.classOf('TreeNode')); return r && wrap(r); }
      case 'linked': { const r = linked(v, mk.classOf('ListNode')); return r && wrap(r); }
      case 'node': { const r = special(v); return r && wrap(r); }
      case 'list': if (!Array.isArray(v)){ if (v === null) return null; throw new InputError(`${name || 'This parameter'} expects a list, got ${show(v)}.`); } return mk.list(v.map(x => build(t.of, x, name)), t);
      case 'any': if (Array.isArray(v)) return mk.list(v.map(x => build(t.of, x, name)), t); return mk.scalar(v, t);
      default:
        if (Array.isArray(v)) throw new InputError(`${name || 'This parameter'} expects ${WORDS[t.k] || 'a single value'}, got a list.`);
        if (v === null) return null;
        { const isS = typeof v === 'string', isB = typeof v === 'boolean', wantS = t.k === 'str' || t.k === 'char';
          if (wantS !== isS || (t.k === 'bool') !== isB) throw new InputError(`${name || 'This parameter'} expects ${WORDS[t.k]}, got ${show(v)}.`); }
        return mk.scalar(v, t);
    }
  }
  const findInTree = (root, v) => { const q = [root]; for (let h = 0; h < q.length; h++){ const o = unptr(q[h]); if (!o) continue; if (plain(o.attrs.get('val')) == v) return o; q.push(o.attrs.get('left'), o.attrs.get('right')); } return null; };

  // Maps parsed values onto the entry's parameters, including LeetCode's judge-side extras.
  return function args(params, { names, values }){
    const kinds = params.map(p => (p.type || {}).k);
    // Linked List Cycle: head, pos
    if (params.length === 1 && values.length === 2 && kinds[0] === 'linked' && Number.isInteger(values[1])){
      const klass = mk.classOf('ListNode');
      if (names[1] === 'node'){ // Delete Node in a Linked List passes the node itself
        let o = linked(values[0], klass);
        while (o && plain(o.attrs.get('val')) !== values[1]) o = unptr(o.attrs.get('next'));
        if (!o) throw new InputError(`No node with value ${values[1]} in the list.`);
        return [wrap(o)];
      }
      const r = linked(values[0], klass, values[1]); return [r && wrap(r)];
    }
    // Intersection of Two Linked Lists: intersectVal, listA, listB, skipA, skipB
    if (params.length === 2 && values.length === 5 && kinds[0] === 'linked' && kinds[1] === 'linked'){
      const klass = mk.classOf('ListNode'), [iv, A, B, sa, sb] = values;
      const a = linked(A, klass); if (iv === 0 && sa >= A.length) return [wrap(a), wrap(linked(B, klass))];
      let x = a; for (let i = 0; i < sa; i++) x = unptr(x.attrs.get('next'));
      const b = linked(B.slice(0, sb), klass); if (!b) return [wrap(a), wrap(x)];
      let t = b; while (t.attrs.get('next')) t = unptr(t.attrs.get('next')); t.attrs.set('next', wrap(x));
      return [wrap(a), wrap(b)];
    }
    if (values.length !== params.length)
      throw new InputError(`This solution takes ${params.length} input${params.length === 1 ? '' : 's'} (${params.map(p => p.name).join(', ')}), but the testcase has ${values.length}.`);
    // Named values in a different order than the signature
    let vals = values;
    if (names.every(n => n) && new Set(names).size === names.length && params.every(p => names.includes(p.name))) vals = params.map(p => values[names.indexOf(p.name)]);
    const out = [];
    params.forEach((p, i) => {
      const v = vals[i], t0 = out.find((_, j) => kinds[j] === 'tree');
      if (kinds[i] === 'tree' && !Array.isArray(v) && v !== null){ // Lowest Common Ancestor: p and q name nodes of the tree
        const o = t0 && findInTree(t0, v);
        if (!o) throw new InputError(`${p.name} = ${show(v)} is not a node of the tree.`);
        out.push(wrap(o)); return;
      }
      out.push(build(p.type, v, p.name));
    });
    return out;
  };
}
const WORDS = { int: 'a whole number', long: 'a whole number', double: 'a number', bool: 'true or false', str: 'a string', char: 'a single character' };
function show(v){ return v instanceof Float ? String(v.v) : typeof v === 'bigint' ? String(v) : JSON.stringify(v, (k, x) => x instanceof Float ? x.v : typeof x === 'bigint' ? String(x) : x); }
function unptr(v){ return v && v.isPtr ? v.target() : v; }
function plain(v){ return v !== null && typeof v === 'object' && !(v instanceof PyObject) && 'v' in v ? v.v : v; }

/* ---------- generated examples ----------
   Only used when there is no real testcase, and always labelled as generated. */
function synthText(params){
  const lines = [], names = params.map(p => p.name.toLowerCase());
  let nums = null;
  for (const p of params){
    const n = p.name.toLowerCase(), t = p.type || { k: 'any' };
    const elem = t.of || {}, k = t.k;
    let s;
    if (k === 'linked') s = n.endsWith('1') ? '[1,2,4]' : n.endsWith('2') ? '[1,3,4]' : '[1,2,3,4,5]';
    else if (k === 'tree') s = names.indexOf(n) > 0 && /^[pq]$/.test(n) ? (n === 'p' ? '9' : '20') : '[3,9,20,null,null,15,7]';
    else if (k === 'node') s = p.variety === 'graph' ? '[[2,4],[1,3],[2,4],[1,3]]' : p.variety === 'nary' ? '[1,null,3,2,4,null,5,6]' : p.variety === 'random' ? '[[7,null],[13,0],[11,4],[10,2],[1,0]]' : '[1,2,3,4,5]';
    else if (k === 'list' && elem.k === 'linked') s = '[[1,4,5],[1,3,4],[2,6]]';
    else if (k === 'list' && (elem.k === 'list' || elem.k === 'any' && /^(grid|board|matrix)$/.test(n))){
      const e = (elem.of || {}).k;
      s = e === 'char' || e === 'str' ? '[["1","1","0"],["0","1","0"],["0","0","1"]]' : /interval/.test(n) ? '[[1,3],[2,6],[8,10],[15,18]]' : /edge|prereq|connection/.test(n) ? '[[0,1],[1,2],[2,3]]' : n === 'grid' ? '[[1,1,0],[0,1,0],[0,0,1]]' : '[[1,2,3],[4,5,6],[7,8,9]]';
    }
    else if (k === 'list') s = elem.k === 'str' ? '["eat","tea","tan","ate","nat","bat"]' : elem.k === 'char' ? '["h","e","l","l","o"]' : elem.k === 'bool' ? '[true,false,true]' : elem.k === 'double' ? '[1.5,2.0,3.5]' : n === 'piles' ? '[3,6,7,11]' : '[4,2,7,1,9,5,3]';
    else if (k === 'any'){ // unannotated: the name is the only hint
      s = n === 'grid' ? '[["1","1","0"],["0","1","0"],["0","0","1"]]' : /^(matrix|board)$/.test(n) ? '[[1,2,3],[4,5,6],[7,8,9]]' : n === 'intervals' ? '[[1,3],[2,6],[8,10],[15,18]]' : n === 'edges' ? '[[0,1],[1,2],[2,3]]'
        : n === 'piles' ? '[3,6,7,11]' : /^(nums?\d?|arr|array|a|prices|heights?|height|temperatures|cost|coins|stones)$/.test(n) ? '[4,2,7,1,9,5,3]' : /^(words|strs)$/.test(n) ? '["eat","tea","tan","ate"]' : /^(s|t|string|text|word\d?)$/.test(n) ? (n === 's' ? '"()[]{}"' : '"abcab"') : null;
    }
    else if (k === 'str') s = n === 'word1' ? '"horse"' : n === 'word2' ? '"ros"' : n === 't' ? '"abc"' : n === 's' && names.length === 1 ? '"()[]{}"' : '"abcabcbb"';
    else if (k === 'char') s = '"a"';
    else if (k === 'bool') s = 'true';
    else if (k === 'double') s = '2.0';
    if (!s){
      if (n === 'target' && nums) s = String(nums[0] + nums[1]);
      else s = n === 'k' ? '2' : n === 'n' ? '5' : n === 'h' && names.includes('piles') ? '8' : n === 'target' ? '9' : n === 'x' ? '10' : n === 'm' ? '3' : '5';
    }
    if (!nums && /^\[-?\d+(,-?\d+)*\]$/.test(s)) nums = JSON.parse(s);
    lines.push(s);
  }
  return lines.join('\n');
}

/* ---------- results as LeetCode prints them ---------- */
function formatResult(v, fmtScalar, depth = 0){
  v = unptr(v);
  if (v === null || v === undefined) return 'null';
  if (depth > 60) return '…';
  const rec = x => formatResult(x, fmtScalar, depth + 1);
  if (v instanceof PyList) return '[' + v.items.map(it => rec(it.value)).join(',') + ']';
  if (v instanceof PyTuple) return '[' + v.values.map(rec).join(',') + ']';
  if (v instanceof PySet) return '[' + v.items.map(it => rec(it.value)).join(',') + ']';
  if (v instanceof PyDict) return '{' + v.entries.map(e => rec(e.key) + ':' + rec(e.value)).join(',') + '}';
  if (v instanceof PyObject){
    const a = v.attrs, val = o => rec(o.attrs.get('val') !== undefined ? o.attrs.get('val') : o.attrs.values().next().value);
    if (a.has('left') && a.has('right')){
      const out = [], q = [v], seen = new Set();
      for (let h = 0; h < q.length && out.length < 5000; h++){
        const o = q[h];
        if (!o){ out.push('null'); continue; }
        if (seen.has(o)) return '[…tree contains a cycle or shared node]';
        seen.add(o); out.push(val(o)); q.push(unptr(o.attrs.get('left')), unptr(o.attrs.get('right')));
      }
      while (out[out.length - 1] === 'null') out.pop();
      return '[' + out.join(',') + ']';
    }
    if (a.has('neighbors')){
      const id = new Map([[v, 1]]), q = [v];
      const nb = o => { const l = unptr(o.attrs.get('neighbors')); return l ? l.items.map(it => unptr(it.value)) : []; };
      for (let h = 0; h < q.length; h++) for (const t of nb(q[h])) if (t && !id.has(t)){ id.set(t, id.size + 1); q.push(t); }
      const label = o => { const x = plain(o.attrs.get('val')); return typeof x === 'number' ? x : id.get(o); };
      return '[' + q.slice().sort((x, y) => label(x) - label(y)).map(o => '[' + nb(o).map(label).join(',') + ']').join(',') + ']';
    }
    if (a.has('next')){
      const out = [], seen = new Set(), all = []; let o = v;
      while (o){ if (seen.has(o)) return '[' + out.join(',') + ',…] (cycle)'; seen.add(o); all.push(o); out.push(val(o)); o = unptr(o.attrs.get('next')); }
      if (a.has('random')) return '[' + all.map((x, i) => { const r = unptr(x.attrs.get('random')); return `[${out[i]},${r ? all.indexOf(r) : 'null'}]`; }).join(',') + ']';
      return '[' + out.join(',') + ']';
    }
    if (a.has('children')){
      const out = [val(v), 'null'], q = [v];
      for (let h = 0; h < q.length; h++){ const c = unptr(q[h].attrs.get('children')); for (const it of c ? c.items : []){ const o = unptr(it.value); out.push(val(o)); q.push(o); } out.push('null'); }
      while (out[out.length - 1] === 'null') out.pop();
      return '[' + out.join(',') + ']';
    }
    return '{' + [...a].map(([k, x]) => `"${k}":${rec(x)}`).join(',') + '}';
  }
  return fmtScalar(v);
}

const exportObj = { parseValues, makeBuilder, synthText, formatResult, nodeVariety, nodeClass, NODE_FIELDS, InputError, Float, show, unptr };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.VizInput = exportObj;
})();
