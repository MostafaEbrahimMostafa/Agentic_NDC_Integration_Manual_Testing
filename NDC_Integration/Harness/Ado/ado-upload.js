#!/usr/bin/env node
// Upload test-case CSVs to Azure DevOps as Test Case work items linked to a user story.
// Dry run by default (reads only). Creates items only with --apply.
//
//   node NDC_Integration/Harness/Ado/ado-upload.js --story 66441 [--scope active|active+creative|all]
//        [--limit N] [--show N] [--apply]
//
// PAT: ADO_PAT in the git-ignored repo-root .env. Never printed.
// Map file (TC-ID -> work item id) makes re-runs idempotent: mapped IDs are skipped.
'use strict';
const fs = require('fs');
const path = require('path');

const ORG = process.env.ADO_ORG || 'tilde-technology';
const PROJECT = process.env.ADO_PROJECT || 'NDCIntegrations';
const ROOT = path.resolve(__dirname, '..', '..', '..');
const CASES = path.join(ROOT, 'NDC_Integration', 'TestCases', 'Reissue');
const MAP_FILE = path.join(ROOT, 'NDC_Integration', 'Artifacts', 'Ado', 'ado_testcase_map.json');

const SCOPES = {
  active: [
    'Positive/Reissue_Positive_TestCases.csv', 'Negative/Reissue_Negative_TestCases.csv',
    'Boundary/Reissue_Boundary_TestCases.csv', 'Validation/Reissue_Validation_TestCases.csv',
    'Business_Rule/Reissue_Business_Rule_TestCases.csv', 'Security/Reissue_Security_TestCases.csv',
    'Integration/Reissue_Integration_TestCases.csv', 'Regression/Reissue_Regression_TestCases.csv',
    'Price/Reissue_Price_TestCases.csv',
  ],
  creative: [
    'Creative_TestCases/Reissue_Creative_TestCases.csv', 'Security/Reissue_Security_Creative_TestCases.csv',
  ],
  pending: [
    'Pending_TestCases/AC-03_PerTicket_Split_MultipleReissues.csv', 'Pending_TestCases/AC-04_Split_NewPNR_Linking.csv',
    'Pending_TestCases/AC-10_Discount_Rule.csv', 'Pending_TestCases/Split_Passenger_TestCases.csv',
  ],
};

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = process.argv[i + 1];
  return !v || v.startsWith('--') ? true : v;
}

function loadPat() {
  const env = fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/);
  const l = env.find((x) => x.startsWith('ADO_PAT='));
  if (!l) throw new Error('ADO_PAT missing in .env');
  return l.slice(8).trim();
}

function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift().map((h) => h.replace(/^﻿/, ''));
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// "1. do x. 2. do y." -> ["do x.", "do y."]
function splitSteps(s) {
  const parts = s.split(/(?:^|\s)(?=\d{1,2}\.\s)/).map((p) => p.replace(/^\d{1,2}\.\s*/, '').trim()).filter(Boolean);
  return parts.length ? parts : [s.trim()];
}

function stepsXml(steps, expected) {
  const n = steps.length;
  const body = steps.map((a, i) => {
    const exp = i === n - 1 ? expected : '';
    return `<step id="${i + 2}" type="ValidateStep"><parameterizedString isformatted="true">${esc(a)}</parameterizedString>` +
      `<parameterizedString isformatted="true">${esc(exp)}</parameterizedString><description/></step>`;
  }).join('');
  return `<steps id="0" last="${n + 1}">${body}</steps>`;
}

const PRIORITY = { critical: 1, high: 2, medium: 3, low: 4 };

function build(r, file, story, area, iter) {
  const prec = r['Preconditions'] || '';
  const data = r['Capabilities / Test Data'] || '';
  const desc = [
    `<b>TC-ID:</b> ${esc(r.ID)} &nbsp; <b>Version:</b> ${esc(r.Version)} &nbsp; <b>Category:</b> ${esc(r.Category)} &nbsp; <b>Risk:</b> ${esc(r.Risk)}`,
    `<b>SPEC reference:</b> ${esc(r.SpecReference)}`,
    `<b>Test data / capabilities:</b> ${esc(data)}`,
    `<b>Preconditions:</b> ${esc(prec)}`,
    r.Notes ? `<b>Notes:</b> ${esc(r.Notes)}` : '',
    `<i>Source: ${esc(path.relative(ROOT, file).replace(/\\/g, '/'))}</i>`,
  ].filter(Boolean).join('<br/>');
  const title = r.Title.trim().slice(0, 255);
  const ops = [
    { op: 'add', path: '/fields/System.Title', value: title },
    { op: 'add', path: '/fields/System.AreaPath', value: area },
    { op: 'add', path: '/fields/System.IterationPath', value: iter },
    { op: 'add', path: '/fields/Microsoft.VSTS.Common.Priority', value: PRIORITY[(r.Priority || '').toLowerCase()] || 3 },
    { op: 'add', path: '/fields/System.Description', value: desc },
    { op: 'add', path: '/fields/Microsoft.VSTS.TCM.Steps', value: stepsXml(splitSteps(r['Steps / Endpoint Chain']), r['Expected Result']) },
    // Tags omitted: creating new tags needs a permission the uploader account lacks (TF401289).
    { op: 'add', path: '/relations/-', value: {
      rel: 'Microsoft.VSTS.Common.TestedBy-Reverse',
      url: `https://dev.azure.com/${ORG}/${PROJECT}/_apis/wit/workItems/${story}` } },
  ];
  return { id: r.ID, title, ops };
}

