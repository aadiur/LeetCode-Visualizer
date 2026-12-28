"use strict";
(function(){
/* ===================== RUNTIME VALUES FOR C++ / JAVA / JAVASCRIPT =====================
   Containers are the same PyList / PyDict / PySet / PyTuple / PyObject the Python engine uses,
   so tracing and drawing are shared. Numbers in C++ and Java:
     int            JS number (integral)          double   JS number, boxed when integral
     long           BigInt                        others   Num { t, v } (char, short, uint, ulong, float ...)
   JavaScript uses plain JS numbers. */
const RT = typeof require !== 'undefined' ? require('./runtime.js') : self.PyRuntime;
const { nextId, PyList, PyDict, PySet, PyObject, PyTuple, PyClass } = RT;

class RtError extends Error { // a failure the running program causes itself
  constructor(type, message, fatal){ super(message); this.name = 'RtError'; this.type = type; this.fatal = !!fatal; }
}
const UNINIT = { uninit: true }, HOLE = { hole: true };

class Num { constructor(t, v){ this.t = t; this.v = v; } valueOf(){ return this.v; } }
const CH = new Map(), UL = [];
function ch(c){ let x = CH.get(c); if (!x) CH.set(c, x = new Num('char', c)); return x; }
function dbl(x){ return Number.isInteger(x) ? new Num('double', x) : x; }
function flt(x){ return new Num('float', Math.fround(x)); }
function ul(n){ if (typeof n === 'number' && n >= 0 && n < 4096) return UL[n] || (UL[n] = new Num('ulong', BigInt(n))); return new Num('ulong', BigInt.asUintN(64, BigInt(n))); }
function tag(v){
  switch (typeof v){ case 'number': return Number.isInteger(v) ? 'int' : 'double'; case 'bigint': return 'long'; case 'boolean': return 'bool'; case 'string': return 'string'; }
  return v instanceof Num ? v.t : null;
}
const RANK = { bool: 0, char: 1, uchar: 1, byte: 1, short: 1, ushort: 1, int: 2, uint: 3, long: 4, ulong: 5, float: 6, double: 7 };
function isNumeric(v){ return typeof v === 'number' || typeof v === 'bigint' || v instanceof Num; }
function raw(v){ return v instanceof Num ? v.v : typeof v === 'boolean' ? +v : v; }
function num(v){ return Number(raw(v)); }
function big(v){ const x = raw(v); return typeof x === 'bigint' ? x : BigInt(Math.trunc(x)); }
function isChar(v){ return v instanceof Num && v.t === 'char'; }
function charStr(v){ return String.fromCharCode(v.v & 0xffff); }

const I32 = 2147483647;
function wrapBits(x, bits, signed){ const b = typeof x === 'bigint' ? x : BigInt(Math.trunc(x)); return Number(signed ? BigInt.asIntN(bits, b) : BigInt.asUintN(bits, b)); }
// Convert a number to a named type, as an assignment or cast does.
function cast(t, v, java){
  if (t === 'int' && typeof v === 'number' && (v | 0) === v) return v;
  let x = raw(v);
  const frac = typeof x === 'number' && !Number.isInteger(x);
  const isF = frac || (v instanceof Num && (v.t === 'double' || v.t === 'float'));
  switch (t){
    case 'bool': return typeof v === 'boolean' ? v : x != 0;
    case 'double': return dbl(Number(x));
    case 'float': return flt(Number(x));
    case 'int': case 'long': {
      if (isF){
        if (java){
          if (x !== x) return t === 'int' ? 0 : 0n;
          if (t === 'int') return Math.max(-2147483648, Math.min(I32, Math.trunc(x)));
          return x >= 9223372036854775807 ? 9223372036854775807n : x <= -9223372036854775808 ? -9223372036854775808n : BigInt(Math.trunc(x));
        }
        const lim = t === 'int' ? 2147483648 : 9223372036854775808;
        if (!(Math.trunc(x) < lim && Math.trunc(x) >= -lim)) throw new RtError('Runtime error', `${x} is outside the range of ${t === 'int' ? 'int' : 'long long'}`, true);
        x = Math.trunc(x);
      }
      if (t === 'long') return typeof x === 'bigint' ? BigInt.asIntN(64, x) : BigInt(x);
      return typeof x === 'number' && Math.abs(x) <= I32 ? x | 0 : wrapBits(x, 32, true);
    }
    case 'char': return ch(java ? wrapBits(isF ? cast('int', v, java) : x, 16, false) : wrapBits(x, 8, true));
    case 'uint': return new Num('uint', wrapBits(x, 32, false));
    case 'ulong': return typeof x === 'number' && x >= 0 ? ul(Math.trunc(x)) : ul(big(x));
    case 'byte': return new Num('byte', wrapBits(isF ? cast('int', v, java) : x, 8, true));
    case 'uchar': return new Num('uchar', wrapBits(x, 8, false));
    case 'short': return new Num('short', wrapBits(isF && java ? cast('int', v, java) : x, 16, true));
    case 'ushort': return new Num('ushort', wrapBits(x, 16, false));
  }
  return v;
}
const NUM_TYPES = new Set(['bool', 'double', 'float', 'int', 'long', 'char', 'uint', 'ulong', 'byte', 'uchar', 'short', 'ushort']);

function overflow(op, a, b, t){ return new RtError('Runtime error', `signed integer overflow: ${a} ${op} ${b} cannot be represented in type '${t === 'int' ? 'int' : 'long long'}'`, true); }
function divZero(java){ return java ? new RtError('ArithmeticException', '/ by zero') : new RtError('Runtime error', 'division by zero', true); }
function intOp(op, a, b, java){ // both int32
  let r;
  switch (op){
    case '+': r = a + b; break;
    case '-': r = a - b; break;
    case '*': if (java) return Math.imul(a, b); r = a * b; break;
    case '/': if (b === 0) throw divZero(java); r = Math.trunc(a / b) + 0; break;
    case '%': if (b === 0) throw divZero(java); return (a % b) + 0;
    case '&': return a & b;
    case '|': return a | b;
    case '^': return a ^ b;
    case '<<': case '>>': case '>>>':
      if (!java && (b < 0 || b > 31)) throw new RtError('Runtime error', `shift exponent ${b} is ${b < 0 ? 'negative' : "too large for 32-bit type 'int'"}`, true);
      return op === '<<' ? a << b : op === '>>' ? a >> b : (a >>> b) | 0;
  }
  if ((r | 0) === r) return r | 0;
  if (java) return r | 0;
  throw overflow(op, a, b, 'int');
}
function arith(op, a, b, java){
  if (typeof a === 'number' && typeof b === 'number' && (a | 0) === a && (b | 0) === b) return intOp(op, a, b, java);
  const ta = tag(a), tb = tag(b);
  if (op === '<<' || op === '>>' || op === '>>>'){
    const n = Number(raw(b));
    if (RANK[ta] <= 2) return intOp(op, num(a), java ? n & 31 : n, java);
    if (!java && (n < 0 || n >= (ta === 'uint' ? 32 : 64))) throw new RtError('Runtime error', `shift exponent ${n} is out of range`, true);
    const s = BigInt(java ? n & 63 : n), x = big(a);
    if (op === '>>>') return BigInt.asIntN(64, BigInt.asUintN(64, x) >> s);
    return cast(ta, op === '<<' ? x << s : x >> s, java);
  }
  let t = RANK[ta] >= RANK[tb] ? ta : tb;
  if (RANK[t] < 2) t = 'int';
  if (t === 'int') return intOp(op, num(a), num(b), java);
  if (t === 'double' || t === 'float'){
    const x = num(a), y = num(b); let r;
    switch (op){ case '+': r = x + y; break; case '-': r = x - y; break; case '*': r = x * y; break; case '/': r = x / y; break; case '%': r = x % y; break; default: throw new RtError('Compile error', `'${op}' cannot be used with ${t} values`, true); }
    return t === 'float' ? flt(r) : dbl(r);
  }
  let x = big(a), y = big(b), r;
  if (t === 'ulong'){ x = BigInt.asUintN(64, x); y = BigInt.asUintN(64, y); } else if (t === 'uint'){ x = BigInt.asUintN(32, x); y = BigInt.asUintN(32, y); }
  switch (op){
    case '+': r = x + y; break; case '-': r = x - y; break; case '*': r = x * y; break;
    case '/': if (y === 0n) throw divZero(java); r = x / y; break;
    case '%': if (y === 0n) throw divZero(java); r = x % y; break;
    case '&': r = x & y; break; case '|': r = x | y; break; case '^': r = x ^ y; break;
  }
  if (t === 'ulong') return ul(r);
  if (t === 'uint') return new Num('uint', Number(BigInt.asUintN(32, r)));
  const w = BigInt.asIntN(64, r);
  if (w !== r && !java) throw overflow(op, x, y, 'long');
  return w;
}
function numPair(a, b){ // comparable raw values, with C++'s unsigned conversion
  let x = raw(a), y = raw(b);
  if (a instanceof Num && (a.t === 'ulong' || a.t === 'uint') && y < 0 && RANK[tag(b)] <= RANK[a.t]) y = BigInt.asUintN(a.t === 'uint' ? 32 : 64, BigInt(y));
  if (b instanceof Num && (b.t === 'ulong' || b.t === 'uint') && x < 0 && RANK[tag(a)] <= RANK[b.t]) x = BigInt.asUintN(b.t === 'uint' ? 32 : 64, BigInt(x));
  return [x, y];
}
function numCmp(op, a, b){
  let x = a, y = b;
  if (typeof a !== 'number' || typeof b !== 'number') [x, y] = numPair(a, b);
  switch (op){ case '<': return x < y; case '>': return x > y; case '<=': return x <= y; case '>=': return x >= y; case '==': return x == y; case '!=': return x != y; }
}

/* ---------- keys ---------- */
function makeKeyStr({ typed, userKey }){ // typed: 1, true and 'a' are different keys (Java, JavaScript)
  const ks = k => {
    if (k === null) return 'null';
    switch (typeof k){
      case 'number': return 'n' + (k === 0 ? 0 : k); case 'string': return 's' + k; case 'bigint': return (typed ? 'l' : 'n') + k;
      case 'boolean': return typed ? 'b' + k : 'n' + (+k); case 'undefined': return 'undefined';
    }
    if (k instanceof Num) return (typed ? k.t : 'n') + k.v;
    if (k instanceof PyList) return k.identity ? 'o' + k.id : 'L' + k.items.map(it => { const s = ks(it.value); return s.length + '|' + s; }).join('');
    if (k instanceof PyTuple) return k.identity ? 'o' + k.id : 'L' + k.values.map(x => { const s = ks(x); return s.length + '|' + s; }).join('');
    if (k instanceof PySet && !k.identity) return 'S' + k.items.map(it => ks(it.value)).sort().join(',');
    if (k instanceof PyDict && !k.identity) return 'D' + k.entries.map(e => ks(e.key) + '=' + ks(e.value)).sort().join(',');
    if (k instanceof PyObject && userKey){ const u = userKey(k); if (u !== null) return u; }
    if (k.isPtr && k.target()) return 'o' + k.target().id;
    if (k.id === undefined) k.id = nextId();
    return 'o' + k.id;
  };
  return ks;
}

/* ---------- hash and ordered containers ----------
   `entries` / `items` are kept in the order the real container would iterate:
     insert  insertion order (LinkedHashMap, JavaScript Map / Set)
     sorted  comparator order (std::map, TreeMap ...); `multi` allows equal keys
     cpp     libstdc++ hash table: new buckets go to the front of one linked list
     java    java.util.HashMap: by bucket, insertion order inside a bucket            */
const PRIMES = [13, 29, 59, 127, 257, 541, 1109, 2357, 5087, 10273, 20753, 42043, 85229, 172933, 351061];
function modHash(h, m){ return typeof h === 'number' ? h % m : Number(BigInt.asUintN(64, h) % BigInt(m)); }
class Order {
  constructor(o){ this.mode = o.mode; this.cmp = o.cmp; this.hash = o.hash; this.multi = !!o.multi; this.ks = o.ks; this.bk = o.mode === 'java' ? o.cap || 16 : o.cap || 1; this.o = o; }
  lower(arr, key, k){ let lo = 0, hi = arr.length; while (lo < hi){ const m = (lo + hi) >> 1; if (this.cmp(key(arr[m]), k) < 0) lo = m + 1; else hi = m; } return lo; }
  upper(arr, key, k){ let lo = 0, hi = arr.length; while (lo < hi){ const m = (lo + hi) >> 1; if (this.cmp(k, key(arr[m])) < 0) hi = m; else lo = m + 1; } return lo; }
  jb(h){ return ((h ^ (h >>> 16)) & (this.bk - 1)) >>> 0; }
  reserve(n){ if (this.mode === 'cpp'){ const p = PRIMES.find(p => p >= n) || n; if (p > this.bk) this.bk = p; } }
  place(arr, e, key){
    if (this.mode === 'insert'){ arr.push(e); return; }
    if (this.mode === 'sorted'){ arr.splice(this.upper(arr, key, key(e)), 0, e); return; }
    e.h = this.hash(key(e));
    if (this.mode === 'java'){
      const put = x => { const b = this.jb(x.h); let lo = 0, hi = arr.length; while (lo < hi){ const m = (lo + hi) >> 1; if (this.jb(arr[m].h) <= b) lo = m + 1; else hi = m; } arr.splice(lo, 0, x); };
      put(e);
      if (arr.length > this.bk * 0.75){ while (arr.length > this.bk * 0.75) this.bk *= 2; const all = arr.map((x, i) => [this.jb(x.h), i, x]).sort((x, y) => x[0] - y[0] || x[1] - y[1]); all.forEach((x, i) => { arr[i] = x[2]; }); }
      return;
    }
    const put = (to, x) => { const b = modHash(x.h, this.bk); let i = to.length ? to.findIndex(y => modHash(y.h, this.bk) === b) : -1; if (this.multi && i >= 0){ const j = to.findIndex(y => this.ks(key(y)) === this.ks(key(x))); if (j >= 0) i = j + 1; } to.splice(i < 0 ? 0 : i, 0, x); };
    if (arr.length + 1 > (this.bk === 1 ? 0 : this.bk)){
      const want = Math.max(this.bk === 1 ? 12 : arr.length + 2, this.bk === 1 ? 0 : this.bk * 2);
      this.bk = PRIMES.find(p => p >= want) || want;
      const old = arr.splice(0, arr.length); for (const x of old) put(arr, x);
    }
    put(arr, e);
  }
}
const KEY = e => e.key, VAL = e => e.value;
class OMap extends PyDict {
  constructor(o){ super(); this.ord = new Order(o); }
  entry(k){
    const o = this.ord;
    if (o.mode !== 'sorted') return this.index.get(o.ks(k));
    const i = o.lower(this.entries, KEY, k), e = this.entries[i];
    return e && o.cmp(k, e.key) >= 0 ? e : undefined;
  }
  has(k){ return this.entry(k) !== undefined; }
  get(k){ const e = this.entry(k); return e ? e.value : undefined; }
  set(k, v){
    this.ver++;
    const e = this.ord && !this.ord.multi && this.entry(k);
    if (e){ e.value = v; return e; }
    const ne = { id: nextId(), key: k, value: v };
    if (this.ord.mode !== 'sorted') this.index.set(this.ord.ks(k), ne);
    this.ord.place(this.entries, ne, KEY);
    return ne;
  }
  removeEntry(e){ const i = this.entries.indexOf(e); if (i < 0) return; this.ver++; this.entries.splice(i, 1); if (this.ord.mode !== 'sorted') this.index.delete(this.ord.ks(e.key)); }
  delete(k){ const e = this.entry(k); if (!e) return false; this.removeEntry(e); return true; }
  fresh(){ const m = new OMap(this.ord.o); m.kt = this.kt; m.vt = this.vt; m.jt = this.jt; m.identity = this.identity; return m; }
  copy(f = x => x){ const m = this.fresh(); m.ord.bk = this.ord.bk; m.entries = this.entries.map(e => ({ id: nextId(), key: f(e.key), value: f(e.value), h: e.h })); if (this.ord.mode !== 'sorted') for (const e of m.entries) m.index.set(m.ord.ks(e.key), e); return m; }
  take(o){ this.ver++; this.entries = o.entries; this.index = o.index; this.ord = o.ord; }
}
class OSet extends PySet {
  constructor(o){ super(); this.ord = new Order(o); }
  item(v){
    const o = this.ord;
    if (o.mode !== 'sorted') return this.index.get(o.ks(v));
    const i = o.lower(this.items, VAL, v), e = this.items[i];
    return e && o.cmp(v, e.value) >= 0 ? e : undefined;
  }
  has(v){ return this.item(v) !== undefined; }
  add(v){
    if (!this.ord.multi && this.item(v)) return false;
    const it = { id: nextId(), value: v };
    if (this.ord.mode !== 'sorted') this.index.set(this.ord.ks(v), it);
    this.ord.place(this.items, it, VAL); this.ver++;
    return it;
  }
  removeItem(it){ const i = this.items.indexOf(it); if (i < 0) return; this.ver++; this.items.splice(i, 1); if (this.ord.mode !== 'sorted'){ const k = this.ord.ks(it.value), other = this.ord.multi && this.items.find(x => this.ord.ks(x.value) === k); if (other) this.index.set(k, other); else this.index.delete(k); } }
  discard(v){ const it = this.item(v); if (!it) return false; this.removeItem(it); return true; }
  count(v){ if (!this.ord.multi) return this.has(v) ? 1 : 0; if (this.ord.mode === 'sorted') return this.ord.upper(this.items, VAL, v) - this.ord.lower(this.items, VAL, v); const k = this.ord.ks(v); return this.items.filter(x => this.ord.ks(x.value) === k).length; }
  fresh(){ const s = new OSet(this.ord.o); s.et = this.et; s.jt = this.jt; s.identity = this.identity; return s; }
  copy(f = x => x){ const s = this.fresh(); s.ord.bk = this.ord.bk; s.items = this.items.map(e => ({ id: nextId(), value: f(e.value), h: e.h })); if (this.ord.mode !== 'sorted') for (const e of s.items) s.index.set(s.ord.ks(e.value), e); return s; }
  take(o){ this.ver++; this.items = o.items; this.index = o.index; this.ord = o.ord; }
}

/* ---------- hashes ---------- */
const M64 = 0xc6a4a7935bd1e995n, mask = x => BigInt.asUintN(64, x), mix = v => v ^ (v >> 47n);
function murmur(bytes){ // libstdc++ _Hash_bytes, 64 bit
  const len = bytes.length, load = (i, n) => { let r = 0n; for (let k = n - 1; k >= 0; k--) r = (r << 8n) | BigInt(bytes[i + k]); return r; };
  let h = 0xc70f6907n ^ mask(BigInt(len) * M64), i = 0;
  for (; i + 8 <= len; i += 8){ const d = mask(mix(mask(load(i, 8) * M64)) * M64); h = mask((h ^ d) * M64); }
  if (len & 7) h = mask((h ^ load(i, len & 7)) * M64);
  return mix(mask(mix(h) * M64));
}
function doubleBits(x){ const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, x); return d.getBigInt64(0); }
function cppHash(v){
  if (typeof v === 'string') return murmur(Array.from(v, c => c.charCodeAt(0) & 255));
  if (typeof v === 'number' && Number.isInteger(v)) return v >= 0 ? v : BigInt(v);
  if (v instanceof Num && v.t !== 'double' && v.t !== 'float' || typeof v === 'bigint' || typeof v === 'boolean') return BigInt(raw(v));
  if (isNumeric(v)){ const x = num(v); if (x === 0) return 0; const b = mask(doubleBits(x)); return murmur(Array.from({ length: 8 }, (_, i) => Number((b >> BigInt(8 * i)) & 255n))); }
  const o = v && v.isPtr ? v.target() : v; return o && o.id ? o.id : 0;
}
function javaHash(v, user){
  const H = x => javaHash(x, user);
  if (v === null) return 0;
  if (typeof v === 'string'){ let h = 0; for (let i = 0; i < v.length; i++) h = (Math.imul(31, h) + v.charCodeAt(i)) | 0; return h; }
  if (typeof v === 'boolean') return v ? 1231 : 1237;
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'bigint') return Number(BigInt.asIntN(32, v ^ (BigInt.asUintN(64, v) >> 32n)));
  if (v instanceof Num && v.t !== 'double' && v.t !== 'float') return v.v;
  if (isNumeric(v)){ const b = doubleBits(num(v)); return Number(BigInt.asIntN(32, b ^ (BigInt.asUintN(64, b) >> 32n))); }
  if (v instanceof PyList && !v.identity) return v.items.reduce((h, it) => (Math.imul(31, h) + H(it.value)) | 0, 1);
  if (v instanceof PyTuple) return H(v.values[0]) ^ H(v.values[1]);
  if (v instanceof PySet) return v.items.reduce((h, it) => (h + H(it.value)) | 0, 0);
  if (v instanceof PyDict) return v.entries.reduce((h, e) => (h + (H(e.key) ^ H(e.value))) | 0, 0);
  const u = user && user(v); return u !== null && u !== undefined && u !== false ? u : v.id || 0;
}

