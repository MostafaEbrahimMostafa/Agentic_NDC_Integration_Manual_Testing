#!/usr/bin/env node
// CsvRun: one pipeline for running a V2 test-case CSV end to end (Execute_Test_cases harness mode).
//
//   node NDC_Integration/Harness/CsvRun/run.js plan    --csv <file> --rows first:5 [--allow-booking --allow-void]
//   node NDC_Integration/Harness/CsvRun/run.js run     --csv <file> --rows first:5 --supplier S --selector C --host <url> --env <name>
//                                                      [--allow-booking] [--allow-void] [--route DXB-MCT] [--offset 30] [--scope First5] [--build "<label>"]
//   node NDC_Integration/Harness/CsvRun/run.js repro   --slug <slug>      # 2nd reproduction of every SPEC-backed FAIL + second-opinion prompts
//   (Claude: run one fresh general-purpose sub-agent per prompt in out/<slug>/second-opinion/*.prompt.txt,
//    save its JSON reply next to it as <same name>.answer.json)
//   node NDC_Integration/Harness/CsvRun/run.js defects --slug <slug>      # finding lines + verify-evidence gate
//   node NDC_Integration/Harness/CsvRun/run.js bugs    --slug <slug>      # bug folders + Bug Registry rows for FILE gates
//   node NDC_Integration/Harness/CsvRun/run.js propose --slug <slug> --tc <TC> --section 2.10 --old "<verbatim SPEC text>" --new "<text>"
//   node NDC_Integration/Harness/CsvRun/run.js close   --slug <slug> [--status interrupted --after <TC>]
//
// Rules kept by the code: sequential calls (rule 9), booking/void only with the flags (rule 2), supplier from the
// arguments only (rule 4), API key from .env via _shared/lib.js (rule 3), one test_case line per TC-ID (rule 7).
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { planRow, loadRows, select } = require('./plan');
const { judge, get } = require('./checks');

const NDC = path.resolve(__dirname, '..', '..');
const REPO = path.resolve(NDC, '..');
const OUT = path.join(__dirname, 'out');
const LOGS = path.join(NDC, 'Artifacts', 'Logs');
const SK = path.join(REPO, '.claude', 'Skills');
const rel = p => path.relative(REPO, p).split(path.sep).join('/');

