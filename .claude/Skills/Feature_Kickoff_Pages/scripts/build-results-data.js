#!/usr/bin/env node
// Builds the per-supplier results data for a feature kickoff:
//   - test cases run by category  = latest verdict per TC-ID from the supplier's run logs,
//     joined to the category of that TC-ID in the feature's test-case folder;
//   - bugs                        = rows of the supplier's bug sheet (.xlsx or .csv);
//   - severity                    = the sheet's Severity column, else severity.json (QA classification);
//   - critical pop-up content     = critical-details.json, else the sheet's Description / Repro Steps.
// Every number on the pages comes from this script. Usage:
//   node build-results-data.js <workspace>/results.config.json [out.json]
// Exit codes: 0 ok, 1 bad input, 2 needs a human decision (unclassified bugs / critical bugs without detail).
'use strict';
const fs = require('fs'), path = require('path');

function findRoot(start) {
  let d = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(d, 'CLAUDE.md')) && fs.existsSync(path.join(d, 'NDC_Integration'))) return d;
    const up = path.dirname(d); if (up === d) throw new Error('repo root (CLAUDE.md + NDC_Integration/) not found above ' + start); d = up;
  }
}

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x !== ''));
}

function readTable(file, root) {
  if (/\.xlsx$/i.test(file)) return require(path.join(root, 'NDC_Integration/Harness/Retest/lib/xlsx.js')).readSheet(file);
  if (/\.csv$/i.test(file)) return parseCsv(fs.readFileSync(file, 'utf8'));
  throw new Error('bug sheet must be .xlsx or .csv: ' + file);
}

const col = (h, ...names) => { for (const n of names) { const i = h.findIndex(x => String(x).trim().toLowerCase() === n); if (i >= 0) return i; } return -1; };
const stripHtml = s => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

function sheetSeverity(v) {
  const s = String(v || '').trim().toLowerCase(); if (!s) return null;
  if (/critical|^1\b/.test(s)) return 'Critical';
  if (/high|major|^2\b/.test(s)) return 'Major';
  return 'Minor';
}

function endpointOf(title, candidates, general) {
  const tags = (title.match(/\[[^\]]*\]/g) || []).map(t => t.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const cands = candidates.map(c => [c, c.toUpperCase().replace(/[^A-Z0-9]/g, '')]).sort((a, b) => b[1].length - a[1].length);
  for (let i = tags.length - 1; i >= 0; i--) for (const [c, n] of cands) if (n && tags[i].includes(n)) return c;
  return general;
}

