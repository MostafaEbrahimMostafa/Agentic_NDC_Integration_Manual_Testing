// Turns test-case CSV rows (TestCases_V2.csv columns) into executable plans for the V2 step library
// (Harness/Retest/lib/steps.js). A row that cannot be automated gets plan.blocked = '<reason>'.
const fs = require('fs');
const path = require('path');
const csv = require('../Retest/lib/csv');

// CSV step token -> steps.js step name. Order matters (FareConfirmAfterHold before FareConfirm, BookAfterHold before Book).
const STEP_MAP = [
  [/^(FareConfirmAfterHold|PnrReprice)/, 'PnrReprice'], [/^FareConfirm/, 'FareConfirm'], [/^Upselling/, 'Upselling'],
  [/^(GetOfferBundles|Bundles?)\b/, 'GetOfferBundles'], [/^AddPassenger/, 'AddPassenger'], [/^GetAncillary/, 'GetAncillary'],
  [/^(GetSeatMap|SeatMap)/, 'SeatMap'], [/^FareCheck/, 'FareCheck'], [/^BookAfterHold/, 'BookAfterHold'], [/^Book$/, 'Book'],
  [/^Hold$/, 'Hold'], [/^CancelAfterHold/, 'CancelAfterHold'], [/^Retrieve/, 'Retrieve'], [/^Void/, 'Void'], [/^Search/, 'Search'],
];
const BOOKING = new Set(['Book', 'Hold', 'BookAfterHold']);
const DESTRUCTIVE = new Set(['Void', 'CancelAfterHold']);

// Fault classes this runner can inject (column "Capabilities / Test Data": "Fault class: X"). Others -> BLOCKED.
const FAULTS = {
  'STALE ADDPAX': 'Send the target step with the superseded FareConfirm ResponseId/selectedOfferId instead of the AddPassenger pair',
  'MISMATCH TRIPLET': 'Send the target step with a gdsPNR that does not belong to this pnr/bookingToken',
  'DOUBLE ACTION': 'Call the target step twice in a row with the same body',
  'VOID NOTALLOWED': 'Void only when the booking reports voidCapability=VoidNotAllowed; otherwise BLOCKED (no such booking)',
  'HOLD NONHOLDABLE': 'Hold only when the live offer reports canBeHeld=false; otherwise BLOCKED (offer is holdable)',
};
const NOT_AUTOMATED = {
  'CROSS ID': 'needs a second supplier or selector (supplier-only scope, CLAUDE.md rule 4)',
  'POST EXPIRY': 'needs a hold to reach holdExpirationDate first (hours); run by hand',
};

