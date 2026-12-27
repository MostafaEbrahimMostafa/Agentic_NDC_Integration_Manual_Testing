// CsvRun/reissue_bug_cases.js: "does this past bug exist on this supplier?" - one case per ADO bug of the Re-Issue bug sheets
// (Resources/Re-Issue_Feature/BugsReports/AgeanV21_BugsReprt.xlsx, OmainAirV17_BugReport.xlsx; 41 rows, titles only).
// Run with:  node reissue.js run --rows bugs --supplier AJet --selector EGY --host <url> --env ne-3 --route CAI-SAW --allow-booking --allow-void
// Every case is a symptom check taken from the bug title; the sheets carry no repro steps and SPEC section 2.16 gives no rule for most of them,
// so every check is INFERRED (source: the ADO bug accepted by the team on Aegean / OmanAir). A FAIL here means "the same symptom is present on AJet";
// whether to file is decided with the user (CLAUDE.md rule 1 / 11). One shared booking (BUGFX) goes Reshop -> Reprice -> Exchange -> Retrieve once;
// the cases read that chain; read-only probes use a second booking (A1).
const BUGS = [
  // [ado, sheet, title (from the sheet), area, severity]
  [69212, 'Aegean', 'Retrieve after Exchange: itinerary is not the one the reissue requested', 'Retrieve', 'High'],
  [69213, 'Aegean', 'Reshop: offers do not match the requested route and date', 'Reshop', 'Medium'],
  [69252, 'Aegean', 'Exchange: REISSUE_PAYMENT_FAILED due to already ticketed order item', 'Exchange', 'High'],
  [69255, 'Aegean', 'Reshop: an offer with the same fare as the booking charges more than the change penalty', 'Reshop', 'High'],
  [69257, 'Aegean', 'Retrieve after reissue: price breakdown does not reconcile', 'Retrieve', 'Medium'],
  [68772, 'Aegean', 'Reshop: empty rulesAndPenalties in response', 'Reshop', 'Low'],
  [68773, 'Aegean', 'Reshop: null baggage details in response', 'Reshop', 'Medium'],
  [68774, 'Aegean', 'Reshop: incorrect isRepriceRequired value in response', 'Reshop', 'Medium'],
  [68775, 'Aegean', 'Exchange: incorrect ticketStatus value in response', 'Exchange', 'Medium'],
  [68777, 'Aegean', 'Exchange: unexpected additional flight segment returned', 'Exchange', 'Medium'],
  [68781, 'Aegean', 'Retrieve after Exchange: incorrect passenger reference and null carrierCode', 'Retrieve', 'Medium'],
  [68784, 'Aegean', 'Exchange: missing creationDate and ticketingDate in response', 'Exchange', 'Medium'],
  [68794, 'Aegean', 'Reshop: BUSINESS_CONFLICT error when searching for alternative flights', 'Reshop', 'High'],
  [68818, 'Aegean', 'Book: request fails with invalid or expired offer error', 'Book', 'High'],
  [69060, 'Aegean', 'Eligibility: API returns 404 Not Found', 'Eligibility', 'High'],
  [69129, 'Aegean', 'Eligibility: inactive or unknown credentialsSelector returns 409 "Secured Order" instead of 400', 'Eligibility', 'Low'],
  [69131, 'Aegean', 'Reshop: lowercase airport codes return 409 "temporarily unable to retrieve brands"', 'Reshop', 'Low'],
  [69132, 'Aegean', 'Reshop: rulesAndPenalties has no exchange penalty text or amount', 'Reshop', 'Low'],
  [69134, 'Aegean', 'Reshop: modifyPrice.taxDifference equals the full new tax instead of the difference', 'Reshop', 'Medium'],
  [69136, 'Aegean', 'Retrieve: returns booking data without a valid x-api-key', 'Retrieve', 'High'],
  [69165, 'Aegean', 'Retrieve after Exchange: still lists the original segment next to the reissued one', 'Retrieve', 'High'],
  [69173, 'Aegean', 'Exchange: priceDetails does not reconcile (totalAmount includes the penalty, per-passenger amounts do not add up)', 'Exchange', 'Medium'],
  [69178, 'Aegean', 'Reshop: baseDifference / taxDifference are not new offer price minus original booking price', 'Reshop', 'Medium'],
  [69183, 'Aegean', 'Retrieve after reissue: an original ticket is still listed after the Exchange', 'Retrieve', 'High'],
  [68363, 'OmanAir', 'Eligibility: missing error response when PNR and GDS PNR are invalid', 'Eligibility', 'Medium'],
  [68540, 'OmanAir', 'Exchange: voidCapability is missing from the response', 'Exchange', 'Medium'],
  [68542, 'OmanAir', 'Exchange: creationDate and ticketingDate are missing from the response', 'Exchange', 'Medium'],
  [68543, 'OmanAir', 'Re-Issue: currency mismatch between Book and Exchange responses', 'Exchange', 'Medium'],
  [68545, 'OmanAir', 'Exchange: missing reference for a baggage key in the response', 'Exchange', 'Medium'],
  [68613, 'OmanAir', 'Reshop: incorrect error response for unsupported search criteria', 'Reshop', 'Low'],
  [68621, 'OmanAir', 'Reshop: invalid origin returns a generic error instead of empty results', 'Reshop', 'Low'],
  [68628, 'OmanAir', 'Reshop: modifyPrice baseDifference + taxDifference differs from totalPayableWithoutPenalty', 'Reshop', 'Low'],
  [68700, 'OmanAir', 'RePrice: incorrect totalTaxAmount calculation in response', 'Reprice', 'Medium'],
  [68757, 'OmanAir', 'Reshop: offers[].priceDetails differs from the V2 Search price for the same flight', 'Reshop', 'Low'],
  [68830, 'OmanAir', 'Exchange: new ticket numbers must be unique, different from the original and not null', 'Exchange', 'High'],
  [68863, 'OmanAir', 'Retrieve after reissue: time zone format', 'Retrieve', 'Low'],
  [68865, 'OmanAir', 'Reshop: offers match requested route and date, no null fields', 'Reshop', 'Medium'],
  [69240, 'OmanAir', 'Reshop: rulesAndPenalties has no exchange penalty text or amount', 'Reshop', 'Low'],
  [69241, 'OmanAir', 'Reshop: modifyPrice.taxDifference equals the full new tax instead of the difference', 'Reshop', 'Medium'],
  [69242, 'OmanAir', 'Exchange: priceDetails does not reconcile (totalAmount includes the penalty, per-passenger amounts do not add up)', 'Exchange', 'Medium'],
  [68627, 'OmanAir', 'Retrieve after reissue: voidCapability None on a reissued booking that can be voided', 'Retrieve', 'Medium'],   // last: it calls Void
];
const ROWS = BUGS.map(([ado, sheet, title, area, sev]) => ({ ID: 'BUGRT-' + ado, Title: `[ADO ${ado}, ${sheet} sheet] ${title}`, Scope: area, Category: 'Bug retest', _cat: 'Bug retest', SpecReference: '2.16 (INFERRED)',
  'Expected Result': `The symptom of ADO ${ado} ("${title}") is absent on this supplier.`, _ado: ado, _sev: sev }));

