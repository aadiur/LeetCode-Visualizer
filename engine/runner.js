"use strict";
(function(){
/* ===================== RUNNER =====================
   run(opts) -> Promise of a hydrated result, executed in a Web Worker.
   A new run or cancel() terminates the worker, so runaway code can always be stopped. */
const E = typeof require !== 'undefined' ? require('./engine.js') : self.PyEngine;
const HARD_MS = 15000; // the engine has its own time limit; this one covers a worker that stopped answering

function createRunner(makeWorker){
  let worker = null, current = null, nextId = 1, broken = !makeWorker;
  function spawn(){
    try { worker = makeWorker(); } catch (e){ worker = null; broken = true; return; }
    worker.onmessage = e => {
      if (e.data.type === 'ready'){ if (worker) worker.ready = true; return; }
      if (e.data.type !== 'result' || !current || e.data.id !== current.id) return;
      const c = current; current = null; clearTimeout(c.timer); c.resolve(E.hydrate(e.data.result));
    };
    worker.onerror = e => {
      if (e.preventDefault) e.preventDefault();
      const c = current, started = worker && worker.ready; drop();
      if (!started) broken = true; // workers are not allowed here: run on the page instead
      if (!c) return; current = null; clearTimeout(c.timer);
      c.resolve(started ? failed(c.opts, 'Internal error', e.message || 'The execution worker stopped.') : E.runSource(c.opts));
    };
  }
  function drop(){ if (worker){ worker.onmessage = worker.onerror = null; worker.terminate(); worker = null; } }
  const failed = (opts, type, message, limit) => E.hydrate({ ok: false, language: opts.language, trace: null, entry: null, returned: null, entryNote: null, input: opts.input ? { text: opts.input.text, source: opts.input.source || 'custom' } : null, limit: limit || null, error: { type, message, line: null } });
  function cancel(reason){
    if (!current) return false;
    const c = current; current = null; clearTimeout(c.timer); drop();
    c.resolve(Object.assign(reason === 'time' ? failed(c.opts, 'Time limit', `Execution was stopped after ${HARD_MS / 1000} seconds.`, 'time') : failed(c.opts, 'Stopped', 'You stopped this run.'), { cancelled: reason !== 'time' }));
    return true;
  }
  function run(opts){
    cancel('replaced');
    if (!worker && !broken) spawn();
    if (broken) return new Promise(r => setTimeout(() => r(E.runSource(opts)), 0));
    return new Promise(resolve => {
      const id = nextId++;
      current = { id, opts, resolve, timer: setTimeout(() => cancel('time'), HARD_MS) };
      worker.postMessage({ type: 'run', id, opts });
    });
  }
  return { run, cancel, get busy(){ return !!current; }, get inWorker(){ return !broken; }, dispose(){ cancel(); drop(); } };
}
const exportObj = { createRunner, HARD_MS };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.VizRunner = exportObj;
})();
