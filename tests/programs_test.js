"use strict";
// Differential tests. Every program in tests/programs/<language> was run with the real
// toolchain (python3, g++, javac, node) and its output saved as <name>.out; the visualizer's
// engine must print exactly the same. To re-record: node tests/record_expected.js
// Usage: node tests/programs_test.js [language ...]
const fs = require('fs'), path = require('path');
const E = require('../engine/engine.js');
const only = process.argv.slice(2), EXT = { python: '.py', cpp: '.cpp', java: '.java', javascript: '.js' };
let pass = 0, fail = 0;
for (const lang of Object.keys(EXT)){
  if (only.length && !only.includes(lang)) continue;
  const dir = path.join(__dirname, 'programs', lang);
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(EXT[lang])).sort()){
    const want = fs.readFileSync(path.join(dir, f.replace(EXT[lang], '.out')), 'utf8').replace(/\s+$/, '').split('\n');
    const r = E.runSource({ language: lang, code: fs.readFileSync(path.join(dir, f), 'utf8'), verify: true, limits: { maxSteps: 60000, maxMs: 60000, maxHistoryCells: 5e7 } });
    const got = r.trace.data.out.replace(/\s+$/, '').split('\n');
    const bad = want.findIndex((l, i) => l.trimEnd() !== (got[i] || '').trimEnd());
    if (!r.error && bad < 0 && got.length === want.length){ pass++; console.log(`PASS ${lang}/${f} (${want.length} lines, ${r.steps.length} steps)`); }
    else { fail++; console.log(`FAIL ${lang}/${f}` + (r.error ? `  ${r.error.type}: ${r.error.message} (line ${r.error.line + 1})${r.error.stack ? '\n' + r.error.stack.split('\n').slice(0, 5).join('\n') : ''}` : '')); if (bad >= 0) console.log(`  line ${bad + 1}\n   want ${want[bad]}\n   got  ${got[bad]}`); }
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