function build(configPath) {
  const cfgDir = path.dirname(path.resolve(configPath));
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const root = findRoot(cfgDir);
  const R = p => path.isAbsolute(p) ? p : path.join(root, p);
  const W = p => path.isAbsolute(p) ? p : path.join(cfgDir, p);
  const problems = [], decisions = [];
  for (const k of ['feature', 'casesDir', 'suppliers']) if (!cfg[k]) problems.push('results.config.json: missing "' + k + '"');
  if (problems.length) { const e = new Error(problems.join('\n')); e.code = 1; throw e; }

  // 1. category of every active TC-ID
  const casesDir = R(cfg.casesDir), exclude = new Set(cfg.excludeDirs || []);
  const catOf = {}, suite = {}; let pending = 0;
  (function walk(dir, cat, excluded) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name), st = fs.statSync(full);
      if (st.isDirectory()) { walk(full, cat || name, excluded || exclude.has(name)); continue; }
      if (!/\.csv$/i.test(name)) continue;
      const rows = parseCsv(fs.readFileSync(full, 'utf8')); if (!rows.length) continue;
      const h = rows[0], idc = col(h, 'id', 'tc-id', 'tc id'), cc = col(h, 'category');
      if (idc < 0) continue;
      for (const r of rows.slice(1)) {
        const id = (r[idc] || '').trim(); if (!id) continue;
        if (excluded) { pending++; continue; }
        const c = cat || (cc >= 0 && r[cc]) || 'Uncategorised';
        catOf[id] = c; suite[c] = (suite[c] || 0) + 1;
      }
    }
  })(casesDir, null, false);
  if (!Object.keys(suite).length) { const e = new Error('no test cases found under ' + cfg.casesDir); e.code = 1; throw e; }
  const order = (cfg.categoryOrder || []).filter(c => suite[c]).concat(Object.keys(suite).filter(c => !(cfg.categoryOrder || []).includes(c)).sort());

  // 2. severity + critical details (workspace files, both optional)
  const sevFile = W(cfg.severityFile || 'severity.json'), detFile = W(cfg.criticalDetailsFile || 'critical-details.json');
  const sevMap = fs.existsSync(sevFile) ? JSON.parse(fs.readFileSync(sevFile, 'utf8')) : {};
  const details = fs.existsSync(detFile) ? JSON.parse(fs.readFileSync(detFile, 'utf8')) : {};
  const candidates = (cfg.steps || []).concat(cfg.extraEndpoints || []);
  const general = cfg.generalEndpoint || (cfg.feature + ' (general)');

  const out = { feature: cfg.feature, bugTracker: cfg.bugTracker || null, casesLabel: cfg.casesLabel || cfg.casesDir,
    order, desc: cfg.categoryDescriptions || {}, steps: cfg.steps || [], chips: cfg.chips || [], pending,
    criticalMeaning: cfg.criticalMeaning || '', severityRule: cfg.severityRule || '',
    generated: new Date().toISOString(), names: {}, suppliers: {} };

  for (const s of cfg.suppliers) {
    out.names[s.code] = s.name || s.code;
    // verdicts: later files and later lines win
    const v = {};
    for (const f of s.logs || []) {
      const fp = R(f); if (!fs.existsSync(fp)) { problems.push(s.code + ': run log not found: ' + f); continue; }
      for (const l of fs.readFileSync(fp, 'utf8').split(/\r?\n/)) {
        if (!l.trim()) continue; let o; try { o = JSON.parse(l); } catch { continue; }
        if (o.type === 'test_case' || o.kind === 'test_case' || o.entry === 'test_case') v[o.tc_id || o.id] = String(o.verdict || o.status || '').toUpperCase();
      }
    }
    const cats = {}, unmapped = [];
    for (const c of order) cats[c] = { suite: suite[c], run: 0, PASS: 0, FAIL: 0, BLOCKED: 0 };
    for (const [id, verdict] of Object.entries(v)) {
      const c = catOf[id]; if (!c) { unmapped.push(id); continue; }
      const k = cats[c]; k.run++; k[verdict] = (k[verdict] || 0) + 1;
    }
    const totals = { run: 0, PASS: 0, FAIL: 0, BLOCKED: 0 };
    for (const k of Object.values(cats)) for (const f of Object.keys(totals)) totals[f] += k[f] || 0;

    // bugs
    let bugs = [], sevSource = 'qa', sevOverrides = 0;
    if (s.bugSheet) {
      const fp = R(s.bugSheet);
      if (!fs.existsSync(fp)) problems.push(s.code + ': bug sheet not found: ' + s.bugSheet);
      else {
        const rows = readTable(fp, root), h = rows[0] || [];
        const ci = col(h, 'id', 'work item id'), ti = col(h, 'title'), si = col(h, 'state'), vi = col(h, 'severity');
        const di = col(h, 'description'), ri = col(h, 'repro steps', 'steps to reproduce');
        if (ci < 0 || ti < 0) problems.push(s.code + ': bug sheet needs ID and Title columns: ' + s.bugSheet);
        if (vi >= 0) sevSource = 'sheet';
        for (const r of rows.slice(1)) {
          if (!r[ci]) continue;
          const id = String(r[ci]).trim(), title = String(r[ti] || '').replace(/\s+/g, ' ').trim();
          const fromSheet = vi >= 0 ? sheetSeverity(r[vi]) : null, fromQa = sevMap[id] || null;
          const sev = fromQa || fromSheet;
          if (fromQa && fromSheet && fromQa !== fromSheet) sevOverrides++;
          const b = { id, title, state: si >= 0 ? (String(r[si] || '').trim() || null) : null, endpoint: endpointOf(title, candidates, general),
            sev: sev || 'UNCLASSIFIED', sevFrom: fromQa ? 'qa' : (fromSheet ? 'sheet' : null) };
          if (!sev) decisions.push(s.code + ' bug ' + id + ' has no severity: add it to ' + path.basename(sevFile) + ' (QA classification, confirm with the user) — "' + title + '"');
          if (details[id]) b.detail = details[id];
          else if (sev === 'Critical' && (di >= 0 || ri >= 0) && (r[di] || r[ri])) {
            const steps = stripHtml(r[ri]).split('\n').map(x => x.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(Boolean);
            b.detail = { source: 'sheet', description: stripHtml(r[di]) || null, steps: steps.length ? steps : null };
          }
          if (sev === 'Critical' && !b.detail) decisions.push(s.code + ' critical bug ' + id + ' has no pop-up content: add it to ' + path.basename(detFile) + ' (from a repo bug report, the test case it names, or the title only; never invented) — "' + title + '"');
          bugs.push(b);
        }
      }
    }
    const bySev = {}, byState = {}, byEp = {};
    for (const b of bugs) { bySev[b.sev] = (bySev[b.sev] || 0) + 1; if (b.state) byState[b.state] = (byState[b.state] || 0) + 1; byEp[b.endpoint] = (byEp[b.endpoint] || 0) + 1; }
    out.suppliers[s.code] = { runLabel: s.runLabel || '', chips: s.chips || null, logs: s.logs || [], bugSheet: s.bugSheet || null,
      categories: cats, totals, unmapped, bugs, bySev, byState, byEp, sevSource, sevOverrides };
  }

  // 3. nothing sensitive in the bug text we publish
  const text = JSON.stringify(out.suppliers);
  const leaks = [];
  const pnr = /\b[Pp][Nn][Rr]\b[^A-Za-z0-9{]{1,6}([A-Z0-9]{6})\b/g; let m;
  const allow = new Set(['SAMPLE'].concat(cfg.leakAllow || []));
  while ((m = pnr.exec(text))) if (!allow.has(m[1])) leaks.push('booking reference after "pnr": ' + m[1]);
  if (/[Xx]-[Aa][Pp][Ii]-[Kk][Ee][Yy]["':\s]+(?!\{\{)[A-Za-z0-9_\-]{16,}/.test(text)) leaks.push('an x-api-key value');
  if (/[Pp]assword["':\s]+(?!\{\{)\S{4,}/.test(text)) leaks.push('a password value');
  for (const l of leaks) problems.push('possible sensitive value in bug text or pop-up content: ' + l);

  if (problems.length) { const e = new Error(problems.join('\n')); e.code = 1; throw e; }
  if (decisions.length) { const e = new Error('Needs a decision before the pages can be built:\n- ' + decisions.join('\n- ')); e.code = 2; throw e; }
  return out;
}

module.exports = { build };

if (require.main === module) {
  const [cfg, outFile] = process.argv.slice(2);
  if (!cfg) { console.error('usage: node build-results-data.js <results.config.json> [out.json]'); process.exit(1); }
  try {
    const d = build(cfg);
    if (outFile) fs.writeFileSync(outFile, JSON.stringify(d, null, 1));
    for (const [code, s] of Object.entries(d.suppliers)) {
      console.log(code + ': run ' + s.totals.run + ' (pass ' + s.totals.PASS + ', fail ' + s.totals.FAIL + ', blocked ' + s.totals.BLOCKED + '); bugs ' + s.bugs.length + ' ' + JSON.stringify(s.bySev) + (s.unmapped.length ? '; not in the suite: ' + s.unmapped.join(', ') : ''));
    }
  } catch (e) { console.error(e.message); process.exit(e.code || 1); }
}
