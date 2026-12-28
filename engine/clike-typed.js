"use strict";
(function(){
/* ===================== C++ AND JAVA EXPRESSIONS AND CLASSES =====================
   What the two statically typed languages share. Library types and everything that differs
   (value semantics, pointers, streams; boxing, strings, collections) is in lang-cpp / lang-java. */
const req = (f, g) => typeof require !== 'undefined' ? require(f) : self[g];
const RT = req('./runtime.js', 'PyRuntime');
const CR = req('./clike-runtime.js', 'CLikeRuntime');
const X = req('./clike-exec.js', 'CLikeExec');
const { PyList, PyObject, PyTuple } = RT;
const { RtError, UNINIT, Num, ch, dbl, tag, isNumeric, raw, num, isChar, cast, arith, numCmp } = CR;
const { Exec, Scope, LV, Cell, FieldLV, ItemLV, TupLV, CClass, Fn, NativeFn } = X;

const NT = { int: 'int', long: 'long', short: 'short', byte: 'byte', char: 'char', double: 'double', float: 'float', bool: 'bool', boolean: 'bool', uint: 'uint', ulong: 'ulong', uchar: 'uchar', ushort: 'ushort' };

class Typed extends Exec {
  constructor(lang, ast, src, opts){
    super(lang, ast, src, opts);
    this.java = lang === 'java'; this.noValue = null;
    this.types = new Map();
  }
  compileError(m){ return new RtError('Compile error', m, true); }
  word(w){ return w; }

  /* ---------- types ---------- */
  numType(T){ return T && !T.p && !T.d && !T.arr && !T.fn ? NT[T.n] || null : null; }
  conv(T, v){
    if (!T || v === undefined) return v;
    const nt = this.numType(T);
    if (nt){
      if (v === UNINIT) return v;
      if (typeof v === 'boolean') return nt === 'bool' || this.java ? v : cast(nt, v);
      if (isNumeric(v)) return nt === 'int' && typeof v === 'number' && (v | 0) === v ? v : this.java && nt === 'bool' ? v : cast(nt, v, this.java);
      if (v === null && this.java) throw new RtError('NullPointerException', `Cannot convert null to ${T.n}`);
      if (nt === 'bool' && !this.java) return this.truthy(v);
      return v;
    }
    return this.convObj(T, v);
  }
  elemT(T){ const E = Object.assign({}, T); E.d = T.d - 1; return E; }
  // Evaluate with a known target type: brace lists, copies, implicit conversions.
  evalTo(T, n, sc){
    if (n.type === 'InitList') return this.build(T, n, sc);
    const v = this.eval(n, sc);
    return this.conv(T, !this.java && this.isCopied(v) && this.aliases(n) ? this.copy(v) : v);
  }
  isCopied(v){ return false; } copy(v){ return v; }
  aliases(n){ // does the value belong to something else (so C++ must copy it)?
    switch (n.type){ case 'Id': case 'Member': case 'Index': case 'Un': case 'Asg': case 'Upd': case 'Cond': case 'Comma': case 'Scope': return true; case 'Call': return this.wasRef; case 'Cast': return this.aliases(n.x); }
    return false;
  }

  /* ---------- names ---------- */
  lookup(name, sc){
    for (let s = sc; s; s = s.parent){
      const c = s.vars.get(name); if (c) return c;
      if (s.self !== undefined && s.self !== null){ const o = s.self.isPtr ? s.self.target() : s.self; if (o.attrs && o.attrs.has(name)) return this.fieldLV(o, name); }
      if (s.klass){ const st = s.klass.static_(name); if (st) return st; }
    }
    return null;
  }
  fieldLV(o, name){ const f = o.klass.field && o.klass.field(name); return new FieldLV(o, name, f ? f.T : null); }
  read(v, n){ if (v === UNINIT) throw new RtError(this.java ? 'Compile error' : 'Runtime error', `${this.txt(n)} is used before it has a value`, true); return v; }
  self(sc){ const s = sc.selfScope(); return s ? s.self : undefined; }
  classNamed(name, sc){
    for (let s = sc; s; s = s.parent) for (let k = s.klass; k; k = k.base) if (k.nested && k.nested.has(name)) return k.nested.get(name);
    return this.classes.get(name) || null;
  }
  findMethod(name, sc){ // unqualified call: enclosing classes, innermost first
    for (let s = sc; s; s = s.parent) if (s.klass){
      const m = s.klass.find(name); if (!m) continue;
      const o = s.self !== undefined ? s : s.selfScope(), self = o && o.self !== undefined ? o.self : null, me = self && self.isPtr ? self.target() : self;
      return { m: me && me.klass !== s.klass && me.klass.isA && me.klass.isA(s.klass) ? me.klass.find(name) : m, self }; // overridden methods win
    }
    return null;
  }

  /* ---------- places ---------- */
  lv(n, sc){
    switch (n.type){
      case 'Id': { const c = this.lookup(n.name, sc); if (!c) throw this.compileError(`'${n.name}' was not declared`); return c; }
      case 'Member': return this.memberLV(n, sc);
      case 'Index': return this.indexLV(n, sc);
      case 'Asg': this.assign(n, sc); return this.lv(n.l, sc);
      case 'Upd': if (n.prefix){ this.eval(n, sc); return this.lv(n.x, sc); } break;
      case 'Cond': return this.lv(this.truthy(this.eval(n.c, sc)) ? n.a : n.b, sc);
      case 'Call': { const r = this.rawCall(n, sc); return r instanceof LV ? r : new Cell(r); }
      case 'Scope': { const c = this.scopeLV(n, sc); if (c) return c; break; }
      case 'Un': if (n.op === '*' && !this.java) return this.derefLV(this.eval(n.x, sc), n); break;
      case 'Comma': this.eval(n.l, sc); return this.lv(n.r, sc);
    }
    return new Cell(this.eval(n, sc));
  }
  isPlace(n, sc){ return n.type === 'Id' ? !!this.lookup(n.name, sc) : n.type === 'Member' ? !(this.java && n.name === 'length') : n.type === 'Index' || (n.type === 'Un' && n.op === '*') || (n.type === 'Cond' && this.isPlace(n.a, sc) && this.isPlace(n.b, sc)); }
  nullAccess(n, name){
    if (this.java) return new RtError('NullPointerException', `Cannot ${n.type === 'Call' ? `invoke "${name}()"` : `read field "${name}"`} because "${this.txt(n.type === 'Call' ? n.f.o : n.o)}" is null`);
    return new RtError('Runtime error', `null pointer dereference: ${this.txt(n.type === 'Call' ? n.f.o : n.o)} is null when accessing '${name}'`, true);
  }
  memberLV(n, sc){
    const st = this.staticMember(n, sc); if (st) return st;
    let o = this.eval(n.o, sc);
    if (o === null) throw this.nullAccess(n, n.name);
    if (o.isPtr) o = o.target();
    if (o instanceof PyObject){
      if (o.attrs.has(n.name)) return this.fieldLV(o, n.name);
      const s = o.klass.static_ && o.klass.static_(n.name); if (s) return s;
    }
    if (o instanceof PyTuple && !this.java){ const i = n.name === 'first' ? 0 : n.name === 'second' ? 1 : -1; if (i >= 0) return new TupLV(o, i, o.ts && o.ts[i]); }
    return new Cell(this.member(o, n.name, n));
  }
  // `Type.name` where Type is a class, not a variable
  staticMember(n, sc){
    if (n.o.type !== 'Id' || this.lookup(n.o.name, sc)) return null;
    const k = this.classNamed(n.o.name, sc); if (!k) return null;
    const c = k.static_(n.name); if (!c) throw this.compileError(`${k.name} has no static member '${n.name}'`);
    return c;
  }

  /* ---------- expressions ---------- */
  eval(n, sc){
    switch (n.type){
      case 'Num': if (n.val === undefined) n.val = n.k === 'double' ? dbl(n.v) : n.k === 'float' || n.k === 'uint' || n.k === 'ulong' ? cast(n.k, n.v) : n.v; return n.val;
      case 'Str': return n.v;
      case 'Chr': return ch(n.v);
      case 'Bool': return n.v;
      case 'Null': return null;
      case 'Id': {
        const c = this.lookup(n.name, sc);
        if (c){ const v = c.get(); return v === UNINIT ? this.read(v, n) : v; }
        const v = this.ident(n.name, sc);
        if (v !== undefined) return v;
        throw this.compileError(`'${n.name}' was not declared`);
      }
      case 'This': { if (n.of){ for (let s = sc; s; s = s.parent) if (s.self && s.klass && s.klass.name === n.of) return s.self; } const v = this.self(sc); if (v === undefined) throw this.compileError("'this' is not available here"); return v; }
      case 'Bin': return this.binop(n.op, this.eval(n.l, sc), this.eval(n.r, sc), n);
      case 'Log': { const l = this.truthy(this.eval(n.l, sc)); return n.op === '&&' ? l && this.truthy(this.eval(n.r, sc)) : l || this.truthy(this.eval(n.r, sc)); }
      case 'Cond': { const c = this.truthy(this.eval(n.c, sc)), a = this.eval(c ? n.a : n.b, sc); return this.condType(a, c ? n.b : n.a); }
      case 'Comma': this.eval(n.l, sc); return this.eval(n.r, sc);
      case 'Member': return this.read(this.memberLV(n, sc).get(), n);
      case 'Index': return this.read(this.indexLV(n, sc, true).get(), n);
      case 'Call': { const r = this.rawCall(n, sc); if (r instanceof LV){ this.wasRef = true; return this.read(r.get(), n); } this.wasRef = false; return r; }
      case 'Asg': return this.assign(n, sc);
      case 'Upd': {
        const lv = this.lv(n.x, sc), cur = this.read(lv.get(), n.x), d = n.op === '++' ? 1 : -1;
        let v;
        if (isNumeric(cur)) v = cast(tag(cur), arith('+', cur, d, this.java), this.java);
        else if (cur === null && this.java) throw new RtError('NullPointerException', `${this.txt(n.x)} is null`);
        else v = this.step(cur, d, n);
        lv.set(v); this.updated = v;
        return n.prefix ? v : cur;
      }
      case 'Un': return this.unary(n, sc);
      case 'Cast': { const T = n.T, v = this.eval(n.x, sc); return this.castTo(T, v, n); }
      case 'Fn': return this.lambda(n, sc);
      case 'New': case 'NewArr': return this.create(n, sc);
      case 'SwitchX': { const c = this.switchStmtValue(n, sc); return c; }
      default: return this.evalMore(n, sc);
    }
  }
  condType(a, other){ // 1 : 2.0 has one common type
    if (typeof a === 'number' && Number.isInteger(a) && other.type === 'Num' && other.k !== 'int') return cast(other.k, a, this.java);
    return a;
  }
  castTo(T, v){ return this.conv(T, v); }
  unary(n, sc){
    if (n.op === '!'){ const v = this.eval(n.x, sc); return !this.truthy(v); }
    const v = this.eval(n.x, sc);
    if (n.op === '-' && isNumeric(v)){
      if (v instanceof Num && (v.t === 'double' || v.t === 'float')) return v.t === 'double' ? dbl(-v.v) : new Num('float', -v.v);
      if (typeof v === 'number' && !Number.isInteger(v)) return -v;
      return arith('-', 0, v, this.java);
    }
    if (n.op === '+') return RANK1(v) ? num(v) : v;
    if (n.op === '~') return arith('^', v, -1, this.java);
    return this.unaryMore(n, v, sc);
  }
  unaryMore(n){ throw this.compileError(`Unsupported operator '${n.op}'`); }
  binop(op, a, b, n){
    if (typeof a === 'number' && typeof b === 'number'){
      switch (op){ case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b; case '==': return a === b; case '!=': return a !== b; }
      return arith(op, a, b, this.java);
    }
    const na = isNumeric(a) || typeof a === 'boolean', nb = isNumeric(b) || typeof b === 'boolean';
    if (na && nb){
      if (op === '==' || op === '!=' || op === '<' || op === '>' || op === '<=' || op === '>=') return numCmp(op, a, b);
      if (this.java && typeof a === 'boolean') return op === '&' ? a && b : op === '|' ? a || b : a !== b;
      return arith(op, a, b, this.java);
    }
    return this.binopObj(op, a, b, n);
  }

  /* ---------- assignment ---------- */
  assign(n, sc){
    if (n.op === '='){
      if (this.java || n.r.type === 'InitList'){ const lv = this.lv(n.l, sc); return this.store(lv, this.evalTo(this.targetT(lv), n.r, sc)); }
      let v = this.eval(n.r, sc); // C++17 evaluates the right side first
      if (this.isCopied(v) && this.aliases(n.r)) v = this.copy(v);
      const lv = this.lv(n.l, sc);
      return this.store(lv, this.conv(this.targetT(lv), v));
    }
    const op = n.op.slice(0, -1);
    const lv = this.lv(n.l, sc), cur = this.read(lv.get(), n.l), r = this.eval(n.r, sc);
    const v = this.compound(op, cur, r, n);
    if (v === lv) return lv.get();
    lv.set(isNumeric(cur) && isNumeric(v) ? cast(tag(cur), v, this.java) : v);
    return lv.get();
  }
  compound(op, cur, r, n){ return this.binop(op, cur, r, n); }
  targetT(lv){ // declared type, or else the type of the number already there
    if (lv.T) return lv.T;
    const t = tag(lv.get()); return t && t !== 'string' && t !== 'bool' ? { n: t } : null;
  }
  store(lv, v){ lv.set(v); return v; }

  /* ---------- declarations ---------- */
  declare(n, d, sc){
    const T = d.T || n.T;
    if (d.names) return this.destructure(d, sc, n);
    if (n.T && n.T.st && !this.java){ if (!d._static) d._static = new Cell(this.initial(d, T, sc, true), T, d.name); sc.vars.set(d.name, d._static); return; }
    if (T.r && !this.java){ const pre = this.prep(d.init || d.args[0], sc); sc.vars.set(d.name, pre.lv || new Cell(this.conv(T, pre.v), T, d.name)); this.emit('ASSIGN', d.line, `${d.name} refers to ${this.txt(d.init || d.args[0])}`, { vars: [d.name] }); return; }
    const c = new Cell(UNINIT, T, d.name);
    if (d.init && d.init.type === 'Fn') sc.vars.set(d.name, c);
    let v = this.initial(d, T, sc, false);
    if (v instanceof Fn && v.name === '(lambda)') v.name = d.name;
    c.v = v; sc.vars.set(d.name, c);
    this.emit(d.init || d.args ? 'ASSIGN' : 'DECLARE', d.line, v === UNINIT ? `declare ${d.name}` : `${d.name} = ${this.short(v)}`, { vars: [d.name] });
  }
  initial(d, T, sc, zero){
    if (d.init) return this.evalTo(T, d.init, sc);
    return zero ? this.def(T, true) : UNINIT;
  }

  /* ---------- calls ---------- */
  prep(n, sc){
    if (n.type === 'InitList') return { n, sc, init: true };
    if (this.isPlace(n, sc)){ const lv = this.lv(n, sc); return { lv, v: this.read(lv.get(), n), ref: true, n }; }
    if (n.type === 'Call'){ const r = this.rawCall(n, sc); if (r instanceof LV) return { lv: r, v: this.read(r.get(), n), ref: true, n }; return { v: r, n }; }
    return { v: this.eval(n, sc), n };
  }
  cellFor(p, a){
    const T = p.T;
    if (a.init) return new Cell(this.evalTo(T, a.n, a.sc), T, p.name);
    if (T && T.r && a.lv) return a.lv;
    return new Cell(this.conv(T, a.ref && this.isCopied(a.v) ? this.copy(a.v) : a.v), T, p.name);
  }
  score(T, a){
    if (a.init) return 1;
    const v = a.v, nt = this.numType(T), t = tag(v);
    if (nt) return t === nt ? 4 : t && t !== 'string' ? (CR.RANK[nt] >= CR.RANK[t] ? 2 : this.java ? -9 : 1) : -9;
    if (typeof v === 'string') return /^string$/i.test(T.n) || (T.n === 'char' && T.p) ? 4 : /^(Object|CharSequence|auto)$/.test(T.n) || this.isGeneric(T) ? 1 : -9;
    if (t) return /^(Integer|Long|Double|Character|Boolean|Object|auto)$/.test(T.n) || this.isGeneric(T) ? 1 : -9;
    if (v === null) return T.p || this.java ? 1 : -9;
    return this.scoreObj(T, v);
  }
  isGeneric(T){ return /^[A-Z]\w?$/.test(T.n); }
  pick(cands, args, name){
    const n = args.length;
    let ok = cands.filter(f => { const ps = f.params, rest = ps.length && ps[ps.length - 1].rest; return rest ? n >= ps.length - 1 : n <= ps.length && ps.slice(n).every(p => p.def); });
    if (!ok.length) throw this.compileError(`${name}(...) does not take ${n} argument${n === 1 ? '' : 's'}`);
    if (ok.length === 1) return ok[0];
    const sc = f => args.reduce((s, a, i) => s + (f.params[i] && f.params[i].T && !f.params[i].rest ? this.score(f.params[i].T, a) : 0), 0);
    return ok.reduce((a, b) => sc(b) > sc(a) ? b : a);
  }
  cells(fn, args){
    const out = [], ps = fn.params;
    for (let i = 0; i < ps.length; i++){
      const p = ps[i];
      if (p.rest){
        const more = args.slice(i);
        if (more.length === 1 && more[0].v instanceof PyList && more[0].v.identity){ out.push(new Cell(more[0].v, p.T, p.name)); break; }
        const T = Object.assign({}, p.T, { d: (p.T.d || 0) + 1 }), l = new PyList(more.map(a => this.cellFor(p, a).get())); l.et = p.T; l.identity = true;
        out.push(new Cell(l, T, p.name)); break;
      }
      if (i < args.length) out.push(this.cellFor(p, args[i]));
      else if (p.def) out.push(new Cell(this.evalTo(p.T, p.def, fn.scope || this.globals), p.T, p.name));
    }
    return out;
  }
  bind(fn, cells, sc){ fn.params.forEach((p, i) => { if (p.name && cells[i]) sc.vars.set(p.name, cells[i]); }); }
  callOver(cands, self, args, line, name){ const f = this.pick(cands, args, name); return this.invoke(f, f.static ? null : self, this.cells(f, args), line); }
  // Call a function value with ready-made values (library callbacks).
  call(f, args, line){
    if (f === null || f === undefined) throw this.java ? new RtError('NullPointerException', 'the function is null') : new RtError('Runtime error', 'bad_function_call', true);
    if (f instanceof NativeFn) return f.fn.call(this, args.map(a => a instanceof LV ? a.get() : a), null, line);
    const pre = args.map(a => a instanceof LV ? { lv: a, v: a.get() } : { v: a });
    if (f instanceof Fn){ if (f.params.length !== args.length && !f.params.some(p => p.def || p.rest)) throw this.compileError(`${f.name || 'the lambda'} takes ${f.params.length} arguments, not ${args.length}`); return this.invoke(f, f.self === undefined ? null : f.self, this.cells(f, pre), line); }
    if (f instanceof PyObject){ const m = this.functorOf(f, args.length); if (m) return this.callOver(m, this.selfRef(f), pre, line, f.klass.name); }
    throw this.compileError(`${this.short(f)} is not a function`);
  }
  selfRef(o){ return o; }
  returned(x, sc){
    const fn = this.frame && this.frame.fn;
    if (fn && fn.ret && fn.ret.r && !this.java) return this.lv(x, sc);
    const T = fn && fn.ret;
    if (x.type === 'Id' && !this.java){ // returning a local moves it
      for (let s = sc; s; s = s.parent){ const c = s.vars.get(x.name); if (c){ if (c instanceof Cell && !c.keep) return this.conv(T, this.read(c.get(), x)); break; } if (s === this.frame.base) break; }
    }
    return this.evalTo(T, x, sc);
  }
  rawCall(n, sc){
    const f = n.f;
    if (f.type === 'Id'){
      const c = this.lookup(f.name, sc);
      if (c){ const v = this.read(c.get(), f); return this.callValue(v, n, sc); }
      const m = this.findMethod(f.name, sc);
      if (m) return this.callOver(m.m, m.self, n.args.map(a => this.prep(a, sc)), n.line, f.name);
      const g = this.funcs.get(f.name);
      if (g) return this.callOver(g, null, n.args.map(a => this.prep(a, sc)), n.line, f.name);
      return this.func(f.name, n, sc);
    }
    if (f.type === 'Super' || f.type === 'This') return this.ctorCall(f.type, n, sc);
    if (f.type === 'Member'){
      if (f.o.type === 'Super'){ const s = sc.selfScope(), m = s.klass.base && s.klass.base.find(f.name); if (!m) return this.superCall(f.name, s.self, n, sc); return this.callOver(m, s.self, n.args.map(a => this.prep(a, sc)), n.line, f.name); }
      if (f.o.type === 'Id' && !this.lookup(f.o.name, sc)){
        const k = this.classNamed(f.o.name, sc);
        if (k){ const m = k.find(f.name); if (m) return this.callOver(m, null, n.args.map(a => this.prep(a, sc)), n.line, f.name); return this.classCall(k, f.name, n, sc); }
        const r = this.staticCall(f.o.name, f.name, n, sc); if (r !== undefined) return r;
      }
      const olv = this.isPlace(f.o, sc) ? this.lv(f.o, sc) : null;
      let o = olv ? this.read(olv.get(), f.o) : this.eval(f.o, sc);
      if (o === null) throw this.nullAccess(n, f.name);
      const self = o;
      if (o.isPtr && f.arrow !== false && (f.arrow || this.java || o === this.self(sc))) o = o.target();
      if (o instanceof PyObject){
        const m = o.klass.find && o.klass.find(f.name);
        if (m) return this.callOver(m, this.selfRef(o), n.args.map(a => this.prep(a, sc)), n.line, f.name);
        if (o.attrs.has(f.name) && !this.java) return this.callValue(o.attrs.get(f.name), n, sc);
      }
      return this.method(o, f.name, n, sc, olv, self);
    }
    if (f.type === 'Scope') return this.scopeCall(n, sc);
    return this.callValue(this.eval(f, sc), n, sc);
  }
  callValue(v, n, sc){
    const args = n.args.map(a => this.prep(a, sc));
    if (v instanceof Fn) return this.callOver([v], null, args, n.line, v.name);
    if (v instanceof NativeFn) return v.fn.call(this, args.map(a => a.v), null, n.line);
    if (v instanceof PyObject){ const m = this.functorOf(v, args.length); if (m) return this.callOver(m, this.selfRef(v), args, n.line, v.klass.name); }
    if (v === null) throw new RtError('Runtime error', `${this.txt(n.f)} is an empty function`, true);
    throw this.compileError(`${this.txt(n.f)} is not a function`);
  }

  /* ---------- classes ---------- */
  hoist(stmts, sc){
    if (stmts._cls === undefined) stmts._cls = stmts.filter(s => s.type === 'Class' || s.type === 'Enum');
    if (stmts._cls.length) this.defineAll(stmts._cls, sc);
  }
  defineAll(nodes, sc, quiet){
    const made = [];
    for (const n of nodes){ if (n.type === 'Enum') this.defineEnum(n, sc); else made.push(this.defineClass(n, sc, null, quiet)); }
    const all = []; const add = k => { all.push(k); if (k.nested) for (const x of k.nested.values()) add(x); }; made.forEach(add);
    for (const k of all) this.linkClass(k);
    this.quietly(() => { for (const k of all) this.staticInit(k); });
    return made;
  }
  defineEnum(){ }
  defineClass(n, sc, outer, quiet){
    const k = new CClass(n.name, n); k.quiet = !!quiet;
    k.scope = new Scope(sc); k.scope.klass = k; k.outer = outer;
    if (outer) (outer.nested || (outer.nested = new Map())).set(n.name, k); else if (!n.anon) this.classes.set(n.name, k);
    if (outer && !this.classes.has(n.name)) this.classes.set(n.name, k);
    for (const m of n.members){
      if (m.type === 'Method') this.addMethod(k, m);
      else if (m.type === 'Field' && !m.static && n.kind !== 'interface') for (const d of m.decls) k.fields.push(Object.assign({}, d, { T: d.T || m.T }));
      else if (m.type === 'Init' && !m.static) k.fields.push({ name: null, block: m.body });
      else if (m.type === 'Class') this.defineClass(m, k.scope, k, quiet);
      else if (m.type === 'Enum') this.defineEnum(m, k.scope, k);
    }
    return k;
  }
  addMethod(k, m){
    const ctor = m.name === '<init>';
    const fn = new Fn(ctor ? k.name : m.name, m, k.scope, { owner: k, static: !!m.static, isCtor: ctor, pub: m.pub });
    if (ctor){ fn.before = function(sc, line){ this.prologue(fn, sc, line); }; if (!m.body.body.length || k.quiet) fn.quiet = true; }
    if (k.quiet) fn.quiet = true;
    k.add(m.name, fn);
  }
  linkClass(k){
    for (const B of k.node.bases || []){
      const b = this.classNamed(B.n, k.scope.parent) || this.builtinClass(B.n);
      if (!b) continue;
      if (b.node && b.node.kind === 'interface') (k.ifaces || (k.ifaces = [])).push(b); else k.base = b;
    }
    k.bases = k.base ? [k.base] : [];
  }
  builtinClass(){ return null; }
  staticInit(k){
    for (const m of k.node.members){
      const iface = k.node.kind === 'interface';
      if (m.type === 'Field' && (m.static || iface)) for (const d of m.decls){ const T = d.T || m.T, c = new Cell(this.def(T, true), T, d.name); c.keep = true; k.statics.set(d.name, c); }
    }
    for (const m of k.node.members){
      if (m.type === 'Field' && (m.static || k.node.kind === 'interface')) for (const d of m.decls){ if (d.init || d.args) k.statics.get(d.name).set(this.initial(d, d.T || m.T, k.scope, true)); }
      if (m.type === 'Init' && m.static) this.block(m.body.body, k.scope);
    }
  }
  construct(k, args, line, scope){
    if (k.node && k.node.kind === 'interface') throw this.compileError(`${k.name} is an interface and cannot be created`);
    const o = new PyObject(k);
    if (scope) o._scope = scope;
    this.presetFields(o, k);
    this.initObject(o, k, args, line);
    return o;
  }
  presetFields(o, k){ if (k.base) this.presetFields(o, k.base); for (const f of k.fields) if (f.name) o.attrs.set(f.name, this.java ? this.def(f.T, true) : UNINIT); }
  initObject(o, k, args, line){
    if (k.native){ k.native.call(this, o, args.map(a => a.v)); return; }
    const ctors = k.over.get('<init>');
    if (ctors){ const f = this.pick(ctors, args, k.name); this.invoke(f, this.selfRef(o), this.cells(f, args), line, k.name); return; }
    if (k.base) this.initObject(o, k.base, k.node.anon ? args : [], line);
    this.initFields(o, k, null, args);
    if (args.length && !k.node.anon){
      const fs = k.fields.filter(f => f.name);
      if (this.java || args.length > fs.length) throw this.compileError(`${k.name} has no constructor taking ${args.length} arguments`);
      args.forEach((a, i) => o.attrs.set(fs[i].name, this.cellFor({ T: Object.assign({}, fs[i].T, { r: false }) }, a).get()));
    }
  }
  objScope(o, k){ const s = new Scope(o._scope || k.scope); s.self = this.selfRef(o); s.klass = k; return s; }
}
function RANK1(v){ return v instanceof Num && CR.RANK[v.t] < 2; }

const exportObj = { Typed, NT };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.CLikeTyped = exportObj;
})();