// split "A (x -> y) -> B -> C (z)" on top-level " -> "
function splitTop(s) {
  const out = []; let depth = 0, cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && s.startsWith('->', i)) { out.push(cur.trim()); cur = ''; i++; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function mapToken(seg) {
  const tok = seg.split(/[\s(]/)[0].replace(/[*),]+$/, '');
  const hit = STEP_MAP.find(([re]) => re.test(tok));
  return hit ? hit[1] : null;
}

function chainOf(stepsText) {
  let text = stepsText.trim();
  // negative rows: "Run the positive chain up to and including X (Search -> ... -> Retrieve), then inject ..."
  if (/^Run the positive chain/i.test(text)) {
    const m = text.match(/\(([^()]*)\)/);
    if (!m) return { error: 'could not find the positive chain in "Steps / Endpoint Chain"' };
    text = m[1];
  }
  const names = [], bad = [];
  for (const seg of splitTop(text)) { const n = mapToken(seg); if (n) names.push(n); else bad.push(seg.split(/[\s(]/)[0]); }
  if (bad.length) return { error: 'step(s) not automatable: ' + bad.join(', ') };
  if (names[0] !== 'Search') names.unshift('Search');          // endpoint rows start at FareConfirm/Upselling
  const seen = {};
  return { chain: names.map(n => { seen[n] = (seen[n] || 0) + 1; return { step: n, as: seen[n] > 1 ? `${n}_${seen[n]}` : n }; }) };
}

function planRow(row, opts = {}) {
  const caps = row['Capabilities / Test Data'] || '';
  const fam = ((row.Scope || '').match(/Terminal Family ([A-F])/) || [])[1] || null;
  const fault = ((caps.match(/Fault class: ([^.]+)/) || [])[1] || '').trim() || null;
  const target = ((caps.match(/Injected fault targets: ([^.]+)/) || [])[1] || '').trim() || null;
  const p = { id: row.ID, title: row.Title, category: row.Category, rowType: row.RowType, version: row.Version, family: fam, fault, target,
    specRef: row.SpecReference, expected: row['Expected Result'], endpoint: (row['Steps / Endpoint Chain'] || '').split(' (')[0].slice(0, 80) };
  if (row.Version && !/V2/i.test(row.Version)) return { ...p, blocked: 'version ' + row.Version + ' (this runner is V2 only; use the V1 PowerShell harness)' };
  if (row.RowType !== 'Flow') return { ...p, blocked: 'endpoint test case (RowType ' + row.RowType + ') is not automated by CsvRun yet' };
  if (fault && NOT_AUTOMATED[fault]) return { ...p, blocked: `fault class ${fault}: ${NOT_AUTOMATED[fault]}` };
  if (fault && !FAULTS[fault]) return { ...p, blocked: `fault class ${fault} has no injector in CsvRun/plan.js FAULTS yet` };
  const stepsText = row['Steps / Endpoint Chain'] || '';
  const other = [...new Set((stepsText.match(/supplier=([A-Za-z0-9]+)/g) || []).map(x => x.split('=')[1]))].filter(s => s !== opts.supplier);
  if (other.length) return { ...p, blocked: `row targets supplier ${other.join(', ')} (supplier-only scope, CLAUDE.md rule 4)` };
  if (/deliberately wait|delay past holdExpirationDate|after expiration/i.test(stepsText)) return { ...p, blocked: NOT_AUTOMATED['POST EXPIRY'] };
  const c = chainOf(stepsText);
  if (c.error) return { ...p, blocked: c.error };
  let chain = c.chain;
  if (fault && target) {
    const ti = chain.findIndex(s => s.step === target || (target === 'FareConfirmAfterHold' && s.step === 'PnrReprice'));
    if (ti < 0) return { ...p, blocked: `fault target ${target} is not in the chain` };
    p.targetAlias = chain[ti].as;
  }
  // Family C/E: SPEC 6.3 wants a Retrieve after Void; Family F: a Retrieve after CancelAfterHold
  if (!fault && (fam === 'C' || fam === 'E') && chain[chain.length - 1].step === 'Void') chain.push({ step: 'Retrieve', as: 'Retrieve_afterVoid', allowFail: true });
  if (!fault && fam === 'F' && chain[chain.length - 1].step === 'CancelAfterHold') chain.push({ step: 'Retrieve', as: 'Retrieve_afterCancel', allowFail: true });
  const needBook = chain.some(s => BOOKING.has(s.step)), needVoid = chain.some(s => DESTRUCTIVE.has(s.step));
  if (needBook && !opts.allowBooking) return { ...p, chain, blocked: 'chain books or holds; run with --allow-booking (CLAUDE.md rule 2)' };
  if (needVoid && !opts.allowVoid) return { ...p, chain, blocked: 'chain calls Void/CancelAfterHold; run with --allow-void (CLAUDE.md rule 2)' };
  return { ...p, chain };
}

function loadRows(csvPath) {
  const { records } = csv.parseObjects(fs.readFileSync(csvPath, 'utf8').replace(/^﻿/, ''));
  return records.filter(r => r.ID);
}
// --rows: "all" | "first:N" | "ids:A,B" | "range:a-b" (1-based row numbers)
function select(rows, spec) {
  if (!spec || spec === 'all') return rows;
  const [k, v] = String(spec).split(':');
  if (k === 'first') return rows.slice(0, Number(v));
  if (k === 'ids') { const want = v.split(','); return want.map(id => rows.find(r => r.ID === id) || { ID: id, _missing: true }); }
  if (k === 'range') { const [a, b] = v.split('-').map(Number); return rows.slice(a - 1, b); }
  throw new Error('bad --rows ' + spec);
}

module.exports = { planRow, loadRows, select, chainOf, FAULTS, NOT_AUTOMATED, BOOKING, DESTRUCTIVE };
