"use strict";
(function(){
/* ===================== TREE-WALKING INTERPRETER ===================== */
const RT = typeof require !== 'undefined' ? require('./runtime.js') : self.PyRuntime;
const VT = typeof require !== 'undefined' ? require('./trace.js') : self.VizTrace;
const { nextId, PyError, BreakSignal, ContinueSignal, ReturnSignal, keyStr, setUserKey, setKeyRepr, keyError, PyFloat, mkFloat,
        PyList, PyDict, PySet, PyClass, PyObject, PyFunction, NativeFunction, PyTuple,
        TREE_NODE_CLASS, LIST_NODE_CLASS, buildTree, buildList } = RT;
const { TraceRecorder, Trace, LimitError, outputLines } = VT;

let CUR = null; // interpreter that is running (for user-defined __eq__, __lt__, __str__, ...)

class Env {
  constructor(parent, kind='block'){
    this.vars = new Map();
    this.parent = parent;
    this.kind = kind; // 'module' | 'function' | 'block'
  }
  funcScope(){
    let e = this;
    while (e && e.kind === 'block') e = e.parent;
    return e;
  }
  has(name){
    // full lexical chain: local block scopes -> enclosing function scopes -> module (LEGB, minus builtins)
    let e = this;
    while (e){ if (e.vars.has(name)) return true; e = e.parent; }
    return false;
  }
  get(name){
    let e = this;
    while (e){
      if (e.vars.has(name)) return e.vars.get(name);
      e = e.parent;
    }
    throw new PyError('NameError', `name '${name}' is not defined`);
  }
  setLocal(name, val){ this.vars.set(name, val); }
  // assignment: python default is "create/update in current function-local scope" unless
  // the name was declared `global` (module scope) or `nonlocal` (nearest enclosing function scope).
  set(name, val){
    const f = this.funcScope();
    if (f && f.declaredGlobals && f.declaredGlobals.has(name)){
      let m = this; while (m.parent) m = m.parent;
      m.vars.set(name, val); return;
    }
    if (f && f.declaredNonlocals && f.declaredNonlocals.has(name)){
      let e = f.parent;
      while (e && e.parent){ if (e.vars.has(name)){ e.vars.set(name, val); return; } e = e.parent; }
      throw new PyError('SyntaxError', `no binding for nonlocal '${name}' found`);
    }
    let e = this;
    while (e){
      if (e.vars.has(name)){ e.vars.set(name, val); return; }
      if (e.kind !== 'block') break;
      e = e.parent;
    }
    this.vars.set(name, val);
  }
}

/* ---------- iterables that are not containers ---------- */
class PyRange {
  constructor(start, stop, step){ this.start = start; this.stop = stop; this.step = step; }
  get length(){ const n = Math.ceil((this.stop - this.start) / this.step); return n > 0 ? n : 0; }
  at(i){ return this.start + i * this.step; }
  has(x){ x = num(x); if (typeof x !== 'number' || !Number.isInteger(x)) return false; const k = (x - this.start) / this.step; return Number.isInteger(k) && k >= 0 && k < this.length; }
  keyStr(){ return `range:${this.start}:${this.stop}:${this.step}`; }
}
// Lazy native iterator (enumerate, zip, map, itertools...). src/pos name the element being visited.
class PyIter {
  constructor(name, next, src){ this.name = name; this._next = next; this.src = src || null; this.pos = -1; }
  next(){ return this._next(this); }
}
class PyGenerator {
  constructor(interp, fn, env, name, line){
    this.interp = interp; this.name = name; this.done = false; this.running = false;
    this.frame = { name, line, env, uid: nextId(), fn };
    this.g = interp.execBody(fn.body, env);
  }
  next(send){
    if (this.done) return { done: true, value: null };
    if (this.running) throw new PyError('ValueError', 'generator already executing');
    const it = this.interp;
    it.pushFrame(this.frame); this.running = true;
    try {
      const r = this.g.next(send === undefined ? null : send);
      if (r.done){ this.done = true; return { done: true, value: null }; }
      return { done: false, value: r.value.y };
    } catch (e){
      this.done = true;
      if (e instanceof ReturnSignal) return { done: true, value: e.value };
      throw e;
    } finally { this.running = false; it.callStack.pop(); }
  }
}
class CachedFunction { // functools.lru_cache / cache
  constructor(fn, cache, selfBound){ this.fn = fn; this.cache = cache || new Map(); this.selfBound = selfBound || null; this.name = fn.name; }
  bind(obj){ return new CachedFunction(this.fn, this.cache, obj); }
}
class BoundBuiltin { constructor(obj, name){ this.obj = obj; this.name = name; } }
class SuperProxy { constructor(obj, klass){ this.obj = obj; this.klass = klass; } }
class ModuleMarker { constructor(name, attrs){ this.name=name; this.attrs = attrs; } }

/* ---------- numbers ----------
   int: JS number while exactly representable, BigInt beyond that. float: JS number,
   or PyFloat when the value is integral. */
function num(v){ return typeof v === 'boolean' ? (v ? 1 : 0) : v instanceof PyFloat ? v.v : v; }
function isNum(v){ const t = typeof v; return t === 'number' || t === 'bigint' || t === 'boolean' || v instanceof PyFloat; }
function isFloat(v){ return v instanceof PyFloat || (typeof v === 'number' && !Number.isInteger(v)); }
function normInt(b){ return b >= -9007199254740991n && b <= 9007199254740991n ? Number(b) : b; }
function toIndex(v){
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  throw new PyError('TypeError', `list indices must be integers or slices, not ${pyType(v)}`);
}

function truthy(v){
  if (v === null || v === undefined) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') return v.length > 0;
  if (v instanceof PyFloat) return v.v !== 0;
  if (v instanceof PyList) return v.items.length > 0;
  if (v instanceof PyDict) return v.entries.length > 0;
  if (v instanceof PySet) return v.items.length > 0;
  if (v instanceof PyTuple) return v.values.length > 0;
  if (v instanceof PyRange) return v.length > 0;
  if (v instanceof PyObject){
    if (v.klass.findMethod('__bool__')) return truthy(callMethod(v, '__bool__', []));
    if (v.klass.findMethod('__len__')) return truthy(callMethod(v, '__len__', []));
  }
  return true;
}
function callMethod(obj, name, args){ return callSync(CUR, obj.klass.findMethod(name), [obj, ...args]); }

function pyEquals(a, b){
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (isNum(a) && isNum(b)) return num(a) == num(b); // loose on purpose: number vs BigInt
  if (a instanceof PyList && b instanceof PyList){
    if (a.items.length !== b.items.length) return false;
    for (let i=0;i<a.items.length;i++) if (!pyEquals(a.items[i].value, b.items[i].value)) return false;
    return true;
  }
  if (a instanceof PyTuple && b instanceof PyTuple){
    if (a.values.length !== b.values.length) return false;
    for (let i=0;i<a.values.length;i++) if (!pyEquals(a.values[i], b.values[i])) return false;
    return true;
  }
  if (a instanceof PyDict && b instanceof PyDict){
    if (a.entries.length !== b.entries.length) return false;
    for (const e of a.entries){ if (!b.has(e.key) || !pyEquals(b.get(e.key), e.value)) return false; }
    return true;
  }
  if (a instanceof PySet && b instanceof PySet){
    if (a.items.length !== b.items.length) return false;
    for (const it of a.items) if (!b.has(it.value)) return false;
    return true;
  }
  if (a instanceof PyRange && b instanceof PyRange) return a.keyStr() === b.keyStr();
  if (a instanceof PyObject && a.klass.findMethod('__eq__')) return truthy(callMethod(a, '__eq__', [b]));
  if (b instanceof PyObject && b.klass.findMethod('__eq__')) return truthy(callMethod(b, '__eq__', [a]));
  return false;
}
setUserKey(o => {
  if (!CUR || !o.klass.findMethod || !o.klass.findMethod('__hash__') || !o.klass.findMethod('__eq__')) return null;
  return 'h:' + o.klass.name + ':' + pyStr(callMethod(o, '__hash__', []));
});
setKeyRepr(k => pyStr(k, true));
function hashable(v){
  if (v instanceof PyList || v instanceof PyDict || (v instanceof PySet && !v.frozen)) throw new PyError('TypeError', `unhashable type: '${pyType(v)}'`);
  if (v instanceof PyTuple) v.values.forEach(hashable);
  return v;
}

function pyContains(container, item){
  if (typeof container === 'string'){
    if (typeof item !== 'string') throw new PyError('TypeError', `'in <string>' requires string as left operand, not ${pyType(item)}`);
    return container.includes(item);
  }
  if (container instanceof PyList) return container.items.some(it => pyEquals(it.value, item));
  if (container instanceof PyTuple) return container.values.some(v => pyEquals(v, item));
  if (container instanceof PyDict) return container.has(hashable(item));
  if (container instanceof PySet) return container.has(hashable(item));
  if (container instanceof PyRange) return container.has(item);
  if (container instanceof PyObject && container.klass.findMethod('__contains__')) return truthy(callMethod(container, '__contains__', [item]));
  const it = iterOf(container);
  for (let r = it.next(); !r.done; r = it.next()) if (pyEquals(r.value, item)) return true;
  return false;
}

function pyLen(v){
  if (typeof v === 'string') return v.length;
  if (v instanceof PyList) return v.items.length;
  if (v instanceof PyDict) return v.entries.length;
  if (v instanceof PySet) return v.items.length;
  if (v instanceof PyTuple) return v.values.length;
  if (v instanceof PyRange) return v.length;
  if (v instanceof PyObject && v.klass.findMethod('__len__')) return callMethod(v, '__len__', []);
  throw new PyError('TypeError', `object of type '${pyType(v)}' has no len()`);
}

function strRepr(s){
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  return q + s.replace(/\\/g,'\\\\').replace(q === "'" ? /'/g : /(?!)/g, "\\'").replace(/\n/g,'\\n').replace(/\t/g,'\\t').replace(/\r/g,'\\r').replace(/\0/g,'\\x00') + q;
}
let reprStack = [];
function pyStr(v, insideRepr=false){
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'number' || typeof v === 'bigint' || v instanceof PyFloat) return formatNum(v);
  if (typeof v === 'string') return insideRepr ? strRepr(v) : v;
  if (v instanceof PyFunction || v instanceof CachedFunction) return `<function ${v.name}>`;
  if (v instanceof NativeFunction) return TYPE_NAMES.has(v.name) ? `<class '${v.name}'>` : `<built-in function ${v.name}>`;
  if (v instanceof PyClass) return `<class '${v.name}'>`;
  if (v instanceof PyRange) return v.step === 1 ? `range(${v.start}, ${v.stop})` : `range(${v.start}, ${v.stop}, ${v.step})`;
  if (v instanceof PyIter) return `<${v.name} object>`;
  if (v instanceof PyGenerator) return `<generator object ${v.name}>`;
  if (v instanceof BoundBuiltin) return `<built-in method ${v.name}>`;
  if (v instanceof ModuleMarker) return `<module '${v.name}'>`;
  if (reprStack.includes(v)) return v instanceof PyDict ? '{...}' : '[...]';
  reprStack.push(v);
  try {
    if (v instanceof PyList){
      const s = '[' + v.items.map(it => pyStr(it.value, true)).join(', ') + ']';
      return v.view ? `${v.view}(${s})` : v.roleHint === 'queue' ? `deque(${s}${v.maxlen === undefined || v.maxlen === null ? '' : ', maxlen=' + v.maxlen})` : v.sorted ? `SortedList(${s})` : s;
    }
    if (v instanceof PyTuple) return '(' + v.values.map(x => pyStr(x, true)).join(', ') + (v.values.length===1?',':'') + ')';
    if (v instanceof PyDict){
      const ents = v.isCounter ? v.entries.slice().sort((a, b) => num(b.value) - num(a.value)) : v.entries;
      const s = '{' + ents.map(e => pyStr(e.key, true) + ': ' + pyStr(e.value, true)).join(', ') + '}';
      return v.isCounter ? (v.size ? `Counter(${s})` : 'Counter()') : v.factoryName ? `defaultdict(${v.factoryName}, ${s})` : s;
    }
    if (v instanceof PySet){
      const s = v.items.length===0 ? '' : '{' + v.items.map(it => pyStr(it.value, true)).join(', ') + '}';
      return v.frozen ? `frozenset(${s})` : s || 'set()';
    }
    if (v instanceof PyObject){
      if (!insideRepr && v.klass.findMethod('__str__')) return callMethod(v, '__str__', []);
      if (v.klass.findMethod('__repr__')) return callMethod(v, '__repr__', []);
      if (v.klass.isExc){ const a = v.attrs.get('args').values; return insideRepr ? `${v.klass.name}(${a.map(x=>pyStr(x,true)).join(', ')})` : a.length === 0 ? '' : a.length === 1 ? pyStr(a[0], v.klass.name === 'KeyError') : pyStr(v.attrs.get('args')); }
      return `<${v.klass.name} object>`;
    }
  } finally { reprStack.pop(); }
  return String(v);
}
function formatNum(n){
  if (typeof n === 'bigint') return String(n);
  const f = n instanceof PyFloat;
  if (f) n = n.v;
  else if (Number.isInteger(n)) return String(n === 0 ? 0 : n);
  if (Number.isNaN(n)) return 'nan';
  if (!isFinite(n)) return n > 0 ? 'inf' : '-inf';
  const a = Math.abs(n);
  if (a !== 0 && (a >= 1e16 || a < 1e-4)) return n.toExponential().replace(/e([+-])(\d)$/, 'e$10$2');
  if (f) return (Object.is(n, -0) ? '-0' : String(n)) + '.0';
  return String(n);
}

const TYPE_NAMES = new Set(['int','float','str','bool','list','dict','set','tuple','frozenset','deque','defaultdict','Counter','range','object','type']);
function pyType(v){
  if (v === null || v === undefined) return 'NoneType';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'bigint') return 'int';
  if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
  if (typeof v === 'string') return 'str';
  if (v instanceof PyFloat) return 'float';
  if (v instanceof PyList) return v.view || (v.roleHint === 'queue' ? 'deque' : 'list');
  if (v instanceof PyDict) return v.isCounter ? 'Counter' : v.defaultFactory ? 'defaultdict' : 'dict';
  if (v instanceof PySet) return v.frozen ? 'frozenset' : 'set';
  if (v instanceof PyTuple) return 'tuple';
  if (v instanceof PyRange) return 'range';
  if (v instanceof PyIter) return v.name;
  if (v instanceof PyGenerator) return 'generator';
  if (v instanceof PyObject) return v.klass.name;
  if (v instanceof PyClass) return 'type';
  if (v instanceof PyFunction || v instanceof CachedFunction) return 'function';
  if (v instanceof ModuleMarker) return 'module';
  return 'object';
}

/* ---------- exceptions ---------- */
const EXC = {};
(function build(tree, base){
  for (const name in tree){
    const k = new PyClass(name, base ? [base] : [], new Map());
    k.isExc = true;
    if (!base) k.methods.set('__init__', new NativeFunction('__init__', a => { a[0].attrs.set('args', new PyTuple(a.slice(1))); return null; }));
    EXC[name] = k; build(tree[name], k);
  }
})({ BaseException: { KeyboardInterrupt:{}, SystemExit:{}, Exception: {
  ArithmeticError: { ZeroDivisionError:{}, OverflowError:{} }, LookupError: { IndexError:{}, KeyError:{} },
  ValueError:{}, TypeError:{}, AttributeError:{}, NameError:{ UnboundLocalError:{} }, StopIteration:{}, AssertionError:{},
  RuntimeError: { RecursionError:{}, NotImplementedError:{} }, ImportError: { ModuleNotFoundError:{} }, EOFError:{}, SyntaxError:{} } } }, null);
const userClassIsExc = k => k.isExc || k.bases.some(userClassIsExc);
function excObject(e){ // PyError -> exception instance
  if (!e.pyObj){
    e.pyObj = new PyObject(EXC[e.pyType] || EXC.Exception);
    e.pyObj.attrs.set('args', new PyTuple(e.key !== undefined ? [e.key] : e.message ? [e.message] : []));
  }
  return e.pyObj;
}

/* ---------- static helpers over the AST ---------- */
// Variables that form an index expression: nums[i], nums[i + 1], nums[(lo + hi) // 2].
function arithNames(n, out){
  if (!n) return out;
  if (n.type === 'Name') out.push(n.id);
  else if (n.type === 'BinOp'){ arithNames(n.left, out); arithNames(n.right, out); }
  else if (n.type === 'UnaryOp') arithNames(n.operand, out);
  return out;
}
function walk(n, fn){
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)){ for (const x of n) walk(x, fn); return; }
  if (n.type) fn(n);
  for (const k in n) if (k !== 'line' && n[k] && typeof n[k] === 'object') walk(n[k], fn);
}
// Bounds that produce a midpoint: `mid = (lo + hi) // 2` makes lo and hi pointers wherever mid is one.
function midpointFeeds(ast){
  const feeds = new Map();
  walk(ast, n => {
    if (n.type !== 'Assign' || n.targets[0].type !== 'Name' || !n.value) return;
    let halves = false;
    walk(n.value, m => { if (m.type === 'BinOp' && (m.op === '//' || m.op === '>>')) halves = true; });
    if (!halves) return;
    const names = arithNames(n.value, []).filter(x => x !== n.targets[0].id);
    if (names.length >= 2) feeds.set(n.targets[0].id, names);
  });
  return feeds;
}
// Which parameters does this function use as a tree / linked-list node? Decided by what
// the body does with them (param.left, param.next, or an annotation), never by name.
function nodeUse(fn, i){
  const p = fn.params[i];
  if (p._use !== undefined) return p._use;
  p._use = null;
  const ann = (p.annotation || '').toLowerCase();
  if (ann.includes('treenode')) return p._use = 'tree';
  if (ann.includes('listnode') && !ann.includes('list[')) return p._use = 'list';
  if (ann) return null;
  let direct = null, any = null, asList = false;
  const isP = x => x && x.type === 'Name' && x.id === p.name;
  const iter = x => { if (isP(x)) asList = true; };
  walk(fn.body, n => {
    if (n.type === 'For') iter(n.iter);
    if (n.generators) n.generators.forEach(g => iter(g.iter));
    if (n.type === 'Subscript') iter(n.obj);
    if (n.type === 'Call' && n.func.type === 'Name' && BUILTINS[n.func.id]) n.args.forEach(iter); // len(p), sum(p), enumerate(p) ...
    if (n.type !== 'Attribute') return;
    const k = n.attr === 'left' || n.attr === 'right' ? 'tree' : n.attr === 'next' ? 'list' : null;
    if (!k) return;
    any = any || k;
    if (n.obj.type === 'Name' && n.obj.id === p.name) direct = direct || k;
  });
  const first = fn.params.findIndex(x => x.name !== 'self') === i;
  return p._use = direct || (first && !asList ? any : null);
}