// ---------------------------------------------------------------- args / config
const argv = process.argv.slice(2), cmd = argv[0], A = {};
for (let i = 1; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2); A[k] = (i + 1 < argv.length && !argv[i + 1].startsWith('--')) ? argv[++i] : true; }
const die = m => { console.error('ERROR: ' + m); process.exit(1); };
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const cfgPath = slug => path.join(OUT, slug, 'config.json');
function loadCfg() { if (!A.slug) die('--slug is required'); const f = cfgPath(A.slug); if (!fs.existsSync(f)) die('no run config ' + rel(f)); return JSON.parse(fs.readFileSync(f, 'utf8')); }
function boot(cfg) {             // env for recorder.js and lib.js; must run before they are required
  process.env.SLUG = cfg.slug; process.env.NDC_BASE = cfg.host;
  return { rec: require('../_shared/recorder.js'), steps: require('../Retest/lib/steps.js') };
}
const stateDir = cfg => path.join(OUT, cfg.slug, 'state');
const readState = (cfg, tag) => { const f = path.join(stateDir(cfg), tag + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
const writeState = (cfg, tag, s) => { fs.mkdirSync(stateDir(cfg), { recursive: true }); fs.writeFileSync(path.join(stateDir(cfg), tag + '.json'), JSON.stringify(s, null, 1)); };
const rawRel = (cfg, tag) => `NDC_Integration/Artifacts/Logs/${cfg.slug}_raw/${tag}`;

// ---------------------------------------------------------------- execute one plan
async function execPlan(cfg, plan, steps, tag) {
  const [orig, dest] = String(cfg.route).split('-');
  const pax = String(cfg.pax || 'ADT:1').split(',').map(x => { const [t, n] = x.split(':'); return { passengerTypeCode: t, count: Number(n || 1) }; });
  const ctx = { sup: { supplier: cfg.supplier, credentialsSelector: cfg.selector },
    fixture: { searchCriteria: [{ origin: orig, destination: dest, offsetDays: Number(cfg.offset) }], passengers: pax },
    types: steps.typesOf({ passengers: pax }), notes: [], hops: [], seq: 0, evidenceDir: path.join(REPO, rawRel(cfg, tag)), evidenceRel: rawRel(cfg, tag), cleanup: [] };
  const st = { tc: plan.id, tag, steps: {}, stop: null, fault: null };
  const one = async s => { const r = await steps.runChain(ctx, [s]); Object.assign(st.steps, r.steps); if (r.stop) st.stop = r.stop; return !r.stop; };
  const idsAt = {};
  for (const s of plan.chain) {
    const isTarget = plan.fault && s.as === plan.targetAlias;
    if (isTarget) {
      const f = st.fault = { alias: s.as + '_fault' };
      if (plan.fault === 'VOID NOTALLOWED') {
        const vc = ((st.steps.BookAfterHold || st.steps.Book || {}).doc || {}).voidCapability;
        if (vc !== 'VoidNotAllowed') { f.skipped = `no VoidNotAllowed booking available (this booking reports voidCapability=${vc})`; await cleanupVoid(); break; }
        f.alias = s.as; await one({ ...s, allowFail: true });
      } else if (plan.fault === 'HOLD NONHOLDABLE') {
        const cb = get((st.steps.FareConfirm || {}).doc || {}, 'selectedOffer.canBeHeld');
        if (cb !== false) { f.skipped = `live offer is holdable (canBeHeld=${cb}); Hold not sent`; break; }
        f.alias = s.as; await one({ ...s, allowFail: true });
      } else if (plan.fault === 'STALE ADDPAX') {
        const fc = idsAt.FareConfirm || idsAt.Upselling; if (!fc) { f.skipped = 'no FareConfirm ids to make stale'; break; }
        await one({ ...s, as: f.alias, allowFail: true, override: { ResponseId: fc.responseId, selectedOfferId: fc.offerId } });
      } else if (plan.fault === 'MISMATCH TRIPLET') {
        if (!ctx.booking) { f.skipped = 'no booking to mismatch'; break; }
        await one({ ...s, as: f.alias, allowFail: true, override: { gdsPNR: 'ZZ' + String(ctx.booking.gdsPNR || 'XXXX').slice(2).split('').reverse().join('') } });
      } else if (plan.fault === 'DOUBLE ACTION') {
        if (!(await one(s))) break;
        f.firstPnr = ((st.steps[s.as] || {}).doc || {}).pnr; f.alias = s.as + '_second';
        await one({ ...s, as: f.alias, allowFail: true });
      }
      const fr = st.steps[f.alias] || {}; f.status = fr.status; f.pnr = (fr.doc || {}).pnr;
      if (!(f.status >= 200 && f.status < 300) && plan.fault !== 'DOUBLE ACTION') { await cleanupVoid(); break; }  // rejected as hoped: stop here
      continue;
    }
    if (!(await one(s))) break;
    idsAt[s.as] = { ...(ctx.ids || {}) };
  }
  async function cleanupVoid() {   // hygiene for negative rows that planned a Void anyway (not judged)
    if (cfg.allowVoid && ctx.booking && plan.chain.some(x => x.step === 'Void') && !ctx.cleanup.some(c => /Voided/.test(c.state)))
      await steps.runChain(ctx, [{ step: 'Void', as: 'Void_cleanup', allowFail: true }]);
  }
  st.hops = ctx.hops; st.notes = ctx.notes; st.cleanup = ctx.cleanup; st.searchUsed = ctx.searchUsed || null;
  st.selectedAnc = ctx.anc ? JSON.stringify(ctx.anc).match(/"AncillaryCode":"[^"]+"/g).map(x => x.split(':')[1].replace(/"/g, '')) : [];
  st.selectedSeats = ctx.seats ? Object.values(ctx.seats).flatMap(p => Object.values(p.setSegmentsSeats || {}).map(x => x.cellCode)) : [];
  return st;
}
const reqReader = (cfg, st) => alias => { const h = st.hops.find(x => x.alias === alias); if (!h) return null;
  try { return JSON.parse(fs.readFileSync(path.join(REPO, h.evidence.replace(/_response\.json$/, '_request.json')), 'utf8')).body; } catch { return null; } };

// observed value of a check's path in its step's raw response file (evidence refs cite what was seen: G-1)
function observed(st, step, p) {
  const h = st.hops.find(x => x.alias === step); if (!h) return undefined;
  if (p === '$status') return h.status;
  return get(((st.steps[step] || {}).doc) || {}, p);
}
function refsFor(st, checks) {
  const seen = new Set(), out = [];
  for (const k of checks) {
    const h = st.hops.find(x => x.alias === k.step); if (!h) continue;
    const v = observed(st, k.step, k.path);
    const key = h.evidence + k.path; if (seen.has(key)) continue; seen.add(key);
    if (v === undefined) out.push({ source: h.evidence, path: k.path, op: 'notExists', also_checked: k.also || ['every level of the ' + k.step + ' body'] });
    else if (v === null || typeof v !== 'object') out.push({ source: h.evidence, path: k.path, op: 'equals', value: v });
  }
  return out;
}

