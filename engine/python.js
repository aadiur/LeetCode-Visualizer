"use strict";
(function(){
/* ===================== PYTHON LANGUAGE MODULE =====================
   Connects the Python interpreter to the common engine (see engine.js for the contract). */
const { LexError } = typeof require !== 'undefined' ? require('./lexer.js') : self.PyLexer;
const { parse, ParseError } = typeof require !== 'undefined' ? require('./parser.js') : self.PyParser;
const RT = typeof require !== 'undefined' ? require('./runtime.js') : self.PyRuntime;
const IN = typeof require !== 'undefined' ? require('./interpreter.js') : self.PyInterp;
const VI = typeof require !== 'undefined' ? require('./input.js') : self.VizInput;
const { PyList, PyObject, PyClass, PyFunction, PyError, mkFloat, TREE_NODE_CLASS, LIST_NODE_CLASS } = RT;
const { Interpreter, pyStr, shortVal, drive, nodeUse, walk, isFloat, num } = IN;

function splitArgs(s){ const out = []; let d = 0, cur = ''; for (const c of s){ if (c === '[') d++; if (c === ']') d--; if (c === ',' && !d){ out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
function typeOf(ann){
  let a = (ann || '').replace(/\s|typing\./g, '').replace(/^['"]|['"]$/g, '');
  const opt = /^Optional\[(.*)\]$/.exec(a); if (opt) a = opt[1].replace(/^['"]|['"]$/g, '');
  a = a.replace(/\|None$/, '');
  const l = /^(?:list|sequence|iterable|tuple)(?:\[(.*)\])?$/i.exec(a);
  if (l) return { k: 'list', of: l[1] ? typeOf(splitArgs(l[1])[0]) : { k: 'any' } };
  return { int: { k: 'int' }, float: { k: 'double' }, str: { k: 'str' }, bool: { k: 'bool' }, TreeNode: { k: 'tree' }, ListNode: { k: 'linked' }, Node: { k: 'node' } }[a] || { k: 'any' };
}

function open(source, opts){
  const interp = new Interpreter(opts);
  const ast = parse(source);
  const vars = interp.globals.vars;
  if (!ast.body.some(n => n.type === 'ClassDef' && n.name === 'Node')) vars.set('Node', VI.nodeClass('Node', VI.NODE_FIELDS[VI.nodeVariety(source)]));
  const preset = new Map(vars);
  const mine = v => v instanceof PyClass || v instanceof PyFunction;
  const defined = () => [...vars].filter(([k, v]) => mine(v) && preset.get(k) !== v);
  const paramInfo = fn => fn.params.map((p, i) => ({ p, i })).filter(({ p, i }) => !(i === 0 && fn.owner && fn.wrap !== 'static') && !p.star && !(fn.defaults && fn.defaults.has(p.name)))
    .map(({ p, i }) => { let type = typeOf(p.annotation); if (type.k === 'any' && !p.annotation){ const u = nodeUse(fn, i); if (u) type = { k: u === 'tree' ? 'tree' : 'linked' }; } return { name: p.name, type }; });

  return {
    interp, rec: interp.rec,
    load(){ interp.run(ast); },
    drove(){ return interp.rec.events.some(e => e.kind === 'CALL'); },
    designClass(name){ const k = vars.get(name); return k instanceof PyClass && preset.get(name) !== k ? k : null; },
    // The method LeetCode would call: not called by the other methods; the longest if several.
    entry(wanted){
      const classes = defined().filter(([, v]) => v instanceof PyClass);
      const pick = (cands, all) => {
        if (wanted){ const w = cands.find(c => c.name === wanted); if (w) return w; }
        const called = new Set();
        for (const c of all) walk(c.fn.body, n => { if (n.type === 'Call'){ const f = n.func, nm = f.type === 'Attribute' ? f.attr : f.type === 'Name' ? f.id : null; if (nm && nm !== c.name) called.add(nm); } });
        const free = cands.filter(c => !called.has(c.name)), from = free.length ? free : cands;
        return from.reduce((a, b) => size(b.fn) > size(a.fn) ? b : a);
      };
      const size = fn => { let n = 0; walk(fn.body, () => n++); return n; };
      const methodsOf = k => [...k.methods].filter(([m, fn]) => !/^__/.test(m) && fn instanceof PyFunction || (fn && fn.fn instanceof PyFunction)).map(([name, f]) => ({ name, klass: k, fn: f instanceof PyFunction ? f : f.fn }));
      const sol = classes.find(([n]) => n === 'Solution') || classes.find(([n]) => n === 'Codec');
      if (sol){
        const ms = methodsOf(sol[1]);
        if (ms.length){ const e = sol[0] === 'Codec' && ms.find(m => m.name === 'serialize') || pick(ms, ms); return { name: e.name, owner: sol[0], klass: e.klass, fn: e.fn, params: paramInfo(e.fn), codec: sol[0] === 'Codec' && !!sol[1].findMethod('deserialize') }; }
      }
      const fns = defined().filter(([, v]) => v instanceof PyFunction).map(([name, fn]) => ({ name, fn }));
      if (fns.length){ const e = pick(fns, fns); return { name: e.name, fn: e.fn, params: paramInfo(e.fn) }; }
      for (const [n, k] of classes){ const ms = methodsOf(k); if (ms.length) return { name: ms[0].name, owner: n, klass: k, fn: ms[0].fn, params: paramInfo(ms[0].fn) }; }
      return null;
    },
    mk: {
      scalar(v, t){ if (v instanceof VI.Float) return mkFloat(v.v); if (t.k === 'double' && typeof v === 'number') return mkFloat(v); return v; },
      list: vals => new PyList(vals),
      classOf: n => { const k = vars.get(n); return k instanceof PyClass ? k : n === 'TreeNode' ? TREE_NODE_CLASS : LIST_NODE_CLASS; },
    },
    construct: (klass, args) => drive(interp.call(klass, args, {}, klass.methods.get('__init__') ? klass.methods.get('__init__').line || 0 : 0)),
    callMethod: (obj, name, args) => { const m = obj.klass.findMethod(name); if (!m) throw new PyError('AttributeError', `'${obj.klass.name}' object has no attribute '${name}'`); return drive(interp.callFunction(m, [obj, ...args], {}, m.line || 0, `${obj.klass.name}.${name}`)); },
    callEntry(e, args){
      if (!e.klass) return drive(interp.callFunction(e.fn, args, {}, e.fn.line, e.name));
      const init = e.klass.findMethod('__init__');
      const inst = drive(interp.call(e.klass, [], {}, init && init.line || 0));
      return drive(interp.callFunction(e.klass.findMethod(e.name), [inst, ...args], {}, e.fn.line, `${e.klass.name}.${e.name}`));
    },
    isVoid: (e, v) => v === null && (!e.fn.returns || e.fn.returns === 'None'),
    text: v => pyStr(v), short: shortVal,
    result: v => VI.formatResult(v, x => x === true ? 'true' : x === false ? 'false' : typeof x === 'string' ? JSON.stringify(x) : isFloat(x) && isFinite(num(x)) ? Number(num(x)).toFixed(5) : pyStr(x)),
  };
}
function describeError(e){
  if (e instanceof LexError || e instanceof ParseError) return { type: 'SyntaxError', message: e.message, line: e.line, column: e.col };
  if (e instanceof PyError) return { type: e.pyType || 'RuntimeError', message: e.message, line: e.__line };
  return null;
}

const exportObj = { id: 'python', label: 'Python', open, describeError, words: { null: 'None', true: 'True', false: 'False' } };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.LangPython = exportObj;
})();