/* ---------- heaps with the real library's element layout ---------- */
const Heap = {
  // less(a, b): a has lower priority than b (C++ comparator convention)
  cppPush(l, less){ const a = l.items; let i = a.length - 1; const e = a[i]; while (i > 0){ const p = (i - 1) >> 1; if (!less(a[p].value, e.value)) break; a[i] = a[p]; i = p; } a[i] = e; l.ver++; },
  adjust(a, hole, len, e, less){ const top = hole; let c = hole; while (c < ((len - 1) >> 1)){ c = 2 * (c + 1); if (less(a[c].value, a[c - 1].value)) c--; a[hole] = a[c]; hole = c; } if ((len & 1) === 0 && c === ((len - 2) >> 1)){ c = 2 * (c + 1); a[hole] = a[c - 1]; hole = c - 1; } while (hole > top){ const p = (hole - 1) >> 1; if (!less(a[p].value, e.value)) break; a[hole] = a[p]; hole = p; } a[hole] = e; },
  cppPop(l, less){ const a = l.items, top = a[0], e = a.pop(); l.ver++; if (a.length) Heap.adjust(a, 0, a.length, e, less); return top.value; },
  cppMake(l, less){ const a = l.items, n = a.length; l.ver++; if (n < 2) return; for (let p = (n - 2) >> 1; p >= 0; p--) Heap.adjust(a, p, n, a[p], less); },
  // cmp(a, b) < 0: a comes out first (Java)
  up(a, k, x, cmp){ while (k > 0){ const p = (k - 1) >>> 1; if (cmp(x.value, a[p].value) >= 0) break; a[k] = a[p]; k = p; } a[k] = x; },
  down(a, k, x, n, cmp){ const half = n >>> 1; while (k < half){ let c = 2 * k + 1; if (c + 1 < n && cmp(a[c].value, a[c + 1].value) > 0) c++; if (cmp(x.value, a[c].value) <= 0) break; a[k] = a[c]; k = c; } a[k] = x; },
  javaPush(l, cmp){ l.ver++; Heap.up(l.items, l.items.length - 1, l.items[l.items.length - 1], cmp); },
  javaPop(l, cmp){ const a = l.items, top = a[0], x = a.pop(); l.ver++; if (a.length) Heap.down(a, 0, x, a.length, cmp); return top.value; },
  javaRemoveAt(l, i, cmp){ const a = l.items; l.ver++; const x = a.pop(); if (i === a.length) return; Heap.down(a, i, x, a.length, cmp); if (a[i] === x) Heap.up(a, i, x, cmp); },
  javaMake(l, cmp){ const a = l.items; l.ver++; for (let i = (a.length >>> 1) - 1; i >= 0; i--) Heap.down(a, i, a[i], a.length, cmp); },
};