// ---------------------------------------------------------------- logging one test case
function logCase(rec, cfg, plan, st, j) {
  const BASE = cfg.host;
  const hops = (st ? st.hops : []).map(h => {
    const sd = st.steps[h.alias] || {}; const mine = j.checks.filter(c => c.step === h.alias);
    let q = {}; try { q = JSON.parse(fs.readFileSync(path.join(REPO, h.evidence.replace(/_response\.json$/, '_request.json')), 'utf8')); } catch {}
    return { endpoint: h.alias, started_at: h.started_at, ended_at: new Date(Date.parse(h.started_at) + h.ms).toISOString(), evidence: h.evidence,
      expected: mine.map(c => c.expectedText).join('; ') || 'HTTP 2xx, ids chained', actual: mine.map(c => c.msg).join('; ') || `HTTP ${h.status}`,
      verdict: mine.length ? (mine.every(c => c.ok) ? 'PASS' : 'FAIL') : (h.status >= 200 && h.status < 300 ? 'PASS' : 'FAIL'),
      request_full: { method: q.method || 'POST', url: q.url || BASE, headers: q.headers || {}, body: q.body }, response_full: { status: h.status, headers: sd.headers || {}, body: sd.doc || sd.text } };
  });
  const actual = (j.blocked ? `BLOCKED: ${j.blocked}. ` : '') + (hops.length ? `Hops: ${st.hops.map(h => h.alias + ' ' + h.status).join(' -> ')}. ` : 'Not run. ')
    + (j.checks.length ? (j.failed.length ? 'Failed checks: ' + j.failed.map(c => c.msg).join('; ') + '.' : `All ${j.checks.length} code checks passed.`) : '')
    + (st && st.notes && st.notes.length ? ' Notes: ' + st.notes.join(' | ') : '');
  const line = { tc_id: plan.id, title: plan.title, endpoint_or_flow: plan.endpoint || plan.id, category: plan.category, verdict: j.verdict, spec_ref: plan.specRef || '',
    expected: plan.expected || '', actual, timestamp: hops.length ? hops[hops.length - 1].ended_at : new Date().toISOString(), evidence_refs: st ? refsFor(st, j.checks) : [] };
  if (hops.length) { line.hops = hops; line.started_at = hops[0].started_at; } else line.started_at = line.timestamp;
  if (j.verdict === 'FAIL') { line.expectation_source = j.expectation_source; if (j.expectation_quote) line.expectation_quote = j.expectation_quote; }
  rec.logTC(line);
  for (const c of (st && st.cleanup) || []) {
    if (/Voided|Cancelled/.test(c.state)) rec.append({ type: 'observation', text: `${plan.id}${st.tag !== plan.id ? ' (' + st.tag + ')' : ''}: PNR ${c.pnr} ${c.state}; no cleanup needed.` });
    else rec.cleanup({ kind: /hold/i.test(c.kind) ? 'family_b_hold' : 'needs_void_cancel', pnr: c.pnr, related_tc_id: plan.id, note: `${c.kind}, ${c.state}${st.tag !== plan.id ? ' (' + st.tag + ')' : ''}` });
  }
}

// ---------------------------------------------------------------- commands
async function cmdPlan() {
  if (!A.csv) die('--csv is required');
  const rows = select(loadRows(path.resolve(A.csv)), A.rows || 'all');
  const plans = rows.map(r => r._missing ? { id: r.ID, blocked: 'TC-ID not in the CSV' } : planRow(r, { allowBooking: !!A['allow-booking'], allowVoid: !!A['allow-void'], supplier: A.supplier }));
  for (const p of plans) console.log(`${p.id.padEnd(22)} ${p.blocked ? 'BLOCKED  ' + p.blocked : 'RUN      ' + p.chain.map(s => s.as).join(' > ') + (p.fault ? `  [fault ${p.fault} @ ${p.targetAlias}]` : '')}`);
  console.log(`\n${plans.filter(p => !p.blocked).length} runnable, ${plans.filter(p => p.blocked).length} blocked, ${plans.length} total`);
  return plans;
}