class Interpreter {
  constructor(opts={}){
    CUR = this;
    this.globals = new Env(null, 'module');
    this.classes = new Map();
    this.callStack = []; // {name, line, env, uid, fn}
    this.mute = 0;       // >0 while running key functions, comparisons, __str__ ...
    this.preset = new Set(); // globals that existed before the program ran
    this.driver = null;  // [[name, value]] shown as the testcase frame
    this.rec = new TraceRecorder({
      roots: () => this.roots(),
      prim: primView,
      verify: opts.verify,
      limits: { maxSteps: opts.maxSteps, maxMs: opts.maxMs, maxDepth: opts.maxDepth, maxOps: opts.maxOps, maxCells: opts.maxCells, maxHistoryCells: opts.maxHistoryCells },
    });
    // Default LeetCode classes and helpers available in global scope
    this.globals.setLocal('TreeNode', TREE_NODE_CLASS);
    this.globals.setLocal('ListNode', LIST_NODE_CLASS);
    this.classes.set('TreeNode', TREE_NODE_CLASS);
    this.classes.set('ListNode', LIST_NODE_CLASS);
    this.globals.setLocal('build_tree', new NativeFunction('build_tree', (args, kwargs, interp) => buildTree(args[0], interp.nodeClass('TreeNode', TREE_NODE_CLASS))));
    this.feeds = new Map();
  }
  get output(){ return outputLines(this.rec.out); }
  get steps(){ return (this._trace = this._trace && this._trace.length === this.rec.events.length ? this._trace : new Trace(this.rec.data())).steps; }
  get _lastLine(){ return this.rec.lastLine; }
  nodeClass(name, dflt){ const k = this.globals.vars.get(name); return k instanceof PyClass ? k : dflt; }

  roots(){
    const show = vars => { const o = []; for (const [k, v] of vars) if (!hiddenValue(v)) o.push([k, v]); return o; };
    const g = show(this.globals.vars);
    const out = [{ name: '<module>', line: null, vars: this.driver ? this.driver.concat(g) : g, isGlobal: true, uid: 0 }];
    for (const f of this.callStack) out.push({ name: f.name, line: f.line, vars: show(f.env.vars), uid: f.uid });
    return out;
  }

  checkBudget(line){ this.rec.tick(line); }
  emit(kind, line, desc, extra={}){ if (!this.mute) return this.rec.record(kind, line, desc, extra); }
  currentFrame(){ return this.callStack[this.callStack.length-1]; }
  pushFrame(f){
    if (this.callStack.length >= this.rec.limits.maxDepth)
      throw new LimitError('recursion', `Stopped at recursion depth ${this.rec.limits.maxDepth} (recursion limit).`);
    this.callStack.push(f);
  }
  run(ast){ this.feeds = midpointFeeds(ast); return drive(this.execBody(ast.body, this.globals)); }

  // Record a failure while the failing frame is still on the stack.
  noteError(e){
    if (!(e instanceof PyError || e instanceof LimitError) || e.__line !== undefined) return;
    e.__line = this.rec.lastLine;
    try { this.rec.record('ERROR', e.__line, `${e.pyType || 'Stopped'}: ${e.message}`); } catch (_){ /* the limit itself blocks the snapshot */ }
  }

  // ============ statement execution (generator) ============
  // JS generators carry Python's own `yield`; ordinary code runs straight through.
  *execBody(stmts, env){
    for (const s of stmts) yield* this.execStmt(s, env);
  }

  *loopBody(stmt, env){ // returns true when the loop must stop
    try { yield* this.execBody(stmt.body, env); }
    catch (e){
      if (e instanceof BreakSignal) return true;
      if (!(e instanceof ContinueSignal)) throw e;
    }
    return false;
  }

  *execStmt(stmt, env){
    this.checkBudget(stmt.line);
    if (this.currentFrame()) this.currentFrame().line = stmt.line;
    switch (stmt.type){
      case 'Pass': return;
      case 'Block': { for (const s of stmt.body) yield* this.execStmt(s, env); return; }
      case 'ExprStmt': {
        if (stmt.expr.type === 'Str') return; // docstring
        const before = this.rec.events.length;
        const v = yield* this.evalExpr(stmt.expr, env);
        if (this.rec.events.length === before) this.emit('EXPR', stmt.line, describeExprStmt(stmt.expr, v));
        return;
      }
      case 'Assign': {
        const val = yield* this.evalExpr(stmt.value, env);
        for (const target of stmt.targets) yield* this.assignTo(target, val, env);
        const names = stmt.targets.map(exprToText).join(' = ');
        this.emit('ASSIGN', stmt.line, `${names} = ${shortVal(val)}`, { vars: stmt.targets.map(exprToText) });
        return;
      }
      case 'AugAssign': {
        // The target's container and index are evaluated once.
        const t = stmt.target;
        let read, write;
        if (t.type === 'Subscript' && t.index.type !== 'Slice'){
          const obj = yield* this.evalExpr(t.obj, env), idx = yield* this.evalIndex(t.index, env);
          read = () => this.getItem(obj, idx, t); write = v => this.setItem(obj, idx, v, t);
        } else if (t.type === 'Attribute'){
          const obj = yield* this.evalExpr(t.obj, env);
          read = () => this.getAttr(obj, t.attr); write = v => this.setAttr(obj, t.attr, v);
        } else {
          const cur = yield* this.evalExpr(t, env);
          read = () => cur; write = null;
        }
        const cur = read();
        const rhs = yield* this.evalExpr(stmt.value, env);
        const result = augOp(stmt.op, cur, rhs);
        if (write) write(result); else yield* this.assignTo(t, result, env);
        this.emit('ASSIGN', stmt.line, `${exprToText(t)} ${stmt.op}= ${shortVal(rhs)}  →  ${shortVal(result)}`, { vars: [exprToText(t)] });
        return;
      }
      case 'If': {
        const cond = yield* this.evalExpr(stmt.test, env);
        const t = truthy(cond);
        this.emit('IF_CHECK', stmt.line, `if ${exprToText(stmt.test)}  →  ${t ? 'True' : 'False'}`, { result: t });
        yield* this.execBody(t ? stmt.body : stmt.orelse, env);
        return;
      }
      case 'While': {
        this.emit('LOOP_START', stmt.line, `while ${exprToText(stmt.test)}`);
        while (true){
          this.checkBudget(stmt.line);
          if (this.currentFrame()) this.currentFrame().line = stmt.line;
          const t = truthy(yield* this.evalExpr(stmt.test, env));
          this.emit('LOOP_CHECK', stmt.line, `while ${exprToText(stmt.test)}  →  ${t ? 'True' : 'False'}`, { result: t });
          if (!t) break;
          if (yield* this.loopBody(stmt, env)) return;
        }
        yield* this.execBody(stmt.orelse, env);
        return;
      }
      case 'For': {
        const iterable = yield* this.evalExpr(stmt.iter, env);
        const n = iterable instanceof PyIter || iterable instanceof PyGenerator || iterable instanceof PyObject ? null : iterable === null || isNum(iterable) ? null : pyLen(iterable);
        const it = iterOf(iterable);
        if (iterable && iterable.id) this.rec.stat(iterable.id, 'iter');
        this.emit('LOOP_START', stmt.line, `for ${exprToText(stmt.target)} in ${exprToText(stmt.iter)}` + (n === null ? '' : `  (${n} items)`));
        // enumerate's first target is the position of the element being visited
        const posName = it.enumerates && stmt.target.type === 'TupleTarget' && stmt.target.items[0].type === 'Name' ? [stmt.target.items[0].id] : null;
        for (let idx = 0; ; idx++){
          this.checkBudget(stmt.line);
          if (this.currentFrame()) this.currentFrame().line = stmt.line;
          const r = it.next();
          if (r.done) break;
          yield* this.assignTo(stmt.target, r.value, env);
          if (it.src !== null && it.src !== undefined && it.pos >= 0) this.rec.visit(it.src, it.pos, posName);
          this.emit('LOOP_ITER', stmt.line, `${exprToText(stmt.target)} = ${shortVal(r.value)}  (iteration ${idx+1}${n === null ? '' : '/' + n})`, { iterVar: exprToText(stmt.target), iterIndex: idx });
          if (yield* this.loopBody(stmt, env)) return;
        }
        yield* this.execBody(stmt.orelse, env);
        return;
      }
      case 'Break': this.emit('BREAK', stmt.line, 'break'); throw new BreakSignal();
      case 'Continue': this.emit('CONTINUE', stmt.line, 'continue'); throw new ContinueSignal();
      case 'Return': {
        const val = stmt.value ? yield* this.evalExpr(stmt.value, env) : null;
        this.emit('RETURN', stmt.line, `return ${stmt.value ? shortVal(val) : ''}`, { returns: shortVal(val) });
        throw new ReturnSignal(val);
      }
      case 'FunctionDef': {
        let fn = yield* this.makeFunction(stmt, env);
        fn = yield* this.decorate(fn, stmt, env);
        env.set(stmt.name, fn);
        return;
      }
      case 'ClassDef': {
        const methods = new Map(), bases = [];
        for (const b of stmt.bases){
          const bv = yield* this.evalExpr(b, env);
          if (bv instanceof PyClass) bases.push(bv);
        }
        let klass = new PyClass(stmt.name, bases, methods);
        klass.statics = new Map();
        klass.isExc = bases.some(userClassIsExc);
        const body = new Env(env, 'block');
        body.vars = klass.statics;
        for (const s of stmt.body){
          if (s.type === 'FunctionDef'){
            let fn = yield* this.makeFunction(s, env);
            const f = fn; f.owner = klass;
            fn = yield* this.decorate(fn, s, body);
            methods.set(s.name, fn);
          } else if (s.type === 'Assign'){
            const v = yield* this.evalExpr(s.value, body);
            for (const t of s.targets) if (t.type === 'Name') klass.statics.set(t.id, v);
          } else if (s.type === 'ClassDef') yield* this.execStmt(s, body);
          else if (s.type !== 'Pass' && !(s.type === 'ExprStmt' && s.expr.type === 'Str'))
            throw new PyError('SyntaxError', `Statements inside a class body are limited to methods and assignments (line ${s.line+1})`);
        }
        klass = yield* this.decorate(klass, stmt, env);
        env.set(stmt.name, klass);
        this.classes.set(stmt.name, klass);
        return;
      }
      case 'Import': {
        for (const { name, as } of stmt.names) env.set(as || name.split('.')[0], getModule(as ? name : name.split('.')[0]));
        return;
      }
      case 'ImportFrom': {
        const m = getModule(stmt.module);
        const names = stmt.names === '*' ? Object.keys(m.attrs).map(name => ({ name })) : stmt.names;
        for (const { name, as } of names){
          if (m.open){ if (!env.has(name)) env.set(as || name, new NativeFunction(name, () => null)); continue; }
          if (!(name in m.attrs)) throw new PyError('ImportError', `cannot import name '${name}' from '${m.name}' (not supported by the visualizer)`);
          env.set(as || name, m.attrs[name]);
        }
        return;
      }
      case 'Global': case 'Nonlocal': {
        const f = env.funcScope(), k = stmt.type === 'Global' ? 'declaredGlobals' : 'declaredNonlocals';
        if (!f[k]) f[k] = new Set();
        for (const n of stmt.names) f[k].add(n);
        return;
      }
      case 'Del': {
        for (const t of stmt.targets){
          if (t.type === 'Subscript'){
            const obj = yield* this.evalExpr(t.obj, env);
            if (t.index.type === 'Slice'){
              const [a, b, st] = yield* this.sliceParts(t.index, env);
              const idx = new Set(sliceIndices(obj.items.length, a, b, st));
              obj.setItems(obj.items.filter((_, i) => !idx.has(i)));
            } else {
              const i = yield* this.evalIndex(t.index, env);
              if (obj instanceof PyList) obj.pop(toIndex(i));
              else if (obj instanceof PyDict) obj.delete(i);
              else if (obj instanceof PyObject && obj.klass.findMethod('__delitem__')) callMethod(obj, '__delitem__', [i]);
              else throw new PyError('TypeError', `'${pyType(obj)}' object doesn't support item deletion`);
            }
          } else if (t.type === 'Attribute'){
            const obj = yield* this.evalExpr(t.obj, env);
            if (!(obj instanceof PyObject) || !obj.attrs.delete(t.attr)) throw new PyError('AttributeError', t.attr);
          } else if (t.type === 'Name'){
            let e = env; while (e){ if (e.vars.has(t.id)){ e.vars.delete(t.id); break; } e = e.parent; }
            if (!e) throw new PyError('NameError', `name '${t.id}' is not defined`);
          }
        }
        this.emit('EXPR', stmt.line, `del ${stmt.targets.map(exprToText).join(', ')}`);
        return;
      }
      case 'Assert': {
        const v = yield* this.evalExpr(stmt.test, env);
        if (!truthy(v)){
          const msg = stmt.msg ? pyStr(yield* this.evalExpr(stmt.msg, env)) : '';
          throw new PyError('AssertionError', msg);
        }
        return;
      }
      case 'Raise': {
        if (!stmt.exc){
          if (this.handling) throw this.handling;
          throw new PyError('RuntimeError', 'No active exception to reraise');
        }
        let v = yield* this.evalExpr(stmt.exc, env);
        if (v instanceof PyClass) v = yield* this.call(v, [], {}, stmt.line);
        if (!(v instanceof PyObject) || !userClassIsExc(v.klass)) throw new PyError('TypeError', 'exceptions must derive from BaseException');
        if (!v.attrs.has('args')) v.attrs.set('args', new PyTuple([]));
        const err = new PyError(v.klass.name, pyStr(v));
        err.pyObj = v;
        throw err;
      }
      case 'Try': {
        let limitHit = false;
        try {
          let failed = null;
          const depth = this.callStack.length;
          try { yield* this.execBody(stmt.body, env); }
          catch (e){
            if (e instanceof RangeError && /call stack/i.test(e.message)) throw new LimitError('recursion', 'The recursion is too deep for the browser stack (recursion limit).');
            if (!(e instanceof PyError)) throw e;
            failed = e;
          }
          if (!failed) yield* this.execBody(stmt.orelse, env);
          else {
            this.callStack.length = depth;
            const obj = excObject(failed);
            let handler = null;
            for (const h of stmt.handlers){
              if (!h.exType){ handler = h; break; }
              const t = yield* this.evalExpr(h.exType, env);
              if ((t instanceof PyTuple ? t.values : [t]).some(k => k instanceof PyClass && obj.klass.isSubclassOf(k))){ handler = h; break; }
            }
            if (!handler) throw failed;
            this.emit('EXPR', handler.line, `except ${obj.klass.name}: ${failed.message}`);
            if (handler.exName) env.set(handler.exName, obj);
            const outer = this.handling; this.handling = failed;
            try { yield* this.execBody(handler.body, env); } finally { this.handling = outer; }
          }
        } catch (e){ limitHit = e instanceof LimitError; throw e; }
        finally { if (!limitHit) yield* this.execBody(stmt.finalbody, env); }
        return;
      }
      case 'With': {
        const open = [];
        for (const it of stmt.items){
          const v = yield* this.evalExpr(it.ctx, env);
          const has = v instanceof PyObject && v.klass.findMethod('__enter__');
          const bound = has ? yield* this.callFunction(v.klass.findMethod('__enter__'), [v], {}, stmt.line) : v;
          if (has) open.unshift(v);
          if (it.asName) yield* this.assignTo(it.asName, bound, env);
        }
        try { yield* this.execBody(stmt.body, env); }
        finally { for (const v of open) yield* this.callFunction(v.klass.findMethod('__exit__'), [v, null, null, null], {}, stmt.line); }
        return;
      }
      default:
        throw new PyError('SyntaxError', `Unsupported statement: ${stmt.type} on line ${stmt.line+1}`);
    }
  }

