"use strict";
(function(){
/* ===================== DATA-STRUCTURE DETECTOR =====================
   Decides how each value is drawn, from its runtime type, its reference structure and the
   operations performed on it. Variable names and problem titles are never consulted.
   meta = { stats, ptr }, recorded by TraceRecorder:
     stats[id]: operation counts (get, set, pushBack, popBack, pushFront, popFront, iter)
     ptr[id]:   names of the variables that were used to index that container */

function isRef(v){ return v !== null && typeof v === 'object' && '__ref' in v; }
function deref(v, heap){ return isRef(v) ? heap[v.__ref] : v; }
function numOf(v){ return typeof v === 'number' ? v : null; }
const NO_STATS = {};

function metaOf(steps){ return steps.length ? steps[0]._trace.data : { stats: {}, ptr: {} }; }

// [[1,2],[0],...]: vertex -> neighbours, as opposed to a matrix. Rows may hold (vertex, weight) pairs.
function adjacencyOf(node, heap, meta){
  const n = node.items.length;
  if (n < 2) return null;
  const rows = [];
  for (const it of node.items){ const r = deref(it.value, heap); if (!r || (r.type !== 'list' && r.type !== 'set')) return null; rows.push(r); }
  const outer = meta.stats[node.id] || NO_STATS, st = rows.map(r => meta.stats[r.id] || NO_STATS);
  if (st.some(s => s.get || s.set)) return null;    // cells addressed by column: a matrix
  if (!outer.get) return null;                       // never looked up by vertex
  const edges = []; let distinct = true, pairs = false;
  for (let i = 0; i < n; i++){
    const seen = new Set();
    for (const it of rows[i].items){
      let v = it.value, w = null;
      const p = deref(v, heap);
      if (isRef(v)){
        const xs = p && p.type === 'tuple' ? p.values : p && p.type === 'list' ? p.items.map(x => x.value) : null;
        if (!xs || xs.length < 2 || xs.length > 3) return null;
        v = xs[0]; w = xs[1]; pairs = true;
      }
      if (!Number.isInteger(v) || v < 0 || v >= n) return null;
      if (seen.has(v) || v === i) distinct = false;
      seen.add(v); edges.push([i, v, w]);
    }
  }
  if (!edges.length) return null;
  const lens = rows.map(r => r.items.length), uniform = lens.every(l => l === lens[0]);
  const built = st.some(s => s.pushBack);
  if (pairs && !built) return null;
  if (uniform && !built && !distinct) return null;
  return { vertices: rows.map((_, i) => i), edges };
}
// {node: [neighbours]}: at least one listed neighbour is itself a key.
function adjacencyMapOf(node, heap){
  if (node.entries.length < 2) return null;
  const keys = new Map(), edges = [];
  for (const e of node.entries){ if (isRef(e.key) || e.key === null) return null; keys.set(e.key, true); }
  const kt = typeof node.entries[0].key;
  let linked = false;
  for (const e of node.entries){
    const r = deref(e.value, heap);
    if (!r || !isRef(e.value) || (r.type !== 'list' && r.type !== 'set' && r.type !== 'dict')) return null;
    const items = r.type === 'dict' ? r.entries.map(x => ({ value: x.key, w: x.value })) : r.items;
    for (const it of items){
      let v = it.value, w = it.w === undefined || isRef(it.w) ? null : it.w;
      const p = deref(v, heap);
      if (isRef(v)){ const xs = p && p.type === 'tuple' ? p.values : p && p.type === 'list' ? p.items.map(x => x.value) : null; if (!xs || xs.length < 2) return null; v = xs[0]; w = xs[1]; }
      if (typeof v !== kt) return null;
      if (keys.has(v) && v !== e.key) linked = true;
      edges.push([e.key, v, w]);
    }
  }
  if (!linked) return null;
  for (const [, v] of edges) keys.set(v, true);
  return { vertices: [...keys.keys()], edges };
}

// Objects without the usual field names: look at which fields point to the same class.
function structureOf(node, heap){
  if (node.shape === 'tree' || node.shape === 'linked_list' || node.shape === 'graph') return node.shape;
  if (node.type !== 'object') return 'object';
  let self = 0;
  for (const k in node.attrs){
    const v = deref(node.attrs[k], heap);
    if (!v || !isRef(node.attrs[k])) continue;
    if (v.type === 'object' && v.className === node.className && !node.plain) self++;
    if (v.type === 'list' && v.items.some(it => { const o = deref(it.value, heap); return o && o.type === 'object' && o.className === node.className; })) return 'nary';
    if (v.type === 'dict' && v.entries.some(e => { const o = deref(e.value, heap); return o && o.type === 'object' && o.className === node.className; })) return 'nary';
  }
  return self === 1 ? 'linked_list' : self === 2 ? 'graph' : 'object';
}

function listKind(node, heap, meta){
  const s = meta.stats[node.id] || NO_STATS;
  if (node.hint === 'heap') return 'heap';
  if (node.hint === 'stack') return 'stack';
  const pushes = (s.pushBack || 0) + (s.pushFront || 0);
  if (node.hint === 'queue'){ // a double-ended queue is drawn by how it is used
    if (!s.popFront && s.popBack && !s.pushFront) return 'stack';
    if (!s.popBack && s.popFront && s.pushFront && !s.pushBack) return 'stack-front';
    return 'queue';
  }
  if (node.items.length && !(s.popBack && pushes && !s.set) && !(s.popFront && pushes && !s.set) && node.items.every(it => { const r = deref(it.value, heap); return isRef(it.value) && r && r.type === 'list'; }))
    return adjacencyOf(node, heap, meta) ? 'adjacency_list' : 'grid';
  if (!s.set && s.popFront && pushes) return 'queue';
  if (!s.set && s.popBack && pushes && !s.popFront) return 'stack';
  return 'array';
}

function classify(v, heap, meta){
  if (!isRef(v)){
    if (typeof v === 'string' && meta.ptr['s:' + v] && v.length > 1 && v.length <= 400) return { kind: 'string' };
    return { kind: 'scalar' };
  }
  const o = heap[v.__ref];
  if (!o) return { kind: 'scalar' };
  switch (o.type){
    case 'list': return { kind: listKind(o, heap, meta), heapObj: o };
    case 'dict': return { kind: adjacencyMapOf(o, heap) ? 'adjacency_map' : 'map', heapObj: o };
    case 'set': return { kind: 'set', heapObj: o };
    case 'tuple': return { kind: 'tuple', heapObj: o };
    default: {
      const ks = Object.keys(o.attrs), only = ks.length === 1 ? o.attrs[ks[0]] : null, l = isRef(only) ? heap[only.__ref] : null;
      if (l && l.type === 'list' && (l.hint === 'heap' || l.hint === 'queue')) return { kind: listKind(l, heap, meta), heapObj: l }; // a library queue object: show its contents
      return { kind: structureOf(o, heap), ref: v, heapObj: o };
    }
  }
}

// Variables to draw at a step: all live frames merged, inner frames win on a name clash,
// so an outer container stays visible while recursion runs. Fields of self/this are included.
function pickVizVars(step, meta){
  const world = step.world, heap = world.heap, byName = new Map();
  for (const frame of world.frames){
    for (const k in frame.vars){
      const v = frame.vars[k];
      if (k === 'self' || k === 'this'){
        const o = deref(v, heap);
        if (o && o.type === 'object') for (const ak in o.attrs) byName.set(k + '.' + ak, o.attrs[ak]);
        continue;
      }
      byName.set(k, v);
    }
  }
  return [...byName.entries()].map(([name, value]) => Object.assign({ name, value }, classify(value, heap, meta)));
}

// Integer variables that were actually used to index this container, with their current value.
function pointersInto(step, key, n, meta){
  const names = meta.ptr[key];
  if (!names) return [];
  const out = [], frames = step.world.frames, seen = new Set();
  for (let f = frames.length - 1; f >= 0; f--)
    for (const name in frames[f].vars){
      if (seen.has(name) || !Object.prototype.hasOwnProperty.call(names, name)) continue;
      const v = numOf(frames[f].vars[name]);
      if (v === null || !Number.isInteger(v)) continue;
      seen.add(name);
      if (v >= -1 && v <= n) out.push({ name, idx: v });
    }
  return out;
}

// Every name bound to a heap object, for the flags on list / tree / graph nodes.
function objectPointerList(step){
  const { heap, frames } = step.world, out = [], seen = new Set();
  const add = (name, v) => { const o = deref(v, heap); if (isRef(v) && o && o.type === 'object' && !seen.has(name)){ seen.add(name); out.push({ name, refId: o.id }); } };
  for (let f = frames.length - 1; f >= 0; f--)
    for (const k in frames[f].vars){
      if (k === 'self' || k === 'this'){ const o = deref(frames[f].vars[k], heap); if (o && o.attrs) for (const a in o.attrs) add(k + '.' + a, o.attrs[a]); continue; }
      add(k, frames[f].vars[k]);
    }
  return out;
}

// Which cell is being worked on, and which were visited.
function computeGridOverlay(step, node, heap, meta){
  const rows = node.items.map(it => deref(it.value, heap)), nR = rows.length, rowOf = new Map(rows.map((r, i) => [r && r.id, i]));
  let activeCell = null;
  for (const [id, idx] of (step.access || [])) if (rowOf.has(id)) activeCell = [rowOf.get(id), idx];
  if (!activeCell && meta){
    const rn = meta.ptr[node.id] || {}, cn = {};
    for (const r of rows) if (r && meta.ptr[r.id]) Object.assign(cn, meta.ptr[r.id]);
    const frames = step.world.frames;
    for (let f = frames.length - 1; f >= 0 && !activeCell; f--){
      const vars = frames[f].vars;
      const pick = names => Object.keys(vars).filter(k => Object.prototype.hasOwnProperty.call(names, k) && Number.isInteger(vars[k]));
      for (const a of pick(rn)) for (const b of pick(cn)) if (!activeCell && a !== b && vars[a] >= 0 && vars[a] < nR && rows[vars[a]] && vars[b] >= 0 && vars[b] < rows[vars[a]].items.length) activeCell = [vars[a], vars[b]];
    }
  }
  let visitedCells = null;
  const pair = v => {
    if (typeof v === 'string'){ const m = /^(\d+)\D(\d+)$/.exec(v); return m ? [+m[1], +m[2]] : null; }
    const o = deref(v, heap), xs = isRef(v) && o ? (o.type === 'tuple' ? o.values : o.type === 'list' ? o.items.map(i => i.value) : null) : null;
    return xs && xs.length === 2 && Number.isInteger(xs[0]) && Number.isInteger(xs[1]) ? xs : null;
  };
  for (const frame of step.world.frames) for (const k in frame.vars){
    const o = isRef(frame.vars[k]) ? heap[frame.vars[k].__ref] : null;
    if (!o || (o.type !== 'set' && o.type !== 'dict')) continue;
    const cells = (o.type === 'set' ? o.items.map(i => i.value) : o.entries.map(e => e.key)).map(pair);
    if (cells.length && cells.every(c => c && c[0] < nR)) visitedCells = cells;
  }
  return { activeCell, visitedCells };
}

const exportObj = { metaOf, classify, pickVizVars, pointersInto, objectPointerList, computeGridOverlay, adjacencyOf, adjacencyMapOf, structureOf, isRef, deref };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.PyDetector = exportObj;
})();