module.exports = ctx => {
  const { S, Blocked, helpers, CASES, def, B } = ctx;
  const { addDays, iso, tix, errMsg, num, legsOf } = helpers;
  const { reshop, reshopOk, reprice, exchange, retrieve, elig, rejected, never500, probe } = B;
  const SEV = Object.fromEntries(BUGS.map(b => [b[0], b[4]]));
  const sumOf = (xs, f) => xs.reduce((a, x) => a + (Number(f(x)) || 0), 0);
  const r2 = x => Math.round(x * 100) / 100;
  const eq = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.011;
  const A = (o, ...p) => p.reduce((x, k) => (x == null ? x : x[k]), o);
  const mk = (ado) => (t, id, ok, msg, o = {}) => t.ck(id, ok, msg, { src: 'INFERRED', sev: SEV[ado], ...o });
  const dateKind = s => s == null ? 'null' : /[zZ]$/.test(s) ? 'Z' : /[+-]\d\d:?\d\d$/.test(s) ? 'offset' : 'local';
  const mp = o => (o && o.modifyPrice) || {};
  const ctot = o => num(A(o, 'priceDetails', 'totalAmount'));

  async function bkRetry(t, key, spec) {          // Book sometimes answers 400 "Failed to deserialize the selected offer" (NDC-BUG-0041): retry the setup, never judge it here
    let last; for (let i = 0; i < 3; i++) { try { return await t.bk(key, spec); } catch (e) { last = e; if (!(e instanceof Blocked) || !/deserialize|Not Available|Waitlist|returned 5\d\d/i.test(e.why)) throw e; delete S.pool[key]; await new Promise(r => setTimeout(r, 20000)); } } throw last;
  }
  // the shared chain: BUGFX booking -> Retrieve -> Reshop -> Reprice -> Exchange -> Retrieve
  async function fx(t) {
    let F = S.shared.bugfx;
    if (F) { for (const h of F.hops) if (!t.hops.includes(h)) t.hops.push(h); Object.assign(t.steps, F.steps); if (!t.used.includes(F.b)) t.used.push(F.b); t.seq = Math.max(t.seq, F.seq); return F; }
    const b = await bkRetry(t, 'BUGFX', S.specs.A1);
    const pre = await retrieve(t, b, { as: 'Retrieve_before' });
    const rs = await reshopOk(t, b); const rp = await reprice(t, b, { as: 'Reprice' }); const ex = await exchange(t, b, { as: 'Exchange' });
    const post = await retrieve(t, b, { as: 'Retrieve_after' });
    F = { b, pre, rs, rp, ex, post, hops: t.hops.slice(), steps: Object.assign({}, t.steps), seq: t.seq }; S.shared.bugfx = F; return F;
  }
  const needEx = (t, F) => { if (!F.ex.ok) throw new Blocked(`the shared Exchange did not return 200 (${errMsg(F.ex).slice(0, 160)}); see BUGRT-69252`); };
  const needPost = (t, F) => { needEx(t, F); if (!F.post.ok) throw new Blocked('Retrieve after the Exchange did not return 200 (' + errMsg(F.post).slice(0, 120) + ')'); };
  const origTickets = F => Object.values(A(F.pre.doc, 'tickets') || {}).map(x => x.ticketNumber).filter(Boolean);
  const segsOf = d => Object.entries((d && d.flightSegments) || {});
  const baggageMissing = (d, offer) => { const keys = A(d, 'baggageDetails') || {}; const miss = []; for (const p of (offer && offer.passengerFareBreakdown) || []) for (const s of p.segmentDetails || []) { const k = s.baggageDetailsRefId; const v = keys[k]; if (!k || !v || v.carryOnBaggage == null || v.checkInBaggage == null) miss.push(`${k || '(none)'}`); } return [...new Set(miss)]; };
  const exchPenaltyRule = d => { const out = []; for (const [k, pc] of Object.entries((d && d.priceClasses) || {})) { const has = (pc.rulesAndPenalties || []).some(r => /exchange|reissue|change/i.test(r) && !/refund/i.test(r) && /\d+(\.\d+)?\s?(USD|EGP|EUR|AED|SAR|%)/.test(r)); out.push([k, has, (pc.rulesAndPenalties || []).length]); } return out; };
  const offerLegsBad = (resp, offers, c) => offers.filter(o => { const l = (legsOf(resp, o)[0]) || {}; return !l.from || !l.to || !l.dep || (c && (l.from !== c.o || l.to !== c.d)); });

  // ------------------------------------------------------------------ Reshop group (read-only probes on A1 and the shared reshop)
  const rulesChk = ado => def('BUGRT-' + ado, async t => { const F = await fx(t); const ck = mk(ado); const rows = exchPenaltyRule(F.rs.doc);
    if (ado === 68772) { const empty = rows.filter(r => !r[2]).map(r => r[0]); const bk = exchPenaltyRule(F.pre.doc).filter(r => !r[2]).map(r => r[0]);
      ck(t, 'rules:nonempty', !empty.length && !bk.length, `Reshop priceClasses with empty rulesAndPenalties: ${empty.join(',') || 'none'} of ${rows.length}; booked (Retrieve) fare classes with empty rules: ${bk.join(',') || 'none'}`, { step: F.rs.alias, exp: 'rulesAndPenalties non-empty for every fare class (Reshop and booked)', path: '$.priceClasses.*.rulesAndPenalties' }); }
    else ck(t, 'rules:exchangePenalty', rows.some(r => r[1]), `Reshop priceClasses carrying an exchange/reissue/change penalty text with an amount: ${rows.filter(r => r[1]).map(r => r[0]).join(',') || 'none'} of ${rows.map(r => r[0]).join(',')}`, { step: F.rs.alias, exp: 'an exchange penalty text or amount in rulesAndPenalties', path: '$.priceClasses.*.rulesAndPenalties' }); });
  [68772, 69132, 69240].forEach(rulesChk);
  def('BUGRT-68773', async t => { const F = await fx(t); const ck = mk(68773); const bad = []; F.rs.doc.offers.forEach((o, i) => baggageMissing(F.rs.doc, o).forEach(k => bad.push(`offers[${i}]:${k}`)));
    ck(t, 'bag:reshop', !bad.length, `Reshop baggage references that do not resolve to a baggageDetails entry with carry-on and check-in values: ${[...new Set(bad)].slice(0, 6).join(', ') || 'none'} (${F.rs.doc.offers.length} offers)`, { step: F.rs.alias, exp: 'every segment baggageDetailsRefId resolves to non-null carryOnBaggage / checkInBaggage', path: '$.baggageDetails' }); });
  def('BUGRT-68774', async t => { const F = await fx(t); const ck = mk(68774); const vals = F.rs.doc.offers.map(o => o.isRepriceRequired);
    ck(t, 'reprice:flag', vals.every(v => v === true), `isRepriceRequired over ${vals.length} offer(s): ${[...new Set(vals)].join(',')} (SPEC 2.16 INFERRED: every Reshop offer is true; Reprice is the next mandatory step)`, { step: F.rs.alias, exp: 'true on every offer', path: '$.offers[*].isRepriceRequired' }); });
  def('BUGRT-68794', async t => { const b = await bkRetry(t, 'A1', S.specs.A1); const ck = mk(68794); let r, tried = [];
    for (const d of [2, 3, 5, 7]) { r = await reshop(t, b, { days: d, as: 'Reshop_D' + d }); tried.push(`D+${d}:${r.status}`); if (r.status === 200 && (r.doc.offers || []).length) break; }
    ck(t, 'conflict:none', r.status === 200 && (r.doc.offers || []).length > 0, `Reshop for an alternative date: ${tried.join(', ')}${r.status === 409 ? ' | ' + errMsg(r).slice(0, 140) : ''}`, { step: r.alias, exp: '200 with offers for at least one of D+2/3/5/7 (no BUSINESS_CONFLICT)', path: '$status' }); });
  def('BUGRT-69213', async t => { const F = await fx(t); const ck = mk(69213); const q = F.b.ctx.reshopReq.searchCriteria[0]; const want = { o: q.origin, d: q.destination };
    const bad = F.rs.doc.offers.filter(o => { const l = legsOf(F.rs.doc, o)[0] || {}; return l.from !== want.o || l.to !== want.d || !String(l.dep || '').startsWith(String(q.date).slice(0, 10)); });
    ck(t, 'route:match', !bad.length, `${F.rs.doc.offers.length} offer(s) requested ${want.o}->${want.d} ${String(q.date).slice(0, 10)}; mismatching: ${bad.length}${bad.length ? ' first ' + JSON.stringify(legsOf(F.rs.doc, bad[0])[0]) : ''}`, { step: F.rs.alias, exp: 'every offer matches the requested route and date', path: '$.offers' }); });
  def('BUGRT-68865', async t => { const F = await fx(t); const ck = mk(68865); const bad = offerLegsBad(F.rs.doc, F.rs.doc.offers); const q = F.b.ctx.reshopReq.searchCriteria[0];
    ck(t, 'route:nonnull', !bad.length, `offers with a null/missing origin, destination or departure: ${bad.length} of ${F.rs.doc.offers.length}; requested ${q.origin}->${q.destination}`, { step: F.rs.alias, exp: 'route and date resolvable for every offer', path: '$.offers[*].offerJourneys' }); });
  def('BUGRT-69131', async t => { const b = await bkRetry(t, 'A1', S.specs.A1); const ck = mk(69131); const up = await reshopOk(t, b); const f = b.ctx.fixture.searchCriteria[0];
    const lo = await reshop(t, b, { origin: f.origin.toLowerCase(), dest: f.destination.toLowerCase(), days: b.rdays, as: 'Reshop_lowercase' });
    ck(t, 'lower:codes', (lo.status === 200 && (lo.doc.offers || []).length === up.doc.offers.length) || lo.status === 400, `lowercase ${f.origin.toLowerCase()}->${f.destination.toLowerCase()}: HTTP ${lo.status}, ${(lo.doc && lo.doc.offers || []).length} offer(s) vs ${up.doc.offers.length} uppercase${lo.status === 409 ? ' | ' + errMsg(lo).slice(0, 120) : ''}`, { step: lo.alias, exp: 'same offers as uppercase, or 400 (never a 409 supplier error)', path: '$status' }); });
  def('BUGRT-68621', async t => { const b = await bkRetry(t, 'A1', S.specs.A1); const ck = mk(68621); const r = await reshop(t, b, { origin: 'ZZZ', dest: b.ctx.fixture.searchCriteria[0].destination, days: S.shared.rdays != null ? S.shared.rdays : 2, as: 'Reshop_badOrigin' });
    const ok = r.status === 400 || (r.status === 200 && !(r.doc.offers || []).length);
    ck(t, 'origin:invalid', ok, `origin ZZZ: HTTP ${r.status}, ${(r.doc && r.doc.offers || []).length} offer(s)${ok ? '' : ' | ' + errMsg(r).slice(0, 140)}`, { step: r.alias, exp: '200 with empty offers, or a specific 400 (not a generic error)', path: '$status' }); });
  def('BUGRT-68613', async t => { const b = await bkRetry(t, 'A1', S.specs.A1); const ck = mk(68613); const d = addDays(b.date, 2); const f = b.ctx.fixture.searchCriteria[0];
    const r = await reshop(t, b, { criteria: [{ origin: f.origin, destination: f.destination, date: iso(d) }, { origin: f.destination, destination: f.origin, date: iso(addDays(d, 5)) }], as: 'Reshop_roundTrip' });
    const msg = errMsg(r); const generic = !/[A-Za-z]{4,}/.test(msg.replace(/^\d+\s*/, '')) || /unexpected|internal server|something went wrong/i.test(msg);
    ck(t, 'unsupported:envelope', r.status !== 500 && ((r.status === 200 && (r.doc.offers || []).length > 0) || ([400, 409].includes(r.status) && !generic)), `Reshop with two searchCriteria (return leg): HTTP ${r.status} | ${msg.slice(0, 160)}`, { step: r.alias, exp: 'offers, or a 400/409 that names the unsupported criteria (not generic, not 5xx)', path: '$status' }); });
  const diffChk = ado => def('BUGRT-' + ado, async t => { const F = await fx(t); const ck = mk(ado); needEx(t, F);
    const o0 = F.pre.doc.selectedOffer, base0 = num(A(o0, 'priceDetails', 'totalBaseAmount')), tax0 = num(A(o0, 'priceDetails', 'totalTaxAmount'));
    const sets = [['Reprice', F.rp.alias, A(F.rp.doc, 'selectedOffer')], ['Exchange', F.ex.alias, A(F.ex.doc, 'selectedOffer')], ['Reshop offers[0]', F.rs.alias, F.rs.doc.offers[0]]];
    const out = [], bad = [];
    for (const [nm, al, o] of sets) { if (!o) continue; const m = mp(o), pd = o.priceDetails || {}; const nb = num(pd.totalBaseAmount), nt = num(pd.totalTaxAmount);
      const eb = r2(nb - base0), et = r2(nt - tax0), gb = num(m.baseDifference), gt = num(m.taxDifference), wo = num(m.totalPayableWithoutPenalty);
      const zero = [gb, gt, wo].every(x => x === 0); if (nm.startsWith('Reshop') && zero) { out.push(`${nm}: modifyPrice all zero (see NDC-BUG-0032)`); continue; }
      const okB = eq(gb, eb), okT = eq(gt, et), okS = eq(gb + gt, wo);
      out.push(`${nm}: baseDiff ${gb} (new-orig ${eb}), taxDiff ${gt} (new-orig ${et}), base+tax ${r2(gb + gt)} vs totalPayableWithoutPenalty ${wo}`);
      if (ado === 69134 || ado === 69241) { if (!okT) bad.push(nm); } else if (ado === 68628) { if (!okS) bad.push(nm); } else if (!okB || !okT) bad.push(nm); }
    const exp = (ado === 69134 || ado === 69241) ? 'taxDifference = new tax - original tax' : ado === 68628 ? 'baseDifference + taxDifference = totalPayableWithoutPenalty (to the cent)' : 'baseDifference / taxDifference = new offer - original booking';
    ck(t, 'diff:' + ado, !bad.length, `original booking base ${base0} tax ${tax0}. ${out.join(' || ')}${bad.length ? ' | mismatch in: ' + bad.join(', ') : ''}`, { step: F.ex.alias, exp, path: '$.selectedOffer.modifyPrice' }); });
  [69178, 68628, 69134, 69241].forEach(diffChk);
  def('BUGRT-69255', async t => { const F = await fx(t); const ck = mk(69255); const m = mp(A(F.rp.doc, 'selectedOffer')); const eqFare = [num(m.baseDifference), num(m.taxDifference)].every(x => x === 0);
    if (!eqFare) throw new Blocked(`no equal-fare offer reachable: the Reprice of the chosen offer has baseDifference ${num(m.baseDifference)} / taxDifference ${num(m.taxDifference)} (AJet quotes only same-or-higher fares, so a same-fare offer needs the identical flight)`);
    ck(t, 'samefare:penalty', eq(num(m.totalPayable), num(m.penalty)), `equal-fare offer: totalPayable ${num(m.totalPayable)} vs penalty ${num(m.penalty)}`, { step: F.rp.alias, exp: 'totalPayable = penalty when base and tax differences are 0', path: '$.selectedOffer.modifyPrice' }); });
  def('BUGRT-68757', async t => { const F = await fx(t); const ck = mk(68757); const o = F.rs.doc.offers[0]; const l = legsOf(F.rs.doc, o)[0] || {}; const dep = String(l.dep || '');
    const seg = Object.values(F.rs.doc.flightSegments || {}).find(s => s.departureDateTime === dep) || {}; const fam = A(o, 'passengerFareBreakdown', 0, 'segmentDetails', 0, 'priceClassRefId');
    const date = dep.slice(0, 10); if (!date) throw new Blocked('Reshop offer has no departure date');
    const p = await probe(t, F.b, { origin: l.from, dest: l.to, date }); const so = ((p.rec && p.rec.json && p.rec.json.offers) || []);
    const sd = p.rec && p.rec.json || {}; const hit = so.find(x => { const sg = Object.values(sd.flightSegments || {}).find(s => s.departureDateTime === dep && s.marketingFlightNumber === seg.marketingFlightNumber); return sg && A(x, 'passengerFareBreakdown', 0, 'segmentDetails', 0, 'priceClassRefId') === fam && (legsOf(sd, x)[0] || {}).dep === dep; });
    if (!hit) throw new Blocked(`the same flight (${seg.marketingCarrierCode}${seg.marketingFlightNumber} ${dep}, fare ${fam}) is not in a plain V2 Search of ${l.from}-${l.to} ${date} (${so.length} offers)`);
    ck(t, 'price:search', eq(ctot(o), ctot(hit)), `same flight ${seg.marketingCarrierCode}${seg.marketingFlightNumber} ${dep} fare ${fam}: Reshop priceDetails.totalAmount ${ctot(o)} vs V2 Search ${ctot(hit)}`, { step: F.rs.alias, exp: 'Reshop offer price equals the V2 Search price of the same flight and fare', path: '$.offers[0].priceDetails.totalAmount' }); });
  // ------------------------------------------------------------------ Reprice
  def('BUGRT-68700', async t => { const F = await fx(t); const ck = mk(68700); needEx(t, F); const o = A(F.rp.doc, 'selectedOffer') || {}; const pd = o.priceDetails || {};
    const a = num(pd.totalTaxAmount), b2 = r2(sumOf(pd.taxesAndFees || [], x => num(x.amount))), c = r2(sumOf(o.passengerFareBreakdown || [], p => num(p.paxTotalTaxAmount))), d2 = r2(sumOf(o.passengerFareBreakdown || [], p => sumOf(p.taxesAndFees || [], x => num(x.amount))));
    ck(t, 'tax:reprice', eq(a, b2) && eq(a, c) && eq(c, d2), `Reprice totalTaxAmount ${a}; sum(priceDetails.taxesAndFees) ${b2}; sum(paxTotalTaxAmount) ${c}; sum(pax taxesAndFees) ${d2}`, { step: F.rp.alias, exp: 'totalTaxAmount equals the sum of its tax lines and of the passenger tax amounts', path: '$.selectedOffer.priceDetails.totalTaxAmount' }); });
  // ------------------------------------------------------------------ Exchange
  def('BUGRT-69252', async t => { const F = await fx(t); const ck = mk(69252); ck(t, 'exch:200', F.ex.ok, `Exchange of a fresh Reshop -> Reprice offer: HTTP ${F.ex.status}${F.ex.ok ? '' : ' | ' + errMsg(F.ex).slice(0, 200)}`, { step: F.ex.alias, exp: '200 (no REISSUE_PAYMENT_FAILED for an already ticketed order item)', path: '$status' }); });
  def('BUGRT-68775', async t => { const F = await fx(t); needPost(t, F); const ck = mk(68775); const a = tix(F.ex.doc), c = tix(F.post.doc);
    ck(t, 'ticket:status', a.length > 0 && a.every(x => x.st) && JSON.stringify(a.map(x => x.no + ':' + x.st).sort()) === JSON.stringify(c.map(x => x.no + ':' + x.st).sort()), `Exchange tickets ${a.map(x => x.no + ':' + x.st).join(',')} vs Retrieve after ${c.map(x => x.no + ':' + x.st).join(',')} (SPEC 2.16: exact ticketStatus values UNKNOWN; compared Exchange to Retrieve)`, { step: F.ex.alias, exp: 'ticketStatus present and the same as Retrieve for the same ticket', path: '$.tickets.*.ticketStatus' }); });
  def('BUGRT-68777', async t => { const F = await fx(t); needEx(t, F); const ck = mk(68777); const d = F.ex.doc; const inJ = new Set(Object.values(d.journeys || {}).flatMap(j => j.segmentRefIds || []));
    const inO = new Set(((A(d, 'selectedOffer', 'passengerFareBreakdown') || []).flatMap(p => (p.segmentDetails || []).map(s => s.segmentRefId)))); const all = Object.keys(d.flightSegments || {}); const extra = all.filter(k => !inJ.has(k) || (inO.size && !inO.has(k)));
    ck(t, 'seg:extra', !extra.length && all.length === inJ.size, `Exchange flightSegments ${all.length}; in journeys ${inJ.size}; in selectedOffer ${inO.size}; extra/unreferenced: ${extra.join(',') || 'none'}`, { step: F.ex.alias, exp: 'only the segments of the reissued itinerary', path: '$.flightSegments' }); });
  const datesChk = ado => def('BUGRT-' + ado, async t => { const F = await fx(t); needEx(t, F); const ck = mk(ado); const d = F.ex.doc, p = F.pre.doc; const want = ['creationDate', 'ticketingDate'];
    const have = want.filter(k => d[k] != null && d[k] !== ''); const preHave = want.filter(k => p[k] != null && p[k] !== '');
    ck(t, 'dates:exchange', have.length === want.length, `Exchange has ${have.join(',') || 'none'} of ${want.join(' + ')}; the Retrieve before the Exchange has ${preHave.join(',') || 'none'}`, { step: F.ex.alias, exp: 'creationDate and ticketingDate present in the Exchange response', path: '$.creationDate / $.ticketingDate' }); });
  [68784, 68542].forEach(datesChk);
  def('BUGRT-69173', async t => { const F = await fx(t); needEx(t, F); const ck = mk(69173); const o = A(F.ex.doc, 'selectedOffer') || {}, m = mp(o);
    const a = ctot(o), s1 = r2(sumOf(o.passengerFareBreakdown || [], p => num(p.paxTotalAmount))), s2 = r2(sumOf(m.passengerFareBreakdown || [], p => num(p.paxTotalAmount))), tp = num(m.totalPayable), twp = num(m.totalPayableWithoutPenalty), pen = num(m.penalty);
    const probs = []; if (!eq(a, s1)) probs.push(`priceDetails.totalAmount ${a} != sum(pax paxTotalAmount) ${s1}`); if (!eq(tp, s2)) probs.push(`modifyPrice.totalPayable ${tp} != sum(modifyPrice pax amounts) ${s2}`); if (!eq(tp, twp + pen)) probs.push(`totalPayable ${tp} != withoutPenalty ${twp} + penalty ${pen}`);
    ck(t, 'price:reconcile', !probs.length, probs.join('; ') || `totals reconcile (${a}, ${tp})`, { step: F.ex.alias, exp: 'priceDetails and modifyPrice totals equal the sum of the passenger amounts; totalPayable = withoutPenalty + penalty', path: '$.selectedOffer.priceDetails' }); });
  def('BUGRT-69242', CASES['BUGRT-69173']);
  def('BUGRT-68540', async t => { const F = await fx(t); needEx(t, F); const ck = mk(68540); const v = F.ex.doc.voidCapability;
    ck(t, 'void:cap', v !== undefined && v !== null, `Exchange voidCapability: ${v === undefined ? '(absent)' : JSON.stringify(v)}; Retrieve after the Exchange: ${JSON.stringify(F.post.doc && F.post.doc.voidCapability)}`, { step: F.ex.alias, exp: 'voidCapability present in the Exchange response', path: '$.voidCapability' }); });
  def('BUGRT-68543', async t => { const F = await fx(t); needEx(t, F); const ck = mk(68543); const cur = o => [...new Set([A(o, 'priceDetails', 'totalAmount', 'currency'), A(o, 'modifyPrice', 'totalPayable', 'currency'), A(o, 'priceDetails', 'totalBaseAmount', 'currency')].filter(Boolean))];
    const b = cur(F.pre.doc.selectedOffer), e = cur(F.ex.doc.selectedOffer);
    ck(t, 'currency:same', b.length === 1 && e.length === 1 && b[0] === e[0], `Book/Retrieve currency ${b.join('/') || 'none'} vs Exchange currency ${e.join('/') || 'none'} (selector ${S.cfg.selector})`, { step: F.ex.alias, exp: 'the same currency in Book and Exchange', path: '$.selectedOffer.priceDetails.totalAmount.currency' }); });
  def('BUGRT-68545', async t => { const F = await fx(t); needEx(t, F); const ck = mk(68545); const miss = baggageMissing(F.ex.doc, F.ex.doc.selectedOffer);
    ck(t, 'bag:exchange', !miss.length, `Exchange selectedOffer baggage references without a baggageDetails entry: ${miss.join(', ') || 'none'}; baggageDetails keys ${Object.keys(F.ex.doc.baggageDetails || {}).join(',') || 'none'}`, { step: F.ex.alias, exp: 'every baggageDetailsRefId resolves in baggageDetails', path: '$.baggageDetails' }); });
  def('BUGRT-68830', async t => { const F = await fx(t); needEx(t, F); const ck = mk(68830); const nw = tix(F.ex.doc).map(x => x.no), old = origTickets(F);
    ck(t, 'ticket:new', nw.length > 0 && nw.every(Boolean) && nw.every(n => !old.includes(n)) && new Set(nw).size === nw.length, `new ticket numbers ${nw.join(',') || 'none'}; original ${old.join(',') || 'none'}`, { step: F.ex.alias, exp: 'new, unique, non-null ticket numbers different from the original', path: '$.tickets.*.ticketNumber' }); });
  // ------------------------------------------------------------------ Retrieve after the Exchange
  def('BUGRT-69212', async t => { const F = await fx(t); needPost(t, F); const ck = mk(69212); const want = Object.values(F.ex.doc.flightSegments || {}).map(s => s.departureDateTime).sort(); const got = segsOf(F.post.doc).map(([, s]) => s.departureDateTime).sort();
    ck(t, 'itin:requested', JSON.stringify(want) === JSON.stringify(got) && got.length > 0, `Exchange itinerary ${want.join(',')}; Retrieve after ${got.join(',')}; original booking ${segsOf(F.pre.doc).map(([, s]) => s.departureDateTime).join(',')}`, { step: F.post.alias, exp: 'Retrieve shows exactly the reissued itinerary', path: '$.flightSegments' }); });
  def('BUGRT-69165', async t => { const F = await fx(t); needPost(t, F); const ck = mk(69165); const orig = segsOf(F.pre.doc).map(([, s]) => s.departureDateTime), now = segsOf(F.post.doc).map(([, s]) => s.departureDateTime), newer = Object.values(F.ex.doc.flightSegments || {}).map(s => s.departureDateTime);
    const still = orig.filter(x => !newer.includes(x) && now.includes(x));
    ck(t, 'seg:original', !still.length && now.length === newer.length, `Retrieve after lists ${now.length} segment(s) (${now.join(',')}); reissued itinerary has ${newer.length}; original departure(s) still listed: ${still.join(',') || 'none'}`, { step: F.post.alias, exp: 'the original segment is not listed next to the reissued one', path: '$.flightSegments' }); });
  def('BUGRT-69183', async t => { const F = await fx(t); needPost(t, F); const ck = mk(69183); const old = origTickets(F), cur = tix(F.post.doc); const stillOld = cur.filter(x => old.includes(x.no) && !/exchang|void|cancel|refund/i.test(x.st || ''));
    ck(t, 'ticket:original', !stillOld.length, `original ticket(s) ${old.join(',')}; Retrieve after lists ${cur.map(x => x.no + ':' + x.st).join(',')}; original still active: ${stillOld.map(x => x.no + ':' + x.st).join(',') || 'none'}`, { step: F.post.alias, exp: 'the original ticket is no longer listed as active after the Exchange', path: '$.tickets' }); });
  def('BUGRT-69257', async t => { const F = await fx(t); needPost(t, F); const ck = mk(69257); const o = F.post.doc.selectedOffer || {}, pd = o.priceDetails || {}; const tot = num(pd.totalAmount), s1 = r2(sumOf(o.passengerFareBreakdown || [], p => num(p.paxTotalAmount))), bt = r2(num(pd.totalBaseAmount) + num(pd.totalTaxAmount)), anc = (num(A(pd, 'totalAncillariesAmount')) || 0) + (num(A(pd, 'totalSelectedBundlesAmount')) || 0) + (num(A(pd, 'totalSelectedSeatsAmount')) || 0);
    const probs = []; if (!eq(tot, s1)) probs.push(`totalAmount ${tot} != sum(pax) ${s1}`); if (!eq(tot, bt) && !eq(tot, bt + anc)) probs.push(`totalAmount ${tot} != base ${num(pd.totalBaseAmount)} + tax ${num(pd.totalTaxAmount)}`);
    ck(t, 'ret:reconcile', !probs.length, probs.join('; ') || `Retrieve after: totals reconcile (${tot})`, { step: F.post.alias, exp: 'Retrieve price breakdown reconciles after the reissue', path: '$.selectedOffer.priceDetails' }); });
  def('BUGRT-68781', async t => { const F = await fx(t); needPost(t, F); const ck = mk(68781); const pax = Object.keys(F.post.doc.passengersList || {}), tk = Object.entries(F.post.doc.tickets || {});
    const badRef = tk.filter(([k]) => !pax.includes(k)).map(([k]) => k), nullCar = tk.filter(([, v]) => !v.carrierCode).map(([k]) => k);
    ck(t, 'ret:paxref', tk.length > 0 && !badRef.length && !nullCar.length, `tickets ${tk.length}; ticket keys not in passengersList: ${badRef.join(',') || 'none'}; tickets with null carrierCode: ${nullCar.join(',') || 'none'}`, { step: F.post.alias, exp: 'ticket passenger reference resolves in passengersList and carrierCode is set', path: '$.tickets' }); });
  def('BUGRT-68863', async t => { const F = await fx(t); needPost(t, F); const ck = mk(68863); const k = { before: dateKind(F.pre.doc.creationDate), exchange: dateKind(F.ex.doc.creationDate), after: dateKind(F.post.doc.creationDate) };
    ck(t, 'tz:format', new Set(Object.values(k)).size === 1 && k.after !== 'null', `creationDate: before "${F.pre.doc.creationDate}" (${k.before}), Exchange "${F.ex.doc.creationDate}" (${k.exchange}), Retrieve after "${F.post.doc.creationDate}" (${k.after})`, { step: F.post.alias, exp: 'one consistent time-zone format across Book/Retrieve, Exchange and Retrieve after', path: '$.creationDate' }); });
  def('BUGRT-69136', async t => { const F = await fx(t); const ck = mk(69136); const r = await retrieve(t, F.b, { as: 'Retrieve_noKey', headers: { 'x-api-key': null } }); const biz = !!(r.doc && (r.doc.pnr || r.doc.bookingStatus || r.doc.tickets));
    ck(t, 'sec:nokey', r.status === 401 && !biz, `Retrieve without x-api-key: HTTP ${r.status}, booking data in body: ${biz}`, { step: r.alias, exp: '401 and no booking data', path: '$status' }); });
  // ------------------------------------------------------------------ Book / Eligibility
  def('BUGRT-68818', async t => { const ck = mk(68818); let b = null, why = null; try { b = await t.bk('BUGBOOK:' + Date.now(), S.specs.A1); } catch (e) { if (e instanceof Blocked) why = e.why; else throw e; }
    if (b) { ck(t, 'book:ok', true, `Book (V2, ADT:1) succeeded: pnr present ${!!(b.ctx.booking && b.ctx.booking.pnr)}`, { step: 'Setup_Book', exp: '200 booking' }); return; }
    if (/invalid|expired|deserialize/i.test(why)) { ck(t, 'book:ok', false, `Book failed: ${why.slice(0, 220)}`, { step: 'Setup_Book', exp: '200 booking, no invalid/expired offer error' }); return; } throw new Blocked(why); });
  def('BUGRT-69060', async t => { const b = await bkRetry(t, 'A1', S.specs.A1); const ck = mk(69060); const r = await elig(t, b); ck(t, 'elig:route', r.status === 200, `Eligibility HTTP ${r.status}${r.status === 200 ? '' : ' | ' + errMsg(r).slice(0, 120)}`, { step: r.alias, exp: '200 (route exists)', path: '$status' }); });
  def('BUGRT-69129', async t => { const b = await bkRetry(t, 'A1', S.specs.A1); const ck = mk(69129); const out = [];
    for (const sel of ['UAE', 'KSA', 'USA']) { const r = await elig(t, b, { as: 'Eligibility_' + sel, override: { credentialsSelector: sel } }); out.push(`${sel}:${r.status}`); ck(t, 'sel:' + sel, r.status === 400, `selector ${sel}: HTTP ${r.status}${r.status === 400 ? '' : ' | ' + errMsg(r).slice(0, 120)}`, { step: r.alias, exp: '400 (credentials do not exist or are not active)', path: '$status' }); } });
  def('BUGRT-68363', async t => { const b = await bkRetry(t, 'A1', S.specs.A1); const ck = mk(68363); const r = await elig(t, b, { as: 'Eligibility_badIds', override: { pnr: 'ZZZZZZ', gdsPNR: 'ZZZZZZ', bookingToken: 'ZZZZZZ&invalid' } }); const msg = errMsg(r);
    ck(t, 'elig:invalid', [400, 409].includes(r.status) && /[A-Za-z]{5,}/.test(msg.replace(/^\d+\s*/, '')) && !(r.doc && r.doc.isChangeable !== undefined), `Eligibility with invalid pnr/gdsPNR/bookingToken: HTTP ${r.status} | ${msg.slice(0, 180)}`, { step: r.alias, exp: '400/409 with an error message, no eligibility answer', path: '$status' }); });
  // ------------------------------------------------------------------ last: Void
  def('BUGRT-68627', async t => { const F = await fx(t); needPost(t, F); const ck = mk(68627); if (!S.cfg.allowVoid) throw new Blocked('Void not authorised for this run (no --allow-void)', 'auth');
    const cap = F.post.doc.voidCapability; const v = await t.call(F.b, 'Void', { as: 'Void_check' }); if (v.status === 200) F.b.voided = true;
    ck(t, 'void:cap', !(cap === 'None' && v.status === 200), `Retrieve after the Exchange voidCapability "${cap}"; a Void of the reissued booking answered HTTP ${v.status}${v.status === 200 ? '' : ' | ' + errMsg(v).slice(0, 140)}`, { step: v.alias, exp: 'voidCapability is not "None" when the reissued booking can be voided (here: if Void answers 200 the capability must not be None)', path: '$.voidCapability' }); });
};
module.exports.ROWS = ROWS;
module.exports.BUGS = BUGS;
