#!/usr/bin/env node
// CsvRun/reissue.js: runs the Reissue test-case CSVs (TestCases/Reissue/<Category>/) against a live host, case by case,
// with code-decided checks. Plugs into the CsvRun pipeline: the state files it writes are the ones run.js `defects`,
// `bugs` and `close` read, so a SPEC-backed FAIL goes through repro -> second opinion -> gate -> bug report as usual.
//
//   node NDC_Integration/Harness/CsvRun/reissue.js run     --supplier S --selector C --host <url> --env <name> --allow-booking --allow-void [--rows all|cat:Positive,Price|ids:A,B] [--slug <resume>]
//   node NDC_Integration/Harness/CsvRun/reissue.js repro   --slug <slug>     # 2nd reproduction (fresh bookings) + second-opinion prompts
//   node NDC_Integration/Harness/CsvRun/reissue.js cleanup --slug <slug>     # voids every pooled booking the run left, logs the Cleanup lines
//   then: run.js defects | bugs | close --slug <slug>
//
// Rules kept by the code: sequential calls (rule 9), booking/void only with the flags (rule 2), one supplier (rule 4),
// API key from .env via _shared/lib.js (rule 3), one test_case line per TC-ID (rule 7). Shared read-only bookings are
// pooled (one booking serves the non-mutating cases of the same passenger mix); every case that issues a new ticket
// (Exchange) gets its own booking and Voids it at the end.
const fs = require('fs');
const path = require('path');
const R = require('./run.js');
const parse = require('../_shared/csvparse.js');
const { REPO, NDC, OUT, LOGS, rel, rawRel } = R;

const argv = process.argv.slice(2), cmd = argv[0], A = {};
for (let i = 1; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2); A[k] = (i + 1 < argv.length && !argv[i + 1].startsWith('--')) ? argv[++i] : true; }
const die = m => { console.error('ERROR: ' + m); process.exit(1); };
const CATS = ['Positive', 'Negative', 'Boundary', 'Validation', 'Business_Rule', 'Security', 'Integration', 'Regression', 'Price'];
const SPECTXT = fs.readFileSync(path.join(NDC, 'SPEC.md'), 'utf8');

// ---------------------------------------------------------------- SPEC quotes (verbatim; verified at start-up)
const Q = {
  ELIG: { specRef: '2.16', quote: 'currently **always returns `isChangeable = true`** for the Reissue suppliers.' },
  SAMEPNR: { specRef: '2.16', quote: 'Without a split, Exchange keeps the original PNR: the returned `pnr` equals the booked `pnr`, `originalPnr` is null, and Retrieve on that PNR shows the reissued itinerary and tickets.' },
  PAX: { specRef: '2.16', quote: '**Reshop `passengers`** is still required. Without `paxIds`, it must list every passenger of the booking with the same types and counts.' },
  OK200: { specRef: '2.16', quote: '**Expected Success Response**: HTTP 200 for each step with the fields in the table.' },
};
for (const [k, q] of Object.entries(Q)) if (!SPECTXT.includes(q.quote)) die(`SPEC quote ${k} is not verbatim in SPEC.md; fix reissue.js`);