async function cmdRun() {
  for (const k of ['csv', 'supplier', 'selector', 'host', 'env']) if (!A[k]) die(`--${k} is required (CLAUDE.md rule 5: ask, don't default)`);
  const csvPath = path.resolve(A.csv), base = path.basename(csvPath, '.csv').replace(/^TestCases_/, '');
  const host = A.host.endsWith('/') ? A.host : A.host + '/';
  const cfg = A.slug && fs.existsSync(cfgPath(A.slug)) ? loadCfg() : {
    slug: A.slug || `${stamp()}_${A.supplier}-${A.selector}-${base}${A.scope ? '-' + A.scope : ''}-${A.env}`,
    csv: rel(csvPath), rows: A.rows || 'all', supplier: A.supplier, selector: A.selector, host, env: A.env, version: 'V2',
    allowBooking: !!A['allow-booking'], allowVoid: !!A['allow-void'], route: A.route || 'DXB-MCT', offset: Number(A.offset || 30), pax: A.pax || 'ADT:1',
    build: A.build ? { label: A.build, source: 'user' } : { label: 'not exposed', source: 'unknown' } };
  fs.mkdirSync(path.join(OUT, cfg.slug), { recursive: true }); fs.writeFileSync(cfgPath(cfg.slug), JSON.stringify(cfg, null, 2));
  const { rec, steps } = boot(cfg);
  const rows = select(loadRows(path.join(REPO, cfg.csv)), cfg.rows);
  const plans = rows.map(r => r._missing ? { id: r.ID, title: r.ID, category: '-', blocked: 'TC-ID not in the CSV' } : planRow(r, cfg));
  rec.init({ scope: `${cfg.rows} of ${cfg.csv} (${plans.length} TCs), V2, CsvRun harness. Booking ${cfg.allowBooking ? 'authorised' : 'not authorised'}, Void ${cfg.allowVoid ? 'authorised' : 'not authorised'}. Test data ${cfg.route} +${cfg.offset}d ${cfg.pax}.`,
    environment: cfg.env, baseUrl: cfg.host, supplier: cfg.supplier, credentials_selector: cfg.selector, version: 'V2', started_at: rec.now(),
    total_test_cases_planned: plans.length, csv_file: cfg.csv, build: cfg.build });
  const done = new Set(fs.readFileSync(path.join(LOGS, cfg.slug + '.jsonl'), 'utf8').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return {}; } }).filter(x => x.type === 'test_case').map(x => x.tc_id));
  const tally = { PASS: 0, FAIL: 0, BLOCKED: 0 };
  for (const p of plans) {
    if (done.has(p.id)) { console.log(`${p.id}: already logged, skipped (resume)`); continue; }
    let st = null, j;
    if (p.blocked) j = { verdict: 'BLOCKED', blocked: p.blocked, checks: [], failed: [] };
    else { st = await execPlan(cfg, p, steps, p.id); j = judge(p, st, reqReader(cfg, st)); st.judge = { verdict: j.verdict, candidates: j.candidates }; writeState(cfg, p.id, st); }
    logCase(rec, cfg, p, st, j); tally[j.verdict]++;
    console.log(`${p.id}: ${j.verdict}${j.blocked ? ' (' + j.blocked + ')' : ''}${j.failed.length ? ' | ' + j.failed.map(c => c.msg).join('; ') : ''}${j.candidates && j.candidates.length ? ' | defect candidate(s): ' + j.candidates.map(c => c.id).join(', ') : ''}`);
  }
  console.log(`\nslug ${cfg.slug}\nthis pass: ${tally.PASS} PASS / ${tally.FAIL} FAIL / ${tally.BLOCKED} BLOCKED`);
  const cands = plans.filter(p => (readState(cfg, p.id) || {}).judge && readState(cfg, p.id).judge.candidates.length).map(p => p.id);
  console.log(cands.length ? `SPEC-backed FAILs (defect candidates): ${cands.join(', ')}\nnext: node ${rel(__filename)} repro --slug ${cfg.slug}` : `no defect candidates\nnext: node ${rel(__filename)} close --slug ${cfg.slug}`);
}

const PROMPT_T = fs.readFileSync(path.join(SK, '_shared', 'second-opinion-prompt.md'), 'utf8');
function promptFor(cfg, tc, cand, files) {
  return `You are reviewing saved API evidence for the NDC Integration API. Work only from the files below.
Do not call any API. Do not edit any file. Never print API keys or raw supplier payloads
(supplierRequest / supplierResponse / OriginalSupplier*).

Context: supplier ${cfg.supplier}, host ${cfg.host}, credentialsSelector ${cfg.selector}, API version V2.

Repo root: ${REPO}
Saved calls (repo-relative; each file is {label,status,body,...}; matching *_request.json files sit next to each response):
${files.map((f, i) => `${i + 1}. ${f.label} - ${f.file}`).join('\n')}

Rule to check (SPEC.md §${cand.specRef}, verbatim):
"${cand.quote}"

Questions:
1. What do these responses show that is relevant to the rule? Quote JSON paths and values.
   Search the WHOLE response (all levels, e.g. segment- and journey-level), and the other saved
   calls, before concluding that something is missing.
2. Is the rule met by these responses? Answer yes, no or cannot_tell.
3. What would you need to see to change your answer?

Reply with JSON only:
{"rule_met":"yes|no|cannot_tell",
 "summary":"<2-3 sentences>",
 "observations":["<path> = <value> in <file>", "..."],
 "evidence_refs":[{"source":"<file>","path":"<JSONPath relative to the body, e.g. $.bookingStatus>","op":"equals|exists|notExists|...","value":<value>}],
 "would_change_if":"<one line>"}
`;
}

