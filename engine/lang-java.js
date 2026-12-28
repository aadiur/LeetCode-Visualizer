"use strict";
(function(){
/* ===================== JAVA LANGUAGE MODULE =====================
   Objects, arrays and collections are references. HashMap / HashSet iterate in the order the
   real JDK would, and PriorityQueue keeps the JDK's array layout. */
const req = (f, g) => typeof require !== 'undefined' ? require(f) : self[g];
const RT = req('./runtime.js', 'PyRuntime');
const VI = req('./input.js', 'VizInput');
const CR = req('./clike-runtime.js', 'CLikeRuntime');
const X = req('./clike-exec.js', 'CLikeExec');
const { Typed, NT } = req('./clike-typed.js', 'CLikeTyped');
const { parse, CSyntaxError } = req('./clike-parser.js', 'CLikeParser');
const { nextId, PyList, PyObject, PyTuple } = RT;
const { RtError, UNINIT, Num, ch, dbl, tag, isNumeric, num, big, isChar, charStr, cast, arith, numCmp, OMap, OSet, Heap } = CR;
const { Scope, LV, Cell, ItemLV, CClass, Fn, NativeFn, Thrown, NEXT, BRK, RET } = X;

const err = (t, m) => new RtError(t, m);
class SB { constructor(s){ this.s = s; } }                         // StringBuilder
class NS { constructor(name){ this.name = name; } }                // a library class used as a name
class View { constructor(m, kind){ this.m = m; this.kind = kind; } } // map.keySet() / values() / entrySet()
class Stream { constructor(vals, prim){ this.vals = vals; this.prim = prim || null; } }
class Opt { constructor(v){ this.v = v; } }
class JIter { constructor(next, has, remove){ this.next = next; this.has = has; this.remove = remove; } }
class Input { constructor(eng){ this.eng = eng; } }
class Rand { // java.util.Random
  constructor(seed){ this.s = BigInt.asUintN(48, seed ^ 0x5DEECE66Dn); }
  bits(n){ this.s = BigInt.asUintN(48, this.s * 0x5DEECE66Dn + 0xBn); return Number(BigInt.asIntN(32, this.s >> BigInt(48 - n))); }
  int(b){ if (b === undefined) return this.bits(32); if ((b & -b) === b) return Number((BigInt(b) * BigInt(this.bits(31))) >> 31n); let r = this.bits(31), v; for (;;){ v = r % b; if (((r - v + (b - 1)) | 0) === r - v + (b - 1)) return v; r = this.bits(31); } }
  dbl(){ return (this.bits(26) * 134217728 + this.bits(27)) / 9007199254740992; }
}
function entry(m, e){ const t = new PyTuple([e.key, e.value]); t.id = e.pid || (e.pid = t.id); t.entry = e; t.dict = m; return t; }
const ek = t => t.values[0], ev = t => t.entry ? t.entry.value : t.values[1];

const WRAP = { Integer: 'int', Long: 'long', Double: 'double', Character: 'char', Float: 'float', Short: 'short', Byte: 'byte' };
const EXC = { Throwable: null, Exception: 'Throwable', Error: 'Throwable', RuntimeException: 'Exception', IllegalArgumentException: 'RuntimeException', IllegalStateException: 'RuntimeException', NumberFormatException: 'IllegalArgumentException', ArithmeticException: 'RuntimeException', NullPointerException: 'RuntimeException', ClassCastException: 'RuntimeException', IndexOutOfBoundsException: 'RuntimeException', ArrayIndexOutOfBoundsException: 'IndexOutOfBoundsException', StringIndexOutOfBoundsException: 'IndexOutOfBoundsException', NegativeArraySizeException: 'RuntimeException', UnsupportedOperationException: 'RuntimeException', ConcurrentModificationException: 'RuntimeException', NoSuchElementException: 'RuntimeException', InputMismatchException: 'NoSuchElementException', EmptyStackException: 'RuntimeException', InterruptedException: 'Exception', IOException: 'Exception', CloneNotSupportedException: 'Exception', AssertionError: 'Error', StackOverflowError: 'Error', MissingFormatArgumentException: 'IllegalArgumentException', TimeoutException: 'Exception' };
const EXC_PKG = n => /^(NoSuchElement|InputMismatch|ConcurrentModification|EmptyStack|MissingFormat)/.test(n) ? 'java.util.' : n === 'IOException' ? 'java.io.' : 'java.lang.';
const LISTS = new Set(['ArrayList', 'LinkedList', 'Vector', 'Stack', 'ArrayDeque', 'PriorityQueue', 'CopyOnWriteArrayList', 'LinkedBlockingQueue', 'ConcurrentLinkedQueue', 'ConcurrentLinkedDeque', 'PriorityBlockingQueue']);
const SETS = { HashSet: 'java', LinkedHashSet: 'insert', TreeSet: 'sorted', ConcurrentSkipListSet: 'sorted' }, MAPS = { HashMap: 'java', LinkedHashMap: 'insert', TreeMap: 'sorted', ConcurrentHashMap: 'java', IdentityHashMap: 'java', EnumMap: 'sorted', Hashtable: 'java' };
const LISTY = new Set(['List', 'Collection', 'Iterable', 'Queue', 'Deque', ...LISTS]);
const STATICS = new Set(['Math', 'StrictMath', 'Integer', 'Long', 'Double', 'Float', 'Short', 'Byte', 'Character', 'Boolean', 'String', 'Arrays', 'Collections', 'List', 'Set', 'Map', 'Map.Entry', 'Entry', 'AbstractMap', 'Objects', 'Collectors', 'IntStream', 'LongStream', 'DoubleStream', 'Stream', 'Comparator', 'System', 'Optional', 'OptionalInt', 'Function', 'UnaryOperator', 'ThreadLocalRandom', 'Thread', 'StringBuilder']);
const FUNCTIONAL = ['compare', 'apply', 'accept', 'test', 'get', 'run', 'call', 'applyAsInt', 'applyAsLong', 'applyAsDouble', 'getAsInt'];

const PRELUDE = {
  TreeNode: 'class TreeNode { int val; TreeNode left; TreeNode right; TreeNode() {} TreeNode(int val) { this.val = val; } TreeNode(int val, TreeNode left, TreeNode right) { this.val = val; this.left = left; this.right = right; } }',
  ListNode: 'class ListNode { int val; ListNode next; ListNode() {} ListNode(int val) { this.val = val; } ListNode(int val, ListNode next) { this.val = val; this.next = next; } }',
  graph: 'class Node { public int val; public List<Node> neighbors; public Node() { val = 0; neighbors = new ArrayList<Node>(); } public Node(int v) { val = v; neighbors = new ArrayList<Node>(); } public Node(int v, ArrayList<Node> n) { val = v; neighbors = n; } }',
  nary: 'class Node { public int val; public List<Node> children; public Node() {} public Node(int v) { val = v; } public Node(int v, List<Node> c) { val = v; children = c; } }',
  random: 'class Node { int val; Node next; Node random; public Node(int val) { this.val = val; } }',
  connect: 'class Node { public int val; public Node left; public Node right; public Node next; public Node() {} public Node(int v) { val = v; } public Node(int v, Node l, Node r, Node n) { val = v; left = l; right = r; next = n; } }',
  tree: 'class Node { public int val; public Node left; public Node right; public Node() {} public Node(int v) { val = v; } public Node(int v, Node l, Node r) { val = v; left = l; right = r; } }',
  linked: 'class Node { public int val; public Node next; public Node() {} public Node(int v) { val = v; } public Node(int v, Node n) { val = v; next = n; } }',
};

class Java extends Typed {
  constructor(ast, src, opts){
    super('java', ast, src, opts);
    this.reps = new Map(); this.stdin = ''; this.inPos = 0; this.OUT = new NS('out'); this.ERR = new NS('err');
    this.natural = (a, b) => this.cmp(a, b);
    this.ks = CR.makeKeyStr({ typed: true, userKey: o => this.userKey(o) });
    this.hash = v => CR.javaHash(v, o => o instanceof PyObject ? this.hashOf(o) : null);
  }
  hashOf(o){
    if (o.enumName) return null;
    const m = o.klass.find('hashCode'); if (m) return num(this.quietly(() => this.callOver(m, o, [], null, 'hashCode')));
    if (o.klass.node && o.klass.node.kind === 'record') return [...o.attrs.values()].reduce((h, v) => (Math.imul(31, h) + this.hash(v)) | 0, 0);
    return null;
  }
  userKey(o){
    if (o.klass.node && o.klass.node.kind === 'record' && !o.klass.find('equals')) return 'R' + o.klass.name + '|' + [...o.attrs.values()].map(v => this.ks(v)).join('|');
    if (!o.klass.find('equals')) return null;
    const h = this.hashOf(o), l = this.reps.get(h) || (this.reps.set(h, []), this.reps.get(h));
    let r = l.find(x => x === o) || l.find(x => this.equals(o, x)); if (!r) l.push(r = o);
    return 'u' + r.id;
  }
  builtinClass(n){
    if (!(n in EXC)) return null;
    if (this.classes.has(n)) return this.classes.get(n);
    const k = new CClass(n, { members: [], bases: [], kind: 'class' }); k.scope = new Scope(this.globals); k.exc = true;
    k.native = (o, a) => { const m = a.find(x => typeof x === 'string'); o.attrs.set('message', m === undefined ? null : m); };
    k.base = EXC[n] ? this.builtinClass(EXC[n]) : null; k.bases = k.base ? [k.base] : []; this.classes.set(n, k); return k;
  }

  /* ---------- text ---------- */
  prim(v){
    if (v === undefined || v === null) return null;
    if (v === UNINIT) return { __lit: '?', t: 'uninit' };
    if (typeof v === 'bigint') return v >= -9007199254740991n && v <= 9007199254740991n ? Number(v) : { __lit: String(v), t: 'int' };
    if (v instanceof Num){ if (v.t === 'char') return { __lit: v.v === 0 ? '\\0' : charStr(v), t: 'char' }; if (v.t === 'double' || v.t === 'float') return { __lit: this.text(v), t: 'double', n: v.v }; return v.v; }
    if (typeof v === 'number') return Number.isInteger(v) ? v : { __lit: this.text(v), t: 'double', n: v };
    if (v instanceof SB) return v.s;
    if (v instanceof Fn || v instanceof NativeFn) return { __func: v.name };
    return { __lit: this.repr(v), t: 'other' };
  }
  text(v){
    if (v === null || v === undefined) return 'null';
    switch (typeof v){ case 'string': return v; case 'boolean': case 'bigint': return String(v); case 'number': return Number.isInteger(v) ? String(v) : javaDouble(v); }
    if (v instanceof Num) return v.t === 'char' ? charStr(v) : v.t === 'double' ? javaDouble(v.v) : v.t === 'float' ? javaFloat(v.v) : String(v.v);
    const T = x => this.text(x);
    if (v instanceof PyList){ if (v.identity) return `[${v.et ? arrayCode(v.et) : 'I'}@${(v.id * 2654435 & 0xfffffff).toString(16)}`; return '[' + v.items.map(it => T(it.value)).join(', ') + ']'; }
    if (v instanceof OSet) return '[' + v.items.map(it => T(it.value)).join(', ') + ']';
    if (v instanceof OMap) return '{' + v.entries.map(e => T(e.key) + '=' + T(e.value)).join(', ') + '}';
    if (v instanceof PyTuple) return T(ek(v)) + '=' + T(ev(v));
    if (v instanceof View) return '[' + this.vals(v).map(T).join(', ') + ']';
    if (v instanceof SB) return v.s;
    if (v instanceof Opt) return v.v === null ? 'Optional.empty' : `Optional[${T(v.v)}]`;
    if (v instanceof PyObject){
      const m = v.klass.find('toString'); if (m) return this.quietly(() => this.callOver(m, v, [], null, 'toString'));
      if (v.enumName) return v.enumName;
      if (v.klass.node.kind === 'record') return `${v.klass.name}[${[...v.attrs].map(([k, x]) => k + '=' + T(x)).join(', ')}]`;
      if (v.klass.isA(this.builtinClass('Throwable'))){ const g = v.klass.find('getMessage'), msg = g ? this.quietly(() => this.callOver(g, v, [], null, 'getMessage')) : v.attrs.get('message'); return (v.klass.exc ? EXC_PKG(v.klass.name) : '') + v.klass.name + (msg === null ? '' : ': ' + msg); }
      return `${v.klass.name}@${(v.id * 2654435 & 0xfffffff).toString(16)}`;
    }
    return v.name || 'lambda';
  }
  repr(v, d = 0){
    if (typeof v === 'string') return JSON.stringify(v);
    if (isChar(v)) return "'" + (v.v === 0 ? '\\0' : charStr(v)) + "'";
    if (v === UNINIT) return '?';
    if (d > 3) return '…';
    const R = x => this.repr(x, d + 1), list = (xs, a, b) => a + xs.slice(0, 24).join(', ') + (xs.length > 24 ? ', …' : '') + b;
    if (v instanceof PyList) return list(v.items.slice(0, 25).map(it => R(it.value)), '[', ']');
    if (v instanceof OSet) return list(v.items.slice(0, 25).map(it => R(it.value)), '[', ']');
    if (v instanceof View) return list(this.vals(v).slice(0, 25).map(R), '[', ']');
    if (v instanceof OMap) return list(v.entries.slice(0, 25).map(e => R(e.key) + '=' + R(e.value)), '{', '}');
    if (v instanceof PyTuple) return R(ek(v)) + '=' + R(ev(v));
    if (v instanceof SB) return JSON.stringify(v.s);
    if (v instanceof Stream) return 'stream'; if (v instanceof JIter) return 'iterator';
    if (v instanceof PyObject && !v.enumName && !v.klass.exc && !v.klass.find('toString')){ const a = v.attrs; if (a.has('val')) return `${v.klass.name}(${R(a.get('val'))})`; return d > 1 ? v.klass.name : `${v.klass.name}{${[...a].slice(0, 4).map(([k, x]) => `${k}: ${this.repr(x, d + 2)}`).join(', ')}}`; }
    return this.text(v);
  }

  truthy(v){ if (typeof v === 'boolean') return v; if (v === null) throw err('NullPointerException', 'a Boolean is null'); throw this.compileError(`${this.short(v)} cannot be converted to boolean`); }
  cmp(a, b){
    if (a === null || b === null) throw err('NullPointerException', 'comparing with null');
    if (isNumeric(a) && isNumeric(b)) return numCmp('<', a, b) ? -1 : numCmp('>', a, b) ? 1 : 0;
    if (typeof a === 'string' && typeof b === 'string') return strCmp(a, b);
    if (typeof a === 'boolean') return a === b ? 0 : a ? 1 : -1;
    if (a instanceof PyObject){ const m = a.klass.find('compareTo'); if (m) return num(this.quietly(() => this.callOver(m, a, [{ v: b }], null, 'compareTo'))); if (a.enumName) return a.ordinal - b.ordinal; }
    throw err('ClassCastException', `${this.short(a)} cannot be compared (it is not Comparable)`);
  }
  cmpOf(f){ return f === null || f === undefined ? this.natural : (a, b) => num(this.callback(f, [a, b], null, true)); }
  equals(a, b){
    if (a === null || b === null) return a === b;
    if (a instanceof PyObject){ const m = a.klass.find('equals'); if (m) return this.quietly(() => this.callOver(m, a, [{ v: b }], null, 'equals')); if (a.klass.node.kind !== 'record') return a === b; return b instanceof PyObject && a.klass === b.klass && [...a.attrs].every(([k, x]) => this.equals(x, b.attrs.get(k))); }
    if (typeof a !== 'object' || a instanceof Num) return tag(a) === tag(b) && CR.raw(a) === CR.raw(b);
    if (a instanceof SB) return a === b;
    if (a instanceof PyList && a.identity) return a === b;
    if (a instanceof PyList){ return b instanceof PyList && !b.identity && a.items.length === b.items.length && a.items.every((it, i) => this.equals(it.value, b.items[i].value)); }
    if (a instanceof OSet || a instanceof View){ const x = this.vals(a), y = b instanceof OSet || b instanceof View ? this.vals(b) : null; return !!y && x.length === y.length && x.every(v => y.some(w => this.equals(v, w))); }
    if (a instanceof OMap) return b instanceof OMap && a.entries.length === b.entries.length && a.entries.every(e => { const f = b.entry(e.key); return f && this.equals(e.value, f.value); });
    if (a instanceof PyTuple) return b instanceof PyTuple && this.equals(ek(a), ek(b)) && this.equals(ev(a), ev(b));
    if (a instanceof Opt) return b instanceof Opt && this.equals(a.v, b.v);
    return a === b;
  }

  /* ---------- values ---------- */
  convObj(T, v){
    if (T.d) return v;
    const w = WRAP[T.n];
    if (w && isNumeric(v) && tag(v) !== w) return cast(w, v, true);
    if (v instanceof PyList && v.jt === 'LinkedList' && T.n === 'List') v.roleHint = null;
    return v;
  }
  def(T, zero){ if (!zero) return UNINIT; const nt = this.numType(T); return nt ? (nt === 'bool' ? false : cast(nt, 0, true)) : null; }
  arrayOf(vals, et){ const l = new PyList(vals); l.identity = true; l.et = et; return l; }
  build(T, n, sc){ if (!T || !T.d) throw this.compileError('an array initializer needs an array type'); const E = this.elemT(T); return this.arrayOf(n.items.map(x => this.evalTo(E, x, sc)), E); }
  list(vals, sc){ // shares its name with Exec.list(statements, scope)
    if (sc instanceof Scope) return super.list(vals, sc);
    const l = new PyList(vals); l.jt = sc || 'ArrayList'; l.roleHint = { Stack: 'stack', ArrayDeque: 'queue', LinkedList: 'queue', PriorityQueue: 'heap' }[l.jt] || (/Queue|Deque/.test(l.jt) ? 'queue' : null); return l;
  }
  set_(mode, vals, cmp, cap){ const s = new OSet({ mode, cmp: cmp || this.natural, ks: this.ks, hash: this.hash, cap }); s.jt = 'Set'; for (const v of vals || []) s.add(v); return s; }
  map_(mode, cmp, cap){ const m = new OMap({ mode, cmp: cmp || this.natural, ks: this.ks, hash: this.hash, cap }); m.jt = 'Map'; return m; }
  vals(c){ // elements of anything iterable
    if (c === null) throw err('NullPointerException', 'the collection is null');
    if (c instanceof View) return c.kind === 'keys' ? c.m.entries.map(e => e.key) : c.kind === 'values' ? c.m.entries.map(e => e.value) : c.m.entries.map(e => entry(c.m, e));
    if (c instanceof PyList || c instanceof OSet) return c.items.map(it => it.value);
    if (c instanceof Stream) return c.vals;
    if (c instanceof PyObject){ const it = this.elements(c, {}), out = []; for (let lv = it.next(); lv; lv = it.next()) out.push(lv.get()); return out; }
    throw this.compileError(`${this.short(c)} is not a collection`);
  }

  /* ---------- names, classes ---------- */
  ident(name){ return STATICS.has(name) || this.classNamed(name, this.globals) || LISTS.has(name) || name in SETS || name in MAPS ? new NS(name) : undefined; }
  staticMember(n, sc){
    if (n.o.type === 'Id' && !this.lookup(n.o.name, sc)){
      if (n.name === 'class') return new Cell(new NS(n.o.name));
      const k = this.classNamed(n.o.name, sc);
      if (k){ const c = k.static_(n.name); if (c) return c; if (k.nested && k.nested.has(n.name)) return new Cell(new NS(n.name)); throw this.compileError(`${k.name} has no static field '${n.name}'`); }
      const S = { 'Integer.MAX_VALUE': 2147483647, 'Integer.MIN_VALUE': -2147483648, 'Long.MAX_VALUE': 9223372036854775807n, 'Long.MIN_VALUE': -9223372036854775808n, 'Double.MAX_VALUE': dbl(Number.MAX_VALUE), 'Double.MIN_VALUE': 5e-324, 'Double.POSITIVE_INFINITY': Infinity, 'Double.NEGATIVE_INFINITY': -Infinity, 'Double.NaN': NaN, 'Character.MAX_VALUE': ch(65535), 'Short.MAX_VALUE': cast('short', 32767), 'Byte.MAX_VALUE': cast('byte', 127), 'Math.PI': Math.PI, 'Math.E': Math.E, 'System.out': this.OUT, 'System.err': this.ERR, 'System.in': new NS('in'), 'Boolean.TRUE': true, 'Boolean.FALSE': false, 'Map.Entry': new NS('Map.Entry'), 'String.CASE_INSENSITIVE_ORDER': new NativeFn('ci', ([a, b]) => strCmp(a.toLowerCase(), b.toLowerCase())), 'Collections.EMPTY_LIST': this.list([]) };
      const key = n.o.name + '.' + n.name; if (key in S) return new Cell(S[key]);
      if (STATICS.has(n.o.name)) throw this.compileError(`${key} is not supported`);
    }
    return null;
  }
  member(o, name, n){
    if (name === 'length' && o instanceof PyList && o.identity) return o.items.length;
    if (o instanceof NS){ const k = this.classNamed(o.name, this.globals), c = k && k.static_(name); if (c) return c.get(); }
    if (o instanceof AbstractEntry) return null;
    throw this.compileError(`${this.short(o)} has no field '${name}'`);
  }
  defineEnum(){ }
  defineClass(n, sc, outer, quiet){
    if (n.record){ for (const p of n.record) if (!n.members.some(m => m._rec === p.name)) n.members.push({ type: 'Field', _rec: p.name, decls: [{ name: p.name, T: p.T }] }); }
    const k = super.defineClass(n, sc, outer, quiet);
    if (n.record){
      const cs = k.over.get('<init>'), compact = cs && cs.find(f => f.node.compact);
      if (compact && !compact._done){ compact._done = true; if (!n._sync){ n._sync = true; for (const p of n.record) compact.node.body.body.push({ type: 'Expr', line: n.line, s: 0, e: 0, _txt: `this.${p.name} = ${p.name}`, x: { type: 'Asg', op: '=', line: n.line, s: 0, e: 0, _txt: '', l: { type: 'Member', o: { type: 'This', line: n.line }, name: p.name, line: n.line, _txt: `this.${p.name}` }, r: { type: 'Id', name: p.name, line: n.line, _txt: p.name } } }); } }
    }
    return k;
  }
  linkClass(k){ super.linkClass(k); }
  staticInit(k){
    if (k.node.enums){
      const all = k.node.enums.map((c, i) => { const o = new PyObject(k); o.enumName = c.name; o.ordinal = i; const cell = new Cell(o, null, c.name); cell.keep = true; k.statics.set(c.name, cell); return o; });
      k.enumAll = all;
      super.staticInit(k);
      k.node.enums.forEach((c, i) => { this.presetFields(all[i], k); this.initObject(all[i], k, c.args.map(a => this.prep(a, k.scope)), c.line); if (!all[i].attrs.size) all[i].attrs.set('name', c.name); });
      return;
    }
    super.staticInit(k);
  }
  prologue(fn, sc, line){
    const first = fn.body.body[0], c = first && first.type === 'Expr' && first.x.type === 'Call' && first.x.f.type;
    if (c === 'Super' || c === 'This') return; // that call initializes the object
    const k = fn.owner; if (k.base) this.initObject(sc.self, k.base, [], line);
    this.initFields(sc.self, k);
  }
  ctorCall(kind, n, sc){
    const s = sc.selfScope(), k = s.klass, args = n.args.map(a => this.prep(a, sc));
    if (kind === 'This'){ this.initObject(s.self, k, args, n.line); return null; }
    if (k.base) this.initObject(s.self, k.base, args, n.line);
    this.initFields(s.self, k); return null;
  }
  initObject(o, k, args, line){
    if (k.node && k.node.kind === 'record' && !k.over.has('<init>')){ const fs = k.node.record; if (args.length !== fs.length) throw this.compileError(`${k.name} takes ${fs.length} arguments`); fs.forEach((f, i) => o.attrs.set(f.name, this.cellFor(f, args[i]).get())); return; }
    super.initObject(o, k, args, line);
  }
  initFields(o, k){
    if (!k.fields.some(f => f.init || f.block)) return;
    const sc = this.objScope(o, k), f0 = this.frame, keep = f0 && f0.scope;
    for (const f of k.fields){
      if (f.block){ this.block(f.block.body, sc); if (f0) f0.scope = keep; }
      else if (f.init) o.attrs.set(f.name, this.evalTo(f.T, f.init, sc));
    }
  }
  catches(h, v){ return h.types.some(T => { const k = this.classNamed(T.n, this.globals) || this.builtinClass(T.n); return k && v.klass.isA(k); }); }
  bindCatch(h, v, s){ s.vars.set(h.name, new Cell(v, h.types[0], h.name)); }
  excObject(e){ const o = new PyObject(this.builtinClass(e.type) || this.builtinClass('RuntimeException')); o.attrs.set('message', e.message); return o; }
  thrown(v){ if (v === null) return err('NullPointerException', 'throwing null'); return new Thrown(v, this.text(v)); }
  functorOf(o, argc){ for (const n of FUNCTIONAL){ const m = o.klass.find(n); if (m) return m; } for (const l of o.klass.over.values()) if (l[0].name !== o.klass.name && l[0].params.length === argc) return l; return null; }
  scoreObj(T, v){
    if (T.n === 'Object') return 1;
    if (v instanceof PyList) return v.identity ? (T.d ? 4 : -9) : LISTY.has(T.n) ? 3 : -9;
    if (T.d) return -9;
    if (v instanceof OMap) return /Map/.test(T.n) ? 3 : -9; if (v instanceof OSet) return /Set|Collection/.test(T.n) ? 3 : -9;
    if (v instanceof PyObject){ const k = this.classNamed(T.n, this.globals); return k ? (v.klass === k ? 4 : v.klass.isA(k) ? 3 : -9) : this.isGeneric(T) ? 1 : -1; }
    return 0;
  }
  caseMatches(v, t, sc){
    if (v === null){ if (t.type === 'Null') return true; throw err('NullPointerException', 'switch on null'); }
    if (v instanceof PyObject && v.enumName) return (t.type === 'Id' ? t.name : t.name) === v.enumName;
    if (t.type === 'Null') return false;
    const x = this.eval(t, sc); return typeof v === 'string' ? v === x : numCmp('==', v, x);
  }
  switchStmtValue(n, sc){
    const f = this.frame, v = this.eval(n.disc, sc);
    let k = n.cases.findIndex(c => c.tests.some(t => this.caseMatches(v, t, sc))); if (k < 0) k = n.cases.findIndex(c => c.dflt);
    if (k < 0) throw err('RuntimeException', `no switch case matches ${this.short(v)}`);
    const c0 = n.cases[k], s = new Scope(sc); if (f) f.scope = s;
    let r;
    if (c0.value) r = this.eval(c0.value, s);
    else { let c = NEXT; for (let i = k; i < (n.arrow ? k + 1 : n.cases.length) && !c; i++) c = this.list(n.cases[i].body, s); if (c === BRK && this.label === '\0yield'){ r = this.retv; this.retv = undefined; this.label = null; } else if (c === RET) throw this.compileError('return inside a switch expression'); }
    if (f) f.scope = sc;
    return r;
  }
  elements(src, n, sc){
    if (src === null) throw err('NullPointerException', `Cannot iterate because "${n.iter ? this.txt(n.iter) : 'the value'}" is null`);
    if (src instanceof PyList) return this.listElems(src, !src.identity);
    if (src instanceof OSet) return this.slotElems(src, e => new Cell(e.value), true);
    if (src instanceof View) return this.slotElems(src.m, e => new Cell(src.kind === 'keys' ? e.key : src.kind === 'values' ? e.value : entry(src.m, e)), true);
    let it = src;
    if (src instanceof PyObject){ const m = src.klass.find('iterator'); if (!m) throw this.compileError(`${src.klass.name} is not Iterable`); it = this.callOver(m, src, [], n.line, 'iterator'); }
    return { pos: -1, next: () => this.iterHas(it) ? new Cell(this.iterNext(it)) : null };
  }
  iterHas(it){ return it instanceof JIter ? it.has() : this.callOver(it.klass.find('hasNext'), it, [], null, 'hasNext'); }
  iterNext(it){ return it instanceof JIter ? it.next() : this.callOver(it.klass.find('next'), it, [], null, 'next'); }
  bindEach(n, lv, s){ const d = n.decl.decls[0], T = d.T || n.decl.T, v = this.conv(T, lv.get()); s.vars.set(d.name, new Cell(v, T, d.name)); return `${d.name} = ${this.short(v)}`; }

  /* ---------- expressions ---------- */
  indexLV(n, sc, read){
    const o = this.eval(n.o, sc), iv = this.eval(n.i, sc);
    if (o === null) throw err('NullPointerException', `Cannot ${read ? 'load from' : 'store to'} array because "${this.txt(n.o)}" is null`);
    if (!(o instanceof PyList && o.identity)) throw this.compileError(`${this.txt(n.o)} is not an array`);
    const i = num(iv);
    if (i < 0 || i >= o.items.length) throw err('ArrayIndexOutOfBoundsException', `Index ${i} out of bounds for length ${o.items.length}`);
    this.rec.access(o, i, read ? 0 : 1, this.names(n.i));
    return new ItemLV(o, o.items[i], o.et);
  }
  binopObj(op, a, b, n){
    if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return this.text(a) + this.text(b);
    if (op === '==' || op === '!=') return (a === b) === (op === '==');
    if (a === null || b === null) throw err('NullPointerException', `"${this.txt(a === null ? n.l || n : n.r)}" is null in '${op}'`);
    throw this.compileError(`bad operand types for '${op}': ${this.short(a)} and ${this.short(b)}`);
  }
  unaryMore(n, v){ if (v === null) throw err('NullPointerException', `${this.txt(n.x)} is null`); return super.unaryMore(n, v); }
  step(){ throw this.compileError('++ and -- need a number'); }
  castTo(T, v, n){
    if (v === null && !this.numType(T)) return null;
    if (v instanceof PyObject && !T.d){ const k = this.classNamed(T.n, this.globals); if (k && !v.klass.isA(k)) throw err('ClassCastException', `class ${v.klass.name} cannot be cast to class ${k.name}`); }
    if (T.n === 'Integer' && typeof v === 'string') throw err('ClassCastException', 'class java.lang.String cannot be cast to class java.lang.Integer');
    return this.conv(T, v);
  }
  lambda(n, sc){ return new Fn('(lambda)', n, sc, { lambda: true }); }
  evalMore(n, sc){
    switch (n.type){
      case 'InstOf': { const v = this.eval(n.x, sc), r = v !== null && this.instanceOf(v, n.T); if (r && n.bind) sc.vars.set(n.bind, new Cell(v, n.T, n.bind)); return r; }
      case 'MRef': return this.methodRef(n, sc);
      case 'Super': throw this.compileError("'super' can only be used to call methods here");
    }
    throw this.compileError(`'${this.txt(n)}' is not supported`);
  }
  instanceOf(v, T){
    if (T.n === 'Object') return true;
    if (v instanceof PyObject){ const k = this.classNamed(T.n, this.globals) || this.builtinClass(T.n); return !!k && v.klass.isA(k); }
    const t = tag(v); if (typeof v === 'string') return T.n === 'String' || T.n === 'CharSequence'; if (t === 'bool') return T.n === 'Boolean'; if (t) return WRAP[T.n] === t || T.n === 'Number' && t !== 'char';
    if (v instanceof PyList) return v.identity ? T.d > 0 : T.n === v.jt || LISTY.has(T.n) && T.n[0] !== 'A'; if (v instanceof OMap) return /Map/.test(T.n); if (v instanceof OSet) return /Set|Collection/.test(T.n); return false;
  }
  methodRef(n, sc){
    const name = n.name, line = n.line, F = f => new NativeFn('::' + name, f);
    if (n.T){ // int[]::new, ArrayList<String>::new
      if (name === 'new') return n.T.d ? F(([k]) => this.newArray(n.T, [num(k)])) : F(a => this.make(n.T, a.map(v => ({ v })), line, sc));
      n = Object.assign({}, n, { x: { type: 'Id', name: n.T.n, line } });
    }
    if (n.x.type === 'Id' && !this.lookup(n.x.name, sc)){
      const cls = n.x.name, k = this.classNamed(cls, sc);
      if (name === 'new') return F(a => this.make({ n: cls, a: [], p: 0, d: 0 }, a.map(v => ({ v })), line, sc));
      if (k){ const m = k.find(name); return F(a => { const st = m && m.find(f => f.static && f.params.length === a.length); if (st) return this.callOver([st], null, a.map(v => ({ v })), line, name); return this.callOn(a[0], name, a.slice(1), line); }); }
      return F(a => { if (!INSTANCE_REFS.has(cls + '.' + name)){ const r = this.lib(cls, name, a, line); if (r !== undefined) return r; } return this.callOn(a[0], name, a.slice(1), line); });
    }
    if (n.x.type === 'Super'){ const s = sc.selfScope(), m = s.klass.base.find(name); return F(a => this.callOver(m, s.self, a.map(v => ({ v })), line, name)); }
    const o = this.eval(n.x, sc);
    return F(a => this.callOn(o, name, a, line));
  }
  // Call a method with ready-made values.
  callOn(o, name, a, line){
    if (o === null) throw err('NullPointerException', `Cannot invoke "${name}()" on null`);
    if (o instanceof PyObject){ const m = o.klass.find(name); if (m) return this.callOver(m, o, a.map(v => ({ v })), line, name); }
    const fake = { type: 'Call', line, s: 0, e: 0, _txt: `${name}(${a.map(v => this.short(v)).join(', ')})`, f: { type: 'Member', name, o: { type: 'Null' } }, args: a.map(v => ({ type: 'Val', v, line })) };
    return this.method(o, name, fake, null, null);
  }
  eval(n, sc){ if (n.type === 'Val') return n.v; if (n.type === 'InitList') throw this.compileError('unexpected { }'); return super.eval(n, sc); }
  newArray(T, dims){
    let total = 1; for (const d of dims){ if (d < 0) throw err('NegativeArraySizeException', String(d)); total *= d || 1; }
    if (total > this.rec.limits.maxCells) throw new (req('./trace.js', 'VizTrace').LimitError)('memory', `An array of ${total} values is over the memory limit (${this.rec.limits.maxCells}).`);
    const rec = (T, k) => { const E = this.elemT(T); return this.arrayOf(Array.from({ length: dims[k] }, () => k + 1 < dims.length ? rec(E, k + 1) : this.def(E, true)), E); };
    return rec(T, 0);
  }
  create(n, sc){
    if (n.type === 'NewArr') return n.init ? this.build(n.T, n.init, sc) : this.newArray(n.T, n.dims.map(d => num(this.eval(d, sc))));
    const args = n.args.map(a => this.prep(a, sc));
    if (n.body){
      if (!n.body._made || n.body._made.scope.parent !== sc){ const k = this.defineClass(n.body, sc, null); this.linkClass(k); this.staticInit(k); if (k.base) k.name = k.base.name; n.body._made = k; }
      return this.construct(n.body._made, args, n.line);
    }
    return this.make(n.T, args, n.line, sc);
  }
  make(T, args, line, sc){
    const k = this.classNamed(T.n, sc || this.globals);
    if (k && !k.exc){
      let scope = null;
      if (k.outer && !k.node.static && k.node.kind === 'class'){ for (let s = sc; s; s = s.parent) if (s.self && s.klass && s.klass.isA(k.outer)){ scope = new Scope(k.outer.scope); scope.self = s.self; scope.klass = k.outer; break; } if (!scope && k.outer.name !== 'Main' ) scope = null; }
      if (k.node.abstract) throw this.compileError(`${k.name} is abstract and cannot be created`);
      return this.construct(k, args, line, scope);
    }
    const n = T.n, a = args.map(x => x.v), x = a[0];
    if (n in EXC) return this.construct(this.builtinClass(n), args, line);
    if (n === 'PriorityQueue' || n === 'PriorityBlockingQueue'){
      const l = this.list([], 'PriorityQueue'), f = a.find(v => v instanceof Fn || v instanceof NativeFn || (v instanceof PyObject && this.functorOf(v, 2)));
      l.cmp = this.cmpOf(f); l.cmpF = f; const src = a.find(v => v instanceof PyList || v instanceof OSet || v instanceof View); if (src){ for (const v of this.vals(src)) l.push(v); Heap.javaMake(l, l.cmp); } return l;
    }
    if (LISTS.has(n)){ if (isNumeric(x) && num(x) < 0) throw err('IllegalArgumentException', 'Illegal Capacity: ' + num(x)); return this.list(a.length && !isNumeric(x) ? this.vals(x) : [], n); }
    const capOf = k => { let c = 1; while (c < k) c *= 2; return c; };
    if (n in SETS){ const col = a.length && !isNumeric(x) && !(x instanceof Fn) && !(x instanceof NativeFn) && !(x instanceof PyObject); const s = this.set_(SETS[n], null, SETS[n] === 'sorted' && a.length && !col ? this.cmpOf(x) : null, col ? capOf(Math.max(Math.floor(this.vals(x).length / 0.75) + 1, 16)) : isNumeric(x) ? capOf(num(x)) : 16); s.jt = n; if (col) for (const v of this.vals(x)) s.add(v); return s; }
    if (n in MAPS){
      const m = this.map_(MAPS[n], MAPS[n] === 'sorted' && a.length && !(x instanceof OMap) && !(x instanceof NS) ? this.cmpOf(x) : null, x instanceof OMap ? capOf(Math.floor(x.entries.length / 0.75 + 1)) : isNumeric(x) ? capOf(num(x)) : 16); m.jt = n;
      if (x instanceof OMap) for (const e of x.entries) m.set(e.key, e.value); if (n === 'LinkedHashMap' && a[2] === true) m.accessOrder = true; return m;
    }
    switch (n){
      case 'StringBuilder': case 'StringBuffer': return new SB(a.length && !isNumeric(x) ? this.text(x) : '');
      case 'String': return a.length ? (x instanceof PyList ? (a.length === 3 ? x.values.slice(num(a[1]), num(a[1]) + num(a[2])) : x.values).map(charStr).join('') : this.text(x)) : '';
      case 'Object': return new PyObject(this.objClass || (this.objClass = Object.assign(new CClass('Object', { kind: 'class', members: [], bases: [] }))));
      case 'Scanner': case 'BufferedReader': case 'InputStreamReader': return new Input(this);
      case 'Random': return new Rand(a.length ? big(x) : BigInt(Math.floor(Math.random() * 2 ** 48)));
      case 'Integer': case 'Long': case 'Double': return a.length && typeof x === 'string' ? this.lib(n, 'valueOf', a) : this.conv({ n }, x);
      case 'AtomicInteger': case 'AtomicLong': { const l = this.arrayOf([a.length ? x : n === 'AtomicLong' ? 0n : 0], { n: n === 'AtomicLong' ? 'long' : 'int' }); l.atomic = true; return l; }
      case 'SimpleEntry': case 'SimpleImmutableEntry': case 'Pair': return new PyTuple([x, a[1]]);
      case 'StringJoiner': return Object.assign(new SB(''), { joiner: a.map(v => this.text(v)), parts: [] });
      case 'Thread': throw this.compileError('threads are not supported');
    }
    throw this.compileError(`the class ${n} is not defined, or is not supported by the visualizer`);
  }
  superCall(name, self, n, sc){ const a = n.args.map(x => this.eval(x, sc)); switch (name){ case 'toString': return self.klass.name + '@' + self.id.toString(16); case 'hashCode': return self.id; case 'equals': return self === a[0]; case 'getMessage': return self.attrs.get('message') ?? null; } throw this.compileError(`the superclass has no method '${name}'`); }
  classCall(k, name, n, sc){
    if (k.enumAll){ if (name === 'values') return this.arrayOf(k.enumAll.slice(), { n: k.name, a: [], d: 0 }); if (name === 'valueOf'){ const v = this.eval(n.args[0], sc), o = k.enumAll.find(o => o.enumName === v); if (!o) throw err('IllegalArgumentException', `No enum constant ${k.name}.${v}`); return o; } }
    throw this.compileError(`${k.name} has no method '${name}'`);
  }
  func(name, n, sc){ // inherited from Object, Enum or Throwable
    for (let s = sc; s; s = s.parent) if (s.klass && s.klass.enumAll && (name === 'values' || name === 'valueOf')) return this.classCall(s.klass, name, n, sc);
    if (this.self(sc) && /^(ordinal|name|compareTo|equals|hashCode|toString|getMessage|getClass)$/.test(name)) return this.method(this.self(sc), name, n, sc, null);
    throw this.compileError(`cannot find the method '${name}'`);
  }
  staticCall(cls, name, n, sc){
    if (!STATICS.has(cls)) return undefined;
    const r = this.lib(cls, name, n.args.map(a => this.eval(a, sc)), n.line, n);
    if (r === undefined) throw this.compileError(`${cls}.${name}() is not supported`);
    return r === VOID ? null : r;
  }

  /* ---------- static library methods ---------- */
  lib(cls, name, a, line, n){
    const [x, y, z] = a, C = f => (...v) => this.callback(f, v, line);
    switch (cls){
      case 'Math': case 'StrictMath': {
        const t = CR.RANK[tag(x)] >= CR.RANK[y === undefined ? tag(x) : tag(y)] ? tag(x) : tag(y), wide = CR.RANK[t] < 2 ? 'int' : t;
        switch (name){
          case 'max': return cast(wide, numCmp('>=', x, y) ? x : y, true); case 'min': return cast(wide, numCmp('<=', x, y) ? x : y, true);
          case 'abs': return numCmp('<', x, 0) ? arith('-', 0, x, true) : cast(wide, x, true);
          case 'round': { const v = Math.floor(num(x) + 0.5); return tag(x) === 'float' ? cast('int', dbl(v), true) : cast('long', dbl(v), true); }
          case 'floorMod': { const r = arith('%', x, y, true); return numCmp('!=', r, 0) && numCmp('<', r, 0) !== numCmp('<', y, 0) ? arith('+', r, y, true) : r; }
          case 'floorDiv': { const q = arith('/', x, y, true), r = arith('%', x, y, true); return numCmp('!=', r, 0) && numCmp('<', r, 0) !== numCmp('<', y, 0) ? arith('-', q, 1, true) : q; }
          case 'ceilDiv': return arith('-', 0, this.lib('Math', 'floorDiv', [arith('-', 0, x, true), y]), true);
          case 'toIntExact': case 'addExact': case 'multiplyExact': case 'subtractExact': { const p = big(x), q = y === undefined ? 0n : big(y), r = name === 'multiplyExact' ? p * q : name === 'subtractExact' ? p - q : p + q, L = wide === 'long' && name !== 'toIntExact'; if (BigInt.asIntN(L ? 64 : 32, r) !== r) throw err('ArithmeticException', L ? 'long overflow' : 'integer overflow'); return L ? r : Number(r); }
          case 'random': return Math.random(); case 'signum': return dbl(Math.sign(num(x))); case 'toRadians': return dbl(num(x) / 180 * Math.PI);
          case 'pow': case 'atan2': case 'hypot': return dbl(Math[name](num(x), num(y)));
          case 'sqrt': case 'cbrt': case 'ceil': case 'floor': case 'log': case 'log10': case 'exp': case 'sin': case 'cos': case 'tan': case 'atan': case 'asin': case 'acos': return dbl(Math[name](num(x)));
          case 'rint': { const v = num(x), r = Math.round(v); return dbl(Math.abs(v % 1) === 0.5 && r % 2 ? r - 1 : r); }
        } return undefined;
      }
      case 'Integer': case 'Long': case 'Short': case 'Byte': {
        const L = cls === 'Long', bits = L ? 64 : 32, W = v => L ? BigInt.asIntN(64, big(v)) : cast('int', v, true), U = v => BigInt.asUintN(bits, big(v));
        switch (name){
          case 'parseInt': case 'parseLong': case 'valueOf': {
            if (typeof x !== 'string') return W(x);
            const base = y === undefined ? 10 : num(y), ok = x && [...x.replace(/^[+-]/, '')].every(c => parseInt(c, 36) < base) && /[^+-]/.test(x);
            if (!ok) throw err('NumberFormatException', `For input string: "${x}"${base !== 10 ? ` under radix ${base}` : ''}`);
            let v = 0n; for (const c of x.replace(/^[+-]/, '')) v = v * BigInt(base) + BigInt(parseInt(c, 36)); if (x[0] === '-') v = -v;
            if (BigInt.asIntN(bits, v) !== v) throw err('NumberFormatException', `For input string: "${x}"${base !== 10 ? ` under radix ${base}` : ''}`);
            return L ? v : Number(v);
          }
          case 'toString': return y === undefined ? this.text(x) : big(x).toString(num(y)); case 'toBinaryString': return U(x).toString(2); case 'toHexString': return U(x).toString(16); case 'toOctalString': return U(x).toString(8);
          case 'compare': return this.cmp(x, y); case 'max': case 'min': return this.lib('Math', name, a); case 'sum': return arith('+', x, y, true); case 'signum': return Math.sign(num(x)); case 'hashCode': return this.hash(x); case 'abs': return this.lib('Math', name, a);
          case 'bitCount': return U(x).toString(2).replace(/0/g, '').length; case 'numberOfLeadingZeros': { const s = U(x); return s === 0n ? bits : bits - s.toString(2).length; } case 'numberOfTrailingZeros': { const s = U(x).toString(2); return s === '0' ? bits : s.length - 1 - s.lastIndexOf('1'); }
          case 'highestOneBit': { const s = U(x); return s === 0n ? W(0) : W(1n << BigInt(s.toString(2).length - 1)); } case 'lowestOneBit': return W(big(x) & -big(x)); case 'reverse': return W(BigInt('0b' + [...U(x).toString(2).padStart(bits, '0')].reverse().join('')));
          case 'divideUnsigned': return W(U(x) / U(y)); case 'remainderUnsigned': return W(U(x) % U(y)); case 'compareUnsigned': return U(x) < U(y) ? -1 : U(x) > U(y) ? 1 : 0; case 'rotateLeft': { const k = BigInt(num(y) & (bits - 1)); return W((U(x) << k) | (U(x) >> (BigInt(bits) - k))); }
        } return undefined;
      }
      case 'Double': case 'Float': switch (name){ case 'parseDouble': case 'valueOf': case 'parseFloat': { if (typeof x !== 'string') return dbl(num(x)); const s = x.trim(); if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) throw err('NumberFormatException', s ? `For input string: "${x}"` : 'empty String'); return cls === 'Float' ? CR.flt(parseFloat(s)) : dbl(parseFloat(s)); } case 'compare': return this.cmp(x, y); case 'toString': return this.text(x); case 'isNaN': return num(x) !== num(x); case 'isInfinite': return Math.abs(num(x)) === Infinity; case 'sum': case 'max': case 'min': return name === 'sum' ? arith('+', x, y, true) : this.lib('Math', name, a); } return undefined;
      case 'Character': { const s = isChar(x) ? charStr(x) : String.fromCharCode(num(x)); switch (name){ case 'isDigit': return /\p{Nd}/u.test(s); case 'isLetter': case 'isAlphabetic': return /\p{L}/u.test(s); case 'isLetterOrDigit': return /[\p{L}\p{Nd}]/u.test(s); case 'isUpperCase': return /\p{Lu}/u.test(s); case 'isLowerCase': return /\p{Ll}/u.test(s); case 'isWhitespace': case 'isSpaceChar': return /\s/.test(s); case 'toUpperCase': case 'toLowerCase': { const u = (name === 'toUpperCase' ? s.toUpperCase() : s.toLowerCase()).charCodeAt(0); return isChar(x) ? ch(u) : u; } case 'getNumericValue': { const v = parseInt(s, 36); return v !== v ? -1 : v; } case 'valueOf': return x; case 'toString': return s; case 'compare': return x.v - y.v; case 'hashCode': return x.v; case 'toChars': return this.arrayOf([ch(num(x))], T_CHAR); case 'digit': { const v = parseInt(s, num(y)); return v !== v ? -1 : v; } case 'forDigit': return ch(num(x).toString(num(y)).charCodeAt(0)); } return undefined; }
      case 'Boolean': switch (name){ case 'parseBoolean': case 'valueOf': return typeof x === 'boolean' ? x : /^true$/i.test(x); case 'toString': return String(x); case 'compare': return +x - +y; case 'logicalAnd': return x && y; case 'logicalOr': return x || y; case 'logicalXor': return x !== y; } return undefined;
      case 'String': switch (name){ case 'valueOf': case 'copyValueOf': return x instanceof PyList && x.identity ? x.values.map(charStr).join('') : this.text(x); case 'join': return (a.length === 2 && y instanceof PyList || y instanceof OSet || y instanceof View ? this.vals(y) : a.slice(1)).map(v => this.text(v)).join(this.text(x)); case 'format': return this.format(x, a.slice(1)); } return undefined;
      case 'System': switch (name){ case 'arraycopy': { const [s, i, d, j, k] = [x, num(y), z, num(a[3]), num(a[4])]; if (i < 0 || j < 0 || k < 0 || i + k > s.items.length || j + k > d.items.length) throw err('ArrayIndexOutOfBoundsException', `arraycopy: last source index ${i + k} out of bounds for length ${s.items.length}`); const v = s.values.slice(i, i + k); v.forEach((w, q) => { d.items[j + q].value = w; }); d.ver++; if (n) this.op('UPDATE', n, d); return VOID; } case 'currentTimeMillis': return BigInt(Date.now()); case 'nanoTime': return BigInt(Date.now()) * 1000000n; case 'identityHashCode': return x === null ? 0 : x.id || 0; case 'lineSeparator': return '\n'; case 'exit': throw new Thrown(this.construct(this.builtinClass('Error'), [{ v: 'the program called System.exit()' }]), 'exit'); case 'gc': return VOID; } return undefined;
      case 'Arrays': return this.arraysLib(name, a, line, n, C);
      case 'Collections': return this.collectionsLib(name, a, line, n);
      case 'List': case 'Set': {
        const src = a.length === 1 && (x instanceof PyList || x instanceof OSet || x instanceof View) && (name === 'copyOf' || x.identity) ? this.vals(x) : a;
        if (name !== 'of' && name !== 'copyOf') return undefined; if (src.includes(null)) throw err('NullPointerException', `${cls}.of() does not accept null`);
        const c = cls === 'List' ? this.list(src, 'List') : this.set_('insert', src); if (cls === 'Set' && name === 'of' && c.items.length !== src.length) throw err('IllegalArgumentException', 'duplicate element: ' + this.text(src.find((v, i) => src.findIndex(w => this.equals(v, w)) !== i))); c.immut = true; return c;
      }
      case 'Map': { if (name === 'entry') return new PyTuple([x, y]); const m = this.map_('insert'); if (name === 'of') for (let i = 0; i < a.length; i += 2) m.set(a[i], a[i + 1]); else if (name === 'ofEntries') for (const e of x instanceof PyList ? x.values : a) m.set(ek(e), ev(e)); else if (name === 'copyOf') for (const e of x.entries) m.set(e.key, e.value); else return undefined; m.immut = true; return m; }
      case 'Map.Entry': case 'Entry': { const g = name === 'comparingByKey' ? ek : name === 'comparingByValue' ? ev : null; if (!g) return undefined; const c = this.cmpOf(x); return new NativeFn(name, ([p, q]) => c(g(p), g(q))); }
      case 'Objects': switch (name){ case 'equals': return this.equals(x, y); case 'hash': return (a.length === 1 && x instanceof PyList && x.identity ? x.values : a).reduce((h, v) => (Math.imul(31, h) + this.hash(v)) | 0, 1); case 'hashCode': return this.hash(x); case 'isNull': return x === null; case 'nonNull': return x !== null; case 'toString': return x === null && y !== undefined ? y : this.text(x); case 'requireNonNull': if (x === null) throw err('NullPointerException', y === undefined ? 'value is null' : y); return x; case 'requireNonNullElse': return x === null ? y : x; } return undefined;
      case 'Comparator': case 'Function': case 'UnaryOperator': switch (name){
        case 'comparingInt': case 'comparing': case 'comparingLong': case 'comparingDouble': { const c = this.cmpOf(y); return new NativeFn(name, ([p, q]) => c(this.callback(x, [p], line, true), this.callback(x, [q], line, true))); }
        case 'naturalOrder': return new NativeFn(name, ([p, q]) => this.cmp(p, q)); case 'reverseOrder': return new NativeFn(name, ([p, q]) => this.cmp(q, p)); case 'nullsFirst': case 'nullsLast': { const c = this.cmpOf(x), s = name === 'nullsFirst' ? -1 : 1; return new NativeFn(name, ([p, q]) => p === null ? (q === null ? 0 : s) : q === null ? -s : c(p, q)); } case 'identity': return new NativeFn(name, ([p]) => p); } return undefined;
      case 'Optional': case 'OptionalInt': return name === 'of' || name === 'ofNullable' ? new Opt(x) : name === 'empty' ? new Opt(null) : undefined;
      case 'IntStream': case 'LongStream': case 'DoubleStream': case 'Stream': {
        const p = cls === 'Stream' ? null : cls === 'LongStream' ? 'long' : cls === 'IntStream' ? 'int' : 'double', N = v => cast(p, v, true);
        switch (name){
          case 'range': case 'rangeClosed': { const lo = num(x), hi = num(y) + (name === 'range' ? 0 : 1); return new Stream(Array.from({ length: Math.max(0, hi - lo) }, (_, i) => N(lo + i)), p); }
          case 'of': return new Stream(a.length === 1 && x instanceof PyList && x.identity ? x.values : a, p); case 'empty': return new Stream([], p); case 'concat': return new Stream(x.vals.concat(y.vals), p);
          case 'iterate': { if (a.length === 3){ const out = []; for (let v = x; this.truthy(C(y)(v)); v = C(z)(v)) out.push(v); return new Stream(out, p); } let v = x, first = true; return Object.assign(new Stream([], p), { gen: () => { if (first){ first = false; return v; } return v = C(y)(v); } }); }
          case 'generate': return Object.assign(new Stream([], p), { gen: () => C(x)() });
        } return undefined;
      }
      case 'Collectors': return this.collector(name, a, line);
      case 'ThreadLocalRandom': return name === 'current' ? new Rand(BigInt(Math.floor(Math.random() * 2 ** 48))) : undefined;
      case 'Thread': return name === 'sleep' ? VOID : undefined;
    }
    return undefined;
  }
  format(f, a){ if (a.length === 1 && a[0] instanceof PyList && a[0].identity) a = a[0].values; return CR.sprintf(f, a, v => this.text(v)); }
  sortItems(items, cmp){ return items.sort((p, q) => cmp(p.value, q.value)); }
  arraysLib(name, a, line, n, C){
    const [x, y, z] = a, W = c => { if (n) this.op(c, n, x); return VOID; };
    if (x === null) throw err('NullPointerException', `Arrays.${name}() on null`);
    const rangeCheck = (i, j) => { if (i > j) throw err('IllegalArgumentException', `fromIndex(${i}) > toIndex(${j})`); if (i < 0 || j > x.items.length) throw err('ArrayIndexOutOfBoundsException', `Array index out of range: ${i < 0 ? i : j}`); };
    switch (name){
      case 'sort': case 'parallelSort': { if (isNumeric(y)){ const i = num(y), j = num(z); rangeCheck(i, j); x.setItems(x.items.slice(0, i).concat(this.sortItems(x.items.slice(i, j), this.cmpOf(a[3])), x.items.slice(j))); } else { this.sortItems(x.items, this.cmpOf(y)); x.ver++; } return W('SORT'); }
      case 'fill': { let i = 0, j = x.items.length, v = y; if (a.length === 4){ i = num(y); j = num(z); rangeCheck(i, j); v = a[3]; } v = this.conv(x.et, v); for (let k = i; k < j; k++) x.items[k].value = v; x.ver++; return W('UPDATE'); }
      case 'setAll': { x.items.forEach((it, i) => { it.value = this.conv(x.et, C(y)(i)); }); x.ver++; return W('UPDATE'); }
      case 'asList': { const l = this.list(a.length === 1 && x instanceof PyList && x.identity ? x.values : a, 'Arrays$ArrayList'); l.fixed = true; return l; }
      case 'stream': return new Stream(y === undefined ? x.values : x.values.slice(num(y), num(z)), x.et && !x.et.d && ['int', 'long', 'double'].includes(x.et.n) ? x.et.n : null);
      case 'toString': return '[' + x.values.map(v => this.text(v)).join(', ') + ']'; case 'deepToString': { const f = v => v instanceof PyList && v.identity ? '[' + v.values.map(f).join(', ') + ']' : this.text(v); return f(x); }
      case 'copyOf': case 'copyOfRange': { const i = name === 'copyOf' ? 0 : num(y), j = name === 'copyOf' ? num(y) : num(z); if (j < i) throw err(name === 'copyOf' ? 'NegativeArraySizeException' : 'IllegalArgumentException', name === 'copyOf' ? String(j) : `${i} > ${j}`); if (i < 0 || i > x.items.length) throw err('ArrayIndexOutOfBoundsException', `Array index out of range: ${i}`); const v = x.values; return this.arrayOf(Array.from({ length: j - i }, (_, k) => i + k < v.length ? v[i + k] : this.def(x.et, true)), x.et); }
      case 'equals': case 'deepEquals': { const eq = (p, q) => p instanceof PyList && p.identity && q instanceof PyList ? p.items.length === q.items.length && p.values.every((v, i) => name === 'equals' && v instanceof PyList && v.identity ? v === q.values[i] : eq(v, q.values[i])) : this.equals(p, q); return eq(x, y); }
      case 'hashCode': return x.values.reduce((h, v) => (Math.imul(31, h) + this.hash(v)) | 0, 1); case 'deepHashCode': { const f = v => v instanceof PyList && v.identity ? v.values.reduce((h, w) => (Math.imul(31, h) + f(w)) | 0, 1) : this.hash(v); return f(x); }
      case 'binarySearch': return a.length === 4 ? this.bsearch(x.values, a[3], this.natural, num(y), num(z)) : this.bsearch(x.values, y, this.cmpOf(z), 0, x.items.length);
    }
    return undefined;
  }
  bsearch(v, key, cmp, lo, hi){ hi--; while (lo <= hi){ const m = (lo + hi) >>> 1, c = cmp(v[m], key); if (c < 0) lo = m + 1; else if (c > 0) hi = m - 1; else return m; } return -(lo + 1); }
  collectionsLib(name, a, line, n){
    const [x, y, z] = a, W = c => { if (n) this.op(c, n, x); return VOID; };
    switch (name){
      case 'sort': this.sortItems(x.items, this.cmpOf(y)); x.ver++; return W('SORT'); case 'reverse': x.items.reverse(); x.ver++; return W('SORT');
      case 'reverseOrder': { const c = this.cmpOf(x); return new NativeFn(name, ([p, q]) => c(q, p)); }
      case 'max': case 'min': { const v = this.vals(x), c = this.cmpOf(y); if (!v.length) throw err('NoSuchElementException', 'the collection is empty'); return v.reduce((p, q) => (name === 'max' ? c(q, p) > 0 : c(q, p) < 0) ? q : p); }
      case 'swap': { const i = num(y), j = num(z), t = x.get(i); this.boundsCheck(x, i); this.boundsCheck(x, j); x.set(i, x.get(j)); x.set(j, t); return W('UPDATE'); }
      case 'addAll': { let c = false; for (const v of a.length === 2 && y instanceof PyList && y.identity ? y.values : a.slice(1)) c = this.addTo(x, v) || c; W('PUSH'); return c; }
      case 'unmodifiableList': case 'unmodifiableSet': case 'unmodifiableMap': case 'unmodifiableCollection': case 'synchronizedList': case 'synchronizedMap': return x;
      case 'emptyList': return Object.assign(this.list([]), { immut: true }); case 'emptySet': return Object.assign(this.set_('insert'), { immut: true }); case 'emptyMap': return Object.assign(this.map_('insert'), { immut: true }); case 'singletonList': return Object.assign(this.list([x]), { immut: true }); case 'singleton': return Object.assign(this.set_('insert', [x]), { immut: true });
      case 'frequency': return this.vals(x).filter(v => this.equals(v, y)).length; case 'nCopies': return Object.assign(this.list(Array(num(x)).fill(y)), { immut: true });
      case 'binarySearch': return this.bsearch(x.values, y, this.cmpOf(z), 0, x.items.length); case 'fill': for (const it of x.items) it.value = y; x.ver++; return W('UPDATE');
      case 'shuffle': { const r = y || new Rand(BigInt(Math.floor(Math.random() * 2 ** 48))), v = x.items; for (let i = v.length; i > 1; i--){ const j = r.int(i); [v[i - 1], v[j]] = [v[j], v[i - 1]]; } x.ver++; return W('SORT'); }
    }
    return undefined;
  }
  collector(name, a, line){
    const F = f => (...v) => this.callback(f, v, line), [x, y, z] = a, K = f => ({ collect: f });
    switch (name){
      case 'toList': case 'toUnmodifiableList': return K(v => this.list(v)); case 'toSet': return K(v => this.set_('java', v)); case 'toCollection': return K(v => { const c = F(x)(); for (const w of v) this.addTo(c, w); return c; });
      case 'joining': return K(v => (y ? this.text(y) : '') + v.map(w => this.text(w)).join(x === undefined ? '' : this.text(x)) + (z ? this.text(z) : '')); case 'counting': return K(v => BigInt(v.length));
      case 'groupingBy': case 'partitioningBy': return K(v => { const part = name === 'partitioningBy', down = (a.length === 3 ? z : y) || this.collector('toList', []), m = part ? this.map_('insert') : a.length === 3 ? F(y)() : this.map_('java'); if (part) for (const b of [false, true]) m.set(b, []); for (const w of v){ const k = F(x)(w), e = m.entry(k); if (e) e.value.push(w); else m.set(k, [w]); } for (const e of m.entries) e.value = down.collect(e.value); return m; });
      case 'toMap': return K(v => { const m = a[3] ? F(a[3])() : this.map_('java'); for (const w of v){ const k = F(x)(w), e = m.entry(k); if (e && !z) throw err('IllegalStateException', `Duplicate key ${this.text(k)} (attempted merging values ${this.text(e.value)} and ${this.text(F(y)(w))})`); m.set(k, e ? F(z)(e.value, F(y)(w)) : F(y)(w)); } return m; });
      case 'mapping': return K(v => y.collect(v.map(F(x)))); case 'filtering': return K(v => y.collect(v.filter(w => this.truthy(F(x)(w))))); case 'reducing': return K(v => v.reduce((p, q) => F(y)(p, q), x));
      case 'summingInt': case 'summingLong': case 'summingDouble': return K(v => v.reduce((s, w) => arith('+', s, F(x)(w), true), name === 'summingInt' ? 0 : name === 'summingLong' ? 0n : dbl(0))); case 'averagingInt': case 'averagingDouble': return K(v => dbl(v.length ? v.reduce((s, w) => s + num(F(x)(w)), 0) / v.length : 0));
      case 'maxBy': case 'minBy': return K(v => { const c = this.cmpOf(x); return new Opt(v.length ? v.reduce((p, q) => (name === 'maxBy' ? c(q, p) > 0 : c(q, p) < 0) ? q : p) : null); });
    }
    return undefined;
  }

  /* ---------- instance methods ---------- */
  boundsCheck(o, i){ if (i < 0 || i >= o.items.length) throw err('IndexOutOfBoundsException', `Index ${i} out of bounds for length ${o.items.length}`); }
  mutable(o){ if (o.immut) throw err('UnsupportedOperationException', 'this collection cannot be changed'); }
  addTo(c, v){
    this.mutable(c);
    if (c instanceof OSet) return !!c.add(v);
    if (c.jt === 'PriorityQueue'){ if (v === null) throw err('NullPointerException', 'PriorityQueue does not accept null'); if (!c.items.length && c.cmp === this.natural) this.cmp(v, v); c.push(v); Heap.javaPush(c, c.cmp); return true; }
    if (c.jt === 'ArrayDeque' && v === null) throw err('NullPointerException', 'ArrayDeque does not accept null');
    c.push(v); return true;
  }
  method(o, name, n, sc, olv){
    const A = () => n.args.map(a => this.eval(a, sc));
    if (typeof o === 'string') return this.strMethod(o, name, A(), n);
    if (o instanceof Fn || o instanceof NativeFn) return this.fnMethod(o, name, A(), n.line);
    if (o instanceof PyList) return o.identity ? this.arrMethod(o, name, A(), n) : this.listMethod(o, name, A(), n);
    if (o instanceof OMap) return this.mapMethod(o, name, A(), n);
    if (o instanceof OSet) return this.setMethod(o, name, A(), n);
    if (o instanceof SB) return this.sbMethod(o, name, A(), n);
    if (o instanceof NS){
      if (o === this.OUT || o === this.ERR){ const a = A(), s = v => v instanceof PyList && v.identity && v.et && v.et.n === 'char' && !v.et.d ? v.values.map(charStr).join('') : this.text(v); const t = name === 'println' ? (a.length ? s(a[0]) : '') + '\n' : name === 'print' ? s(a[0]) : name === 'printf' || name === 'format' ? this.format(a[0], a.slice(1)) : name === 'flush' ? '' : null; if (t === null) throw this.compileError(`System.out.${name}() is not supported`); if (o === this.OUT) this.rec.out += t; return null; }
      const k = this.classNamed(o.name, this.globals); if (k){ const m = k.find(name); if (m) return this.callOver(m, null, A().map(v => ({ v })), n.line, name); return this.classCall(k, name, n, sc); }
      const r = this.staticCall(o.name, name, n, sc); if (r !== undefined) return r;
    }
    const a = A(), [x] = a;
    if (name === 'equals') return this.equals(o, x); if (name === 'hashCode') return this.hash(o); if (name === 'toString') return this.text(o);
    if (isNumeric(o) || typeof o === 'boolean') switch (name){ case 'intValue': return cast('int', o, true); case 'longValue': return cast('long', o, true); case 'doubleValue': return dbl(num(o)); case 'charValue': case 'booleanValue': return o; case 'compareTo': return isChar(o) ? o.v - x.v : this.cmp(o, x); case 'isNaN': return num(o) !== num(o); }
    if (o instanceof PyTuple) switch (name){ case 'getKey': return ek(o); case 'getValue': return ev(o); case 'setValue': { const old = ev(o); if (o.entry){ o.entry.value = x; o.dict.ver++; } else o.values[1] = x; return old; } }
    if (o instanceof View) return this.viewMethod(o, name, a, n);
    if (o instanceof Stream) return this.streamMethod(o, name, a, n.line);
    if (o instanceof Opt) switch (name){ case 'isPresent': return o.v !== null; case 'isEmpty': return o.v === null; case 'get': case 'getAsInt': case 'getAsLong': case 'getAsDouble': case 'orElseThrow': if (o.v === null){ if (x) throw this.thrown(this.callback(x, [], n.line)); throw err('NoSuchElementException', 'No value present'); } return o.v; case 'orElse': return o.v === null ? x : o.v; case 'orElseGet': return o.v === null ? this.callback(x, [], n.line) : o.v; case 'ifPresent': if (o.v !== null) this.callback(x, [o.v], n.line); return null; case 'map': return new Opt(o.v === null ? null : this.callback(x, [o.v], n.line)); case 'filter': return o.v !== null && this.truthy(this.callback(x, [o.v], n.line)) ? o : new Opt(null); }
    if (o instanceof JIter) switch (name){ case 'hasNext': return o.has(); case 'next': return o.next(); case 'remove': o.remove(); this.op('POP', n, null); return null; }
    if (o instanceof Rand) switch (name){ case 'nextInt': return a.length === 2 ? num(x) + o.int(num(a[1]) - num(x)) : o.int(a.length ? num(x) : undefined); case 'nextDouble': return dbl(o.dbl()); case 'nextBoolean': return o.bits(1) !== 0; case 'nextLong': return BigInt.asIntN(64, (BigInt(o.bits(32)) << 32n) + BigInt(o.bits(32))); }
    if (o instanceof Input) return this.inputMethod(name);
    if (o instanceof PyObject){
      if (o.enumName) switch (name){ case 'name': return o.enumName; case 'ordinal': return o.ordinal; case 'compareTo': return o.ordinal - x.ordinal; }
      if (o.klass.node.kind === 'record' && o.attrs.has(name) && !a.length) return o.attrs.get(name);
      switch (name){ case 'getMessage': case 'getLocalizedMessage': return o.attrs.has('message') ? o.attrs.get('message') : null; case 'printStackTrace': return null; case 'getCause': return null; case 'getClass': return new NS(o.klass.name); case 'initCause': return o; }
      if (name === 'forEach' && o.klass.find('iterator')){ for (const v of this.vals(o)) this.callback(x, [v], n.line); return null; }
      if (name === 'reversed' && o.klass.find('compare')){ const c = this.cmpOf(o); return new NativeFn(name, ([p, q]) => c(q, p)); }
    }
    if (o instanceof NS && (name === 'getSimpleName' || name === 'getName')) return o.name;
    throw this.compileError(`'${name}' is not a supported method of ${o instanceof PyObject ? o.klass.name : this.short(o)}`);
  }
  fnMethod(f, name, a, line){
    const C = (g, ...v) => this.callback(g, v, line), M = (nm, g) => new NativeFn(nm, g), [x, y] = a;
    switch (name){
      case 'reversed': { const c = this.cmpOf(f); return M(name, ([p, q]) => c(q, p)); }
      case 'thenComparing': case 'thenComparingInt': case 'thenComparingDouble': case 'thenComparingLong': { const c = this.cmpOf(f), isCmp = name === 'thenComparing' && !y && (x instanceof PyObject || x.params ? (x.params ? x.params.length === 2 : true) : /compar|Order|reversed/i.test(x.name)), d = isCmp ? this.cmpOf(x) : (p, q) => this.cmpOf(y)(C(x, p), C(x, q)); return M(name, ([p, q]) => c(p, q) || d(p, q)); }
      case 'andThen': return M(name, v => { const r = C(f, ...v); return f.isVoid || r === null ? C(x, ...v) : C(x, r); }); case 'compose': return M(name, v => C(f, C(x, ...v)));
      case 'negate': return M(name, v => !C(f, ...v)); case 'and': return M(name, v => C(f, ...v) && C(x, ...v)); case 'or': return M(name, v => C(f, ...v) || C(x, ...v)); case 'equals': return f === x;
    }
    return this.call(f, a, line);
  }
  arrMethod(o, name, a, n){
    if (o.atomic){ const get = () => o.items[0].value, set = v => { o.items[0].value = this.conv(o.et, v); o.ver++; }, add = (d, after) => { const v = get(); set(arith('+', v, d, true)); return after ? get() : v; }; switch (name){ case 'get': case 'intValue': return get(); case 'set': set(a[0]); return null; case 'incrementAndGet': return add(1, 1); case 'getAndIncrement': return add(1); case 'decrementAndGet': return add(-1, 1); case 'addAndGet': return add(a[0], 1); case 'getAndAdd': return add(a[0]); } }
    if (name === 'clone') return this.arrayOf(o.values, o.et); if (name === 'equals') return o === a[0]; if (name === 'hashCode') return o.id; if (name === 'getClass') return new NS('array'); if (name === 'toString') return this.text(o);
    throw this.compileError(`arrays have no method '${name}'`);
  }
  strMethod(s, name, a, n){
    const [x, y] = a, S = v => typeof v === 'string' ? v : v instanceof SB ? v.s : isChar(v) ? charStr(v) : isNumeric(v) ? String.fromCharCode(num(v)) : this.text(v);
    const sub = (i, j) => { if (i < 0 || j > s.length || i > j) throw err('StringIndexOutOfBoundsException', `begin ${i}, end ${j}, length ${s.length}`); return s.slice(i, j); };
    switch (name){
      case 'length': return s.length; case 'isEmpty': return !s; case 'isBlank': return !s.trim();
      case 'charAt': case 'codePointAt': { const i = num(x); if (i < 0 || i >= s.length) throw err('StringIndexOutOfBoundsException', `Index ${i} out of bounds for length ${s.length}`); this.rec.access(s, i, 0, this.names(n.args[0])); return name === 'charAt' ? ch(s.charCodeAt(i)) : s.charCodeAt(i); }
      case 'substring': case 'subSequence': return sub(num(x), y === undefined ? s.length : num(y));
      case 'equals': return s === x; case 'equalsIgnoreCase': return x !== null && s.toLowerCase() === x.toLowerCase(); case 'compareTo': return strCmp(s, x); case 'compareToIgnoreCase': return strCmp(s.toLowerCase(), x.toLowerCase()); case 'hashCode': return this.hash(s); case 'contentEquals': return s === S(x);
      case 'indexOf': return s.indexOf(S(x), y === undefined ? 0 : num(y)); case 'lastIndexOf': return y === undefined ? s.lastIndexOf(S(x)) : num(y) < 0 ? -1 : s.lastIndexOf(S(x), num(y)); case 'contains': return s.includes(S(x)); case 'startsWith': return s.startsWith(x, y === undefined ? 0 : num(y)); case 'endsWith': return s.endsWith(x);
      case 'toCharArray': return this.arrayOf(Array.from({ length: s.length }, (_, i) => ch(s.charCodeAt(i))), T_CHAR); case 'chars': return new Stream(Array.from({ length: s.length }, (_, i) => s.charCodeAt(i)), 'int');
      case 'split': { const lim = y === undefined ? 0 : num(y); if (!s) return this.arrayOf([''], T_STR); const re = new RegExp(jre(x), 'gu'); let out = [], last = 0, m; while ((m = re.exec(s)) && (lim <= 0 || out.length < lim - 1)){ if (m[0] === ''){ if (m.index >= s.length) break; if (m.index === 0){ re.lastIndex++; continue; } re.lastIndex = m.index + 1; } if (m.index === 0 && m[0] === '' ) continue; out.push(s.slice(last, m.index)); last = m.index + m[0].length; } out.push(s.slice(last)); if (lim === 0) while (out.length && out[out.length - 1] === '') out.pop(); return this.arrayOf(out, T_STR); }
      case 'replace': return s.split(S(x)).join(S(y)); case 'replaceAll': return s.replace(new RegExp(jre(x), 'gu'), y.replace(/\\\$/g, '$$$$')); case 'replaceFirst': return s.replace(new RegExp(jre(x), 'u'), y); case 'matches': return new RegExp('^(?:' + jre(x) + ')$', 'u').test(s);
      case 'toUpperCase': return s.toUpperCase(); case 'toLowerCase': return s.toLowerCase(); case 'trim': case 'strip': return s.trim(); case 'stripLeading': return s.trimStart(); case 'stripTrailing': return s.trimEnd(); case 'concat': return s + x; case 'repeat': if (num(x) < 0) throw err('IllegalArgumentException', 'count is negative: ' + num(x)); return s.repeat(num(x)); case 'intern': case 'toString': return s; case 'formatted': return this.format(s, a); case 'lines': return new Stream(s.split('\n')); case 'getClass': return new NS('String');
    }
    throw this.compileError(`String has no method '${name}'`);
  }
  sbMethod(o, name, a, n){
    const [x, y, z] = a, s = o.s, up = v => { o.s = v; this.op('UPDATE', n, null, o); return o; };
    if (o.joiner){ if (name === 'add'){ o.parts.push(this.text(x)); o.s = (o.joiner[1] || '') + o.parts.join(o.joiner[0]) + (o.joiner[2] || ''); return o; } }
    switch (name){
      case 'append': return up(s + (x instanceof PyList && x.identity ? x.values.map(charStr).join('') : y !== undefined ? this.text(x).slice(num(y), num(z)) : this.text(x)));
      case 'reverse': return up([...s].reverse().join('')); case 'toString': return s; case 'length': return s.length; case 'isEmpty': return !s;
      case 'charAt': { const i = num(x); if (i < 0 || i >= s.length) throw err('StringIndexOutOfBoundsException', `index ${i},length ${s.length}`); return ch(s.charCodeAt(i)); }
      case 'insert': { const i = num(x); if (i < 0 || i > s.length) throw err('StringIndexOutOfBoundsException', `offset ${i}, length ${s.length}`); return up(s.slice(0, i) + this.text(y) + s.slice(i)); }
      case 'deleteCharAt': { const i = num(x); if (i < 0 || i >= s.length) throw err('StringIndexOutOfBoundsException', `index ${i},length ${s.length}`); return up(s.slice(0, i) + s.slice(i + 1)); }
      case 'delete': { const i = num(x), j = Math.min(num(y), s.length); if (i < 0 || i > j) throw err('StringIndexOutOfBoundsException', `start ${i}, end ${j}, length ${s.length}`); return up(s.slice(0, i) + s.slice(j)); }
      case 'setCharAt': { const i = num(x); if (i < 0 || i >= s.length) throw err('StringIndexOutOfBoundsException', `index ${i},length ${s.length}`); up(s.slice(0, i) + charStr(cast('char', y, true)) + s.slice(i + 1)); return null; }
      case 'setLength': { const k = num(x); up(k <= s.length ? s.slice(0, k) : s.padEnd(k, '\0')); return null; } case 'replace': return up(s.slice(0, num(x)) + z + s.slice(num(y))); case 'capacity': return Math.max(16, s.length); case 'equals': return o === x; case 'compareTo': return strCmp(s, x.s);
      case 'indexOf': case 'lastIndexOf': case 'substring': case 'chars': return this.strMethod(s, name, a, n);
    }
    throw this.compileError(`StringBuilder has no method '${name}'`);
  }
  iterOf(c){ // iterator() with remove()
    const src = c instanceof View ? c.m : c, arr = () => src instanceof OMap ? src.entries : src.items, get = e => c instanceof View ? (c.kind === 'keys' ? e.key : c.kind === 'values' ? e.value : entry(src, e)) : e.value;
    let i = 0, last = null;
    return new JIter(() => { const e = arr()[i]; if (!e) throw err('NoSuchElementException', 'no more elements'); i++; last = e; return get(e); }, () => i < arr().length,
      () => { if (!last) throw err('IllegalStateException', 'remove() without next()'); if (src instanceof OMap) src.removeEntry(last); else if (src instanceof OSet) src.removeItem(last); else { src.setItems(src.items.filter(x => x !== last)); } i--; last = null; });
  }
  common(o, name, a, n){ // shared by all collections; undefined when not one of these
    const [x] = a, V = () => this.vals(o), C = (f, ...v) => this.callback(f, v, n.line);
    switch (name){
      case 'stream': case 'parallelStream': return new Stream(V()); case 'iterator': case 'listIterator': return this.iterOf(o);
      case 'forEach': { if (o.id) this.rec.stat(o.id, 'iter'); for (const v of V()) C(x, v); return null; }
      case 'toArray': { const v = V(); return this.arrayOf(v, x instanceof PyList ? x.et : { n: 'Object', a: [], p: 0, d: 0 }); }
      case 'containsAll': return this.vals(x).every(v => this.has(o, v)); case 'equals': return this.equals(o, x); case 'hashCode': return this.hash(o); case 'toString': return this.text(o); case 'getClass': return new NS(o.jt || 'Collection');
      case 'addAll': if (isNumeric(x)) return undefined; { let c = false; for (const v of this.vals(x)) c = this.addTo(o, v) || c; this.op('PUSH', n, o); return c; }
      case 'removeIf': case 'retainAll': case 'removeAll': {
        this.mutable(o.m || o); const s = name === 'removeIf' ? null : x, keep = v => s ? this.has(s, v) === (name === 'retainAll') : !this.truthy(C(x, v));
        let c = false; if (o instanceof PyList){ const k = o.items.filter(it => keep(it.value)); c = k.length !== o.items.length; o.setItems(k); if (o.cmp) Heap.javaMake(o, o.cmp); } else { const m = o instanceof View ? o.m : o, l = (m instanceof OMap ? m.entries : m.items).slice(), vs = V(); l.forEach((e, i) => { if (!keep(vs[i])){ c = true; if (m instanceof OMap) m.removeEntry(e); else m.removeItem(e); } }); }
        this.op('POP', n, o.m || o); return c;
      }
    }
    return undefined;
  }
  has(c, v){ if (c instanceof OSet) return c.has(v); if (c instanceof View && c.kind === 'keys') return c.m.has(v); return this.vals(c).some(w => this.equals(v, w)); }
  viewMethod(o, name, a, n){
    const m = o.m;
    switch (name){ case 'size': return m.entries.length; case 'isEmpty': return !m.entries.length; case 'contains': return this.has(o, a[0]); case 'remove': { const r = o.kind === 'keys' ? m.delete(a[0]) : (() => { const i = this.vals(o).findIndex(v => this.equals(v, a[0])); if (i < 0) return false; m.removeEntry(m.entries[i]); return true; })(); this.op('POP', n, m); return r; } case 'clear': m.clear(); return null; case 'first': return m.entries[0].key; case 'last': return m.entries[m.entries.length - 1].key; }
    const r = this.common(o, name, a, n); if (r !== undefined) return r;
    throw this.compileError(`this view has no method '${name}'`);
  }
  listMethod(o, name, a, n){
    const it = o.items, [x, y] = a, st = k => this.rec.stat(o.id, k), pq = o.jt === 'PriorityQueue', dq = /Deque|LinkedList|Queue/.test(o.jt || '');
    const empty = () => { if (!it.length) throw o.jt === 'Stack' ? err('EmptyStackException', 'the stack is empty') : err('NoSuchElementException', `${name}() on an empty ${o.jt}`); };
    const push = (v, front) => { if (front){ if (o.jt === 'ArrayDeque' && v === null) throw err('NullPointerException', 'ArrayDeque does not accept null'); this.mutable(o); o.insert(0, v); st('pushFront'); } else { this.addTo(o, v); st('pushBack'); } this.op('PUSH', n, o); return true; };
    const pop = front => { const v = pq ? Heap.javaPop(o, o.cmp) : o.pop(front ? 0 : undefined); st(front ? 'popFront' : 'popBack'); this.op('POP', n, o, v); return v; };
    const peek = front => { this.rec.visit(o, front ? 0 : it.length - 1, null); return it[front ? 0 : it.length - 1].value; };
    const resizable = () => { this.mutable(o); if (o.fixed) throw err('UnsupportedOperationException', 'a list from Arrays.asList() has a fixed size'); };
    switch (name){
      case 'size': return it.length; case 'isEmpty': case 'empty': return !it.length;
      case 'get': case 'elementAt': { const i = num(x); this.boundsCheck(o, i); this.rec.access(o, i, 0, this.names(n.args[0])); return it[i].value; }
      case 'set': { this.mutable(o); const i = num(x); this.boundsCheck(o, i); const old = it[i].value; o.set(i, y); this.rec.access(o, i, 1, this.names(n.args[0])); this.op('UPDATE', n, o); return old; }
      case 'add': if (a.length === 2){ resizable(); const i = num(x); if (i < 0 || i > it.length) throw err('IndexOutOfBoundsException', `Index: ${i}, Size: ${it.length}`); o.insert(i, y); st(i ? 'insert' : 'pushFront'); this.op('PUSH', n, o); return null; } resizable(); return push(x);
      case 'offer': case 'addLast': case 'offerLast': return push(x); case 'addFirst': case 'offerFirst': return push(x, true); case 'addElement': push(x); return null;
      case 'push': if (o.jt === 'Stack'){ push(x); return x; } push(x, true); return null;
      case 'pop': empty(); return pop(o.jt !== 'Stack');
      case 'poll': case 'pollFirst': return it.length ? pop(true) : null; case 'pollLast': return it.length ? pop(false) : null; case 'removeFirst': empty(); return pop(true); case 'removeLast': empty(); return pop(false);
      case 'peek': if (o.jt === 'Stack'){ empty(); return peek(false); } return it.length ? peek(true) : null; case 'peekFirst': return it.length ? peek(true) : null; case 'peekLast': return it.length ? peek(false) : null; case 'element': case 'getFirst': case 'firstElement': empty(); return peek(true); case 'getLast': case 'lastElement': empty(); return peek(false);
      case 'remove': case 'removeFirstOccurrence': {
        if (!a.length){ empty(); return pop(true); }
        resizable();
        if (typeof x === 'number' && Number.isInteger(x) && !pq && o.jt !== 'ArrayDeque' && !this.boxedArg(n)){ this.boundsCheck(o, x); const v = o.pop(x); st(x === it.length ? 'popBack' : x === 0 ? 'popFront' : 'remove'); this.op('POP', n, o, v); return v; }
        const i = it.findIndex(e => this.equals(x, e.value)); if (i < 0) return false; if (pq) Heap.javaRemoveAt(o, i, o.cmp); else o.pop(i); this.op('POP', n, o); return true;
      }
      case 'contains': return it.some(e => this.equals(x, e.value)); case 'indexOf': return it.findIndex(e => this.equals(x, e.value)); case 'lastIndexOf': for (let i = it.length - 1; i >= 0; i--) if (this.equals(x, it[i].value)) return i; return -1; case 'search': { const i = it.map(e => e.value).reverse().findIndex(v => this.equals(x, v)); return i < 0 ? -1 : i + 1; }
      case 'clear': resizable(); if (o.sub){ const p = o.sub.l, ids = new Set(o.sub.items); p.setItems(p.items.filter(e => !ids.has(e))); } o.setItems([]); this.op('UPDATE', n, o); return null;
      case 'addAll': if (isNumeric(x)){ let i = num(x); for (const v of this.vals(y)) o.insert(i++, v); this.op('PUSH', n, o); return true; } resizable(); break;
      case 'sort': this.sortItems(it, this.cmpOf(x)); o.ver++; this.op('SORT', n, o); return null;
      case 'subList': { const i = num(x), j = num(y); if (i < 0 || j > it.length || i > j) throw err('IndexOutOfBoundsException', i > j ? `fromIndex(${i}) > toIndex(${j})` : `toIndex = ${j}`); const l = this.list(it.slice(i, j).map(e => e.value)); l.sub = { l: o, items: it.slice(i, j) }; return l; }
      case 'replaceAll': for (const e of it) e.value = this.callback(x, [e.value], n.line); o.ver++; this.op('UPDATE', n, o); return null;
      case 'descendingIterator': return this.iterOf(this.list(o.values.reverse())); case 'reversed': return this.list(o.values.reverse(), o.jt); case 'ensureCapacity': case 'trimToSize': return null; case 'clone': { const l = this.list(o.values, o.jt); l.cmp = o.cmp; return l; } case 'comparator': return o.cmpF || null;
    }
    const r = this.common(o, name, a, n); if (r !== undefined) return r;
    throw this.compileError(`${o.jt} has no method '${name}'`);
  }
  // list.remove(Integer.valueOf(x)) / (Integer) x / an Integer variable removes by value
  boxedArg(n){ const a = n.args[0]; if (a.type === 'Cast') return a.T.n === 'Integer'; if (a.type === 'Call') return a.f.name === 'valueOf' || a.f.name === 'get' || a.f.name === 'getKey' || a.f.name === 'getValue'; if (a.type === 'Id'){ const c = this.frame && this.lookup(a.name, this.frame.scope); return !!c && !!c.T && c.T.n === 'Integer'; } return false; }
  setMethod(o, name, a, n){
    const it = o.items, [x] = a, S = o.ord.mode === 'sorted';
    switch (name){
      case 'size': return it.length; case 'isEmpty': return !it.length; case 'contains': return o.has(x);
      case 'add': { if (S && !it.length) this.cmp(x, x) ; const r = this.addTo(o, x); this.op('PUSH', n, o, r); return r; } case 'remove': { this.mutable(o); const r = o.discard(x); this.op('POP', n, o, r); return r; } case 'clear': this.mutable(o); o.clear(); this.op('UPDATE', n, o); return null; case 'clone': return o.copy();
    }
    if (S){ const r = this.navigate(o, it, CR.VAL, name, a, e => e ? e.value : null, e => o.removeItem(e), n, es => { const s = o.fresh(); for (const e of es) s.add(e.value); return s; }); if (r !== undefined) return r; }
    else if (it.length && /^(getFirst|getLast)$/.test(name)) return it[name === 'getFirst' ? 0 : it.length - 1].value;
    const r = this.common(o, name, a, n); if (r !== undefined) return r;
    throw this.compileError(`${o.jt} has no method '${name}'`);
  }
  navigate(o, arr, key, name, a, get, rm, n, make){ // TreeMap / TreeSet neighbours and ranges
    const [x, y, z, w] = a, lo = k => o.ord.lower(arr, key, k), hi = k => o.ord.upper(arr, key, k), base = name.replace(/(Key|Entry)$/, ''), last = arr.length - 1;
    const need = () => { if (!arr.length) throw err('NoSuchElementException', 'the collection is empty'); };
    switch (base){
      case 'first': case 'getFirst': if (name !== 'firstEntry') need(); return get(arr[0]); case 'last': case 'getLast': if (name !== 'lastEntry') need(); return get(arr[last]);
      case 'floor': return get(arr[hi(x) - 1]); case 'lower': return get(arr[lo(x) - 1]); case 'ceiling': return get(arr[lo(x)]); case 'higher': return get(arr[hi(x)]);
      case 'pollFirst': case 'pollLast': { const e = arr[base === 'pollFirst' ? 0 : last]; if (!e) return null; const v = get(e); rm(e); this.op('POP', n, o, v); return v; }
      case 'headSet': case 'headMap': return make(arr.slice(0, y ? hi(x) : lo(x))); case 'tailSet': case 'tailMap': return make(arr.slice(y === false ? hi(x) : lo(x))); case 'subSet': case 'subMap': return a.length === 4 ? make(arr.slice(y ? lo(x) : hi(x), w ? hi(z) : lo(z))) : make(arr.slice(lo(x), lo(y)));
      case 'descendingSet': case 'descendingMap': case 'descendingKeySet': { const c = o.ord.cmp, r = base === 'descendingMap' ? this.map_('sorted', (p, q) => c(q, p)) : this.set_('sorted', null, (p, q) => c(q, p)); for (const e of arr) if (r instanceof OMap) r.set(e.key, e.value); else r.add(key(e)); return r; } case 'descendingIterator': return this.iterOf(this.list(arr.map(key).reverse())); case 'navigableKeySet': return new View(o, 'keys');
    }
    return undefined;
  }
  mapMethod(o, name, a, n){
    const [x, y, z] = a, e0 = () => o.entry(x), C = (f, ...v) => this.callback(f, v, n.line);
    const touched = e => { if (o.accessOrder && e){ o.entries.splice(o.entries.indexOf(e), 1); o.entries.push(e); e.id = nextId(); o.ver++; } };
    const put = (k, v) => { this.mutable(o); if (o.ord.mode === 'sorted' && !o.entries.length) o.ord.cmp(k, k); const had = o.has(k), e = o.set(k, v); if (had) touched(e); if (!had && this.eldest) this.evict(o); return e; };
    switch (name){
      case 'size': return o.entries.length; case 'isEmpty': return !o.entries.length; case 'containsKey': return o.has(x); case 'containsValue': return o.entries.some(e => this.equals(x, e.value));
      case 'get': { const e = e0(); touched(e); return e ? e.value : null; } case 'getOrDefault': { const e = e0(); touched(e); return e ? e.value : y; }
      case 'put': { const e = e0(), old = e ? e.value : null; put(x, y); this.op(e ? 'UPDATE' : 'PUSH', n, o); return old; } case 'putIfAbsent': { const e = e0(); if (e && e.value !== null) return e.value; put(x, y); this.op('PUSH', n, o); return null; }
      case 'remove': { this.mutable(o); const e = e0(); if (!e) return a.length > 1 ? false : null; if (a.length > 1 && !this.equals(e.value, y)) return false; o.removeEntry(e); this.op('POP', n, o, e.value); return a.length > 1 ? true : e.value; }
      case 'clear': this.mutable(o); o.clear(); this.op('UPDATE', n, o); return null; case 'keySet': return new View(o, 'keys'); case 'values': return new View(o, 'values'); case 'entrySet': return new View(o, 'entries');
      case 'merge': { const e = e0(), v = e && e.value !== null ? C(z, e.value, y) : y; if (v === null) o.delete(x); else put(x, v); this.op(e ? 'UPDATE' : 'PUSH', n, o, v); return v; }
      case 'computeIfAbsent': { const e = e0(); if (e && e.value !== null){ touched(e); return e.value; } const v = C(y, x); if (v !== null){ put(x, v); this.op('PUSH', n, o, v); } return v; }
      case 'computeIfPresent': { const e = e0(); if (!e || e.value === null) return null; const v = C(y, x, e.value); if (v === null) o.removeEntry(e); else put(x, v); this.op('UPDATE', n, o, v); return v; } case 'compute': { const e = e0(), v = C(y, x, e ? e.value : null); if (v === null) o.delete(x); else put(x, v); this.op('UPDATE', n, o, v); return v; }
      case 'putAll': for (const e of x.entries.slice()) put(e.key, e.value); this.op('PUSH', n, o); return null; case 'replace': { const e = e0(); if (!e) return null; const old = e.value; put(x, y); this.op('UPDATE', n, o); return old; } case 'replaceAll': for (const e of o.entries) e.value = C(x, e.key, e.value); o.ver++; this.op('UPDATE', n, o); return null;
      case 'forEach': for (const e of o.entries.slice()) C(x, e.key, e.value); return null; case 'equals': return this.equals(o, x); case 'hashCode': return this.hash(o); case 'toString': return this.text(o); case 'clone': return o.copy();
    }
    if (o.ord.mode === 'sorted'){ const r = this.navigate(o, o.entries, CR.KEY, name, a, /Entry$/.test(name) ? e => e ? new PyTuple([e.key, e.value]) : null : e => e ? e.key : null, e => o.removeEntry(e), n, es => { const m = o.fresh(); for (const e of es) m.set(e.key, e.value); return m; }); if (r !== undefined) return r; }
    throw this.compileError(`${o.jt} has no method '${name}'`);
  }
  streamMethod(o, name, a, line){
    const v = o.vals, [x, y, z] = a, F = f => (...w) => this.callback(f, w, line), T = f => w => this.truthy(this.callback(f, [w], line)), S = (vals, p = o.prim) => new Stream(vals, p);
    if (o.gen && name !== 'limit'){ if (/^(map|filter|mapToObj|mapToInt|boxed|peek)$/.test(name)){ const g = o.gen; if (name === 'filter') return Object.assign(S([]), { gen: () => { for (;;){ const w = g(); if (T(x)(w)) return w; this.rec.tick(); } } }); return Object.assign(S([], name === 'map' ? o.prim : name === 'mapToInt' ? 'int' : null), { gen: () => name === 'boxed' ? g() : F(x)(g()) }); } throw this.compileError(`${name}() on an infinite stream needs limit() first`); }
    const zero = o.prim === 'long' ? 0n : o.prim === 'double' ? dbl(0) : 0;
    switch (name){
      case 'filter': return S(v.filter(T(x))); case 'map': return S(v.map(w => { const r = F(x)(w); return o.prim ? cast(o.prim, r, true) : r; })); case 'mapToObj': return S(v.map(w => F(x)(w)), null); case 'mapToInt': return S(v.map(w => cast('int', F(x)(w), true)), 'int'); case 'mapToLong': return S(v.map(w => cast('long', F(x)(w), true)), 'long'); case 'mapToDouble': return S(v.map(w => dbl(num(F(x)(w)))), 'double'); case 'asDoubleStream': return S(v.map(w => dbl(num(w))), 'double'); case 'asLongStream': return S(v.map(w => cast('long', w, true)), 'long');
      case 'boxed': case 'parallel': case 'sequential': case 'unordered': return S(v, name === 'boxed' ? null : o.prim); case 'flatMap': return S(v.flatMap(w => F(x)(w).vals)); case 'peek': v.forEach(w => F(x)(w)); return o;
      case 'sorted': { const c = this.cmpOf(x); return S(v.slice().sort(c)); } case 'distinct': return S(this.set_('insert', v).values); case 'skip': return S(v.slice(num(x))); case 'limit': { if (o.gen){ const out = []; for (let i = 0; i < num(x); i++) out.push(o.gen()); return S(out); } return S(v.slice(0, num(x))); }
      case 'takeWhile': { const i = v.findIndex(w => !T(x)(w)); return S(i < 0 ? v : v.slice(0, i)); } case 'dropWhile': { const i = v.findIndex(w => !T(x)(w)); return S(i < 0 ? [] : v.slice(i)); }
      case 'forEach': case 'forEachOrdered': v.forEach(w => F(x)(w)); return null; case 'toArray': return this.arrayOf(v.slice(), o.prim ? { n: o.prim, a: [], p: 0, d: 0 } : x ? F(x)(v.length).et : { n: 'Object', a: [], p: 0, d: 0 }); case 'toList': return Object.assign(this.list(v), { immut: true }); case 'iterator': return this.iterOf(this.list(v));
      case 'collect': return x.collect(v); case 'count': return BigInt(v.length); case 'sum': return v.reduce((s, w) => arith('+', s, w, true), zero); case 'average': return new Opt(v.length ? dbl(v.reduce((s, w) => s + num(w), 0) / v.length) : null);
      case 'max': case 'min': { const c = this.cmpOf(x); return new Opt(v.length ? v.reduce((p, q) => (name === 'max' ? c(q, p) >= 0 : c(q, p) < 0) ? q : p) : null); }
      case 'reduce': if (a.length === 1) return new Opt(v.length ? v.reduce((p, q) => F(x)(p, q)) : null); return v.reduce((p, q) => F(y)(p, q), x);
      case 'anyMatch': return v.some(T(x)); case 'allMatch': return v.every(T(x)); case 'noneMatch': return !v.some(T(x)); case 'findFirst': case 'findAny': return new Opt(v.length ? v[0] : null);
    }
    throw this.compileError(`streams have no method '${name}' in the visualizer`);
  }
  inputMethod(name){
    const s = this.stdin, rest = () => s.slice(this.inPos), tok = () => { const m = /^\s*(\S+)/.exec(rest()); if (!m) throw err('NoSuchElementException', 'no more input'); this.inPos += m[0].length; return m[1]; };
    switch (name){
      case 'nextInt': return this.lib('Integer', 'parseInt', [tok()]); case 'nextLong': return this.lib('Long', 'parseLong', [tok()]); case 'nextDouble': return dbl(parseFloat(tok())); case 'next': return tok(); case 'nextBoolean': return tok() === 'true';
      case 'nextLine': case 'readLine': { if (this.inPos >= s.length){ if (name === 'readLine') return null; throw err('NoSuchElementException', 'No line found'); } let e = s.indexOf('\n', this.inPos); if (e < 0) e = s.length; const l = s.slice(this.inPos, e); this.inPos = e + 1; return l; }
      case 'hasNext': case 'hasNextInt': return /\S/.test(rest()) && (name === 'hasNext' || /^\s*[+-]?\d+(\s|$)/.test(rest())); case 'hasNextLine': case 'ready': return this.inPos < s.length; case 'close': return null;
    }
    throw this.compileError(`Scanner.${name}() is not supported`);
  }

  setup(){
    const cls = this.ast.body.filter(s => s.type === 'Class'), own = this.own = new Set(cls.map(s => s.name)), nested = new Set(); cls.forEach(c => c.members.forEach(m => m.type === 'Class' && nested.add(m.name)));
    const have = n => own.has(n) || nested.has(n);
    const pre = ['TreeNode', 'ListNode'].filter(k => !have(k)).map(k => PRELUDE[k]).concat(have('Node') ? [] : [PRELUDE[VI.nodeVariety(this.src)]]).join('\n');
    this.defineAll(parse(pre, 'java').body, this.globals, true);
    const loose = this.ast.body.filter(s => s.type === 'Method' || s.type === 'Field'); // methods pasted without a class
    if (loose.length && !own.has('Solution')){ cls.push({ type: 'Class', kind: 'class', name: 'Solution', bases: [], members: loose, line: loose[0].line, s: loose[0].s, e: loose[loose.length - 1].e }); own.add('Solution'); }
    this.defineAll(cls, this.globals);
    this.top = cls;
  }
  descr(T){
    if (!T) return { k: 'any' };
    if (T.d) return { k: 'list', of: this.descr(this.elemT(T)), T };
    const D = k => ({ k, T });
    if (T.n === 'TreeNode') return D('tree'); if (T.n === 'ListNode') return D('linked'); if (T.n === 'Node') return D('node'); if (T.n === 'String') return D('str');
    const nt = NT[T.n] || WRAP[T.n] || (T.n === 'Boolean' ? 'bool' : null); if (nt) return D({ float: 'double', short: 'int', byte: 'int' }[nt] || nt);
    if (LISTY.has(T.n)) return { k: 'list', of: this.descr(T.a[0]), T };
    return D('any');
  }
}
class AbstractEntry { }
const VOID = { void: true }, T_CHAR = { n: 'char', a: [], p: 0, d: 0 }, T_STR = { n: 'String', a: [], p: 0, d: 0 };
// Class::method where the first argument is the receiver although a static of that name exists
const INSTANCE_REFS = new Set(['String.valueOf_', 'Integer.compareTo', 'Integer.intValue', 'String.compareTo', 'Integer.equals', 'Character.charValue', 'Long.longValue']);
const { strCmp, javaDouble, javaFloat, arrayCode, jre } = (() => ({
  strCmp(a, b){ const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++){ const d = a.charCodeAt(i) - b.charCodeAt(i); if (d) return d; } return a.length - b.length; },
  javaDouble(x){ return sci(x, String(Math.abs(x)), Math.abs(x).toExponential()); },
  javaFloat(x){ const a = Math.abs(x); if (!isFinite(a) || a === 0) return sci(x, '0', '0e+0'); let p = 1; while (p < 9 && Math.fround(parseFloat(a.toPrecision(p))) !== a) p++; const v = parseFloat(a.toPrecision(p)); return sci(x, String(v), v.toExponential()); },
  arrayCode(T){ return T.d ? '['.repeat(T.d) + arrayCode({ n: T.n }) : { int: 'I', long: 'J', double: 'D', char: 'C', boolean: 'Z', byte: 'B', float: 'F', short: 'S' }[T.n] || `Ljava.lang.${T.n};`; },
  jre(s){ return s.replace(/\\p\{Punct\}/g, '[!-\\/:-@\\[-`{-~]').replace(/\\p\{Alpha\}/g, 'a-zA-Z').replace(/(?<!\\)\\([-_ "'&#~!@%=:;<>,])/g, '$1').replace(/([*+?}])\+/g, '$1'); },
}))();
function sci(x, plain, ex){
  if (x !== x) return 'NaN'; const sg = x < 0 || Object.is(x, -0) ? '-' : '', a = Math.abs(x);
  if (a === Infinity) return sg + 'Infinity'; if (a === 0) return sg + '0.0';
  if (a >= 1e-3 && a < 1e7) return sg + (plain.includes('.') ? plain : plain + '.0');
  const [m, e] = ex.split('e'); return sg + (m.includes('.') ? m : m + '.0') + 'E' + parseInt(e);
}

function open(source, opts){
  const eng = new Java(parse(source, 'java'), source, opts), { pickEntry } = X;
  const info = f => f.params.map(p => ({ name: p.name, type: p.rest ? { k: 'list', of: eng.descr(p.T), T: Object.assign({}, p.T, { d: p.T.d + 1 }) } : eng.descr(p.T) }));
  const methods = k => [...k.over].filter(([m]) => m !== '<init>' && m !== 'main').flatMap(([name, l]) => l.filter(f => f.body).map(fn => ({ name, klass: k, fn })));
  const pre = args => args.map(v => ({ v }));
  function scalar(x){ if (typeof x === 'string') return JSON.stringify(x); if (isChar(x)) return JSON.stringify(charStr(x)); const t = tag(x); return t === 'double' || t === 'float' ? num(x).toFixed(5) : eng.text(x); }
  const plain = v => v instanceof View || v instanceof Stream ? eng.list(eng.vals(v)) : v instanceof SB ? v.s : v;
  return {
    interp: eng, rec: eng.rec,
    load(stdin){
      eng.setup();
      const k = eng.top.map(c => eng.classes.get(c.name)).find(k => k.over.has('main') && k.over.get('main')[0].static);
      if (k && (stdin === null || !eng.own.has('Solution') || k.name === 'Solution' && methods(k).length === 0)){ eng.stdin = stdin || ''; const m = k.over.get('main')[0]; eng.invoke(m, null, m.params.length ? [new Cell(eng.arrayOf([], T_STR), null, m.params[0].name)] : [], m.node.line); return true; }
      return false;
    },
    drove(){ return eng.rec.events.some(e => e.kind === 'CALL'); },
    designClass(n){ return eng.own.has(n) ? eng.classes.get(n) : null; },
    entry(wanted){
      const ks = eng.top.map(c => eng.classes.get(c.name)).filter(k => k.node.kind === 'class'), sol = ks.find(k => k.name === 'Solution') || ks.find(k => k.name === 'Codec') || ks.find(k => methods(k).length);
      if (!sol) return null;
      const all = methods(sol), pub = all.filter(m => m.fn.pub), use = pub.length ? pub : all; if (!use.length) return null;
      const e = sol.name === 'Codec' && use.find(m => m.name === 'serialize') || pickEntry(use, all, wanted); return { name: e.name, owner: sol.name, klass: sol, fn: e.fn, params: info(e.fn), codec: sol.name === 'Codec' && !!sol.find('deserialize') };
    },
    methodParams(cls, op, n){ const k = eng.classes.get(cls), l = k.find(op || '<init>') || [], f = l.find(f => f.params.length === n) || l[0]; return f ? info(f) : null; },
    mk: {
      scalar(v, t){
        if (v instanceof VI.Float) v = dbl(v.v);
        if (t.k === 'char') return ch(v.charCodeAt(0));
        if (typeof v === 'number' || typeof v === 'bigint'){ const T = t.T && t.k !== 'any' ? t.T : { n: typeof v === 'bigint' || Math.abs(v) > 2147483647 ? 'long' : 'int' }; if ((T.n === 'int' || T.n === 'Integer') && (v > 2147483647 || v < -2147483648)) throw new VI.InputError(`${v} does not fit in an int.`); return eng.conv(T, v); }
        return v;
      },
      list(vals, t){ return t.T && t.T.d ? eng.arrayOf(vals, eng.elemT(t.T)) : eng.list(vals, t.T && LISTS.has(t.T.n) ? t.T.n : 'ArrayList'); },
      classOf: n => eng.classes.get(n),
    },
    construct: (k, args) => eng.construct(k, pre(args), k.node.line),
    callMethod: (o, name, args) => { const m = o.klass.find(name); if (!m) throw new RtError('Compile error', `${o.klass.name} has no method '${name}'`, true); return eng.callOver(m, o, pre(args), m[0].node.line, name); },
    callEntry(e, args){ const fn = e.name === e.fn.name ? e.fn : e.klass.find(e.name)[0], o = fn.static ? null : eng.quietly(() => eng.construct(e.klass, [], e.klass.node.line)); return eng.invoke(fn, o, eng.cells(fn, pre(args)), fn.node.line); },
    isVoid: (e, v) => v === null && e.fn.ret && e.fn.ret.n === 'void', text: v => VI.formatResult(plain(v), scalar), short: v => eng.short(v), result: v => VI.formatResult(plain(v), scalar),
  };
}
function describeError(e){
  if (e instanceof CSyntaxError) return { type: 'Syntax error', message: e.message, line: e.line, column: e.col };
  if (e instanceof RtError) return { type: e.type, message: e.message, line: e.__line };
  if (e instanceof Thrown) return { type: e.value.klass.name, message: String(e.value.attrs.get('message') ?? ''), line: e.__line };
  return null;
}

const exportObj = { id: 'java', label: 'Java', open, describeError, words: { null: 'null', true: 'true', false: 'false' } };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.LangJava = exportObj;
})();