/* ---------- printf ---------- */
function sprintf(f, args, str){
  let k = 0;
  return f.replace(/%(\d+\$)?([-+ 0,#]*)(\d+|\*)?(?:\.(\d+))?(hh|h|ll|l|z)?([a-zA-Z%])/g, (_, pos, fl, w, p, _l, c) => {
    if (c === '%') return '%'; if (c === 'n') return '\n';
    if (w === '*') w = num(args[k++]);
    const v = args[pos ? parseInt(pos) - 1 : k++];
    if (v === undefined) throw new RtError('MissingFormatArgumentException', `Format specifier '%${c}'`);
    let s, neg = false;
    if ('diu'.includes(c)){ let b = big(v); neg = b < 0n; s = String(neg ? -b : b); if (fl.includes(',')) s = s.replace(/\B(?=(\d{3})+$)/g, ','); }
    else if ('feEgG'.includes(c)){ const x = num(v); neg = x < 0 || Object.is(x, -0); const a = Math.abs(x); s = !isFinite(a) ? String(a) : c === 'f' ? fixed(a, p === undefined ? 6 : +p) : c === 'g' || c === 'G' ? general(a, p === undefined ? 6 : +p) : a.toExponential(p === undefined ? 6 : +p).replace(/e([+-])(\d)$/, 'e$10$2'); if (fl.includes(',')) s = s.replace(/^\d+/, m => m.replace(/\B(?=(\d{3})+$)/g, ',')); }
    else if ('xXo'.includes(c)){ const b = big(v), r = c === 'o' ? 8 : 16; s = (b < 0n ? BigInt.asUintN(typeof raw(v) === 'bigint' ? 64 : 32, b) : b).toString(r); }
    else if (c === 'c') s = isChar(v) ? charStr(v) : typeof v === 'string' ? v : String.fromCharCode(num(v));
    else { s = str(v); if (p !== undefined) s = s.slice(0, +p); }
    if (c === c.toUpperCase()) s = s.toUpperCase();
    const sign = neg ? '-' : fl.includes('+') && 'dfieg'.includes(c) ? '+' : '';
    const width = +w || 0;
    if (fl.includes('0') && !fl.includes('-')) s = s.padStart(width - sign.length, '0');
    s = sign + s;
    return fl.includes('-') ? s.padEnd(width) : s.padStart(width);
  });
}
function fixed(x, p){ return x < 1e21 ? x.toFixed(p) : BigInt(x) + (p ? '.' + '0'.repeat(p) : ''); }
function general(x, p){ // %g
  if (x === 0) return '0'; p = p || 1;
  const e = parseInt(x.toExponential(p - 1).split('e')[1]);
  if (e < -4 || e >= p){ const [m, ex] = x.toExponential(p - 1).split('e'); return (m.includes('.') ? m.replace(/\.?0+$/, '') : m) + 'e' + ex[0] + ex.slice(1).padStart(2, '0'); }
  const s = x.toFixed(Math.max(0, p - 1 - e)); return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

const exportObj = { RtError, UNINIT, HOLE, Num, ch, dbl, flt, ul, tag, RANK, isNumeric, raw, num, big, isChar, charStr, cast, NUM_TYPES, arith, numCmp, makeKeyStr, OMap, OSet, KEY, VAL, cppHash, javaHash, Heap, sprintf, fixed, general };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.CLikeRuntime = exportObj;
})();