  *makeFunction(node, env){
    const fn = new PyFunction(node.name || '<lambda>', node.params, node.body, env);
    fn.isGenerator = !!node.isGenerator; fn.returns = node.returns; fn.line = node.line;
    fn.defaults = new Map(); // evaluated once, at definition time, as Python does
    for (const p of node.params) if (p.default) fn.defaults.set(p.name, yield* this.evalExpr(p.default, env));
    return fn;
  }
  *decorate(v, stmt, env){
    for (const d of (stmt.decorators || []).slice().reverse()){
      if (d.type === 'Attribute' && (d.attr === 'setter' || d.attr === 'deleter')){ // @x.setter
        const prev = env.vars.get(stmt.name) || (v.owner && v.owner.methods.get(stmt.name));
        if (prev && d.attr === 'setter') prev.setter = v;
        v = prev; continue;
      }
      const f = yield* this.evalExpr(d, env);
      v = yield* this.call(f, [v], {}, stmt.line);
    }
    return v;
  }

  *assignTo(target, val, env){
    if (target.type === 'Name'){ env.set(target.id, val); return; }
    if (target.type === 'TupleTarget' || target.type === 'Tuple' || target.type === 'List'){
      const items = target.items, vals = toArray(val);
      const starIdx = items.findIndex(it => it.type === 'Starred');
      if (starIdx === -1){
        if (vals.length < items.length) throw new PyError('ValueError', `not enough values to unpack (expected ${items.length}, got ${vals.length})`);
        if (vals.length > items.length) throw new PyError('ValueError', `too many values to unpack (expected ${items.length})`);
        for (let i=0;i<items.length;i++) yield* this.assignTo(items[i], vals[i], env);
      } else {
        const before = items.slice(0, starIdx), after = items.slice(starIdx+1);
        const restCount = vals.length - before.length - after.length;
        if (restCount < 0) throw new PyError('ValueError', `not enough values to unpack (expected at least ${before.length + after.length}, got ${vals.length})`);
        for (let i=0;i<before.length;i++) yield* this.assignTo(before[i], vals[i], env);
        yield* this.assignTo(items[starIdx].value, new PyList(vals.slice(before.length, before.length+restCount)), env);
        for (let i=0;i<after.length;i++) yield* this.assignTo(after[i], vals[before.length+restCount+i], env);
      }
      return;
    }
    if (target.type === 'Attribute'){
      const obj = yield* this.evalExpr(target.obj, env);
      this.setAttr(obj, target.attr, val);
      return;
    }
    if (target.type === 'Subscript'){
      const obj = yield* this.evalExpr(target.obj, env);
      if (target.index.type === 'Slice'){
        if (!(obj instanceof PyList)) throw new PyError('TypeError', `'${pyType(obj)}' object does not support slice assignment`);
        const [a, b, st] = yield* this.sliceParts(target.index, env);
        const vals = toArray(val);
        if (st === null || st === 1){
          const n = obj.items.length, lo = a === null ? 0 : normIdxClamp(a, n), hi = b === null ? n : normIdxClamp(b, n);
          // cells keep their identity where the lengths line up, so the view shows an update, not a rebuild
          const old = obj.items.slice(lo, Math.max(lo, hi));
          const fresh = vals.map((v, i) => ({ id: i < old.length ? old[i].id : nextId(), value: v }));
          const next = obj.items.slice(); next.splice(lo, Math.max(0, hi - lo), ...fresh);
          obj.setItems(next);
        } else {
          const idx = sliceIndices(obj.items.length, a, b, st);
          if (idx.length !== vals.length) throw new PyError('ValueError', `attempt to assign sequence of size ${vals.length} to extended slice of size ${idx.length}`);
          idx.forEach((i, k) => obj.set(i, vals[k]));
        }
        return;
      }
      const idx = yield* this.evalIndex(target.index, env);
      this.setItem(obj, idx, val, target);
      return;
    }
    throw new PyError('SyntaxError', `cannot assign to ${exprToText(target)}`);
  }

  setAttr(obj, attr, val){
    if (obj instanceof PyObject){
      const m = obj.klass.findMethod(attr);
      if (m && m.wrap === 'property'){
        if (!m.setter) throw new PyError('AttributeError', `can't set attribute '${attr}'`);
        callSync(this, m.setter, [obj, val]); return;
      }
      obj.attrs.set(attr, val); return;
    }
    if (obj instanceof PyClass){ if (!obj.statics) obj.statics = new Map(); obj.statics.set(attr, val); return; }
    if (obj instanceof PyFunction || obj instanceof CachedFunction){ (obj.fattrs = obj.fattrs || new Map()).set(attr, val); return; }
    throw new PyError('AttributeError', `'${pyType(obj)}' object has no attribute '${attr}'`);
  }
  indexNames(node){
    if (!node) return null;
    if (node._ix) return node._ix;
    const names = arithNames(node.index, []);
    for (const n of names.slice()) if (this.feeds.has(n)) names.push(...this.feeds.get(n));
    return node._ix = names;
  }
  getItem(obj, idx, node){
    if (obj instanceof PyList){
      if (obj.view) throw new PyError('TypeError', `'${obj.view}' object is not subscriptable`);
      const i = toIndex(idx), v = obj.get(i);
      this.rec.access(obj, obj.normIndex(i), 0, this.indexNames(node));
      return v;
    }
    if (typeof obj === 'string'){
      let i = idx; if (typeof i === 'boolean') i = +i;
      if (typeof i !== 'number' || !Number.isInteger(i)) throw new PyError('TypeError', `string indices must be integers, not '${pyType(idx)}'`);
      const n = obj.length; if (i<0) i+=n;
      if (i<0||i>=n) throw new PyError('IndexError', 'string index out of range');
      this.rec.access(obj, i, 0, this.indexNames(node));
      return obj[i];
    }
    if (obj instanceof PyDict){ if (!obj.has(hashable(idx)) && obj.isCounter) return 0; return obj.get(idx); }
    if (obj instanceof PyTuple){
      let i = toIndex(idx); if (i<0) i+=obj.values.length;
      if (i<0||i>=obj.values.length) throw new PyError('IndexError', 'tuple index out of range');
      return obj.values[i];
    }
    if (obj instanceof PyRange){
      let i = toIndex(idx); if (i<0) i+=obj.length;
      if (i<0||i>=obj.length) throw new PyError('IndexError', 'range object index out of range');
      return obj.at(i);
    }
    if (obj instanceof PyObject && obj.klass.findMethod('__getitem__')) return callMethod(obj, '__getitem__', [idx]);
    if (obj instanceof PyClass || obj instanceof NativeFunction) return obj; // list[int] in an annotation-like position
    throw new PyError('TypeError', `'${pyType(obj)}' object is not subscriptable`);
  }
  setItem(obj, idx, val, node){
    if (obj instanceof PyList){
      const i = toIndex(idx);
      obj.set(i, val);
      this.rec.access(obj, obj.normIndex(i), 1, this.indexNames(node));
    } else if (obj instanceof PyDict) obj.set(hashable(idx), val);
    else if (obj instanceof PyObject && obj.klass.findMethod('__setitem__')) callMethod(obj, '__setitem__', [idx, val]);
    else throw new PyError('TypeError', `'${pyType(obj)}' object does not support item assignment`);
  }
  *evalIndex(node, env){
    if (node.type !== 'TupleIndex') return yield* this.evalExpr(node, env);
    const vals = [];
    for (const it of node.items) vals.push(yield* this.evalExpr(it, env));
    return new PyTuple(vals);
  }
  *sliceParts(s, env){
    const one = function*(n){
      if (!n) return null;
      const v = yield* this.evalExpr(n, env);
      if (v === null) return null;
      if (!Number.isInteger(num(v)) || isFloat(v)) throw new PyError('TypeError', 'slice indices must be integers or None');
      return num(v);
    }.bind(this);
    return [yield* one(s.lower), yield* one(s.upper), yield* one(s.step)];
  }

  // ============ expression evaluation (generator) ============
  *evalExpr(node, env){
    switch(node.type){
      case 'Num': case 'Str': case 'Const': return node.value;
      case 'FString': {
        let out = '';
        for (const p of node.parts){
          if (p.type === 'str'){ out += p.value; continue; }
          const v = yield* this.evalExpr(p.node, env);
          const x = p.conv === 'r' ? pyStr(v, true) : p.conv === 's' ? pyStr(v) : v;
          out += p.fmt ? formatSpec(x, yield* this.evalExpr(p.fmt, env)) : pyStr(x);
        }
        return out;
      }
      case 'Name': {
        const f = env.funcScope();
        if (f && f.declaredGlobals && f.declaredGlobals.has(node.id) && this.globals.vars.has(node.id)) return this.globals.vars.get(node.id);
        if (env.has(node.id)) return env.get(node.id);
        if (Object.prototype.hasOwnProperty.call(BUILTINS, node.id)) return BUILTINS[node.id];
        if (Object.prototype.hasOwnProperty.call(EXC, node.id)) return EXC[node.id];
        if (Object.prototype.hasOwnProperty.call(PRELOADED, node.id)) return PRELOADED[node.id]();
        if (node.id === 'null') return null;
        if (node.id === 'true') return true;
        if (node.id === 'false') return false;
        throw new PyError('NameError', `name '${node.id}' is not defined`);
      }
      case 'Tuple': case 'List': case 'Set': {
        const vals = [];
        for (const it of node.items){
          if (it.type === 'Starred') vals.push(...toArray(yield* this.evalExpr(it.value, env)));
          else vals.push(yield* this.evalExpr(it, env));
        }
        return node.type === 'Tuple' ? new PyTuple(vals) : node.type === 'List' ? new PyList(vals) : new PySet(vals.map(hashable));
      }
      case 'Dict': {
        const d = new PyDict([]);
        for (let i=0;i<node.keys.length;i++){
          if (node.keys[i] === null){
            const spread = yield* this.evalExpr(node.values[i], env);
            if (spread instanceof PyDict) for (const [k,v] of spread.items()) d.set(k,v);
            continue;
          }
          const k = yield* this.evalExpr(node.keys[i], env);
          const v = yield* this.evalExpr(node.values[i], env);
          d.set(hashable(k), v);
        }
        return d;
      }
      case 'ListComp': case 'SetComp': {
        const out = [];
        const self = this;
        yield* this.runComprehension(node.generators, env, function*(scope){ out.push(yield* self.evalExpr(node.element, scope)); });
        return node.type === 'ListComp' ? new PyList(out) : new PySet(out.map(hashable));
      }
      case 'DictComp': {
        const d = new PyDict([]), self = this;
        yield* this.runComprehension(node.generators, env, function*(scope){
          const k = yield* self.evalExpr(node.key, scope);
          d.set(hashable(k), yield* self.evalExpr(node.value, scope));
        });
        return d;
      }
      case 'GeneratorExp': {
        const self = this;
        const g = this.runComprehension(node.generators, env, function*(scope){ yield { y: yield* self.evalExpr(node.element, scope) }; });
        return new PyIter('generator', () => { const r = g.next(); return r.done ? { done: true, value: null } : { done: false, value: r.value.y }; });
      }
      case 'BoolOp': {
        const l = yield* this.evalExpr(node.left, env);
        return (node.op === 'and' ? truthy(l) : !truthy(l)) ? yield* this.evalExpr(node.right, env) : l;
      }
      case 'UnaryOp': {
        const v = yield* this.evalExpr(node.operand, env);
        if (node.op === 'not') return !truthy(v);
        if (v instanceof PyObject && node.op === '-' && v.klass.findMethod('__neg__')) return callMethod(v, '__neg__', []);
        if (!isNum(v)) throw new PyError('TypeError', `bad operand type for unary ${node.op}: '${pyType(v)}'`);
        if (node.op === '+') return typeof v === 'boolean' ? num(v) : v;
        if (node.op === '-') return isFloat(v) ? mkFloat(-num(v)) : typeof num(v) === 'bigint' ? normInt(-v) : (0 - num(v));
        if (isFloat(v)) throw new PyError('TypeError', "bad operand type for unary ~: 'float'");
        return typeof num(v) === 'bigint' ? normInt(-v - 1n) : -num(v) - 1;
      }
      case 'Compare': {
        let left = yield* this.evalExpr(node.left, env);
        for (const c of node.ops){
          const right = yield* this.evalExpr(c.right, env);
          if (!compare(c.op, left, right)) return false;
          left = right;
        }
        return true;
      }
      case 'BinOp': {
        const l = yield* this.evalExpr(node.left, env);
        const r = yield* this.evalExpr(node.right, env);
        return binOp(node.op, l, r);
      }
      case 'IfExp': {
        const t = yield* this.evalExpr(node.test, env);
        return truthy(t) ? (yield* this.evalExpr(node.body, env)) : (yield* this.evalExpr(node.orelse, env));
      }
      case 'NamedExpr': {
        const v = yield* this.evalExpr(node.value, env);
        let e = env; while (e.kind === 'block' && e.parent) e = e.parent;
        e.set(node.target.id, v);
        return v;
      }
      case 'Yield': {
        const v = node.value ? yield* this.evalExpr(node.value, env) : null;
        this.emit('EXPR', node.line, `yield ${shortVal(v)}`);
        const sent = yield { y: v };
        return sent === undefined ? null : sent;
      }
      case 'YieldFrom': {
        const it = iterOf(yield* this.evalExpr(node.value, env));
        for (let r = it.next(); ; r = it.next()){ if (r.done) return r.value === undefined ? null : r.value; yield { y: r.value }; }
      }
      case 'Lambda': return yield* this.makeFunction({ name: '<lambda>', params: node.params, line: node.line, body: [{ type:'Return', value: node.body, line: node.line }] }, env);
      case 'Attribute': return this.getAttr(yield* this.evalExpr(node.obj, env), node.attr);
      case 'Subscript': {
        const obj = yield* this.evalExpr(node.obj, env);
        if (node.index.type === 'Slice'){
          const [a, b, st] = yield* this.sliceParts(node.index, env);
          if (st === 0) throw new PyError('ValueError', 'slice step cannot be zero');
          if (typeof obj === 'string') return st === null || st === 1 ? obj.slice(a === null ? 0 : normIdxClamp(a, obj.length), b === null ? obj.length : normIdxClamp(b, obj.length)) : sliceIndices(obj.length, a, b, st).map(i => obj[i]).join('');
          if (obj instanceof PyList) return new PyList(sliceIndices(obj.items.length, a, b, st).map(i => obj.items[i].value));
          if (obj instanceof PyTuple) return new PyTuple(sliceIndices(obj.values.length, a, b, st).map(i => obj.values[i]));
          if (obj instanceof PyRange) return new PyList(sliceIndices(obj.length, a, b, st).map(i => obj.at(i)));
          throw new PyError('TypeError', `'${pyType(obj)}' object is not subscriptable`);
        }
        return this.getItem(obj, yield* this.evalIndex(node.index, env), node);
      }
      case 'Call': return yield* this.evalCall(node, env);
      case 'Starred': throw new PyError('SyntaxError', `can't use a starred expression here (line ${node.line+1})`);
      default: throw new PyError('SyntaxError', `Unsupported expression: ${node.type}`);
    }
  }

  *runComprehension(generators, env, bodyFn){
    const self = this;
    function* rec(i, scope){
      if (i >= generators.length){ yield* bodyFn(scope); return; }
      const g = generators[i];
      const it = iterOf(yield* self.evalExpr(g.iter, scope));
      for (let r = it.next(); !r.done; r = it.next()){
        self.rec.tick();
        const inner = new Env(scope, 'block');
        for (const n of targetNames(g.target)) inner.vars.set(n, null); // comprehension variables are local to it
        yield* self.assignTo(g.target, r.value, inner);
        let ok = true;
        for (const cond of g.ifs) if (!truthy(yield* self.evalExpr(cond, inner))){ ok = false; break; }
        if (ok) yield* rec(i+1, inner);
      }
    }
    yield* rec(0, env);
  }

  getAttr(obj, attr){
    if (obj instanceof ModuleMarker){
      if (attr in obj.attrs) return obj.attrs[attr];
      throw new PyError('AttributeError', `module '${obj.name}' has no attribute '${attr}'` + (obj.name === 'math' ? '' : ' (not supported by the visualizer)'));
    }
    if (obj instanceof PyObject || obj instanceof SuperProxy){
      const self = obj instanceof SuperProxy ? obj.obj : obj;
      if (obj === self && obj.attrs.has(attr)) return obj.attrs.get(attr);
      const from = obj === self ? [obj.klass] : obj.klass.bases;
      for (const k of from){
        const m = k.findMethod(attr);
        if (m){
          if (m.wrap === 'property') return callSync(this, m, [self]);
          return m.wrap === 'static' ? m : m.wrap === 'class' ? m.bind(self.klass) : m.bind ? m.bind(self) : new BoundNative(m, self);
        }
        const o = k.findStatic(attr);
        if (o) return o.statics.get(attr);
      }
      if (attr === '__class__') return self.klass;
      if (attr === '__dict__') return new PyDict([...self.attrs]);
      if (obj === self && self.klass.findMethod('__getattr__')) return callMethod(self, '__getattr__', [attr]);
      throw new PyError('AttributeError', `'${self.klass.name}' object has no attribute '${attr}'`);
    }
    if (obj instanceof PyClass){
      const m = obj.findMethod(attr);
      if (m) return m.wrap === 'class' ? m.bind(obj) : m;
      const o = obj.findStatic(attr);
      if (o) return o.statics.get(attr);
      if (attr === '__name__') return obj.name;
      throw new PyError('AttributeError', `type object '${obj.name}' has no attribute '${attr}'`);
    }
    if (obj instanceof PyFunction || obj instanceof CachedFunction){
      if (attr === '__name__') return obj.name;
      if (obj.fattrs && obj.fattrs.has(attr)) return obj.fattrs.get(attr);
      if (attr === 'cache_clear') return new NativeFunction(attr, () => { obj.cache.clear(); return null; });
      throw new PyError('AttributeError', `'function' object has no attribute '${attr}'`);
    }
    if (obj instanceof NativeFunction){
      if (attr === '__name__') return obj.name;
      const st = STATIC_METHODS[obj.name + '.' + attr];
      if (st) return st;
      return new NativeFunction(attr, (a, kw, it, line) => drive(it.callBuiltinMethod(a[0], attr, a.slice(1), kw, line))); // str.lower, list.append ...
    }
    if (obj === null) throw new PyError('AttributeError', `'NoneType' object has no attribute '${attr}'`);
    if (attr === '__class__') return BUILTINS[pyType(obj)] || null;
    if (obj instanceof PyList && attr === 'maxlen') return obj.maxlen === undefined ? null : obj.maxlen;
    return new BoundBuiltin(obj, attr);
  }