// ---------------------------------------------------------------- small helpers shared with the case file
const num = x => x == null ? NaN : (typeof x === 'object' ? Number(x.amount) : Number(x));
const eq2 = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.005;
const decs = x => { const s = String(Math.abs(x)); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };
const addDays = (d, n) => { const x = new Date(d.slice(0, 10) + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const iso = d => d + 'T00:00:00';
const tix = doc => Object.entries((doc && doc.tickets) || {}).map(([k, v]) => ({ k, no: v && v.ticketNumber, st: v && v.ticketStatus }));
const errMsg = r => { const j = r.doc || {}; const ctx = Array.isArray(j.Context) ? j.Context.map(c => c.Value).join('; ') : ''; return `${r.status} ${j.ErrorCode || j.errorCode || j.title || ''} ${ctx || j.ErrorMessage || j.errorMessage || j.message || j.detail || (j.errors ? JSON.stringify(j.errors).slice(0, 160) : '') || String(r.text || '').slice(0, 120)}`.trim(); };
class Blocked extends Error { constructor(why, kind) { super(why); this.why = why; this.kind = kind || 'env'; } }
const cabinsOf = o => [...new Set((o.passengerFareBreakdown || []).flatMap(p => (p.segmentDetails || []).map(s => s.cabinCode)))];
const familyOf = (resp, o) => [...new Set((o.passengerFareBreakdown || []).flatMap(p => (p.segmentDetails || []).map(s => ((resp.priceClasses || {})[s.priceClassRefId] || {}).priceClassName)))].filter(Boolean);
const legsOf = (resp, o) => (o.offerJourneys || []).map(k => { const j = (resp.journeys || {})[k] || {}; const segs = (j.segmentRefIds || []).map(s => (resp.flightSegments || {})[s] || {});
  return { from: j.origin, to: j.destination, dep: (segs[0] || {}).departureDateTime, segs: segs.length }; });
const typesFromPax = pax => String(pax).split(',').flatMap(x => { const [t, n] = x.split(':'); return Array(Number(n || 1)).fill(t); });
const paxList = types => ['ADT', 'CHD', 'INF'].map(t => ({ passengerTypeCode: t, count: types.filter(x => x === t).length })).filter(x => x.count);

// ---------------------------------------------------------------- booking pool
// spec: { pax, mode: 'book'|'hold'|'holdBook'|'voided'|'cancelled'|'anc', offer: {cabin,family,index}, offset }
function newCtx(S, spec, tag) {
  const [o, d] = (spec.route || S.cfg.route || 'CAI-ATH').split('-'); const pax = paxList(typesFromPax(spec.pax || 'ADT:1'));
  const off = spec.offset != null ? spec.offset : 30;   // 0 is a valid offset (today)
  const sc = [{ origin: o, destination: d, offsetDays: off }]; if (spec.rt) sc.push({ origin: d, destination: o, offsetDays: off + spec.rt });   // spec.rt = round trip, return N days later
  return { sup: { supplier: S.cfg.supplier, credentialsSelector: S.cfg.selector }, fixture: { searchCriteria: sc, passengers: pax },
    types: S.steps.typesOf({ passengers: pax }), notes: [], hops: [], seq: 0, evidenceDir: path.join(REPO, rawRel(S.cfg, tag)), evidenceRel: rawRel(S.cfg, tag), cleanup: [] };
}
const CHAINS = {
  book: ['Search', 'FareConfirm', 'AddPassenger', 'Book', 'Retrieve'],
  anc: ['Search', 'FareConfirm', 'AddPassenger', 'GetAncillary', 'SeatMap', 'FareCheck', 'Book', 'Retrieve'],
  hold: ['Search', 'FareConfirm', 'AddPassenger', 'Hold', 'Retrieve'],
  holdBook: ['Search', 'FareConfirm', 'AddPassenger', 'Hold', 'PnrReprice', 'BookAfterHold', 'Retrieve'],
  voided: ['Search', 'FareConfirm', 'AddPassenger', 'Book', 'Retrieve', 'Void'],
  cancelled: ['Search', 'FareConfirm', 'AddPassenger', 'Hold', 'CancelAfterHold'],
  prehold: ['Search', 'FareConfirm', 'AddPassenger'],
};
// Book/Hold can answer 409 "Not Available / Waitlist Closed" when the picked fare is sold out: retry on other dates (and the cheaper offers) before giving up.
async function makeBooking(S, key, spec) {
  const offs = (spec.offsets || [S.shared && S.shared.goodOffset, 30, 32, 34, 36, 38, 41, 45]).filter((x, i, a) => x != null && a.indexOf(x) === i); let lastErr;
  for (const off of offs) {
    try { const b = await makeBooking1(S, key, Object.assign({}, spec, { offset: off })); if (S.shared && !spec.offsets && !spec.route && !spec.rt) S.shared.goodOffset = off; if (off !== (spec.offset || 30)) b.notes.push('setup used D+' + off + ' after a sold-out fare'); return b; }
    catch (e) { lastErr = e; if (!(e instanceof Blocked) || !/Not Available|Waitlist|Unable to confirm|BYP-A0001/i.test(e.why)) throw e; delete S.pool[key]; }
  }
  throw lastErr;
}
async function makeBooking1(S, key, spec) {
  if (!S.cfg.allowBooking) throw new Blocked('Book/Hold not authorised for this run (no --allow-booking)', 'auth');
  const tag = 'SETUP_' + key.replace(/[^A-Za-z0-9_.-]/g, '_'); const ctx = newCtx(S, spec, tag);
  const chain = (CHAINS[spec.mode || 'book']).map(s => { const st = { step: s, as: 'Setup_' + s, allowFail: true }; if (s === 'Search' && spec.offer) st.offer = spec.offer; if (s === 'GetAncillary') { st.meal = false; st.baggage = true; } if (s === 'AddPassenger' && spec.infantParents) st.infantParents = spec.infantParents; return st; });
  const steps = {}; let stop = null;
  for (const st of chain) {
    const r = await S.steps.runChain(ctx, [st]); Object.assign(steps, r.steps);
    const sr = r.steps[st.as]; if (r.stop) { stop = r.stop; break; }
    if (sr && !(sr.status >= 200 && sr.status < 300) && !/^(Void|CancelAfterHold)$/.test(st.step)) { stop = { kind: 'env', step: st.as, why: `${st.step} returned ${sr.status}: ${errMsg(sr).slice(0, 220)}` }; break; }
  }
  if (stop) { const b = { key, spec, ctx, hops: ctx.hops.slice(), steps, failed: stop.why }; S.pool[key] = b; savePool(S); throw new Blocked(`setup booking "${key}" failed at ${stop.step}: ${stop.why}`, stop.kind === 'product' ? 'env' : stop.kind); }
  const doc = (steps.Setup_Retrieve || steps.Setup_Book || steps.Setup_Hold || {}).doc || {};
  const b = { key, spec, ctx, hops: ctx.hops.slice(), steps, date: (ctx.searchUsed || {}).dates ? ctx.searchUsed.dates[0] : null, types: ctx.types, base: steps.Setup_Retrieve ? steps.Setup_Retrieve.doc : null,
    family: familyOf(doc, doc.selectedOffer || {}), cabins: cabinsOf(doc.selectedOffer || {}), searchUsed: ctx.searchUsed, notes: ctx.notes.slice() };
  b.baseTickets = tix(b.base).map(x => x.no);
  S.pool[key] = b; savePool(S); return b;
}
function savePool(S) {
  const o = {}; for (const [k, b] of Object.entries(S.pool)) o[k] = { key: k, spec: b.spec, booking: b.ctx.booking || null, sup: b.ctx.sup, types: b.types, date: b.date, family: b.family, cabins: b.cabins, baseTickets: b.baseTickets, failed: b.failed || null,
    hops: b.hops, cleanup: b.ctx.cleanup, searchUsed: b.searchUsed || null, state: b.state || null, rids: null,
    base: b.base ? { pnr: b.base.pnr, bookingStatus: b.base.bookingStatus, tickets: b.base.tickets, segs: b.base.flightSegments, pd: b.base.selectedOffer && b.base.selectedOffer.priceDetails, pfb: b.base.selectedOffer && b.base.selectedOffer.passengerFareBreakdown } : null };
  fs.writeFileSync(path.join(OUT, S.cfg.slug, 'pool.json'), JSON.stringify(o, null, 1));
}
function loadPool(S) {
  const f = path.join(OUT, S.cfg.slug, 'pool.json'); if (!fs.existsSync(f)) return;
  for (const [k, p] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) {
    const ctx = newCtx(S, p.spec, 'SETUP_' + k.replace(/[^A-Za-z0-9_.-]/g, '_')); ctx.booking = p.booking; ctx.ids = { responseId: 'resumed', offerId: 'resumed' }; ctx.cleanup = p.cleanup || []; ctx.searchUsed = p.searchUsed; ctx.types = p.types;
    S.pool[k] = { key: k, spec: p.spec, ctx, hops: p.hops, steps: {}, date: p.date, types: p.types, base: p.base && { pnr: p.base.pnr, bookingStatus: p.base.bookingStatus, tickets: p.base.tickets, flightSegments: p.base.segs, selectedOffer: { priceDetails: p.base.pd, passengerFareBreakdown: p.base.pfb } },
      family: p.family, cabins: p.cabins, baseTickets: p.baseTickets, failed: p.failed, searchUsed: p.searchUsed, state: p.state };
  }
}

// ---------------------------------------------------------------- one case
function makeT(S, row, tag) {
  const t = { S, row, tag, hops: [], steps: {}, notes: [], checks: [], used: [], seq: 0, cleanup: [], n: {} };
  t.dir = path.join(REPO, rawRel(S.cfg, tag)); t.rel = rawRel(S.cfg, tag);
  t.note = s => t.notes.push(s);
  t.block = (why, kind) => { throw new Blocked(why, kind); };
  // ck(id, ok, msg, {src:'SPEC'(+Q) | 'INFERRED', step, path, field, exp, sev})
  t.ck = (id, ok, msg, o = {}) => { const q = o.q || {}; t.checks.push({ id, step: o.step || t.lastAlias || 'Search', path: o.path || '$status', field: o.field || 'HTTP status', expectedText: o.exp || '', sev: o.sev || 'Medium', src: o.q ? 'SPEC' : (o.src || 'INFERRED'), ok: !!ok, msg, specRef: q.specRef, quote: q.quote }); return !!ok; };
  t.spec = (id, ok, msg, q, o = {}) => t.ck(id, ok, msg, Object.assign({ q }, o));
  t.bk = async (key, spec) => {
    let b = S.pool[key]; if (!b) b = await makeBooking(S, key, spec || S.specs[key] || die('no booking spec ' + key));
    if (b.failed) throw new Blocked(`setup booking "${key}" failed earlier: ${b.failed}`);
    if (!t.used.includes(b)) t.used.push(b); return b;
  };
  t.own = async (baseKey, extra) => { const spec = Object.assign({}, S.specs[baseKey] || die('no spec ' + baseKey), extra || {}); const b = await t.bk('own:' + tag + (extra && extra.suffix ? ':' + extra.suffix : ''), spec); t.ownList = (t.ownList || []).concat([b]); return b; };
  t.call = async (b, name, o = {}) => {
    const ctx = b.ctx; ctx.hops = t.hops; ctx.evidenceDir = t.dir; ctx.evidenceRel = t.rel; ctx.seq = t.seq; ctx.notes = t.notes;
    let alias = o.as || name; if (t.steps[alias]) alias = alias + '_' + (t.n[alias] = (t.n[alias] || 1) + 1);
    const r = await S.steps.run(ctx, Object.assign({ allowFail: true }, o, { step: name, as: alias }));
    t.seq = ctx.seq;
    if (!r.rec) throw new Blocked(r.stop ? r.stop.why : `${name} could not run`);
    const rec = r.rec; t.steps[alias] = { ran: true, status: rec.status, doc: rec.doc, text: rec.text, headers: rec.headers, evidence: rec.evidence, correlationId: rec.correlationId };
    t.lastAlias = alias;
    return { alias, status: rec.status, doc: rec.doc, json: rec.json, text: rec.text, cid: rec.correlationId, ok: rec.status >= 200 && rec.status < 300 };
  };
  // direct call outside the V2 step table (V1-style path, raw body)
  t.raw = async (label, p, body, headers, rawBody) => {
    const lib = require('../_shared/lib.js'); const h = await lib.call(label, p, body, { headers, raw: rawBody, label });
    const n = String(++t.seq).padStart(2, '0'), safe = label.replace(/[^A-Za-z0-9_.-]/g, '_'); fs.mkdirSync(t.dir, { recursive: true });
    const doc = h.json ? S.steps.scrub(h.json) : null;
    fs.writeFileSync(path.join(t.dir, `${n}_${safe}_request.json`), JSON.stringify({ label, method: 'POST', url: h.request_full.url, headers: h.request_full.headers, body: rawBody !== undefined ? rawBody : body }, null, 2));
    fs.writeFileSync(path.join(t.dir, `${n}_${safe}_response.json`), JSON.stringify({ label, status: h.status, durationMs: h.ms, requestedAtUtc: h.started_at, respondedAtUtc: h.ended_at, headers: h.response_full.headers, body: doc !== null ? doc : String(h.text).slice(0, 2000) }, null, 2));
    const cid = (h.response_full.headers || {}).correlationid || null, ev = `${t.rel}/${n}_${safe}_response.json`;
    t.hops.push({ alias: label, step: label, status: h.status, ms: h.ms, started_at: h.started_at, evidence: ev, correlationId: cid });
    t.steps[label] = { ran: true, status: h.status, doc, text: h.text, headers: h.response_full.headers, evidence: ev, correlationId: cid }; t.lastAlias = label;
    return { alias: label, status: h.status, doc, json: h.json, text: h.text, cid, ok: h.status >= 200 && h.status < 300 };
  };
  return t;
}

async function runCase(S, row, fn, tag) {
  const t = makeT(S, row, tag); let blocked = null, err = null;
  try { await fn(t); }
  catch (e) { if (e instanceof Blocked) blocked = e; else { err = e; } }
  // hygiene: own bookings are voided at the end of their case (never judged)
  for (const b of t.ownList || []) {
    const bk = b.ctx.booking, mode = b.spec.mode || 'book'; if (!bk || b.failed) continue;
    if (mode === 'voided' || mode === 'cancelled') { t.cleanup.push({ pnr: bk.pnr, kind: 'booking', state: mode === 'voided' ? 'Voided in the case setup' : 'Cancelled in the case setup' }); continue; }
    if (b.voided) { t.cleanup.push({ pnr: bk.pnr, kind: 'ticketed booking', state: 'Voided in the case' }); continue; }
    const step = /^(hold|prehold)$/.test(mode) ? 'CancelAfterHold' : 'Void';
    if (!S.cfg.allowVoid) { t.cleanup.push({ pnr: bk.pnr, kind: step === 'Void' ? 'ticketed booking' : 'hold', state: 'left open (Void not authorised)' }); continue; }
    try { await t.call(b, step, { as: step + '_cleanup' }); } catch {}
    const v = t.steps[step + '_cleanup']; if (v && v.status === 200) { b.voided = true; t.cleanup.push({ pnr: bk.pnr, kind: step === 'Void' ? 'ticketed booking' : 'hold', state: (step === 'Void' ? 'Voided' : 'Cancelled') + ' by ' + step + '_cleanup' }); }
    else t.cleanup.push({ pnr: bk.pnr, kind: step === 'Void' ? 'ticketed booking' : 'hold', state: `${step}_cleanup failed (${v ? v.status : 'not sent'}): left open` });
  }
  if (err) { t.checks.push({ id: 'harness-error', step: t.lastAlias || 'Search', path: '$status', ok: false, src: 'INFERRED', field: 'harness', msg: 'harness error: ' + String(err.stack || err).split('\n').slice(0, 2).join(' | '), expectedText: '', sev: 'Low' }); }
  const failed = t.checks.filter(c => !c.ok);
  let verdict = 'PASS', why = null;
  if (blocked) { verdict = 'BLOCKED'; why = blocked.why; } else if (failed.length) verdict = 'FAIL'; else if (!t.checks.length) { verdict = 'BLOCKED'; why = 'no check could be evaluated'; }
  if (blocked && failed.length && blocked.kind !== 'auth') { verdict = 'FAIL'; }       // a check already failed before the block
  const sf = failed.find(c => c.src === 'SPEC');
  const j = { verdict, blocked: verdict === 'BLOCKED' ? why : null, checks: t.checks, failed, expectation_source: verdict === 'FAIL' ? (sf ? 'SPEC' : 'INFERRED') : undefined, expectation_quote: sf ? sf.quote : undefined,
    candidates: verdict === 'FAIL' ? failed.filter(c => c.src === 'SPEC') : [] };
  const setupHops = t.used.flatMap(b => b.hops), steps = {}; for (const b of t.used) Object.assign(steps, b.steps);
  const st = { tc: row.ID, tag, steps: Object.assign({}, steps, t.steps), stop: null, fault: null, hops: [...setupHops, ...t.hops], notes: t.notes.concat(blocked && blocked.kind !== 'auth' && verdict === 'FAIL' ? ['also blocked: ' + blocked.why] : []), cleanup: t.cleanup,
    searchUsed: (t.used[0] || {}).searchUsed || null, selectedAnc: [], selectedSeats: [], setupBookings: t.used.map(b => b.key) };
  if (t.used.length) st.notes.unshift('Setup booking(s): ' + t.used.map(b => `${b.key} (${b.spec.pax || 'ADT:1'} ${b.spec.mode || 'book'}, ${b.date || '?'}, pnr ${((b.ctx.booking || {}).pnr) || 'n/a'})`).join('; '));
  return { st, j };
}

// ---------------------------------------------------------------- run
function pendingRows() {     // Pending_TestCases/*.csv (AC-03, AC-04, AC-10, passenger split); released by the user on 2026-12-01
  const d = path.join(NDC, 'TestCases', 'Reissue', 'Pending_TestCases');
  return fs.readdirSync(d).filter(f => /\.csv$/.test(f)).sort().flatMap(f => parse(path.join(d, f)).map(r => Object.assign(r, { _cat: r.Category, _file: f })));
}
function creativeRows() {   // Creative_TestCases/*.csv (functional creative cases, added 2026-12-01); mixed categories, loaded only by --rows creative
  const d = path.join(NDC, 'TestCases', 'Reissue', 'Creative_TestCases'); if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter(f => /\.csv$/.test(f)).sort().flatMap(f => parse(path.join(d, f)).map(r => Object.assign(r, { _cat: r.Category, _file: f })));
}
function loadRows(sel) {
  if (sel === 'pending') return pendingRows();
  if (sel.startsWith('pendingfiles:')) { const fl = sel.slice(13).split(','); return pendingRows().filter(r => fl.includes(r._file)); }   // only the named Pending_TestCases files
  if (sel === 'creative') return creativeRows();
  if (sel === 'bugs') return require('./reissue_bug_cases.js').ROWS.map(r => Object.assign({}, r));   // past-bug retest, one case per ADO bug of the bug sheets
  const rows = [];
  for (const c of CATS) { const dir = path.join(NDC, 'TestCases', 'Reissue', c);
    for (const f of [`Reissue_${c}_TestCases.csv`, `Reissue_${c}_Creative_TestCases.csv`]) { const p = path.join(dir, f); if (fs.existsSync(p)) for (const r of parse(p)) rows.push(Object.assign(r, { _cat: c })); } }
  if (sel === 'every') return rows.concat(pendingRows(), creativeRows());
  if (!sel || sel === 'all') return rows;
  if (sel.startsWith('cat:')) { const cs = sel.slice(4).split(','); return rows.filter(r => cs.includes(r._cat)); }
  if (sel.startsWith('ids:')) { const ids = sel.slice(4).split(','); return rows.filter(r => ids.includes(r.ID)); }
  die('--rows must be all | pending | every | cat:A,B | ids:X,Y');
}
function boot(cfg) { process.env.SLUG = cfg.slug; process.env.NDC_BASE = cfg.host; return { rec: require('../_shared/recorder.js'), steps: require('../Retest/lib/steps.js') }; }
const cfgPath = slug => path.join(OUT, slug, 'config.json');
const loadCfg = () => { if (!A.slug) die('--slug is required'); const f = cfgPath(A.slug); if (!fs.existsSync(f)) die('no run config ' + rel(f)); return JSON.parse(fs.readFileSync(f, 'utf8')); };

async function cmdRun() {
  for (const k of ['supplier', 'selector', 'host', 'env']) if (!A[k]) die(`--${k} is required (CLAUDE.md rule 5)`);
  const host = A.host.endsWith('/') ? A.host : A.host + '/';
  const cfg = A.slug && fs.existsSync(cfgPath(A.slug)) ? loadCfg() : { slug: A.slug || `${R.stamp()}_${A.supplier}-${A.selector}-Reissue-${A.rows === 'creative' ? 'Creative' : 'All'}-${A.env}`, mode: 'reissue', csv: 'NDC_Integration/TestCases/Reissue', rows: A.rows || 'all',
    supplier: A.supplier, selector: A.selector, host, env: A.env, version: 'V2', allowBooking: !!A['allow-booking'], allowVoid: !!A['allow-void'], route: A.route || 'CAI-ATH', offset: 30, pax: 'ADT:1', basePax: A['base-pax'] || null,
    build: A.build ? { label: A.build, source: 'user' } : { label: 'not exposed', source: 'unknown' } };
  fs.mkdirSync(path.join(OUT, cfg.slug), { recursive: true }); fs.writeFileSync(cfgPath(cfg.slug), JSON.stringify(cfg, null, 2));
  const { rec, steps } = boot(cfg);
  const S = { cfg, steps, rec, pool: {}, specs: null, shared: {} }; loadPool(S);
  { // pre-flight (rule 10): the four Reissue routes must exist before any booking is made. 404 with an empty body = route not deployed.
    const lib = require('../_shared/lib.js'); const dead = [];
    for (const p of ['Eligibility', 'Reshop', 'Reprice', 'Exchange']) { const r = await lib.call(p, 'api/v2/Reissue/' + p, { supplier: cfg.supplier, credentialsSelector: cfg.selector }); if (r.status === 404 || r.status === 0) dead.push(`${p}:${r.status}(${(r.response_full.headers || {}).correlationid || 'no correlationId'})`); }
    if (dead.length && !A['skip-preflight']) die('pre-flight: Reissue route(s) not found on ' + cfg.host + ' -> ' + dead.join(', ') + '. No booking made, nothing logged. Retry later or name another host.');
  }
  const { CASES, SPECS, applicable } = require('./reissue_cases.js')({ S, Q, Blocked, helpers: { num, eq2, decs, addDays, iso, tix, errMsg, cabinsOf, familyOf, legsOf, typesFromPax, paxList } });
  S.specs = SPECS;
  const rows = loadRows(cfg.rows);
  const plans = rows.map(r => ({ id: r.ID, title: r.Title, endpoint: r.ID.startsWith('FLOW') ? r.ID : r.Scope, category: r.Category, specRef: r.SpecReference, expected: r['Expected Result'] }));
  const skipIds = A.skip ? String(A.skip).split(',') : [];
  const missing = rows.filter(r => !CASES[r.ID] && !applicable(r.ID) && !skipIds.includes(r.ID)).map(r => r.ID); if (missing.length) die('no automation for: ' + missing.join(', '));
  rec.init({ scope: `${cfg.rows} Reissue cases of ${cfg.csv} (${rows.length} TCs), V2, CsvRun/reissue.js harness (${/^pending/.test(cfg.rows) ? 'Pending_TestCases, released by the user 2026-12-01' : cfg.rows === 'bugs' ? 'past-bug retest: one case per ADO bug of Resources/Re-Issue_Feature/BugsReports (Aegean + OmanAir sheets), every expectation INFERRED' : cfg.rows === 'creative' ? 'Creative_TestCases only (28 functional creative cases, mostly INFERRED; run on the user\'s instruction 2026-12-01)' : 'Pending_TestCases excluded'}). Booking ${cfg.allowBooking ? 'authorised' : 'not authorised'}, Void ${cfg.allowVoid ? 'authorised' : 'not authorised'}. Test data ${cfg.route} +${cfg.offset}d.`,
    environment: cfg.env, baseUrl: cfg.host, supplier: cfg.supplier, credentials_selector: cfg.selector, version: 'V2', started_at: rec.now(), total_test_cases_planned: rows.length, csv_file: cfg.csv, build: cfg.build });
  const done = new Set(fs.readFileSync(path.join(LOGS, cfg.slug + '.jsonl'), 'utf8').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return {}; } }).filter(x => x.type === 'test_case').map(x => x.tc_id));
  const tally = { PASS: 0, FAIL: 0, BLOCKED: 0 }; const only = A.only ? String(A.only).split(',') : null; const skip = A.skip ? String(A.skip).split(',') : null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], plan = plans[i];
    if (done.has(row.ID)) { console.log(`${row.ID}: already logged, skipped (resume)`); continue; }
    if (only && !only.includes(row.ID)) continue;
    if (skip && skip.includes(row.ID)) continue;
    let st, j; const na = applicable(row.ID);
    if (na) { st = null; j = { verdict: 'BLOCKED', blocked: na, checks: [], failed: [] }; }
    else {
      // --case-timeout-min N: a case that runs longer than N minutes is logged BLOCKED (skipped) and the process exits 75,
      // so the caller can restart it with the same --slug (logged cases are skipped on resume). Sequential rule 9 stays true.
      const tmo = Number(A['case-timeout-min'] || 0) * 60000; let timer, timedOut = false;
      try { const p = runCase(S, row, CASES[row.ID], row.ID); p.catch(() => {}); ({ st, j } = tmo ? await Promise.race([p, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('CASE_TIMEOUT')), tmo); })]) : await p); }
      catch (e) { if (e.message !== 'CASE_TIMEOUT') throw e; timedOut = true; } finally { clearTimeout(timer); }
      if (timedOut) { st = null; j = { verdict: 'BLOCKED', blocked: `skipped: the case ran longer than ${A['case-timeout-min']} minutes (user rule 2026-12-01); any booking it opened is not in the pool: check the supplier`, checks: [], failed: [] };
        R.logCase(rec, cfg, plan, st, j); tally.BLOCKED++; console.log(`${row.ID}: BLOCKED (${j.blocked})`); savePool(S); console.log('CASE_TIMEOUT: exiting 75 so the driver restarts the run'); process.exit(75); }
      st.judge = { verdict: j.verdict, candidates: j.candidates }; R.writeState(cfg, row.ID, st); savePool(S); }
    R.logCase(rec, cfg, plan, st, j); tally[j.verdict]++;
    console.log(`${row.ID}: ${j.verdict}${j.blocked ? ' (' + j.blocked.slice(0, 200) + ')' : ''}${j.failed.length ? ' | ' + j.failed.map(c => c.msg).join('; ').slice(0, 300) : ''}${j.candidates && j.candidates.length ? ' | defect candidate(s): ' + j.candidates.map(c => c.id).join(', ') : ''}`);
  }
  console.log(`\nslug ${cfg.slug}\nthis pass: ${tally.PASS} PASS / ${tally.FAIL} FAIL / ${tally.BLOCKED} BLOCKED`);
}

