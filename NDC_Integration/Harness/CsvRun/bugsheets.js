#!/usr/bin/env node
// CsvRun/bugsheets.js: collects every bug sheet in Resources/Re-Issue_Feature/BugsReports (.xlsx / .csv with an ID and a Title column)
// and checks that each ADO id has a BUGRT-<id> case in reissue_bug_cases.js. No API call.
//   node NDC_Integration/Harness/CsvRun/bugsheets.js            # coverage table; exit 1 if a sheet bug has no case
//   node NDC_Integration/Harness/CsvRun/bugsheets.js --json     # machine-readable list
const fs = require('fs');
const path = require('path');
const { readSheet } = require('../Retest/lib/xlsx.js');
const DIR = path.join(__dirname, '..', '..', '..', 'Resources', 'Re-Issue_Feature', 'BugsReports');
const { BUGS } = require('./reissue_bug_cases.js');

function csvRows(f) { return fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.split(',').map(x => x.replace(/^"|"$/g, ''))); }
const out = [];
for (const f of fs.readdirSync(DIR).filter(x => /\.(xlsx|csv)$/i.test(x) && !x.startsWith('~$')).sort()) {
  const rows = /\.xlsx$/i.test(f) ? readSheet(path.join(DIR, f)) : csvRows(path.join(DIR, f));
  const head = (rows[0] || []).map(x => String(x).trim().toLowerCase()), ci = head.indexOf('id'), ct = head.indexOf('title'), cs = head.indexOf('state');
  if (ci < 0 || ct < 0) { console.error(`WARN ${f}: no ID/Title columns, skipped`); continue; }
  for (const r of rows.slice(1)) if (/^\d+$/.test(String(r[ci]).trim())) out.push({ sheet: f, ado: Number(r[ci]), title: String(r[ct] || '').trim(), state: cs >= 0 ? r[cs] : '' });
}
const have = new Set(BUGS.map(b => b[0]));
const seen = new Set(), dup = [];
for (const o of out) { o.covered = have.has(o.ado); if (seen.has(o.ado)) dup.push(o.ado); seen.add(o.ado); }
const orphan = BUGS.filter(b => !seen.has(b[0])).map(b => b[0]);
if (process.argv.includes('--json')) console.log(JSON.stringify({ bugs: out, orphanCases: orphan, duplicates: dup }, null, 1));
else {
  const sheets = [...new Set(out.map(o => o.sheet))];
  console.log(`${out.length} bug(s) in ${sheets.length} sheet(s): ${sheets.join(', ')}`);
  for (const o of out) console.log(`${o.covered ? 'covered ' : 'NO CASE '} ${o.ado}  ${o.sheet}  ${o.title.slice(0, 110)}`);
  if (orphan.length) console.log(`cases whose ADO id is not in any sheet any more: ${orphan.join(', ')}`);
  if (dup.length) console.log(`ids listed in more than one sheet: ${dup.join(', ')}`);
  console.log(`\n${out.filter(o => o.covered).length} covered / ${out.filter(o => !o.covered).length} without a case`);
}
process.exit(out.some(o => !o.covered) ? 1 : 0);
