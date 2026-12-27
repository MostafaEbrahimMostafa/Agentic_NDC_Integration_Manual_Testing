#!/usr/bin/env node
// Workspace helper for Feature_Kickoff_Pages.
//   list                         existing feature workspaces, their suppliers and published links
//   show <Feature>               one workspace in detail (suppliers, logs, bug sheets, links)
//   add-supplier <Feature> --code C --name "N" --logs a.jsonl,b.jsonl --bug-sheet s.xlsx --run-label "…" [--chips "Host=x;Selector=y"] [--dry-run]
//   refresh-supplier <Feature> --code C [--logs …] [--bug-sheet …] [--run-label …] [--chips …] [--dry-run]
// add-supplier refuses a code that is already there (use refresh-supplier); both check every path exists.
// Paths are repo-relative. Nothing is built or published here: run build-pages.js next.
'use strict';
const fs = require('fs'), path = require('path');

function findRoot(start) {
  let d = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(d, 'CLAUDE.md')) && fs.existsSync(path.join(d, 'NDC_Integration'))) return d;
    const up = path.dirname(d); if (up === d) throw new Error('repo root not found'); d = up;
  }
}
const root = findRoot(process.cwd());
const KDIR = path.join(root, 'NDC_Integration/Artifacts/Kickoff');
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const fail = m => { console.error(m); process.exit(1); };

function opts(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; o[k] = v; }
    else o._.push(a);
  }
  return o;
}
function workspaces() {
  if (!fs.existsSync(KDIR)) return [];
  return fs.readdirSync(KDIR).filter(n => !n.startsWith('_') && fs.statSync(path.join(KDIR, n)).isDirectory()).map(n => {
    const ws = path.join(KDIR, n), cfgF = path.join(ws, 'results.config.json'), pubF = path.join(ws, 'published.json');
    const cfg = fs.existsSync(cfgF) ? readJson(cfgF) : null, pub = fs.existsSync(pubF) ? readJson(pubF) : {};
    return { name: n, ws, cfgF, pubF, cfg, pub, hasFeature: fs.existsSync(path.join(ws, 'feature.json')) };
  });
}
function wsByName(name) {
  const all = workspaces(), w = all.find(x => x.name.toLowerCase() === String(name || '').toLowerCase());
  if (!w) fail('No workspace "' + name + '". Existing: ' + (all.map(x => x.name).join(', ') || 'none') + '. For a new feature, create NDC_Integration/Artifacts/Kickoff/<Feature>/.');
  if (!w.cfg) fail('Workspace "' + w.name + '" has no results.config.json yet (kickoff only). Create it from the Re-Issue example first.');
  return w;
}
function checkPaths(list, what) {
  const missing = list.filter(p => !fs.existsSync(path.isAbsolute(p) ? p : path.join(root, p)));
  if (missing.length) fail(what + ' not found:\n- ' + missing.join('\n- '));
}
function parseChips(s) { return String(s).split(';').map(x => x.split('=').map(y => y.trim())).filter(x => x[0] && x[1]); }
function rel(p) { return path.isAbsolute(p) ? path.relative(root, p).split(path.sep).join('/') : p.split('\\').join('/'); }

const o = opts(process.argv.slice(2)), cmd = o._[0];

if (cmd === 'list') {
  const all = workspaces();
  if (!all.length) { console.log('No feature workspaces yet in NDC_Integration/Artifacts/Kickoff/.'); process.exit(0); }
  for (const w of all) {
    console.log(w.name + (w.hasFeature ? '  [kickoff]' : '  [no kickoff]') + (w.cfg ? '' : '  [no results config]'));
    for (const s of (w.cfg && w.cfg.suppliers) || []) console.log('  - ' + s.code + ' (' + (s.name || s.code) + ')  page: ' + (w.pub[s.code + '-results.html'] || 'not published'));
    if (w.pub['kickoff.html']) console.log('  kickoff: ' + w.pub['kickoff.html']);
  }
  process.exit(0);
}

if (cmd === 'show') {
  const w = wsByName(o._[1]);
  console.log(JSON.stringify({ workspace: rel(w.ws), feature: w.cfg.feature, casesDir: w.cfg.casesDir, published: w.pub,
    suppliers: w.cfg.suppliers.map(s => ({ code: s.code, name: s.name, runLabel: s.runLabel, logs: s.logs, bugSheet: s.bugSheet })) }, null, 1));
  process.exit(0);
}

if (cmd === 'add-supplier' || cmd === 'refresh-supplier') {
  const w = wsByName(o._[1]);
  if (!o.code || o.code === true) fail('--code is required');
  const i = w.cfg.suppliers.findIndex(s => s.code === o.code);
  if (cmd === 'add-supplier' && i >= 0) fail(o.code + ' is already in ' + w.name + '. To update its logs or bug sheet, use refresh-supplier.');
  if (cmd === 'refresh-supplier' && i < 0) fail(o.code + ' is not in ' + w.name + ' yet. Use add-supplier.');
  const s = i >= 0 ? Object.assign({}, w.cfg.suppliers[i]) : { code: o.code };
  if (o.name && o.name !== true) s.name = o.name;
  if (o.logs && o.logs !== true) s.logs = String(o.logs).split(',').map(x => rel(x.trim())).filter(Boolean);
  if (o['bug-sheet'] && o['bug-sheet'] !== true) s.bugSheet = rel(o['bug-sheet']);
  if (o['run-label'] && o['run-label'] !== true) s.runLabel = o['run-label'];
  if (o.chips && o.chips !== true) s.chips = parseChips(o.chips);
  const need = ['name', 'logs', 'bugSheet', 'runLabel'].filter(k => !s[k] || (Array.isArray(s[k]) && !s[k].length));
  if (need.length) fail('Missing for ' + o.code + ': ' + need.join(', ') + ' (ask the user; do not guess).');
  checkPaths(s.logs, 'Run log(s)'); checkPaths([s.bugSheet], 'Bug sheet');
  const cfg = JSON.parse(JSON.stringify(w.cfg));
  if (i >= 0) cfg.suppliers[i] = s; else cfg.suppliers.push(s);
  if (o['dry-run']) { console.log('[dry-run] ' + w.name + ' would have suppliers: ' + cfg.suppliers.map(x => x.code).join(', ')); console.log(JSON.stringify(s, null, 1)); process.exit(0); }
  fs.writeFileSync(w.cfgF, JSON.stringify(cfg, null, 1) + '\n');
  console.log((i >= 0 ? 'Updated ' : 'Added ') + o.code + ' in ' + rel(w.cfgF) + '. Suppliers now: ' + cfg.suppliers.map(x => x.code).join(', '));
  console.log('Next: node .claude/Skills/Feature_Kickoff_Pages/scripts/build-pages.js ' + rel(w.ws));
  console.log('Then publish kickoff.html with url ' + (w.pub['kickoff.html'] || '(none yet)') + ' and ' + o.code + '-results.html ' + (w.pub[o.code + '-results.html'] ? 'with url ' + w.pub[o.code + '-results.html'] : 'as a NEW artifact (add its link to published.json)') + '.');
  process.exit(0);
}

console.log('usage:\n  node workspace.js list\n  node workspace.js show <Feature>\n  node workspace.js add-supplier <Feature> --code C --name "N" --logs a.jsonl,b.jsonl --bug-sheet s.xlsx --run-label "…" [--chips "Host=x;Selector=y"] [--dry-run]\n  node workspace.js refresh-supplier <Feature> --code C [--logs …] [--bug-sheet …] [--run-label …] [--dry-run]');
process.exit(cmd ? 1 : 0);
