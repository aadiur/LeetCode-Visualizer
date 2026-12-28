"use strict";
/* Runs user code away from the page's thread. The page stops a run by terminating this worker. */
if (typeof importScripts === 'function' && !self.PyEngine)
  importScripts('runtime.js', 'lexer.js', 'parser.js', 'trace.js', 'interpreter.js', 'input.js', 'python.js', 'clike-parser.js', 'clike-runtime.js', 'clike-exec.js', 'clike-typed.js', 'lang-cpp.js', 'lang-java.js', 'js-inspect.js', 'lang-js.js', 'detector.js', 'engine.js');
self.onmessage = e => {
  const m = e.data;
  if (!m || m.type !== 'run') return;
  let result;
  try { result = self.PyEngine.execute(m.opts); }
  catch (err){ result = { ok: false, language: m.opts.language, trace: null, error: { type: 'Internal error', message: String(err && err.message || err), line: null } }; }
  try { self.postMessage({ type: 'result', id: m.id, result }); }
  catch (err){ self.postMessage({ type: 'result', id: m.id, result: { ok: false, language: m.opts.language, trace: null, error: { type: 'Internal error', message: 'The recording could not be sent to the page: ' + err.message, line: null } } }); }
};
self.postMessage({ type: 'ready' });
