"use strict";
(function(){
/* ===================== VISUALIZATION RENDERER =====================
   describe(step, meta, opts)  one step -> plain list of blocks (no DOM, so it can be tested in Node)
   draw(block)                 one block -> element
   The view redraws a block only when its description changed. */
const DET = typeof require !== 'undefined' ? require('./detector.js') : self.PyDetector;
const { isRef, deref } = DET;

// Rendered-size limits: what is left out is always said on screen.
const CAP = { cells: 120, rows: 40, cols: 40, chips: 60, nodes: 80, frames: 14, text: 60 };
const WORDS = { null: 'None', true: 'True', false: 'False' };

/* ---------- text ---------- */
function kindOf(v){
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'object'){ if ('__lit' in v) return v.t === 'char' || v.t === 'str' ? 'str' : v.t === 'uninit' || v.t === 'undefined' ? 'null' : 'num'; return '__ref' in v ? 'ref' : 'fn'; }
  return typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : 'str';
}
function clip(s, n){ return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function valueText(v, heap, W, depth = 0, quoted){
  if (v === null || v === undefined) return W.null;
  if (typeof v === 'boolean') return v ? W.true : W.false;
  if (typeof v === 'string') return quoted || depth ? JSON.stringify(clip(v, CAP.text)) : v === '' ? '""' : v === ' ' ? '␣' : clip(v, CAP.text);
  if (typeof v !== 'object') return String(v);
  if ('__lit' in v) return depth && v.t === 'char' ? `'${v.__lit}'` : v.__lit === ' ' ? '␣' : clip(String(v.__lit), CAP.text);
  if ('__func' in v) return v.__func + '()';
  if ('__class' in v) return v.__class;
  const o = heap[v.__ref];
  if (!o) return '?';
  if (o.type === 'object') return o.plain ? (depth > 1 ? '{…}' : '{' + join(Object.keys(o.attrs), k => `${k}: ${valueText(o.attrs[k], heap, W, depth + 1)}`) + '}') : objectText(o, heap, W, depth);
  if (depth > 1) return o.type === 'list' ? '[…]' : o.type === 'tuple' ? '(…)' : '{…}';
  const T = x => valueText(x, heap, W, depth + 1);
  if (o.type === 'list') return '[' + join(o.items, it => T(it.value)) + ']';
  if (o.type === 'set') return '{' + join(o.items, it => T(it.value)) + '}';
  if (o.type === 'tuple') return '(' + join(o.values, T) + ')';
  return '{' + join(o.entries, e => T(e.key) + ': ' + T(e.value)) + '}';
}
function join(xs, f){ return xs.slice(0, 8).map(f).join(', ') + (xs.length > 8 ? ', …' : ''); }
// What to write inside a node: its value field, or else its first plain field.
function nodeLabel(o, heap, W){
  for (const k of ['val', 'value', 'data', 'key']) if (k in o.attrs && !isRef(o.attrs[k])) return valueText(o.attrs[k], heap, W);
  for (const k in o.attrs) if (!isRef(o.attrs[k]) && o.attrs[k] !== null) return valueText(o.attrs[k], heap, W);
  return '•';
}
function objectText(o, heap, W, depth){ const l = nodeLabel(o, heap, W); return l === '•' || depth > 2 ? o.className : `${o.className}(${l})`; }

/* ---------- what this step touched ---------- */
function touched(step){
  const items = new Set(), vars = new Set(), fields = new Set(), access = new Map();
  const list = step._trace && step.idx > 0 ? step._trace.changesAt(step.idx) : [];
  for (const c of list){
    if (c.item !== undefined && c.op !== 'remove') items.add(c.item);
    else if (c.op === 'var_declare' || c.op === 'var_update') vars.add(c.name);
    else if (c.op === 'field') fields.add(c.id + '.' + c.name);
  }
  for (const [id, i, w] of step.access || []){ if (!access.has(id)) access.set(id, new Map()); const m = access.get(id); m.set(i, Math.max(m.get(i) || 0, w)); }
  return { items, vars, fields, access };
}
const markOf = (hot, changed) => changed || hot === 1 ? 'write' : hot === 0 ? 'read' : '';
// Keep a long list readable: a window around the part being worked on.
function windowOf(n, cap, focus){ if (n <= cap) return [0, n]; let a = Math.max(0, Math.min(n - cap, (focus === null ? 0 : focus) - (cap >> 1))); return [a, a + cap]; }

/* ---------- node classes ---------- */
// How the objects of each class are linked, read from the references in the heap.
function classLinks(heap){
  const out = new Map();
  for (const id in heap){
    const o = heap[id]; if (o.type !== 'object' || o.plain) continue;
    let c = out.get(o.className); if (!c) out.set(o.className, c = { links: new Map(), lists: new Set(), nodes: [] });
    c.nodes.push(o);
    for (const k in o.attrs){
      const v = o.attrs[k]; if (!isRef(v)) continue; const t = heap[v.__ref]; if (!t) continue;
      if (t.type === 'object' && t.className === o.className) c.links.set(k, (c.links.get(k) || 0) + 1);
      else if ((t.type === 'list' && t.items.some(it => sameClass(it.value, o, heap))) || (t.type === 'dict' && t.entries.some(e => sameClass(e.value, o, heap)))) c.lists.add(k);
    }
  }
  return out;
}
function sameClass(v, o, heap){ const t = isRef(v) ? heap[v.__ref] : null; return !!t && t.type === 'object' && t.className === o.className; }
function inverse(cls, a, b, heap){ // following a then b leads back: a doubly linked pair
  let n = 0; for (const o of cls.nodes) if (isRef(o.attrs[a])){ const t = heap[o.attrs[a].__ref]; if (!t || !isRef(t.attrs[b]) || t.attrs[b].__ref !== o.id) return false; n++; } return n > 0;
}
function shapeFor(o, classes, heap){
  const c = classes.get(o.className), links = c ? [...c.links.keys()] : [];
  const s = o.shape;
  if (s === 'tree') return { kind: 'tree', kids: ['left', 'right'] };
  if (s === 'linked_list'){ const back = links.find(k => k !== 'next' && 'next' in o.attrs && (k === 'prev' || inverse(c, 'next', k, heap))); return { kind: 'linked', next: 'next', back: back || ('prev' in o.attrs ? 'prev' : null), extra: links.filter(k => k !== 'next' && k !== back) }; }
  if (s === 'graph') return { kind: 'graph', lists: ['neighbors', 'edges', 'children'].filter(k => k in o.attrs) };
  if (!c) return null;
  if (c.lists.size) return { kind: 'nary', kids: links, lists: [...c.lists] };
  if (links.length === 1) return { kind: 'linked', next: links[0], back: null, extra: [] };
  if (links.length === 2){
    if (inverse(c, links[0], links[1], heap)) return { kind: 'linked', next: links[0], back: links[1], extra: [] };
    const parents = new Map(); for (const n of c.nodes) for (const k of links) if (isRef(n.attrs[k])) parents.set(n.attrs[k].__ref, (parents.get(n.attrs[k].__ref) || 0) + 1);
    if ([...parents.values()].every(x => x === 1)) return { kind: 'tree', kids: links };
  }
  if (links.length > 1) return { kind: 'graph', lists: [], kids: links };
  return null;
}
function childrenOf(o, sh, heap){ // [{ id, tag }], null where a binary child is missing
  const out = [];
  for (const k of sh.kids || []) out.push(isRef(o.attrs[k]) && heap[o.attrs[k].__ref] ? { id: o.attrs[k].__ref, tag: sh.kids.length > 2 ? k : '' } : null);
  for (const k of sh.lists || []){
    const t = deref(o.attrs[k], heap); if (!t || !isRef(o.attrs[k])) continue;
    if (t.type === 'list' || t.type === 'set') t.items.forEach((it, i) => { if (isRef(it.value) && heap[it.value.__ref] && heap[it.value.__ref].type === 'object') out.push({ id: it.value.__ref, tag: t.items.length === 26 ? String.fromCharCode(97 + i) : t.items.some(x => x.value === null) ? String(i) : '' }); });
    if (t.type === 'dict') t.entries.forEach(e => { if (isRef(e.value)) out.push({ id: e.value.__ref, tag: valueText(e.key, heap, WORDS) }); });
  }
  return sh.kind === 'tree' ? out : out.filter(Boolean);
}
// Every variable (all live frames) that refers to an object, outermost first.
function objectRefs(step){
  const { heap, frames } = step.world, out = [], last = frames.length - 1;
  const add = (name, v, f) => { const o = isRef(v) ? heap[v.__ref] : null; if (o && o.type === 'object') out.push({ name, id: o.id, frame: f, now: f === last || frames[f].isGlobal || last === 0 }); };
  frames.forEach((fr, f) => { for (const k in fr.vars){
    if (k === 'self' || k === 'this'){ const o = deref(fr.vars[k], heap); if (o && o.attrs) for (const a in o.attrs) add(a, o.attrs[a], f); continue; }
    add(k, fr.vars[k], f);
    // containers of nodes (a queue of tree nodes, a list of list heads) keep their nodes on screen
    const c = deref(fr.vars[k], heap); if (isRef(fr.vars[k]) && c && (c.type === 'list' || c.type === 'set')) for (const it of c.items.slice(0, 50)){ const o = isRef(it.value) ? heap[it.value.__ref] : null; if (o && o.type === 'object') out.push({ name: null, id: o.id, frame: f, now: false }); }
  } });
  return out;
}

/* ---------- describe ---------- */
function describe(step, meta, opts = {}){
  const W = Object.assign({}, WORDS, opts.words), world = step.world, heap = world.heap, frames = world.frames, T = touched(step);
  const blocks = [], scalars = [], done = new Map();
  const cell = (it, hot) => ({ id: it.id, t: valueText(it.value, heap, W), k: kindOf(it.value), m: markOf(hot, T.items.has(it.id)) });

  /* objects first: they are drawn once however many variables refer to them */
  const classes = classLinks(heap), refs = objectRefs(step), shapes = new Map(), groups = { linked: [], tree: [], nary: [], graph: [] };
  const shape = id => { if (!shapes.has(id)) shapes.set(id, shapeFor(heap[id], classes, heap)); return shapes.get(id); };
  for (const r of refs){ const s = shape(r.id); if (s && groups[s.kind]) groups[s.kind].push(r); }
  const flagsFor = rs => { const m = new Map(), seen = new Set(); for (let i = rs.length - 1; i >= 0; i--){ const r = rs[i]; if (!r.name || seen.has(r.name)) continue; seen.add(r.name); if (!m.has(r.id)) m.set(r.id, []); m.get(r.id).unshift(r.name); } return m; };
  const tone = rs => { const m = new Map(); for (const r of rs) if (r.name) m.set(r.id, r.now ? 'now' : m.get(r.id) || 'path'); return m; };
  const roots = (rs, kids) => { // refs that no other ref leads to, in order of appearance
    const ids = [...new Set(rs.map(r => r.id))], under = new Map();
    const reach = id => { const seen = new Set(), st = [id]; while (st.length && seen.size < 2000){ const x = st.pop(); for (const c of kids(x)) if (!seen.has(c)){ seen.add(c); st.push(c); } } return seen; };
    for (const id of ids) under.set(id, reach(id));
    return ids.filter((id, i) => !ids.some((o, j) => o !== id && under.get(o).has(id) && !(under.get(id).has(o) && i < j)));
  };
  if (groups.linked.length){
    const rs = groups.linked, next = id => { const o = heap[id], s = shape(id), v = o && s && o.attrs[s.next]; return isRef(v) && heap[v.__ref] ? v.__ref : null; };
    const flags = flagsFor(rs), tones = tone(rs), rows = [], drawn = new Map(); let count = 0, hidden = 0;
    for (const start of roots(rs, id => { const n = next(id); return n === null ? [] : [n]; })){
      const row = { nodes: [], end: 'null' }; let id = start;
      for (; id !== null; id = next(id)){
        if (drawn.has(id)){ const own = row.nodes.findIndex(n => n.id === id); row.end = own >= 0 ? 'cycle' : 'join'; row.to = own >= 0 ? own : nodeLabel(heap[id], heap, W); break; }
        if (count >= CAP.nodes){ row.end = 'more'; hidden++; break; }
        const o = heap[id], s = shape(id), nx = next(id); drawn.set(id, true); count++;
        const back = s.back ? (isRef(o.attrs[s.back]) ? o.attrs[s.back].__ref : 0) : null;
        row.nodes.push({ id, t: nodeLabel(o, heap, W), flags: flags.get(id) || [], tone: tones.get(id) || '', m: Object.keys(o.attrs).some(k => T.fields.has(id + '.' + k)) ? 'write' : '',
          moved: T.fields.has(id + '.' + s.next), both: nx !== null && !!heap[nx] && !!shape(nx) && !!shape(nx).back && isRef(heap[nx].attrs[shape(nx).back]) && heap[nx].attrs[shape(nx).back].__ref === id,
          back: back === null ? null : back, note: (s.extra || []).map(k => `${k} → ${isRef(o.attrs[k]) ? nodeLabel(heap[o.attrs[k].__ref], heap, W) : W.null}`).join(', ') });
      }
      if (row.nodes.length) rows.push(row);
    }
    if (rows.length) blocks.push({ key: '#linked', kind: 'linked', title: 'Linked list', rows, nul: W.null, more: hidden });
  }
  for (const kind of ['tree', 'nary']) if (groups[kind].length){
    const rs = groups[kind], kids = id => childrenOf(heap[id], shape(id) || { kids: [] }, heap).filter(Boolean).map(c => c.id), flags = flagsFor(rs), tones = tone(rs);
    let count = 0, hidden = 0;
    const seen = new Set(), trees = roots(rs, kids).map(r => { const build = (id, tag) => {
      if (seen.has(id)) return null; if (count >= CAP.nodes){ hidden++; return null; }
      seen.add(id); count++; const o = heap[id], cs = childrenOf(o, shape(id) || { kids: [] }, heap);
      const lab = nodeLabel(o, heap, W);
      return { id, tag, t: kind === 'nary' && lab === W.false ? '' : lab, end: kind === 'nary' && lab === W.true, flags: flags.get(id) || [], tone: tones.get(id) || '', m: Object.keys(o.attrs).some(k => T.fields.has(id + '.' + k)) ? 'write' : '', kids: cs.map(c => c && build(c.id, c.tag)) };
    }; return build(r, ''); }).filter(Boolean);
    blocks.push({ key: '#' + kind, kind: 'tree', title: kind === 'tree' ? 'Binary tree' : 'Tree', trees, more: hidden });
  }
  const vv = DET.pickVizVars(step, meta);
  // Containers that hold only vertices of a graph: visited marks and the frontier.
  const marksFor = (isVertex, count, skip) => {
    const visited = new Set(), frontier = new Set(), names = { visited: [], frontier: [] };
    const vtx = v => { if (isVertex(v)) return keyOf(v); const o = isRef(v) ? heap[v.__ref] : null, xs = o && (o.type === 'tuple' ? o.values : o.type === 'list' ? o.items.map(i => i.value) : null); if (!xs || xs.length > 3) return undefined; const hit = xs.filter(isVertex); return hit.length ? keyOf(isRef(xs[0]) || xs.length < 2 ? hit[0] : isVertex(xs[1]) ? xs[1] : xs[0]) : undefined; };
    for (const v of vv){
      const o = v.heapObj; if (!o || skip.has(o.id)) continue;
      if (o.type === 'set' && o.items.length){ const ks = o.items.map(i => i.value); if (ks.every(isVertex)){ ks.forEach(k => visited.add(keyOf(k))); names.visited.push(v.name); } }
      else if (o.type === 'dict' && o.entries.length){ const ks = o.entries.map(e => e.key); if (ks.every(isVertex)){ ks.forEach(k => visited.add(keyOf(k))); names.visited.push(v.name); } }
      else if (v.kind === 'array' && o.items.length === count && o.items.every(i => typeof i.value === 'boolean')){ o.items.forEach((i, k) => { if (i.value) visited.add(keyOf(k)); }); names.visited.push(v.name); }
      else if (['queue', 'stack', 'stack-front', 'heap'].includes(v.kind) && o.items.length){ const ks = o.items.map(i => vtx(i.value)); if (ks.every(k => k !== undefined)){ ks.forEach(k => frontier.add(k)); names.frontier.push(v.name); } }
    }
    return { visited, frontier, names };
  };
  const keyOf = v => isRef(v) ? 'r' + v.__ref : typeof v === 'object' && v !== null ? 's' + v.__lit : (typeof v)[0] + v;
  if (groups.graph.length){
    const rs = groups.graph, kids = id => childrenOf(heap[id], shape(id) || {}, heap).filter(Boolean).map(c => c.id), flags = flagsFor(rs), tones = tone(rs);
    const ids = new Set(), st = rs.map(r => r.id); while (st.length && ids.size < CAP.nodes){ const x = st.pop(); if (ids.has(x)) continue; ids.add(x); st.push(...kids(x)); }
    const order = [...ids].sort((a, b) => a - b), has = v => isRef(v) && ids.has(v.__ref), mk = marksFor(has, -1, new Set());
    const nodes = order.map(id => ({ id, t: nodeLabel(heap[id], heap, W), flags: flags.get(id) || [], tone: tones.get(id) || '', s: mk.visited.has('r' + id) ? 'visited' : mk.frontier.has('r' + id) ? 'frontier' : '' }));
    blocks.push(Object.assign({ key: '#graph', kind: 'graph', title: 'Graph', nodes, more: st.length }, graphEdges(order, order.flatMap(id => kids(id).filter(k => ids.has(k)).map(k => [id, k, null]))), { legend: mk.names }));
  }

  /* containers */
  const selves = new Set(); for (const f of frames) for (const k of ['self', 'this']) if (isRef(f.vars[k])) selves.add(f.vars[k].__ref); // their fields are listed one by one
  for (const v of vv){
    const o = v.heapObj;
    if (v.kind === 'scalar'){ if (v.value !== null && typeof v.value === 'object' && ('__func' in v.value || '__class' in v.value)) continue; scalars.push({ name: v.name, t: valueText(v.value, heap, W, 0, typeof v.value === 'string'), k: kindOf(v.value), m: T.vars.has(v.name) || T.fields.size && /^(self|this)\./.test(v.name) && [...T.fields].some(f => f.endsWith('.' + v.name.split('.')[1])) ? 'write' : '' }); continue; }
    if (v.kind === 'string'){
      const s = v.value, id = 's:' + s, hot = T.access.get(id) || new Map(), ptr = DET.pointersInto(step, id, s.length, meta), focus = hot.size ? [...hot.keys()].pop() : ptr.length ? ptr[0].idx : null, [a, b] = windowOf(s.length, CAP.cells, focus);
      if (T.vars.has(v.name) && step.kind !== 'CALL' && !hot.size) hot.changed = true;
      blocks.push({ key: v.name, kind: 'array', title: v.name, type: 'string', from: a, total: s.length, cells: [...s.slice(a, b)].map((c, i) => ({ id: 'c' + (a + i), t: c === ' ' ? '␣' : c, k: 'str', m: markOf(hot.get(a + i)) })), ptrs: ptr }); continue;
    }
    if (o && o.type === 'object'){ const s = shape(o.id); if ((s && groups[s.kind]) || selves.has(o.id)) continue; }
    if (done.has(o.id)){ const b = done.get(o.id); if (!b.title.split(' = ').includes(v.name)) b.title += ' = ' + v.name; continue; } // same object, another name
    let b = null; const hot = T.access.get(o.id) || new Map(), last = m => m.size ? [...m.keys()].pop() : null;
    switch (v.kind){
      case 'array': { const n = o.items.length, ptrs = DET.pointersInto(step, o.id, n, meta), f = last(hot), [x, y] = windowOf(n, CAP.cells, f !== null ? f : ptrs.length ? ptrs[0].idx : null); b = { kind: 'array', type: 'list', from: x, total: n, cells: o.items.slice(x, y).map((it, i) => cell(it, hot.get(x + i))), ptrs }; break; }
      case 'stack': case 'stack-front': { const n = o.items.length, items = v.kind === 'stack' ? o.items.slice().reverse() : o.items; b = { kind: 'stack', total: n, cells: items.slice(0, 40).map(it => cell(it)), more: Math.max(0, n - 40) }; break; }
      case 'queue': b = { kind: 'queue', total: o.items.length, cells: o.items.slice(0, 60).map(it => cell(it)), more: Math.max(0, o.items.length - 60) }; break;
      case 'heap': b = { kind: 'heap', total: o.items.length, cells: o.items.slice(0, 63).map(it => cell(it)), more: Math.max(0, o.items.length - 63) }; break;
      case 'grid': {
        const { activeCell, visitedCells } = DET.computeGridOverlay(step, o, heap, meta), rows = o.items.map(it => deref(it.value, heap)), nC = Math.max(0, ...rows.map(r => r.items.length));
        const [r0, r1] = windowOf(rows.length, CAP.rows, activeCell ? activeCell[0] : null), [c0, c1] = windowOf(nC, CAP.cols, activeCell ? activeCell[1] : null), vis = new Set((visitedCells || []).map(c => c[0] + ',' + c[1]));
        const colPtr = new Map(); for (const r of rows) for (const p of DET.pointersInto(step, r.id, nC, meta)) colPtr.set(p.name, p.idx);
        const rowPtrs = DET.pointersInto(step, o.id, rows.length, meta);
        b = { kind: 'grid', r0, c0, nR: rows.length, nC, cols: c1 - c0, active: activeCell, rowPtrs, colPtrs: [...colPtr].filter(([n]) => !rowPtrs.some(p => p.name === n)).map(([name, idx]) => ({ name, idx })),
          rows: rows.slice(r0, r1).map((r, i) => { const h = T.access.get(r.id) || new Map(); return r.items.slice(c0, c1).map((it, j) => Object.assign(cell(it, h.get(c0 + j)), vis.has((r0 + i) + ',' + (c0 + j)) ? { s: 'visited' } : {})); }) };
        break;
      }
      case 'adjacency_list': case 'adjacency_map': {
        const g = v.kind === 'adjacency_list' ? DET.adjacencyOf(o, heap, meta) : DET.adjacencyMapOf(o, heap); if (!g) break;
        const order = g.vertices.slice(0, CAP.nodes), ks = new Set(order.map(keyOf)), mk = marksFor(x => !isRef(x) && ks.has(keyOf(x)), v.kind === 'adjacency_list' ? order.length : -1, new Set([o.id])), at = new Map();
        const cur = v.kind === 'adjacency_list' ? DET.pointersInto(step, o.id, order.length, meta).map(p => [p.name, keyOf(p.idx)]) : Object.keys(meta.ptr[o.id] || {}).map(nm => { for (let f = frames.length - 1; f >= 0; f--) if (nm in frames[f].vars) return [nm, keyOf(frames[f].vars[nm])]; return null; }).filter(Boolean);
        for (const [nm, k] of cur){ if (!at.has(k)) at.set(k, []); at.get(k).push(nm); }
        const hotV = new Set([...hot.keys()].map(i => keyOf(v.kind === 'adjacency_list' ? i : o.entries[i] ? o.entries[i].key : i))); // yellow only where the graph is being read
        b = Object.assign({ kind: 'graph', more: g.vertices.length - order.length, legend: mk.names, nodes: order.map(x => { const k = keyOf(x); return { id: k, t: valueText(x, heap, W), flags: at.get(k) || [], tone: hotV.has(k) ? 'now' : '', s: mk.visited.has(k) ? 'visited' : mk.frontier.has(k) ? 'frontier' : '' }; }) }, graphEdges(order.map(keyOf), g.edges.map(([x, y, w]) => [keyOf(x), keyOf(y), w === null || w === undefined ? null : valueText(w, heap, W)])));
        break;
      }
      case 'map': b = { kind: 'map', total: o.entries.length, note: o.isDefaultdict ? 'defaultdict' : '', entries: o.entries.slice(0, CAP.chips).map(e => ({ id: e.id, key: valueText(e.key, heap, W, 0, true), t: valueText(e.value, heap, W, 0, true), k: kindOf(e.value), m: T.items.has(e.id) ? 'write' : '' })), more: Math.max(0, o.entries.length - CAP.chips) }; break;
      case 'set': b = { kind: 'set', total: o.items.length, cells: o.items.slice(0, CAP.chips).map(it => Object.assign(cell(it), { t: valueText(it.value, heap, W, 0, true) })), more: Math.max(0, o.items.length - CAP.chips) }; break;
      case 'tuple': b = { kind: 'array', type: 'tuple', from: 0, total: o.values.length, ptrs: [], cells: o.values.slice(0, CAP.cells).map((x, i) => ({ id: 't' + i, t: valueText(x, heap, W), k: kindOf(x), m: '' })) }; break;
      default: if (o && o.attrs) b = { kind: 'object', note: o.className, fields: Object.keys(o.attrs).slice(0, 30).map(k => ({ key: k, t: valueText(o.attrs[k], heap, W, 0, true), k: kindOf(o.attrs[k]), m: T.fields.has(o.id + '.' + k) ? 'write' : '' })) };
    }
    if (b){ b.key = v.name; b.title = v.name; blocks.push(b); done.set(o.id, b); }
  }

  /* call stack, innermost first */
  const calls = frames.filter(f => !f.isGlobal), stack = calls.slice().reverse().slice(0, CAP.frames).map((f, i) => ({ name: f.name, depth: calls.length - i, line: f.line, active: i === 0, ret: i === 0 && step.kind === 'RETURN' ? step.desc : '',
    vars: Object.keys(f.vars).filter(k => k !== 'self' && k !== 'this').slice(0, 14).map(k => ({ name: k, t: clip(valueText(f.vars[k], heap, W, 0, typeof f.vars[k] === 'string'), isRef(f.vars[k]) ? 22 : 36), m: i === 0 && T.vars.has(k) ? 'write' : '' })) }));
  return { blocks, scalars, stack, depth: calls.length, hiddenFrames: Math.max(0, calls.length - CAP.frames) };
}
function graphEdges(order, edges){ // one line per pair; arrows only where the link is one-way
  const all = new Set(edges.map(e => e[0] + '>' + e[1])), out = [], seen = new Set(); let directed = false;
  for (const [a, b, w] of edges){ const both = all.has(b + '>' + a); if (!both) directed = true; }
  for (const [a, b, w] of edges){
    const both = all.has(b + '>' + a), k = both ? [a, b].sort().join('|') : a + '>' + b; if (seen.has(k)) continue; seen.add(k);
    if (!order.includes(a) || !order.includes(b)) continue;
    out.push({ a, b, w, arrow: !both, two: both && directed });
  }
  return { edges: out };
}

/* ===================== drawing ===================== */
const NS = 'http://www.w3.org/2000/svg';
function h(tag, cls, ...kids){ const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k !== null && k !== undefined) e.append(k); return e; }
function s(tag, attrs, text){ const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; }
const collapsed = new Set(); // block keys the user folded; survives redraws
const FLAG_N = 6; const flagIndex = new Map();
function flagClass(name){ if (!flagIndex.has(name)) flagIndex.set(name, flagIndex.size % FLAG_N); return 'f' + flagIndex.get(name); }
function resetFlags(){ flagIndex.clear(); }

const KIND_NAMES = { array: 'array', grid: 'grid', stack: 'stack', queue: 'queue', heap: 'heap', linked: '', tree: '', graph: 'graph', map: 'map', set: 'set', object: 'object' };
function draw(b){
  const el = h('section', `block b-${b.kind}`), type = b.note || (b.kind === 'array' && b.type !== 'list' ? b.type : KIND_NAMES[b.kind]), size = b.kind === 'grid' ? `${b.nR} × ${b.nC}` : b.total !== undefined ? String(b.total) : '';
  const head = h('button', 'block-head', h('span', 'block-name', b.title), h('span', 'block-type', [type, size].filter(Boolean).join(' · '))); head.type = 'button';
  const set = () => { const c = collapsed.has(b.key); el.classList.toggle('is-collapsed', c); head.setAttribute('aria-expanded', String(!c)); };
  head.addEventListener('click', () => { collapsed.has(b.key) ? collapsed.delete(b.key) : collapsed.add(b.key); set(); }); set();
  const body = h('div', 'block-body'); body.append(DRAW[b.kind](b)); if (b.more) body.append(h('p', 'block-more', `${b.more} more not shown`));
  el.append(head, body); return el;
}
function cellEl(c, extra){ const e = h('div', `cell k-${c.k}${c.m ? ' m-' + c.m : ''}${c.s ? ' s-' + c.s : ''}${extra ? ' ' + extra : ''}`, h('span', '', c.t)); if (c.t.length > 14) e.title = c.t; e.dataset.flip = c.id; return e; }
const empty = () => h('p', 'block-empty', 'empty');
function svgBox(w, hgt, cls, label){ const e = s('svg', { viewBox: `0 0 ${w} ${hgt}`, width: w, height: hgt, class: cls, role: 'img', 'aria-label': label }); return e; }
function flagsSvg(g, names, x, y){ // small tags above a node
  names.forEach((n, i) => { const w = n.length * 6.6 + 12, yy = y - 20 * (i + 1); g.append(s('rect', { x: x - w / 2, y: yy, width: w, height: 17, rx: 4, class: 'flag ' + flagClass(n) }), s('text', { x, y: yy + 12.5, class: 'flag-t' }, n)); });
}
function arrow(g, x1, y1, x2, y2, cls, two){ // line with a drawn head
  const a = Math.atan2(y2 - y1, x2 - x1), tip = (x, y, t) => `M${x},${y} L${x - 8 * Math.cos(t - .42)},${y - 8 * Math.sin(t - .42)} M${x},${y} L${x - 8 * Math.cos(t + .42)},${y - 8 * Math.sin(t + .42)}`;
  g.append(s('path', { d: `M${x1},${y1} L${x2},${y2} ${tip(x2, y2, a)}${two ? ' ' + tip(x1, y1, a + Math.PI) : ''}`, class: cls }));
}
const DRAW = {
  array(b){
    if (!b.total) return empty();
    const row = h('div', 'cells'), by = new Map(); for (const p of b.ptrs){ const i = p.idx; if (!by.has(i)) by.set(i, []); by.get(i).push(p.name); }
    const tall = Math.max(0, ...[...by.values()].map(x => x.length));
    const slot = (i, c) => { const f = h('div', 'flags'); f.style.minHeight = tall * 20 + 'px'; for (const n of by.get(i) || []){ const t = h('span', 'flag ' + flagClass(n), n); t.dataset.flip = 'p:' + n; f.append(t); } return h('div', 'slot' + (by.has(i) ? ' is-at' : ''), f, c, h('span', 'ix', c ? String(i) : '')); };
    if (by.has(-1)) row.append(slot(-1, h('div', 'cell is-out')));
    if (b.from) row.append(h('div', 'gap', `${b.from} before`));
    b.cells.forEach((c, i) => row.append(slot(b.from + i, cellEl(c))));
    const end = b.from + b.cells.length; if (end < b.total) row.append(h('div', 'gap', `${b.total - end} after`)); else if (by.has(b.total)) row.append(slot(b.total, h('div', 'cell is-out')));
    return row;
  },
  grid(b){
    if (!b.nR) return empty();
    const wide = Math.max(1, ...b.rows.flatMap(r => r.map(c => c.t.length))), t = h('div', 'grid' + (b.rows.length > 16 || b.cols > 16 ? ' is-dense' : '')); t.style.setProperty('--cw', Math.min(120, Math.max(0, wide * 8 + 14)) + 'px');
    const head = h('div', 'grid-row', h('span', 'gx')); const cp = new Map(b.colPtrs.map(p => [p.idx, p.name])), rp = new Map(b.rowPtrs.map(p => [p.idx, p.name]));
    for (let c = 0; c < b.cols; c++) head.append(h('span', 'gy' + (cp.has(b.c0 + c) ? ' on' : ''), cp.has(b.c0 + c) ? `${cp.get(b.c0 + c)} ${b.c0 + c}` : String(b.c0 + c))); t.append(head);
    b.rows.forEach((r, i) => { const n = b.r0 + i; t.append(h('div', 'grid-row', h('span', 'gx' + (rp.has(n) ? ' on' : ''), rp.has(n) ? `${rp.get(n)} ${n}` : String(n)), ...r.map((c, j) => { const e = cellEl(c, b.active && b.active[0] === n && b.active[1] === b.c0 + j ? 'is-active' : ''); delete e.dataset.flip; return e; }))); });
    const out = h('div', '', t); if (b.rows.length < b.nR || b.cols < b.nC) out.append(h('p', 'block-more', `Showing rows ${b.r0}–${b.r0 + b.rows.length - 1} and columns ${b.c0}–${b.c0 + b.cols - 1}`)); return out;
  },
  stack(b){ if (!b.total) return empty(); return h('div', 'stack', ...b.cells.map((c, i) => h('div', 'stack-row', cellEl(c), i ? null : h('span', 'end-tag', 'top')))); },
  queue(b){ if (!b.total) return empty(); return h('div', 'queue', h('span', 'end-tag', 'front'), h('div', 'cells', ...b.cells.map(c => cellEl(c))), h('span', 'end-tag', 'back')); },
  heap(b){
    if (!b.total) return empty();
    const n = Math.min(31, b.cells.length), build = i => i >= n ? null : { id: b.cells[i].id, t: b.cells[i].t, tag: '', flags: [], tone: i ? '' : 'now', m: b.cells[i].m, kids: [build(2 * i + 1), build(2 * i + 2)] };
    return h('div', '', drawTree(build(0)), h('div', 'cells', ...b.cells.map(c => cellEl(c))));
  },
  linked(b){
    const box = h('div', 'svgs');
    for (const r of b.rows){
      const w = Math.max(44, ...r.nodes.map(n => n.t.length * 8 + 22)), gap = 38, top = 8 + 20 * Math.max(0, ...r.nodes.map(n => n.flags.length)), H = 40, extra = (r.end === 'cycle' ? 34 : 0) + (r.nodes.some(n => n.note) ? 18 : 0), W = r.nodes.length * (w + gap) + 74, g = svgBox(W, top + H + extra + 10, 'svg', 'linked list');
      r.nodes.forEach((n, i) => {
        const x = 6 + i * (w + gap), y = top, mid = y + H / 2; const e = s('g', { class: `node ${n.tone ? 't-' + n.tone : ''} ${n.m ? 'm-' + n.m : ''}` }); e.append(s('rect', { x, y, width: w, height: H, rx: 6 }), s('text', { x: x + w / 2, y: mid + 5 }, n.t)); g.append(e); flagsSvg(g, n.flags, x + w / 2, y - 3); if (n.note) g.append(s('text', { x: x + w / 2, y: y + H + 14, class: 'note' }, n.note));
        const cls = 'edge' + (n.moved ? ' is-new' : '');
        if (i < r.nodes.length - 1) arrow(g, x + w + (n.both ? 3 : 0), mid, x + w + gap - 3, mid, cls, n.both);
        else if (r.end === 'cycle'){ const tx = 6 + r.to * (w + gap) + w / 2, by = y + H + 24; g.append(s('path', { d: `M${x + w / 2},${y + H} V${by} H${tx} V${y + H + 3} m-4,6 l4,-6 l4,6`, class: cls })); }
        else { arrow(g, x + w, mid, x + w + gap - 12, mid, cls); g.append(s('text', { x: x + w + gap - 6, y: mid + 4.5, class: 'null' }, r.end === 'join' ? `node ${r.to} above` : r.end === 'more' ? '…' : b.nul)); }
      });
      box.append(g);
    }
    return box;
  },
  tree(b){ return h('div', 'svgs is-row', ...b.trees.map(drawTree)); },
  graph(b){
    if (!b.nodes.length) return empty();
    const adj = new Map(b.nodes.map(n => [n.id, []])); for (const e of b.edges){ adj.get(e.a).push(e.b); adj.get(e.b).push(e.a); }
    const comp = [], seen = new Set(); for (const n of b.nodes){ if (seen.has(n.id)) continue; const c = [], q = [n.id]; seen.add(n.id); while (q.length){ const x = q.shift(); c.push(x); for (const y of adj.get(x)) if (!seen.has(y)){ seen.add(y); q.push(y); } } comp.push(b.nodes.filter(m => c.includes(m.id)).map(m => m.id)); }
    const R = Math.max(17, ...b.nodes.map(n => n.t.length * 4 + 9)), P = new Map(), flagRoom = 20 * Math.max(0, ...b.nodes.map(n => n.flags.length)); let ox = 10, height = 0;
    for (const c of comp){ const rad = c.length === 1 ? 0 : Math.max(46, c.length * (R + 14) / Math.PI), side = 2 * (rad + R) + 12; c.forEach((id, i) => { const a = 2 * Math.PI * i / c.length - Math.PI / 2; P.set(id, [ox + rad + R + 6 + rad * Math.cos(a), flagRoom + rad + R + 6 + rad * Math.sin(a)]); }); ox += side + 10; height = Math.max(height, side + flagRoom); }
    const g = svgBox(ox, height, 'svg', 'graph');
    for (const e of b.edges){ const [x1, y1] = P.get(e.a), [x2, y2] = P.get(e.b); if (e.a === e.b){ g.append(s('circle', { cx: x1 + R * .8, cy: y1 - R * .8, r: 9, class: 'edge' })); continue; } const d = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / d, uy = (y2 - y1) / d, ends = [x1 + ux * R, y1 + uy * R, x2 - ux * (R + 2), y2 - uy * (R + 2)]; if (e.arrow || e.two) arrow(g, ...ends, 'edge', e.two); else g.append(s('path', { d: `M${ends[0]},${ends[1]} L${ends[2]},${ends[3]}`, class: 'edge' })); if (e.w !== null) g.append(s('text', { x: (x1 + x2) / 2 - uy * 10, y: (y1 + y2) / 2 + ux * 10 + 4, class: 'note' }, e.w)); }
    for (const n of b.nodes){ const [x, y] = P.get(n.id), e = s('g', { class: `node ${n.s ? 's-' + n.s : ''} ${n.tone ? 't-' + n.tone : ''}` }); e.append(s('circle', { cx: x, cy: y, r: R }), s('text', { x, y: y + 5 }, n.t)); g.append(e); }
    for (const n of b.nodes) if (n.flags.length){ const [x, y] = P.get(n.id); flagsSvg(g, n.flags, x, y - R - 1); }
    const out = h('div', 'svgs', g), L = b.legend; if (L && (L.visited.length || L.frontier.length)) out.append(h('p', 'legend', L.visited.length ? h('span', 'key s-visited', L.visited.join(', ')) : null, L.frontier.length ? h('span', 'key s-frontier', L.frontier.join(', ')) : null)); return out;
  },
  map(b){ if (!b.total) return empty(); return h('div', 'chips', ...b.entries.map(e => { const c = h('div', 'pair' + (e.m ? ' m-' + e.m : ''), h('span', 'pair-k', e.key), h('span', 'pair-v k-' + e.k, e.t)); c.dataset.flip = e.id; return c; })); },
  set(b){ if (!b.total) return empty(); return h('div', 'chips', ...b.cells.map(c => cellEl(c))); },
  object(b){ if (!b.fields.length) return empty(); return h('div', 'chips', ...b.fields.map(e => h('div', 'pair' + (e.m ? ' m-' + e.m : ''), h('span', 'pair-k', e.key), h('span', 'pair-v k-' + e.k, e.t)))); },
};
function drawTree(root){
  const nodes = [], edges = [], R0 = 17; let leaf = 0, maxT = 1;
  (function walk(n, d, parent){
    const me = { n, d, x: 0 }; nodes.push(me); maxT = Math.max(maxT, n.t.length); if (parent) edges.push([parent, me]);
    const kids = n.kids.map(k => k && walk(k, d + 1, me)), have = kids.filter(Boolean);
    if (!have.length) me.x = leaf++;
    else if (n.kids.length === 2 && have.length === 1){ me.x = have[0].x + (kids[0] ? .5 : -.5); if (me.x < 0){ const sh = -me.x; me.x = 0; shift(have[0], sh); } leaf = Math.max(leaf, me.x + 1); }
    else me.x = (have[0].x + have[have.length - 1].x) / 2;
    me.kids = have; return me;
  })(root, 0, null);
  function shift(m, by){ m.x += by; leaf = Math.max(leaf, m.x + 1); m.kids.forEach(k => shift(k, by)); }
  const R = Math.max(R0, maxT * 4 + 8), XG = 2 * R + 12, YG = 2 * R + 26, top = 6 + 20 * Math.max(0, ...nodes.map(m => m.n.flags.length - m.d)), minX = Math.min(...nodes.map(m => m.x)), px = m => 28 + R + (m.x - minX) * XG, py = m => top + R + m.d * YG;
  const g = svgBox(56 + 2 * R + (Math.max(...nodes.map(m => m.x)) - minX) * XG, top + 2 * R + Math.max(...nodes.map(m => m.d)) * YG + 8, 'svg', 'tree');
  for (const [a, b] of edges){ g.append(s('path', { d: `M${px(a)},${py(a)} L${px(b)},${py(b)}`, class: 'edge' })); if (b.n.tag) g.append(s('text', { x: (px(a) + px(b)) / 2 + 8, y: (py(a) + py(b)) / 2 + 4, class: 'note is-tag' }, b.n.tag)); }
  for (const m of nodes){ const e = s('g', { class: `node ${m.n.tone ? 't-' + m.n.tone : ''} ${m.n.m ? 'm-' + m.n.m : ''}` }); e.append(s('circle', { cx: px(m), cy: py(m), r: R }), s('text', { x: px(m), y: py(m) + 5 }, m.n.t)); if (m.n.end) e.append(s('circle', { cx: px(m), cy: py(m), r: R - 3.5, class: 'ring' })); g.append(e); }
  for (const m of nodes) flagsSvg(g, m.n.flags, px(m), py(m) - R - 1);
  return g;
}

/* ---------- movement: cells slide to their new place ---------- */
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
function flipCapture(el){ const m = new Map(); if (el) for (const n of el.querySelectorAll('[data-flip]')) m.set(n.dataset.flip, n.getBoundingClientRect()); return m; }
function flipApply(el, was, ms){
  if (!was.size || still() || ms < 60 || !el.animate) return;
  for (const n of el.querySelectorAll('[data-flip]')){
    const a = was.get(n.dataset.flip); if (!a){ n.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: ms, easing: 'ease-out' }); continue; }
    const b = n.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top; if (Math.abs(dx) > 1 || Math.abs(dy) > 1) n.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

const exportObj = { describe, draw, h, svg: s, flipCapture, flipApply, resetFlags, flagClass, valueText, CAP };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.PyRenderer = exportObj;
})();