async function main() {
  const story = String(arg('story', ''));
  if (!story) throw new Error('--story <id> required');
  const scopeArg = arg('scope', 'active');
  const files = (scopeArg === 'all' ? [...SCOPES.active, ...SCOPES.creative, ...SCOPES.pending]
    : scopeArg === 'active+creative' ? [...SCOPES.active, ...SCOPES.creative] : SCOPES.active)
    .map((f) => path.join(CASES, f));
  const apply = arg('apply', false) === true;
  const show = Number(arg('show', 2));
  const limit = Number(arg('limit', 0));

  const pat = loadPat();
  const auth = 'Basic ' + Buffer.from(':' + pat).toString('base64');
  const base = `https://dev.azure.com/${ORG}/${PROJECT}/_apis`;
  const get = async (u) => {
    const r = await fetch(u, { headers: { Authorization: auth } });
    if (!r.ok) throw new Error(`GET ${u.replace(pat, '***')} -> HTTP ${r.status}`);
    return r.json();
  };

  const st = (await get(`${base}/wit/workitems/${story}?api-version=7.1`)).fields;
  const area = arg('area', st['System.AreaPath']);
  const iter = arg('iteration', st['System.IterationPath']);
  console.log(`Story ${story}: ${st['System.WorkItemType']} "${st['System.Title']}" [${st['System.State']}]`);
  console.log(`Area: ${area}\nIteration: ${iter}\nScope: ${scopeArg}  Mode: ${apply ? 'APPLY' : 'DRY RUN'}`);

  const map = fs.existsSync(MAP_FILE) ? JSON.parse(fs.readFileSync(MAP_FILE, 'utf8')) : {};
  let items = [];
  const seen = new Set(); const dups = [];
  for (const f of files) {
    for (const r of parseCsv(fs.readFileSync(f, 'utf8'))) {
      if (seen.has(r.ID)) { dups.push(r.ID); continue; }
      seen.add(r.ID);
      items.push(build(r, f, story, area, iter));
    }
  }
  console.log(`Parsed ${items.length} unique cases from ${files.length} files; duplicate IDs skipped: ${dups.length ? dups.join(', ') : 'none'}`);
  const todo = items.filter((i) => !map[i.id]);
  console.log(`Already mapped (skipped): ${items.length - todo.length}; to create: ${todo.length}`);
  const batch = limit ? todo.slice(0, limit) : todo;

  if (!apply) {
    for (const it of batch.slice(0, show)) {
      console.log(`\n--- ${it.id}\nTitle: ${it.title}`);
      for (const o of it.ops) {
        if (o.path === '/relations/-') console.log(`Link: TestedBy-Reverse -> story ${story}`);
        else console.log(`${o.path.split('/').pop()}: ${String(o.value).slice(0, 600)}`);
      }
    }
    const noSteps = items.filter((i) => !/<step /.test(i.ops.find((o) => o.path.endsWith('Steps')).value)).length;
    console.log(`\nCases with no steps parsed: ${noSteps}. Nothing was created. Re-run with --apply to create ${batch.length}.`);
    return;
  }

  fs.mkdirSync(path.dirname(MAP_FILE), { recursive: true });
  let ok = 0; const fail = [];
  for (const it of batch) {
    const r = await fetch(`${base}/wit/workitems/$Test%20Case?api-version=7.1`, {
      method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json-patch+json' },
      body: JSON.stringify(it.ops),
    });
    if (r.ok) {
      const j = await r.json(); map[it.id] = j.id; ok++;
      fs.writeFileSync(MAP_FILE, JSON.stringify(map, null, 2));
    } else fail.push(`${it.id}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
  console.log(`Created ${ok}/${batch.length}. Failures: ${fail.length}`);
  fail.forEach((x) => console.log('  ' + x));
}

main().catch((e) => { console.error('ERROR:', String(e.message).replace(/[A-Za-z0-9]{60,}/g, '***')); process.exit(1); });
