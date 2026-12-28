"use strict";
// Writes dist/: the extension on its own, ready for "Load unpacked" or zipping. Usage: node pack.js
const fs = require('fs'), path = require('path'), at = f => path.join(__dirname, f), { ENGINE, UI } = require('./build.js');
const files = ['manifest.json', 'panel.html', 'popup.html', 'LICENSE', 'engine/worker.js', 'engine/style.css', ...fs.readdirSync(at('content')).map(f => 'content/' + f), ...fs.readdirSync(at('icons')).map(f => 'icons/' + f), ...ENGINE.concat(UI.filter(f => !['examples', 'viz-main'].includes(f))).map(f => `engine/${f}.js`)];
// Everything the manifest, the panel and the worker load has to be in the list.
const m = JSON.parse(fs.readFileSync(at('manifest.json'), 'utf8')), need = [...m.content_scripts.flatMap(c => [...c.js, ...(c.css || [])]), ...Object.values(m.icons), m.action.default_popup, ...m.web_accessible_resources.flatMap(w => w.resources), ...[...fs.readFileSync(at('panel.html'), 'utf8').matchAll(/(?:src|href)="([^"]+)"/g)].map(x => x[1]), ...[...fs.readFileSync(at('engine/worker.js'), 'utf8').matchAll(/'([\w-]+\.js)'/g)].map(x => 'engine/' + x[1])];
const missing = need.filter(f => !files.includes(f) || !fs.existsSync(at(f))); if (missing.length){ console.error('Missing from the package: ' + missing.join(', ')); process.exit(1); }
const out = at('dist/leetcode-visualizer-extension'); fs.rmSync(out, { recursive: true, force: true });
for (const f of files){ fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true }); fs.copyFileSync(at(f), path.join(out, f)); }
console.log(`${files.length} files in dist/leetcode-visualizer-extension (version ${m.version})`);
