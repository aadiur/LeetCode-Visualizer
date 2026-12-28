"use strict";
(function(){
/* ===================== EXECUTION TRACE (language-neutral) =====================
   Every language engine reports steps to a TraceRecorder. A step is one normalized
   event plus the delta it made to the program state (heap objects, stack frames).
   Full states are stored only at periodic checkpoints, so memory grows with what
   changed, not with heap size x steps. Trace (bottom) plays a recording back.

   State shape, shared by all languages and read by the renderer:
     { heap: { id: node }, frames: [{ name, line, vars, isGlobal? }] }
     node: {type:'list'|'set',id,items:[{id,value}],hint} | {type:'dict',id,entries:[{id,key,value}]}
         | {type:'tuple',id,values} | {type:'object',id,className,shape,attrs}
     value: primitive | {__ref:id} | {__lit:text,t:type} | {__func:name} | {__class:name}      */
const RT = typeof require !== 'undefined' ? require('./runtime.js') : self.PyRuntime;
const { PyList, PyDict, PySet, PyObject, PyTuple, PyClass, PyFunction } = RT;

const DEFAULT_LIMITS = {
  maxSteps: 10000,        // recorded steps (history length)
  maxOps: 3000000,        // executed statements, including ones that record nothing
  maxMs: 6000,            // wall clock
  maxDepth: 400,          // user call depth
  maxCells: 200000,       // values reachable in one state
  maxHistoryCells: 6000000, // values stored over the whole recording
  maxCheckpoints: 120,
  checkpointEvery: 100,
};

class LimitError extends Error {
  constructor(limit, message){ super(message); this.name = 'LimitError'; this.limit = limit; }
}

// Normalized event types. `kind` is the compact label the UI shows.
const EVENT_TYPES = {
  START:'program_start', END:'program_end', ASSIGN:'assign', DECLARE:'declare', IF_CHECK:'branch',
  LOOP_START:'loop_start', LOOP_CHECK:'loop_check', LOOP_ITER:'loop_iter',
  PUSH:'container_add', POP:'container_remove', UPDATE:'container_update', SORT:'reorder',
  CALL:'call', RETURN:'return', BREAK:'break', CONTINUE:'continue', EXPR:'line', ERROR:'exception',
};

const POINTER_KEYS = { list: ['neighbors','children','edges'] };
function shapeOf(attrs){
  if (attrs.has('left') && attrs.has('right')) return 'tree';
  if (attrs.has('next')) return 'linked_list';
  for (const k of POINTER_KEYS.list){ const v = attrs.get(k); if (v instanceof PyList) return 'graph'; }
  return 'object';
}

class TraceRecorder {
  // roots(): [{name, line, vars: iterable of [name, value], isGlobal}], outermost first
  constructor(opts){
    this.limits = Object.assign({}, DEFAULT_LIMITS, opts.limits);
    for (const k in this.limits) if (this.limits[k] === undefined) this.limits[k] = DEFAULT_LIMITS[k];
    this.roots = opts.roots;
    this.prim = opts.prim || (v => v);         // language hook: runtime value -> display value
    this.events = []; this.deltas = []; this.checkpoints = [];
    this.heap = new Map(); this.frames = [];
    this.refs = new Map();
    this.every = this.limits.checkpointEvery;
    this.historyCells = 0;
    this.ops = 0; this.t0 = Date.now(); this.lastLine = null;
    this.out = '';
    this.pendingAccess = [];
    this.stats = {};   // container id -> operation counts
    this.ptr = {};     // container id (or 's:'+text) -> { indexVariable: 1 }
    this.verify = !!opts.verify; // tests: check the version shortcut against a full comparison
  }

  tick(line){
    if (line !== undefined && line !== null) this.lastLine = line;
    if (++this.ops > this.limits.maxOps)
      throw new LimitError('operations', `Stopped after ${this.limits.maxOps} executed statements (operation limit). Possible infinite loop.`);
    if ((this.ops & 255) === 0) this.checkTime();
  }
  checkTime(){
    if (Date.now() - this.t0 > this.limits.maxMs)
      throw new LimitError('time', `Execution exceeded the time limit (${this.limits.maxMs} ms). Possible infinite loop.`);
  }

  stat(id, key){
    const s = this.stats[id] || (this.stats[id] = {});
    s[key] = (s[key] || 0) + 1;
  }
  // A loop is visiting this element. Not an indexed read, so it does not count as one.
  visit(target, index, names){ this.access(target, index, 0, names, true); }
  // An element was read (w=0) or written (w=1). names: variables that formed the index.
  access(target, index, w, names, passive){
    const id = typeof target === 'string' ? 's:' + target : target.id;
    if (typeof target !== 'string' && !passive) this.stat(id, w ? 'set' : 'get');
    if (this.pendingAccess.length < 48) this.pendingAccess.push([id, index, w ? 1 : 0]);
    if (typeof target === 'string' && !this.ptr[id]) this.ptr[id] = {};
    if (names && names.length){
      const p = this.ptr[id] || (this.ptr[id] = {});
      for (const n of names) p[n] = 1;
    }
  }

  value(v){
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
    if (v instanceof PyList || v instanceof PyDict || v instanceof PySet || v instanceof PyObject || v instanceof PyTuple) return this.ref(v);
    if (v instanceof PyFunction) return { __func: v.name };
    if (v instanceof PyClass) return { __class: v.name };
    const p = this.prim(v);
    if (p !== null && typeof p === 'object' && p.heapObject) return this.ref(p.heapObject);
    return p === undefined ? null : p;
  }
  ref(v){
    if (!this.live.has(v.id)){ this.live.set(v.id, null); this.queue.push(v); }
    let r = this.refs.get(v.id);
    if (!r){ r = { __ref: v.id }; this.refs.set(v.id, r); }
    return r;
  }

  node(v){
    const prev = this.heap.get(v.id);
    const ver = v.ver;
    // Unchanged container of plain values: nothing below it to visit either.
    if (prev && prev._leaf && ver !== undefined && prev._ver === ver && !this.verify) return prev;
    let node, cells;
    if (v instanceof PyList || v instanceof PySet){
      const src = v.items, n = src.length;
      cells = n;
      let same = !!prev && prev.items.length === n && prev.hint === (v.roleHint || null);
      let leaf = true;
      const vals = new Array(n);
      for (let i = 0; i < n; i++){
        const x = this.value(src[i].value);
        vals[i] = x;
        if (x !== null && typeof x === 'object' && '__ref' in x) leaf = false;
        if (same && (prev.items[i].id !== src[i].id || !sameValue(prev.items[i].value, x))) same = false;
      }
      if (same){ if (this.verify && prev._leaf && prev._ver !== ver) {/* bumped but equal: fine */} hide(prev, ver, leaf); return prev; }
      if (this.verify && prev && prev._leaf && prev._ver === ver) throw new Error('trace: container changed without a version bump');
      node = { type: v instanceof PyList ? 'list' : 'set', id: v.id, hint: v.roleHint || null, items: src.map((it, i) => ({ id: it.id, value: vals[i] })) };
      hide(node, ver, leaf);
    } else if (v instanceof PyDict){
      cells = v.entries.length * 2;
      let same = !!prev && prev.entries.length === v.entries.length, leaf = true;
      const ents = v.entries.map((e, i) => {
        const key = this.value(e.key), value = this.value(e.value);
        if ((key !== null && typeof key === 'object' && '__ref' in key) || (value !== null && typeof value === 'object' && '__ref' in value)) leaf = false;
        if (same){ const p = prev.entries[i]; if (p.id !== e.id || !sameValue(p.key, key) || !sameValue(p.value, value)) same = false; }
        return { id: e.id, key, value };
      });
      if (same){ hide(prev, ver, leaf); return prev; }
      if (this.verify && prev && prev._leaf && prev._ver === ver) throw new Error('trace: dict changed without a version bump');
      node = { type: 'dict', id: v.id, isDefaultdict: !!v.defaultFactory, entries: ents };
      hide(node, ver, leaf);
    } else if (v instanceof PyTuple){
      cells = v.values.length;
      const values = v.values.map(x => this.value(x));
      if (prev && prev.values.length === values.length && prev.values.every((p, i) => sameValue(p, values[i]))) return prev;
      node = { type: 'tuple', id: v.id, values };
    } else {
      cells = v.attrs.size;
      const attrs = {}; let same = !!prev, n = 0;
      for (const [k, x] of v.attrs){
        const r = this.value(x);
        attrs[k] = r; n++;
        if (same && !(Object.prototype.hasOwnProperty.call(prev.attrs, k) && sameValue(prev.attrs[k], r))) same = false;
      }
      if (same && Object.keys(prev.attrs).length === n) return prev;
      node = { type: 'object', id: v.id, className: v.klass.name, plain: !!v.klass.plain, shape: shapeOf(v.attrs), attrs };
    }
    this.historyCells += cells + 1;
    return node;
  }

  capture(){
    this.live = new Map(); this.queue = [];
    const frames = [];
    const roots = this.roots();
    for (let i = 0; i < roots.length; i++){
      const r = roots[i], prev = this.frames[i];
      const vars = {}; let n = 0;
      let same = !!prev && prev.name === r.name && prev.line === r.line && prev.uid === r.uid;
      for (const [k, v] of r.vars){
        const x = this.value(v);
        vars[k] = x; n++;
        if (same && !(Object.prototype.hasOwnProperty.call(prev.vars, k) && sameValue(prev.vars[k], x))) same = false;
      }
      if (same && Object.keys(prev.vars).length === n) frames.push(prev);
      else {
        const f = { name: r.name, line: r.line, vars, uid: r.uid };
        if (r.isGlobal) f.isGlobal = true;
        frames.push(f); this.historyCells += n + 1;
      }
    }
    const changed = {}; let any = false, visited = 0;
    for (let q = 0; q < this.queue.length; q++){
      const v = this.queue[q];
      const node = this.node(v);
      visited += 1 + (node.items ? node.items.length : 0);
      if (visited > this.limits.maxCells)
        throw new LimitError('memory', `The program state grew past ${this.limits.maxCells} values (memory limit).`);
      this.live.set(v.id, node);
      if (this.heap.get(v.id) !== node){ changed[v.id] = node; any = true; }
    }
    const gone = [];
    for (const id of this.heap.keys()) if (!this.live.has(id)) gone.push(id);
    let keep = 0;
    while (keep < frames.length && keep < this.frames.length && frames[keep] === this.frames[keep]) keep++;
    const delta = { keep, push: frames.slice(keep) };
    if (any) delta.set = changed;
    if (gone.length) delta.del = gone;
    this.heap = this.live; this.frames = frames;
    return delta;
  }

  record(kind, line, desc, extra){
    const i = this.events.length;
    if (i >= this.limits.maxSteps && kind !== 'ERROR' && kind !== 'END')
      throw new LimitError('steps', `Stopped after ${this.limits.maxSteps} steps (step limit). Possible infinite loop, or an input too large to trace.`);
    if (this.historyCells > this.limits.maxHistoryCells && kind !== 'ERROR' && kind !== 'END')
      throw new LimitError('history', `The recording reached its history limit (${this.limits.maxHistoryCells} stored values). Try a smaller input.`);
    if ((i & 15) === 0) this.checkTime();
    const delta = this.capture();
    const ev = Object.assign({ idx: i, kind, type: EVENT_TYPES[kind] || 'line', line, desc, depth: this.frames.length - 1, outLen: this.out.length }, extra);
    if (this.pendingAccess.length){ ev.access = this.pendingAccess; this.pendingAccess = []; }
    this.events.push(ev); this.deltas.push(delta);
    if (i % this.every === 0){
      this.checkpoints.push({ i, heap: Object.fromEntries(this.heap), frames: this.frames });
      if (this.checkpoints.length > this.limits.maxCheckpoints){
        this.every *= 2;
        this.checkpoints = this.checkpoints.filter(c => c.i % this.every === 0);
      }
    }
    return ev;
  }

  // Plain data: safe to post from a worker.
  data(){ return { events: this.events, deltas: this.deltas, checkpoints: this.checkpoints, out: this.out, ptr: this.ptr, stats: this.stats }; }
}
function hide(node, ver, leaf){
  Object.defineProperty(node, '_ver', { value: ver, writable: true, configurable: true, enumerable: false });
  Object.defineProperty(node, '_leaf', { value: leaf, writable: true, configurable: true, enumerable: false });
}
function sameValue(a, b){
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a !== a && b !== b;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if ('__ref' in a || '__ref' in b) return a.__ref === b.__ref;
  if ('__lit' in a) return a.__lit === b.__lit && a.t === b.t;
  if ('__func' in a) return a.__func === b.__func;
  return a.__class !== undefined && a.__class === b.__class;
}

function outputLines(buf){
  if (buf === '') return [];
  const parts = buf.split('\n');
  if (buf.endsWith('\n')) parts.pop();
  return parts;
}

/* ---------- playback ---------- */
class Step {
  constructor(trace, ev){ Object.assign(this, ev); Object.defineProperty(this, '_trace', { value: trace, enumerable: false }); }
  get world(){ return this._trace.stateAt(this.idx); }
  get output(){ return outputLines(this._trace.data.out.slice(0, this.outLen)); }
}
class Trace {
  constructor(data){
    this.data = data;
    this.steps = data.events.map(ev => new Step(this, ev));
    this.cache = new Map();
  }
  get length(){ return this.steps.length; }
  // State after step i. Seeks from the nearest earlier cached state or checkpoint.
  stateAt(i){
    if (this.cache.has(i)) return this.cache.get(i);
    let from = null, at = -1;
    for (const c of this.data.checkpoints){ if (c.i > i) break; from = c; at = c.i; }
    for (const [j, w] of this.cache) if (j < i && j > at){ from = w; at = j; }
    let heap = from ? Object.assign({}, from.heap) : {};
    let frames = from ? from.frames : [];
    for (let j = at + 1; j <= i; j++){
      const d = this.data.deltas[j];
      if (d.del) for (const id of d.del) delete heap[id];
      if (d.set) for (const id in d.set) heap[id] = d.set[id];
      if (d.keep !== frames.length || d.push.length) frames = frames.slice(0, d.keep).concat(d.push);
    }
    const w = { heap, frames };
    this.cache.set(i, w);
    if (this.cache.size > 24) this.cache.delete(this.cache.keys().next().value);
    return w;
  }
  // What step i changed, with before/after values.
  changesAt(i){
    const now = this.stateAt(i), was = i > 0 ? this.stateAt(i - 1) : { heap: {}, frames: [] };
    const out = [];
    const d = this.data.deltas[i];
    for (let f = was.frames.length - 1; f >= 0; f--)
      if (!now.frames[f] || now.frames[f].uid !== was.frames[f].uid) out.push({ op: 'scope_exit', frame: was.frames[f].name });
    for (let f = 0; f < now.frames.length; f++){
      const a = was.frames[f] && was.frames[f].uid === now.frames[f].uid ? was.frames[f] : null, b = now.frames[f];
      if (a === b) continue;
      if (!a) out.push({ op: 'scope_enter', frame: b.name });
      for (const k in b.vars){
        if (!a || !(k in a.vars)) out.push({ op: 'var_declare', frame: b.name, name: k, after: b.vars[k] });
        else if (!sameValue(a.vars[k], b.vars[k])) out.push({ op: 'var_update', frame: b.name, name: k, before: a.vars[k], after: b.vars[k] });
      }
    }
    for (const id in (d.set || {})){
      const a = was.heap[id], b = now.heap[id];
      if (!a){ out.push({ op: 'create', id: +id }); continue; }
      if (b.items){
        const old = new Map(a.items.map((it, k) => [it.id, [it, k]]));
        b.items.forEach((it, k) => {
          const o = old.get(it.id);
          if (!o) out.push({ op: 'insert', id: +id, item: it.id, index: k, after: it.value });
          else { if (!sameValue(o[0].value, it.value)) out.push({ op: 'update', id: +id, item: it.id, index: k, before: o[0].value, after: it.value }); old.delete(it.id); }
        });
        for (const [k, [it, ix]] of old) out.push({ op: 'remove', id: +id, item: k, index: ix, before: it.value });
      } else if (b.entries){
        const old = new Map(a.entries.map(e => [e.id, e]));
        for (const e of b.entries){
          const o = old.get(e.id);
          if (!o) out.push({ op: 'insert', id: +id, item: e.id, key: e.key, after: e.value });
          else { if (!sameValue(o.value, e.value)) out.push({ op: 'update', id: +id, item: e.id, key: e.key, before: o.value, after: e.value }); old.delete(e.id); }
        }
        for (const e of old.values()) out.push({ op: 'remove', id: +id, item: e.id, key: e.key, before: e.value });
      } else if (b.attrs){
        for (const k in b.attrs) if (!sameValue(a.attrs[k] === undefined ? null : a.attrs[k], b.attrs[k]) || !(k in a.attrs))
          out.push({ op: 'field', id: +id, name: k, before: a.attrs[k], after: b.attrs[k] });
      }
    }
    return out;
  }
}

const exportObj = { TraceRecorder, Trace, LimitError, DEFAULT_LIMITS, EVENT_TYPES, outputLines, sameValue, shapeOf };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.VizTrace = exportObj;
})();