  *evalCall(node, env){
    let selfObj = null, methodName = null, funcVal = null;
    const calleeIsAttr = node.func.type === 'Attribute';
    if (calleeIsAttr){
      selfObj = yield* this.evalExpr(node.func.obj, env);
      methodName = node.func.attr;
    } else if (node.func.type === 'Name' && node.func.id === 'super' && !env.has('super')){
      const f = this.currentFrame();
      if (!f || !f.fn || !f.fn.owner) throw new PyError('RuntimeError', 'super(): no arguments');
      return new SuperProxy(f.self, f.fn.owner);
    } else funcVal = yield* this.evalExpr(node.func, env);

    const args = [], kwargs = {};
    for (const a of node.args){
      if (a.type === 'Starred') args.push(...toArray(yield* this.evalExpr(a.value, env)));
      else args.push(yield* this.evalExpr(a, env));
    }
    for (const kw of node.kwargs){
      const v = yield* this.evalExpr(kw.value, env);
      if (kw.name === null){ for (const [k, x] of v.items()) kwargs[k] = x; } else kwargs[kw.name] = v;
    }
    if (calleeIsAttr && !(selfObj instanceof PyObject) && !(selfObj instanceof ModuleMarker)){
      const built = yield* this.callBuiltinMethod(selfObj, methodName, args, kwargs, node.line);
      if (built !== NOT_BUILTIN) return built;
    }
    if (calleeIsAttr) funcVal = this.getAttr(selfObj, methodName);
    if (funcVal instanceof BoundBuiltin) throw new PyError('AttributeError', `'${pyType(selfObj)}' object has no attribute '${methodName}'`);
    // A list handed to a function that uses it as a tree / linked list becomes one, in the caller too.
    const target = funcVal instanceof CachedFunction ? funcVal.fn : funcVal;
    if (target instanceof PyFunction && args.some(a => a instanceof PyList && !a.roleHint)){
      const off = funcVal.selfBound ? 1 : 0;
      for (let i = 0; i < args.length; i++){
        if (!(args[i] instanceof PyList) || !target.params[i + off] || target.params[i + off].star) continue;
        const use = nodeUse(target, i + off);
        if (!use || !nodeListable(args[i])) continue;
        args[i] = use === 'tree' ? buildTree(args[i], this.nodeClass('TreeNode', TREE_NODE_CLASS)) : buildList(args[i].values, this.nodeClass('ListNode', LIST_NODE_CLASS));
        if (node.args[i].type === 'Name') env.set(node.args[i].id, args[i]);
      }
    }
    return yield* this.call(funcVal, args, kwargs, node.line, calleeIsAttr && selfObj instanceof PyObject ? `${selfObj.klass.name}.${methodName}` : undefined);
  }

  *call(f, args, kwargs, line, name){
    if (f instanceof PyFunction) return yield* this.callFunction(f, f.selfBound ? [f.selfBound, ...args] : args, kwargs, line, name);
    if (f instanceof NativeFunction) return f.fn(args, kwargs, this, line);
    if (f instanceof PyClass){
      const inst = new PyObject(f);
      const init = f.findMethod('__init__');
      if (init) yield* this.callFunction(init, [inst, ...args], kwargs, line, `${f.name}.__init__`);
      else if (args.length) throw new PyError('TypeError', `${f.name}() takes no arguments`);
      return inst;
    }
    if (f instanceof CachedFunction){
      const a = f.selfBound ? [f.selfBound, ...args] : args;
      const key = a.map(x => keyStr(hashable(x))).join('\u0001') + Object.keys(kwargs).map(k => '\u0002' + k + keyStr(kwargs[k])).join('');
      if (f.cache.has(key)){
        const v = f.cache.get(key);
        this.emit('EXPR', line, `${f.name}(${args.map(shortVal).join(', ')}) → ${shortVal(v)}  (cached)`);
        return v;
      }
      const v = yield* this.callFunction(f.fn, a, kwargs, line, name);
      f.cache.set(key, v);
      return v;
    }
    if (f instanceof BoundNative) return f.m.fn([f.self, ...args], kwargs, this, line);
    if (f instanceof BoundBuiltin){
      const r = yield* this.callBuiltinMethod(f.obj, f.name, args, kwargs, line);
      if (r !== NOT_BUILTIN) return r;
      throw new PyError('AttributeError', `'${pyType(f.obj)}' object has no attribute '${f.name}'`);
    }
    if (f instanceof PyObject && f.klass.findMethod('__call__')) return yield* this.callFunction(f.klass.findMethod('__call__'), [f, ...args], kwargs, line);
    throw new PyError('TypeError', `'${pyType(f)}' object is not callable`);
  }

  *callFunction(fn, args, kwargs, callLine, displayName){
    if (!(fn instanceof PyFunction)) return yield* this.call(fn.bind ? fn.bind(args[0]) : fn, fn.bind ? args.slice(1) : args, kwargs, callLine, displayName);
    const fnEnv = new Env(fn.closureEnv, 'function');
    const name = displayName || (fn.owner ? `${fn.owner.name}.${fn.name}` : fn.name);
    bindParams(fn, args, kwargs, fnEnv, name);
    if (fn.isGenerator) return new PyGenerator(this, fn, fnEnv, name, fn.line);
    const lambda = fn.name === '<lambda>';
    this.pushFrame({ name, line: fn.body.length ? fn.body[0].line : callLine, env: fnEnv, uid: nextId(), fn, self: args[0] });
    if (lambda) this.mute++; // a lambda is one expression: its value shows up at the call site
    const depth = this.callStack.length;
    try {
      this.emit('CALL', callLine, `${name}(${(fn.owner && args.length && fn.wrap !== 'static' ? args.slice(1) : args).map(shortVal).join(', ')})`, { callName: name });
      yield* this.execBody(fn.body, fnEnv);
      this.emit('RETURN', this.rec.lastLine === null ? callLine : this.rec.lastLine, `${name} returns None (implicit)`, { returns: 'None' });
      return null;
    } catch (e){
      if (e instanceof ReturnSignal) return e.value;
      this.noteError(e);
      throw e;
    } finally {
      if (lambda) this.mute--;
      this.callStack.length = depth - 1;
    }
  }

  *callBuiltinMethod(self, name, args, kwargs, line){
    if (self instanceof PyList) return yield* this.listMethod(self, name, args, kwargs, line);
    if (self instanceof PyDict){
      const at = { containerId: self.id };
      switch(name){
        case 'get': return self.has(hashable(args[0])) ? self.entry(args[0]).value : (args.length>1 ? args[1] : kwargs.default !== undefined ? kwargs.default : null);
        case 'keys': return view(self.keys(), 'dict_keys');
        case 'values': return view(self.values(), 'dict_values');
        case 'items': return view(self.items().map(([k,v])=>new PyTuple([k,v])), 'dict_items');
        case 'pop': {
          if (self.has(args[0])){ const v = self.entry(args[0]).value; self.delete(args[0]); this.emit('POP', line, `pop(${shortVal(args[0])}) → ${shortVal(v)}`, at); return v; }
          if (args.length>1) return args[1];
          throw keyError(args[0]);
        }
        case 'popitem': {
          if (!self.size) throw new PyError('KeyError', 'popitem(): dictionary is empty');
          const e = kwargs.last === false || args[0] === false ? self.entries[0] : self.entries[self.entries.length - 1];
          self.delete(e.key); this.emit('POP', line, `popitem() → ${shortVal(e.key)}`, at); return new PyTuple([e.key, e.value]);
        }
        case 'move_to_end': {
          const e = self.entry(args[0]); if (!e) throw keyError(args[0]);
          self.entries.splice(self.entries.indexOf(e), 1);
          if (kwargs.last === false || args[1] === false) self.entries.unshift(e); else self.entries.push(e);
          self.ver++; this.emit('SORT', line, `move_to_end(${shortVal(args[0])})`, at); return null;
        }
        case 'setdefault': {
          if (!self.has(hashable(args[0]))) { self.set(args[0], args.length>1?args[1]:null); this.emit('PUSH', line, `setdefault(${shortVal(args[0])})`, at); }
          return self.entry(args[0]).value;
        }
        case 'update': case 'subtract': {
          const other = args[0], sign = name === 'subtract' ? -1 : 1;
          if (self.isCounter){
            const add = (k, n) => self.set(k, binOp('+', self.has(k) ? self.entry(k).value : 0, sign * n));
            if (other instanceof PyDict) for (const [k,v] of other.items()) add(k, v); else for (const k of toArray(other)) add(k, 1);
          } else if (other instanceof PyDict) for (const [k,v] of other.items()) self.set(k,v);
          else if (other !== undefined) for (const p of toArray(other)){ const [k, v] = toArray(p); self.set(hashable(k), v); }
          for (const k in kwargs) self.set(k, kwargs[k]);
          this.emit('PUSH', line, `${name}(...)`, at);
          return null;
        }
        case 'copy': return self.clone();
        case 'clear': self.clear(); this.emit('POP', line, 'clear()', at); return null;
        case 'most_common': if (self.isCounter){
          const e = self.entries.slice().sort((a, b) => num(b.value) - num(a.value));
          return new PyList((args.length && args[0] !== null ? e.slice(0, args[0]) : e).map(x => new PyTuple([x.key, x.value])));
        } break;
        case 'elements': if (self.isCounter) return new PyList(self.entries.flatMap(e => Array(Math.max(0, e.value)).fill(e.key))); break;
        case 'total': if (self.isCounter) return self.values().reduce((a, b) => a + b, 0); break;
      }
      return NOT_BUILTIN;
    }
    if (self instanceof PySet){
      const at = { containerId: self.id };
      const others = () => args.flatMap(toArray);
      const inAll = v => args.every(o => pyContains(o instanceof PySet || o instanceof PyDict ? o : new PySet(toArray(o)), v));
      switch(name){
        case 'add': self.add(hashable(args[0])); this.emit('PUSH', line, `add(${shortVal(args[0])})`, at); return null;
        case 'discard': self.discard(args[0]); this.emit('POP', line, `discard(${shortVal(args[0])})`, at); return null;
        case 'remove': if (!self.discard(args[0])) throw keyError(args[0]); this.emit('POP', line, `remove(${shortVal(args[0])})`, at); return null;
        case 'pop': { if(self.items.length===0) throw new PyError('KeyError','pop from an empty set'); const v = self.items[0].value; self.discard(v); this.emit('POP', line, `pop() → ${shortVal(v)}`, at); return v; }
        case 'union': return new PySet([...self.values, ...others()]);
        case 'intersection': return new PySet(self.values.filter(inAll));
        case 'difference': { const o = new PySet(others()); return new PySet(self.values.filter(v => !o.has(v))); }
        case 'symmetric_difference': return binOp('^', self, new PySet(others()));
        case 'update': for (const v of others()) self.add(hashable(v)); this.emit('PUSH', line, 'update(...)', at); return null;
        case 'difference_update': for (const v of others()) self.discard(v); this.emit('POP', line, 'difference_update(...)', at); return null;
        case 'intersection_update': for (const v of self.values) if (!inAll(v)) self.discard(v); this.emit('POP', line, 'intersection_update(...)', at); return null;
        case 'issubset': return self.values.every(inAll);
        case 'issuperset': return others().every(v => self.has(v));
        case 'isdisjoint': return !others().some(v => self.has(v));
        case 'copy': return self.clone();
        case 'clear': self.clear(); this.emit('POP', line, 'clear()', at); return null;
      }
      return NOT_BUILTIN;
    }
    if (typeof self === 'string') return strMethod(self, name, args, kwargs);
    if (self instanceof PyTuple || self instanceof PyRange){
      const vs = toArray(self);
      if (name === 'index'){ const i = vs.findIndex(v => pyEquals(v, args[0])); if (i < 0) throw new PyError('ValueError', 'tuple.index(x): x not in tuple'); return i; }
      if (name === 'count') return vs.filter(v => pyEquals(v, args[0])).length;
      return NOT_BUILTIN;
    }
    if (isNum(self)){
      const b = () => { const n = BigInt(num(self)); return (n < 0n ? -n : n).toString(2); };
      if (name === 'bit_length') return num(self) == 0 ? 0 : b().length;
      if (name === 'bit_count') return b().replace(/0/g, '').length;
      if (name === 'is_integer') return Number.isInteger(num(self));
      return NOT_BUILTIN;
    }
    if (self instanceof PyGenerator){
      if (name === '__next__' || name === 'send'){ const r = self.next(args[0]); if (r.done) throw new PyError('StopIteration', ''); return r.value; }
      if (name === 'close'){ self.done = true; return null; }
    }
    return NOT_BUILTIN;
  }

  *listMethod(self, name, args, kwargs, line){
    const at = { containerId: self.id }, stat = k => this.rec.stat(self.id, k);
    const trim = front => { while (self.maxlen !== undefined && self.maxlen !== null && self.items.length > self.maxlen) self.pop(front ? 0 : undefined); };
    if (self.sorted && (name === 'add' || name === 'update')){
      for (const v of name === 'add' ? [args[0]] : toArray(args[0])) self.insert(bisect(self.values, v, true), v);
      this.emit('PUSH', line, `${name}(${shortVal(args[0])})`, at); return null;
    }
    if (self.view) return NOT_BUILTIN;
    switch(name){
      case 'append': stat('pushBack'); self.push(args[0]); trim(true); this.emit('PUSH', line, `append(${shortVal(args[0])})`, at); return null;
      case 'appendleft': stat('pushFront'); self.insert(0, args[0]); trim(false); this.emit('PUSH', line, `appendleft(${shortVal(args[0])})`, at); return null;
      case 'pop': {
        const i = args.length ? toIndex(args[0]) : -1, front = args.length && self.items.length > 1 && self.normIndex(i) === 0;
        const v = self.pop(args.length ? i : undefined);
        stat(front ? 'popFront' : i === -1 ? 'popBack' : 'popMid');
        this.emit('POP', line, `pop(${args.length ? i : ''}) → ${shortVal(v)}`, at);
        return v;
      }
      case 'popleft': {
        const v = self.pop(0); stat('popFront');
        this.emit('POP', line, `popleft() → ${shortVal(v)}`, at);
        return v;
      }
      case 'insert': { const i = toIndex(args[0]); stat(i === 0 ? 'pushFront' : 'pushMid'); self.insert(i, args[1]); this.emit('PUSH', line, `insert(${i}, ${shortVal(args[1])})`, at); return null; }
      case 'remove': self.removeValue(args[0], pyEquals); stat('popMid'); this.emit('POP', line, `remove(${shortVal(args[0])})`, at); return null;
      case 'discard': if (!self.sorted) return NOT_BUILTIN; { const i = self.values.findIndex(v => pyEquals(v, args[0])); if (i >= 0) self.pop(i); this.emit('POP', line, `discard(${shortVal(args[0])})`, at); return null; }
      case 'bisect_left': case 'bisect_right': case 'bisect': if (!self.sorted) return NOT_BUILTIN; return bisect(self.values, args[0], name !== 'bisect_left');
      case 'extend': for (const v of toArray(args[0])) self.push(v); trim(true); stat('pushBack'); this.emit('PUSH', line, `extend(${shortVal(args[0])})`, at); return null;
      case 'extendleft': for (const v of toArray(args[0])) self.insert(0, v); trim(false); stat('pushFront'); this.emit('PUSH', line, `extendleft(${shortVal(args[0])})`, at); return null;
      case 'rotate': { const n = self.items.length, k = n ? (((args.length ? args[0] : 1) % n) + n) % n : 0; self.setItems([...self.items.slice(n - k), ...self.items.slice(0, n - k)]); this.emit('SORT', line, `rotate(${args.length ? args[0] : 1})`, at); return null; }
      case 'index': { const from = args.length > 1 ? normIdxClamp(args[1], self.items.length) : 0; const i = self.items.findIndex((it, j)=> j >= from && pyEquals(it.value,args[0])); if(i===-1) throw new PyError('ValueError', `${shortVal(args[0])} is not in list`); return i; }
      case 'count': return self.items.filter(it=>pyEquals(it.value,args[0])).length;
      case 'sort': self.setItems(sortBy(this, self.items, it => it.value, kwargs, line)); stat('sort'); this.emit('SORT', line, `sort()`, at); return null;
      case 'reverse': self.setItems(self.items.slice().reverse()); this.emit('SORT', line, `reverse()`, at); return null;
      case 'copy': return self.clone();
      case 'clear': self.setItems([]); this.emit('POP', line, 'clear()', at); return null;
    }
    return NOT_BUILTIN;
  }
}

