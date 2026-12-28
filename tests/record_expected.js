"use strict";
// Runs every program in tests/programs with the real toolchain and saves what it prints.
// Needs python3, g++ (C++20), a JDK (17+) and node. Usage: node tests/record_expected.js [language ...]
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');
const only = process.argv.slice(2), root = path.join(__dirname, 'programs');
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] });
const TOOLS = {
  python: ['.py', f => run('python3', [f])],
  cpp: ['.cpp', (f, tmp) => { run('g++', ['-std=c++20', '-w', '-o', path.join(tmp, 'a.out'), f]); return run(path.join(tmp, 'a.out'), []); }],
  java: ['.java', (f, tmp) => { run('javac', ['-nowarn', '-d', tmp, f]); return run('java', ['-cp', tmp, path.basename(f, '.java')]); }],
  javascript: ['.js', f => run(process.execPath, [f])],
};
for (const [lang, [ext, exec]] of Object.entries(TOOLS)){
  if (only.length && !only.includes(lang)) continue;
  for (const f of fs.readdirSync(path.join(root, lang)).filter(f => f.endsWith(ext))){
    const src = path.join(root, lang, f), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'viz-'));
    try { fs.writeFileSync(src.slice(0, -ext.length) + '.out', exec(src, tmp)); console.log('recorded', lang + '/' + f); }
    finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
}
