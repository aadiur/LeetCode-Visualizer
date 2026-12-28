"use strict";
(function(){
/* ===================== EXECUTION CORE FOR C++ / JAVA / JAVASCRIPT =====================
   Statements, scopes, stack frames, exceptions and step recording. Expressions live in the
   language engines, which extend Exec. Records the same events as the Python engine. */
const req = (f, g) => typeof require !== 'undefined' ? require(f) : self[g];
const RT = req('./runtime.js', 'PyRuntime');
const { TraceRecorder, LimitError } = req('./trace.js', 'VizTrace');
const CR = req('./clike-runtime.js', 'CLikeRuntime');
const { nextId, PyList, PyDict, PySet, PyObject, PyTuple, PyClass } = RT;
const { RtError, UNINIT } = CR;

/* ---------- places a value can live ---------- */
class LV { }
class Cell extends LV { constructor(v, T, name){ super(); this.v = v; this.T = T; this.name = name; } get(){ return this.v; } set(v){ this.v = v; } }
class FieldLV extends LV { constructor(o, name, T){ super(); this.o = o; this.name = name; this.T = T; } get(){ return this.o.attrs.get(this.name); } set(v){ this.o.attrs.set(this.name, v); } }
class ItemLV extends LV { constructor(l, it, T){ super(); this.l = l; this.it = it; this.T = T; } get(){ return this.it.value; } set(v){ this.it.value = v; this.l.ver++; } }
class TupLV extends LV { constructor(t, i, T){ super(); this.t = t; this.i = i; this.T = T; } get(){ return this.t.entry && this.i === 1 ? this.t.entry.value : this.t.values[this.i]; } set(v){ this.t.values[this.i] = v; if (this.t.entry && this.i === 1){ this.t.entry.value = v; this.t.dict.ver++; } } }
class ObjLV extends LV { constructor(o, assign){ super(); this.o = o; this.assign = assign; } get(){ return this.o; } set(v){ this.assign(this.o, v); } }

class Scope {
  constructor(parent){ this.vars = new Map(); this.parent = parent || null; this.klass = null; }
  // `self` is only set on method scopes, so lambdas find the enclosing one
  selfScope(){ for (let s = this; s; s = s.parent) if (s.self !== undefined) return s; return null; }
}
class CClass extends PyClass {
  constructor(name, node){ super(name, [], new Map()); this.node = node; this.over = new Map(); this.fields = []; this.statics = new Map(); this.base = null; this.quiet = false; }
  add(name, fn){ const l = this.over.get(name); if (l) l.push(fn); else this.over.set(name, [fn]); }
  find(name){ for (let k = this; k; k = k.base) if (k.over.has(name)) return k.over.get(name); for (let k = this; k; k = k.base) for (const i of k.ifaces || []){ const m = i.find(name); if (m && m.some(f => f.body)) return m; } return null; }
  static_(name){ for (let k = this; k; k = k.base){ if (k.statics.has(name)) return k.statics.get(name); for (const i of k.ifaces || []){ const c = i.static_(name); if (c) return c; } } return null; }
  isA(k){ for (let c = this; c; c = c.base) if (c === k || (c.ifaces || []).some(i => i.isA(k))) return true; return false; }
  field(name){ for (let k = this; k; k = k.base){ const f = k.fields.find(f => f.name === name); if (f) return f; } return null; }
}
class Fn {
  constructor(name, node, scope, o){ this.name = name; this.node = node; this.params = node.params || []; this.body = node.body; this.scope = scope; this.owner = null; this.static = false; this.ret = node.ret || null; this.isExpr = !!node.isExpr; this.quiet = false; Object.assign(this, o); }
}
class NativeFn { constructor(name, fn){ this.name = name; this.fn = fn; } }
class Thrown extends Error { constructor(value, message){ super(message); this.name = 'Thrown'; this.value = value; } }

const NEXT = 0, BRK = 1, CONT = 2, RET = 3;

function walk(n, fn){
  if (!n || typeof n !== 'object') return;
  if (Array.isArray(n)){ for (const x of n) walk(x, fn); return; }
  if (n.type) fn(n);
  for (const k in n) if (k !== 'T' && k[0] !== '_' && n[k] && typeof n[k] === 'object') walk(n[k], fn);
}
function arithNames(n, out){
  if (!n) return out;
  if (n.type === 'Id') out.push(n.name);
  else if (n.type === 'Bin'){ arithNames(n.l, out); arithNames(n.r, out); }
  else if (n.type === 'Un' || n.type === 'Upd' || n.type === 'Cast') arithNames(n.x, out);
  else if (n.type === 'Call' && n.f.type === 'Member' && n.f.name === 'floor') arithNames(n.args[0], out); // Math.floor((lo + hi) / 2)
  return out;
}

class Exec {
  constructor(lang, ast, src, opts){
    this.lang = lang; this.src = src; this.ast = ast;
    this.globals = new Scope(null);
    this.classes = new Map(); this.funcs = new Map();
    this.frames = []; this.mute = 0; this.driver = null;
    this.retv = undefined; this.label = null;
    this.txtSrc = src;
    const { maxSteps, maxMs, maxDepth, maxOps, maxCells, maxHistoryCells, verify } = opts || {};
    this.rec = new TraceRecorder({ roots: () => this.roots(), prim: v => this.prim(v), verify, limits: { maxSteps, maxMs, maxDepth, maxOps, maxCells, maxHistoryCells } });
    this.feeds = new Map();
    this.collectFeeds(ast);
  }
  // Bounds that produce a midpoint are pointers wherever the midpoint is one.
  collectFeeds(ast){
    const note = (name, x) => {
      if (!name || !x) return; let half = false;
      walk(x, m => { if (m.type === 'Bin' && (m.op === '/' || m.op === '>>' || m.op === '>>>')) half = true; });
      if (!half) return; const ns = arithNames(x, []).filter(n => n !== name); if (ns.length >= 2) this.feeds.set(name, ns);
    };
    walk(ast, n => { if (n.type === 'Var') n.decls.forEach(d => note(d.name, d.init)); if (n.type === 'Asg' && n.op === '=' && n.l.type === 'Id') note(n.l.name, n.r); });
  }
  names(node){
    if (!node) return null;
    if (node._ix) return node._ix;
    const ns = arithNames(node, []);
    for (const n of ns.slice()) if (this.feeds.has(n)) ns.push(...this.feeds.get(n));
    return node._ix = ns;
  }

  /* ---------- state shown at each step ---------- */
  roots(){
    const cells = (map, out) => { for (const [k, c] of map){ if (k[0] === '\0') continue; const v = c.get(); if (!this.hidden(v)) out.set(k, v); } return out; };
    const g = [...cells(this.globals.vars, new Map())];
    const out = [{ name: '<module>', line: null, vars: this.driver ? this.driver.concat(g) : g, isGlobal: true, uid: 0 }];
    for (const f of this.frames){
      const chain = []; for (let s = f.scope; s; s = s.parent){ chain.push(s); if (s === f.base) break; }
      const vars = new Map(), self = f.base.self;
      const me = self && self.isPtr ? self.target() : self;
      if (me instanceof PyObject && me.attrs.size) vars.set('this', self);
      for (let i = chain.length - 1; i >= 0; i--) for (const [k] of chain[i].vars) vars.delete(k), cells(new Map([[k, chain[i].vars.get(k)]]), vars);
      out.push({ name: f.name, line: f.line, vars, uid: f.uid });
    }
    return out;
  }
  hidden(v){ return v instanceof Fn || v instanceof NativeFn || v instanceof CClass; }

  /* ---------- recording ---------- */
  txt(n, end){
    if (n._txt === undefined){ const s = this.txtSrc.slice(n.s, end === undefined ? n.e : end).replace(/\s+/g, ' ').trim(); n._txt = s.length > 90 ? s.slice(0, 87) + '...' : s; }
    return n._txt;
  }
  emit(kind, line, desc, extra){ if (!this.mute) return this.rec.record(kind, line, desc, extra || {}); }
  short(v){ const s = this.repr(v); return s.length > 60 ? s.slice(0, 57) + '...' : s; }
  // An operation on a container, described by its source text.
  op(kind, node, o, res){
    const t = this.txt(node);
    this.emit(kind, node.line, res === undefined ? t : `${t}  →  ${this.short(res)}`, o && o.id ? { containerId: o.id } : {});
  }
  quietly(fn){ this.mute++; try { return fn(); } finally { this.mute--; } }

  noteError(e){
    if (e.__line !== undefined || !(e instanceof RtError || e instanceof Thrown || e instanceof LimitError)) return;
    e.__line = this.rec.lastLine;
    const mute = this.mute; this.mute = 0;
    try { const d = this.describe(e); this.rec.record('ERROR', e.__line, `${d.type}: ${d.message}`); } catch (_){ /* the limit itself blocks the snapshot */ }
    this.mute = mute;
  }
  describe(e){
    if (e instanceof LimitError) return { type: 'Stopped', message: e.message };
    if (e instanceof Thrown){ const o = e.value; return o instanceof PyObject ? { type: o.klass.name, message: String(o.attrs.get('message') ?? '') } : { type: 'Uncaught exception', message: this.text(o) }; }
    return { type: e.type, message: e.message };
  }

  /* ---------- calls ---------- */
  invoke(fn, self, args, line, name){
    if (fn instanceof NativeFn) return fn.fn.call(this, args.map(a => a instanceof LV ? a.get() : a), self, line);
    if (!fn.body) throw new RtError('Runtime error', `${fn.name} has no body`, true);
    if (this.frames.length >= this.rec.limits.maxDepth) throw new LimitError('recursion', `Stopped at recursion depth ${this.rec.limits.maxDepth} (recursion limit).`);
    const sc = new Scope(self && self._scope && fn.owner && !fn.static && !fn.lambda ? self._scope : fn.scope);
    if (!fn.lambda){ sc.self = fn.static ? undefined : self; sc.klass = fn.owner; }
    sc.fn = fn;
    const shown = name || (fn.owner && !fn.lambda ? `${fn.owner.name}.${fn.name}` : fn.name || '(anonymous)');
    const caller = this.frames[this.frames.length - 1], callerScope = caller && caller.scope;
    if (line === undefined || line === null) line = this.rec.lastLine;
    this.frames.push({ name: shown, line: fn.body.line, scope: sc, base: sc, uid: nextId(), fn });
    const depth = this.frames.length;
    if (fn.quiet) this.mute++;
    try {
      this.bind(fn, args, sc);
      this.emit('CALL', line, `${shown}(${args.map(a => this.short(a instanceof LV ? a.get() : a)).join(', ')})`, { callName: shown });
      if (fn.before) fn.before.call(this, sc, line);
      const before = this.rec.lastLine;
      const c = this.body(fn.body, sc);
      if (c === RET){ const v = this.retv; this.retv = undefined; return v; }
      if (!fn.isCtor) this.emit('RETURN', this.rec.lastLine === null ? before : this.rec.lastLine, `${shown} returns`, { returns: this.word('void') });
      return this.noValue;
    } catch (e){
      if (!fn.quiet) this.noteError(e);
      throw e;
    } finally {
      if (fn.quiet) this.mute--;
      this.frames.length = depth - 1;
      if (caller) caller.scope = callerScope;
    }
  }
  get frame(){ return this.frames[this.frames.length - 1]; }
  // Function bodies share the scope of the parameters.
  body(b, sc){ return b.type === 'Block' ? this.list(b.body, sc) : this.exec(b, sc); }
  // Called by library code (sort, map, forEach ...). Comparators and one-line lambdas run unrecorded.
  callback(f, args, line, quiet){
    if (quiet || f.isExpr) { this.mute++; try { return this.call(f, args, line); } finally { this.mute--; } }
    return this.call(f, args, line);
  }

  /* ---------- statements ---------- */
  hoist(stmts, sc){ /* language hook: function and class declarations */ }
  list(stmts, sc){
    this.hoist(stmts, sc);
    for (let i = 0; i < stmts.length; i++){ const c = this.exec(stmts[i], sc); if (c) return c; }
    return NEXT;
  }
  block(stmts, sc){
    const s = new Scope(sc), f = this.frame; if (f) f.scope = s;
    const c = this.list(stmts, s);
    if (f) f.scope = sc;
    return c;
  }
  at(line){ this.rec.tick(line); const f = this.frames[this.frames.length - 1]; if (f) f.line = line; }
  inner(b, sc){ return b === null ? NEXT : b.type === 'Block' ? this.block(b.body, sc) : this.exec(b, sc); }

  exec(n, sc){
    if (n.type === 'Block') return this.block(n.body, sc);
    this.at(n.line);
    switch (n.type){
      case 'Var': for (const d of n.decls) this.declare(n, d, sc); return NEXT;
      case 'Expr': this.exprStmt(n.x, n.line, sc); return NEXT;
      case 'If': {
        let s = sc; const f = this.frame;
        if (n.init){ s = new Scope(sc); if (f) f.scope = s; this.exec(n.init, s); }
        const t = this.truthy(this.eval(n.test, s));
        this.emit('IF_CHECK', n.line, `if (${this.txt(n.test)})  →  ${t}`, { result: t });
        const c = t ? this.inner(n.body, s) : n.other ? this.inner(n.other, s) : NEXT;
        if (f) f.scope = sc;
        return c;
      }
      case 'While': {
        this.emit('LOOP_START', n.line, `while (${this.txt(n.test)})`);
        for (;;){
          this.at(n.line);
          const t = this.truthy(this.eval(n.test, sc));
          this.emit('LOOP_CHECK', n.line, `while (${this.txt(n.test)})  →  ${t}`, { result: t });
          if (!t) return NEXT;
          const c = this.loop(this.inner(n.body, sc), n); if (c >= 0) return c;
        }
      }
      case 'Do': {
        this.emit('LOOP_START', n.line, `do … while (${this.txt(n.test)})`);
        for (;;){
          const c = this.loop(this.inner(n.body, sc), n); if (c >= 0) return c;
          this.at(n.test.line);
          const t = this.truthy(this.eval(n.test, sc));
          this.emit('LOOP_CHECK', n.test.line, `while (${this.txt(n.test)})  →  ${t}`, { result: t });
          if (!t) return NEXT;
        }
      }
      case 'For': return this.forLoop(n, sc);
      case 'ForEach': return this.forEach(n, sc);
      case 'Break': this.label = n.label; this.emit('BREAK', n.line, n.label ? `break ${n.label}` : 'break'); return BRK;
      case 'Continue': this.label = n.label; this.emit('CONTINUE', n.line, n.label ? `continue ${n.label}` : 'continue'); return CONT;
      case 'Return': {
        const v = n.x ? this.returned(n.x, sc) : this.noValue;
        const shown = v instanceof LV ? v.get() : v;
        this.emit('RETURN', n.line, n.x ? `return ${this.short(shown)}` : 'return', { returns: n.x ? this.short(shown) : this.word('void') });
        this.retv = v; return RET;
      }
      case 'Yield': this.retv = this.eval(n.x, sc); this.label = '\0yield'; return BRK;
      case 'Label': {
        n.body.label = n.name;
        const c = this.exec(n.body, sc);
        if (c === BRK && this.label === n.name){ this.label = null; return NEXT; }
        return c;
      }
      case 'Switch': return this.switchStmt(n, sc);
      case 'Throw': {
        if (!n.x){ if (!this.caught) throw new RtError('Runtime error', 'throw without an active exception', true); throw this.caught; }
        const v = this.eval(n.x, sc);
        throw this.thrown(v, n.line);
      }
      case 'Try': return this.tryStmt(n, sc);
      case 'Class': case 'Enum': case 'Func': return NEXT; // hoisted
    }
    throw new RtError('Unsupported', `${n.type} statements are not supported`, true);
  }
  thrown(v){ return new Thrown(v, this.text(v)); }
  exprStmt(x, line, sc){
    if (x.type === 'Comma'){ this.exprStmt(x.l, line, sc); this.exprStmt(x.r, line, sc); return; }
    const before = this.rec.events.length;
    if (x.type === 'Asg'){
      const v = this.assign(x, sc);
      const t = this.txt(x.l);
      this.emit('ASSIGN', line, x.op === '=' ? `${t} = ${this.short(v)}` : `${this.txt(x)}  →  ${this.short(v)}`, { vars: [t] });
      return;
    }
    if (x.type === 'Upd'){ this.eval(x, sc); this.emit('ASSIGN', line, `${this.txt(x)}  →  ${this.short(this.updated)}`, { vars: [this.txt(x.x)] }); return; }
    const v = this.eval(x, sc);
    if (this.rec.events.length === before) this.emit('EXPR', line, this.txt(x) + (v === undefined || v === this.noValue || v === null || typeof v === 'object' ? '' : `  →  ${this.short(v)}`));
  }
  // -1: keep looping; otherwise the completion code to leave the loop with
  loop(c, n){
    if (c === NEXT) return -1;
    if (c === RET) return RET;
    if (this.label && this.label !== n.label) return c;
    this.label = null;
    return c === BRK ? NEXT : -1;
  }
  head(n){ return this.txt({ s: n.s, e: n.body ? n.body.s : n.e }).replace(/[{\s]+$/, ''); }
  forLoop(n, sc){
    const f = this.frame; let s = new Scope(sc); if (f) f.scope = s;
    if (n._head === undefined){ n._head = this.head(n); n._fn = false; walk([n.body, n.upd, n.test], m => { if (m.type === 'Fn') n._fn = true; }); }
    if (n.init) this.exec(n.init, s);
    this.emit('LOOP_START', n.line, n._head);
    const perIter = n._fn && n.init && n.init.kind === 'let';
    for (;;){
      this.at(n.line);
      const t = n.test ? this.truthy(this.eval(n.test, s)) : true;
      this.emit('LOOP_CHECK', n.line, `${n.test ? this.txt(n.test) : 'loop'}  →  ${t}`, { result: t });
      if (!t) break;
      const c = this.loop(this.inner(n.body, s), n);
      if (c >= 0){ if (f) f.scope = sc; return c; }
      if (perIter){ const s2 = new Scope(sc); for (const [k, x] of s.vars) s2.vars.set(k, new Cell(x.get(), x.T, k)); s = s2; if (f) f.scope = s; }
      if (n.upd){ this.at(n.line); this.eval(n.upd, s); }
    }
    if (f) f.scope = sc;
    return NEXT;
  }
  forEach(n, sc){
    const f = this.frame, src = this.eval(n.iter, sc);
    const it = this.elements(src, n, sc);
    if (src && src.id) this.rec.stat(src.id, 'iter');
    if (n._head === undefined) n._head = this.head(n);
    this.emit('LOOP_START', n.line, n._head + (it.count === undefined ? '' : `  (${it.count} items)`));
    for (let k = 1; ; k++){
      this.at(n.line);
      const lv = it.next(); if (lv === null) break;
      const s = new Scope(sc); if (f) f.scope = s;
      const label = this.bindEach(n, lv, s);
      if (it.src !== undefined && it.pos >= 0) this.rec.visit(it.src, it.pos, null);
      this.emit('LOOP_ITER', n.line, `${label}  (iteration ${k}${it.count === undefined ? '' : '/' + it.count})`, { iterIndex: k - 1 });
      const c = this.loop(this.inner(n.body, s), n);
      if (c >= 0){ if (f) f.scope = sc; return c; }
      if (f) f.scope = sc;
    }
    return NEXT;
  }
  // Live positions of a list; `guard` turns resizing during the loop into an error (Java).
  listElems(l, guard){
    const n0 = l.items.length, r = { count: n0, src: l, pos: -1, next: () => {
      const n = l.items.length;
      if (guard && n !== n0){ if (r.pos + 1 === n) return null; throw new RtError('ConcurrentModificationException', 'the list was changed while a for-each loop was running over it'); }
      if (++r.pos >= n) return null;
      return new ItemLV(l, l.items[r.pos], l.et);
    } };
    return r;
  }
  // Entries / set items in container order, tolerating deletion of visited ones.
  slotElems(c, wrap, guard){
    const arr = () => c.entries || c.items, all = arr().slice(), n0 = all.length; let i = 0, done = 0;
    const insertion = !c.ord || c.ord.mode === 'insert';
    let last = 0;
    return { count: n0, next: () => {
      if (guard && arr().length !== n0){ if (done >= arr().length) return null; throw new RtError('ConcurrentModificationException', 'the collection was changed while a for-each loop was running over it'); }
      done++;
      if (insertion && !guard){ const a = arr(); if (i && (!a[i - 1] || a[i - 1].id !== last)){ i = a.findIndex(e => e.id > last); if (i < 0) i = a.length; } const e = a[i]; if (!e) return null; i++; last = e.id; return wrap(e); }
      while (i < all.length){ const e = all[i++]; if (guard || arr().includes(e)) return wrap(e); }
      return null;
    } };
  }

  switchStmt(n, sc){
    const f = this.frame, v = this.eval(n.disc, sc);
    let k = -1, bindScope = null;
    outer: for (let i = 0; i < n.cases.length; i++) for (const t of n.cases[i].tests) if (this.caseMatches(v, t, sc)){ k = i; break outer; }
    if (k < 0) k = n.cases.findIndex(c => c.dflt);
    const c0 = n.cases[k];
    this.emit('IF_CHECK', n.line, `switch (${this.txt(n.disc)}) with ${this.short(v)}  →  ${!c0 ? 'no matching case' : c0.dflt && !c0.tests.length ? 'default' : 'case ' + c0.tests.map(t => this.txt(t)).join(', ')}`);
    if (!c0) return NEXT;
    const s = new Scope(sc); if (f) f.scope = s;
    let c = NEXT;
    if (n.arrow) c = this.list(c0.body, s);
    else { this.hoist(n.cases.flatMap(x => x.body), s); for (let i = k; i < n.cases.length && !c; i++) for (const st of n.cases[i].body){ c = this.exec(st, s); if (c) break; } }
    if (f) f.scope = sc;
    if (c === BRK && !this.label) return NEXT;
    return c;
  }
  tryStmt(n, sc){
    const f = this.frame, depth = this.frames.length;
    let c = NEXT, err = null;
    const mute = this.mute;
    try { c = this.block(n.body.body, sc); }
    catch (e){
      if (e instanceof LimitError || !(e instanceof RtError || e instanceof Thrown) || e.fatal) throw e;
      this.frames.length = depth; this.mute = mute; if (f) f.scope = sc;
      err = e;
      const v = e instanceof Thrown ? e.value : this.excObject(e);
      const h = n.catches.find(h => this.catches(h, v));
      if (h){
        err = null;
        if (e.__line !== undefined) delete e.__line;
        const s = new Scope(sc); if (f) f.scope = s;
        this.bindCatch(h, v, s);
        this.at(h.line);
        this.emit('EXPR', h.line, `caught ${this.short(v)}`);
        const outer = this.caught; this.caught = e instanceof Thrown ? e : new Thrown(v, e.message);
        try { c = this.block(h.body.body, s); } catch (e2){ if (e2 instanceof LimitError) throw e2; err = e2; this.frames.length = depth; this.mute = mute; }
        this.caught = outer;
        if (f) f.scope = sc;
      }
    }
    if (n.fin){
      const rv = this.retv, lb = this.label;
      const c2 = this.block(n.fin.body, sc);
      if (c2) return c2;
      this.retv = rv; this.label = lb;
    }
    if (err) throw err;
    return c;
  }
}

/* ---------- choosing the method LeetCode would call ---------- */
function pickEntry(cands, all, wanted){
  if (wanted){ const w = cands.find(c => c.name === wanted); if (w) return w; }
  const size = fn => { let n = 0; walk(fn.body, () => n++); return n; };
  const called = new Set();
  for (const c of all) walk(c.fn.body, n => { if (n.type === 'Call' || n.type === 'MRef'){ const nm = n.type === 'MRef' ? n.name : n.f.name; if (nm && nm !== c.name) called.add(nm); } });
  const free = cands.filter(c => !called.has(c.name)), from = free.length ? free : cands;
  return from.reduce((a, b) => size(b.fn) > size(a.fn) ? b : a);
}

const exportObj = { Exec, Scope, LV, Cell, FieldLV, ItemLV, TupLV, ObjLV, CClass, Fn, NativeFn, Thrown, NEXT, BRK, CONT, RET, walk, arithNames, pickEntry };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.CLikeExec = exportObj;
})();