const NOT_BUILTIN = Symbol('not-builtin');
class BoundNative { constructor(m, self){ this.m = m; this.self = self; } }

function drive(gen){ let r = gen.next(); while (!r.done) r = gen.next(); return r.value; }
// Call user code from inside a builtin (sort keys, __lt__, ...). These calls are
// part of a single visible step, so they record nothing themselves.
function callSync(interp, fn, args, line){
  interp.mute++;
  const last = interp.rec.lastLine;
  try { return drive(interp.call(fn, args, {}, line === undefined ? interp.rec.lastLine : line)); }
  finally { interp.mute--; interp.rec.lastLine = last; }
}
function hiddenValue(v){ return v instanceof PyFunction || v instanceof CachedFunction || v instanceof PyClass || v instanceof NativeFunction || v instanceof ModuleMarker || v instanceof BoundNative; }
function primView(v){
  if (v === undefined) return null;
  if (typeof v === 'number') return Number.isInteger(v) ? v : { __lit: formatNum(v), t: 'float', n: v };
  if (typeof v === 'bigint') return { __lit: String(v), t: 'int' };
  if (v instanceof PyFloat) return { __lit: formatNum(v), t: 'float', n: v.v };
  if (v instanceof PyFunction || v instanceof CachedFunction || v instanceof NativeFunction || v instanceof BoundBuiltin || v instanceof BoundNative) return { __func: v.name || 'method' };
  return { __lit: pyStr(v), t: 'other' };
}
function view(vals, name){ const l = new PyList(vals); l.view = name; return l; }
function targetNames(t){ return t.type === 'Name' ? [t.id] : t.items ? t.items.flatMap(targetNames) : t.type === 'Starred' ? targetNames(t.value) : []; }
// A LeetCode-style node list: flat, plain values or null.
function nodeListable(l){ return l.items.every(it => it.value === null || isNum(it.value) || typeof it.value === 'string'); }

function bindParams(fn, args, kwargs, env, name){
  const params = fn.params, used = new Set();
  let ai = 0;
  const missing = [];
  for (const p of params){
    if (p.star === '*'){ env.setLocal(p.name, new PyTuple(args.slice(ai))); ai = args.length; continue; }
    if (p.star === '**'){
      const d = new PyDict([]);
      for (const k in kwargs) if (!used.has(k) && !params.some(q => q.name === k && !q.star)) { d.set(k, kwargs[k]); used.add(k); }
      env.setLocal(p.name, d); continue;
    }
    if (ai < args.length){
      if (Object.prototype.hasOwnProperty.call(kwargs, p.name)) throw new PyError('TypeError', `${name}() got multiple values for argument '${p.name}'`);
      env.setLocal(p.name, args[ai++]);
    } else if (Object.prototype.hasOwnProperty.call(kwargs, p.name)){ env.setLocal(p.name, kwargs[p.name]); used.add(p.name); }
    else if (fn.defaults && fn.defaults.has(p.name)) env.setLocal(p.name, fn.defaults.get(p.name));
    else missing.push(p.name);
  }
  if (missing.length) throw new PyError('TypeError', `${name}() missing ${missing.length} required positional argument${missing.length > 1 ? 's' : ''}: ${missing.map(m => `'${m}'`).join(' and ')}`);
  if (ai < args.length) throw new PyError('TypeError', `${name}() takes ${params.length} positional argument${params.length === 1 ? '' : 's'} but ${args.length} were given`);
  for (const k in kwargs) if (!used.has(k)) throw new PyError('TypeError', `${name}() got an unexpected keyword argument '${k}'`);
}

/* ---------- iteration ---------- */
function indexIter(src, len, at){
  const it = new PyIter('iterator', self => { self.pos++; return self.pos < len() ? { done: false, value: at(self.pos) } : (self.pos = -1, self._next = () => ({ done: true }), { done: true }); }, src);
  return it;
}
function iterOf(v){
  if (v instanceof PyIter || v instanceof PyGenerator) return v;
  if (v instanceof PyList) return indexIter(v.view ? null : v, () => v.items.length, i => v.items[i].value); // live: sees appends made by the loop body
  if (typeof v === 'string') return indexIter(v, () => v.length, i => v[i]);
  if (v instanceof PyTuple) return indexIter(null, () => v.values.length, i => v.values[i]);
  if (v instanceof PyRange) return indexIter(null, () => v.length, i => v.at(i));
  if (v instanceof PyDict || v instanceof PySet){
    const n = v.size, list = v instanceof PyDict ? v.entries : v.items, kind = v instanceof PyDict ? 'dictionary' : 'Set';
    const snap = list.slice();
    return indexIter(null, () => { if (v.size !== n) throw new PyError('RuntimeError', `${kind} changed size during iteration`); return n; }, i => v instanceof PyDict ? snap[i].key : snap[i].value);
  }
  if (v instanceof PyObject){
    if (v.klass.findMethod('__iter__')){
      const o = callMethod(v, '__iter__', []);
      if (!(o instanceof PyObject)) return iterOf(o);
      return new PyIter('iterator', () => {
        try { return { done: false, value: callMethod(o, '__next__', []) }; }
        catch (e){ if (e instanceof PyError && e.pyType === 'StopIteration') return { done: true }; throw e; }
      });
    }
    if (v.klass.findMethod('__getitem__')){
      let i = 0;
      return new PyIter('iterator', () => { try { return { done: false, value: callMethod(v, '__getitem__', [i++]) }; } catch (e){ if (e instanceof PyError && e.pyType === 'IndexError') return { done: true }; throw e; } });
    }
  }
  throw new PyError('TypeError', `'${pyType(v)}' object is not iterable`);
}
function toArray(v){
  if (v instanceof PyList) return v.values;
  if (v instanceof PyTuple) return v.values.slice();
  if (v instanceof PySet) return v.values;
  if (v instanceof PyDict) return v.keys();
  const it = iterOf(v), out = [];
  for (let r = it.next(); !r.done; r = it.next()){ out.push(r.value); if (CUR && (out.length & 1023) === 0) CUR.rec.tick(); }
  return out;
}

/* ---------- comparison, arithmetic ---------- */
function pyCompareLT(a, b){
  if (isNum(a) && isNum(b)) return num(a) < num(b);
  if (typeof a === 'string' && typeof b === 'string') return a < b;
  const av = a instanceof PyList ? a.values : a instanceof PyTuple ? a.values : null, bv = b instanceof PyList ? b.values : b instanceof PyTuple ? b.values : null;
  if (av && bv && (a instanceof PyList) === (b instanceof PyList)){
    const n = Math.min(av.length, bv.length);
    for (let i=0;i<n;i++) if (!pyEquals(av[i], bv[i])) return pyCompareLT(av[i], bv[i]);
    return av.length < bv.length;
  }
  if (a instanceof PySet && b instanceof PySet) return a.size < b.size && a.values.every(v => b.has(v));
  if (a instanceof PyObject && a.klass.findMethod('__lt__')) return truthy(callMethod(a, '__lt__', [b]));
  if (b instanceof PyObject && b.klass.findMethod('__gt__')) return truthy(callMethod(b, '__gt__', [a]));
  throw new PyError('TypeError', `'<' not supported between instances of '${pyType(a)}' and '${pyType(b)}'`);
}
function pyCompareKey(a,b){ return pyCompareLT(a,b) ? -1 : (pyCompareLT(b,a) ? 1 : 0); }
function isNaNv(v){ return typeof v === 'number' && v !== v; }
function compare(op, l, r){
  switch(op){
    case '==': return pyEquals(l, r);
    case '!=': return l instanceof PyObject && l.klass.findMethod('__ne__') ? truthy(callMethod(l, '__ne__', [r])) : !pyEquals(l, r);
    case 'in': return pyContains(r, l);
    case 'not in': return !pyContains(r, l);
    case 'is': return isSame(l, r);
    case 'is not': return !isSame(l, r);
  }
  if (isNaNv(l) || isNaNv(r)) return false;
  const dunder = { '<':'__lt__', '>':'__gt__', '<=':'__le__', '>=':'__ge__' }[op];
  if (l instanceof PyObject && l.klass.findMethod(dunder)) return truthy(callMethod(l, dunder, [r]));
  try {
    if (op === '<') return pyCompareLT(l, r);
    if (op === '>') return pyCompareLT(r, l);
    if (l instanceof PySet && r instanceof PySet) return op === '<=' ? l.values.every(v => r.has(v)) : r.values.every(v => l.has(v));
    return op === '<=' ? !pyCompareLT(r, l) : !pyCompareLT(l, r);
  } catch (e){
    if (e instanceof PyError && e.pyType === 'TypeError') e.message = `'${op}' not supported between instances of '${pyType(l)}' and '${pyType(r)}'`;
    throw e;
  }
}
function isSame(a, b){
  if (a === b) return true;
  if (a instanceof PyFloat && b instanceof PyFloat) return a.v === b.v;
  return a === undefined && b === null || a === null && b === undefined;
}

const DUNDER = { '+':'add', '-':'sub', '*':'mul', '/':'truediv', '//':'floordiv', '%':'mod', '**':'pow', '&':'and', '|':'or', '^':'xor', '<<':'lshift', '>>':'rshift', '@':'matmul' };
function badOperands(op, l, r){ return new PyError('TypeError', `unsupported operand type(s) for ${op}: '${pyType(l)}' and '${pyType(r)}'`); }
function augOp(op, l, r){
  if (l instanceof PyList && !l.view && op === '+'){ for (const v of toArray(r)) l.push(v); return l; } // in place: aliases see it
  if (l instanceof PyList && op === '*'){ l.setItems(new PyList([].concat(...Array(Math.max(0, r)).fill(l.values))).items); return l; }
  if (l instanceof PySet && r instanceof PySet){
    if (op === '|'){ for (const v of r.values) l.add(v); return l; }
    if (op === '-'){ for (const v of r.values) l.discard(v); return l; }
    if (op === '&'){ for (const v of l.values) if (!r.has(v)) l.discard(v); return l; }
  }
  if (l instanceof PyObject && l.klass.findMethod(`__i${DUNDER[op]}__`)) return callMethod(l, `__i${DUNDER[op]}__`, [r]);
  return binOp(op, l, r);
}
function binOp(op, l, r){
  if (isNum(l) && isNum(r)) return arith(op, l, r);
  if (l instanceof PyObject && l.klass.findMethod(`__${DUNDER[op]}__`)) return callMethod(l, `__${DUNDER[op]}__`, [r]);
  if (r instanceof PyObject && r.klass.findMethod(`__r${DUNDER[op]}__`)) return callMethod(r, `__r${DUNDER[op]}__`, [l]);
  if (op === '+'){
    if (typeof l === 'string' && typeof r === 'string') return l + r;
    if (typeof l === 'string') throw new PyError('TypeError', `can only concatenate str (not "${pyType(r)}") to str`);
    if (l instanceof PyList && r instanceof PyList) return new PyList([...l.values, ...r.values]);
    if (l instanceof PyTuple && r instanceof PyTuple) return new PyTuple([...l.values, ...r.values]);
  }
  if (op === '*'){
    const rep = (s, n) => {
      n = Math.max(0, num(n));
      const len = pyLen(s) * n;
      if (len > 5e6) throw new LimitError('memory', `A sequence of ${len} elements is over the memory limit.`);
      if (typeof s === 'string') return s.repeat(n);
      const out = [], vs = s.values; for (let i=0;i<n;i++) for (const v of vs) out.push(v);
      return s instanceof PyList ? new PyList(out) : new PyTuple(out);
    };
    const seq = v => typeof v === 'string' || v instanceof PyList || v instanceof PyTuple, int = v => isNum(v) && !isFloat(v);
    if (seq(l) && int(r)) return rep(l, r);
    if (seq(r) && int(l)) return rep(r, l);
  }
  if (op === '%' && typeof l === 'string') return pyPercentFormat(l, r);
  if (l instanceof PyDict && r instanceof PyDict){
    if (l.isCounter && '+-&|'.includes(op)){
      const out = mkCounter(), g = (d, k) => d.has(k) ? num(d.entry(k).value) : 0;
      for (const k of new PySet([...l.keys(), ...r.keys()]).values){
        const a = g(l, k), b = g(r, k), v = op === '+' ? a + b : op === '-' ? a - b : op === '&' ? Math.min(a, b) : Math.max(a, b);
        if (v > 0) out.set(k, v);
      }
      return out;
    }
    if (op === '|'){ const d = l.clone(); for (const [k, v] of r.items()) d.set(k, v); return d; }
  }
  const asSet = v => v instanceof PySet ? v : v instanceof PyList && v.view && v.view !== 'dict_values' ? new PySet(v.values) : null;
  const ls = asSet(l), rs = asSet(r);
  if (ls && rs){
    if (op === '-') return new PySet(ls.values.filter(v=>!rs.has(v)));
    if (op === '&') return new PySet(ls.values.filter(v=>rs.has(v)));
    if (op === '|') return new PySet([...ls.values, ...rs.values]);
    if (op === '^') return new PySet([...ls.values.filter(v=>!rs.has(v)), ...rs.values.filter(v=>!ls.has(v))]);
  }
  throw badOperands(op, l, r);
}
function arith(op, l, r){
  const a = num(l), b = num(r);
  if (isFloat(l) || isFloat(r) || op === '/'){
    const x = Number(a), y = Number(b);
    switch(op){
      case '+': return mkFloat(x + y);
      case '-': return mkFloat(x - y);
      case '*': return mkFloat(x * y);
      case '/': if (y === 0) throw new PyError('ZeroDivisionError', isFloat(l) || isFloat(r) ? 'float division by zero' : 'division by zero'); return mkFloat(x / y);
      case '//': if (y === 0) throw new PyError('ZeroDivisionError', 'float floor division by zero'); return mkFloat(Math.floor(x / y));
      case '%': { if (y === 0) throw new PyError('ZeroDivisionError', 'float modulo'); let m = x % y; if (m !== 0 && (m < 0) !== (y < 0)) m += y; return mkFloat(m); }
      case '**': if (x === 0 && y < 0) throw new PyError('ZeroDivisionError', '0.0 cannot be raised to a negative power'); return mkFloat(Math.pow(x, y));
    }
    throw badOperands(op, l, r);
  }
  const small = typeof a === 'number' && typeof b === 'number';
  switch(op){
    case '+': case '-': case '*': {
      if (small){ const v = op === '+' ? a + b : op === '-' ? a - b : a * b; if (Number.isSafeInteger(v)) return v === 0 ? 0 : v; }
      const x = BigInt(a), y = BigInt(b);
      return normInt(op === '+' ? x + y : op === '-' ? x - y : x * y);
    }
    case '//': case '%': {
      if (b == 0) throw new PyError('ZeroDivisionError', op === '%' ? 'integer modulo by zero' : 'integer division or modulo by zero');
      if (small){ let m = a % b; if (m !== 0 && (m < 0) !== (b < 0)) m += b; m = m === 0 ? 0 : m; const q = (a - m) / b; return op === '%' ? m : q === 0 ? 0 : Math.round(q); }
      const x = BigInt(a), y = BigInt(b); let m = x % y; if (m !== 0n && (m < 0n) !== (y < 0n)) m += y;
      return normInt(op === '%' ? m : (x - m) / y);
    }
    case '**': {
      if (b < 0){ if (a == 0) throw new PyError('ZeroDivisionError', '0.0 cannot be raised to a negative power'); return mkFloat(Math.pow(Number(a), Number(b))); }
      const v = Math.pow(Number(a), Number(b)); if (Number.isSafeInteger(v)) return v;
      if (Number(b) * Math.log2(Math.abs(Number(a)) + 1) > 200000) throw new LimitError('memory', 'This power is too large to compute here (memory limit).');
      return normInt(BigInt(a) ** BigInt(b));
    }
    case '&': case '|': case '^': {
      const f = (x, y) => op === '&' ? x & y : op === '|' ? x | y : x ^ y;
      const v = small && (a | 0) === a && (b | 0) === b ? f(a, b) : normInt(f(BigInt(a), BigInt(b)));
      return typeof l === 'boolean' && typeof r === 'boolean' ? !!v : v;
    }
    case '<<': if (b < 0) throw new PyError('ValueError', 'negative shift count'); if (b > 200000) throw new LimitError('memory', 'This shift is too large to compute here (memory limit).'); return normInt(BigInt(a) << BigInt(b));
    case '>>': if (b < 0) throw new PyError('ValueError', 'negative shift count'); return normInt(BigInt(a) >> BigInt(b));
  }
  throw badOperands(op, l, r);
}

