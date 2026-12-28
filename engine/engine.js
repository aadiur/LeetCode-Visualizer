"use strict";
(function(){
/* ===================== ENGINE COORDINATOR =====================
   execute(): code + input -> one plain, language-neutral result (safe to post from a worker).
   A language module provides open(source, limits) returning a session:
     load()                     run top-level code
     drove()                    did the program call its own functions?
     entry(name)                { name, owner?, params: [{name, type}] } or null
     designClass(name)          class to drive for ["MinStack","push",...] testcases
     mk, construct, callMethod, callEntry, isVoid, result, text, short
   and describeError(e). */
const req = (f, g) => typeof require !== 'undefined' ? require(f) : self[g];
const RT = req('./runtime.js', 'PyRuntime');
const VT = req('./trace.js', 'VizTrace');
const VI = req('./input.js', 'VizInput');
const DET = req('./detector.js', 'PyDetector');
const LANGS = { python: req('./python.js', 'LangPython') };
for (const l of [req('./lang-cpp.js', 'LangCpp'), req('./lang-java.js', 'LangJava'), req('./lang-js.js', 'LangJS')]) if (l) LANGS[l.id] = l;
const ALIASES = { python3: 'python', py: 'python', 'c++': 'cpp', js: 'javascript', pythondata: 'python' };
const { Trace, LimitError } = VT;

function languageId(name){ const n = String(name || '').trim().toLowerCase(); return ALIASES[n] || n; }
function isSupported(name){ return !!LANGS[languageId(name)]; }

const INPUT_LABELS = {
  leetcode: 'LeetCode testcase', failed: 'Failed LeetCode testcase', custom: 'Custom input',
  synthetic: 'Generated example', program: 'Values set in the code',
};

// opts: { language, code, input: { text, source } | null, entryName, limits, verify }
function execute(opts){
  RT.resetIdCounter();
  const language = languageId(opts.language || 'python'), lang = LANGS[language];
  const result = { ok: false, language, trace: null, error: null, limit: null, input: null, entry: null, returned: null, entryNote: null };
  if (!lang){
    result.error = { type: 'Unsupported language', message: `Execution is not supported yet for ${opts.language}. Supported: ${Object.values(LANGS).map(l => l.label).join(', ')}.`, line: null };
    return result;
  }
  let s = null;
  const given = opts.input && opts.input.text !== undefined && opts.input.text !== null && opts.input.text.trim() !== '';
  if (given) result.input = { text: opts.input.text, source: opts.input.source || 'custom' };
  try {
    s = lang.open(opts.code, Object.assign({ verify: opts.verify }, opts.limits));
    s.rec.record('START', 0, 'Program starts');
    // A program with its own main() reads the input itself.
    const ranMain = s.load(given ? opts.input.text : null) === true;
    if (!ranMain && (given || (!s.drove() && !s.rec.out))) drive(s, opts, result, given);
    if (!result.input) result.input = { text: '', source: 'program' };
    s.rec.record('END', s.rec.lastLine || 0, result.returned !== null ? `Finished. Result: ${result.returned}` : 'Finished');
    result.ok = true;
  } catch (e){
    result.error = describe(e, lang, s);
    result.limit = result.error.limit || null;
    if (s && e.__line === undefined && s.rec.events.length && !(e instanceof VI.InputError)){
      try { s.rec.record('ERROR', result.error.line || 0, `${result.error.type}: ${result.error.message}`); } catch (_){ /* state too large to capture; the last good step stays */ }
    }
  }
  if (s) result.trace = s.rec.data();
  return result;
}

function drive(s, opts, result, given){
  let parsed = given ? VI.parseValues(result.input.text) : null;
  // Design problems: ["MinStack","push","top"] / [[],[1],[]]
  if (parsed && parsed.values.length === 2 && parsed.values.every(Array.isArray) && typeof parsed.values[0][0] === 'string' && s.designClass(parsed.values[0][0])){
    const [ops, argLists] = parsed.values;
    if (ops.length !== argLists.length) throw new VI.InputError(`The testcase lists ${ops.length} operations but ${argLists.length} argument lists.`);
    result.entry = { name: ops[0], owner: ops[0], params: [], design: true };
    let obj = null; const out = [];
    ops.forEach((op, i) => {
      const params = s.methodParams ? s.methodParams(ops[0], i ? op : null, argLists[i].length) : null;
      const args = argLists[i].map((v, j) => VI.makeBuilder(s.mk, opts.code)([(params && params[j]) || { name: 'argument', type: { k: 'any' } }], { names: [null], values: [v] })[0]);
      if (i === 0){ obj = s.construct(s.designClass(ops[0]), args); if (s.setDriver) s.setDriver([['obj', obj]]); out.push('null'); if (s.interp) s.interp.driver = [['obj', obj]]; }
      else { const r = s.callMethod(obj, op, args); out.push(s.result(r)); }
    });
    result.returned = '[' + out.join(',') + ']';
    return;
  }
  const e = s.entry(opts.entryName);
  if (!e){
    if (given) throw new VI.InputError('There is no function or Solution class here to run the testcase with.');
    return;
  }
  result.entry = { name: e.name, owner: e.owner || null, params: e.params };
  if (!given){
    for (const p of e.params) if (p.type.k === 'node') p.variety = VI.nodeVariety(opts.code);
    const text = VI.synthText(e.params);
    result.input = { text, source: 'synthetic' };
    parsed = text ? VI.parseValues(text) : { names: [], values: [] };
    result.entryNote = `${e.owner ? e.owner + '().' : ''}${e.name}(...)  —  ` + e.params.map((p, i) => `${p.name} = ${p.type.k === 'tree' ? 'tree(' + text.split('\n')[i] + ')' : p.type.k === 'linked' ? 'list(' + text.split('\n')[i] + ')' : text.split('\n')[i]}`).join(', ');
  }
  const args = VI.makeBuilder(s.mk, opts.code)(e.params, parsed);
  s.interp.driver = e.params.map((p, i) => [p.name, args[i]]);
  let v = s.callEntry(e, args);
  const first = args[0];
  if (e.codec){ v = s.callEntry(Object.assign({}, e, { name: 'deserialize' }), [v]); result.returned = s.result(v); }
  else if (s.isVoid(e, v) && args.length){ result.returned = s.result(first); s.rec.out += s.text(first) + '\n'; return; } // in-place problems are judged on their first argument
  else result.returned = s.result(v);
  if (result.returned === 'null' && returnsNode(opts.code, e.name)) result.returned = '[]'; // LeetCode prints an empty tree or list this way
  if (!s.isVoid(e, v)) s.interp.driver = s.interp.driver.concat([['result', v]]);
  s.rec.out += s.text(v) + '\n';
}

function returnsNode(code, name){
  const N = '(?:TreeNode|ListNode|_?Node)', f = name.replace(/\$/g, '\\$&');
  return new RegExp(`${N}\\s*\\*?\\s*\\*?\\s*${f}\\s*\\(|def\\s+${f}\\s*\\([\\s\\S]*?\\)\\s*->[^:\\n]*${N}|@returns?\\s*\\{[^}]*${N}[^}]*\\}(?:(?!\\*/)[\\s\\S])*\\*/\\s*(?:(?:var|let|const|function)\\s+)*${f}\\b`).test(code);
}

function describe(e, lang, s){
  const line = e.__line !== undefined && e.__line !== null ? e.__line : e.line !== undefined && e.line !== null ? e.line : s ? s.rec.lastLine : null;
  if (e instanceof LimitError) return { type: LIMIT_NAMES[e.limit] || 'Limit reached', message: e.message, line, limit: e.limit };
  if (e instanceof VI.InputError) return { type: 'Input error', message: e.message, line: null };
  if (e instanceof RangeError && /call stack/i.test(e.message)) return { type: 'Recursion limit', message: 'The recursion is too deep for the browser stack.', line, limit: 'recursion' };
  const d = lang.describeError(e);
  if (d) return Object.assign({ line }, d, { line: d.line !== undefined && d.line !== null ? d.line : line });
  return { type: 'Internal error', message: (e && e.message) || String(e), line, stack: e && e.stack };
}
const LIMIT_NAMES = { steps: 'Step limit', operations: 'Step limit', time: 'Time limit', recursion: 'Recursion limit', memory: 'Memory limit', history: 'History limit', output: 'Output limit' };

// Attach playback to a plain result (after it crossed from the worker, or directly).
function hydrate(result){
  const t = new Trace(result.trace || { events: [], deltas: [], checkpoints: [], out: '', ptr: {}, stats: {} });
  return Object.assign({}, result, { steps: t.steps, trace: t, output: VT.outputLines(t.data.out), meta: { stats: t.data.stats, ptr: t.data.ptr } });
}
function runSource(opts){ return hydrate(execute(opts)); }
function runPython(source, opts = {}){
  const { maxSteps, maxMs, maxDepth } = opts;
  return Object.assign(runSource({ language: 'python', code: source, input: opts.input, limits: { maxSteps, maxMs, maxDepth }, verify: opts.verify }), { source });
}

const exportObj = { execute, hydrate, runSource, runPython, languageId, isSupported, LANGS, INPUT_LABELS, computeRoles: DET.metaOf, pickVizVars: DET.pickVizVars, objectPointerList: DET.objectPointerList, computeGridOverlay: DET.computeGridOverlay };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.PyEngine = exportObj;
})();