async function cmdRepro() {
  const cfg = loadCfg(); const { rec, steps } = boot(cfg);
  if (!PROMPT_T.includes('fresh sub-agent')) console.warn('warning: second-opinion-prompt.md changed; check promptFor() still matches it');
  const tcs = fs.readdirSync(stateDir(cfg)).filter(f => /\.json$/.test(f) && !/_repro\d/.test(f)).map(f => f.replace(/\.json$/, ''));
  const soDir = path.join(OUT, cfg.slug, 'second-opinion'); fs.mkdirSync(soDir, { recursive: true });
  const rows = loadRows(path.join(REPO, cfg.csv));
  for (const tc of tcs) {
    const s1 = readState(cfg, tc); if (!s1.judge || !s1.judge.candidates.length) continue;
    const plan = planRow(rows.find(r => r.ID === tc), cfg);
    let s2 = readState(cfg, tc + '_repro2');
    if (!s2) { console.log(`${tc}: reproducing (fresh Search)...`); s2 = await execPlan(cfg, plan, steps, tc + '_repro2'); const j2 = judge(plan, s2, reqReader(cfg, s2)); s2.judge = { verdict: j2.verdict, failedIds: j2.failed.map(c => c.id), candidates: j2.candidates }; writeState(cfg, tc + '_repro2', s2);
      for (const c of s2.cleanup) { if (/Voided|Cancelled/.test(c.state)) rec.append({ type: 'observation', text: `${tc} (repro2): PNR ${c.pnr} ${c.state}; no cleanup needed.` }); else rec.cleanup({ kind: /hold/i.test(c.kind) ? 'family_b_hold' : 'needs_void_cancel', pnr: c.pnr, related_tc_id: tc, note: `${c.kind}, ${c.state} (defect reproduction run 2)` }); } }
    for (const cand of s1.judge.candidates) {
      const again = (s2.judge.failedIds || []).includes(cand.id);
      console.log(`  ${tc} ${cand.id}: ${again ? 'REPRODUCED' : 'NOT reproduced (' + s2.judge.verdict + ')'}`);
      if (!again) continue;
      const files = [];
      for (const st of [s1, s2]) for (const h of st.hops) if (h.alias !== 'Search') files.push({ label: `${st === s1 ? 'Run 1' : 'Run 2'} ${h.alias}`, file: h.evidence });
      const name = `${tc}__${cand.id.replace(/[^A-Za-z0-9_.-]/g, '_')}`;
      fs.writeFileSync(path.join(soDir, name + '.prompt.txt'), promptFor(cfg, tc, cand, files));
      console.log(`    prompt: ${rel(path.join(soDir, name + '.prompt.txt'))}  -> save reply as ${name}.answer.json`);
    }
  }
  console.log(`\nnext: one FRESH general-purpose sub-agent per prompt (never a fork, never the verdict), then: node ${rel(__filename)} defects --slug ${cfg.slug}`);
}

async function cmdDefects() {
  const cfg = loadCfg(); const { rec } = boot(cfg);
  const soDir = path.join(OUT, cfg.slug, 'second-opinion');
  const idsFile = path.join(OUT, cfg.slug, 'bug_ids.json'); const ids = fs.existsSync(idsFile) ? JSON.parse(fs.readFileSync(idsFile, 'utf8')) : {};
  let n = Object.keys(ids).length, logged = 0;
  for (const f of fs.existsSync(soDir) ? fs.readdirSync(soDir).filter(x => x.endsWith('.prompt.txt')).sort() : []) {
    const name = f.replace('.prompt.txt', ''), [tc, cid] = name.split('__');
    const ansF = path.join(soDir, name + '.answer.json');
    if (!fs.existsSync(ansF)) { console.log(`${name}: no second-opinion answer yet (${rel(ansF)}); not logged`); continue; }
    let so; try { so = JSON.parse(fs.readFileSync(ansF, 'utf8').replace(/^[^{]*/, '').replace(/[^}]*$/, '')); } catch (e) { console.log(`${name}: answer is not JSON`); continue; }
    const s1 = readState(cfg, tc), s2 = readState(cfg, tc + '_repro2');
    const cand = s1.judge.candidates.find(c => c.id.replace(/[^A-Za-z0-9_.-]/g, '_') === cid);
    const key = tc + '|' + cand.field + '|' + cand.step; if (!ids[key]) ids[key] = 'BUG-' + String(++n).padStart(2, '0');
    const h1 = s1.hops.find(h => h.alias === cand.step), h2 = s2.hops.find(h => h.alias === cand.step);
    const obs = observed(s1, cand.step, cand.path);
    rec.finding({ kind: 'defect', related_tc_id: tc, bug_id: ids[key], check_id: cand.id, endpoint: cand.step.replace(/_.*/, '') + ' (V2)', field_name: cand.field,
      summary: `${cand.msg} (${cfg.supplier}/${cfg.selector})`, spec_ref: cand.specRef, expectation_source: 'SPEC', expectation_quote: cand.quote,
      expected_value: cand.expectedText, actual_value: obs === undefined ? '(absent)' : JSON.stringify(obs), severity: cand.sev,
      impact: `SPEC §${cand.specRef} rule not met at ${cand.step}; consumers relying on ${cand.field} get ${obs === undefined ? 'no value' : JSON.stringify(obs)}.`,
      evidence_refs: refsFor(s1, [cand]),
      repro: { records: [h1, h2].filter(Boolean).map(h => ({ source: h.evidence, reproduced: true, host: cfg.host, at: h.started_at })) },
      second_opinion: Object.assign({}, so, { by: 'fresh-subagent', prompt: '.claude/Skills/_shared/second-opinion-prompt.md' }) });
    logged++;
  }
  fs.writeFileSync(idsFile, JSON.stringify(ids, null, 1));
  console.log(`${logged} defect finding(s) logged`);
  const out = cp.spawnSync('node', [path.join(SK, '_shared/scripts/verify-evidence.js'), path.join(LOGS, cfg.slug + '.jsonl')], { encoding: 'utf8' });
  console.log((out.stdout || '').split('\n').filter(l => /^\*\*Result|^\| |^Gates/.test(l)).join('\n'));
  console.log(`\nFILE -> node ${rel(__filename)} bugs --slug ${cfg.slug}; QUESTION / NEEDS-HUMAN / HOLD / UNVERIFIED -> ask the user, never file`);
}