/* ---------- formatting ---------- */
function pyPercentFormat(fmt, args){
  const list = args instanceof PyTuple ? args.values : [args];
  let i = 0;
  return fmt.replace(/%(-?0?\d*)(\.\d+)?([sdifrxoeg%])/g, (m, w, p, c) => {
    if (c === '%') return '%';
    if (i >= list.length) throw new PyError('TypeError', 'not enough arguments for format string');
    const v = list[i++];
    if (c === 's' || c === 'r'){ const s = pyStr(v, c === 'r'); const n = Math.abs(parseInt(w || '0', 10)); return w.startsWith('-') ? s.padEnd(n) : s.padStart(n); }
    const left = w.startsWith('-');
    return formatSpec(c === 'd' || c === 'i' ? truncInt(v) : v, (left ? '<' + w.slice(1) : w) + (p || '') + (c === 'i' ? 'd' : c));
  });
}
function truncInt(v){ return isFloat(v) ? Math.trunc(num(v)) : num(v); }
function formatSpec(v, spec){
  if (spec === '') return pyStr(v);
  const m = /^(?:(.)?([<>^=]))?([+\- ])?(#)?(0)?(\d+)?([,_])?(?:\.(\d+))?([bcdeEfFgGnosxX%])?$/s.exec(spec);
  if (!m) throw new PyError('ValueError', `Invalid format specifier '${spec}'`);
  let [, fill, align, sign, alt, zero, width, sep, prec, type] = m;
  let s, isN = isNum(v) && typeof v !== 'boolean' || (typeof v === 'boolean' && type);
  if (isN){
    let x = num(v), neg = x < 0 || Object.is(x, -0);
    if (typeof x === 'bigint'){ s = String(neg ? -x : x); }
    const ab = typeof x === 'bigint' ? (neg ? -x : x) : Math.abs(x);
    if (type === 'b' || type === 'o' || type === 'x' || type === 'X'){ if (isFloat(v)) throw new PyError('ValueError', `Unknown format code '${type}' for object of type 'float'`); s = ab.toString({ b: 2, o: 8, x: 16, X: 16 }[type]); if (type === 'X') s = s.toUpperCase(); if (alt) s = '0' + type + s; }
    else if (type === 'c') return String.fromCharCode(x);
    else if (type === '%') s = toFixed(Number(ab) * 100, prec === undefined ? 6 : +prec) + '%';
    else if (type === 'f' || type === 'F') s = toFixed(Number(ab), prec === undefined ? 6 : +prec);
    else if (type === 'e' || type === 'E'){ s = Number(ab).toExponential(prec === undefined ? 6 : +prec).replace(/e([+-])(\d)$/, 'e$10$2'); if (type === 'E') s = s.toUpperCase(); }
    else if (type === 'g' || (prec !== undefined && isFloat(v))){ const P = Math.max(1, prec === undefined ? 6 : +prec); const e = ab === 0 ? 0 : Math.floor(Math.log10(Number(ab))); s = e < -4 || e >= P ? Number(ab).toExponential(P - 1).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2') : String(+Number(ab).toPrecision(P)); }
    else if (type === 'd' && isFloat(v)) throw new PyError('ValueError', "Unknown format code 'd' for object of type 'float'");
    else s = formatNum(isFloat(v) ? mkFloat(ab) : ab);
    if (sep) s = s.replace(/^\d+/, d => d.replace(/\B(?=(\d{3})+(?!\d))/g, sep));
    const sg = neg ? '-' : sign === '+' ? '+' : sign === ' ' ? ' ' : '';
    if (zero && !align){ const w = +(width || 0); return sg + s.padStart(w - sg.length, '0'); }
    if (align === '=') return sg + s.padStart(+(width || 0) - sg.length, fill || ' ');
    s = sg + s;
  } else {
    if (type && type !== 's') throw new PyError('ValueError', `Unknown format code '${type}' for object of type '${pyType(v)}'`);
    s = pyStr(v); if (prec !== undefined) s = s.slice(0, +prec);
  }
  const w = +(width || 0), pad = w - s.length, f = fill || ' ';
  if (pad <= 0) return s;
  const a = align || (isN ? '>' : '<');
  return a === '<' ? s + f.repeat(pad) : a === '>' ? f.repeat(pad) + s : f.repeat(pad >> 1) + s + f.repeat(pad - (pad >> 1));
}
function toFixed(x, d){ // correctly rounded (half-even on the exact binary value), unlike a scaled Math.round
  return x >= 1e21 ? BigInt(x).toString() + (d ? '.' + '0'.repeat(d) : '') : fixedExact(x, d);
}
function fixedExact(x, d){
  let e = 0, m = x; while (!Number.isInteger(m) && e < 1100){ m *= 2; e++; }
  let n = BigInt(m) * 10n ** BigInt(d), den = 1n << BigInt(e), q = n / den, rem = (n % den) * 2n;
  if (rem > den || (rem === den && (q & 1n))) q++;
  const s = q.toString().padStart(d + 1, '0');
  return d ? s.slice(0, -d) + '.' + s.slice(-d) : s;
}

/* ---------- strings and slices ---------- */
function sliceIndices(n, a, b, st){
  st = st === null || st === undefined ? 1 : st;
  if (st === 0) throw new PyError('ValueError', 'slice step cannot be zero');
  const clamp = (i, lo, hi) => { if (i < 0) i += n; return i < lo ? lo : i > hi ? hi : i; };
  const from = st > 0 ? (a === null ? 0 : clamp(a, 0, n)) : (a === null ? n - 1 : clamp(a, -1, n - 1));
  const to = st > 0 ? (b === null ? n : clamp(b, 0, n)) : (b === null ? -1 : clamp(b, -1, n - 1));
  const out = [];
  for (let i = from; st > 0 ? i < to : i > to; i += st) out.push(i);
  return out;
}
function normIdxClamp(i, n){ if (i<0) i+=n; if(i<0) i=0; if(i>n) i=n; return i; }
function stripChars(s, chars, left, right){
  let a=0,b=s.length;
  const hit = c => chars === null ? /\s/.test(c) : chars.includes(c);
  if (left) while(a<b && hit(s[a])) a++;
  if (right) while(b>a && hit(s[b-1])) b--;
  return s.slice(a,b);
}
function strMethod(self, name, args, kwargs){
  const opt = i => args.length > i && args[i] !== null ? args[i] : null;
  const from = i => normIdxClamp(args.length > i ? args[i] : 0, self.length);
  const window = () => self.slice(from(1), args.length > 2 ? normIdxClamp(args[2], self.length) : undefined);
  const affix = test => (args[0] instanceof PyTuple ? args[0].values : [args[0]]).some(test);
  switch(name){
    case 'split': case 'rsplit': {
      const sep = opt(0) === null ? (kwargs.sep === undefined ? null : kwargs.sep) : args[0], max = args.length > 1 ? args[1] : kwargs.maxsplit === undefined ? -1 : kwargs.maxsplit;
      if (sep === '') throw new PyError('ValueError', 'empty separator');
      let parts = sep === null ? self.trim().split(/\s+/).filter(x => x.length) : self.split(sep);
      if (max >= 0 && parts.length > max + 1){
        if (sep === null){ let rest = self.trimStart(); parts = []; while (parts.length < max){ const m = /^(\S+)\s+/.exec(rest); if (!m) break; parts.push(m[1]); rest = rest.slice(m[0].length); } if (rest) parts.push(rest); }
        else parts = name === 'split' ? [...parts.slice(0, max), parts.slice(max).join(sep)] : [parts.slice(0, parts.length - max).join(sep), ...parts.slice(parts.length - max)];
      }
      return new PyList(parts);
    }
    case 'splitlines': { const p = self.split(/\r?\n/); if (p[p.length-1] === '') p.pop(); return new PyList(p); }
    case 'join': return toArray(args[0]).map((x, i) => { if (typeof x !== 'string') throw new PyError('TypeError', `sequence item ${i}: expected str instance, ${pyType(x)} found`); return x; }).join(self);
    case 'strip': return stripChars(self, opt(0), true, true);
    case 'lstrip': return stripChars(self, opt(0), true, false);
    case 'rstrip': return stripChars(self, opt(0), false, true);
    case 'removeprefix': return args[0] && self.startsWith(args[0]) ? self.slice(args[0].length) : self;
    case 'removesuffix': return args[0] && self.endsWith(args[0]) ? self.slice(0, -args[0].length) : self;
    case 'lower': case 'casefold': return self.toLowerCase();
    case 'upper': return self.toUpperCase();
    case 'replace': { if (args.length < 3 || args[2] < 0) return self.split(args[0]).join(args[1]); let s = self, out = ''; for (let k = 0; k < args[2]; k++){ const i = s.indexOf(args[0]); if (i < 0) break; out += s.slice(0, i) + args[1]; s = s.slice(i + args[0].length); } return out + s; }
    case 'find': case 'index': { const i = window().indexOf(args[0]); if (i < 0 && name === 'index') throw new PyError('ValueError','substring not found'); return i < 0 ? -1 : i + from(1); }
    case 'rfind': case 'rindex': { const i = window().lastIndexOf(args[0]); if (i < 0 && name === 'rindex') throw new PyError('ValueError','substring not found'); return i < 0 ? -1 : i + from(1); }
    case 'startswith': return affix(x => self.startsWith(x, from(1)));
    case 'endswith': return affix(x => self.endsWith(x));
    case 'isdigit': case 'isnumeric': case 'isdecimal': return /^\d+$/.test(self);
    case 'isalpha': return /^\p{L}+$/u.test(self);
    case 'isalnum': return /^[\p{L}\p{N}]+$/u.test(self);
    case 'isupper': return self === self.toUpperCase() && self !== self.toLowerCase();
    case 'islower': return self === self.toLowerCase() && self !== self.toUpperCase();
    case 'isspace': return /^\s+$/.test(self);
    case 'isidentifier': return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(self);
    case 'count': { const w = window(); if (args[0] === '') return w.length + 1; return w.split(args[0]).length - 1; }
    case 'format': { let i=0; return self.replace(/\{\{|\}\}|\{([^{}:]*)(?::([^{}]*))?\}/g, (m, k, spec)=>{ if (m === '{{') return '{'; if (m === '}}') return '}'; const v = k === '' ? args[i++] : /^\d+$/.test(k) ? args[+k] : kwargs[k]; if (v === undefined) throw new PyError('IndexError', 'Replacement index out of range for positional args tuple'); return formatSpec(v, spec || ''); }); }
    case 'capitalize': return self.length? self[0].toUpperCase()+self.slice(1).toLowerCase(): self;
    case 'title': return self.replace(/[A-Za-z]+/g, t=>t[0].toUpperCase()+t.slice(1).toLowerCase());
    case 'swapcase': return self.split('').map(c=>c===c.toUpperCase()?c.toLowerCase():c.toUpperCase()).join('');
    case 'zfill': { const sg = /^[+-]/.test(self) ? self[0] : ''; return sg + self.slice(sg.length).padStart(args[0] - sg.length, '0'); }
    case 'ljust': return self.padEnd(args[0], args[1] || ' ');
    case 'rjust': return self.padStart(args[0], args[1] || ' ');
    case 'center': { const p = Math.max(0, args[0] - self.length), l = (p >> 1) + (p & args[0] & 1); return (args[1] || ' ').repeat(l) + self + (args[1] || ' ').repeat(p - l); }
    case 'partition': { const i = self.indexOf(args[0]); return new PyTuple(i < 0 ? [self, '', ''] : [self.slice(0, i), args[0], self.slice(i + args[0].length)]); }
    case 'rpartition': { const i = self.lastIndexOf(args[0]); return new PyTuple(i < 0 ? ['', '', self] : [self.slice(0, i), args[0], self.slice(i + args[0].length)]); }
    case 'translate': return self.split('').map(c => { const k = c.charCodeAt(0); if (!args[0].has(k)) return c; const v = args[0].entry(k).value; return v === null ? '' : typeof v === 'number' ? String.fromCharCode(v) : v; }).join('');
    case 'encode': return new PyList(self.split('').map(c => c.charCodeAt(0)));
  }
  return NOT_BUILTIN;
}
const STATIC_METHODS = {
  'str.maketrans': new NativeFunction('maketrans', a => { const d = new PyDict(); if (a[0] instanceof PyDict) for (const [k, v] of a[0].items()) d.set(typeof k === 'string' ? k.charCodeAt(0) : k, v); else { for (let i = 0; i < a[0].length; i++) d.set(a[0].charCodeAt(i), a[1].charCodeAt(i)); if (a[2]) for (const c of a[2]) d.set(c.charCodeAt(0), null); } return d; }),
  'dict.fromkeys': new NativeFunction('fromkeys', a => { const d = new PyDict(); for (const k of toArray(a[0])) d.set(hashable(k), a.length > 1 ? a[1] : null); return d; }),
};

function shortVal(v){
  const s = pyStr(v, true);
  return s.length > 60 ? s.slice(0,57)+'...' : s;
}
function exprToText(node){
  if (!node) return '';
  switch(node.type){
    case 'Name': return node.id;
    case 'Num': return formatNum(node.value);
    case 'Str': return strRepr(node.value);
    case 'FString': return "f'" + node.parts.map(p => p.type === 'str' ? p.value : '{' + exprToText(p.node) + '}').join('') + "'";
    case 'Const': return node.value===true?'True':node.value===false?'False':'None';
    case 'Attribute': return exprToText(node.obj)+'.'+node.attr;
    case 'Subscript': return exprToText(node.obj)+'['+exprToText(node.index)+']';
    case 'TupleIndex': return node.items.map(exprToText).join(', ');
    case 'Slice': return exprToText(node.lower)+':'+exprToText(node.upper)+(node.step?':'+exprToText(node.step):'');
    case 'Call': return exprToText(node.func)+'('+node.args.map(exprToText).concat(node.kwargs.map(k => (k.name === null ? '**' : k.name + '=') + exprToText(k.value))).join(', ')+')';
    case 'BinOp': return paren(node.left)+' '+node.op+' '+paren(node.right);
    case 'BoolOp': return exprToText(node.left)+' '+node.op+' '+exprToText(node.right);
    case 'UnaryOp': return node.op+(node.op === 'not' ? ' ' : '')+paren(node.operand);
    case 'Compare': return exprToText(node.left)+node.ops.map(o=>' '+o.op+' '+exprToText(o.right)).join('');
    case 'Tuple': return '('+node.items.map(exprToText).join(', ')+')';
    case 'TupleTarget': return node.items.map(exprToText).join(', ');
    case 'List': return '['+node.items.map(exprToText).join(', ')+']';
    case 'Set': return '{'+node.items.map(exprToText).join(', ')+'}';
    case 'Dict': return '{'+node.values.map((v, i) => node.keys[i] ? exprToText(node.keys[i])+': '+exprToText(v) : '**'+exprToText(v)).join(', ')+'}';
    case 'IfExp': return exprToText(node.body)+' if '+exprToText(node.test)+' else '+exprToText(node.orelse);
    case 'NamedExpr': return '('+exprToText(node.target)+' := '+exprToText(node.value)+')';
    case 'Lambda': return 'lambda '+node.params.map(p=>p.name).join(', ')+': '+exprToText(node.body);
    case 'Starred': return '*'+exprToText(node.value);
    case 'Yield': return 'yield '+exprToText(node.value);
    case 'ListComp': case 'SetComp': case 'GeneratorExp': case 'DictComp': {
      const body = node.type === 'DictComp' ? exprToText(node.key)+': '+exprToText(node.value) : exprToText(node.element);
      const s = body + node.generators.map(g => ` for ${exprToText(g.target)} in ${exprToText(g.iter)}` + g.ifs.map(c => ' if '+exprToText(c)).join('')).join('');
      return node.type === 'ListComp' ? '['+s+']' : node.type === 'GeneratorExp' ? '('+s+')' : '{'+s+'}';
    }
    default: return '…';
  }
}
function paren(n){ return n.type === 'BinOp' || n.type === 'BoolOp' || n.type === 'Compare' || n.type === 'IfExp' ? '('+exprToText(n)+')' : exprToText(n); }
function describeExprStmt(node, val){
  if (node.type === 'Call' && node.func.type === 'Name' && node.func.id === 'print') return `print(${node.args.map(exprToText).join(', ')})`;
  return exprToText(node) + (val === null || val === undefined ? '' : `  →  ${shortVal(val)}`);
}

/* ---------- sorting, heaps, bisect ---------- */
function sortBy(interp, arr, val, kwargs, line){
  const keyFn = kwargs.key, reverse = kwargs.reverse !== undefined && truthy(kwargs.reverse);
  let dec = arr.map(x => ({ x, k: keyFn && keyFn !== null ? callSync(interp, keyFn, [val(x)], line) : val(x) }));
  if (reverse) dec.reverse(); // stable in both directions, like CPython
  dec.sort((a, b) => pyCompareKey(a.k, b.k));
  if (reverse) dec.reverse();
  return dec.map(d => d.x);
}
function bisect(vals, x, right, lo = 0, hi = vals.length){
  while (lo < hi){ const m = (lo + hi) >> 1; if (right ? !pyCompareLT(x, vals[m]) : pyCompareLT(vals[m], x)) lo = m + 1; else hi = m; }
  return lo;
}
// CPython's heap algorithms, so the array layout matches step for step.
function siftDown(h, start, pos){
  const a = h.items, it = a[pos];
  while (pos > start){ const p = (pos - 1) >> 1; if (!pyCompareLT(it.value, a[p].value)) break; a[pos] = a[p]; pos = p; }
  a[pos] = it;
}
function siftUp(h, pos){
  const a = h.items, end = a.length, start = pos, it = a[pos];
  let c = 2 * pos + 1;
  while (c < end){ const r = c + 1; if (r < end && !pyCompareLT(a[c].value, a[r].value)) c = r; a[pos] = a[c]; pos = c; c = 2 * pos + 1; }
  a[pos] = it; siftDown(h, start, pos);
}
function heapPush(h, v){ h.push(v); siftDown(h, 0, h.items.length - 1); h.ver++; }
function heapPop(h){
  const last = h.pop();
  if (!h.items.length) return last;
  const top = h.items[0].value;
  h.items[0] = { id: nextId(), value: last }; siftUp(h, 0); h.ver++;
  return top;
}
const asHeap = h => { if (!(h instanceof PyList)) throw new PyError('TypeError', `heap argument must be a list, not ${pyType(h)}`); h.roleHint = 'heap'; h.ver++; return h; };
const HEAP = {
  heappush: (a, k, it, line) => { heapPush(asHeap(a[0]), a[1]); it.emit('PUSH', line, `heappush(${shortVal(a[1])})`, { containerId: a[0].id }); return null; },
  heappop: (a, k, it, line) => { if (a[0] instanceof PyList && !a[0].length) throw new PyError('IndexError', 'index out of range'); const v = heapPop(asHeap(a[0])); it.emit('POP', line, `heappop() → ${shortVal(v)}`, { containerId: a[0].id }); return v; },
  heapify: (a, k, it, line) => { const h = asHeap(a[0]); h.setItems(h.items.slice()); for (let i = (h.items.length >> 1) - 1; i >= 0; i--) siftUp(h, i); it.emit('SORT', line, 'heapify()', { containerId: h.id }); return null; },
  heappushpop: (a, k, it, line) => { const h = asHeap(a[0]); let v = a[1]; if (h.length && pyCompareLT(h.items[0].value, v)){ v = h.items[0].value; h.items[0] = { id: nextId(), value: a[1] }; siftUp(h, 0); h.ver++; } it.emit('SORT', line, `heappushpop(${shortVal(a[1])}) → ${shortVal(v)}`, { containerId: h.id }); return v; },
  heapreplace: (a, k, it, line) => { const h = asHeap(a[0]); if (!h.length) throw new PyError('IndexError', 'index out of range'); const v = h.items[0].value; h.items[0] = { id: nextId(), value: a[1] }; siftUp(h, 0); h.ver++; it.emit('SORT', line, `heapreplace(${shortVal(a[1])}) → ${shortVal(v)}`, { containerId: h.id }); return v; },
  nlargest: (a, k, it, line) => new PyList(sortBy(it, toArray(a[1]), x => x, { key: k.key || a[2], reverse: true }, line).slice(0, a[0])),
  nsmallest: (a, k, it, line) => new PyList(sortBy(it, toArray(a[1]), x => x, { key: k.key || a[2] }, line).slice(0, a[0])),
};

/* ---------- builtins ---------- */
function mkCounter(vals){ const d = new PyDict([]); d.isCounter = true; for (const v of vals || []) d.set(hashable(v), (d.has(v) ? d.entry(v).value : 0) + 1); return d; }
function lazy(name, src, next){ return new PyIter(name, next, src); }
function minMax(name, sign){
  return (a, kwargs, interp, line) => {
    const vals = a.length===1 ? toArray(a[0]) : a;
    if (vals.length===0){ if (kwargs.default !== undefined) return kwargs.default; throw new PyError('ValueError', `${name}() iterable argument is empty`); }
    const keyFn = kwargs.key && kwargs.key !== null ? kwargs.key : null, key = v => keyFn ? callSync(interp, keyFn, [v], line) : v;
    let best = vals[0], bk = key(best);
    for (let i=1;i<vals.length;i++){ const k = key(vals[i]); if (sign < 0 ? pyCompareLT(k,bk) : pyCompareLT(bk,k)){ best=vals[i]; bk=k; } }
    return best;
  };
}
function toInt(a){
  if (!a.length) return 0;
  const v = a[0];
  if (typeof v === 'string'){
    const base = a.length > 1 ? num(a[1]) : 10, s = v.trim().replace(/_/g, '').toLowerCase(), neg = s[0] === '-';
    let d = s.replace(/^[+-]/, '');
    if (base === 16) d = d.replace(/^0x/, ''); else if (base === 2) d = d.replace(/^0b/, ''); else if (base === 8) d = d.replace(/^0o/, '');
    const digits = '0123456789abcdefghijklmnopqrstuvwxyz'.slice(0, base);
    if (!d || [...d].some(c => !digits.includes(c))) throw new PyError('ValueError', `invalid literal for int() with base ${base}: ${strRepr(v)}`);
    let n = 0n; for (const c of d) n = n * BigInt(base) + BigInt(digits.indexOf(c));
    return normInt(neg ? -n : n);
  }
  if (!isNum(v)) throw new PyError('TypeError', `int() argument must be a string, a bytes-like object or a real number, not '${pyType(v)}'`);
  const n = num(v);
  if (typeof n === 'bigint') return n;
  if (Number.isNaN(n)) throw new PyError('ValueError', 'cannot convert float NaN to integer');
  if (!isFinite(n)) throw new PyError('OverflowError', 'cannot convert float infinity to integer');
  const t = Math.trunc(n);
  return Number.isSafeInteger(t) ? (t === 0 ? 0 : t) : BigInt(t);
}
function toFloat(a){
  if (!a.length) return mkFloat(0);
  if (typeof a[0] === 'string'){
    const s = a[0].trim().toLowerCase().replace(/_/g, '');
    if (/^[+-]?(inf|infinity)$/.test(s)) return s[0] === '-' ? -Infinity : Infinity;
    if (s === 'nan') return NaN;
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(s)) throw new PyError('ValueError', `could not convert string to float: ${strRepr(a[0])}`);
    return mkFloat(parseFloat(s));
  }
  if (!isNum(a[0])) throw new PyError('TypeError', `float() argument must be a string or a real number, not '${pyType(a[0])}'`);
  return mkFloat(Number(num(a[0])));
}
function factoryOf(f, interp){ return () => f instanceof NativeFunction ? f.fn([], {}, interp) : callSync(interp, f, []); }
function isInstance(v, t){
  if (t instanceof PyTuple) return t.values.some(x => isInstance(v, x));
  if (t instanceof PyClass) return v instanceof PyObject && v.klass.isSubclassOf(t);
  if (t instanceof NativeFunction){
    const ty = pyType(v), sup = { bool: ['bool','int'], Counter: ['Counter','dict'], defaultdict: ['defaultdict','dict'] }[ty] || [ty];
    return t.name === 'object' || sup.includes(t.name);
  }
  throw new PyError('TypeError', 'isinstance() arg 2 must be a type, a tuple of types, or a union');
}

const RAW_BUILTINS = {
  len: (a) => pyLen(a[0]),
  range: (a) => {
    const n = a.map(v => { if (!isNum(v) || isFloat(v)) throw new PyError('TypeError', `'${pyType(v)}' object cannot be interpreted as an integer`); return num(v); });
    if (n[2] === 0) throw new PyError('ValueError', 'range() arg 3 must not be zero');
    return n.length === 1 ? new PyRange(0, n[0], 1) : new PyRange(n[0], n[1], n.length > 2 ? n[2] : 1);
  },
  enumerate: (a, k) => {
    let i = a.length > 1 ? a[1] : k.start !== undefined ? k.start : 0;
    const zero = i === 0, inner = iterOf(a[0]);
    const it = lazy('enumerate', inner.src, self => { const r = inner.next(); self.pos = inner.pos; return r.done ? r : { done: false, value: new PyTuple([i++, r.value]) }; });
    it.enumerates = zero;
    return it;
  },
  zip: (a) => { const its = a.map(iterOf); return lazy('zip', null, () => { if (!its.length) return { done: true }; const vals = []; for (const it of its){ const r = it.next(); if (r.done) return { done: true }; vals.push(r.value); } return { done: false, value: new PyTuple(vals) }; }); },
  map: (a, kwargs, interp, line) => { const its = a.slice(1).map(iterOf); return lazy('map', null, () => { const vals = []; for (const it of its){ const r = it.next(); if (r.done) return { done: true }; vals.push(r.value); } return { done: false, value: callSync(interp, a[0], vals, line) }; }); },
  filter: (a, kwargs, interp, line) => { const it = iterOf(a[1]); return lazy('filter', null, () => { for (;;){ const r = it.next(); if (r.done) return r; if (truthy(a[0] === null ? r.value : callSync(interp, a[0], [r.value], line))) return r; } }); },
  reversed: (a) => {
    const v = a[0];
    if (v instanceof PyObject && v.klass.findMethod('__reversed__')) return callMethod(v, '__reversed__', []);
    const vals = toArray(v); let i = vals.length;
    return lazy('reversed', v instanceof PyList || typeof v === 'string' ? v : null, self => { self.pos = --i; return i < 0 ? { done: true } : { done: false, value: vals[i] }; });
  },
  iter: (a) => iterOf(a[0]),
  next: (a) => {
    if (a[0] instanceof PyObject) return callMethod(a[0], '__next__', []);
    if (!(a[0] instanceof PyIter || a[0] instanceof PyGenerator)) throw new PyError('TypeError', `'${pyType(a[0])}' object is not an iterator`);
    const r = a[0].next(); if (!r.done) return r.value; if (a.length > 1) return a[1]; throw new PyError('StopIteration', '');
  },
  sorted: (a, kwargs, interp, line) => new PyList(sortBy(interp, toArray(a[0]), v => v, kwargs, line)),
  min: minMax('min', -1), max: minMax('max', 1),
  abs: (a) => { const n = num(a[0]); if (!isNum(a[0])) throw new PyError('TypeError', `bad operand type for abs(): '${pyType(a[0])}'`); return n < 0 || Object.is(n, -0) ? (isFloat(a[0]) ? mkFloat(-n) : normInt(-BigInt(n))) : isFloat(a[0]) ? a[0] : n; },
  sum: (a, k) => toArray(a[0]).reduce((x,y)=>binOp('+', x, y), a.length>1 ? a[1] : k.start !== undefined ? k.start : 0),
  any: (a) => { const it = iterOf(a[0]); for (let r = it.next(); !r.done; r = it.next()) if (truthy(r.value)) return true; return false; },
  all: (a) => { const it = iterOf(a[0]); for (let r = it.next(); !r.done; r = it.next()) if (!truthy(r.value)) return false; return true; },
  round: (a) => {
    const v = num(a[0]), d = a.length > 1 && a[1] !== null ? num(a[1]) : null;
    if (typeof v === 'bigint' || (!isFloat(a[0]) && (d === null || d >= 0))) return v;
    if (d === null) return toInt([mkFloat(Number(fixedExact(Math.abs(v), 0)) * Math.sign(v))]);
    if (d < 0){ const p = 10 ** -d, q = v / p, f = Math.floor(q), t = q - f; const n = (t > 0.5 || (t === 0.5 && f % 2)) ? f + 1 : f; return isFloat(a[0]) ? mkFloat(n * p) : n * p; }
    return mkFloat(Number(fixedExact(Math.abs(v), d)) * (v < 0 ? -1 : 1));
  },
  list: (a) => new PyList(a.length ? toArray(a[0]) : []),
  dict: (a, k) => { const d = new PyDict([]); if (a.length){ if (a[0] instanceof PyDict) for (const [x, y] of a[0].items()) d.set(x, y); else for (const v of toArray(a[0])) { const [x, y] = toArray(v); d.set(hashable(x), y); } } for (const n in k) d.set(n, k[n]); return d; },
  set: (a) => new PySet(a.length ? toArray(a[0]).map(hashable) : []),
  frozenset: (a) => { const s = new PySet(a.length ? toArray(a[0]).map(hashable) : []); s.frozen = true; return s; },
  tuple: (a) => new PyTuple(a.length ? toArray(a[0]) : []),
  str: (a) => a.length? pyStr(a[0]) : '',
  repr: (a) => pyStr(a[0], true),
  format: (a) => formatSpec(a[0], a[1] || ''),
  int: (a, k) => toInt(k.base !== undefined ? [a[0], k.base] : a),
  float: toFloat,
  bool: (a) => a.length? truthy(a[0]) : false,
  ord: (a) => { if (typeof a[0] !== 'string' || a[0].length !== 1) throw new PyError('TypeError', `ord() expected a character, but string of length ${pyLen(a[0])} found`); return a[0].charCodeAt(0); },
  chr: (a) => String.fromCodePoint(num(a[0])),
  bin: (a) => { const n = BigInt(num(a[0])); return (n < 0n ? '-0b' : '0b') + (n < 0n ? -n : n).toString(2); },
  hex: (a) => { const n = BigInt(num(a[0])); return (n < 0n ? '-0x' : '0x') + (n < 0n ? -n : n).toString(16); },
  oct: (a) => { const n = BigInt(num(a[0])); return (n < 0n ? '-0o' : '0o') + (n < 0n ? -n : n).toString(8); },
  print: (a, kwargs, interp) => {
    const sep = kwargs.sep!==undefined && kwargs.sep !== null ?kwargs.sep:' ';
    const end = kwargs.end!==undefined && kwargs.end !== null ?kwargs.end:'\n';
    interp.rec.out += a.map(v=>pyStr(v)).join(sep) + end;
    if (interp.rec.out.length > 200000) throw new LimitError('output', 'The program printed more than 200000 characters (output limit).');
    return null;
  },
  input: () => { throw new PyError('EOFError', 'input() is not available here. Put the value in the input box instead.'); },
  isinstance: (a) => isInstance(a[0], a[1]),
  issubclass: (a) => a[0] instanceof PyClass && a[0].isSubclassOf(a[1]),
  type: (a) => a[0] instanceof PyObject ? a[0].klass : BUILTINS[pyType(a[0])] || new NativeFunction(pyType(a[0]), () => null),
  callable: (a) => a[0] instanceof PyFunction || a[0] instanceof CachedFunction || a[0] instanceof NativeFunction || a[0] instanceof PyClass || a[0] instanceof BoundBuiltin || (a[0] instanceof PyObject && !!a[0].klass.findMethod('__call__')),
  hasattr: (a, k, interp) => { try { return !(interp.getAttr(a[0], a[1]) instanceof BoundBuiltin); } catch (e){ if (e instanceof PyError && e.pyType === 'AttributeError') return false; throw e; } },
  getattr: (a, k, interp) => { try { return interp.getAttr(a[0], a[1]); } catch (e){ if (e instanceof PyError && e.pyType === 'AttributeError' && a.length > 2) return a[2]; throw e; } },
  setattr: (a, k, interp) => { interp.setAttr(a[0], a[1], a[2]); return null; },
  id: (a) => a[0] && a[0].id !== undefined ? a[0].id : 0,
  divmod: (a) => new PyTuple([arith('//', a[0], a[1]), arith('%', a[0], a[1])]),
  pow: (a) => {
    if (a.length < 3 || a[2] === null) return binOp('**', a[0], a[1]);
    let b = BigInt(num(a[0])), e = BigInt(num(a[1])); const m = BigInt(num(a[2])); let r = 1n; b = ((b % m) + m) % m;
    if (e < 0n){ let [x, y, u, v] = [b, m, 1n, 0n]; while (y){ const q = x / y; [x, y] = [y, x - q * y]; [u, v] = [v, u - q * v]; } if (x !== 1n) throw new PyError('ValueError', 'base is not invertible for the given modulus'); b = ((u % m) + m) % m; e = -e; }
    while (e > 0n){ if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; }
    return normInt(r % m);
  },
  hash: (a) => { if (isNum(a[0]) && !isFloat(a[0])) return num(a[0]); const s = keyStr(hashable(a[0])); let h=0; for(let i=0;i<s.length;i++){h=(h*31+s.charCodeAt(i))|0;} return h; },
  object: () => new PyObject(OBJECT_CLASS),
  staticmethod: (a) => { a[0].wrap = 'static'; return a[0]; },
  classmethod: (a) => { a[0].wrap = 'class'; return a[0]; },
  property: (a) => { a[0].wrap = 'property'; return a[0]; },
  deque: (a, k) => { const d = new PyList(a.length ? toArray(a[0]) : [], 'queue'); d.maxlen = a.length > 1 ? a[1] : k.maxlen; if (d.maxlen !== undefined && d.maxlen !== null) while (d.items.length > d.maxlen) d.pop(0); return d; },
  defaultdict: (a, k, interp) => { const d = new PyDict([]); const f = a.length ? a[0] : null; if (f !== null){ d.defaultFactory = factoryOf(f, interp); d.factoryName = pyStr(f); } if (a[1] instanceof PyDict) for (const [x, y] of a[1].items()) d.set(x, y); return d; },
  Counter: (a, k) => { if (a[0] instanceof PyDict){ const d = mkCounter(); for (const [x, y] of a[0].items()) d.set(x, y); return d; } const d = mkCounter(a.length ? toArray(a[0]) : []); for (const n in k) d.set(n, k[n]); return d; },
};
const OBJECT_CLASS = new PyClass('object', [], new Map());
const BUILTINS = {};
for (const k in RAW_BUILTINS) BUILTINS[k] = new NativeFunction(k, RAW_BUILTINS[k]);

/* ---------- modules ---------- */
const fnTable = t => { const o = {}; for (const k in t) o[k] = typeof t[k] === 'function' ? new NativeFunction(k, t[k]) : t[k]; return o; };
const N = v => { if (!isNum(v)) throw new PyError('TypeError', `must be real number, not ${pyType(v)}`); return Number(num(v)); };
const gcd = (a, b) => { a = BigInt(num(a)); b = BigInt(num(b)); if (a < 0n) a = -a; if (b < 0n) b = -b; while (b) [a, b] = [b, a % b]; return a; };
function isqrt(v){ const n = BigInt(num(v)); if (n < 0n) throw new PyError('ValueError', 'isqrt() argument must be nonnegative'); if (n < 2n) return Number(n); let x = BigInt(Math.floor(Math.sqrt(Number(n)))); while (x * x > n) x--; while ((x + 1n) * (x + 1n) <= n) x++; return normInt(x); }
const domain = x => { if (Number.isNaN(x) || x === -Infinity) throw new PyError('ValueError', 'math domain error'); return mkFloat(x); };
const combos = function*(vals, r, from, perm, rep){ // itertools order
  const pick = [], used = new Set();
  function* rec(start){
    if (pick.length === r){ yield new PyTuple(pick.slice()); return; }
    for (let i = perm ? 0 : start; i < vals.length; i++){
      if (perm && used.has(i)) continue;
      pick.push(vals[i]); used.add(i); yield* rec(rep ? i : i + 1); pick.pop(); used.delete(i);
    }
  }
  yield* rec(0);
};
const fromJS = (name, g) => new PyIter(name, () => { const r = g.next(); return r.done ? { done: true } : { done: false, value: r.value }; });
function* pull(v){ const it = iterOf(v); for (let r = it.next(); !r.done; r = it.next()) yield r.value; }
const MODULES = {
  math: fnTable({
    inf: Infinity, nan: NaN, pi: Math.PI, e: Math.E, tau: 2 * Math.PI,
    floor: a => toInt([mkFloatSafe(a[0], Math.floor)]), ceil: a => toInt([mkFloatSafe(a[0], Math.ceil)]), trunc: a => toInt(a),
    sqrt: a => domain(Math.sqrt(N(a[0]))), pow: a => mkFloat(Math.pow(N(a[0]), N(a[1]))), exp: a => mkFloat(Math.exp(N(a[0]))),
    log: a => domain(a.length > 1 ? Math.log(N(a[0])) / Math.log(N(a[1])) : Math.log(N(a[0]))), log2: a => domain(Math.log2(N(a[0]))), log10: a => domain(Math.log10(N(a[0]))),
    sin: a => mkFloat(Math.sin(N(a[0]))), cos: a => mkFloat(Math.cos(N(a[0]))), tan: a => mkFloat(Math.tan(N(a[0]))), atan: a => mkFloat(Math.atan(N(a[0]))), atan2: a => mkFloat(Math.atan2(N(a[0]), N(a[1]))),
    hypot: a => mkFloat(Math.hypot(...a.map(N))), dist: a => mkFloat(Math.hypot(...toArray(a[0]).map((x, i) => N(x) - N(toArray(a[1])[i])))),
    gcd: a => normInt(a.reduce((x, y) => gcd(x, y), 0n)), lcm: a => normInt(a.map(v => BigInt(num(v))).reduce((x, y) => x && y ? x / gcd(x, y) * y : 0n, 1n)),
    fabs: a => mkFloat(Math.abs(N(a[0]))), isqrt: a => isqrt(a[0]), isinf: a => Math.abs(N(a[0])) === Infinity, isnan: a => Number.isNaN(N(a[0])),
    factorial: a => { let r = 1n; for (let i = 2n; i <= BigInt(num(a[0])); i++) r *= i; return normInt(r); },
    comb: a => { let n = BigInt(num(a[0])), k = BigInt(num(a[1])), r = 1n; if (k > n) return 0; if (k > n - k) k = n - k; for (let i = 0n; i < k; i++) r = r * (n - i) / (i + 1n); return normInt(r); },
    perm: a => { let n = BigInt(num(a[0])), k = a.length > 1 ? BigInt(num(a[1])) : n, r = 1n; for (let i = 0n; i < k; i++) r *= n - i; return normInt(r); },
    prod: a => toArray(a[0]).reduce((x, y) => binOp('*', x, y), 1),
  }),
  collections: { deque: BUILTINS.deque, defaultdict: BUILTINS.defaultdict, Counter: BUILTINS.Counter, OrderedDict: BUILTINS.dict,
    namedtuple: new NativeFunction('namedtuple', a => {
      const fields = typeof a[1] === 'string' ? a[1].replace(/,/g, ' ').trim().split(/\s+/) : toArray(a[1]);
      const k = new PyClass(a[0], [], new Map());
      k.methods.set('__init__', new NativeFunction('__init__', (args, kw) => { fields.forEach((f, i) => args[0].attrs.set(f, i + 1 < args.length ? args[i + 1] : kw[f])); return null; }));
      const tup = o => new PyTuple(fields.map(f => o.attrs.get(f)));
      k.methods.set('__getitem__', new NativeFunction('__getitem__', args => { const t = tup(args[0]), i = args[1] < 0 ? args[1] + fields.length : args[1]; if (i >= fields.length) throw new PyError('IndexError', 'tuple index out of range'); return t.values[i]; }));
      k.methods.set('__len__', new NativeFunction('__len__', () => fields.length));
      k.methods.set('__eq__', new NativeFunction('__eq__', args => args[1] instanceof PyObject && args[1].klass === k ? pyEquals(tup(args[0]), tup(args[1])) : pyEquals(tup(args[0]), args[1])));
      k.methods.set('__lt__', new NativeFunction('__lt__', args => pyCompareLT(tup(args[0]), tup(args[1]))));
      k.methods.set('__hash__', new NativeFunction('__hash__', args => keyStr(tup(args[0]))));
      k.methods.set('__repr__', new NativeFunction('__repr__', args => `${a[0]}(${fields.map(f => f + '=' + pyStr(args[0].attrs.get(f), true)).join(', ')})`));
      return k;
    }) },
  heapq: fnTable(HEAP),
  bisect: fnTable((() => {
    const b = right => (a, k) => bisect(toArray(a[0]).map(v => k.key ? callSync(CUR, k.key, [v]) : v), a[1], right, a.length > 2 ? a[2] : k.lo || 0, a.length > 3 ? a[3] : k.hi);
    const ins = right => (a, k, it, line) => { a[0].insert(b(right)(a, k), a[1]); it.emit('PUSH', line, `insort(${shortVal(a[1])})`, { containerId: a[0].id }); return null; };
    return { bisect_left: b(false), bisect_right: b(true), bisect: b(true), insort_left: ins(false), insort_right: ins(true), insort: ins(true) };
  })()),
  itertools: fnTable({
    count: a => { let i = a.length ? a[0] : 0; const st = a.length > 1 ? a[1] : 1; return new PyIter('count', () => { const v = i; i = binOp('+', i, st); return { done: false, value: v }; }); },
    chain: a => fromJS('chain', (function*(){ for (const x of a) yield* pull(x); })()),
    product: (a, k) => { let pools = a.map(toArray); if (k.repeat) pools = [].concat(...Array(k.repeat).fill(pools)); return fromJS('product', (function* rec(i, cur){ if (i === pools.length){ yield new PyTuple(cur); return; } for (const v of pools[i]) yield* rec(i + 1, [...cur, v]); })(0, [])); },
    permutations: a => { const v = toArray(a[0]); return fromJS('permutations', combos(v, a.length > 1 && a[1] !== null ? a[1] : v.length, 0, true)); },
    combinations: a => fromJS('combinations', combos(toArray(a[0]), a[1], 0)),
    combinations_with_replacement: a => fromJS('combinations_with_replacement', combos(toArray(a[0]), a[1], 0, false, true)),
    accumulate: (a, k, it) => { const f = a[1] || k.func; return fromJS('accumulate', (function*(){ let acc = k.initial !== undefined ? k.initial : null, first = acc === null; if (!first) yield acc; for (const v of pull(a[0])){ acc = first ? v : f ? callSync(it, f, [acc, v]) : binOp('+', acc, v); first = false; yield acc; } })()); },
    groupby: (a, k, it) => { const f = a[1] || k.key; return fromJS('groupby', (function*(){ let cur = null, key = null; for (const v of pull(a[0])){ const kk = f ? callSync(it, f, [v]) : v; if (cur && pyEquals(kk, key)) cur.push(v); else { if (cur) yield new PyTuple([key, new PyList(cur)]); cur = [v]; key = kk; } } if (cur) yield new PyTuple([key, new PyList(cur)]); })()); },
    islice: a => { const s = a.length === 2 ? [0, a[1], 1] : [a[1] || 0, a[2], a[3] || 1]; return fromJS('islice', (function*(){ let i = 0, next = s[0]; if (s[1] !== null && next >= s[1]) return; for (const v of pull(a[0])){ if (i === next){ yield v; next += s[2]; } i++; if (s[1] !== null && next >= s[1]) return; } })()); },
    pairwise: a => fromJS('pairwise', (function*(){ let p, has = false; for (const v of pull(a[0])){ if (has) yield new PyTuple([p, v]); p = v; has = true; } })()),
    zip_longest: (a, k) => { const its = a.map(iterOf), f = k.fillvalue === undefined ? null : k.fillvalue; return new PyIter('zip_longest', () => { let any = false; const v = its.map(it => { const r = it.next(); if (r.done) return f; any = true; return r.value; }); return any ? { done: false, value: new PyTuple(v) } : { done: true }; }); },
    repeat: a => { let n = a.length > 1 ? a[1] : Infinity; return new PyIter('repeat', () => n-- > 0 ? { done: false, value: a[0] } : { done: true }); },
    cycle: a => { const v = toArray(a[0]); let i = 0; return new PyIter('cycle', () => v.length ? { done: false, value: v[i++ % v.length] } : { done: true }); },
    takewhile: (a, k, it) => fromJS('takewhile', (function*(){ for (const v of pull(a[1])){ if (!truthy(callSync(it, a[0], [v]))) return; yield v; } })()),
    dropwhile: (a, k, it) => fromJS('dropwhile', (function*(){ let on = false; for (const v of pull(a[1])){ if (!on && truthy(callSync(it, a[0], [v]))) continue; on = true; yield v; } })()),
  }),
  functools: fnTable({
    lru_cache: a => a.length && (a[0] instanceof PyFunction) ? new CachedFunction(a[0]) : new NativeFunction('lru_cache', b => new CachedFunction(b[0])),
    cache: a => new CachedFunction(a[0]),
    reduce: (a, k, it) => { const v = toArray(a[1]); let i = 0, acc; if (a.length > 2) acc = a[2]; else { if (!v.length) throw new PyError('TypeError', 'reduce() of empty iterable with no initial value'); acc = v[i++]; } for (; i < v.length; i++) acc = callSync(it, a[0], [acc, v[i]]); return acc; },
    cmp_to_key: (a) => { const k = new PyClass('K', [], new Map()); k.methods.set('__lt__', new NativeFunction('__lt__', x => num(callSync(CUR, a[0], [x[0].attrs.get('obj'), x[1].attrs.get('obj')])) < 0)); k.methods.set('__eq__', new NativeFunction('__eq__', x => num(callSync(CUR, a[0], [x[0].attrs.get('obj'), x[1].attrs.get('obj')])) === 0)); return new NativeFunction('K', b => { const o = new PyObject(k); o.attrs.set('obj', b[0]); return o; }); },
    partial: (a, kw) => new NativeFunction('partial', (b, k2, it, line) => drive(it.call(a[0], [...a.slice(1), ...b], Object.assign({}, kw, k2), line))),
    wraps: () => new NativeFunction('wraps', b => b[0]), total_ordering: a => a[0],
  }),
  operator: fnTable({
    itemgetter: a => new NativeFunction('itemgetter', (b, k, it) => a.length === 1 ? it.getItem(b[0], a[0]) : new PyTuple(a.map(i => it.getItem(b[0], i)))),
    attrgetter: a => new NativeFunction('attrgetter', (b, k, it) => it.getAttr(b[0], a[0])),
    add: a => binOp('+', a[0], a[1]), sub: a => binOp('-', a[0], a[1]), mul: a => binOp('*', a[0], a[1]), truediv: a => binOp('/', a[0], a[1]), floordiv: a => binOp('//', a[0], a[1]), mod: a => binOp('%', a[0], a[1]),
    xor: a => binOp('^', a[0], a[1]), or_: a => binOp('|', a[0], a[1]), and_: a => binOp('&', a[0], a[1]), lt: a => compare('<', a[0], a[1]), gt: a => compare('>', a[0], a[1]), eq: a => pyEquals(a[0], a[1]), neg: a => binOp('*', a[0], -1),
  }),
  string: { ascii_lowercase: 'abcdefghijklmnopqrstuvwxyz', ascii_uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ascii_letters: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', punctuation: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~' },
  // Seeded, so replaying the same program gives the same trace.
  random: fnTable((() => { let s = 1; const r = () => { s = (s * 48271) % 2147483647; return s / 2147483647; }; const ri = (a, b) => a + Math.floor(r() * (b - a + 1)); return {
    seed: a => { s = Math.max(1, Math.abs(a.length ? num(a[0]) || 1 : 1) % 2147483647); return null; }, random: () => mkFloat(r()), randint: a => ri(a[0], a[1]), randrange: a => a.length > 1 ? ri(a[0], a[1] - 1) : ri(0, a[0] - 1), uniform: a => mkFloat(N(a[0]) + r() * (N(a[1]) - N(a[0]))),
    choice: a => { const v = toArray(a[0]); if (!v.length) throw new PyError('IndexError', 'Cannot choose from an empty sequence'); return v[ri(0, v.length - 1)]; },
    shuffle: a => { const it = a[0].items.slice(); for (let i = it.length - 1; i > 0; i--){ const j = ri(0, i); [it[i], it[j]] = [it[j], it[i]]; } a[0].setItems(it); return null; } }; })()),
  copy: fnTable({ copy: a => a[0] && a[0].clone ? a[0].clone() : a[0], deepcopy: a => deepCopy(a[0], new Map()) }),
  sys: fnTable({ maxsize: 9223372036854775807n, setrecursionlimit: () => null, getrecursionlimit: () => 1000 }),
  time: fnTable({ time: () => mkFloat(0), perf_counter: () => mkFloat(0) }),
  sortedcontainers: fnTable({ SortedList: a => { const l = new PyList(a.length ? sortBy(CUR, toArray(a[0]), v => v, {}) : []); l.sorted = true; return l; } }),
  typing: {}, __future__: {}, abc: {}, dataclasses: {}, enum: {},
};
for (const m of ['typing', '__future__']) MODULES[m].__open = true;
function mkFloatSafe(v, f){ if (!isNum(v)) throw new PyError('TypeError', `must be real number, not ${pyType(v)}`); const n = num(v); return typeof n === 'bigint' ? n : isFinite(n) ? f(n) : n; }
function deepCopy(v, seen){
  if (v === null || typeof v !== 'object' || v instanceof PyFloat) return v;
  if (seen.has(v)) return seen.get(v);
  if (v instanceof PyList){ const l = new PyList([], v.roleHint); seen.set(v, l); for (const x of v.values) l.push(deepCopy(x, seen)); l.sorted = v.sorted; return l; }
  if (v instanceof PyTuple) return new PyTuple(v.values.map(x => deepCopy(x, seen)));
  if (v instanceof PySet) return v.clone();
  if (v instanceof PyDict){ const d = v.clone(); d.clear(); seen.set(v, d); for (const [k, x] of v.items()) d.set(k, deepCopy(x, seen)); d.factoryName = v.factoryName; return d; }
  if (v instanceof PyObject){ const o = new PyObject(v.klass); seen.set(v, o); for (const [k, x] of v.attrs) o.attrs.set(k, deepCopy(x, seen)); return o; }
  return v;
}
const moduleCache = {};
function getModule(name){
  if (!Object.prototype.hasOwnProperty.call(MODULES, name)) throw new PyError('ModuleNotFoundError', `The module '${name}' is not supported by the visualizer.`);
  if (!moduleCache[name]){ moduleCache[name] = new ModuleMarker(name, MODULES[name]); moduleCache[name].open = !!MODULES[name].__open; }
  return moduleCache[name];
}
// LeetCode imports these for you, so they resolve without an import line.
const PRELOADED = {};
for (const m of ['math','collections','heapq','bisect','itertools','functools','operator','string','random','copy','sys','typing']) PRELOADED[m] = () => getModule(m);
for (const m of ['heapq','bisect','itertools','functools','operator','sortedcontainers','collections']) for (const k in MODULES[m]) if (!(k in BUILTINS) && k !== 'count' && k !== 'repeat') PRELOADED[k] = () => MODULES[m][k];
for (const k of ['inf','gcd','lcm','sqrt','floor','ceil','comb','factorial','isqrt','log','log2']) PRELOADED[k] = () => MODULES.math[k];
PRELOADED.deepcopy = () => MODULES.copy.deepcopy;
for (const k of ['ascii_lowercase','ascii_uppercase','ascii_letters']) PRELOADED[k] = () => MODULES.string[k];
for (const k of ['List','Optional','Dict','Set','Tuple','Any','Union','Deque','DefaultDict','Callable']) PRELOADED[k] = () => new NativeFunction(k, () => null);

const exportObj = { Interpreter, Env, truthy, pyStr, pyType, pyLen, pyEquals, BUILTINS, shortVal, exprToText, drive, toArray, nodeUse, walk, isNum, num, isFloat, primView, computeOutputLines: outputLines };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.PyInterp = exportObj;
})();