async function cmdCleanup() {
  const cfg = loadCfg(); const { rec, steps } = boot(cfg); const S = { cfg, steps, rec, pool: {}, specs: {} }; loadPool(S);
  const { CASES, SPECS } = require('./reissue_cases.js')({ S, Q, Blocked, helpers: { num, eq2, decs, addDays, iso, tix, errMsg, cabinsOf, familyOf, legsOf, typesFromPax, paxList } }); S.specs = SPECS;
  for (const b of Object.values(S.pool)) {
    if (!b.ctx.booking || b.state === 'voided' || b.state === 'cancelled-final') continue;
    const row = { ID: 'CLEANUP' }, t = makeT(S, row, 'CLEANUP_' + b.key.replace(/[^A-Za-z0-9_.-]/g, '_')); const mode = b.spec.mode;
    let step = (mode === 'hold' || mode === 'cancelled') ? 'CancelAfterHold' : 'Void';
    if (mode === 'cancelled') { b.state = 'cancelled-final'; rec.append({ type: 'observation', text: `PNR ${b.ctx.booking.pnr} (${b.key}) was cancelled in the run (CancelAfterHold); no cleanup needed.` }); continue; }
    if (mode === 'voided') { b.state = 'voided'; rec.append({ type: 'observation', text: `PNR ${b.ctx.booking.pnr} (${b.key}) was voided in the run; no cleanup needed.` }); continue; }
    if (!cfg.allowVoid) { rec.cleanup({ kind: step === 'Void' ? 'needs_void_cancel' : 'family_b_hold', pnr: b.ctx.booking.pnr, related_tc_id: b.key, note: `pooled booking ${b.key}, left open (Void not authorised)` }); continue; }
    // already voided/cancelled inside its case? Retrieve first, so a second Void is not logged as "still open"
    const rt = step === 'Void' ? await t.call(b, 'Retrieve', { as: 'Retrieve_cleanup' }) : null;
    if (rt && (rt.status === 409 || /void|cancel/i.test(String((rt.doc || {}).bookingStatus || '')) || (tix(rt.doc).length && tix(rt.doc).every(x => /void|cancel/i.test(x.st || ''))))) {
      b.state = 'voided'; rec.append({ type: 'observation', text: `PNR ${b.ctx.booking.pnr} (pooled ${b.key}) was already voided or cancelled in the run (Retrieve ${rt.status} ${(rt.doc || {}).bookingStatus || ''}); no cleanup needed.` }); continue; }
    let r = await t.call(b, step, { as: step + '_cleanup' });
    // a reissued booking may need its ticket numbers listed (OmanAirV17: "Select all current tickets"): retry with the current + original tickets
    if (r.status !== 200 && step === 'Void') { const tk = [...new Set([...tix(rt && rt.doc).map(x => x.no), ...(b.baseTickets || [])].filter(Boolean))];
      if (tk.length) { console.log(`${b.key} ${b.ctx.booking.pnr}: Void [] -> ${r.status}; retry with ${tk.length} ticket(s)`); r = await t.call(b, step, { as: 'Void_cleanup_tickets', override: { voidTickets: tk } }); } }
    const okc = r.status === 200;
    console.log(`${b.key} ${b.ctx.booking.pnr}: ${step} -> ${r.status}`); if (okc) b.state = 'voided';
    if (okc) rec.append({ type: 'observation', text: `PNR ${b.ctx.booking.pnr} (pooled ${b.key}): ${step} 200 at end of run; no cleanup needed. correlationId ${r.cid}` });
    else rec.cleanup({ kind: step === 'Void' ? 'needs_void_cancel' : 'family_b_hold', pnr: b.ctx.booking.pnr, related_tc_id: b.key, note: `pooled booking ${b.key}: ${step} returned ${r.status} (${errMsg(r).slice(0, 120)}); still open` });
  }
  savePool(S); rec.render();
}

