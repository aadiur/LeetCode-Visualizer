"use strict";
(function(){
/* ===================== RUNTIME OBJECT MODEL ===================== */
let __heapId = 1;
function nextId(){ return __heapId++; }
function resetIdCounter(){ __heapId = 1; }

class PyNone { toString(){ return 'None'; } }
const NONE = null; // use JS null to represent Python None throughout

class PyError extends Error {
  constructor(pyType, message){
    super(message);
    this.pyType = pyType; // 'IndexError', 'KeyError', 'TypeError', 'ZeroDivisionError', 'AttributeError', ...
    this.name = 'PyError';
  }
}

class BreakSignal { }
class ContinueSignal { }
class ReturnSignal { constructor(value){ this.value = value; } }

// A Python list. items = [{id, value}]
// `ver` counts mutations so the trace recorder can skip unchanged containers.
class PyList {
  constructor(values = [], role=null){
    this.id = nextId();
    this.ver = 0;
    this.items = values.map(v => ({ id: nextId(), value: v }));
    this.roleHint = role; // 'stack' | 'queue' | 'array' | null (explicit hint)
  }
  get length(){ return this.items.length; }
  get values(){ return this.items.map(it => it.value); }
  normIndex(i){
    let n = this.items.length;
    if (i < 0) i += n;
    return i;
  }
  get(i){
    const idx = this.normIndex(i);
    if (idx < 0 || idx >= this.items.length) throw new PyError('IndexError', 'list index out of range');
    return this.items[idx].value;
  }
  set(i, v){
    const idx = this.normIndex(i);
    if (idx < 0 || idx >= this.items.length) throw new PyError('IndexError', 'list assignment index out of range');
    this.items[idx].value = v; this.ver++;
  }
  push(v){ this.ver++; this.items.push({ id: nextId(), value: v }); }
  insert(i, v){
    this.ver++;
    let idx = i < 0 ? Math.max(0, this.items.length + i) : Math.min(i, this.items.length);
    this.items.splice(idx, 0, { id: nextId(), value: v });
  }
  pop(i){
    if (this.items.length === 0) throw new PyError('IndexError', this.roleHint === 'queue' ? 'pop from an empty deque' : 'pop from empty list');
    this.ver++;
    let idx = (i === undefined) ? this.items.length - 1 : this.normIndex(i);
    if (idx < 0 || idx >= this.items.length) throw new PyError('IndexError', 'pop index out of range');
    return this.items.splice(idx, 1)[0].value;
  }
  removeValue(v, eq){
    const idx = this.items.findIndex(it => eq(it.value, v));
    if (idx === -1) throw new PyError('ValueError', 'list.remove(x): x not in list');
    this.items.splice(idx, 1); this.ver++;
  }
  setItems(items){ this.items = items; this.ver++; }
  clone(){
    const l = new PyList([]);
    l.items = this.items.map(it => ({ id: nextId(), value: it.value }));
    l.roleHint = this.roleHint;
    l.et = this.et; l.identity = this.identity;
    return l;
  }
  slice(lower, upper, step){
    const n = this.items.length;
    step = step === null || step === undefined ? 1 : step;
    let start, stop;
    if (step > 0){
      start = lower === null || lower === undefined ? 0 : normSliceIdx(lower, n);
      stop = upper === null || upper === undefined ? n : normSliceIdx(upper, n);
    } else {
      start = lower === null || lower === undefined ? n - 1 : normSliceIdx(lower, n, true);
      stop = upper === null || upper === undefined ? -1 : normSliceIdx(upper, n, true);
    }
    const out = [];
    if (step > 0){ for (let i = start; i < stop && i < n; i += step) if (i>=0) out.push(this.items[i]); }
    else { for (let i = start; i > stop && i >= 0; i += step) if (i<n) out.push(this.items[i]); }
    const l = new PyList([]);
    l.items = out.map(it => ({ id: nextId(), value: it.value }));
    l.et = this.et; l.identity = this.identity;
    return l;
  }
}
function normSliceIdx(i, n, forNeg){
  if (i < 0) i += n;
  if (i < 0) i = forNeg ? -1 : 0;
  if (i > n) i = n;
  return i;
}

// Python dict - preserves insertion order, each entry has a stable id.
// `index` maps a key's canonical string to its entry, so lookups are O(1).
class PyDict {
  constructor(entries = []){ // entries: [[k,v], ...]
    this.id = nextId();
    this.ver = 0;
    this.entries = []; // {id, key, value}
    this.index = new Map();
    this.defaultFactory = null; // for defaultdict
    for (const [k,v] of entries) this.set(k, v);
  }
  static keyStr(k){ return keyStr(k); }
  entry(k){ return this.index.get(keyStr(k)); }
  has(k){ return this.index.has(keyStr(k)); }
  get(k){
    const e = this.entry(k);
    if (e) return e.value;
    if (this.defaultFactory){
      const v = this.defaultFactory();
      this.set(k, v);
      return v;
    }
    throw keyError(k);
  }
  set(k, v){
    this.ver++;
    const ks = keyStr(k), e = this.index.get(ks);
    if (e){ e.value = v; return; }
    const ne = { id: nextId(), key: k, value: v };
    this.index.set(ks, ne);
    this.entries.push(ne);
  }
  delete(k){
    const ks = keyStr(k), e = this.index.get(ks);
    if (!e) throw keyError(k);
    this.ver++;
    this.index.delete(ks);
    this.entries.splice(this.entries.indexOf(e), 1);
  }
  clear(){ this.ver++; this.entries = []; this.index.clear(); }
  get size(){ return this.entries.length; }
  keys(){ return this.entries.map(e => e.key); }
  values(){ return this.entries.map(e => e.value); }
  items(){ return this.entries.map(e => [e.key, e.value]); }
  clone(){
    const d = new PyDict([]);
    for (const e of this.entries) d.set(e.key, e.value);
    d.defaultFactory = this.defaultFactory; d.isCounter = this.isCounter;
    return d;
  }
}

// Canonical string of a key. Containers compare by content; objects (and containers
// marked `identity`, as in Java arrays and all JavaScript arrays) by identity.
let userKey = null; // hook: objects that define their own equality / hash
function setUserKey(fn){ userKey = fn; }
function keyStr(k){
  if (k === null) return 'None';
  switch (typeof k){
    case 'number': return 'n:' + (k === 0 ? 0 : k);
    case 'string': return 's:' + k;
    case 'boolean': return k ? 'n:1' : 'n:0';   // Python: True == 1
    case 'bigint': return 'n:' + k;
    case 'undefined': return 'undefined';
  }
  if (k instanceof PyList) return k.identity ? 'o:' + k.id : 'L:' + k.items.map(it => esc(keyStr(it.value))).join(',');
  if (k instanceof PyTuple) return 'T:' + k.values.map(x => esc(keyStr(x))).join(',');
  if (k instanceof PySet) return k.identity ? 'o:' + k.id : 'S:' + k.items.map(it => esc(keyStr(it.value))).sort().join(',');
  if (k instanceof PyDict) return k.identity ? 'o:' + k.id : 'D:' + k.entries.map(e => esc(keyStr(e.key)) + '=' + esc(keyStr(e.value))).sort().join(',');
  if (k.keyStr) return k.keyStr();
  if (k instanceof PyObject && userKey){ const u = userKey(k); if (u !== null) return u; }
  if (k.id === undefined) k.id = nextId();
  return 'o:' + k.id;
}
function esc(s){ return s.length + '|' + s; } // length prefix keeps nested keys unambiguous
let keyRepr = k => typeof k === 'string' ? "'" + k + "'" : String(k); // the interpreter supplies its own repr
function setKeyRepr(fn){ keyRepr = fn; }
function keyError(k){ const e = new PyError('KeyError', keyRepr(k)); e.key = k; return e; }

// Python set
class PySet {
  constructor(values = []){
    this.id = nextId();
    this.ver = 0;
    this.items = []; // {id, value}
    this.index = new Map();
    for (const v of values) this.add(v);
  }
  has(v){ return this.index.has(keyStr(v)); }
  add(v){
    const ks = keyStr(v);
    if (this.index.has(ks)) return false;
    const it = { id: nextId(), value: v };
    this.index.set(ks, it); this.items.push(it); this.ver++;
    return true;
  }
  discard(v){
    const ks = keyStr(v), it = this.index.get(ks);
    if (!it) return false;
    this.index.delete(ks); this.items.splice(this.items.indexOf(it), 1); this.ver++;
    return true;
  }
  remove(v){ if (!this.discard(v)) throw keyError(v); }
  clear(){ this.ver++; this.items = []; this.index.clear(); }
  get size(){ return this.items.length; }
  get values(){ return this.items.map(it=>it.value); }
  clone(){ return new PySet(this.values); }
}

// user-defined class
class PyClass {
  constructor(name, bases, methods){
    this.name = name;
    this.bases = bases || [];
    this.methods = methods; // Map<string, PyFunction>
  }
  findMethod(name){
    if (this.methods.has(name)) return this.methods.get(name);
    for (const b of this.bases){ const m = b.findMethod && b.findMethod(name); if (m) return m; }
    return null;
  }
  findStatic(name){ // {klass} that owns a class-level attribute
    if (this.statics && this.statics.has(name)) return this;
    for (const b of this.bases){ const o = b.findStatic && b.findStatic(name); if (o) return o; }
    return null;
  }
  isSubclassOf(k){ return this === k || this.bases.some(b => b.isSubclassOf && b.isSubclassOf(k)); }
}

// instance of a user class - heap object with attrs
class PyObject {
  constructor(klass){
    this.id = nextId();
    this.klass = klass;
    this.attrs = new Map(); // name -> value
  }
}

class PyFunction {
  constructor(name, params, body, closureEnv, selfBound=null){
    this.name = name;
    this.params = params;
    this.body = body;
    this.closureEnv = closureEnv;
    this.selfBound = selfBound; // for bound methods
    this.owner = null;          // class that defines it (super())
    this.wrap = null;           // 'static' | 'class' | 'property'
    this.isGenerator = false;
  }
  bind(self){
    const f = new PyFunction(this.name, this.params, this.body, this.closureEnv, self);
    f.owner = this.owner; f.wrap = this.wrap; f.isGenerator = this.isGenerator; f.base = this;
    return f;
  }
}

// A float whose value is integral. Non-integral floats are plain JS numbers; boxing the
// rest keeps Python's int/float distinction (4 / 2 is 2.0, not 2).
class PyFloat {
  constructor(v){ this.v = v; }
  valueOf(){ return this.v; }
  keyStr(){ return 'n:' + (this.v === 0 ? 0 : this.v); }
}
function mkFloat(x){ return Number.isInteger(x) ? new PyFloat(x) : x; }

class NativeFunction {
  constructor(name, fn){ this.name = name; this.fn = fn; }
}

class PyTuple {
  constructor(values){ this.id = nextId(); this.values = values; }
}

function createTreeNode(val=0, left=null, right=null, klass=null){
  const obj = new PyObject(klass || TREE_NODE_CLASS);
  obj.attrs.set('val', val);
  obj.attrs.set('left', left);
  obj.attrs.set('right', right);
  return obj;
}

function createListNode(val=0, next=null, klass=null){
  const obj = new PyObject(klass || LIST_NODE_CLASS);
  obj.attrs.set('val', val);
  obj.attrs.set('next', next);
  return obj;
}

const TREE_NODE_CLASS = new PyClass('TreeNode', [], new Map([
  ['__init__', new NativeFunction('__init__', (args, kw = {}) => {
    const self = args[0];
    const val = args.length > 1 && args[1] !== undefined ? args[1] : kw.val !== undefined ? kw.val : 0;
    const left = args.length > 2 && args[2] !== undefined ? args[2] : kw.left !== undefined ? kw.left : null;
    const right = args.length > 3 && args[3] !== undefined ? args[3] : kw.right !== undefined ? kw.right : null;
    self.attrs.set('val', val);
    self.attrs.set('left', left);
    self.attrs.set('right', right);
    return null;
  })]
]));

const LIST_NODE_CLASS = new PyClass('ListNode', [], new Map([
  ['__init__', new NativeFunction('__init__', (args, kw = {}) => {
    const self = args[0];
    const val = args.length > 1 && args[1] !== undefined ? args[1] : kw.val !== undefined ? kw.val : 0;
    const next = args.length > 2 && args[2] !== undefined ? args[2] : kw.next !== undefined ? kw.next : null;
    self.attrs.set('val', val);
    self.attrs.set('next', next);
    return null;
  })]
]));

function buildTree(values, treeClass=null){
  if (!values) return null;
  let rawList;
  if (values instanceof PyList) rawList = values.values;
  else if (Array.isArray(values)) rawList = values;
  else return null;

  if (rawList.length === 0 || rawList[0] === null || rawList[0] === undefined) return null;

  const root = createTreeNode(rawList[0], null, null, treeClass);
  const queue = [root];
  let i = 1;
  for (let q = 0; q < queue.length && i < rawList.length; q++){
    const curr = queue[q];
    if (i < rawList.length){
      const leftVal = rawList[i++];
      if (leftVal !== null && leftVal !== undefined){
        const leftNode = createTreeNode(leftVal, null, null, treeClass);
        curr.attrs.set('left', leftNode);
        queue.push(leftNode);
      } else {
        curr.attrs.set('left', null);
      }
    }
    if (i < rawList.length){
      const rightVal = rawList[i++];
      if (rightVal !== null && rightVal !== undefined){
        const rightNode = createTreeNode(rightVal, null, null, treeClass);
        curr.attrs.set('right', rightNode);
        queue.push(rightNode);
      } else {
        curr.attrs.set('right', null);
      }
    }
  }
  return root;
}

function buildList(values, klass=null){
  let head = null;
  for (let i = values.length - 1; i >= 0; i--) head = createListNode(values[i], head, klass);
  return head;
}

const exportObj = {
  nextId, resetIdCounter, NONE, PyError, BreakSignal, ContinueSignal, ReturnSignal,
  keyStr, setUserKey, PyFloat, mkFloat,
  PyList, PyDict, PySet, PyClass, PyObject, PyFunction, NativeFunction, PyTuple, setKeyRepr, keyError,
  TREE_NODE_CLASS, LIST_NODE_CLASS, createTreeNode, createListNode, buildTree, buildList
};
if (typeof module !== 'undefined') module.exports = exportObj;
else self.PyRuntime = exportObj;
})();
