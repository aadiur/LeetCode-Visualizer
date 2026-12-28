"use strict";
// Builds leetcode-visualizer.html: one self-contained file from engine/*, style.css and page_template.html.
// Usage: node build.js            build
//        node build.js --check    fail if the committed file is out of date
const fs = require('fs'), path = require('path'), at = f => path.join(__dirname, f);
const ENGINE = ['runtime', 'lexer', 'parser', 'trace', 'interpreter', 'input', 'python', 'clike-parser', 'clike-runtime', 'clike-exec', 'clike-typed', 'lang-cpp', 'lang-java', 'js-inspect', 'lang-js', 'detector', 'engine'];
const UI = ['runner', 'renderer', 'editor', 'view', 'examples', 'viz-main'];

function bundle(files){
  return files.map(f => {
    const code = fs.readFileSync(at(`engine/${f}.js`), 'utf8').replace(/<\/script/gi, '<\\/script');
    return `/* ---- engine/${f}.js ---- */\n(function(){\n${code}\n})();`;
  }).join('\n\n');
}
function build(){
  // The page also starts its worker from the engine block, so the worker's message handler belongs to it.
  const engine = bundle(ENGINE) + "\nif (typeof document === 'undefined'){\n" + bundle(['worker']) + '\n}';
  const parts = { CSS: fs.readFileSync(at('engine/style.css'), 'utf8'), ENGINE: engine, UI: bundle(UI) };
  const html = fs.readFileSync(at('page_template.html'), 'utf8').replace(/__(CSS|ENGINE|UI)__/g, (m, k) => parts[k]);
  const scripts = [...html.matchAll(/<script[^>]*>\n([\s\S]*?)\n<\/script>/g)];
  if (scripts.length !== 3) throw new Error('expected 3 script blocks, found ' + scripts.length);
  scripts.forEach(m => new Function(m[1])); // syntax check
  return html;
}
if (require.main === module){
  const html = build(), out = at('leetcode-visualizer.html');
  if (process.argv.includes('--check')){
    if (fs.readFileSync(out, 'utf8') !== html){ console.error('leetcode-visualizer.html is out of date. Run: npm run build'); process.exit(1); }
    console.log('leetcode-visualizer.html is up to date');
  } else { fs.writeFileSync(out, html); console.log(`built leetcode-visualizer.html, ${html.length} bytes, syntax valid`); }
}
module.exports = { build, ENGINE, UI };