async function cmdRepro() {
  const cfg = loadCfg(); const { rec, steps } = boot(cfg); const S = { cfg: Object.assign({}, cfg), steps, rec, pool: {}, specs: null, shared: {} };
  const { CASES, SPECS } = require('./reissue_cases.js')({ S, Q, Blocked, helpers: { num, eq2, decs, addDays, iso, tix, errMsg, cabinsOf, familyOf, legsOf, typesFromPax, paxList } }); S.specs = SPECS;
  const sd = path.join(OUT, cfg.slug, 'state'), soDir = path.join(OUT, cfg.slug, 'second-opinion'); fs.mkdirSync(soDir, { recursive: true });
  const rows = loadRows('every');
  for (const f of fs.readdirSync(sd).filter(x => /\.json$/.test(x) && !/_repro\d/.test(x))) {
    const tc = f.replace(/\.json$/, ''), s1 = R.readState(cfg, tc); if (!s1.judge || !s1.judge.candidates.length) continue;
    let s2 = R.readState(cfg, tc + '_repro2');
    if (!s2) {
      console.log(`${tc}: reproducing (fresh bookings)...`); const row = rows.find(r => r.ID === tc);
      const rr = await runCase(S, row, CASES[tc], tc + '_repro2'); s2 = rr.st; s2.judge = { verdict: rr.j.verdict, failedIds: rr.j.failed.map(c => c.id), candidates: rr.j.candidates }; R.writeState(cfg, tc + '_repro2', s2);
      for (const c of s2.cleanup) rec.append({ type: 'observation', text: `${tc} (repro2): PNR ${c.pnr} ${c.state}.` });
      for (const b of Object.values(S.pool)) if (b.ctx.booking && !b.voided) { const t = makeT(S, { ID: 'CLEANUP' }, 'CLEANUP_repro_' + b.key.replace(/[^A-Za-z0-9_.-]/g, '_')); if (cfg.allowVoid) { const v = await t.call(b, /hold/.test(b.spec.mode || '') ? 'CancelAfterHold' : 'Void', { as: 'Void_cleanup' }); rec.append({ type: 'observation', text: `${tc} (repro2 pooled ${b.key}): PNR ${b.ctx.booking.pnr} cleanup HTTP ${v.status}.` }); } }
      S.pool = {};
    }
    for (const cand of s1.judge.candidates) {
      const again = (s2.judge.failedIds || []).includes(cand.id); console.log(`  ${tc} ${cand.id}: ${again ? 'REPRODUCED' : 'NOT reproduced (' + s2.judge.verdict + ')'}`); if (!again) continue;
      const files = []; for (const st of [s1, s2]) for (const h of st.hops) if (!/^Setup_Search$/.test(h.alias) && (h.alias === cand.step || /^Setup_(Book|Retrieve)$/.test(h.alias) || st.hops.indexOf(h) >= st.hops.findIndex(x => !/^Setup_/.test(x.alias)))) files.push({ label: `${st === s1 ? 'Run 1' : 'Run 2'} ${h.alias}`, file: h.evidence });
      const name = `${tc}__${cand.id.replace(/[^A-Za-z0-9_.-]/g, '_')}`; fs.writeFileSync(path.join(soDir, name + '.prompt.txt'), R.promptFor(cfg, tc, cand, files));
      console.log(`    prompt: ${rel(path.join(soDir, name + '.prompt.txt'))}  -> save reply as ${name}.answer.json`);
    }
  }
}

const CMDS = { run: cmdRun, cleanup: cmdCleanup, repro: cmdRepro };
if (!CMDS[cmd]) die('usage: reissue.js run|repro|cleanup (see the header of this file)');
CMDS[cmd]().catch(e => { console.error(e.stack); process.exit(1); });