function titleFor(d, api) {
  if (d.actual_value === 'null') return `[V2][${d.sup}][${api}] – ${d.field_name} Returned as Null in ${api} Response`;
  if (d.actual_value === '(absent)') return `[V2][${d.sup}][${api}] – ${d.field_name} Missing from ${api} Response`;
  return `[V2][${d.sup}][${api}] – ${d.field_name} Returned Incorrect Value in ${api} Response`;
}
function registryId(cfg, title, d, runId) {
  // same defect = same supplier + same [API] + same field in Title or AltTitles (Generate_Bug_Report step 8)
  const R = path.join(NDC, 'Harness/Retest/registry.js');
  const reg = require('../Retest/lib/registry.js').load().filter(r => r.Supplier === cfg.supplier && !/Retracted/.test(r.Status));
  const api = (title.match(/\]\[([^\]]+)\] –/) || [])[1];
  const tag = `[check:${d.check_id}]`, txt = r => [r.Title, r.AltTitles].join(' ');
  const same = reg.find(r => txt(r).includes(tag)) || reg.find(r => txt(r).includes(`[${api}]`) && txt(r).includes(d.field_name));
  if (same) { cp.spawnSync('node', [R, 'link', same.GlobalId, '--run', runId, '--env', cfg.env, ...(txt(same).includes(tag) ? [] : ['--alt-title', tag])], { encoding: 'utf8' }); return { gid: same.GlobalId, how: 'linked to existing row (recurring)' }; }
  const rows = reg.filter(r => [r.Title, r.AltTitles].join(' ').includes(d.field_name)).map(r => r.GlobalId);
  const add = cp.spawnSync('node', [R, 'add', '--title', title, '--supplier', cfg.supplier, '--env', cfg.env, '--selector', cfg.selector, '--version', 'V2', '--severity', d.severity || 'Medium', '--run', runId], { encoding: 'utf8' });
  const gid = (add.stdout || '').trim().split('\n').pop();
  if (!/^NDC-BUG-\d+$/.test(gid)) die('registry add failed: ' + (add.stderr || add.stdout));
  cp.spawnSync('node', [R, 'link', gid, '--alt-title', tag], { encoding: 'utf8' });
  return { gid, how: 'new' + (rows.length ? ` (check: same field also in ${rows.join(', ')})` : '') };
}

