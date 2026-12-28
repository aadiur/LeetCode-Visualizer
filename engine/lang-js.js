"use strict";
(function(){
/* ===================== JAVASCRIPT LANGUAGE MODULE =====================
   The program is interpreted, never passed to eval. Numbers and strings are plain JS values;
   arrays are PyList, Map / dictionary-like objects are PyDict, class instances are PyObject. */
const req = (f, g) => typeof require !== 'undefined' ? require(f) : self[g];
const RT = req('./runtime.js', 'PyRuntime');
const VI = req('./input.js', 'VizInput');
const CR = req('./clike-runtime.js', 'CLikeRuntime');
const X = req('./clike-exec.js', 'CLikeExec');
const { inspect, formatLog } = req('./js-inspect.js', 'JsInspect');
const { parse, CSyntaxError } = req('./clike-parser.js', 'CLikeParser');
const { nextId, PyList, PyObject } = RT;
const { RtError, UNINIT, HOLE, OMap, OSet, Heap } = CR;
const { Exec, Scope, Cell, CClass, Fn, NativeFn, Thrown, walk } = X;

const err = (t, m) => new RtError(t, m);
class NS { constructor(name){ this.name = name; } }                // Math, Object, Array.prototype ...
class Proto { constructor(klass){ this.klass = klass; } }          // F.prototype
class JIter { constructor(next){ this.next = next; } }             // a built-in iterator
const SHORT = { short: true };                                     // a?.b with a null: skips the rest of the chain
const ITER = '@@iterator';
const isObj = v => v !== null && (typeof v === 'object' || typeof v === 'function');
const isDict = v => v instanceof OMap && !v.isMap;                 // a plain object used as a dictionary
const isFn = v => v instanceof Fn || v instanceof NativeFn || v instanceof CClass || v instanceof NS;
const isIndex = k => typeof k === 'number' ? Number.isInteger(k) && k >= 0 : typeof k === 'string' && /^(0|[1-9]\d*)$/.test(k);

const TYPED = { Int8Array: 1, Uint8Array: 1, Uint8ClampedArray: 1, Int16Array: 1, Uint16Array: 1, Int32Array: 1, Uint32Array: 1, Float32Array: 1, Float64Array: 1, BigInt64Array: 1, BigUint64Array: 1 };
const NATIVE = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array };
const ERRORS = ['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError'];
const GLOBALS = new Set(['Math', 'Object', 'Array', 'String', 'Number', 'Boolean', 'BigInt', 'JSON', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Symbol', 'Date', 'RegExp', 'console', 'Reflect', 'globalThis', 'window', 'process', 'module', 'Function', 'MinPriorityQueue', 'MaxPriorityQueue', 'PriorityQueue', 'Queue', 'Deque', ...Object.keys(TYPED)]);
const UNSUPPORTED = { Promise: 'Promise and async code are', setTimeout: 'timers are', setInterval: 'timers are', require: 'require() is', _: 'lodash is', Proxy: 'Proxy is', eval: 'eval() is', fetch: 'fetch() is' };
const GFUNCS = { parseInt, parseFloat, isNaN, isFinite };

const PRELUDE = {
  TreeNode: 'function TreeNode(val, left, right) { this.val = (val === undefined ? 0 : val); this.left = (left === undefined ? null : left); this.right = (right === undefined ? null : right); }',
  ListNode: 'function ListNode(val, next) { this.val = (val === undefined ? 0 : val); this.next = (next === undefined ? null : next); }',
  graph: 'function _Node(val, neighbors) { this.val = val === undefined ? 0 : val; this.neighbors = neighbors === undefined ? [] : neighbors; }',
  nary: 'function _Node(val, children) { this.val = val === undefined ? null : val; this.children = children === undefined ? [] : children; }',
  random: 'function _Node(val, next, random) { this.val = val; this.next = next === undefined ? null : next; this.random = random === undefined ? null : random; }',
  connect: 'function _Node(val, left, right, next) { this.val = val === undefined ? null : val; this.left = left === undefined ? null : left; this.right = right === undefined ? null : right; this.next = next === undefined ? null : next; }',
  tree: 'function _Node(val, left, right) { this.val = val === undefined ? 0 : val; this.left = left === undefined ? null : left; this.right = right === undefined ? null : right; }',
  linked: 'function _Node(val, next) { this.val = val === undefined ? 0 : val; this.next = next === undefined ? null : next; }',
};

class Js extends Exec {
  constructor(ast, src, opts){
    super('javascript', ast, src, opts);
    this.noValue = undefined;
    this.ks = CR.makeKeyStr({ typed: true, userKey: null });
    this.OBJ = new CClass('Object', { kind: 'class', members: [], bases: [] }); this.OBJ.plain = true;
    this.errors = new Map();
    for (const n of ERRORS){ const k = new CClass(n, { kind: 'class', members: [], bases: [] }); k.scope = this.globals; k.native = (o, a) => { o.isError = true; o.attrs.set('message', a[0] === undefined ? '' : this.str(a[0])); }; k.base = n === 'Error' ? null : this.errors.get('Error'); k.bases = k.base ? [k.base] : []; this.errors.set(n, k); }
  }
  word(){ return 'undefined'; }

  /* ---------- building values ---------- */
  arr(vals){ const l = new PyList(vals); l.identity = true; return l; }
  map(){ const m = new OMap({ mode: 'insert', ks: this.ks }); m.isMap = true; m.identity = true; return m; }
  set(vals){ const s = new OSet({ mode: 'insert', ks: this.ks }); s.identity = true; for (const v of vals || []) s.add(v); return s; }
  dict(ents){ const m = new OMap({ mode: 'insert', ks: this.ks }); m.identity = true; for (const [k, v] of ents || []) this.setKey(m, k, v); return m; }
  obj(ents){ const o = new PyObject(this.OBJ); for (const [k, v] of ents || []) o.attrs.set(k, v); return o; }
  setKey(m, k, v){ // integer-like keys come first, in ascending order
    k = String(k); const had = m.has(k), e = m.set(k, v);
    if (!had && isIndex(k)){ const a = m.entries; a.pop(); let i = 0; while (i < a.length && isIndex(a[i].key) && +a[i].key < +k) i++; a.splice(i, 0, e); }
  }

  /* ---------- text ---------- */
  prim(v){
    if (v === null) return null;
    if (v === undefined) return { __lit: 'undefined', t: 'undefined' };
    if (v === HOLE) return { __lit: 'empty', t: 'undefined' };
    if (v === UNINIT) return { __lit: '?', t: 'uninit' };
    if (typeof v === 'number') return Number.isFinite(v) ? v : { __lit: String(v), t: 'number' };
    if (typeof v === 'bigint') return { __lit: v + 'n', t: 'int' };
    if (v instanceof Fn || v instanceof NativeFn) return { __func: v.name };
    return { __lit: this.repr(v), t: 'other' };
  }
  repr(v, d = 0){
    if (v === UNINIT) return '?'; if (v === HOLE) return 'empty';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'bigint') return v + 'n';
    if (!isObj(v)) return String(v);
    if (d > 3) return '…';
    const R = x => this.repr(x, d + 1), list = (xs, f, a, b) => a + xs.slice(0, 24).map(f).join(', ') + (xs.length > 24 ? ', …' : '') + b;
    if (v instanceof PyList) return list(v.items, it => R(it.value), '[', ']');
    if (v instanceof OSet) return list(v.items, it => R(it.value), 'Set{', '}');
    if (v instanceof OMap) return list(v.entries, e => v.isMap ? `${R(e.key)} → ${R(e.value)}` : `${e.key}: ${R(e.value)}`, v.isMap ? 'Map{' : '{', '}');
    if (v.isError) return `${v.klass.name}: ${v.attrs.get('message')}`;
    if (v instanceof PyObject){ if (!v.klass.plain && v.attrs.has('val')) return `${v.klass.name}(${R(v.attrs.get('val'))})`; if (d > 1 && !v.klass.plain) return v.klass.name; return (v.klass.plain ? '' : v.klass.name) + list([...v.attrs].slice(0, 6), ([k, x]) => `${k}: ${this.repr(x, d + 1)}`, '{', '}'); }
    if (v instanceof RegExp) return String(v);
    return v.name || (v instanceof JIter ? 'iterator' : 'function');
  }
  text(v){ return isObj(v) ? inspect(v, this) : String(v); }
  str(v){ // String(v)
    if (typeof v === 'string') return v;
    if (!isObj(v)) return String(v);
    const p = this.toPrim(v, 'string'); return isObj(p) ? '[object Object]' : String(p);
  }
  toPrim(v, hint){
    if (!isObj(v)) return v;
    if (v === HOLE) return undefined;
    if (v instanceof PyList) return v.items.map(it => it.value === null || it.value === undefined || it.value === HOLE ? '' : this.str(it.value)).join(',');
    if (v instanceof PyObject){
      for (const m of hint === 'string' ? ['toString', 'valueOf'] : ['valueOf', 'toString']){ const f = this.getProp(v, m); if (f instanceof Fn){ const r = this.quietly(() => this.invoke(f, v, [], null)); if (!isObj(r)) return r; } }
      if (v.isError) return `${v.klass.name}: ${v.attrs.get('message')}`;
    }
    if (v instanceof RegExp) return String(v);
    if (isFn(v)) return v.node ? this.txt(v.node) : `function ${v.name}() { [native code] }`;
    return v instanceof OMap && v.isMap ? '[object Map]' : v instanceof OSet ? '[object Set]' : '[object Object]';
  }
  num(v){ const p = this.toPrim(v); return typeof p === 'bigint' ? p : Number(p); }
  truthy(v){ return !!v && v !== HOLE; }

  /* ---------- scopes ---------- */
  lookup(name, sc){ for (let s = sc; s; s = s.parent){ const c = s.vars.get(name); if (c) return c; } return null; }
  hoist(stmts, sc){
    if (stmts._fns === undefined){
      stmts._fns = stmts.filter(s => s.type === 'Func'); stmts._classes = stmts.filter(s => s.type === 'Class');
      stmts._lets = stmts.filter(s => s.type === 'Var' && s.kind !== 'var').flatMap(s => s.decls.flatMap(d => names(d.pat)));
      stmts._vars = null;
    }
    if (sc.fn || sc === this.globals){
      if (!stmts._vars){ const out = new Set(); const go = n => { if (!n || typeof n !== 'object') return; if (Array.isArray(n)){ n.forEach(go); return; } if (n.type === 'Fn' || n.type === 'Func' || n.type === 'Class') return; if (n.type === 'Var' && n.kind === 'var') n.decls.forEach(d => names(d.pat).forEach(x => out.add(x))); for (const k in n) if (k[0] !== '_' && n[k] && typeof n[k] === 'object') go(n[k]); }; go(stmts); stmts._vars = [...out]; }
      for (const v of stmts._vars) if (!sc.vars.has(v)) sc.vars.set(v, new Cell(undefined, null, v));
    }
    for (const v of stmts._lets) sc.vars.set(v, new Cell(UNINIT, null, v));
    for (const f of stmts._fns) sc.vars.set(f.name, new Cell(new Fn(f.name, f, sc, {}), null, f.name));
    for (const c of stmts._classes) sc.vars.set(c.name, new Cell(this.defineClass(c, sc), null, c.name));
  }
  roots(){ // names declared further down the block are not shown before they exist
    const r = super.roots();
    for (const f of r){ if (f.vars instanceof Map) for (const [k, v] of f.vars){ if (v === UNINIT) f.vars.delete(k); } else f.vars = f.vars.filter(([, v]) => v !== UNINIT); }
    return r;
  }
  hidden(v){ return super.hidden(v) || v instanceof NS; }
  readVar(name, sc){
    const c = this.lookup(name, sc);
    if (c){ const v = c.get(); if (v === UNINIT) throw err('ReferenceError', `Cannot access '${name}' before initialization`); return v; }
    if (name === 'arguments') for (let s = sc; s; s = s.parent) if (s.args) return s.argObj || (s.argObj = this.arr(s.args));
    if (name === 'undefined') return undefined; if (name === 'NaN') return NaN; if (name === 'Infinity') return Infinity;
    if (GLOBALS.has(name)) return new NS(name);
    if (this.errors.has(name)) return this.errors.get(name);
    if (name in GFUNCS) return new NativeFn(name, a => GFUNCS[name](...a.map(x => this.toPrim(x))));
    if (name === 'structuredClone') return new NativeFn(name, ([v]) => this.fromNative(this.toNative(v)));
    if (name in UNSUPPORTED) throw new RtError('Unsupported', `${UNSUPPORTED[name]} not supported by the visualizer`, true);
    throw err('ReferenceError', `${name} is not defined`);
  }

  /* ---------- declarations and patterns ---------- */
  declare(n, d, sc){
    if (d.pat.type === 'Id'){
      const name = d.pat.name;
      let v = d.init ? this.eval(d.init, sc) : undefined;
      if (v instanceof Fn && (v.name === '(anonymous)' || !v.name)) v.name = name; if (v instanceof CClass && !v.name) v.name = name;
      if (n.kind === 'var'){ if (!d.init) return; this.lookup(name, sc).set(v); }
      else { const c = new Cell(v, null, name); c.konst = n.kind === 'const'; sc.vars.set(name, c); }
      if (isFn(v)) return; // definitions are not steps
      this.emit(d.init ? 'ASSIGN' : 'DECLARE', d.line, `${name} = ${this.short(v)}`, { vars: [name] });
      return;
    }
    const v = this.eval(d.init, sc);
    this.pattern(d.pat, v, sc, n.kind);
    this.emit('ASSIGN', d.line, `${this.txt(d.pat)} = ${this.short(v)}`, { vars: names(d.pat) });
  }
  // kind: let / const / var declare names; null assigns to existing places
  pattern(p, v, sc, kind){
    switch (p.type){
      case 'Id': if (!kind) this.setVar(p.name, v, sc); else if (kind === 'var') this.lookup(p.name, sc).set(v); else { const c = new Cell(v, null, p.name); c.konst = kind === 'const'; sc.vars.set(p.name, c); } return;
      case 'Asg': { if (v === undefined || v === HOLE) v = this.eval(p.r, sc); this.pattern(p.l, v, sc, kind); return; }
      case 'Arr': {
        if (v === undefined || v === null) throw err('TypeError', `${v} is not iterable`);
        const it = this.iterate(v); let i = 0; const xs = [];
        const need = p.items.some(x => x && x.type === 'Spread') ? Infinity : p.items.length;
        for (let r = it(); r !== null && i < need; i++){ xs.push(r.v); if (i + 1 < need) r = it(); }
        p.items.forEach((x, k) => { if (!x) return; if (x.type === 'Spread') this.pattern(x.x, this.arr(xs.slice(k)), sc, kind); else this.pattern(x, xs[k] === HOLE ? undefined : xs[k], sc, kind); });
        return;
      }
      case 'Obj': {
        if (v === undefined || v === null) throw err('TypeError', `Cannot destructure '${this.repr(v)}' as it is ${v}.`);
        const used = new Set();
        for (const q of p.props){
          if (q.spread){ this.pattern(q.spread, this.obj(this.ownEntries(v).filter(([k]) => !used.has(String(k)))), sc, kind); continue; }
          const k = q.key ? this.key(this.eval(q.key, sc)) : q.name; used.add(String(k));
          this.pattern(q.value, this.getProp(v, k), sc, kind);
        }
        return;
      }
      case 'Member': this.setProp(this.eval(p.o, sc), p.name, v, p); return;
      case 'Index': this.setProp(this.eval(p.o, sc), this.key(this.eval(p.i, sc)), v, p); return;
    }
    throw new RtError('SyntaxError', 'Invalid destructuring target', true);
  }
  setVar(name, v, sc){
    const c = this.lookup(name, sc);
    if (!c){ this.globals.vars.set(name, new Cell(v, null, name)); return; } // sloppy-mode global
    if (c.v === UNINIT) throw err('ReferenceError', `Cannot access '${name}' before initialization`);
    if (c.konst) throw err('TypeError', 'Assignment to constant variable.');
    if (v instanceof Fn && (v.name === '(anonymous)' || !v.name)) v.name = name;
    c.set(v);
  }
  bind(fn, args, sc){
    if (!fn.lambda) sc.args = args;
    fn.params.forEach((p, i) => {
      if (p.pat.type === 'Spread') this.pattern(p.pat.x, this.arr(args.slice(i)), sc, 'let');
      else this.pattern(p.pat, args[i], sc, 'let');
    });
  }
  returned(x, sc){ return this.eval(x, sc); }

  /* ---------- properties ---------- */
  key(k){ return typeof k === 'number' || typeof k === 'string' ? k : typeof k === 'symbol' ? k : k instanceof NS && k.name === 'Symbol.iterator' ? ITER : this.str(k); }
  getProp(o, k, n){
    if (o === undefined || o === null) throw err('TypeError', `Cannot read properties of ${o} (reading '${String(k)}')`);
    if (o instanceof PyList){
      if (k === 'length') return o.items.length;
      if (isIndex(k)){
        const i = +k; if (i >= o.items.length) return undefined;
        this.rec.access(o, i, 0, n ? this.names(n.i || (n.args && n.args[0])) : null);
        const v = o.items[i].value; return v === HOLE ? undefined : v;
      }
      if (o.props && o.props.has(String(k))) return o.props.get(String(k));
      return this.boundMethod(o, k, ARRAY_M);
    }
    if (typeof o === 'string'){
      if (k === 'length') return o.length;
      if (isIndex(k)){ if (+k < o.length) this.rec.access(o, +k, 0, n ? this.names(n.i) : null); return o[k]; }
      return this.boundMethod(o, k, STRING_M);
    }
    if (o instanceof OMap){
      if (o.isMap) return k === 'size' ? o.entries.length : this.boundMethod(o, k, MAP_M);
      const e = o.entry(String(k)); return e ? e.value : k === 'hasOwnProperty' || k === 'toString' ? this.boundMethod(o, k, OBJ_M) : undefined;
    }
    if (o instanceof OSet) return k === 'size' ? o.items.length : this.boundMethod(o, k, MAP_M);
    if (o instanceof PyObject){
      if (o.attrs.has(String(k))) return o.attrs.get(String(k));
      const g = findAcc(o.klass, 'get', k); if (g) return this.invoke(g, o, [], null, `${o.klass.name}.${k}`);
      const m = o.klass.find(k); if (m) return m[0];
      const pv = protoVal(o.klass, k); if (pv) return pv.v;
      if (k === 'constructor') return o.klass.ctorFn || o.klass;
      if (o.isError) return k === 'name' ? (o.klass.ctorName || (o.klass.base && !this.errors.has(o.klass.name) ? 'Error' : o.klass.name)) : k === 'stack' ? `${o.klass.name}: ${o.attrs.get('message')}` : undefined;
      if (o.pq) return this.boundMethod(o, k, null);
      return this.boundMethod(o, k, OBJ_M);
    }
    if (o instanceof CClass){
      for (let c = o; c; c = c.base){ const g = c.accS && c.accS.get('get ' + k); if (g) return this.invoke(g, o, [], null); if (c.statics.has(k)) return c.statics.get(k).get(); }
      if (k === 'prototype') return new Proto(o); if (k === 'name') return o.name; if (this.errors.get(o.name) === o) return undefined;
      return undefined;
    }
    if (o instanceof Fn){ if (o.fprops && o.fprops.has(k)) return o.fprops.get(k); if (k === 'prototype') return new Proto(this.klassOf(o)); if (k === 'name') return o.name; if (k === 'length') return o.params.filter(p => p.pat.type !== 'Spread' && p.pat.type !== 'Asg').length; return this.boundMethod(o, k, FN_M); }
    if (o instanceof Proto){ const m = o.klass.find(k); return m ? m[0] : (protoVal(o.klass, k) || {}).v; }
    if (o instanceof NS) return this.nsProp(o, k);
    if (o instanceof RegExp) return k === 'source' || k === 'flags' || k === 'lastIndex' || k === 'global' ? o[k] : this.boundMethod(o, k, null);
    if (o instanceof JIter || o instanceof NativeFn) return k === 'name' ? o.name : this.boundMethod(o, k, null);
    return this.boundMethod(o, k, null);
  }
  boundMethod(o, k, known){ // a built-in method read as a value: arr.push, "x".trim
    if (known && !known.has(k)) return undefined;
    return new NativeFn(String(k), (a, self) => this.method(self === undefined || self === null ? o : self, k, a, null));
  }
  setProp(o, k, v, n){
    if (o === undefined || o === null) throw err('TypeError', `Cannot set properties of ${o} (setting '${String(k)}')`);
    if (o.frozen) return;
    if (o instanceof PyList){
      if (k === 'length'){ if (v < o.items.length) o.setItems(o.items.slice(0, v)); else while (o.items.length < v) o.push(HOLE); return; }
      if (isIndex(k)){
        const i = +k; if (o.ta){ if (i >= o.items.length) return; v = this.coerce(o, v); }
        if (i - o.items.length > this.rec.limits.maxCells) throw err('RangeError', `Setting index ${i} would create an array too large to visualize`);
        while (o.items.length < i) o.push(HOLE);
        if (i === o.items.length){ o.push(v); if (!(n && n.type === 'Index')) return; this.rec.access(o, i, 1, this.names(n.i)); return; }
        o.set(i, v); this.rec.access(o, i, 1, n ? this.names(n.i) : null); return;
      }
      (o.props || (o.props = new Map())).set(String(k), v); return;
    }
    if (isDict(o)){ this.setKey(o, k, v); return; }
    if (o instanceof PyObject){ const s = findAcc(o.klass, 'set', k); if (s){ this.invoke(s, o, [v], null, `${o.klass.name}.${k}`); return; } o.attrs.set(String(k), v); return; }
    if (o instanceof Proto){ this.addMethod(o.klass, k, v); return; }
    if (o instanceof CClass){ if (o.statics.has(k)) o.statics.get(k).set(v); else o.statics.set(k, new Cell(v, null, k)); return; }
    if (o instanceof Fn){ if (k === 'prototype'){ const kl = this.klassOf(o); if (v instanceof PyObject && v.protoOf) { kl.base = v.protoOf; kl.bases = [v.protoOf]; } for (const [m, f] of this.ownEntries(v)) this.addMethod(kl, m, f); return; } (o.fprops || (o.fprops = new Map())).set(k, v); return; }
    if (o instanceof RegExp && k === 'lastIndex'){ o.lastIndex = v; return; }
    if (o instanceof NS || o instanceof OMap || o instanceof OSet) return; // module.exports = ... has no effect here
    if (!isObj(o)) return;
    throw err('TypeError', `Cannot set '${String(k)}' on ${this.short(o)}`);
  }
  addMethod(klass, k, v){ if (v instanceof Fn){ v.owner = klass; if (!v.name || v.name === '(anonymous)') v.name = String(k); klass.over.set(k, [v]); } else (klass.protoVals || (klass.protoVals = new Map())).set(k, v); }
  klassOf(fn){ if (!fn.klass){ const k = fn.klass = new CClass(fn.name, { kind: 'class', members: [], bases: [] }); k.scope = fn.scope; k.ctorFn = fn; } if (!fn.klass.name || fn.klass.name === '(anonymous)') fn.klass.name = fn.name; return fn.klass; }
  ownEntries(o){
    if (o instanceof PyList) return o.items.map((it, i) => [String(i), it.value]).filter(([, v]) => v !== HOLE).concat(o.props ? [...o.props] : []);
    if (typeof o === 'string') return [...o].map((c, i) => [String(i), c]);
    if (isDict(o)) return o.entries.map(e => [e.key, e.value]);
    if (o instanceof PyObject){ const a = [...o.attrs].filter(([k]) => !(o.isError && k === 'message')), ix = a.filter(([k]) => isIndex(k)); return ix.length ? ix.sort((x, y) => x[0] - y[0]).concat(a.filter(([k]) => !isIndex(k))) : a; }
    if (o instanceof CClass) return [...o.statics].map(([k, c]) => [k, c.get()]);
    if (o === null || o === undefined) throw err('TypeError', 'Cannot convert undefined or null to object');
    return [];
  }
  hasProp(o, k, own){
    if (o instanceof PyList) return isIndex(k) ? +k < o.items.length && o.items[+k].value !== HOLE : k === 'length' || !!(o.props && o.props.has(String(k)));
    if (isDict(o)) return o.has(String(k));
    if (o instanceof PyObject) return o.attrs.has(String(k)) || (!own && !!(o.klass.find(k) || protoVal(o.klass, k) || findAcc(o.klass, 'get', k)));
    if (o instanceof CClass) return o.statics.has(k);
    if (!isObj(o)) throw err('TypeError', `Cannot use 'in' operator to search for '${String(k)}' in ${this.str(o)}`);
    return false;
  }
  delProp(o, k){ if (o instanceof PyList){ if (isIndex(k) && +k < o.items.length) o.set(+k, HOLE); } else if (isDict(o)) o.delete(String(k)); else if (o instanceof PyObject) o.attrs.delete(String(k)); return true; }

  /* ---------- iteration ---------- */
  // Returns a function giving { v } or null at the end.
  iterate(v){
    if (typeof v === 'string'){ const s = [...v]; let i = 0; return () => i < s.length ? { v: s[i++] } : null; }
    if (v instanceof PyList){ let i = 0; return () => i < v.items.length ? { v: v.items[i++].value } : null; }
    if (v instanceof OSet || (v instanceof OMap && v.isMap)){ const e = this.slotElems(v, x => new Cell(v instanceof OSet ? x.value : this.arr([x.key, x.value]))); return () => { const c = e.next(); return c ? { v: c.get() } : null; }; }
    if (v instanceof JIter) return v.next;
    if (v instanceof PyObject){
      if (v.pq){ let i = 0; const s = this.method(v, 'toArray', []).values; return () => i < s.length ? { v: s[i++] } : null; }
      const m = this.getProp(v, ITER); if (m instanceof Fn){ const it = this.invoke(m, v, [], null); if (!(it instanceof PyObject)) return this.iterate(it); return () => { const r = this.callMember(it, 'next', []); return this.truthy(this.getProp(r, 'done')) ? null : { v: this.getProp(r, 'value') }; }; }
    }
    throw err('TypeError', `${this.short(v)} is not iterable`);
  }
  all(v){ const it = this.iterate(v), out = []; for (let r = it(); r; r = it()) out.push(r.v === HOLE ? undefined : r.v); return out; }
  elements(src, n){
    if (n.each === 'in'){ if (src === null || src === undefined) return { pos: -1, count: 0, next: () => null }; const ks = this.ownEntries(src).map(([k]) => k); let i = 0; return { count: ks.length, pos: -1, next: () => i < ks.length ? new Cell(ks[i++]) : null }; }
    if (src instanceof PyList) return this.listElems(src);
    if (typeof src === 'string'){ const r = { count: src.length, src, pos: -1, next: () => ++r.pos < src.length ? new Cell(src[r.pos]) : null }; return r; }
    const it = this.iterate(src); return { count: src instanceof OSet ? src.items.length : src instanceof OMap ? src.entries.length : undefined, pos: -1, next: () => { const r = it(); return r ? new Cell(r.v) : null; } };
  }
  bindEach(n, lv, s){
    let v = lv.get(); if (v === HOLE) v = undefined;
    const p = n.decl ? n.decl.decls[0].pat : n.target; this.pattern(p, v, s, n.decl ? n.decl.kind : null);
    return `${this.txt(p)} = ${this.short(v)}`;
  }
  caseMatches(v, t, sc){ return this.strictEq(v, this.eval(t, sc)); }
  catches(){ return true; }
  bindCatch(h, v, s){ if (h.pat) this.pattern(h.pat, v, s, 'let'); }
  excObject(e){ return this.makeError(e.type, e.message); }
  makeError(type, m){ const o = new PyObject(this.errors.get(type) || this.errors.get('Error')); o.isError = true; o.attrs.set('message', m); return o; }
  thrown(v){ return new Thrown(v, v instanceof PyObject && v.isError ? v.attrs.get('message') : this.str(v)); }

  /* ---------- expressions ---------- */
  eval(n, sc){
    switch (n.type){
      case 'Num': case 'Str': case 'Bool': return n.v;
      case 'Null': return null;
      case 'Re': return new RegExp(n.body, n.flags);
      case 'Id': return this.readVar(n.name, sc);
      case 'This': { const s = sc.selfScope(); return s ? (s.self === null ? undefined : s.self) : undefined; }
      case 'Tmpl': return n.parts.map(p => typeof p === 'string' ? p : this.str(this.eval(p, sc))).join('');
      case 'Bin': return this.binop(n.op, this.eval(n.l, sc), this.eval(n.r, sc));
      case 'Log': { const l = this.eval(n.l, sc); return n.op === '&&' ? (this.truthy(l) ? this.eval(n.r, sc) : l) : n.op === '||' ? (this.truthy(l) ? l : this.eval(n.r, sc)) : l === null || l === undefined ? this.eval(n.r, sc) : l; }
      case 'Cond': return this.eval(this.truthy(this.eval(n.c, sc)) ? n.a : n.b, sc);
      case 'Comma': this.eval(n.l, sc); return this.eval(n.r, sc);
      case 'Member': case 'Index': case 'Call': { const v = this.chain(n, sc); return v === SHORT ? undefined : v; }
      case 'Asg': return this.assign(n, sc);
      case 'Upd': {
        const place = this.place(n.x, sc), old = this.num(place.get()), v = typeof old === 'bigint' ? old + (n.op === '++' ? 1n : -1n) : old + (n.op === '++' ? 1 : -1);
        place.set(v); this.updated = v; return n.prefix ? v : old;
      }
      case 'Un': return this.unary(n, sc);
      case 'Arr': { const out = []; for (const x of n.items){ if (x === null) out.push(HOLE); else if (x.type === 'Spread') out.push(...this.all(this.eval(x.x, sc))); else out.push(this.eval(x, sc)); } return this.arr(out); }
      case 'Obj': return this.object(n, sc);
      case 'Fn': return new Fn(n.name || '(anonymous)', n, sc, { lambda: !!n.arrow });
      case 'Class': return this.defineClass(n, sc);
      case 'New': return this.create(n, sc);
    }
    throw new RtError('Unsupported', `'${this.txt(n)}' is not supported`, true);
  }
  // Object literals become dictionaries when they look like one (empty, computed or quoted keys), records otherwise.
  object(n, sc){
    const ents = []; let dict = !n.props.length, own = null;
    for (const p of n.props){
      if (p.spread){ const v = this.eval(p.spread, sc); if (v !== null && v !== undefined){ if (isDict(v)) dict = true; ents.push(...this.ownEntries(v)); } continue; }
      const k = p.key ? this.key(this.eval(p.key, sc)) : p.name;
      if (k !== ITER && (p.key || !/^[A-Za-z_$][\w$]*$/.test(p.name))) dict = true;
      const v = this.eval(p.value, sc); if (v instanceof Fn && (v.name === '(anonymous)' || !v.name)) v.name = String(k);
      if (p.acc){ if (!own){ own = new CClass('Object', { kind: 'class', members: [], bases: [] }); own.plain = true; own.acc = new Map(); } own.acc.set(p.acc + ' ' + String(k), v); continue; }
      ents.push([k, v]);
    }
    if (own){ const o = this.obj(ents); o.klass = own; return o; }
    return dict ? this.dict(ents) : this.obj(ents);
  }
  unary(n, sc){
    if (n.op === 'typeof'){
      if (n.x.type === 'Id' && !this.lookup(n.x.name, sc) && !GLOBALS.has(n.x.name) && !(n.x.name in GFUNCS) && !['NaN', 'Infinity', 'undefined', 'arguments'].includes(n.x.name) && !this.errors.has(n.x.name)) return 'undefined';
      const v = this.eval(n.x, sc); return isFn(v) ? (v instanceof NS && ['Math', 'JSON', 'console', 'module', 'process', 'globalThis', 'window'].includes(v.name) ? 'object' : 'function') : typeof v;
    }
    if (n.op === 'delete'){ if (n.x.type === 'Member' || n.x.type === 'Index') return this.delProp(this.eval(n.x.o, sc), n.x.type === 'Member' ? n.x.name : this.key(this.eval(n.x.i, sc))); return true; }
    const v = this.eval(n.x, sc);
    switch (n.op){ case '!': return !this.truthy(v); case '-': return -this.num(v); case '+': return Number(this.toPrim(v)); case '~': return ~this.num(v); case 'void': return undefined; }
  }
  strictEq(a, b){ return a === b; }
  binop(op, a, b){
    if (op === '===') return a === b; if (op === '!==') return a !== b;
    if (op === 'instanceof') return this.instanceOf(a, b);
    if (op === 'in') return this.hasProp(b, this.key(a));
    if (isObj(a) || isObj(b)){
      if (op === '==' || op === '!='){ const r = isObj(a) && isObj(b) ? a === b : (a === null || a === undefined || b === null || b === undefined) ? false : this.toPrim(a) == this.toPrim(b); return op === '==' ? r : !r; }
      a = this.toPrim(a); b = this.toPrim(b);
    }
    if (typeof a === 'bigint' !== (typeof b === 'bigint') && !['<', '>', '<=', '>=', '==', '!='].includes(op) && !(op === '+' && (typeof a === 'string' || typeof b === 'string'))) throw err('TypeError', 'Cannot mix BigInt and other types, use explicit conversions');
    switch (op){
      case '+': return a + b; case '-': return a - b; case '*': return a * b; case '%': if (b === 0n) throw err('RangeError', 'Division by zero'); return a % b;
      case '/': if (b === 0n) throw err('RangeError', 'Division by zero'); return a / b; case '**': return a ** b;
      case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b; case '==': return a == b; case '!=': return a != b;
      case '&': return a & b; case '|': return a | b; case '^': return a ^ b; case '<<': return a << b; case '>>': return a >> b; case '>>>': return a >>> b;
    }
    throw new RtError('Unsupported', `operator ${op}`, true);
  }
  instanceOf(v, k){
    if (k instanceof Fn) k = this.klassOf(k);
    if (k instanceof CClass) return v instanceof PyObject && v.klass.isA(k);
    if (k instanceof NS) switch (k.name){ case 'Array': return v instanceof PyList && !v.ta; case 'Map': return v instanceof OMap && !!v.isMap; case 'Set': return v instanceof OSet; case 'Object': return isObj(v); case 'Function': return isFn(v); case 'RegExp': return v instanceof RegExp; default: return v instanceof PyList && v.ta === k.name; }
    throw err('TypeError', "Right-hand side of 'instanceof' is not callable");
  }
  // A place that can be read and written once its parts are evaluated.
  place(n, sc){
    if (n.type === 'Id') return { get: () => this.readVar(n.name, sc), set: v => this.setVar(n.name, v, sc) };
    if (n.type === 'Member' || n.type === 'Index'){ const o = this.eval(n.o, sc), k = n.type === 'Member' ? n.name : this.key(this.eval(n.i, sc)); return { get: () => this.getProp(o, k, n), set: v => this.setProp(o, k, v, n) }; }
    throw new RtError('SyntaxError', 'Invalid assignment target', true);
  }
  assign(n, sc){
    if (n.op === '='){
      if (n.l.type === 'Arr' || n.l.type === 'Obj'){ const v = this.eval(n.r, sc); this.pattern(n.l, v, sc, null); return v; }
      if (n.l.type === 'Id'){ const v = this.eval(n.r, sc); this.setVar(n.l.name, v, sc); return v; }
      const p = this.place(n.l, sc), v = this.eval(n.r, sc); p.set(v); return v;
    }
    const p = this.place(n.l, sc), op = n.op.slice(0, -1), cur = p.get();
    if (op === '&&' ? !this.truthy(cur) : op === '||' ? this.truthy(cur) : op === '??' ? cur !== null && cur !== undefined : false) return cur;
    const r = this.eval(n.r, sc), v = op === '&&' || op === '||' || op === '??' ? r : this.binop(op, cur, r);
    p.set(v); return v;
  }
  exprStmt(x, line, sc){
    if (x.type === 'Asg' && (x.r.type === 'Fn' || x.r.type === 'Class')){ this.assign(x, sc); return; } // Foo.prototype.bar = function ...
    super.exprStmt(x, line, sc);
  }
  chain(n, sc){
    if (n.type === 'Call') return this.callExpr(n, sc);
    if (n.o.type === 'Super'){ const s = sc.selfScope(), b = s.klass.base, m = b && b.find(n.name); return m ? m[0] : undefined; }
    const o = this.link(n.o, sc); if (o === SHORT) return SHORT;
    if (n.opt && (o === null || o === undefined)) return SHORT;
    return this.getProp(o, n.type === 'Member' ? n.name : this.key(this.eval(n.i, sc)), n);
  }
  link(o, sc){ return !o.paren && (o.type === 'Member' || o.type === 'Index' || o.type === 'Call') ? this.chain(o, sc) : this.eval(o, sc); }
  args(nodes, sc){ const out = []; for (const a of nodes) if (a.type === 'Spread') out.push(...this.all(this.eval(a.x, sc))); else out.push(this.eval(a, sc)); return out; }
  callExpr(n, sc){
    const f = n.f;
    if (f.type === 'Super'){ const s = sc.selfScope(), k = s.klass; this.init(s.self, k.base, this.args(n.args, sc), n.line); this.fields(s.self, k); return undefined; }
    if (f.type === 'Member' || f.type === 'Index'){
      if (f.o.type === 'Super'){ const s = sc.selfScope(), b = s.klass.base, m = b && b.find(f.name); if (!m) return this.method(s.self, f.name, this.args(n.args, sc), n); return this.invoke(m[0], s.self, this.args(n.args, sc), n.line); }
      const o = this.link(f.o, sc); if (o === SHORT) return SHORT;
      if (f.opt && (o === null || o === undefined)) return SHORT;
      const k = f.type === 'Member' ? f.name : this.key(this.eval(f.i, sc));
      if (o === null || o === undefined) throw err('TypeError', `Cannot read properties of ${o} (reading '${String(k)}')`);
      if (n.opt){ const v = this.getProp(o, k); if (v === null || v === undefined) return SHORT; }
      // X.prototype.method.call(obj, ...)
      if (k === 'call' && f.o.type === 'Member' && f.o.o.type === 'Member' && f.o.o.name === 'prototype' && !(o instanceof Fn)){ const a = this.args(n.args, sc); return this.method(a[0], f.o.name, a.slice(1), n); }
      return this.callMember(o, k, () => this.args(n.args, sc), n);
    }
    const v = this.link(f, sc); if (v === SHORT) return SHORT;
    if (n.opt && (v === null || v === undefined)) return SHORT;
    return this.callValue(v, undefined, this.args(n.args, sc), n.line, f, n);
  }
  callMember(o, k, args, n){
    const user = this.userProp(o, k);
    const a = typeof args === 'function' ? args() : args, line = n ? n.line : null;
    if (user !== undefined) return this.callValue(user, o, a, line, n && n.f, n);
    return this.method(o, k, a, n);
  }
  // Something the program itself defined under this name, as opposed to a built-in method.
  userProp(o, k){
    if (o instanceof PyObject && !o.pq || isDict(o) || o instanceof CClass || o instanceof Proto){ const v = this.getProp(o, k); return v instanceof NativeFn && !(o instanceof PyObject && o.attrs.has(k)) && !isDict(o) ? undefined : isDict(o) && !o.has(String(k)) ? undefined : v; }
    if (o instanceof Fn && o.fprops && o.fprops.has(k)) return o.fprops.get(k);
    if (o instanceof PyList && o.props && o.props.has(k)) return o.props.get(k);
    return undefined;
  }
  callValue(f, self, a, line, node, n){
    if (f instanceof Fn) return this.invoke(f, self === undefined ? null : self, a, line, f.owner && !f.lambda ? undefined : f.name);
    if (f instanceof NativeFn) return f.fn(a, self);
    if (f instanceof NS) return this.nsCall(f, a, n);
    if (f instanceof CClass){ if (this.errors.get(f.name) === f) return this.construct(f, a, line); throw err('TypeError', `Class constructor ${f.name} cannot be invoked without 'new'`); }
    throw err('TypeError', `${node ? this.txt(node) : this.short(f)} is not a function`);
  }
  call(f, a, line){ return this.callValue(f, undefined, a, line); }

  /* ---------- classes ---------- */
  defineClass(n, sc){
    const k = new CClass(n.name || '', n); k.scope = new Scope(sc); k.scope.klass = k;
    if (n.name) k.scope.vars.set(n.name, new Cell(k, null, n.name));
    if (n.bases.length){
      let b = this.eval(n.bases[0], sc); if (b instanceof Fn) b = this.klassOf(b);
      if (b instanceof NS) throw new RtError('Unsupported', `extending the built-in ${b.name} is not supported`, true);
      if (!(b instanceof CClass)) throw err('TypeError', `Class extends value ${this.short(b)} is not a constructor or null`);
      k.base = b; k.bases = [b];
    }
    const inits = [];
    for (const m of n.members){
      if (m.type === 'Method'){
        const name = m.key ? this.key(this.eval(m.key, sc)) : m.name;
        const fn = new Fn(name === '<init>' ? k.name : name, m, k.scope, { owner: k, isCtor: name === '<init>' });
        if (m.acc) (m.static ? k.accS || (k.accS = new Map()) : k.acc || (k.acc = new Map())).set(m.acc + ' ' + name, fn);
        else if (m.static) k.statics.set(name, new Cell(fn, null, name)); else k.over.set(name, [fn]);
        if (fn.isCtor && !m.body.body.length) fn.quiet = true;
      } else if (m.type === 'Field') for (const d of m.decls) m.static ? inits.push(() => { const s = new Scope(k.scope); s.self = k; s.klass = k; k.statics.set(d.name, new Cell(d.init ? this.eval(d.init, s) : undefined, null, d.name)); }) : k.fields.push(d);
      else inits.push(() => { const s = new Scope(k.scope); s.self = k; s.klass = k; this.block(m.body.body, s); });
    }
    this.quietly(() => inits.forEach(f => f()));
    return k;
  }
  construct(k, a, line){ const o = new PyObject(k); this.init(o, k, a, line); return o; }
  init(o, k, a, line){
    if (k.native){ k.native(o, a); return; }
    if (k.ctorFn){ this.invoke(k.ctorFn, o, a, line, k.name); return; }
    const c = k.over.get('<init>');
    if (!c){ if (k.base) this.init(o, k.base, a, line); this.fields(o, k); return; }
    if (!k.base) this.fields(o, k);
    this.invoke(c[0], o, a, line, k.name);
  }
  fields(o, k){ if (!k.fields.length) return; const s = new Scope(k.scope); s.self = o; s.klass = k; for (const f of k.fields){ const v = f.init ? this.eval(f.init, s) : undefined; if (v instanceof Fn && v.name === '(anonymous)') v.name = f.name; o.attrs.set(f.name, v); } }
  create(n, sc){
    const c = this.eval(n.cls, sc), a = this.args(n.args, sc);
    if (c instanceof CClass) return this.construct(c, a, n.line);
    if (c instanceof Fn){ if (c.lambda) throw err('TypeError', `${this.txt(n.cls)} is not a constructor`); const o = new PyObject(this.klassOf(c)), r = this.invoke(c, o, a, n.line, c.name); return isObj(r) && !isFn(r) ? r : o; }
    if (c instanceof NS) return this.nsNew(c.name, a, n);
    throw err('TypeError', `${this.txt(n.cls)} is not a constructor`);
  }

  /* ---------- library ---------- */
  coerce(l, v){ if (l.ta[0] === 'B') { if (typeof v !== 'bigint') throw err('TypeError', `Cannot convert ${this.str(v)} to a BigInt`); } else v = Number(this.num(v)); return new NATIVE[l.ta]([v])[0]; }
  nsNew(name, a, n){
    const [x] = a;
    if (name in TYPED){ const l = this.arr([]); l.ta = name; const vs = typeof x === 'number' ? Array(this.sizeOk(x)).fill(name[0] === 'B' ? 0n : 0) : x === undefined ? [] : this.all(x).map(v => this.coerce(l, v)); for (const v of vs) l.push(v); return l; }
    switch (name){
      case 'Array': return a.length === 1 && typeof x === 'number' ? (Number.isInteger(x) && x >= 0 && x < 4294967296 ? this.arr(Array(this.sizeOk(x)).fill(HOLE)) : (() => { throw err('RangeError', 'Invalid array length'); })()) : this.arr(a);
      case 'Map': case 'WeakMap': { const m = this.map(); if (x !== undefined && x !== null) for (const p of this.all(x)){ if (!isObj(p)) throw err('TypeError', `Iterator value ${this.str(p)} is not an entry object`); m.set(this.getProp(p, 0), this.getProp(p, 1)); } return m; }
      case 'Set': case 'WeakSet': return this.set(x === undefined || x === null ? [] : this.all(x));
      case 'Object': return this.dict(); case 'RegExp': return x instanceof RegExp ? new RegExp(x, a[1]) : new RegExp(this.str(x), a[1]); case 'String': return this.str(x);
      case 'MinPriorityQueue': case 'MaxPriorityQueue': case 'PriorityQueue': return this.newPQ(name, a);
      case 'Queue': case 'Deque': { const o = new PyObject(new CClass(name, { members: [], bases: [], kind: 'class' })); const l = this.arr(x instanceof PyList ? x.values : []); l.roleHint = 'queue'; o.attrs.set('items', l); o.pq = { queue: true }; return o; }
      case 'Date': throw new RtError('Unsupported', 'Date objects are not supported', true);
    }
    throw err('TypeError', `${name} is not a constructor`);
  }
  sizeOk(n){ if (n > this.rec.limits.maxCells) throw new (req('./trace.js', 'VizTrace').LimitError)('memory', `An array of ${n} values is over the memory limit (${this.rec.limits.maxCells}).`); return n; }
  // LeetCode's datastructures-js queues
  newPQ(name, a){
    const k = new CClass(name, { members: [], bases: [], kind: 'class' }), o = new PyObject(k), l = this.arr([]); l.roleHint = 'heap'; o.attrs.set('items', l);
    let [x] = a, cmpF = null, pri = null, old = false;
    if (isFn(x)){ if (name === 'PriorityQueue') cmpF = x; else pri = x; } else if (x instanceof PyObject){ cmpF = x.attrs.get('compare') || null; pri = x.attrs.get('priority') || null; old = !!(cmpF || pri); }
    const s = name === 'MaxPriorityQueue' ? -1 : 1, P = v => pri ? this.callback(pri, [v], null, true) : v, raw = e => o.pq.old ? e.attrs.get('element') : e;
    o.pq = { old, pri: P, cmp: cmpF ? (p, q) => this.num(this.callback(cmpF, [raw(p), raw(q)], null, true)) : (p, q) => { const u = o.pq.old ? p.attrs.get('priority') : P(p), v = o.pq.old ? q.attrs.get('priority') : P(q); return u < v ? -s : u > v ? s : 0; } };
    return o;
  }
  pqMethod(o, k, a, n){
    const l = o.attrs.get('items'), q = o.pq;
    if (q.queue) switch (k){ case 'enqueue': case 'push': case 'pushBack': return this.arrMethod(l, 'push', a, n), o; case 'dequeue': case 'pop': case 'popFront': return l.items.length ? this.arrMethod(l, 'shift', [], n) : null; case 'pushFront': return this.arrMethod(l, 'unshift', a, n), o; case 'popBack': return l.items.length ? this.arrMethod(l, 'pop', [], n) : null; case 'front': return l.items.length ? l.items[0].value : null; case 'back': return l.items.length ? l.items[l.items.length - 1].value : null; case 'size': return l.items.length; case 'isEmpty': return !l.items.length; case 'toArray': return this.arr(l.values); case 'clear': l.setItems([]); return undefined; }
    switch (k){
      case 'enqueue': case 'push': case 'add': { let v = a[0]; if (!l.items.length && !q.old && typeof a[1] === 'number') q.old = true; if (q.old) v = this.obj([['element', v], ['priority', a[1] !== undefined ? a[1] : q.pri(v)]]); l.push(v); Heap.javaPush(l, q.cmp); if (n) this.op('PUSH', n, l); return o; }
      case 'dequeue': case 'pop': case 'poll': { if (!l.items.length) return null; const v = Heap.javaPop(l, q.cmp); if (n) this.op('POP', n, l, v); return v; }
      case 'front': case 'peek': return l.items.length ? l.items[0].value : null; case 'size': return l.items.length; case 'isEmpty': return !l.items.length; case 'clear': l.setItems([]); return undefined;
      case 'toArray': return this.arr(l.values.slice().sort(q.cmp)); case 'back': return l.items.length ? l.values.slice().sort(q.cmp).pop() : null;
    }
    throw err('TypeError', `${this.txtOf(n, k)} is not a function`);
  }
  txtOf(n, k){ return n && n.f ? this.txt(n.f) : String(k); }
  nsProp(ns, k){
    const key = ns.name + '.' + String(k);
    if (ns.name === 'Math' && typeof Math[k] === 'number' || ns.name === 'Number' && typeof Number[k] === 'number') return (ns.name === 'Math' ? Math : Number)[k];
    if (k === 'prototype') return new NS(key); if (key === 'Symbol.iterator') return new NS(key); if (k === 'name') return ns.name;
    if (key === 'module.exports' || key === 'process.stdout') return new NS(key); if (key === 'process.argv') return this.arr([]); if (ns.name === 'globalThis' || ns.name === 'window') return this.readVar(k, this.globals); if (k === 'BYTES_PER_ELEMENT' && ns.name in NATIVE) return NATIVE[ns.name].BYTES_PER_ELEMENT;
    if (ns.name.endsWith('.prototype')) return new NativeFn(String(k), (a, self) => this.method(self, k, a, null));
    return new NativeFn(String(k), a => this.nsMethod(ns.name, k, a, null));
  }
  nsCall(ns, a, n){
    const [x] = a;
    switch (ns.name){ case 'String': return a.length ? this.str(x) : ''; case 'Number': { if (!a.length) return 0; const p = this.toPrim(x); return Number(p); } case 'Boolean': return this.truthy(x); case 'BigInt': { const p = this.toPrim(x); try { return BigInt(p); } catch (e){ throw err(e.name, e.message); } } case 'Array': return this.nsNew('Array', a); case 'Object': return x === undefined ? this.dict() : x; case 'Symbol': return Symbol(x); case 'RegExp': return this.nsNew('RegExp', a); case 'MinPriorityQueue': case 'MaxPriorityQueue': break; }
    throw err('TypeError', `${ns.name === 'Map' || ns.name === 'Set' ? `Constructor ${ns.name} requires 'new'` : ns.name + ' is not a function'}`);
  }
  nsMethod(ns, k, a, n){
    const [x, y, z] = a, C = f => (...v) => this.callback(f, v, n ? n.line : null);
    switch (ns){
      case 'Math': if (typeof Math[k] === 'function') return Math[k](...a.map(v => { const p = this.num(v); if (typeof p === 'bigint') throw err('TypeError', 'Cannot convert a BigInt value to a number'); return p; })); break;
      case 'console': if (['log', 'info', 'debug', 'table'].includes(k)) this.rec.out += formatLog(a, this) + '\n'; return undefined;
      case 'process.stdout': if (k === 'write'){ this.rec.out += this.str(x); return true; } break;
      case 'Number': case 'BigInt': if (typeof Number[k] === 'function' && ns === 'Number') return Number[k](k.startsWith('is') ? x : this.toPrim(x), y); if (k === 'asIntN' || k === 'asUintN') return BigInt[k](x, y); break;
      case 'String': if (k === 'fromCharCode' || k === 'fromCodePoint') return String[k](...a.map(v => this.num(v))); break;
      case 'Array':
        if (k === 'isArray') return x instanceof PyList && !x.ta; if (k === 'of') return this.arr(a);
        if (k === 'from') return this.fromIter(x, y, C, n);
        break;
      case 'JSON': if (k === 'stringify') { const f = isFn(y) ? (key, v) => this.toNative(this.callback(y, [key, this.fromNative(v)], null, true)) : y instanceof PyList ? y.values : null; try { return JSON.stringify(this.toNative(x), f, z); } catch (e){ throw err('TypeError', e.message); } } if (k === 'parse'){ try { return this.fromNative(JSON.parse(this.str(x))); } catch (e){ throw err('SyntaxError', e.message); } } break;
      case 'Object': switch (k){
        case 'keys': return this.arr(this.ownEntries(x).map(e => e[0])); case 'values': return this.arr(this.ownEntries(x).map(e => e[1])); case 'entries': return this.arr(this.ownEntries(x).map(e => this.arr(e)));
        case 'assign': for (const s of a.slice(1)) if (s !== null && s !== undefined) for (const [p, v] of this.ownEntries(s)) this.setProp(x, p, v); return x;
        case 'create': if (x === null) return Object.assign(this.dict(), { nullProto: true }); { const o = new PyObject(x instanceof Proto ? x.klass : this.OBJ); if (x instanceof Proto) o.protoOf = x.klass; return o; }
        case 'fromEntries': return this.dict(this.all(x).map(p => [this.getProp(p, 0), this.getProp(p, 1)])); case 'freeze': case 'seal': if (isObj(x) && k === 'freeze') x.frozen = true; return x; case 'isFrozen': return !!(x && x.frozen); case 'hasOwn': return this.hasProp(x, this.key(y), true); case 'is': return Object.is(x, y); case 'getOwnPropertyNames': return this.arr(this.ownEntries(x).map(e => e[0]));
        case 'getPrototypeOf': return new Proto(x.klass || this.OBJ); case 'groupBy': { const m = this.dict(); for (const v of this.all(x)){ const key = String(this.str(C(y)(v))), e = m.entry(key); if (e) e.value.push(v); else this.setKey(m, key, this.arr([v])); } return m; }
      } break;
      case 'Map': if (k === 'groupBy'){ const m = this.map(); for (const v of this.all(x)){ const key = C(y)(v), e = m.entry(key); if (e) e.value.push(v); else m.set(key, this.arr([v])); } return m; } break;
      case 'Date': if (k === 'now') return Date.now(); break;
      case 'MinPriorityQueue': case 'MaxPriorityQueue': case 'PriorityQueue': if (k === 'fromArray'){ const q = this.newPQ(ns, a.slice(1)); for (const v of x.values) this.pqMethod(q, 'enqueue', [v], null); return q; } break;
      default: if (ns in TYPED && k === 'from') return this.nsNew(ns, [this.fromIter(x, y, C, n)]); if (ns in TYPED && k === 'of') return this.nsNew(ns, [this.arr(a)]);
    }
    throw err('TypeError', `${ns}.${String(k)} is not a function`);
  }
  fromIter(x, f, C, n){
    let v; if (x === null || x === undefined) throw err('TypeError', `${x} is not iterable`);
    if (typeof x === 'string' || x instanceof PyList || x instanceof OSet || x instanceof JIter || x instanceof OMap && x.isMap || x instanceof PyObject && this.getProp(x, ITER)) v = this.all(x);
    else if (isObj(x)){ const len = this.sizeOk(Math.trunc(Number(this.getProp(x, 'length'))) || 0); v = Array.from({ length: len }, (_, i) => this.getProp(x, String(i))); } else v = [];
    if (f !== undefined){ if (!isFn(f)) throw err('TypeError', `${this.short(f)} is not a function`); v = v.map((e, i) => C(f)(e, i)); }
    return this.arr(v);
  }
  toNative(v, seen = []){
    if (!isObj(v)) return v;
    if (v === HOLE) return null; if (isFn(v)) return undefined;
    if (seen.includes(v)) throw new TypeError('Converting circular structure to JSON');
    const s = seen.concat([v]), T = x => this.toNative(x, s);
    if (v instanceof PyObject){ const j = v.klass.find('toJSON'); if (j) return T(this.invoke(j[0], v, [], null)); }
    if (v instanceof PyList) return v.ta ? Object.fromEntries(v.values.map((x, i) => [i, x])) : v.items.map(it => T(it.value));
    if (v instanceof OSet || (v instanceof OMap && v.isMap)) return {};
    if (v instanceof RegExp) return {};
    const o = {}; for (const [k, x] of this.ownEntries(v)) Object.defineProperty(o, k, { value: T(x), enumerable: true, configurable: true, writable: true }); return o;
  }
  fromNative(v){ if (Array.isArray(v)) return this.arr(v.map(x => this.fromNative(x))); if (v !== null && typeof v === 'object'){ const e = Object.keys(v).map(k => [k, this.fromNative(v[k])]); return e.length && e.every(([k]) => /^[A-Za-z_$][\w$]*$/.test(k)) ? this.obj(e) : this.dict(e); } return v; }

  method(o, k, a, n){
    if (o === null || o === undefined) throw err('TypeError', `Cannot read properties of ${o} (reading '${String(k)}')`);
    if (o instanceof PyList) return this.arrMethod(o, k, a, n);
    if (typeof o === 'string') return this.strMethod(o, k, a, n);
    if (o instanceof OMap && o.isMap || o instanceof OSet) return this.collMethod(o, k, a, n);
    if (o instanceof PyObject && o.pq) return this.pqMethod(o, k, a, n);
    if (o instanceof NS) return o.name.endsWith('.prototype') ? this.getProp(o, k) : this.nsMethod(o.name, k, a, n);
    if (typeof o === 'number' || typeof o === 'bigint' || typeof o === 'boolean'){ if (typeof o[k] === 'function'){ try { return o[k](...a); } catch (e){ throw err(e.name, e.message); } } }
    if (isFn(o)) switch (k){
      case 'call': return this.callValue(o, a[0], a.slice(1), n ? n.line : null); case 'apply': return this.callValue(o, a[0], a[1] === undefined || a[1] === null ? [] : this.all(a[1]), n ? n.line : null);
      case 'bind': { const self = a[0], pre = a.slice(1); return new NativeFn('bound ' + o.name, b => this.callValue(o, self, pre.concat(b), n ? n.line : null)); } case 'toString': return this.str(o);
    }
    if (o instanceof RegExp && (k === 'test' || k === 'exec' || k === 'toString')){ if (k === 'toString') return String(o); const r = o[k](this.str(a[0])); return k === 'test' ? r : this.matchArr(r); }
    if (o instanceof JIter && k === 'next'){ const r = o.next(); return this.obj([['value', r ? r.v : undefined], ['done', !r]]); }
    if (k === 'hasOwnProperty' || k === 'propertyIsEnumerable') return this.hasProp(o, this.key(a[0]), true);
    if (k === 'toString' || k === 'toLocaleString') return this.str(o); if (k === 'valueOf') return o; if (k === 'isPrototypeOf') return false;
    throw err('TypeError', `${this.txtOf(n, k)} is not a function`);
  }
  matchArr(r){ if (r === null) return null; const l = this.arr([...r]); l.props = new Map([['index', r.index], ['input', r.input], ['groups', r.groups ? this.dict(Object.entries(r.groups)) : undefined]]); return l; }
  arrMethod(o, k, a, n){
    const it = o.items, [x, y] = a, st = s => this.rec.stat(o.id, s), ev = (kind, r) => { if (n) this.op(kind, n, o, r); }, line = n ? n.line : null;
    const need = f => { if (!isFn(f)) throw err('TypeError', `${this.short(f)} is not a function`); return f; };
    const C = f => { need(f); return (v, i) => this.callback(f, [v, i, o], line); }, T = f => { const g = C(f); return (v, i) => this.truthy(g(v, i)); };
    const V = () => it.map(e => e.value === HOLE ? undefined : e.value), rel = (v, d) => { v = v === undefined ? d : Math.trunc(this.num(v)) || 0; return v < 0 ? Math.max(0, it.length + v) : Math.min(v, it.length); };
    const res = l => { if (o.ta) l.ta = o.ta; return l; }, keep = es => { const l = this.arr([]); l.items = es.map(e => ({ id: nextId(), value: e.value })); return res(l); };
    if (o.frozen && /^(push|pop|shift|unshift|splice|sort|reverse|fill)$/.test(k)) throw err('TypeError', k === 'push' || k === 'unshift' ? `Cannot add property ${it.length}, object is not extensible` : 'Cannot modify a frozen array');
    switch (k){
      case 'push': for (const v of a) o.push(v); st('pushBack'); ev('PUSH'); return o.items.length;
      case 'pop': { if (!it.length) return undefined; const v = o.pop(); st('popBack'); ev('POP', v); return v === HOLE ? undefined : v; }
      case 'shift': { if (!it.length) return undefined; const v = o.pop(0); st('popFront'); ev('POP', v); return v === HOLE ? undefined : v; }
      case 'unshift': a.slice().reverse().forEach(v => o.insert(0, v)); st('pushFront'); ev('PUSH'); return o.items.length;
      case 'slice': return keep(it.slice(rel(x, 0), rel(y, it.length))); case 'subarray': return keep(it.slice(rel(x, 0), rel(y, it.length)));
      case 'splice': { if (!a.length) return this.arr([]); const i = rel(x, 0), c = a.length === 1 ? it.length - i : Math.max(0, Math.min(Math.trunc(this.num(y)) || 0, it.length - i)), out = it.slice(i, i + c), r = this.arr(out.map(e => e.value)); o.setItems(it.slice(0, i).concat(a.slice(2).map(v => ({ id: nextId(), value: v })), it.slice(i + c))); st(c ? 'remove' : 'insert'); ev(c && a.length <= 2 ? 'POP' : 'UPDATE', r); return r; }
      case 'concat': { const l = keep(it); for (const v of a) if (v instanceof PyList) for (const e of v.items) l.push(e.value); else l.push(v); return l; }
      case 'join': return it.map(e => e.value === null || e.value === undefined || e.value === HOLE ? '' : this.str(e.value)).join(x === undefined ? ',' : this.str(x)); case 'toString': return this.str(o);
      case 'reverse': it.reverse(); o.ver++; ev('SORT'); return o; case 'toReversed': return keep(it.slice().reverse());
      case 'sort': case 'toSorted': { const items = k === 'sort' ? it : it.map(e => ({ id: nextId(), value: e.value })); if (x !== undefined) need(x); const f = x === undefined ? (o.ta ? (p, q) => p < q ? -1 : p > q ? 1 : 0 : (p, q) => { p = this.str(p); q = this.str(q); return p < q ? -1 : p > q ? 1 : 0; }) : (p, q) => Number(this.num(this.callback(x, [p, q], line, true))) || 0; const u = v => v === undefined || v === HOLE; items.sort((p, q) => u(p.value) ? (u(q.value) ? 0 : 1) : u(q.value) ? -1 : f(p.value, q.value)); if (k === 'sort'){ o.ver++; ev('SORT'); return o; } const l = this.arr([]); l.items = items; return res(l); }
      case 'map': { const g = C(x), l = this.arr([]); for (let i = 0; i < o.items.length; i++){ const v = o.items[i].value; l.push(v === HOLE ? HOLE : g(v, i)); } if (o.ta){ l.ta = o.ta; for (const e of l.items) e.value = this.coerce(l, e.value); } return l; }
      case 'filter': { const g = T(x), l = this.arr([]); for (let i = 0; i < o.items.length; i++){ const v = o.items[i].value; if (v !== HOLE && g(v, i)) l.push(v); } return res(l); }
      case 'forEach': { const g = C(x); st('iter'); const len = it.length; for (let i = 0; i < Math.min(len, o.items.length); i++){ const v = o.items[i].value; if (v === HOLE) continue; this.rec.visit(o, i, null); g(v, i); } return undefined; }
      case 'reduce': case 'reduceRight': { need(x); const right = k === 'reduceRight', idx = it.map((_, i) => i).filter(i => it[i].value !== HOLE); if (right) idx.reverse(); let r; if (a.length > 1) r = y; else { if (!idx.length) throw err('TypeError', 'Reduce of empty array with no initial value'); r = it[idx.shift()].value; } for (const i of idx) if (i < o.items.length) r = this.callback(x, [r, o.items[i].value, i, o], line); return r; }
      case 'some': return V().some(T(x)); case 'every': return V().every(T(x)); case 'find': return V().find(T(x)); case 'findIndex': return V().findIndex(T(x)); case 'findLast': case 'findLastIndex': { const g = T(x), v = V(); for (let i = v.length - 1; i >= 0; i--) if (g(v[i], i)) return k === 'findLast' ? v[i] : i; return k === 'findLast' ? undefined : -1; }
      case 'includes': return V().includes(x, rel(y, 0)); case 'indexOf': return V().indexOf(x, rel(y, 0)); case 'lastIndexOf': return V().lastIndexOf(x);
      case 'fill': { const i = rel(y, 0), j = rel(a[2], it.length), v = o.ta ? this.coerce(o, x) : x; for (let q = i; q < j; q++) it[q].value = v; o.ver++; ev('UPDATE'); return o; }
      case 'flat': { const go = (l, d) => l.items.flatMap(e => e.value === HOLE ? [] : e.value instanceof PyList && d > 0 ? go(e.value, d - 1) : [e.value]); return this.arr(go(o, x === undefined ? 1 : x)); } case 'flatMap': { const g = C(x); return this.arr(V().flatMap((v, i) => { const r = g(v, i); return r instanceof PyList ? r.values : [r]; })); }
      case 'keys': case 'values': case 'entries': case ITER: { let i = 0; return new JIter(() => i < o.items.length ? { v: k === 'keys' ? i++ : k === 'entries' ? this.arr([i, o.items[i++].value]) : o.items[i++].value } : null); }
      case 'at': { let i = Math.trunc(this.num(x)) || 0; if (i < 0) i += it.length; return i >= 0 ? this.getProp(o, i, n && n.args.length ? { i: n.args[0] } : null) : undefined; } case 'with': { const l = keep(it), i = x < 0 ? it.length + x : x; if (!(i >= 0 && i < it.length)) throw err('RangeError', 'Invalid index : ' + x); l.set(i, y); return l; } case 'set': if (o.ta){ let i = y || 0; for (const v of this.all(x)) o.set(i++, this.coerce(o, v)); return undefined; } break;
      case 'copyWithin': case 'toSpliced': throw new RtError('Unsupported', `Array.${k} is not supported`, true); case 'hasOwnProperty': return this.hasProp(o, x);
    }
    throw err('TypeError', `${this.txtOf(n, k)} is not a function`);
  }
  strMethod(s, k, a, n){
    if (k === 'charAt' || k === 'charCodeAt' || k === 'codePointAt' || k === 'at'){ const i = Math.trunc(this.num(a[0] === undefined ? 0 : a[0])) || 0; if (i >= 0 && i < s.length) this.rec.access(s, i, 0, n ? this.names(n.args[0]) : null); return s[k](i); }
    if (k === ITER) return new JIter(this.iterate(s));
    if (!STRING_M.has(k)) throw err('TypeError', `${this.txtOf(n, k)} is not a function`);
    if (k === 'match'){ const r = s.match(a[0] instanceof RegExp ? a[0] : this.str(a[0])); return r === null ? null : a[0] instanceof RegExp && a[0].global ? this.arr([...r]) : this.matchArr(r); }
    if (k === 'matchAll'){ const r = [...s.matchAll(a[0])]; let i = 0; return new JIter(() => i < r.length ? { v: this.matchArr(r[i++]) } : null); }
    if (k === 'localeCompare') return s.localeCompare(this.str(a[0]));
    const args = a.map(v => isFn(v) ? (...m) => this.str(this.callback(v, m.map(x => isObj(x) ? this.fromNative(x) : x), n ? n.line : null)) : v instanceof RegExp || !isObj(v) ? v : this.str(v));
    let r; try { r = s[k](...args); } catch (e){ throw err(e.name, e.message); }
    return Array.isArray(r) ? this.arr(r) : r;
  }
  collMethod(o, k, a, n){
    const [x, y] = a, m = o instanceof OMap, ev = (kind, r) => { if (n) this.op(kind, n, o, r); };
    if (x === 0) a[0] = 0; // -0 and 0 are the same key
    switch (k){
      case 'get': if (m){ const e = o.entry(x); return e ? e.value : undefined; } break;
      case 'set': if (m){ const had = o.has(x); o.set(x, y); ev(had ? 'UPDATE' : 'PUSH'); return o; } break;
      case 'has': return o.has(x); case 'add': if (!m){ o.add(x); ev('PUSH'); return o; } break;
      case 'delete': { const r = m ? o.delete(x) : o.discard(x); ev('POP', r); return r; } case 'clear': o.clear(); ev('UPDATE'); return undefined;
      case 'keys': case 'values': case 'entries': case ITER: { const it = this.slotElems(o, e => new Cell(k === 'keys' ? (m ? e.key : e.value) : k === 'values' || (k === ITER && !m) ? e.value : this.arr(m ? [e.key, e.value] : [e.value, e.value]))); return new JIter(() => { const c = it.next(); return c ? { v: c.get() } : null; }); }
      case 'forEach': { const it = this.slotElems(o, e => new Cell(e)); for (let c = it.next(); c; c = it.next()){ const e = c.get(); this.callback(x, [e.value, m ? e.key : e.value, o], n ? n.line : null); } return undefined; }
    }
    if (!m && /^(union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)$/.test(k)){ const A = o.values, B = x; switch (k){ case 'union': return this.set(A.concat(B.values)); case 'intersection': return this.set(A.filter(v => B.has(v))); case 'difference': return this.set(A.filter(v => !B.has(v))); case 'symmetricDifference': return this.set(A.filter(v => !B.has(v)).concat(B.values.filter(v => !o.has(v)))); case 'isSubsetOf': return A.every(v => B.has(v)); case 'isSupersetOf': return B.values.every(v => o.has(v)); default: return !A.some(v => B.has(v)); } }
    throw err('TypeError', `${this.txtOf(n, k)} is not a function`);
  }

  setup(){
    const have = new Set(); for (const s of this.ast.body){ if (s.type === 'Func' || s.type === 'Class') have.add(s.name); if (s.type === 'Var') s.decls.forEach(d => names(d.pat).forEach(x => have.add(x))); }
    const variety = VI.nodeVariety(this.src), pre = parse(['TreeNode', 'ListNode'].filter(k => !have.has(k)).map(k => PRELUDE[k]).concat(have.has('_Node') || have.has('Node') ? [] : [PRELUDE[variety]]).join('\n'), 'javascript');
    for (const f of pre.body){ const fn = new Fn(f.name, f, this.globals, { quiet: true }); this.globals.vars.set(f.name, new Cell(fn, null, f.name)); if (f.name === '_Node') this.globals.vars.set('Node', new Cell(fn, null, 'Node')); }
    this.preset = new Set(this.globals.vars.keys());
    this.list(this.ast.body, this.globals);
  }
}
function names(p){ // identifiers bound by a pattern
  if (!p) return [];
  switch (p.type){ case 'Id': return [p.name]; case 'Asg': return names(p.l); case 'Spread': return names(p.x); case 'Arr': return p.items.flatMap(names); case 'Obj': return p.props.flatMap(q => names(q.spread || q.value)); }
  return [];
}
function findAcc(k, kind, name){ for (let c = k; c; c = c.base) if (c.acc && c.acc.has(kind + ' ' + String(name))) return c.acc.get(kind + ' ' + String(name)); return null; }
function protoVal(k, name){ for (let c = k; c; c = c.base) if (c.protoVals && c.protoVals.has(name)) return { v: c.protoVals.get(name) }; return null; }
const ARRAY_M = new Set(['push', 'pop', 'shift', 'unshift', 'slice', 'splice', 'concat', 'join', 'toString', 'reverse', 'toReversed', 'sort', 'toSorted', 'map', 'filter', 'forEach', 'reduce', 'reduceRight', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'includes', 'indexOf', 'lastIndexOf', 'fill', 'flat', 'flatMap', 'keys', 'values', 'entries', 'at', 'with', 'set', 'subarray', 'hasOwnProperty', ITER]);
const STRING_M = new Set(['charAt', 'charCodeAt', 'codePointAt', 'at', 'concat', 'endsWith', 'includes', 'indexOf', 'lastIndexOf', 'localeCompare', 'match', 'matchAll', 'normalize', 'padEnd', 'padStart', 'repeat', 'replace', 'replaceAll', 'search', 'slice', 'split', 'startsWith', 'substring', 'substr', 'toLowerCase', 'toUpperCase', 'toString', 'trim', 'trimStart', 'trimEnd', 'valueOf', 'toLocaleLowerCase', 'toLocaleUpperCase', ITER]);
const MAP_M = new Set(['get', 'set', 'has', 'add', 'delete', 'clear', 'keys', 'values', 'entries', 'forEach', 'union', 'intersection', 'difference', 'isSubsetOf', ITER]);
const OBJ_M = new Set(['hasOwnProperty', 'toString', 'valueOf', 'toLocaleString', 'propertyIsEnumerable']);
const FN_M = new Set(['call', 'apply', 'bind', 'toString']);

/* ---------- parameter types: JSDoc first, then how the function uses them ---------- */
function docTypes(src, at){
  const head = src.slice(0, at), m = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*(?:(?:var|let|const|export|default)\s+)*$/.exec(head); if (!m) return null;
  const out = new Map(); for (const p of m[1].matchAll(/@param\s*\{([^}]*)\}\s*\[?([\w$]+)/g)) out.set(p[2], docType(p[1]));
  const r = /@return[s]?\s*\{([^}]*)\}/.exec(m[1]); if (r) out.ret = r[1].trim(); return out;
}
function docType(t){
  t = t.trim().replace(/^\?|\?$/g, '').replace(/\|\s*null$/, '').trim(); const l = /^(.*)\[\]$/.exec(t) || /^Array<(.*)>$/.exec(t); if (l) return { k: 'list', of: docType(l[1].replace(/^\((.*)\)$/, '$1')) };
  return { k: { number: 'double', string: 'str', character: 'str', boolean: 'bool', TreeNode: 'tree', ListNode: 'linked', Node: 'node', _Node: 'node', bigint: 'long' }[t] || 'any', js: t };
}
function useType(fn, name){
  let k = null, listy = false; walk(fn.body, n => { const on = x => x && x.type === 'Id' && x.name === name; if (n.type === 'Member' && on(n.o)){ if (n.name === 'left' || n.name === 'right') k = k || 'tree'; else if (n.name === 'next') k = k || 'linked'; else if (n.name === 'neighbors' || n.name === 'children') k = k || 'node'; else if (n.name === 'length' || n.name === 'push') listy = true; } if (n.type === 'Index' && on(n.o)) listy = true; });
  return { k: listy ? 'any' : k || 'any' };
}

function open(source, opts){
  const eng = new Js(parse(source, 'javascript'), source, opts), { pickEntry } = X;
  const g = n => { const c = eng.globals.vars.get(n); return c && c.get(); };
  const starts = new Map(); for (const s of eng.ast.body){ if (s.type === 'Func') starts.set(s, s.s); if (s.type === 'Var') s.decls.forEach(d => { if (d.init) starts.set(d.init, s.s); }); if (s.type === 'Expr' && s.x.type === 'Asg') starts.set(s.x.r, s.s); if (s.type === 'Class') for (const m of s.members) starts.set(m, m.s); }
  const info = fn => { const doc = docTypes(source, starts.get(fn.node) ?? fn.node.s); return fn.params.map((p, i) => { const n = names(p.pat)[0] || `arg${i}`, u = p.pat.type === 'Asg'; return { name: n, optional: u, type: (doc && doc.get(n)) || useType(fn, n) }; }).filter(p => !p.optional); };
  const classOf = v => v instanceof CClass ? v : v instanceof Fn && (v.klass || (v.node.body && usesThis(v))) ? eng.klassOf(v) : null;
  const mine = () => [...eng.globals.vars].filter(([k]) => !eng.preset.has(k)).map(([k, c]) => [k, c.get()]);
  const scalar = x => typeof x === 'string' ? JSON.stringify(x) : typeof x === 'number' && !Number.isInteger(x) && isFinite(x) ? x.toFixed(5) : String(x === HOLE ? undefined : x);
  const plain = v => v instanceof PyObject && v.klass.plain && !v.attrs.has('val') ? eng.dict(eng.ownEntries(v)) : v;
  return {
    interp: eng, rec: eng.rec,
    load(){ eng.setup(); }, drove(){ return eng.rec.events.some(e => e.kind === 'CALL'); },
    designClass(n){ return eng.preset.has(n) ? null : classOf(g(n)); },
    entry(wanted){
      const all = mine(), sol = all.find(([n, v]) => n === 'Solution' && v instanceof CClass);
      const fns = all.filter(([, v]) => v instanceof Fn && !(v.klass || usesThis(v))).map(([name, fn]) => ({ name, fn }));
      if (fns.length){ const codec = fns.find(f => f.name === 'serialize'), e = codec && fns.some(f => f.name === 'deserialize') ? codec : pickEntry(fns, fns, wanted); return { name: e.name, fn: e.fn, params: info(e.fn), codec: e === codec }; }
      const k = sol ? sol[1] : (all.find(([, v]) => v instanceof CClass) || [])[1]; if (!k) return null;
      const ms = [...k.over].filter(([m]) => m !== '<init>' && m !== ITER).map(([name, l]) => ({ name, fn: l[0] })); if (!ms.length) return null;
      const e = pickEntry(ms, ms, wanted); return { name: e.name, owner: k.name, klass: k, fn: e.fn, params: info(e.fn) };
    },
    methodParams(cls, op){ const k = classOf(g(cls)), f = op ? (k.find(op) || [])[0] : k.ctorFn || (k.over.get('<init>') || [])[0]; return f ? info(f) : null; },
    mk: { scalar: v => v instanceof VI.Float ? v.v : typeof v === 'bigint' ? Number(v) : v, list: vals => eng.arr(vals), classOf: n => eng.klassOf(g(n === 'Node' ? (g('_Node') ? '_Node' : 'Node') : n) instanceof CClass ? { klass: g(n) } : g(n === 'Node' ? (g('_Node') ? '_Node' : 'Node') : n)) },
    construct: (k, a) => eng.construct(k, a, (k.ctorFn || k).node.line),
    callMethod: (o, name, a) => { const f = eng.getProp(o, name); if (!isFn(f)) throw err('TypeError', `${o.klass.name}.${name} is not a function`); return eng.callValue(f, o, a, f.node ? f.node.line : null); },
    callEntry(e, a){ const fn = e.name === e.fn.name || e.klass ? e.fn : g(e.name); return eng.invoke(fn, e.klass ? eng.quietly(() => eng.construct(e.klass, [], null)) : null, a, fn.node.line, fn.name); },
    isVoid: (e, v) => v === undefined, text: v => VI.formatResult(plain(v), scalar), short: v => eng.short(v), result: v => VI.formatResult(plain(v), scalar),
  };
}
function usesThis(fn){ let y = false; const go = n => { if (!n || typeof n !== 'object' || y) return; if (Array.isArray(n)){ n.forEach(go); return; } if (n.type === 'Asg' && n.l.type === 'Member' && n.l.o.type === 'This') y = true; if (n.type === 'Fn' && !n.arrow || n.type === 'Func') return; for (const k in n) if (k[0] !== '_' && n[k] && typeof n[k] === 'object') go(n[k]); }; go(fn.body); return y; }
function describeError(e){
  if (e instanceof CSyntaxError) return { type: 'SyntaxError', message: e.message, line: e.line, column: e.col };
  if (e instanceof RtError) return { type: e.type, message: e.message, line: e.__line };
  if (e instanceof Thrown){ const o = e.value; return o instanceof PyObject && o.isError ? { type: o.klass.name, message: String(o.attrs.get('message')), line: e.__line } : { type: 'Uncaught value', message: e.message, line: e.__line }; }
  return null;
}

const exportObj = { id: 'javascript', label: 'JavaScript', open, describeError, words: { null: 'null', true: 'true', false: 'false' } };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.LangJS = exportObj;
})();
