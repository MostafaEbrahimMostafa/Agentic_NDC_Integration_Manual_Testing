#!/usr/bin/env node
// Renders a feature's kickoff page and one results page per supplier from a workspace folder:
//   <workspace>/feature.json          kickoff content (optional; schema: references/feature-config.md)
//   <workspace>/results.config.json   supplier results inputs (optional)
//   <workspace>/severity.json, critical-details.json  (used by build-results-data.js)
// Outputs (in the workspace unless --out is given):
//   kickoff.html, <SupplierCode>-results.html, results-data.json
// Every inline script is syntax-checked and the output is scanned for sensitive values.
// Usage: node build-pages.js <workspace> [--out <dir>] [--no-results-in-kickoff]
'use strict';
const fs = require('fs'), path = require('path');
const { build } = require('./build-results-data.js');
const SKILL = path.join(__dirname, '..');
const T = f => fs.readFileSync(path.join(SKILL, 'templates', f), 'utf8');

const args = process.argv.slice(2);
const ws = args[0];
if (!ws) { console.error('usage: node build-pages.js <workspace> [--out <dir>] [--no-results-in-kickoff]'); process.exit(1); }
const outDir = args.includes('--out') ? args[args.indexOf('--out') + 1] : ws;
const resultsInKickoff = !args.includes('--no-results-in-kickoff');
fs.mkdirSync(outDir, { recursive: true });

const featureFile = path.join(ws, 'feature.json'), resultsFile = path.join(ws, 'results.config.json');
const hasFeature = fs.existsSync(featureFile), hasResults = fs.existsSync(resultsFile);
if (!hasFeature && !hasResults) { console.error('workspace has neither feature.json nor results.config.json: ' + ws); process.exit(1); }

const comp = T('sp-component.html');
const css = comp.split('<!--CSS-->')[1].split('<!--HTML-->')[0].trim();
const html = comp.split('<!--HTML-->')[1].split('<!--JS-->')[0].trim();
const js = comp.split('<!--JS-->')[1].trim();
const json = o => JSON.stringify(o).replace(/</g, '\\u003c');

function between(src, a, b, content) {
  const i = src.indexOf(a), j = src.indexOf(b);
  if (i < 0 || j < 0) throw new Error('template marker missing: ' + a);
  return src.slice(0, i + a.length) + content + src.slice(j);
}
function injectResults(src, data, codes) {
  const payload = Object.assign({}, data, { suppliers: Object.fromEntries(codes.map(c => [c, data.suppliers[c]])) });
  src = between(src, '/*SP-CSS-START*/', '/*SP-CSS-END*/', '\n' + css + '\n');
  src = between(src, '<!--SP-HTML-START-->', '<!--SP-HTML-END-->', '\n' + html + '\n');
  return between(src, '<!--SP-JS-START-->', '<!--SP-JS-END-->', '\n<script id="sp-data" type="application/json">' + json(payload) + '</script>\n<script>\n' + js + '\n</script>\n');
}

// ---- feature.json checks (structure only; content is the author's job) ----
function checkFeature(F) {
  const p = [];
  if (!F.title) p.push('feature.json: "title" is required');
  const J = F.journey;
  if (J) {
    const lists = J.variants && J.variants.length ? J.variants.map(v => [v.id, v.steps]) : [['steps', J.steps]];
    const n = (lists[0][1] || []).length;
    for (const [id, st] of lists) {
      if (!Array.isArray(st) || !st.length) { p.push('journey: "' + id + '" has no steps'); continue; }
      if (st.length !== n) p.push('journey: variant "' + id + '" has ' + st.length + ' steps, the first has ' + n);
      st.forEach((s, i) => { if (!s.nm || !s.ep) p.push('journey: "' + id + '" step ' + (i + 1) + ' needs "nm" and "ep"'); });
    }
  }
  if (F.price) {
    const P = F.price, combos = (P.toggles || []).reduce((acc, t) => acc.flatMap(a => t.options.map(o => a.concat(o[0]))), [[]]).map(a => a.join('|'));
    for (const k of combos) {
      const c = (P.cases || {})[k];
      if (!c) p.push('price: no case for "' + k + '"');
      else if (!Array.isArray(c.values) || c.values.length !== P.terms.length) p.push('price: case "' + k + '" needs ' + P.terms.length + ' values');
    }
  }
  return p;
}

function scan(name, src) {
  const p = [];
  const scripts = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  scripts.forEach((s, i) => { try { new Function(s); } catch (e) { p.push(name + ': inline script ' + (i + 1) + ' does not parse: ' + e.message); } });
  for (const m of src.matchAll(/<script id="[^"]+" type="application\/json">([\s\S]*?)<\/script>/g)) { try { JSON.parse(m[1]); } catch (e) { p.push(name + ': embedded JSON does not parse'); } }
  const allow = new Set(['SAMPLE']);
  for (const m of src.matchAll(/\b[Pp][Nn][Rr]\b[^A-Za-z0-9{]{1,6}([A-Z0-9]{6})\b/g)) if (!allow.has(m[1])) p.push(name + ': possible booking reference "' + m[1] + '"');
  if (/[Xx]-[Aa][Pp][Ii]-[Kk][Ee][Yy]["':\s]+(?!\{\{)[A-Za-z0-9_\-]{16,}/.test(src)) p.push(name + ': possible x-api-key value');
  return p;
}

let problems = [], data = null, written = [];
if (hasResults) {
  try { data = build(resultsFile); }
  catch (e) { console.error(e.message); process.exit(e.code || 1); }
  fs.writeFileSync(path.join(outDir, 'results-data.json'), JSON.stringify(data, null, 1));
}
if (hasFeature) {
  const F = JSON.parse(fs.readFileSync(featureFile, 'utf8'));
  problems = problems.concat(checkFeature(F));
  let page = T('kickoff.html').split('__TITLE__').join(F.title.replace(/</g, '&lt;'))
    .replace('__CSS__', () => T('kickoff.css')).replace('__FEATURE__', () => json(F));
  page = data && resultsInKickoff ? injectResults(page, data, Object.keys(data.suppliers))
    : between(between(between(page, '/*SP-CSS-START*/', '/*SP-CSS-END*/', ''), '<!--SP-HTML-START-->', '<!--SP-HTML-END-->', ''), '<!--SP-JS-START-->', '<!--SP-JS-END-->', '');
  problems = problems.concat(scan('kickoff.html', page));
  fs.writeFileSync(path.join(outDir, 'kickoff.html'), page); written.push('kickoff.html');
}
if (data) {
  for (const code of Object.keys(data.suppliers)) {
    const title = code + ' ' + data.feature + ' Results';
    const page = injectResults(T('supplier-wrapper.html').split('__TITLE__').join(title.replace(/</g, '&lt;')), data, [code]);
    const file = code + '-results.html';
    problems = problems.concat(scan(file, page));
    fs.writeFileSync(path.join(outDir, file), page); written.push(file);
  }
}
if (problems.length) { console.error('Build finished with problems (fix them before publishing):\n- ' + problems.join('\n- ')); process.exit(1); }
console.log('wrote ' + written.map(f => path.join(outDir, f)).join('\n      '));
if (data) for (const [code, s] of Object.entries(data.suppliers))
  console.log(code + ': run ' + s.totals.run + ' (pass ' + s.totals.PASS + ', fail ' + s.totals.FAIL + ', blocked ' + s.totals.BLOCKED + '); bugs ' + s.bugs.length + ' ' + JSON.stringify(s.bySev) + '; severity from ' + s.sevSource);