async function cmdBugs() {
  const cfg = loadCfg(); const { rec } = boot(cfg);
  const t0 = rec.now();
  const ev = JSON.parse(fs.readFileSync(path.join(LOGS, cfg.slug + '_evidence.json'), 'utf8'));
  const L = fs.readFileSync(path.join(LOGS, cfg.slug + '.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const latest = new Map(); L.filter(x => x.type === 'finding' && x.kind === 'defect').forEach(x => latest.set(x.related_tc_id + '|' + x.bug_id, x));
  const outDir = path.join(NDC, 'Artifacts/BugReports', cfg.slug); fs.mkdirSync(outDir, { recursive: true });
  const index = [], tcs = [];
  for (const g of ev.defects.filter(x => x.gate === 'FILE')) {
    const d = Object.assign({ sup: cfg.supplier }, latest.get(g.related_tc_id + '|' + g.bug_id));
    const s1 = readState(cfg, d.related_tc_id);
    const cand = s1.judge.candidates.find(c => c.field === d.field_name);
    const api = cand.step.replace(/_.*/, ''), title = titleFor(d, api), runId = `${cfg.slug}:${d.bug_id}`;
    const { gid, how } = registryId(cfg, title, d, runId);
    const name = `${d.bug_id}_${api}_${d.field_name.replace(/[^A-Za-z0-9]/g, '')}`, dir = path.join(outDir, name), rr = path.join(dir, 'requests-responses');
    fs.mkdirSync(rr, { recursive: true });
    const pairs = [];
    // One test case, the whole flow: every call of run 1 in order, Search included (Generate_Bug_Report rule 1).
    s1.hops.forEach(h => pairs.push([h.alias, h]));
    const lines = pairs.map(([label, h], i) => {
      const nn = String(i + 1).padStart(2, '0'), safe = label.replace(/[^A-Za-z0-9_.-]/g, '_');
      const q = JSON.parse(fs.readFileSync(path.join(REPO, h.evidence.replace(/_response\.json$/, '_request.json')), 'utf8')), s = JSON.parse(fs.readFileSync(path.join(REPO, h.evidence), 'utf8'));
      fs.writeFileSync(path.join(rr, `${nn}_${safe}_request.json`), JSON.stringify({ label, method: q.method, url: q.url, headers: q.headers, body: q.body }, null, 2));
      fs.writeFileSync(path.join(rr, `${nn}_${safe}_response.json`), JSON.stringify({ label, status: s.status, durationMs: s.durationMs, requestedAtUtc: s.requestedAtUtc, respondedAtUtc: s.respondedAtUtc, body: s.body }, null, 2));
      return `- \`${nn}_${safe}_request.json\` / \`${nn}_${safe}_response.json\` — ${label}, \`${q.url.replace(cfg.host, '')}\`, HTTP ${s.status}`;
    });
    const corr = (s1.hops.find(h => h.alias === cand.step) || {}).correlationId || 'Not returned by this response';
    const su = s1.searchUsed || {}; const chainTxt = s1.hops.map(h => h.alias); // same calls, same order as requests-responses/
    const fieldLeaf = d.field_name.split('.').pop();
    const md = `# ${title}

## 📄 Description

${d.actual_value === 'null' ? `The field \`${d.field_name}\` is returned as \`null\` in the \`${api}\` response.` : d.actual_value === '(absent)' ? `The field \`${d.field_name}\` is missing from the \`${api}\` response.` : `The field \`${d.field_name}\` returns an incorrect value in the \`${api}\` response.`} ${cand.msg}.

## 🔁 Steps to Reproduce

${chainTxt.map((a2, i) => `${i + 1}. ${a2}${i === 0 ? ` (V2): ${cfg.supplier} / ${cfg.selector}, ${cfg.route} on ${(su.dates || []).join(' / ') || '+' + cfg.offset + ' days'}, ${cfg.pax}; offer index ${su.offerIndex === undefined ? 0 : su.offerIndex}` : ''}${a2 === cand.step ? ' ← observed here' : ''}`).join('\n')}

## ❌ Actual Result

\`\`\`json
"${fieldLeaf}": ${d.actual_value === '(absent)' ? '(field absent)' : d.actual_value}
\`\`\`

${d.impact}

## ✅ Expected Result

\`\`\`json
"${fieldLeaf}": ${d.expected_value}
\`\`\`

SPEC.md §${d.spec_ref}: "${d.expectation_quote}"

## 🖥️ System Information

- **API Version:** \`V2\`
- **Supplier/Airline:** \`${cfg.supplier}\`
- **Base URL:** \`${cfg.host}\`
- **API Name:** \`${api}\`
- **Environment:** \`${cfg.env}\` (build ${cfg.build.label})
- **Credentials Selector:** \`${cfg.selector}\`
- **Correlation ID:** \`${corr}\`
- **Registry ID:** \`${gid}\` (\`NDC_Integration/Artifacts/Registry/Bug_Registry.csv\`)

## 📊 Severity

**${d.severity || 'Medium'}** — set by the CsvRun check for \`${d.field_name}\` (Generate_Bug_Report heuristic); adjust if the business context differs.

## 📎 Evidence

Defect gate (\`verify-evidence.js\`): **FILE**. Reproduced ${(d.repro.records || []).length}/${(d.repro.records || []).length}. Fresh sub-agent second opinion: rule met = ${d.second_opinion.rule_met}.

**Actual response (redacted):**

\`\`\`json
{
  "${fieldLeaf}": ${d.actual_value === '(absent)' ? '"(absent)"' : d.actual_value}
}
\`\`\`

**Expected response (redacted):**

\`\`\`json
{
  "${fieldLeaf}": ${d.expected_value}
}
\`\`\`

## 📁 Request / response files

Full request and response bodies (x-api-key redacted; raw supplier payloads redacted per SPEC.md 7.14) are in the \`requests-responses/\` folder next to this file:

${lines.join('\n')}

## 💥 Impact

${d.impact}

## 📝 Observations

- Second opinion: ${d.second_opinion.summary}
- Generated by \`NDC_Integration/Harness/CsvRun/run.js bugs\` from run \`${cfg.slug}\`; review the wording before filing in ADO.
`;
    fs.writeFileSync(path.join(dir, name + '.md'), md);
    index.push(`- [${d.bug_id}](${name}/${name}.md) — ${gid} — ${title} (${d.severity || 'Medium'}) — ${lines.length} request/response pairs`);
    tcs.push(d.related_tc_id);
    console.log(`${d.bug_id} ${gid} ${how}: ${rel(path.join(dir, name + '.md'))}`);
  }
  if (!index.length) { console.log('no FILE defects; nothing written'); return; }
  const readme = path.join(outDir, 'README.md'), old = fs.existsSync(readme) ? fs.readFileSync(readme, 'utf8').split('\n').filter(l => l.startsWith('- [')) : [];
  const merged = [...old.filter(l => !index.some(x => x.split(']')[0] === l.split(']')[0])), ...index].sort();
  fs.writeFileSync(readme, `# Bug reports — ${cfg.slug}\n\n${cfg.supplier} / ${cfg.selector} / V2 on ${cfg.env}. Only defects gated FILE by verify-evidence.js.\n\n${merged.join('\n')}\n`);
  rec.append({ type: 'phase', name: 'Bug Reporting', event: 'start', at: t0 });
  rec.append({ type: 'reporting_op', operation: 'Bug Report Generation', started_at: t0, ended_at: rec.now(), related_tc_ids: [...new Set(tcs)] });
  rec.append({ type: 'phase', name: 'Bug Reporting', event: 'end', at: rec.now() });
  const v = cp.spawnSync('node', [path.join(SK, '_shared/scripts/validate-output.js'), outDir + path.sep], { encoding: 'utf8' });
  console.log((v.stdout || v.stderr).split('\n').slice(0, 3).join('\n'));
}

async function cmdPropose() {
  const cfg = loadCfg(); const { rec } = boot(cfg);
  for (const k of ['tc', 'section', 'old', 'new']) if (!A[k]) die('--' + k + ' is required');
  const spec = fs.readFileSync(path.join(NDC, 'SPEC.md'), 'utf8');
  const hits = spec.split(A.old).length - 1;
  if (hits !== 1) die(`--old must appear exactly once in SPEC.md verbatim (found ${hits}); copy the text from SPEC.md, do not paraphrase`);
  rec.spec({ section: String(A.section), related_tc_id: A.tc, old_text: A.old, new_text: A.new }); rec.render();
  console.log('pending proposal logged; decide it with Update_Spec_From_Findings');
}

async function cmdClose() {
  const cfg = loadCfg(); const { rec } = boot(cfg);
  const L = fs.readFileSync(path.join(LOGS, cfg.slug + '.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  if (!L.some(x => x.type === 'phase' && x.name === 'Test Execution' && x.event === 'end')) rec.append({ type: 'phase', name: 'Test Execution', event: 'end', at: rec.now() });
  if (!L.some(x => x.type === 'run_end')) rec.append(A.status === 'interrupted' ? { type: 'run_end', status: 'interrupted', ended_at: rec.now(), interrupted_after_tc: A.after, of_total: (L.find(x => x.type === 'run_start') || {}).total_test_cases_planned } : { type: 'run_end', status: 'complete', ended_at: rec.now() });
  for (const s of ['render-md', 'render-html', 'render-tb']) { const r = cp.spawnSync('node', [path.join(SK, 'Generate_QA_Report/scripts', s + '.js'), cfg.slug], { encoding: 'utf8' }); if (r.status) console.log(`${s} FAILED: ${(r.stderr || '').split('\n').find(l => /Error/.test(l))}`); }
  const ve = cp.spawnSync('node', [path.join(SK, '_shared/scripts/verify-evidence.js'), path.join(LOGS, cfg.slug + '.jsonl')], { encoding: 'utf8' });
  console.log((ve.stdout || '').split('\n').find(l => /^\*\*Result/.test(l)) || '');
  const v = cp.spawnSync('node', [path.join(SK, '_shared/scripts/validate-output.js'), path.join(LOGS, cfg.slug + '.jsonl')], { encoding: 'utf8' });
  console.log((v.stdout || v.stderr).split('\n').slice(0, 2).join('\n'));
  const md = fs.readFileSync(path.join(LOGS, cfg.slug + '.md'), 'utf8').split('\n');
  console.log(md.slice(4, 11).join('\n'));
  const cl = md.findIndex(l => /^## Cleanup/.test(l)); if (cl >= 0) console.log(md.slice(cl, cl + 14).filter(l => l.startsWith('- ')).join('\n'));
  console.log(`\nreports: ${rel(path.join(LOGS, cfg.slug + '.html'))}  ${rel(path.join(LOGS, cfg.slug + '_TimeBreakdown.html'))}`);
}

const CMDS = { plan: cmdPlan, run: cmdRun, repro: cmdRepro, defects: cmdDefects, bugs: cmdBugs, propose: cmdPropose, close: cmdClose };
module.exports = { promptFor, logCase, readState, writeState, observed, refsFor, rawRel, rel, stamp, OUT, LOGS, REPO, NDC, SK };
if (require.main === module) {
  if (!CMDS[cmd]) die('usage: run.js plan|run|repro|defects|bugs|propose|close (see the header of this file)');
  CMDS[cmd]().catch(e => { console.error(e.stack); process.exit(1); });
}
