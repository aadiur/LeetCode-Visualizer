"use strict";
(function(){
/* ===================== C++ LANGUAGE MODULE =====================
   Containers and structs are values: they are copied when assigned, passed or returned
   unless a reference, pointer or std::move is involved. */
const req = (f, g) => typeof require !== 'undefined' ? require(f) : self[g];
const RT = req('./runtime.js', 'PyRuntime');
const VI = req('./input.js', 'VizInput');
const CR = req('./clike-runtime.js', 'CLikeRuntime');
const X = req('./clike-exec.js', 'CLikeExec');
const { Typed } = req('./clike-typed.js', 'CLikeTyped');
const { parse, CSyntaxError } = req('./clike-parser.js', 'CLikeParser');
const { nextId, PyList, PyObject, PyTuple } = RT;
const { RtError, UNINIT, Num, ch, dbl, ul, tag, isNumeric, num, big, isChar, charStr, cast, arith, numCmp, OMap, OSet, Heap, general, fixed } = CR;
const { Scope, LV, Cell, FieldLV, ItemLV, TupLV, ObjLV, CClass, Fn, NativeFn, Thrown } = X;

const ub = m => new RtError('Runtime error', m, true);
class Ptr { constructor(o){ this.o = o; } get isPtr(){ return true; } target(){ return this.o; } } // to an object
class VPtr { constructor(lv){ this.lv = lv; } }                                                   // to a plain variable
function ptr(o){ return o === null ? null : o._ptr || Object.defineProperty(o, '_ptr', { value: new Ptr(o), enumerable: false })._ptr; }
class StrRef { constructor(lv){ this.lv = lv; } get s(){ return this.lv.get(); } }
class CharLV extends LV { constructor(lv, i){ super(); this.lv = lv; this.i = i; this.T = CHAR; } get(){ return ch(this.lv.get().charCodeAt(this.i)); } set(v){ const s = this.lv.get(); this.lv.set(s.slice(0, this.i) + charStr(v) + s.slice(this.i + 1)); } }
class EntryLV extends LV { constructor(m, e){ super(); this.m = m; this.e = e; this.T = m.vt; } get(){ return this.e.value; } set(v){ this.e.value = v; this.m.ver++; } }
class TieLV extends LV { constructor(eng, lvs){ super(); this.eng = eng; this.lvs = lvs; } get(){ return null; } set(v){ v.values.forEach((x, i) => { if (this.lvs[i]) this.eng.store(this.lvs[i], this.eng.conv(this.lvs[i].T, x)); }); } }
const CHAR = { n: 'char', a: [], p: 0 };
const ST = n => ({ n, a: [], p: 0 });

// Position in a container. Vectors, strings and raw arrays use an index; list, map and set the element itself.
class Iter {
  constructor(c, i, rev){ this.c = c; this.i = i; this.rev = !!rev; }
  static byItem(c){ return !(c instanceof StrRef) && (c.ct === 'list' || !(c instanceof PyList)); }
  static begin(c){ return Iter.byItem(c) ? new Iter(c, arr(c)[0] || null) : new Iter(c, 0); }
  static end(c){ return Iter.byItem(c) ? new Iter(c, null) : new Iter(c, len(c)); }
  pos(){ if (typeof this.i === 'number') return this.i; const a = arr(this.c); return this.i === null ? (this.rev ? -1 : a.length) : a.indexOf(this.i); }
  move(n){
    if (this.rev) n = -n;
    if (typeof this.i === 'number') return new Iter(this.c, this.i + n, this.rev);
    const p = this.pos() + n, a = arr(this.c);
    if (p < -1 || p > a.length) throw ub('iterator moved past the end of the container');
    return new Iter(this.c, a[p] || null, this.rev);
  }
  lv(eng){
    const c = this.c;
    if (c instanceof StrRef){ if (this.i < 0 || this.i >= c.s.length) throw ub('dereferencing an iterator outside the string'); return new CharLV(c.lv, this.i); }
    const it = typeof this.i === 'number' ? c.items[this.i] : this.i;
    if (!it) throw ub(this.i === null || this.i === len(c) ? 'dereferencing the end() iterator' : `reading position ${this.i} of an array of size ${len(c)}`);
    if (typeof this.i === 'number') eng.rec.access(c, this.i, 0, null);
    if (c instanceof OMap) return new Cell(pairOf(c, it));
    if (c instanceof OSet) return new Cell(it.value);
    return new ItemLV(c, it, c.et);
  }
  same(o){ return o instanceof Iter && this.i === o.i && (this.c === o.c || this.c instanceof StrRef); }
}
const arr = c => c instanceof OMap ? c.entries : c.items;
const len = c => c instanceof StrRef ? c.s.length : arr(c).length;
function pairOf(m, e){ const t = new PyTuple([e.key, e.value]); t.id = e.pid || (e.pid = t.id); t.entry = e; t.dict = m; t.ts = [m.kt, m.vt]; return t; }
class Stream { constructor(kind, text = ''){ this.kind = kind; this.buf = text; this.pos = 0; this.ok = true; this.prec = 6; this.fix = false; this.alpha = false; } }
class Manip { constructor(f){ this.f = f; } }

const CONST = { INT_MAX: 2147483647, INT_MIN: -2147483648, LLONG_MAX: 9223372036854775807n, LLONG_MIN: -9223372036854775808n, LONG_MAX: 9223372036854775807n, LONG_MIN: -9223372036854775808n, UINT_MAX: cast('uint', 4294967295), CHAR_MAX: 127, SHRT_MAX: 32767, INFINITY: Infinity, NAN: NaN, M_PI: Math.PI, M_E: Math.E, DBL_MAX: dbl(Number.MAX_VALUE), DBL_MIN: 2.2250738585072014e-308, FLT_MAX: cast('float', 3.4028234663852886e38), RAND_MAX: 2147483647, EXIT_SUCCESS: 0 };
const LISTS = new Set(['vector', 'deque', 'list', 'array', 'stack', 'queue', 'priority_queue', 'initializer_list', 'forward_list']);
const HINT = { stack: 'stack', queue: 'queue', deque: 'queue', priority_queue: 'heap' };
const EXC = { exception: null, runtime_error: 'exception', logic_error: 'exception', out_of_range: 'logic_error', invalid_argument: 'logic_error', length_error: 'logic_error', domain_error: 'logic_error', overflow_error: 'runtime_error', underflow_error: 'runtime_error', range_error: 'runtime_error', bad_alloc: 'exception' };

const PRELUDE = {
  TreeNode: 'struct TreeNode { int val; TreeNode *left; TreeNode *right; TreeNode() : val(0), left(nullptr), right(nullptr) {} TreeNode(int x) : val(x), left(nullptr), right(nullptr) {} TreeNode(int x, TreeNode *l, TreeNode *r) : val(x), left(l), right(r) {} };',
  ListNode: 'struct ListNode { int val; ListNode *next; ListNode() : val(0), next(nullptr) {} ListNode(int x) : val(x), next(nullptr) {} ListNode(int x, ListNode *n) : val(x), next(n) {} };',
  graph: 'class Node { public: int val; vector<Node*> neighbors; Node() : val(0) {} Node(int v) : val(v) {} Node(int v, vector<Node*> n) : val(v), neighbors(n) {} };',
  nary: 'class Node { public: int val; vector<Node*> children; Node() : val(0) {} Node(int v) : val(v) {} Node(int v, vector<Node*> c) : val(v), children(c) {} };',
  random: 'class Node { public: int val; Node* next; Node* random; Node(int v) : val(v), next(nullptr), random(nullptr) {} };',
  connect: 'class Node { public: int val; Node* left; Node* right; Node* next; Node() : val(0), left(nullptr), right(nullptr), next(nullptr) {} Node(int v) : val(v), left(nullptr), right(nullptr), next(nullptr) {} Node(int v, Node* l, Node* r, Node* n) : val(v), left(l), right(r), next(n) {} };',
  tree: 'class Node { public: int val; Node* left; Node* right; Node() : val(0), left(nullptr), right(nullptr) {} Node(int v) : val(v), left(nullptr), right(nullptr) {} Node(int v, Node* l, Node* r) : val(v), left(l), right(r) {} };',
  linked: 'class Node { public: int val; Node* next; Node() : val(0), next(nullptr) {} Node(int v) : val(v), next(nullptr) {} Node(int v, Node* n) : val(v), next(n) {} };',
};

class Cpp extends Typed {
  constructor(ast, src, opts){
    super('cpp', ast, src, opts);
    this.cin = new Stream('in'); this.cout = new Stream('out');
    this.less = (a, b) => this.cmp(a, b) < 0;
    this.ks = CR.makeKeyStr({ typed: false, userKey: null });
  }
  word(w){ return w; }
  builtinClass(n){
    if (!(n in EXC)) return null;
    if (this.classes.has(n)) return this.classes.get(n);
    const k = new CClass(n, { members: [], bases: [], kind: 'class' }); k.scope = new Scope(this.globals); k.exc = true;
    k.native = (o, a) => { o.attrs.set('message', a.length ? a[0] : 'std::' + n); };
    k.base = EXC[n] ? this.builtinClass(EXC[n]) : null; this.classes.set(n, k); return k;
  }

  /* ---------- text ---------- */
  prim(v){
    if (v === undefined || v === null) return null;
    if (v === UNINIT) return { __lit: '?', t: 'uninit' };
    if (v instanceof Ptr) return { heapObject: v.o };
    if (typeof v === 'bigint') return big2(v);
    if (v instanceof Num){ if (v.t === 'char') return { __lit: charStr(v), t: 'char' }; if (v.t === 'double' || v.t === 'float') return { __lit: this.numText(v), t: 'double', n: v.v }; return typeof v.v === 'bigint' ? big2(v.v) : v.v; }
    if (typeof v === 'number') return Number.isInteger(v) ? v : { __lit: this.numText(v), t: 'double', n: v };
    if (v instanceof Fn || v instanceof NativeFn) return { __func: v.name };
    return { __lit: this.repr(v), t: 'other' };
  }
  numText(v){ const x = num(v); return Number.isInteger(x) && Math.abs(x) < 1e15 ? x.toFixed(1) : x === Infinity ? 'inf' : x === -Infinity ? '-inf' : String(+x.toPrecision(12)); }
  repr(v, d = 0){
    if (v === null || v === undefined) return d < 0 ? '' : 'nullptr';
    if (v === UNINIT) return '?';
    switch (typeof v){ case 'string': return JSON.stringify(v); case 'boolean': case 'bigint': return String(v); case 'number': return Number.isInteger(v) ? String(v) : this.numText(v); }
    if (v instanceof Num) return v.t === 'char' ? "'" + (v.v === 0 ? '\\0' : v.v === 10 ? '\\n' : charStr(v)) + "'" : v.t === 'double' || v.t === 'float' ? this.numText(v) : String(v.v);
    if (d > 3) return '…';
    const list = (xs, f) => '{' + xs.slice(0, 24).map(f).join(', ') + (xs.length > 24 ? ', …' : '') + '}', R = x => this.repr(x, d + 1);
    if (v instanceof PyList || v instanceof OSet) return list(v.items, it => R(it.value));
    if (v instanceof OMap) return list(v.entries, e => R(e.key) + ': ' + R(e.value));
    if (v instanceof PyTuple) return '{' + v.values.map(R).join(', ') + '}';
    if (v instanceof Ptr) return v.o instanceof PyObject ? this.objText(v.o, d) : '&' + R(v.o);
    if (v instanceof PyObject) return this.objText(v, d);
    if (v instanceof Fn || v instanceof NativeFn) return v.name || '(lambda)';
    if (v instanceof Iter){ const e = v.pos() < 0 || v.pos() >= len(v.c); return e ? 'end()' : 'iterator → ' + this.repr(this.peek(v), d + 1); }
    if (v instanceof VPtr) return '&' + R(v.lv.get());
    if (v instanceof CClass) return v.name;
    return v instanceof Stream ? (v.kind === 'str' ? JSON.stringify(v.buf) : 'stream') : String(v);
  }
  peek(it){ const c = it.c; if (c instanceof StrRef) return ch(c.s.charCodeAt(it.i)); const x = typeof it.i === 'number' ? c.items[it.i] : it.i; return c instanceof OMap ? new PyTuple([x.key, x.value]) : x.value; }
  objText(o, d){ const a = o.attrs; if (o.klass.exc) return `${o.klass.name}(${this.repr(a.get('message'))})`; if (a.has('val')) return `${o.klass.name}(${this.repr(a.get('val'), d + 1)})`; return d > 1 ? o.klass.name : `${o.klass.name}{${[...a].slice(0, 4).map(([k, x]) => `${k}: ${this.repr(x, d + 2)}`).join(', ')}}`; }
  text(v){ return typeof v === 'string' ? v : this.repr(v); }
  put(st, v){ // stream output
    let s;
    if (v instanceof Manip){ v.f(st); return st; }
    if (typeof v === 'string') s = v;
    else if (typeof v === 'boolean') s = st.alpha ? String(v) : v ? '1' : '0';
    else if (isChar(v)) s = charStr(v);
    else if (v instanceof Num && (v.t === 'double' || v.t === 'float') || typeof v === 'number' && !Number.isInteger(v)){ const x = num(v); s = x === Infinity ? 'inf' : x === -Infinity ? '-inf' : x !== x ? 'nan' : st.fix ? fixed(x, st.prec) : (x < 0 ? '-' : '') + general(Math.abs(x), st.prec); }
    else if (isNumeric(v)) s = String(CR.raw(v));
    else if (v instanceof PyList && v.raw) s = this.cstr(v);
    else if (v === null || v instanceof Ptr || v instanceof VPtr) s = v === null ? '0' : '0x' + (0x1000 + (v.o ? v.o.id : 0) * 16).toString(16);
    else throw this.compileError(`cannot print ${this.short(v)} with <<`);
    if (st.width){ s = st.left ? s.padEnd(st.width, st.fill || ' ') : s.padStart(st.width, st.fill || ' '); st.width = 0; }
    if (st.kind === 'out') this.rec.out += s; else if (st.kind === 'str') st.buf += s;
    return st;
  }
  cstr(l){ let s = ''; for (const it of l.items){ if (!isChar(it.value) || it.value.v === 0) break; s += charStr(it.value); } return s; }
  get_(st, lv){ // stream input
    if (st.kind !== 'in' && st.kind !== 'str') throw this.compileError('>> needs an input stream');
    while (st.pos < st.buf.length && /\s/.test(st.buf[st.pos])) st.pos++;
    const cur = lv.get(), t = lv.T ? this.numType(lv.T) : tag(cur);
    const rest = st.buf.slice(st.pos, st.pos + 100000);
    if (!rest){ st.ok = false; return st; }
    if (t === 'char'){ lv.set(ch(rest.charCodeAt(0))); st.pos++; return st; }
    if (t && t !== 'string'){
      const m = (t === 'double' || t === 'float' ? /^[+-]?(\d+\.?\d*([eE][+-]?\d+)?|\.\d+)/ : /^[+-]?\d+/).exec(rest);
      if (!m){ st.ok = false; lv.set(cast(t, 0)); return st; }
      st.pos += m[0].length; lv.set(cast(t, t === 'double' || t === 'float' ? parseFloat(m[0]) : BigInt(m[0].replace('+', '')))); return st;
    }
    const w = /^\S+/.exec(rest)[0]; st.pos += w.length; lv.set(w); return st;
  }

  truthy(v){
    if (typeof v === 'boolean') return v;
    if (v === null || v === undefined) return false;
    if (isNumeric(v)) return CR.raw(v) != 0;
    if (v instanceof Stream) return v.ok;
    if (v instanceof PyObject){ const m = v.klass.find('operatorbool'); if (m) return this.callOver(m, ptr(v), [], null, 'operator bool'); throw this.compileError(`${v.klass.name} cannot be used as a condition`); }
    if (typeof v === 'string' || (v instanceof PyList && !v.raw)) throw this.compileError(`${this.short(v)} cannot be used as a condition`);
    return true;
  }
  cmp(a, b){
    if ((isNumeric(a) || typeof a === 'boolean') && (isNumeric(b) || typeof b === 'boolean')) return numCmp('<', a, b) ? -1 : numCmp('<', b, a) ? 1 : 0;
    if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
    if (a instanceof PyTuple || a instanceof PyList || a instanceof OSet){
      const x = a.values, y = b.values;
      for (let i = 0; i < x.length && i < y.length; i++){ const c = this.cmp(x[i], y[i]); if (c) return c; }
      return x.length - y.length;
    }
    if (a instanceof PyObject && b instanceof PyObject){ if (this.lt(a, b)) return -1; return this.lt(b, a) ? 1 : 0; }
    if (a instanceof Iter && b instanceof Iter) return (a.pos() - b.pos()) * (a.rev ? -1 : 1);
    if (a === null || a instanceof Ptr) return (a ? a.o.id : 0) - (b ? b.o.id : 0);
    throw this.compileError(`cannot compare ${this.short(a)} and ${this.short(b)}`);
  }
  lt(a, b){ const r = this.overloaded('<', a, b); if (r === undefined) throw this.compileError(`${a.klass.name} has no operator<`); return this.truthy(r); }
  overloaded(op, a, b, n){
    const name = 'operator' + op, line = n ? n.line : null, quiet = !n;
    const run = f => quiet ? this.quietly(f) : f();
    if (a instanceof PyObject){ const m = a.klass.find(name); if (m && m.some(f => f.params.length === 1)) return run(() => un(this.callOver(m.filter(f => f.params.length === 1), ptr(a), [{ v: b, ref: true }], line, name))); }
    const g = this.funcs.get(name); if (g) return run(() => un(this.callOver(g, null, [{ v: a, ref: true, lv: a instanceof Stream ? new Cell(a) : null }, { v: b, ref: true }], line, name)));
    return undefined;
  }
  eq(a, b){
    if ((isNumeric(a) || typeof a === 'boolean') && (isNumeric(b) || typeof b === 'boolean')) return numCmp('==', a, b);
    if (a === null || b === null || typeof a === 'string') return a === b;
    if (a instanceof Iter) return a.same(b);
    if (a instanceof Ptr) return b instanceof Ptr && a.o === b.o;
    if (a instanceof VPtr) return b instanceof VPtr && a.lv === b.lv;
    if (a instanceof PyList || a instanceof PyTuple || a instanceof OSet){ const x = a.values, y = b.values; return x.length === y.length && (a instanceof OSet && a.ord.mode === 'cpp' ? x.every(v => b.has(v)) : x.every((v, i) => this.eq(v, y[i]))); }
    if (a instanceof OMap) return a.entries.length === b.entries.length && a.entries.every(e => { const f = b.entry(e.key); return f && this.eq(e.value, f.value); });
    if (a instanceof PyObject){ const r = this.overloaded('==', a, b); if (r === undefined) throw this.compileError(`${a.klass.name} has no operator==`); return this.truthy(r); }
    return a === b;
  }

  /* ---------- values ---------- */
  isCopied(v){ return v !== null && typeof v === 'object' && (v instanceof PyList ? !v.raw : v instanceof PyTuple || v instanceof OMap || v instanceof OSet || v instanceof PyObject); }
  copy(v){
    if (v === null || typeof v !== 'object') return v;
    const c = x => x !== null && typeof x === 'object' ? this.copy(x) : x;
    if (v instanceof PyList){ const l = v.clone(); for (const it of l.items) it.value = c(it.value); l.ct = v.ct; l.raw = v.raw; l.lessFn = v.lessFn; return l; }
    if (v instanceof PyTuple){ const t = new PyTuple(v.entry ? [v.entry.key, v.entry.value].map(c) : v.values.map(c)); t.ts = v.ts; return t; }
    if (v instanceof OMap || v instanceof OSet) return v.copy(c);
    if (v instanceof PyObject){ const o = new PyObject(v.klass); for (const [k, x] of v.attrs) o.attrs.set(k, c(x)); return o; }
    return v;
  }
  store(lv, v){ // containers are overwritten in place, so pointers to them stay valid
    const cur = lv.get();
    if (cur !== null && typeof cur === 'object' && cur !== v && this.isCopied(v)) return this.into(cur, v, lv);
    lv.set(v); return v;
  }
  into(cur, v, lv){
    if (cur instanceof PyList && v instanceof PyList){ cur.setItems(v.items); if (!cur.et) cur.et = v.et; if (v.lessFn) cur.lessFn = v.lessFn; return cur; }
    if (cur instanceof PyObject && v instanceof PyObject && cur.klass === v.klass){ for (const [k, x] of v.attrs) cur.attrs.set(k, x); return cur; }
    if ((cur instanceof OMap && v instanceof OMap) || (cur instanceof OSet && v instanceof OSet)){ cur.take(v); return cur; }
    if (cur instanceof PyTuple && v instanceof PyTuple){ cur.values = v.values; if (cur.entry){ cur.entry.value = v.values[1]; cur.dict.ver++; } return cur; }
    if (lv) lv.set(v);
    return v;
  }
  smart(T){ return T.n === 'shared_ptr' || T.n === 'unique_ptr' || T.n === 'weak_ptr'; }
  convObj(T, v){
    if (T.p || T.arr){ if (v === 0) return null; if (T.p && v instanceof PyList && v.raw) return new Iter(v, 0); return v; }
    if (T.fn || this.smart(T) || T.n === 'auto') return T.n === 'auto' && v instanceof PyTuple && v.entry && !T.r ? this.copy(v) : v;
    if (T.n === 'string'){ if (v instanceof PyList && v.raw) return this.cstr(v); if (v instanceof PyObject || isNumeric(v)) throw this.compileError(`cannot convert ${this.short(v)} to string`); return v; }
    if (v instanceof PyTuple && (T.n === 'pair' || T.n === 'tuple') && T.a.length){ if (v.ts !== T.a){ v.values = v.values.map((x, i) => this.conv(T.a[i], x)); if (v.entry) v.values[1] = v.entry.value; v.ts = T.a; } return v; }
    if (v instanceof PyList){ if (LISTS.has(T.n)){ if (v.brace) return this.listOf(T, v.values.map(x => this.conv(T.a[0], x))); if (T.a[0]) v.et = T.a[0]; } else if (v.brace && (this.isMap(T) || this.isSet(T))) return this.fill(this.makeV(T, []), v.values); return v; }
    if (!(v instanceof PyObject) && v !== null && v !== UNINIT){ const k = this.classNamed(T.n, this.globals); if (k && k.over.has('<init>')) return this.construct(k, [{ v }], null); if (T.n === 'double') return v; }
    return v;
  }
  isMap(T){ return /^(unordered_)?(multi)?map$/.test(T.n); } isSet(T){ return /^(unordered_)?(multi)?set$/.test(T.n); }
  def(T, zero){
    if (T.p || this.smart(T)) return zero || this.smart(T) ? null : UNINIT;
    if (T.fn || T.n === 'function') return null;
    if (this.numType(T)) return zero ? this.conv(T, 0) : UNINIT;
    if (T.n === 'auto' || T.n === 'iterator') return UNINIT;
    if (this.isGeneric(T) && !this.classNamed(T.n, this.globals)) return zero ? 0 : UNINIT;
    return this.makeV(T, [], zero);
  }
  listOf(T, vals){ const l = new PyList(vals); l.ct = T.n === 'initializer_list' ? 'vector' : T.n; l.et = T.a[0]; l.roleHint = HINT[T.n] || null; if (T.n === 'priority_queue') l.lessFn = this.less; return l; }
  lessOf(T, arg){ // ordering given as a template argument or constructor argument
    if (arg) return (a, b) => this.truthy(this.callback(arg, [a, b], null, true));
    if (!T || T.n === 'less') return this.less;
    if (T.n === 'greater') return (a, b) => this.cmp(a, b) > 0;
    const k = this.classNamed(T.n, this.globals);
    if (k){ const o = this.construct(k, [], null); return (a, b) => this.truthy(this.callback(o, [a, b], null, true)); }
    if (T.n === 'decltype'){ const f = this.eval(T.x, this.frame ? this.frame.scope : this.globals); if (f) return this.lessOf(null, f); }
    throw this.compileError(`the comparator ${T.n} is not known`);
  }
  makeV(T, vals, zero, line){ // construct from evaluated arguments
    const E = T.a[0], n = vals.length, a = vals[0], b = vals[1];
    const range = () => this.seq(a, b).slots.map(s => this.conv(E, this.copy(s.value)));
    if (T.p){ return n ? a : null; }
    if (this.numType(T)) return n ? this.conv(T, a) : this.conv(T, 0);
    if (T.n === 'string'){
      if (!n) return ''; if (typeof a === 'string') return n > 1 ? a.substr(num(b), n > 2 ? num(vals[2]) : undefined) : a;
      if (isNumeric(a) && n === 2) return charStr(cast('char', b)).repeat(this.count(a));
      if (a instanceof Iter) return this.seq(a, b).slots.map(s => charStr(s.value)).join('');
      if (a instanceof PyList) return a.raw && !a.brace ? this.cstr(a) : a.values.map(charStr).join('');
      throw this.compileError('cannot make a string from ' + this.short(a));
    }
    if (T.n === 'array'){ const size = this.count(this.eval(T.a[1].expr || T.a[1], this.globals)); return this.listOf(T, Array.from({ length: size }, () => this.def(E, zero))); }
    if (T.n === 'priority_queue'){
      let vs = [], f = null; if (a instanceof Iter) { vs = range(); f = vals[2]; } else if (n){ f = a instanceof PyList ? null : a; const src = a instanceof PyList ? a : b; if (src) vs = src.values; }
      const l = this.listOf(T, vs); l.lessFn = this.lessOf(T.a[2], f); if (vs.length) Heap.cppMake(l, l.lessFn); return l;
    }
    if (LISTS.has(T.n)){
      if (!n) return this.listOf(T, []);
      if (a instanceof Iter && n >= 2) return this.listOf(T, range());
      if (a instanceof PyList){ const c = this.copy(a); return this.listOf(T, c.values.map(x => this.conv(E, x))); }
      const size = this.count(a);
      if (size > this.rec.limits.maxCells) throw new (req('./trace.js', 'VizTrace').LimitError)('memory', `A container of ${size} values is over the memory limit (${this.rec.limits.maxCells}).`);
      return this.listOf(T, Array.from({ length: size }, () => n > 1 ? this.copy(this.conv(E, b)) : this.def(E, true)));
    }
    const map = this.isMap(T), set = this.isSet(T);
    if (map || set){
      const un_ = T.n.startsWith('unordered'), multi = T.n.includes('multi'), K = T.a[0];
      const fnArg = !un_ && n && !(a instanceof Iter) && !(a instanceof OMap) && !(a instanceof OSet) && !(a instanceof PyList) ? a : null;
      let o;
      if (un_){ const HT = map ? T.a[2] : T.a[1], hk = HT && this.classNamed(HT.n, this.globals), h = hk && this.construct(hk, [], null); o = { mode: 'cpp', multi, ks: k => this.ks(k), hash: h ? k => big(this.callback(h, [k], null, true)) : CR.cppHash }; if (n && isNumeric(a)) o.cap = 0; }
      else { const less = this.lessOf(map ? T.a[2] : T.a[1], fnArg); o = { mode: 'sorted', multi, cmp: (x, y) => less(x, y) ? -1 : less(y, x) ? 1 : 0, ks: k => this.ks(k) }; }
      const c = map ? new OMap(o) : new OSet(o);
      if (map){ c.kt = K; c.vt = T.a[1]; } else c.et = K;
      c.ct = T.n;
      if (a instanceof Iter){ const s = this.seq(a, b).slots; if (un_) c.ord.reserve(s.length); this.fill(c, s.map(x => this.copy(x.value))); }
      else if (a instanceof PyList) this.fill(c, a.values); else if (a instanceof OMap || a instanceof OSet) return a.copy(x => this.copy(x));
      return c;
    }
    if (T.n === 'pair' || T.n === 'tuple'){ if (n === 1 && a instanceof PyTuple) return this.conv(T, this.copy(a)); const t = new PyTuple(T.a.length ? T.a.map((E, i) => i < n ? this.conv(E, vals[i]) : this.def(E, true)) : vals); t.ts = T.a.length ? T.a : null; return t; }
    if (/stream$/.test(T.n)) return new Stream('str', n ? a : '');
    if (T.n === 'greater') return new NativeFn('greater', ([x, y]) => this.cmp(x, y) > 0);
    if (T.n === 'less') return new NativeFn('less', ([x, y]) => this.cmp(x, y) < 0);
    if (T.n === 'hash') return new NativeFn('hash', ([x]) => ul(BigInt.asUintN(64, BigInt(CR.cppHash(x)))));
    if (T.n === 'function') return n ? a : null;
    if (this.smart(T)) return n ? a : null;
    if (T.n === 'mt19937' || T.n === 'random_device' || T.n === 'bitset' || T.n === 'uniform_int_distribution') throw this.compileError(`std::${T.n} is not supported`);
    const k = this.classNamed(T.n, this.frame ? this.frame.scope : this.globals) || this.builtinClass(T.n);
    if (k) return this.construct(k, vals.map(v => ({ v })), line);
    if (T.n === 'auto' || this.isGeneric(T)) return n ? a : zero ? 0 : UNINIT;
    throw this.compileError(`the type ${T.n} is not supported`);
  }
  count(v){ const x = num(v); if (x < 0 || x > 1e9) throw ub(`container size ${x} is out of range`); return x; }
  fill(c, vals){ for (const v of vals) if (c instanceof OMap){ const [k, x] = v.values; if (c.ord.multi || !c.has(this.conv(c.kt, k))) c.set(this.conv(c.kt, k), this.conv(c.vt, x)); } else c.add(this.conv(c.et, v)); return c; }
  make(T, nodes, sc, line){
    if (nodes.length === 1 && nodes[0].type === 'InitList' && !this.classNamed(T.n, sc)) return this.build(T, nodes[0], sc);
    const k = !T.p && !this.numType(T) && this.classNamed(T.n, sc);
    if (k) return this.construct(k, nodes.map(a => this.prep(a, sc)), line);
    const E = T.a[0], fillT = LISTS.has(T.n) && nodes.length === 2 && nodes[1].type === 'InitList' ? E : null;
    return this.makeV(T, nodes.map((a, i) => this.evalTo(T.n === 'pair' || T.n === 'tuple' ? T.a[i] : i === 1 ? fillT : null, a, sc)), true, line);
  }
  build(T, n, sc){
    const xs = n.items;
    if (!T || T.n === 'auto' || (this.isGeneric(T) && !this.classNamed(T.n, sc))){ const l = new PyList(xs.map(x => this.evalTo(null, x, sc))); l.brace = true; l.ct = 'vector'; return l; }
    if (T.p || this.numType(T) || T.fn || this.smart(T)) return xs.length ? this.evalTo(T, xs[0], sc) : this.def(T, true);
    if (T.n === 'string') return xs.length === 1 && xs[0].type !== 'Chr' ? this.evalTo(T, xs[0], sc) : xs.map(x => { const v = this.eval(x, sc); return typeof v === 'string' ? v : charStr(cast('char', v)); }).join('');
    if (T.n === 'array'){ const l = this.makeV(T, [], true); const ys = xs.length === 1 && xs[0].type === 'InitList' && !this.isAgg(T.a[0]) ? xs[0].items : xs; ys.forEach((x, i) => { l.items[i].value = this.evalTo(T.a[0], x, sc); }); return l; }
    if (LISTS.has(T.n)){
      if (!xs.length) return this.makeV(T, []);
      if (xs.length === 1 && xs[0].type !== 'InitList'){ const v = this.eval(xs[0], sc); if (v instanceof PyList && !(LISTS.has(T.a[0].n))) return this.conv(T, this.copy(v)); return this.listOf(T, [this.conv(T.a[0], this.aliases(xs[0]) ? this.copy(v) : v)]); }
      if (xs.length === 2 && xs[0].type === 'Call'){ const a = this.eval(xs[0], sc); if (a instanceof Iter) return this.makeV(T, [a, this.eval(xs[1], sc)]); return this.listOf(T, [this.conv(T.a[0], a), this.evalTo(T.a[0], xs[1], sc)]); }
      return this.listOf(T, xs.map(x => this.evalTo(T.a[0], x, sc)));
    }
    if (this.isMap(T)){ const m = this.makeV(T, []); if (T.n.startsWith('unordered')) m.ord.reserve(xs.length); const P = { n: 'pair', a: [T.a[0], T.a[1]], p: 0 }; return this.fill(m, xs.map(x => this.evalTo(P, x, sc))); }
    if (this.isSet(T)){ const m = this.makeV(T, []); if (T.n.startsWith('unordered')) m.ord.reserve(xs.length); return this.fill(m, xs.map(x => this.evalTo(T.a[0], x, sc))); }
    if (T.n === 'pair' || T.n === 'tuple') return this.make(T, xs, sc);
    const k = this.classNamed(T.n, sc);
    if (k) return this.construct(k, xs.map(a => this.prep(a, sc)), n.line);
    return this.make(T, xs, sc);
  }
  isAgg(T){ return T && !T.p && !this.numType(T) && T.n !== 'string'; }
  initial(d, T, sc, zero){
    zero = zero || sc === this.globals;
    if (d.dims) return this.rawArray(d, T, sc, zero);
    if (d.init) return this.evalTo(T, d.init, sc);
    if (d.args) return this.make(T, d.args, sc, d.line);
    return this.def(T, zero);
  }
  rawArray(d, T, sc, zero){
    const dims = d.dims.map(x => x === null ? null : this.count(this.eval(x, sc)));
    let total = 1; for (const x of dims) total *= x || 1;
    if (total > this.rec.limits.maxCells) throw new (req('./trace.js', 'VizTrace').LimitError)('memory', `An array of ${total} values is over the memory limit (${this.rec.limits.maxCells}).`);
    const rec = (k, init) => {
      let vals;
      if (init && init.type === 'Str'){ vals = Array.from(init.v + '\0', c => ch(c.charCodeAt(0))); }
      else {
        const its = init ? init.items : [], n = dims[k] === null ? its.length : dims[k];
        const blank = zero || !!init;
        vals = Array.from({ length: n }, (_, i) => k + 1 < dims.length ? rec(k + 1, its[i] || (init ? { items: [] } : null)) : its[i] ? this.evalTo(T, its[i], sc) : this.def(T, blank));
      }
      const l = new PyList(vals); l.raw = true; l.et = T; l.ct = 'raw'; return l;
    };
    return rec(0, d.init || null);
  }
  step(cur, d, n){ if (cur instanceof Iter) return cur.move(d); if (cur instanceof PyObject){ const r = this.overloaded(d > 0 ? '++' : '--', cur, null, n); if (r !== undefined) return r; } throw this.compileError(`${n.op} cannot be used on ${this.short(cur)}`); }

  /* ---------- declarations ---------- */
  destructure(d, sc, n){
    const src = d.init || d.args[0], T = d.T;
    const pre = this.prep(src, sc), v = pre.ref && !T.r ? this.copy(pre.v) : pre.v;
    this.spread(d.names, v, sc);
    this.emit('ASSIGN', d.line, `[${d.names.join(', ')}] = ${this.short(v)}`, { vars: d.names });
  }
  spread(names, v, sc){
    const lvs = v instanceof PyTuple ? v.values.map((_, i) => new TupLV(v, i, v.ts && v.ts[i])) : v instanceof PyList ? v.items.map(it => new ItemLV(v, it, v.et)) : v instanceof PyObject ? [...v.attrs.keys()].map(k => this.fieldLV(v, k)) : null;
    if (!lvs || lvs.length !== names.length) throw this.compileError(`${names.length} names cannot be bound to ${this.short(v)}`);
    names.forEach((x, i) => sc.vars.set(x, lvs[i]));
  }
  elements(src, n, sc){
    if (typeof src === 'string'){ const lv = this.isPlace(n.iter, sc) ? this.lv(n.iter, sc) : new Cell(src); const r = { count: src.length, src, pos: -1, next: () => { const s = lv.get(); if (++r.pos >= s.length) return null; r.src = s; return new CharLV(lv, r.pos); } }; return r; }
    if (src instanceof PyList) return this.listElems(src);
    if (src instanceof OMap) return this.slotElems(src, e => new Cell(pairOf(src, e)));
    if (src instanceof OSet) return this.slotElems(src, e => new Cell(e.value, src.et));
    if (src instanceof PyObject){ const b = un(this.callOver(src.klass.find('begin'), ptr(src), [], n.line, 'begin')), e = un(this.callOver(src.klass.find('end'), ptr(src), [], n.line, 'end')); let it = b; return { pos: -1, next: () => { if (this.eq(it, e)) return null; const lv = it.lv(this); it = it.move(1); return lv; } }; }
    throw this.compileError(`${this.short(src)} cannot be used in a range-based for`);
  }
  bindEach(n, lv, s){
    const d = n.decl.decls[0], T = d.T;
    if (d.names){ const v = lv.get(); this.spread(d.names, T.r ? v : this.copy(v), s); return `[${d.names.join(', ')}] = ${this.short(v)}`; }
    s.vars.set(d.name, T.r ? lv : new Cell(this.conv(T, this.isCopied(lv.get()) ? this.copy(lv.get()) : lv.get()), T, d.name));
    return `${d.name} = ${this.short(lv.get())}`;
  }
  caseMatches(v, t, sc){ return this.eq(v, this.eval(t, sc)); }
  defineEnum(n, sc, outer){
    let next = 0; const k = n.name ? new CClass(n.name, { members: [], bases: [], kind: 'enum' }) : null;
    if (k){ k.scope = sc; this.classes.set(n.name, k); }
    for (const it of n.items){ const v = it.init ? num(this.eval(it.init, sc)) : next; next = v + 1; const c = new Cell(v, null, it.name); (outer ? outer.statics : this.enums || (this.enums = new Map())).set(it.name, c); if (k) k.statics.set(it.name, c); }
  }
  catches(h, v){
    if (!h.types) return true;
    const T = h.types[0], nt = this.numType(T);
    if (v instanceof PyObject){ const k = this.classNamed(T.n, this.globals) || this.builtinClass(T.n); return !!k && v.klass.isA(k); }
    if (nt) return tag(v) === nt; if (typeof v === 'string') return T.n === 'string' || T.p > 0; return false;
  }
  bindCatch(h, v, s){ if (h.name) s.vars.set(h.name, new Cell(v, h.types[0], h.name)); }
  excObject(e){ const o = new PyObject(this.builtinClass(e.type) || this.builtinClass('runtime_error')); o.attrs.set('message', e.message); return o; }
  thrown(v){ return new Thrown(v, v instanceof PyObject && v.klass.exc ? v.attrs.get('message') : this.repr(v)); }
  prologue(fn, sc, line){
    const o = sc.self.o, k = fn.owner, inits = fn.node.inits || [];
    const del = inits.find(i => i.name === k.name);
    if (del){ this.initObject(o, k, del.args.map(a => this.prep(a, sc)), line); return; }
    if (k.base){ const b = inits.find(i => i.name === k.base.name); if (b || !k.base.native) this.initObject(o, k.base, b ? b.args.map(a => this.prep(a, sc)) : [], line); else k.base.native(o, []); }
    this.initFields(o, k, sc, [], inits);
  }
  initFields(o, k, sc, args, inits){
    sc = sc || this.objScope(o, k);
    for (const f of k.fields){
      if (!f.name) continue;
      const i = inits && inits.find(i => i.name === f.name);
      let v;
      if (i){ const x = i.args; v = f.T.r ? this.prep(x[0], sc).v : x.length === 1 ? this.evalAs(f.T, x[0], sc) : this.make(f.T, x, sc, i.line); }
      else v = this.initial(f, f.T, sc, !fnHasCtor(k));
      o.attrs.set(f.name, v);
    }
  }
  evalAs(T, n, sc){ // member(x): construct, so vector<int> v(n) makes n elements
    if (n.type === 'InitList') return this.build(T, n, sc);
    if (T.p || this.numType(T)) return this.evalTo(T, n, sc);
    const v = this.eval(n, sc), c = this.isCopied(v) && this.aliases(n) ? this.copy(v) : v;
    return this.isAgg(T) && isNumeric(v) ? this.makeV(T, [v], true) : this.conv(T, c);
  }
  selfRef(o){ return o instanceof Ptr ? o : ptr(o); }
  functorOf(o){ return o.klass.find('operator()'); }

  /* ---------- expressions ---------- */
  ident(name){
    if (name in CONST) return CONST[name];
    if (this.enums && this.enums.has(name)) return this.enums.get(name).get();
    switch (name){
      case 'cout': return this.cout; case 'cerr': case 'clog': return this.cerr || (this.cerr = new Stream('err')); case 'cin': return this.cin;
      case 'endl': return '\n'; case 'ends': return '\0'; case 'flush': return '';
      case 'fixed': return new Manip(s => { s.fix = true; }); case 'boolalpha': return new Manip(s => { s.alpha = true; }); case 'noboolalpha': return new Manip(s => { s.alpha = false; }); case 'left': return new Manip(s => { s.left = true; }); case 'right': return new Manip(s => { s.left = false; });
      case 'ignore': return null; case 'defaultfloat': return new Manip(s => { s.fix = false; });
    }
    const g = this.funcs.get(name); if (g) return g[0];
    if (FN1.has(name)) return new NativeFn(name, a => this.func1(name, a));
    return undefined;
  }
  evalMore(n, sc){
    switch (n.type){
      case 'Make': return n.brace ? this.build(n.T, { items: n.args, line: n.line }, sc) : this.make(n.T, n.args, sc, n.line);
      case 'InitList': return this.build(null, n, sc);
      case 'Sizeof': { const t = n.T ? (n.T.p ? 'ptr' : this.numType(n.T)) : null; if (t) return ul({ char: 1, bool: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, float: 4 }[t] || 8); const v = n.x ? this.eval(n.x, sc) : null; if (v instanceof PyList && v.raw){ const sz = l => l.items.length * (l.items[0] && l.items[0].value instanceof PyList ? sz(l.items[0].value) : { char: 1, bool: 1, short: 2, int: 4 }[this.numType(l.et)] || 8); return ul(sz(v)); } const nt = tag(v); return ul({ char: 1, bool: 1, short: 2, int: 4, uint: 4, float: 4 }[nt] || 8); }
      case 'Scope': { const c = this.scopeLV(n, sc); if (c) return c.get(); break; }
    }
    throw this.compileError(`'${this.txt(n)}' is not supported`);
  }
  scopeLV(n, sc){
    const k = this.classNamed(n.owner, sc);
    if (k){ const c = k.static_(n.name); if (c) return c; const m = k.find(n.name); if (m) return new Cell(m[0]); }
    if (n.name === 'npos') return new Cell(ul(-1));
    if (n.owner === 'chrono' || n.owner === 'ios' || n.owner === 'ios_base') return new Cell(0);
    throw this.compileError(`${n.owner}::${n.name} is not supported`);
  }
  scopeCall(n, sc){
    const { owner, name, T } = n.f, k = this.classNamed(owner, sc);
    if (k){ const m = k.find(name); if (m){ const s = sc.selfScope(); return this.callOver(m, s ? s.self : null, n.args.map(a => this.prep(a, sc)), n.line, name); } }
    if (owner === 'numeric_limits'){
      const t = this.numType(T.a[0]), mx = { int: 2147483647, long: 9223372036854775807n, double: dbl(Number.MAX_VALUE), uint: cast('uint', 4294967295), ulong: ul(-1), char: ch(127), short: cast('short', 32767), float: CONST.FLT_MAX }[t], mn = { int: -2147483648, long: -9223372036854775808n, double: 2.2250738585072014e-308, uint: cast('uint', 0), ulong: ul(0), char: ch(-128), short: cast('short', -32768) }[t];
      if (name === 'max') return mx; if (name === 'min') return mn; if (name === 'lowest') return t === 'double' ? dbl(-Number.MAX_VALUE) : mn; if (name === 'infinity') return Infinity;
    }
    if (owner === 'ios' || owner === 'ios_base') return null;
    if (owner === 'ranges' || owner === 'views'){ const args = n.args.map(a => this.prep(a, sc)); if (args[0].v instanceof PyList || typeof args[0].v === 'string'){ const c = args[0].lv && typeof args[0].v === 'string' ? new StrRef(args[0].lv) : args[0].v; return this.algo(name, [Iter.begin(c), Iter.end(c), ...args.slice(1).map(a => a.v)], n, []); } }
    throw this.compileError(`${owner}::${name} is not supported`);
  }
  derefLV(v, n){
    if (v === null) throw ub(`null pointer dereference: ${this.txt(n.x)}`);
    if (v instanceof Iter) return v.lv(this);
    if (v instanceof VPtr) return v.lv;
    if (v instanceof Ptr) return new ObjLV(v.o, (o, x) => this.into(o, x));
    if (v instanceof PyList && v.raw) return new Iter(v, 0).lv(this);
    if (v instanceof PyObject){ const r = this.overloaded1('*', v, n); if (r !== undefined) return r instanceof LV ? r : new Cell(r); }
    throw this.compileError(`${this.txt(n.x)} is not a pointer`);
  }
  overloaded1(op, v, n){ const m = v.klass.find('operator' + op), z = m && m.filter(f => !f.params.length); return z && z.length ? this.callOver(z, ptr(v), [], n.line, 'operator' + op) : undefined; }
  unary(n, sc){
    if (n.op === '&'){
      const lv = this.lv(n.x, sc), v = lv.get();
      if (v instanceof PyObject || (v instanceof PyList && !(lv instanceof Cell && v.raw && false)) || v instanceof OMap || v instanceof OSet || v instanceof PyTuple) return ptr(v);
      if (lv instanceof ItemLV) return new Iter(lv.l, lv.l.items.indexOf(lv.it));
      if (v instanceof Fn) return v;
      return new VPtr(lv);
    }
    if (n.op === '*'){ this.wasRef = true; return this.read(this.derefLV(this.eval(n.x, sc), n).get(), n); }
    if (n.op === 'delete'){ this.eval(n.x, sc); return null; }
    return super.unary(n, sc);
  }
  unaryMore(n, v){ if (v instanceof PyObject){ const r = this.overloaded1(n.op, v, n); if (r !== undefined) return un(r); } if (n.op === '-' || n.op === '+'){ if (typeof v === 'boolean') return n.op === '-' ? -v : +v; } throw this.compileError(`'${n.op}' cannot be used on ${this.short(v)}`); }
  memberLV(n, sc){
    if (n.arrow){
      let o = this.eval(n.o, sc);
      if (o === null) throw this.nullAccess(n, n.name);
      if (o instanceof PyObject){ const r = this.overloaded1('->', o, n); if (r !== undefined) o = un(r); }
      if (o instanceof Iter) o = o.lv(this).get();
      if (o.isPtr) o = o.target(); if (o instanceof VPtr) o = o.lv.get();
      if (o instanceof PyObject && o.attrs.has(n.name)) return this.fieldLV(o, n.name);
      if (o instanceof PyTuple) return new TupLV(o, n.name === 'first' ? 0 : 1, o.ts && o.ts[n.name === 'first' ? 0 : 1]);
      return new Cell(this.member(o, n.name, n));
    }
    return super.memberLV(n, sc);
  }
  member(o, name){ throw this.compileError(`${o instanceof PyObject ? o.klass.name : this.short(o)} has no member '${name}'`); }
  indexLV(n, sc, read){
    const olv = this.isPlace(n.o, sc) ? this.lv(n.o, sc) : null;
    let o = olv ? this.read(olv.get(), n.o) : this.eval(n.o, sc);
    if (o === null) throw this.nullAccess(n, '[]');
    if (o instanceof OMap){ const k = this.evalTo(o.kt, n.i, sc); let e = o.entry(k); if (!e) e = o.set(k, this.def(o.vt, true)); return new EntryLV(o, e); }
    if (o instanceof PyObject){ const m = o.klass.find('operator[]'); if (!m) throw this.compileError(`${o.klass.name} has no operator[]`); const r = this.callOver(m, ptr(o), [this.prep(n.i, sc)], n.line, 'operator[]'); return r instanceof LV ? r : new Cell(r); }
    const iv = this.eval(n.i, sc), i = num(iv);
    if (typeof o === 'string'){
      if (!(i >= 0 && i < o.length)){ if (i === o.length) return new Cell(ch(0)); throw ub(`index ${CR.raw(iv)} is out of range for a string of length ${o.length}`); }
      this.rec.access(o, i, read ? 0 : 1, this.names(n.i));
      return olv ? new CharLV(olv, i) : new Cell(ch(o.charCodeAt(i)));
    }
    if (o instanceof PyList) return this.item(o, i, n, read ? 0 : 1, iv);
    if (o instanceof Iter) return o.move(i).lv(this);
    if (o instanceof Ptr && o.o instanceof PyList) throw this.compileError('indexing a pointer to a container; dereference it first');
    if (o instanceof OSet) throw this.compileError('a set cannot be indexed');
    throw this.compileError(`${this.txt(n.o)} cannot be indexed`);
  }
  item(o, i, n, w, iv){
    if (!(i >= 0 && i < o.items.length)) throw ub(`index ${iv === undefined ? i : CR.raw(iv)} is out of range for ${o.ct === 'raw' ? 'an array' : 'a ' + (o.ct || 'vector')} of size ${o.items.length}`);
    this.rec.access(o, i, w, this.names(n.i || n.args[0]));
    return new ItemLV(o, o.items[i], o.et);
  }
  binopObj(op, a, b, n){
    if (a instanceof Stream){
      if (op === '<<'){ if (b instanceof PyObject){ const r = this.overloaded('<<', a, b, n); if (r !== undefined) return a; } return this.put(a, b); }
    }
    if (a instanceof PyObject || b instanceof PyObject){
      let r = this.overloaded(op, a, b, n); if (r !== undefined) return r;
      if (op === '!='){ r = this.overloaded('==', a, b, n); if (r !== undefined) return !this.truthy(r); }
      if (op === '>'){ r = this.overloaded('<', b, a, n); if (r !== undefined) return r; }
      throw this.compileError(`operator${op} is not defined for ${this.short(a)} and ${this.short(b)}`);
    }
    if (a instanceof PyList && a.raw && a.et && a.et.n === 'char') a = this.cstr(a);
    if (op === '==') return this.eq(a, b);
    if (op === '!=') return !this.eq(a, b);
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')){
      const s = v => typeof v === 'string' ? v : isChar(v) ? charStr(v) : null, x = s(a), y = s(b);
      if (x === null || y === null) throw this.compileError(`cannot add ${this.short(a)} and ${this.short(b)}; use to_string() or a char`);
      return x + y;
    }
    if (a instanceof PyList && a.raw) a = new Iter(a, 0);
    if (a instanceof Iter){
      if (op === '-' && b instanceof Iter) return BigInt((a.pos() - b.pos()) * (a.rev ? -1 : 1));
      if ((op === '+' || op === '-') && isNumeric(b)) return a.move(op === '+' ? num(b) : -num(b));
    }
    if (b instanceof Iter && op === '+' && isNumeric(a)) return b.move(num(a));
    if (['<', '>', '<=', '>='].includes(op)){ const c = this.cmp(a, b); return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0; }
    throw this.compileError(`'${op}' cannot be used on ${this.short(a)} and ${this.short(b)}`);
  }
  eval(n, sc){ // cin >> x needs the place, not the value
    if (n.type === 'Bin' && n.op === '>>'){
      const l = this.eval(n.l, sc);
      if (l instanceof Stream) return this.get_(l, this.lv(n.r, sc));
      return this.binop('>>', l, this.eval(n.r, sc), n);
    }
    return super.eval(n, sc);
  }
  compound(op, cur, r, n){
    if (cur instanceof PyObject){ const x = this.overloaded(op + '=', cur, r, n); if (x !== undefined) return cur; }
    if (typeof cur === 'string' && op === '+'){ if (typeof r === 'string') return cur + r; if (isNumeric(r)) return cur + charStr(cast('char', r)); }
    return this.binop(op, cur, r, n);
  }
  castTo(T, v){
    if (this.numType(T) && v && (v instanceof Ptr || v instanceof PyObject)) return v;
    return this.conv(T, v);
  }
  lambda(n, sc){
    let scope = sc; const byVal = n.def === '=' || n.caps.some(c => !c.ref);
    if (byVal){
      scope = new Scope(sc); const s = scope;
      if (n.def === '='){ s.parent = this.globals; const me = sc.selfScope(); if (me){ s.self = me.self; s.klass = me.klass; } const seen = new Set(); for (let p = sc; p && p !== this.globals; p = p.parent) for (const [k, c] of p.vars) if (!seen.has(k)){ seen.add(k); s.vars.set(k, new Cell(this.copy(c.get()), c.T, k)); } }
      for (const c of n.caps){ const lv = c.init ? null : this.lookup(c.name, sc); if (!c.init && !lv) throw this.compileError(`'${c.name}' was not declared`); s.vars.set(c.name, c.ref ? lv : new Cell(c.init ? this.evalTo(null, c.init, sc) : this.copy(lv.get()), c.init ? null : lv.T, c.name)); }
    }
    return new Fn('(lambda)', n, scope, { lambda: true });
  }
  create(n, sc){
    if (n.type === 'NewArr'){
      const d = { dims: n.dims, init: n.init && n.init.items ? n.init : null };
      return new Iter(this.rawArray(d, n.T, sc, !!n.init), 0);
    }
    const v = n.brace ? this.build(n.T, { items: n.args, line: n.line }, sc) : this.make(n.T, n.args, sc, n.line);
    return v !== null && typeof v === 'object' && (v instanceof PyObject || this.isCopied(v)) ? ptr(v) : new VPtr(new Cell(v, n.T));
  }
  superCall(name){ throw this.compileError(`the base class has no method '${name}'`); }
  classCall(k, name){ throw this.compileError(`${k.name} has no method '${name}'`); }
  staticCall(){ return undefined; }

  /* ---------- container methods ---------- */
  size(n){ return ul(n); }
  method(o, name, n, sc, olv, self){
    if (n.f.arrow){ if (o instanceof Iter) o = o.lv(this).get(); else if (o instanceof VPtr){ olv = o.lv; o = olv.get(); } if (o && o.isPtr) o = o.target(); if (o instanceof PyObject){ const m = o.klass.find(name); if (m) return this.callOver(m, ptr(o), n.args.map(a => this.prep(a, sc)), n.line, name); } }
    if (o instanceof Ptr && !n.f.arrow && (name === 'get' || name === 'reset' || name === 'use_count')) return name === 'get' ? o : name === 'reset' ? (olv.set(null), null) : 1;
    const V = (i, T) => { const a = n.args[i]; return a.type === 'InitList' ? this.build(T || null, a, sc) : this.conv(T, this.eval(a, sc)); };
    const N = i => num(this.eval(n.args[i], sc)), argc = n.args.length, st = k => this.rec.stat(o.id, k);
    if (typeof o === 'string') return this.strMethod(o, name, n, sc, olv, V, N, argc);
    if (o instanceof PyList) return this.listMethod(o, name, n, sc, V, N, argc, st);
    if (o instanceof OMap || o instanceof OSet) return this.treeMethod(o, name, n, sc, V, N, argc);
    if (o instanceof Stream){
      switch (name){
        case 'str': if (argc){ o.buf = V(0); o.pos = 0; o.ok = true; return null; } return o.buf;
        case 'tie': case 'sync_with_stdio': case 'clear': case 'ignore': if (name === 'clear') o.ok = true; if (name === 'ignore') o.pos++; return null;
        case 'get': { const c = o.buf[o.pos++]; if (c === undefined){ o.ok = false; return -1; } return c.charCodeAt(0); } case 'peek': return o.pos < o.buf.length ? o.buf.charCodeAt(o.pos) : -1;
        case 'good': return o.ok; case 'eof': return o.pos >= o.buf.length; case 'fail': return !o.ok; case 'precision': o.prec = N(0); return null;
      }
    }
    if (o instanceof PyTuple && name === 'swap'){ const p = this.prep(n.args[0], sc).v, t = o.values; o.values = p.values; p.values = t; return null; }
    if (o instanceof PyObject && o.klass.isA && name === 'what') return o.attrs.get('message');
    throw this.compileError(`'${name}' is not a supported method of ${o instanceof PyObject ? o.klass.name : this.short(o)}`);
  }
  strMethod(s, name, n, sc, olv, V, N, argc){
    const set = v => { if (!olv) return v; olv.set(v); return v; };
    const upd = (v, r) => { set(v); this.op('UPDATE', n, null, r === undefined ? v : r); return r === undefined ? null : r; };
    const str = v => typeof v === 'string' ? v : charStr(cast('char', v)), pos = i => i < 0 ? ul(-1) : ul(i);
    switch (name){
      case 'size': case 'length': return ul(s.length);
      case 'empty': return s.length === 0;
      case 'push_back': return upd(s + str(V(0)));
      case 'pop_back': if (!s) throw ub('pop_back() on an empty string'); return upd(s.slice(0, -1));
      case 'append': { const a = V(0); return upd(s + (argc > 1 && isNumeric(a) ? str(V(1)).repeat(num(a)) : argc === 3 ? a.substr(N(1), N(2)) : str(a))), new Cell(olv ? olv.get() : s); }
      case 'back': case 'front': if (!s) throw ub(`${name}() on an empty string`); return olv ? new CharLV(olv, name === 'back' ? s.length - 1 : 0) : ch(s.charCodeAt(name === 'back' ? s.length - 1 : 0));
      case 'at': { const i = N(0); if (!(i >= 0 && i < s.length)) throw new RtError('out_of_range', `basic_string::at: __n (which is ${i}) >= this->size() (which is ${s.length})`); this.rec.access(s, i, 0, this.names(n.args[0])); return olv ? new CharLV(olv, i) : ch(s.charCodeAt(i)); }
      case 'substr': { const i = argc ? N(0) : 0; if (i > s.length || i < 0) throw new RtError('out_of_range', `basic_string::substr: __pos (which is ${i}) > this->size() (which is ${s.length})`); return argc > 1 ? s.substr(i, Math.min(N(1) < 0 ? s.length : N(1), s.length)) : s.slice(i); }
      case 'find': { const a = str(V(0)); return pos(s.indexOf(a, argc > 1 ? N(1) : 0)); }
      case 'rfind': { const a = str(V(0)); return pos(argc > 1 ? s.lastIndexOf(a, N(1)) : s.lastIndexOf(a)); }
      case 'find_first_of': case 'find_first_not_of': { const a = str(V(0)); for (let i = argc > 1 ? N(1) : 0; i < s.length; i++) if (a.includes(s[i]) === (name === 'find_first_of')) return ul(i); return ul(-1); }
      case 'find_last_of': case 'find_last_not_of': { const a = str(V(0)); for (let i = s.length - 1; i >= 0; i--) if (a.includes(s[i]) === (name === 'find_last_of')) return ul(i); return ul(-1); }
      case 'contains': return s.includes(str(V(0))); case 'starts_with': return s.startsWith(str(V(0))); case 'ends_with': return s.endsWith(str(V(0)));
      case 'compare': { const a = V(0); return s < a ? -1 : s > a ? 1 : 0; }
      case 'clear': return upd('');
      case 'insert': { const a = V(0); if (a instanceof Iter) return upd(s.slice(0, a.i) + str(V(1)) + s.slice(a.i)); const i = num(a), b = V(1); return upd(s.slice(0, i) + (isNumeric(b) ? str(V(2)).repeat(num(b)) : b) + s.slice(i)); }
      case 'erase': { if (!argc) return upd(''); const a = V(0); if (a instanceof Iter){ const e = argc > 1 ? V(1).i : a.i + 1; return upd(s.slice(0, a.i) + s.slice(e)); } const i = num(a); return upd(s.slice(0, i) + (argc > 1 ? s.slice(i + N(1)) : '')); }
      case 'replace': { const i = N(0); return upd(s.slice(0, i) + str(V(2)) + s.slice(i + N(1))); }
      case 'resize': { const k = N(0); return upd(k <= s.length ? s.slice(0, k) : s + (argc > 1 ? str(V(1)) : '\0').repeat(k - s.length)); }
      case 'assign': return upd(argc > 1 ? str(V(1)).repeat(N(0)) : V(0));
      case 'swap': { const p = this.prep(n.args[0], sc); const t = p.v; p.lv.set(s); return upd(t); }
      case 'reserve': case 'shrink_to_fit': return null; case 'capacity': return ul(Math.max(15, s.length));
      case 'c_str': case 'data': return s;
      case 'begin': case 'cbegin': return new Iter(new StrRef(olv || new Cell(s)), 0); case 'end': case 'cend': return new Iter(new StrRef(olv || new Cell(s)), s.length);
      case 'rbegin': return new Iter(new StrRef(olv || new Cell(s)), s.length - 1, true); case 'rend': return new Iter(new StrRef(olv || new Cell(s)), -1, true);
    }
    throw this.compileError(`std::string has no method '${name}'`);
  }
  listMethod(o, name, n, sc, V, N, argc, st){
    const E = o.et, a = o.items, ct = o.ct || 'vector';
    const A = (i = 0) => this.evalTo(E, n.args[i], sc);
    const emplace = () => argc === 1 && n.args[0].type !== 'InitList' && !this.classNamed((E || {}).n, sc) ? A() : argc || !E ? this.make(E || ST('auto'), n.args, sc, n.line) : this.def(E, true);
    const need = () => { if (!a.length) throw ub(`${name}() on an empty ${ct}`); };
    if (ct === 'priority_queue'){
      switch (name){
        case 'push': case 'emplace': { const v = name === 'push' ? A() : emplace(); o.push(v); Heap.cppPush(o, o.lessFn); st('push'); this.op('PUSH', n, o); return null; }
        case 'pop': { need(); const v = Heap.cppPop(o, o.lessFn); st('pop'); this.op('POP', n, o, v); return null; }
        case 'top': need(); this.rec.visit(o, 0, null); return new ItemLV(o, a[0], E);
      }
    }
    switch (name){
      case 'size': return ul(a.length); case 'empty': return a.length === 0;
      case 'push_back': case 'push': o.push(A()); st('pushBack'); this.op('PUSH', n, o); return null;
      case 'emplace_back': case 'emplace': if (name === 'emplace' && ct !== 'stack' && ct !== 'queue') break; o.push(emplace()); st('pushBack'); this.op('PUSH', n, o); return new ItemLV(o, o.items[o.items.length - 1], E);
      case 'push_front': case 'emplace_front': o.insert(0, name === 'push_front' ? A() : emplace()); st('pushFront'); this.op('PUSH', n, o); return null;
      case 'pop_back': { need(); const v = o.pop(); st('popBack'); this.op('POP', n, o, v); return null; }
      case 'pop_front': { need(); const v = o.pop(0); st('popFront'); this.op('POP', n, o, v); return null; }
      case 'pop': { need(); const v = ct === 'queue' ? o.pop(0) : o.pop(); st(ct === 'queue' ? 'popFront' : 'popBack'); this.op('POP', n, o, v); return null; }
      case 'top': case 'back': need(); this.rec.visit(o, a.length - 1, null); return new ItemLV(o, a[a.length - 1], E);
      case 'front': need(); this.rec.visit(o, 0, null); return new ItemLV(o, a[0], E);
      case 'at': { const i = N(0); if (!(i >= 0 && i < a.length)) throw new RtError('out_of_range', `vector::_M_range_check: __n (which is ${i}) >= this->size() (which is ${a.length})`); return this.item(o, i, n, 0); }
      case 'clear': o.setItems([]); this.op('UPDATE', n, o); return null;
      case 'begin': case 'cbegin': return Iter.begin(o); case 'end': case 'cend': return Iter.end(o);
      case 'rbegin': case 'crbegin': return Iter.byItem(o) ? new Iter(o, a[a.length - 1] || null, true) : new Iter(o, a.length - 1, true); case 'rend': case 'crend': return Iter.byItem(o) ? new Iter(o, null, true) : new Iter(o, -1, true);
      case 'resize': { const k = this.count(this.eval(n.args[0], sc)), v = argc > 1 ? A(1) : null; if (k < a.length) o.setItems(a.slice(0, k)); else while (o.items.length < k) o.push(argc > 1 ? this.copy(v) : this.def(E, true)); this.op('UPDATE', n, o); return null; }
      case 'assign': { const x = this.eval(n.args[0], sc); const l = argc === 1 ? this.conv({ n: 'vector', a: [E] }, x) : this.makeV({ n: 'vector', a: [E], p: 0 }, [x, x instanceof Iter ? this.eval(n.args[1], sc) : A(1)]); o.setItems(l.items); this.op('UPDATE', n, o); return null; }
      case 'reserve': case 'shrink_to_fit': return null; case 'capacity': return ul(a.length);
      case 'fill': { const v = A(); for (const it of a) it.value = this.copy(v); o.ver++; this.op('UPDATE', n, o); return null; }
      case 'data': return new Iter(o, 0);
      case 'insert': case 'emplace': {
        const at = this.eval(n.args[0], sc), p = at.pos();
        let vs; const x1 = n.args[1];
        if (argc === 3){ const f = this.eval(x1, sc); vs = f instanceof Iter ? this.seq(f, this.eval(n.args[2], sc)).slots.map(s => this.copy(s.value)) : Array.from({ length: num(f) }, () => A(2)); }
        else if (x1.type === 'InitList' && !this.isAgg(E)) vs = x1.items.map(x => this.evalTo(E, x, sc)); else vs = [A(1)];
        vs.forEach((v, i) => o.insert(p + i, v)); st('insert'); this.op('PUSH', n, o);
        return ct === 'list' ? new Iter(o, o.items[p]) : new Iter(o, p);
      }
      case 'erase': {
        const f = this.eval(n.args[0], sc), l = argc > 1 ? this.eval(n.args[1], sc) : null, p = f.pos(), q = l ? l.pos() : p + 1;
        const a = o.items; // evaluating the arguments may have reordered it
        if (p < 0 || q > a.length || p > q) throw ub('erase() with an iterator outside the container');
        const nx = a[q]; o.setItems(a.slice(0, p).concat(a.slice(q))); st('remove'); this.op('POP', n, o);
        return ct === 'list' ? new Iter(o, nx || null) : new Iter(o, p);
      }
      case 'swap': { const p = this.prep(n.args[0], sc).v, t = o.items; o.setItems(p.items); p.setItems(t); this.op('UPDATE', n, o); return null; }
      case 'splice': { // list::splice(pos, other[, it])
        const at = this.eval(n.args[0], sc), from = this.prep(n.args[1], sc).v; let mv = argc > 2 ? [this.eval(n.args[2], sc).i] : from.items.slice();
        if (argc > 3){ const f = from.items; mv = f.slice(f.indexOf(mv[0]), this.eval(n.args[3], sc).pos()); }
        if (argc === 3 && at.i === mv[0]) return null;
        from.setItems(from.items.filter(x => !mv.includes(x))); const p = at.i === null ? o.items.length : o.items.indexOf(at.i); o.setItems(o.items.slice(0, p).concat(mv, o.items.slice(p))); this.op('UPDATE', n, o); return null;
      }
      case 'sort': { const f = argc ? this.eval(n.args[0], sc) : null; this.sortSlots(o.items, f); o.ver++; this.op('SORT', n, o); return null; }
      case 'reverse': o.items.reverse(); o.ver++; this.op('SORT', n, o); return null;
      case 'remove': { const v = A(); o.setItems(a.filter(x => !this.eq(x.value, v))); this.op('POP', n, o); return null; }
    }
    throw this.compileError(`std::${ct} has no method '${name}'`);
  }
  treeMethod(o, name, n, sc, V, N, argc){
    const map = o instanceof OMap, a = arr(o), K = map ? o.kt : o.et, find = k => map ? o.entry(k) : o.item(k), multi = o.ord.multi;
    const PT = { n: 'pair', a: [o.kt, o.vt], p: 0 };
    const add = v => { if (map){ const [k, x] = v.values, e = !multi && o.entry(k); return e ? [e, false] : [o.set(k, x), true]; } const r = o.add(v); return r ? [r, true] : [o.item(v), false]; };
    const res = ([e, ok]) => { const it = new Iter(o, e); if (multi) return it; const t = new PyTuple([it, ok]); return t; };
    switch (name){
      case 'size': return ul(a.length); case 'empty': return !a.length;
      case 'count': { const k = V(0, K); return ul(map ? (multi ? a.filter(e => this.eq(e.key, k)).length : +o.has(k)) : o.count(k)); }
      case 'contains': return o.has(V(0, K));
      case 'find': return new Iter(o, find(V(0, K)) || null);
      case 'insert': case 'emplace': case 'emplace_hint': case 'try_emplace': case 'insert_or_assign': {
        if (name === 'insert_or_assign'){ const k = V(0, K), e = o.set(k, V(1, o.vt)); this.op('PUSH', n, o); return res([e, true]); }
        if (name === 'insert' && argc === 2){ const f = this.eval(n.args[0], sc); if (f instanceof Iter && n.args[1].type === 'Call'){ const g = this.eval(n.args[1], sc); if (g instanceof Iter){ for (const s of this.seq(f, g).slots) add(this.conv(map ? PT : K, this.copy(s.value))); this.op('PUSH', n, o); return null; } } const r = add(this.evalTo(map ? PT : K, n.args[1], sc)); this.op('PUSH', n, o); return new Iter(o, r[0]); }
        if (name === 'insert' && n.args[0].type === 'InitList' && !map && !this.isAgg(K)){ for (const x of n.args[0].items) add(this.evalTo(K, x, sc)); this.op('PUSH', n, o); return null; }
        const v = argc === 1 && (name === 'insert' || n.args[0].type !== 'InitList') ? this.evalTo(map ? PT : K, n.args[0], sc) : this.make(map ? PT : K, n.args, sc, n.line);
        const r = add(v); this.op('PUSH', n, o); return res(r);
      }
      case 'erase': {
        const x = this.eval(n.args[0].type === 'InitList' ? { type: 'Cast', T: K, x: n.args[0], line: n.line } : n.args[0], sc), rm = e => map ? o.removeEntry(e) : o.removeItem(e);
        if (x instanceof Iter){ if (x.i === null) throw ub('erase(end())'); let stop = argc > 1 ? this.eval(n.args[1], sc).pos() : x.pos() + 1; const p = x.pos(), nx = a[stop] || null; for (const e of a.slice(p, stop)) rm(e); this.op('POP', n, o); return new Iter(o, nx); }
        const k = this.conv(K, x); let c = 0; for (let e = find(k); e; e = multi ? find(k) : null){ rm(e); c++; }
        this.op('POP', n, o, c); return ul(c);
      }
      case 'clear': if (map) o.clear(); else o.clear(); this.op('UPDATE', n, o); return null;
      case 'at': { const e = o.entry(V(0, K)); if (!e) throw new RtError('out_of_range', o.ct === 'map' ? 'map::at' : 'unordered_map::at'); return new EntryLV(o, e); }
      case 'begin': case 'cbegin': return Iter.begin(o); case 'end': case 'cend': return Iter.end(o);
      case 'rbegin': return new Iter(o, a[a.length - 1] || null, true); case 'rend': return new Iter(o, null, true);
      case 'lower_bound': case 'upper_bound': { if (o.ord.mode !== 'sorted') break; const k = V(0, K), i = o.ord[name === 'lower_bound' ? 'lower' : 'upper'](a, map ? CR.KEY : CR.VAL, k); return new Iter(o, a[i] || null); }
      case 'equal_range': { const k = V(0, K), g = map ? CR.KEY : CR.VAL; return new PyTuple([new Iter(o, a[o.ord.lower(a, g, k)] || null), new Iter(o, a[o.ord.upper(a, g, k)] || null)]); }
      case 'reserve': case 'rehash': o.ord.reserve(N(0)); return null; case 'max_load_factor': return null; case 'bucket_count': return ul(o.ord.bk);
      case 'swap': { const p = this.prep(n.args[0], sc).v, t = { entries: o.entries, items: o.items, index: o.index, ord: o.ord }; o.take(p); p.take(t); return null; }
      case 'merge': { const p = this.prep(n.args[0], sc).v; for (const v of p.values.slice()) if (add(v)[1]) p.discard(v); this.op('PUSH', n, o); return null; }
    }
    throw this.compileError(`std::${o.ct} has no method '${name}'`);
  }

  /* ---------- <algorithm>, <numeric>, <cmath>, <cctype> ... ---------- */
  // The elements of [a, b) as slots { value }; write() stores a reordering or new values back.
  seq(a, b){
    if (!(a instanceof Iter) || !(b instanceof Iter)) throw this.compileError('expected an iterator range');
    if (a.c instanceof StrRef){
      const s = a.c.s, lo = a.rev ? b.i + 1 : a.i, hi = a.rev ? a.i + 1 : b.i; if (lo < 0 || hi > s.length || lo > hi) throw ub('invalid iterator range');
      const slots = Array.from(s.slice(lo, hi), c => ({ value: ch(c.charCodeAt(0)) })); if (a.rev) slots.reverse();
      return { slots, base: a, write: xs => { const t = (a.rev ? xs.slice().reverse() : xs).map(x => charStr(x.value)).join(''); a.c.lv.set(s.slice(0, lo) + t + s.slice(hi)); } };
    }
    const c = a.c, all = arr(c), p = a.pos(), q = b.pos(), lo = a.rev ? q + 1 : p, hi = a.rev ? p + 1 : q;
    if (lo < 0 || hi > all.length || lo > hi) throw ub('invalid iterator range');
    let slots = all.slice(lo, hi); if (a.rev) slots.reverse();
    if (c instanceof OMap) slots = slots.map(e => ({ value: pairOf(c, e) }));
    return { slots, base: a, write: xs => { const t = a.rev ? xs.slice().reverse() : xs; c.setItems(c.items.slice(0, lo).concat(t.map(x => x.id ? x : { id: nextId(), value: x.value }), c.items.slice(hi))); } };
  }
  sortSlots(slots, f){ const less = f ? (a, b) => this.truthy(this.callback(f, [a, b], null, true)) : this.less; slots.sort((x, y) => less(x.value, y.value) ? -1 : less(y.value, x.value) ? 1 : 0); return slots; }
  func(name, n, sc){
    if (name === 'move' && n.args.length === 1){
      const p = this.prep(n.args[0], sc);
      if (p.lv && typeof p.v === 'string') p.lv.set(''); else if (p.lv && this.isCopied(p.v) && !(p.v instanceof PyTuple) && !(p.v instanceof PyObject)){ const e = p.v instanceof PyList ? Object.assign(new PyList([]), { et: p.v.et, ct: p.v.ct, roleHint: p.v.roleHint, lessFn: p.v.lessFn }) : p.v.fresh(); e.ct = p.v.ct; p.lv.set(e); } else if (p.ref && this.isCopied(p.v)) return this.copy(p.v);
      return p.v;
    }
    if (name === 'forward' || name === 'ref' || name === 'cref' || name === 'as_const') return this.prep(n.args[0], sc).lv;
    if (name === 'tie') return new TieLV(this, n.args.map(a => a.type === 'Id' && a.name === 'ignore' ? null : this.lv(a, sc)));
    if (name === 'swap'){ const [x, y] = n.args.map(a => this.prep(a, sc)); if (x.v instanceof PyTuple || x.v instanceof PyObject){ const t = this.copy(x.v); this.store(x.lv, this.copy(y.v)); this.store(y.lv, t); } else { x.lv.set(y.v); y.lv.set(x.v); } this.op('UPDATE', n, x.lv.l); return null; }
    if (name === 'get'){ const p = this.prep(n.args[0], sc), i = num(this.eval(n.f.targs[0].expr, sc)); return p.v instanceof PyList ? new ItemLV(p.v, p.v.items[i], p.v.et) : new TupLV(p.v, i, p.v.ts && p.v.ts[i]); }
    if (name === 'getline'){ const st = this.eval(n.args[0], sc), lv = this.lv(n.args[1], sc), d = n.args[2] ? charStr(this.eval(n.args[2], sc)) : '\n'; if (st.pos >= st.buf.length){ st.ok = false; return st; } let e = st.buf.indexOf(d, st.pos); if (e < 0) e = st.buf.length; lv.set(st.buf.slice(st.pos, e)); st.pos = e + 1; return st; }
    if (name === 'assert'){ if (!this.truthy(this.eval(n.args[0], sc))) throw ub(`Assertion '${this.txt(n.args[0])}' failed.`); return null; }
    if (name === 'memset'){ const v = this.eval(n.args[0], sc), x = num(this.eval(n.args[1], sc)); const go = l => { for (const it of l.items) if (it.value instanceof PyList) go(it.value); else it.value = l.et.n === 'bool' ? x !== 0 : this.conv(l.et, x === 0 ? 0 : this.numType(l.et) === 'char' ? x : cast('long', BigInt.asIntN(64, BigInt('0x' + (x & 255).toString(16).padStart(2, '0').repeat(8))))); l.ver++; }; go(v instanceof Iter ? v.c : v); this.op('UPDATE', n, v instanceof Iter ? v.c : v); return null; }
    if (name === 'make_shared' || name === 'make_unique'){ const v = this.make(n.f.targs[0], n.args, sc, n.line); return typeof v === 'object' && v !== null ? ptr(v) : new VPtr(new Cell(v, n.f.targs[0])); }
    const args = n.args.map(a => a.type === 'InitList' ? this.build(null, a, sc) : this.eval(a, sc));
    if ((name === 'max' || name === 'min') && n.f.targs) args.forEach((a, i) => { args[i] = this.conv(n.f.targs[0], a); });
    if (name === 'make_pair' || name === 'make_tuple'){ const t = new PyTuple(args.map((a, i) => this.isCopied(a) ? this.copy(a) : a)); return t; }
    if (FN1.has(name)) return this.func1(name, args, n);
    return this.algo(name, args, n, n.args);
  }
  func1(name, a){
    const x = a[0], isF = v => { const t = tag(v); return t === 'double' || t === 'float'; };
    const D = v => dbl(v);
    switch (name){
      case 'max': case 'min': {
        if (x instanceof PyList){ if (!x.items.length) throw ub(`${name}() of an empty list`); return x.values.reduce((p, q) => (name === 'max' ? this.less(p, q) : this.less(q, p)) ? q : p); }
        const less = a[2] ? (p, q) => this.truthy(this.callback(a[2], [p, q], null, true)) : this.less;
        if (tag(x) !== tag(a[1]) && isNumeric(x) && isNumeric(a[1])) throw this.compileError(`no matching function for call to '${name}(${tname(x)}, ${tname(a[1])})': both arguments must have the same type`);
        return this.copy((name === 'max' ? less(x, a[1]) : less(a[1], x)) ? a[1] : x);
      }
      case 'abs': case 'labs': case 'llabs': case 'fabs': if (name === 'fabs') return D(Math.abs(num(x))); return isF(x) ? D(Math.abs(num(x))) : numCmp('<', x, 0) ? arith('-', 0, x) : tag(x) === 'char' ? num(x) : x;
      case 'pow': return D(Math.pow(num(x), num(a[1]))); case 'fmod': return D(num(x) % num(a[1])); case 'hypot': return D(Math.hypot(num(x), num(a[1]))); case 'atan2': return D(Math.atan2(num(x), num(a[1])));
      case 'sqrt': case 'sqrtl': case 'cbrt': case 'ceil': case 'floor': case 'trunc': case 'log': case 'log2': case 'log10': case 'exp': case 'sin': case 'cos': case 'tan': case 'asin': case 'acos': case 'atan': return D(Math[name === 'sqrtl' ? 'sqrt' : name](num(x)));
      case 'round': case 'lround': case 'llround': { const v = num(x), r = Math.sign(v) * Math.round(Math.abs(v)); return name === 'round' ? D(r) : BigInt(r); }
      case 'gcd': case '__gcd': case 'lcm': { let p = big(x), q = big(a[1]); p = p < 0n ? -p : p; q = q < 0n ? -q : q; const m = p * q; while (q) [p, q] = [q, p % q]; const t = CR.RANK[tag(x)] > CR.RANK[tag(a[1])] ? tag(x) : tag(a[1]); return cast(t, name === 'lcm' ? (p ? m / p : 0n) : p); }
      case 'to_string': if (isF(x)) return fixed(num(x), 6); if (!isNumeric(x) && typeof x !== 'boolean') throw this.compileError('to_string() needs a number'); return isChar(x) ? String(x.v) : String(+(typeof x === 'boolean') ? +x : CR.raw(x));
      case 'stoi': case 'stol': case 'stoll': case 'stoul': case 'stoull': case 'atoi': case 'atol': case 'atoll': {
        const base = a[2] ? num(a[2]) : 10, m = base === 10 ? /^\s*([+-]?)(\d+)/.exec(x) : base === 16 ? /^\s*([+-]?)(?:0x)?([0-9a-f]+)/i.exec(x) : new RegExp(`^\\s*([+-]?)([0-${Math.min(9, base - 1)}]+)`).exec(x);
        if (!m){ if (name[0] === 'a') return name === 'atoi' ? 0 : 0n; throw new RtError('invalid_argument', name); }
        let v = 0n; for (const c of m[2]) v = v * BigInt(base) + BigInt(parseInt(c, 36)); if (m[1] === '-') v = -v;
        if (name === 'stoi' || name === 'atoi'){ if (v > 2147483647n || v < -2147483648n){ if (name === 'stoi') throw new RtError('out_of_range', 'stoi'); } return cast('int', v); }
        if (v !== BigInt.asIntN(64, v) && name[4] !== 'u') throw new RtError('out_of_range', name);
        return /ul/.test(name) ? ul(v) : BigInt.asIntN(64, v);
      }
      case 'stod': case 'stof': case 'atof': { const v = parseFloat(x); if (v !== v) throw new RtError('invalid_argument', name); return name === 'stof' ? CR.flt(v) : D(v); }
      case 'isdigit': case 'isalpha': case 'isalnum': case 'isspace': case 'isupper': case 'islower': case 'ispunct': case 'isxdigit': return RE[name].test(String.fromCharCode(num(x))) ? 1 : 0;
      case 'toupper': case 'tolower': { const c = String.fromCharCode(num(x)); return (name === 'toupper' ? c.toUpperCase() : c.toLowerCase()).charCodeAt(0); }
      case '__builtin_popcount': case '__builtin_popcountl': case '__builtin_popcountll': case 'popcount': return BigInt.asUintN(name.endsWith('t') && name !== 'popcount' ? 32 : 64, big(x)).toString(2).replace(/0/g, '').length;
      case '__builtin_clz': return Math.clz32(num(x)); case '__builtin_ctz': return 31 - Math.clz32(num(x) & -num(x)); case '__builtin_clzll': return 64 - BigInt.asUintN(64, big(x)).toString(2).length; case '__builtin_ctzll': { const s = BigInt.asUintN(64, big(x)).toString(2); return s.length - 1 - s.lastIndexOf('1'); }
      case 'isnan': return num(x) !== num(x); case 'isinf': return Math.abs(num(x)) === Infinity;
      case 'strlen': return ul(typeof x === 'string' ? x.length : this.cstr(x instanceof Iter ? x.c : x).length);
      case 'setprecision': return new Manip(s => { s.prec = num(x); }); case 'setw': return new Manip(s => { s.width = num(x); }); case 'setfill': return new Manip(s => { s.fill = charStr(x); });
    }
  }
  algo(name, a, n, nodes){
    const line = n.line, T = v => this.truthy(v), cb = (f, ...v) => this.callback(f, v, line);
    const touch = (kind, c) => this.op(kind, n, c);
    const obj = it => it.c instanceof StrRef ? null : it.c;
    if (name === 'begin' || name === 'end' || name === 'size' || name === 'ssize' || name === 'rbegin' || name === 'rend' || name === 'empty'){
      const c = a[0]; if (name === 'ssize') return BigInt(c.length === undefined ? arr(c).length : c.length);
      if (typeof c === 'string'){ const lv = nodes[0] ? this.lv(nodes[0], this.frame.scope) : new Cell(c); return name === 'size' ? ul(c.length) : name === 'empty' ? !c : new Iter(new StrRef(lv), name === 'begin' ? 0 : c.length); }
      return name === 'size' ? ul(arr(c).length) : name === 'empty' ? !arr(c).length : name === 'begin' ? Iter.begin(c) : name === 'end' ? Iter.end(c) : new Iter(c, name === 'rbegin' ? len(c) - 1 : -1, true);
    }
    if (a.length && a[0] instanceof PyList && a[0].raw) a[0] = new Iter(a[0], 0);
    const [p, q, x, y] = a;
    const R = () => this.seq(p, q), at = i => p.move(i), endAt = i => i < 0 ? q : at(i);
    switch (name){
      case 'sort': case 'stable_sort': { const s = R(); s.write(this.sortSlots(s.slots, x)); touch('SORT', obj(p)); return null; }
      case 'partial_sort': case 'nth_element': { const s = this.seq(p, x); s.write(this.sortSlots(s.slots, y)); touch('SORT', obj(p)); return null; }
      case 'reverse': { const s = R(); s.write(s.slots.reverse()); touch('SORT', obj(p)); return null; }
      case 'rotate': { const s = this.seq(p, x), k = q.pos() - p.pos(); s.write(s.slots.slice(k).concat(s.slots.slice(0, k))); touch('SORT', obj(p)); return at(s.slots.length - k); }
      case 'max_element': case 'min_element': { const s = R().slots; let b = 0; const less = x ? (u, v) => T(this.callback(x, [u, v], line, true)) : this.less; for (let i = 1; i < s.length; i++) if (name === 'max_element' ? less(s[b].value, s[i].value) : less(s[i].value, s[b].value)) b = i; return s.length ? at(b) : q; }
      case 'minmax_element': { const s = R().slots; let u = 0, v = 0; for (let i = 1; i < s.length; i++){ if (this.less(s[i].value, s[u].value)) u = i; if (!this.less(s[i].value, s[v].value)) v = i; } return new PyTuple([at(u), at(v)]); }
      case 'accumulate': case 'reduce': { let r = x === undefined ? 0 : x; const t = tag(r); for (const s of R().slots){ r = y ? cb(y, r, s.value) : this.binop('+', r, s.value, n); if (t && t !== 'string' && t !== 'bool') r = cast(t, r); } return r; }
      case 'count': { let c = 0; for (const s of R().slots) if (this.eq(s.value, x)) c++; return BigInt(c); }
      case 'count_if': { let c = 0; for (const s of R().slots) if (T(cb(x, s.value))) c++; return BigInt(c); }
      case 'find': return endAt(R().slots.findIndex(s => this.eq(s.value, x)));
      case 'find_if': return endAt(R().slots.findIndex(s => T(cb(x, s.value)))); case 'find_if_not': return endAt(R().slots.findIndex(s => !T(cb(x, s.value))));
      case 'all_of': return R().slots.every(s => T(cb(x, s.value))); case 'any_of': return R().slots.some(s => T(cb(x, s.value))); case 'none_of': return !R().slots.some(s => T(cb(x, s.value)));
      case 'for_each': { const c = p.c; for (let i = 0, s = R().slots; i < s.length; i++) this.callback(x, [c instanceof StrRef || c instanceof OMap ? at(i).lv(this) : new ItemLV(c, s[i], c.et)], line); return x; }
      case 'lower_bound': case 'upper_bound': case 'binary_search': case 'equal_range': {
        const s = R().slots, less = y ? (u, v) => T(this.callback(y, [u, v], line, true)) : this.less;
        const lo = () => { let l = 0, h = s.length; while (l < h){ const m = (l + h) >> 1; if (less(s[m].value, x)) l = m + 1; else h = m; } return l; }, hi = () => { let l = 0, h = s.length; while (l < h){ const m = (l + h) >> 1; if (less(x, s[m].value)) h = m; else l = m + 1; } return l; };
        if (name === 'binary_search'){ const i = lo(); return i < s.length && !less(x, s[i].value); }
        if (name === 'equal_range') return new PyTuple([at(lo()), at(hi())]);
        const i = name === 'lower_bound' ? lo() : hi(); if (!Iter.byItem(p.c) && i < s.length) this.rec.visit(p.c instanceof StrRef ? p.c.s : p.c, p.i + i, null); return at(i);
      }
      case 'fill': { const s = R(), E = p.c.et || CHAR; s.write(s.slots.map(it => (it.value = this.copy(this.conv(E, x)), it))); touch('UPDATE', obj(p)); return null; }
      case 'fill_n': { const s = this.seq(p, p.move(num(q))); s.write(s.slots.map(it => (it.value = this.copy(this.conv(p.c.et, x)), it))); touch('UPDATE', obj(p)); return null; }
      case 'iota': { const s = R(); let v = x; for (const it of s.slots){ it.value = this.conv(p.c.et, v); v = arith('+', v, 1); } s.write(s.slots); touch('UPDATE', obj(p)); return null; }
      case 'unique': { const s = R(), keep = []; for (const it of s.slots) if (!keep.length || !this.eq(keep[keep.length - 1].value, it.value)) keep.push(it); const rest = s.slots.filter(it => !keep.includes(it)); s.write(keep.concat(rest)); touch('UPDATE', obj(p)); return at(keep.length); }
      case 'remove': case 'remove_if': { const s = R(), bad = it => name === 'remove' ? this.eq(it.value, x) : T(cb(x, it.value)); const keep = [], rest = []; for (const it of s.slots) (bad(it) ? rest : keep).push(it); s.write(keep.concat(rest)); touch('UPDATE', obj(p)); return at(keep.length); }
      case 'partition': case 'stable_partition': { const s = R(), keep = [], rest = []; for (const it of s.slots) (T(cb(x, it.value)) ? keep : rest).push(it); s.write(keep.concat(rest)); touch('UPDATE', obj(p)); return at(keep.length); }
      case 'next_permutation': case 'prev_permutation': {
        const s = R(), v = s.slots, less = name[0] === 'n' ? this.less : (u, w) => this.less(w, u); let i = v.length - 2;
        while (i >= 0 && !less(v[i].value, v[i + 1].value)) i--;
        if (i >= 0){ let j = v.length - 1; while (!less(v[i].value, v[j].value)) j--; [v[i], v[j]] = [v[j], v[i]]; }
        s.write(v.slice(0, i + 1).concat(v.slice(i + 1).reverse())); touch('SORT', obj(p)); return i >= 0;
      }
      case 'is_sorted': return R().slots.every((s, i, v) => !i || !this.less(s.value, v[i - 1].value));
      case 'equal': { const s = R().slots, t = this.seq(x, x.move(Math.min(s.length, x.rev ? x.i + 1 : len(x.c) - x.pos()))).slots; return s.length === t.length && s.every((u, i) => this.eq(u.value, t[i].value)); }
      case 'adjacent_find': { const s = R().slots; for (let i = 1; i < s.length; i++) if (this.eq(s[i - 1].value, s[i].value)) return at(i - 1); return q; }
      case 'inner_product': { const s = R().slots; let r = y; s.forEach((u, i) => { r = arith('+', r, arith('*', u.value, x.move(i).lv(this).get())); }); return r; }
      case 'distance': return BigInt((q.pos() - p.pos()) * (p.rev ? -1 : 1));
      case 'next': return p.move(q === undefined ? 1 : num(q)); case 'prev': return p.move(q === undefined ? -1 : -num(q));
      case 'advance': { const lv = this.lv(nodes[0], this.frame ? this.frame.scope : this.globals); lv.set(p.move(num(q))); return null; }
      case 'iter_swap': { const u = p.lv(this), v = q.lv(this), t = u.get(); u.set(v.get()); v.set(t); touch('UPDATE', obj(p)); return null; }
      case 'copy': case 'transform': case 'partial_sum': case 'merge': case 'set_intersection': case 'set_union': case 'set_difference': case 'copy_if': {
        const s = R().slots.map(u => u.value); let out, vals;
        if (name === 'copy'){ out = x; vals = s.map(v => this.copy(v)); } else if (name === 'copy_if'){ out = x; vals = s.filter(v => T(cb(y, v))); }
        else if (name === 'partial_sum'){ out = x; let r; vals = s.map((v, i) => r = i ? arith('+', r, v) : v); }
        else if (name === 'transform'){ if (a.length === 5){ out = y; const t = x; vals = s.map((v, i) => cb(a[4], v, t.move(i).lv(this).get())); } else { out = x; vals = s.map(v => cb(y, v)); } }
        else { const t = this.seq(x, y).slots.map(u => u.value), L = a[5] ? (u, v) => T(this.callback(a[5], [u, v], line, true)) : this.less; out = a[4]; vals = []; let i = 0, j = 0; while (i < s.length || j < t.length){ if (j >= t.length || (i < s.length && L(s[i], t[j]))){ if (name !== 'set_intersection') vals.push(s[i]); i++; } else if (i >= s.length || L(t[j], s[i])){ if (name === 'merge' || name === 'set_union') vals.push(t[j]); j++; } else { if (name !== 'set_difference') vals.push(s[i]); if (name === 'merge') i++; else { i++; j++; } } } }
        if (out.sink){ for (const v of vals) out.sink(v); touch('UPDATE', out.c); return out; }
        vals.forEach((v, i) => { const lv = out.move(i).lv(this); lv.set(this.conv(lv.T, v)); }); touch('UPDATE', obj(out)); return out.move(vals.length);
      }
      case 'back_inserter': { const c = p; if (typeof c === 'string'){ const lv = this.lv(nodes[0], this.frame.scope); return { sink: v => lv.set(lv.get() + charStr(v)) }; } return { c, sink: v => c.push(this.conv(c.et, v)) }; }
      case 'inserter': return { c: p, sink: v => p instanceof PyList ? p.push(v) : p.add(this.conv(p.et, v)) };
      case 'make_heap': { const s = R(), l = new PyList([]); l.items = s.slots; Heap.cppMake(l, x ? this.lessOf(null, x) : this.less); s.write(l.items); touch('UPDATE', obj(p)); return null; }
      case 'push_heap': { const s = R(), l = new PyList([]); l.items = s.slots; Heap.cppPush(l, x ? this.lessOf(null, x) : this.less); s.write(l.items); touch('UPDATE', obj(p)); return null; }
      case 'pop_heap': { const s = R(), l = new PyList([]); l.items = s.slots; const top = l.items[0]; Heap.cppPop(l, x ? this.lessOf(null, x) : this.less); s.write(l.items.concat([top])); touch('UPDATE', obj(p)); return null; }
      case 'clamp': return this.less(p, q) ? q : this.less(x, p) ? x : p;
      case 'printf': this.rec.out += CR.sprintf(p, a.slice(1).map(v => v instanceof PyList ? this.cstr(v) : v), v => String(v)); return 0;
      case 'puts': this.rec.out += p + '\n'; return 0; case 'putchar': this.rec.out += charStr(cast('char', p)); return 0;
      case 'exit': throw new Thrown('exit', 'the program called exit()');
      case 'rand': case 'srand': throw this.compileError('rand() is not supported: its results cannot match the real program');
    }
    throw this.compileError(`'${name}' is not declared, or is not supported by the visualizer`);
  }

  /* ---------- program ---------- */
  setup(){
    const v = VI.nodeVariety(this.src), g = this.globals;
    const own = new Set(this.ast.body.filter(s => s.type === 'Class').map(s => s.name));
    const pre = ['TreeNode', 'ListNode'].filter(k => !own.has(k)).map(k => PRELUDE[k]).concat(own.has('Node') ? [] : [PRELUDE[v]]).join('\n');
    this.defineAll(parse(pre, 'cpp').body, g, true);
    this.own = own;
    const body = this.ast.body;
    this.hoist(body, g);
    for (const s of body){
      if (s.type === 'Class' && s.vars) this.quietly(() => this.exec(s.vars, g));
      if (s.type !== 'Method') continue;
      if (s.outer){ const k = this.classes.get(s.outer); if (k) this.addMethod(k, Object.assign({}, s, s.name === s.outer ? { name: '<init>' } : {})); continue; }
      const f = new Fn(s.name, s, g, {}); const l = this.funcs.get(s.name); if (l) l.push(f); else this.funcs.set(s.name, [f]);
    }
    for (const s of body){
      if (s.type === 'Var') this.exec(s, g);
      if (s.type === 'StaticDef'){ const k = this.classes.get(s.owner), c = k && k.statics.get(s.d.name); if (!c) throw this.compileError(`${s.owner}::${s.d.name} was not declared`); c.set(this.initial(s.d, c.T, k.scope, true)); }
    }
  }
  descr(T){
    if (!T) return { k: 'any' };
    const D = k => ({ k, T });
    if (T.n === 'TreeNode' && T.p) return D('tree'); if (T.n === 'ListNode' && T.p) return D('linked'); if (T.n === 'Node' && T.p) return D('node');
    const nt = this.numType(T);
    if (nt) return D({ double: 'double', float: 'double', bool: 'bool', char: 'char', long: 'long', ulong: 'long' }[nt] || 'int');
    if (T.n === 'string') return D('str');
    if (LISTS.has(T.n)) return { k: 'list', of: this.descr(T.a[0]), T };
    return D('any');
  }
}
const RE = { isdigit: /[0-9]/, isalpha: /[A-Za-z]/, isalnum: /[A-Za-z0-9]/, isspace: /\s/, isupper: /[A-Z]/, islower: /[a-z]/, ispunct: /[!-\/:-@\[-`{-~]/, isxdigit: /[0-9a-fA-F]/ };
const FN1 = new Set(['max', 'min', 'abs', 'labs', 'llabs', 'fabs', 'pow', 'fmod', 'hypot', 'atan2', 'sqrt', 'sqrtl', 'cbrt', 'ceil', 'floor', 'trunc', 'log', 'log2', 'log10', 'exp', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'round', 'lround', 'llround', 'gcd', '__gcd', 'lcm', 'to_string', 'stoi', 'stol', 'stoll', 'stoul', 'stoull', 'atoi', 'atol', 'atoll', 'stod', 'stof', 'atof', 'isnan', 'isinf', 'strlen', 'toupper', 'tolower', 'popcount', '__builtin_popcount', '__builtin_popcountl', '__builtin_popcountll', '__builtin_clz', '__builtin_ctz', '__builtin_clzll', '__builtin_ctzll', 'setprecision', 'setw', 'setfill', ...Object.keys(RE)]);
function un(r){ return r instanceof LV ? r.get() : r; }
function fnHasCtor(k){ return k.over.has('<init>'); }
function big2(b){ return b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : { __lit: String(b), t: 'int' }; }
function tname(v){ return { long: 'long long', ulong: 'size_t', uint: 'unsigned int' }[tag(v)] || tag(v); }

function open(source, opts){
  const eng = new Cpp(parse(source, 'cpp'), source, opts);
  const { pickEntry } = X;
  const info = f => f.params.map(p => ({ name: p.name || 'arg', type: eng.descr(p.T) }));
  const methods = k => [...k.over].filter(([m]) => m !== '<init>' && !/^operator/.test(m)).flatMap(([name, l]) => l.filter(f => f.body).map(fn => ({ name, klass: k, fn })));
  const userClasses = () => [...eng.classes.values()].filter(k => k.node && k.node.members.length && eng.own.has(k.name));
  return {
    interp: eng, rec: eng.rec,
    load(stdin){
      eng.setup();
      const main = eng.funcs.get('main');
      if (main && (stdin === null || !eng.own.has('Solution'))){ eng.cin.buf = stdin || ''; eng.invoke(main[0], null, [], main[0].node.line, 'main'); return true; }
      return false;
    },
    drove(){ return eng.rec.events.some(e => e.kind === 'CALL'); },
    designClass(n){ return eng.own.has(n) ? eng.classes.get(n) : null; },
    entry(wanted){
      const ks = userClasses(), sol = ks.find(k => k.name === 'Solution') || ks.find(k => k.name === 'Codec');
      if (sol){
        const all = methods(sol), pub = all.filter(m => m.fn.pub !== false);
        if (pub.length){ const e = sol.name === 'Codec' && pub.find(m => m.name === 'serialize') || pickEntry(pub, all, wanted); return { name: e.name, owner: sol.name, klass: sol, fn: e.fn, params: info(e.fn), codec: sol.name === 'Codec' && !!sol.find('deserialize') }; }
      }
      const fns = [...eng.funcs].filter(([n]) => n !== 'main' && !/^operator/.test(n)).map(([name, l]) => ({ name, fn: l[0] }));
      if (fns.length){ const e = pickEntry(fns, fns, wanted); return { name: e.name, fn: e.fn, params: info(e.fn) }; }
      return null;
    },
    methodParams(cls, op, n){ const k = eng.classes.get(cls), l = k.find(op || '<init>') || []; const f = l.find(f => f.params.length === n) || l[0]; return f ? info(f) : null; },
    mk: {
      scalar(v, t){
        if (v instanceof VI.Float) v = dbl(v.v);
        if (t.k === 'char') return ch(v.charCodeAt(0));
        if (typeof v === 'number' || typeof v === 'bigint'){ const T = t.T || ST(typeof v === 'bigint' || Math.abs(v) > 2147483647 ? 'long' : 'int'); if (eng.numType(T) === 'int' && (v > 2147483647 || v < -2147483648)) throw new VI.InputError(`${v} does not fit in an int.`); return eng.conv(T, v); }
        return v;
      },
      list(vals, t){ const l = eng.listOf(t.T && LISTS.has(t.T.n) ? t.T : { n: 'vector', a: [] }, vals); return l; },
      classOf: n => eng.classes.get(n), ptr,
    },
    construct: (k, args) => eng.construct(k, args.map(v => ({ v })), k.node.line),
    callMethod: (o, name, args) => { const m = o.klass.find(name); if (!m) throw new RtError('Compile error', `${o.klass.name} has no method '${name}'`, true); return un(eng.callOver(m, ptr(o), args.map(v => ({ v })), m[0].node.line, name)); },
    callEntry(e, args){
      const pre = args.map(v => ({ v }));
      if (!e.klass) return un(eng.invoke(e.fn, null, eng.cells(e.fn, pre), e.fn.node.line));
      const o = eng.quietly(() => eng.construct(e.klass, [], e.klass.node.line)), fn = e.name === e.fn.name ? e.fn : e.klass.find(e.name)[0];
      return un(eng.invoke(fn, ptr(o), eng.cells(fn, pre), fn.node.line));
    },
    isVoid: (e, v) => v === null && e.fn.ret && e.fn.ret.n === 'void' && !e.fn.ret.p,
    text: v => VI.formatResult(v, scalar), short: v => eng.short(v),
    result: v => VI.formatResult(v, scalar),
  };
  function scalar(x){ if (typeof x === 'string') return JSON.stringify(x); if (isChar(x)) return JSON.stringify(charStr(x)); const t = tag(x); return t === 'double' || t === 'float' ? num(x).toFixed(5) : t ? String(CR.raw(typeof x === 'boolean' ? { valueOf(){ return x; } } : x)) : eng.repr(x); }
}
function describeError(e){
  if (e instanceof CSyntaxError) return { type: 'Syntax error', message: e.message, line: e.line, column: e.col };
  if (e instanceof RtError) return { type: e.type, message: e.message, line: e.__line };
  if (e instanceof Thrown){ const o = e.value; return { type: 'Uncaught exception', message: o instanceof PyObject ? `${o.klass.name}: ${o.attrs.get('message') ?? ''}` : e.message, line: e.__line }; }
  return null;
}

const exportObj = { id: 'cpp', label: 'C++', open, describeError, words: { null: 'nullptr', true: 'true', false: 'false' } };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.LangCpp = exportObj;
})();
