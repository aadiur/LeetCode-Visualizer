"use strict";
/* What the player draws, checked without a browser: renderer.describe() turns a step into plain
   blocks. Covers the structures of the specification in all four languages, plus size limits. */
const E = require('../engine/engine.js'), R = require('../engine/renderer.js'), EX = require('../engine/examples.js');
let pass = 0, fail = 0; const ok = (n, c, got) => { if (c) pass++; else { fail++; console.log('FAIL', n, got === undefined ? '' : JSON.stringify(got).slice(0, 400)); } };
const LANGS = ['python', 'cpp', 'java', 'javascript'];
const frames = (language, code, text) => { const r = E.runSource({ language, code, input: text === undefined ? null : { text } }); return { r, d: r.steps.map(s => R.describe(s, r.meta, { words: E.LANGS[language].words })) }; };
const all = (d, f) => d.flatMap(x => x.blocks.filter(f)), ex = id => EX.find(e => e.id === id);

for (const l of LANGS){
  const run = id => frames(l, ex(id).code[l], ex(id).input);
  { const { r, d } = run('islands'), g = all(d, b => b.kind === 'grid'); ok(`grid drawn ${l}`, g.length > 50 && g[0].nR === 3 && g[0].nC === 4);
    ok(`grid writes and active cell ${l}`, g.some(b => b.rows.flat().some(c => c.m === 'write')) && g.some(b => b.active));
    const deep = d.find(x => x.depth >= 4); ok(`call stack ${l}`, deep && deep.stack[0].active && deep.stack.length === deep.depth && deep.stack[0].vars.some(v => v.name === 'r'), deep && deep.stack); ok(`return value shown ${l}`, d.some(x => x.stack[0] && x.stack[0].ret)); ok(`same steps drawn ${l}`, d.length === r.steps.length); }
  { const { d } = run('twosum'); ok(`array reads ${l}`, all(d, b => b.kind === 'array' && b.cells.some(c => c.m === 'read')).length > 0); ok(`array pointer ${l}`, all(d, b => b.kind === 'array' && b.ptrs.some(p => p.name === 'i')).length > 0 || l === 'python'); ok(`map insert ${l}`, all(d, b => b.kind === 'map' && b.entries.some(e => e.m === 'write')).length > 0); }
  { const { d } = run('parens'), s = all(d, b => b.kind === 'stack'); ok(`stack ${l}`, Math.max(...s.map(b => b.total)) === 3, s.slice(-1)); }
  { const { d } = run('reverse'), b = all(d, x => x.kind === 'linked'), order = x => x.rows.map(r => r.nodes.map(n => n.t).join('')); ok(`linked list reversed ${l}`, order(b[b.length - 1])[0] === '54321', order(b[b.length - 1])); ok(`list split while reversing ${l}`, b.some(x => x.rows.length === 2)); ok(`pointer flags ${l}`, b.some(x => x.rows.some(r => r.nodes.some(n => n.flags.includes('prev'))))); }
  { const { d } = run('levels'), t = all(d, b => b.key === '#tree'), size = n => n ? 1 + n.kids.reduce((s, k) => s + size(k), 0) : 0; ok(`whole tree stays visible ${l}`, t.every(b => b.trees.length === 1 && size(b.trees[0]) === 6)); const q = all(d, b => ['queue', 'stack-front'].includes(b.kind)); ok(`queue ${l}`, q.some(b => b.total === 3) , all(d, b => /todo|queue/.test(b.title)).map(b => b.kind).slice(0, 3)); }
  { const { d } = run('path'), g = all(d, b => b.kind === 'graph'), L = g[g.length - 1]; ok(`graph ${l}`, L && L.nodes.length === 6 && L.edges.length === 5 && L.edges.every(e => !e.arrow), L); ok(`visited and frontier ${l}`, g.some(b => b.nodes.some(n => n.s === 'visited')) && L.legend.visited.length === 1, L.legend); ok(`set ${l}`, all(d, b => b.kind === 'set').length > 0); }
  { const { d } = run('kth'); ok(`heap ${l}`, all(d, b => b.kind === 'heap' && b.total === 3).length > 0, all(d, b => b.title === 'heap').map(b => b.kind).slice(0, 2)); }
}
// Shapes that could hang or mislead a naive renderer
{ const { d } = frames('python', 'class Node:\n    def __init__(self, v):\n        self.val = v\n        self.next = None\na = Node(1)\nb = Node(2)\na.next = b\nb.next = a\n'); const b = d[d.length - 1].blocks.find(x => x.kind === 'linked'); ok('cycle in a list', b && b.rows.length === 1 && b.rows[0].end === 'cycle' && b.rows[0].to === 0, b); }
{ const { d } = frames('python', 'class Node:\n    def __init__(self, v):\n        self.val = v\n        self.prev = None\n        self.next = None\na = Node(1)\nb = Node(2)\na.next = b\nb.prev = a\n'); const b = d[d.length - 1].blocks.find(x => x.kind === 'linked'); ok('doubly linked', b && b.rows[0].nodes[0].both, b); }
{ const { d } = frames('python', 'a = [1, 2]\nb = a\nb.append(3)\n'); const b = d[d.length - 1].blocks; ok('one object, two names', b.length === 1 && b[0].title === 'a = b', b); }
{ const { d } = frames('python', 'class P:\n    def __init__(self):\n        self.x = 1\n        self.name = "k"\np = P()\np.x = 5\n'); ok('object fields', all(d, b => b.kind === 'object' && b.fields.some(f => f.key === 'x' && f.t === '5' && f.m === 'write')).length === 1); }
{ const { d } = frames('python', 'grid = [[0, 0], [0, 0]]\nseen = set()\nfor r in range(2):\n    for c in range(2):\n        seen.add((r, c))\n        grid[r][c] = 1\n'); ok('visited cells of a grid', all(d, b => b.kind === 'grid' && b.rows.flat().filter(c => c.s === 'visited').length === 4).length > 0); }
{ const { d } = frames('python', 'a = [0] * 5000\nfor i in range(4990, 4999):\n    a[i] = 7\n'); const b = d[d.length - 2].blocks[0]; ok('large array is windowed around the work', b.cells.length === R.CAP.cells && b.total === 5000 && b.from > 4000 && b.cells.some(c => c.t === '7'), [b.cells.length, b.from]); }
{ const { d } = frames('python', 'g = [[0] * 200 for _ in range(100)]\ng[90][150] = 1\n'); const b = d[d.length - 1].blocks[0]; ok('large grid is windowed', b.rows.length <= R.CAP.rows && b.rows[0].length <= R.CAP.cols && b.nR === 100, [b.rows.length, b.nC]); }
{ const { d } = frames('python', 'def f(n):\n    if n == 0:\n        return 0\n    return 1 + f(n - 1)\nf(60)\n'); const m = d.reduce((a, b) => b.depth > a.depth ? b : a); ok('deep call stack is capped and counted', m.stack.length === R.CAP.frames && m.hiddenFrames === m.depth - R.CAP.frames, [m.depth, m.hiddenFrames]); }
{ const { r, d } = frames('python', 'x = 1\ny = [1]\nx = 2\nx = 3\n'); const sig = i => JSON.stringify(d[i].blocks); ok('an untouched block keeps its description (so it is not redrawn)', r.steps.length > 4 && sig(d.length - 1) === sig(d.length - 2)); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
