// CsvRun/reissue_creative_cases.js: automation for TestCases/Reissue/Creative_TestCases/Reissue_Creative_TestCases.csv (28 rows, --rows creative).
// Loaded by reissue_cases.js, which hands over its building blocks (B.hx comes from reissue_security_cases.js).
// Almost every expectation here is INFERRED (the CSV Notes say so), so a FAIL is a question for the user, not a SPEC defect.
// No check below carries a SPEC quote. Passenger names and documents are compared in memory only and never written into notes.
module.exports = ctx => {
  const { S, Blocked, helpers, SPECS, NA, def, AJ, B } = ctx;
  // REISSUE_SKIP=ID,ID (env): rows the user asked to skip in this run; logged as BLOCKED with the reason, never silently dropped.
  for (const id of String(process.env.REISSUE_SKIP || '').split(',').map(s => s.trim()).filter(Boolean)) NA[id] = 'Skipped on the user\'s instruction (2026-12-01): the case waits 30 minutes on purpose. Not run, no verdict.';
  const { num, eq2, addDays, iso, tix, errMsg, familyOf, legsOf } = helpers;
  const { reshop, reshopOk, reprice, exchange, retrieve, elig, snap, snapOf, sameSnap, rejected, never500, pickRids, probe, HOME, hx } = B;

  Object.assign(SPECS, {
    C_A1: { pax: 'ADT:1' }, C_MIN: { pax: 'ADT:1', offer: { price: 'min' } }, C_PAX: { pax: 'ADT:1,CHD:1' },
    C_RT: { pax: 'ADT:1', rt: 7 },                                                 // round trip, return 7 days after the outbound
    C_DIR: { pax: 'ADT:1', offer: { direct: true } },
    C_CONN: { pax: 'ADT:1', route: AJ ? 'CAI-CDG' : 'CAI-SKG', offer: { connecting: true } },
    C_INF2: { pax: 'ADT:2,INF:1', infantParents: { Pax3: 'Pax2' } },              // infant on the SECOND adult
    C_SOON: { pax: 'ADT:1', offsets: [0, 1] },                                     // departs within about 24 h
  });

  // ------------------------------------------------------------ helpers
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const MORE = /more expensive|current ticket|not higher than the fare/i;   // AJet same-or-higher-fare rule: Reshop 409 "No offer is more expensive than the current ticket", Reprice 409 "The new fare is not higher than the fare of the current ticket"
  const NOVOID = /operation type|not supported|action not/i;
  const segs = d => Object.values((d || {}).flightSegments || {});
  const sk = s => `${s.origin}-${s.destination} ${s.marketingCarrierCode || ''}${s.marketingFlightNumber || ''} ${s.departureDateTime}`;
  const jrn = d => Object.values((d || {}).journeys || {}).map(j => ({ o: j.origin, d: j.destination, stops: j.numberOfStops, segs: (j.segmentRefIds || []).map(id => ((d.flightSegments || {})[id]) || {}) }));
  const flightsOf = (resp, o) => (o.offerJourneys || []).flatMap(k => (((resp.journeys || {})[k] || {}).segmentRefIds || []).map(id => (resp.flightSegments || {})[id] || {})).map(sk);
  const segCount = (resp, o) => (legsOf(resp, o)[0] || {}).segs;
  const bagOf = (resp, o) => [...new Set(((o || {}).passengerFareBreakdown || []).flatMap(p => (p.segmentDetails || []).map(s => { const x = ((resp || {}).baggageDetails || {})[s.baggageDetailsRefId] || {}; return x.checkInBaggage || s.baggageDetailsRefId; })).filter(Boolean))];
  const pxOf = d => Object.entries((d || {}).passengersList || {}).map(([k, p]) => ({ k, type: p.passengerTypeCode, title: p.title, name: p.name, birthDate: p.birthDate, gender: p.gender, nationality: p.nationality,
    doc: p.travelDocument ? { n: p.travelDocument.documentNumber, t: p.travelDocument.documentType, x: p.travelDocument.expirationDate, nat: p.travelDocument.nationality } : null, parent: p.parentPaxRefId || p.ParentPaxRefId || null }));
  const em = r => errMsg({ status: r.status, doc: r.doc || r.json, text: r.text });
  const day = x => String(x || '').slice(0, 10);
  // Reshop over explicit dates until one returns offers
  async function reshopDates(t, b, mk, dates, as) { let last;
    for (const dt of dates) { const r = await reshop(t, b, { ...mk(dt), as }); last = r; if (r.status === 200 && (r.doc.offers || []).length) return { r, dt }; t.note(`${as} ${dt}: ${em(r).slice(0, 120)}`); }
    return { r: last, dt: null }; }
  // Reshop -> Reprice -> Exchange for a row that needs a completed reissue as its starting point
  async function xchg(t, b, o = {}) {
    const rs = o.rs || await reshopOk(t, b, o.reshop || {});
    const rp = await reprice(t, b, { as: o.rpAs }); if (rp.status !== 200) throw new Blocked('Reprice answered ' + em(rp).slice(0, 160));
    const ex = await exchange(t, b, { as: o.exAs }); if (ex.status !== 200) throw new Blocked('Exchange answered ' + em(ex).slice(0, 160) + ' (the row needs a completed reissue)');
    return { rs, rp, ex }; }
  const full = async (t, b, as) => { const r = await retrieve(t, b, { as }); const d = r.doc || {}; return { s: snapOf(r), price: num(((d.selectedOffer || {}).priceDetails || {}).totalAmount) }; };

  // ------------------------------------------------------------ A. trip shape
  def('TC-RESHOP-BIZ-16', async t => {
    const b = await t.own('C_RT'); const base = b.base; const J = jrn(base); const out = J.find(j => j.o === HOME.o), ret = J.find(j => j.o === HOME.d);
    if (!out || !ret) throw new Blocked(`setup booking is not a round trip (journeys: ${J.map(j => j.o + '-' + j.d).join(', ')})`);
    const retDay = day(ret.segs[0].departureDateTime);
    const { r, dt } = await reshopDates(t, b, d => ({ criteria: [{ origin: HOME.d, destination: HOME.o, date: iso(d) }], date: d }), [3, 4, 5, 6, 8].map(n => addDays(retDay, n)), 'Reshop_returnLeg');
    never500(t, 'rt:no5xx', r, 'Reshop of the return leg');
    if (!dt) { if (MORE.test(em(r))) throw new Blocked('every Reshop date answered the same-or-higher-fare rule (' + em(r).slice(0, 90) + '), so the leg rule was not reached');
      t.ck('rt:handled', [400, 409].includes(r.status), `Reshop of the return leg only: ${em(r).slice(0, 160)}`, { step: r.alias, exp: '200 with offers for the return leg, or a clean 400/409' }); return; }
    const offs = r.doc.offers; const bad = offs.filter(o => { const L = legsOf(r.doc, o); return L.length !== 1 || L[0].from !== HOME.d || L[0].to !== HOME.o; });
    t.ck('rt:returnOnly', !bad.length, `${offs.length} offer(s) on ${dt}; ${bad.length} not a single ${HOME.d}->${HOME.o} leg${bad.length ? ': first ' + JSON.stringify(legsOf(r.doc, bad[0])) : ''}`, { step: r.alias, exp: `offers for ${HOME.d}->${HOME.o} on ${dt} only`, path: '$.offers' });
    const rp = await reprice(t, b); if (rp.status !== 200 && MORE.test(em(rp))) throw new Blocked('Reprice answered the same-or-higher-fare rule (' + em(rp).slice(0, 100) + '), so the leg rule was not reached');
    if (rp.status !== 200) { t.ck('rt:reprice', false, 'Reprice ' + em(rp).slice(0, 160), { step: rp.alias, exp: '200' }); return; }
    const ex = await exchange(t, b); never500(t, 'rt:exNo5xx', ex, 'Exchange');
    if (ex.status !== 200) { const af = await retrieve(t, b, { as: 'Retrieve_after' });
      t.ck('rt:exchange', [400, 409].includes(ex.status), `Exchange: ${em(ex).slice(0, 160)} (a clean rejection is allowed by the row)`, { step: ex.alias, exp: '200, or a clean 400/409' });
      t.ck('rt:unchangedOnReject', JSON.stringify(segs(af.doc).map(sk).sort()) === JSON.stringify(segs(base).map(sk).sort()), 'itinerary unchanged after the rejected Exchange', { step: af.alias, exp: 'unchanged' }); return; }
    const af = await retrieve(t, b, { as: 'Retrieve_after' }); const J2 = jrn(af.doc); const out2 = J2.find(j => j.o === HOME.o), ret2 = J2.find(j => j.o === HOME.d);
    t.ck('rt:outboundKept', !!out2 && JSON.stringify(out2.segs.map(sk)) === JSON.stringify(out.segs.map(sk)), `outbound before ${out.segs.map(sk).join(' + ')}; after ${out2 ? out2.segs.map(sk).join(' + ') : 'MISSING'}`, { step: af.alias, exp: 'outbound journey unchanged', path: '$.journeys', sev: 'High' });
    const nd = ret2 ? day((ret2.segs[0] || {}).departureDateTime) : null;
    t.ck('rt:returnMoved', nd === dt && (ex.doc || {}).pnr === b.ctx.booking.pnr, `return journey after Exchange departs ${nd || 'MISSING'} (requested ${dt}); same pnr ${(ex.doc || {}).pnr === b.ctx.booking.pnr}`, { step: af.alias, exp: 'return leg on ' + dt + ', same pnr', path: '$.journeys' });
    const mp = (rp.doc.selectedOffer || {}).modifyPrice; t.note('Reprice modifyPrice: ' + (mp ? JSON.stringify({ base: num(mp.baseDifference), tax: num(mp.taxDifference), penalty: num(mp.penalty), total: num(mp.totalPayable) }) : 'none'));
  });

  def('TC-RESHOP-NEG-18', async t => {
    const b = await t.own('C_RT'); const ret = jrn(b.base).find(j => j.o === HOME.d); if (!ret) throw new Blocked('setup booking is not a round trip');
    const retDay = day(ret.segs[0].departureDateTime); const before = await snap(t, b, 'Retrieve_before');
    const { r, dt } = await reshopDates(t, b, d => ({ criteria: [{ origin: HOME.o, destination: HOME.d, date: iso(d) }], date: d }), [8, 9, 10, 12].map(n => addDays(retDay, n)), 'Reshop_outboundAfterReturn');
    const all = [r]; let last = r, stage = 'Reshop';
    if (dt) { const rp = await reprice(t, b); all.push(rp); last = rp; stage = 'Reprice'; if (rp.status === 200) { const ex = await exchange(t, b); all.push(ex); last = ex; stage = 'Exchange'; } }
    for (const x of all) never500(t, 'order:no5xx:' + x.alias, x, x.alias);
    const exOk = all.some(x => /^Exchange/.test(x.alias) && x.status === 200);
    if (!exOk && MORE.test(em(last))) throw new Blocked(`${stage} answered only the same-or-higher-fare rule (${em(last).slice(0, 90)}), so the journey-order rule was not reached`);
    t.ck('order:rejected', !exOk && [400, 409].includes(last.status), `outbound moved after the return (${dt || 'return +8..12 days'}): stopped at ${stage} with ${em(last).slice(0, 160)}`, { step: last.alias, exp: 'rejected at Reshop, Reprice or Exchange with 400/409; no Exchange 200', sev: 'High' });
    if (!exOk) t.note('the rejection message mentions the date order: ' + /order|before|after|sequence|chronolog|return/i.test(em(last)));
    const af = await snap(t, b, 'Retrieve_after'); t.ck('order:unchanged', exOk || sameSnap(before, af), `booking unchanged: ${sameSnap(before, af)}`, { step: 'Retrieve_after', exp: 'unchanged unless an Exchange answered 200' });
  });

  def('TC-RESHOP-POS-11', async t => {
    const go = async (key, want, cands, label) => {
      const b = await t.own(key, { suffix: label }); const bSeg = segs(b.base).map(sk);
      for (const c of cands(b)) { const r = await reshop(t, b, { origin: c.o, dest: c.d, date: c.date, as: 'Reshop_' + label }); const offs = (r.status === 200 && r.doc.offers) || [];
        const i = offs.findIndex(o => want === 'direct' ? segCount(r.doc, o) === 1 : segCount(r.doc, o) >= 2);
        if (i < 0) { t.note(`${label} Reshop ${c.o}-${c.d} ${c.date}: ${r.status === 200 ? offs.length + ' offer(s), none ' + want : em(r).slice(0, 110)}`); continue; }
        pickRids(b, r, i); const rp = await reprice(t, b, { as: 'Reprice_' + label }); if (rp.status !== 200) { t.note(label + ' Reprice ' + em(rp).slice(0, 120)); continue; }
        const ex = await exchange(t, b, { as: 'Exchange_' + label }); const rt = await retrieve(t, b, { as: 'Retrieve_after_' + label }); return { b, ex, rt, bSeg, want }; }
      return null; };
    const far = AJ ? ['CDG', 'DXB'] : ['SKG', 'JTR'];
    const toConn = await go('C_DIR', 'connecting', b => far.flatMap(d => [3, 5, 7].map(n => ({ o: HOME.o, d, date: addDays(b.date, n) }))), 'direct_to_connection');
    const toDir = await go('C_CONN', 'direct', b => [(b.spec.route || '').split('-')[1], HOME.d].filter(Boolean).flatMap(d => [3, 5, 7].map(n => ({ o: HOME.o, d, date: addDays(b.date, n) }))), 'connection_to_direct');
    for (const x of [toConn, toDir].filter(Boolean)) { const s2 = segs(x.rt.doc); const J = jrn(x.rt.doc); const lab = x.want; const samePnr = (x.ex.doc || {}).pnr === x.b.ctx.booking.pnr;
      t.ck('shape:' + lab + ':exchange', x.ex.status === 200 && samePnr, `Exchange to a ${lab} itinerary: ${x.ex.status === 200 ? 'HTTP 200, same pnr ' + samePnr : em(x.ex).slice(0, 140)}`, { step: x.ex.alias, exp: '200 with the same pnr' });
      if (x.ex.status !== 200) continue;
      const okN = lab === 'direct' ? s2.length === 1 : s2.length >= 2; const left = x.bSeg.filter(k => s2.map(sk).includes(k));
      t.ck('shape:' + lab + ':segments', okN && !left.length, `Retrieve shows ${s2.length} segment(s); old segments left: ${left.length}`, { step: x.rt.alias, exp: (lab === 'direct' ? '1 segment' : '2+ segments') + ', none of the old ones', path: '$.flightSegments' });
      const stopsOk = J.every(j => j.stops == null || j.stops === j.segs.length - 1); t.ck('shape:' + lab + ':stops', stopsOk, `numberOfStops = segments - 1 on every journey: ${stopsOk} (${J.map(j => j.stops + '/' + j.segs.length).join(', ')})`, { step: x.rt.alias, exp: 'numberOfStops = segment count - 1', path: '$.journeys' });
      t.ck('shape:' + lab + ':tickets', tix(x.rt.doc).length === x.b.types.length, `tickets ${tix(x.rt.doc).length} for ${x.b.types.length} passenger(s)`, { step: x.rt.alias, exp: 'one ticket per passenger' }); }
    const miss = [!toConn && 'direct -> connection', !toDir && 'connection -> direct'].filter(Boolean);
    if (miss.length) throw new Blocked('no Reshop offer of the needed shape could be exchanged for: ' + miss.join(', ') + ' (see notes)');
  });

  def('TC-RESHOP-POS-12', async t => {
    const b = await t.own('C_A1'); const s0 = segs(b.base)[0] || {}; const d0 = day(s0.departureDateTime);
    const r = await reshop(t, b, { date: d0, as: 'Reshop_sameDay' }); const offs = (r.status === 200 && r.doc.offers) || [];
    const i = offs.findIndex(o => { const L = legsOf(r.doc, o)[0] || {}; return day(L.dep) === d0 && L.dep !== s0.departureDateTime; });
    if (i < 0) { const p = await probe(t, b, { origin: HOME.o, dest: HOME.d, date: d0 }); const sj = (p.rec && p.rec.json) || {}; const deps = [...new Set((sj.offers || []).map(o => (legsOf(sj, o)[0] || {}).dep))];
      if (deps.length <= 1) throw new Blocked(`only one flight on ${d0} (V2 Search departures: ${deps.join(', ') || 'none'})`);
      if (r.status !== 200 && MORE.test(em(r))) throw new Blocked(`V2 Search has ${deps.length} departures on ${d0} but Reshop answered the same-or-higher-fare rule: ${em(r).slice(0, 100)}`);
      t.ck('sameDay:offer', false, `Reshop ${d0}: ${r.status === 200 ? offs.length + ' offer(s), none for another flight that day' : em(r).slice(0, 120)}; V2 Search departures ${deps.join(', ')}`, { step: r.alias, exp: 'an offer for the other flight of the day' }); return; }
    const newDep = (legsOf(r.doc, offs[i])[0] || {}).dep;
    t.ck('sameDay:offer', true, `Reshop ${d0}: offer #${i} departs ${newDep} (booked ${s0.departureDateTime})`, { step: r.alias, exp: 'an offer for another flight that day' });
    pickRids(b, r, i); const rp = await reprice(t, b); if (rp.status !== 200) throw new Blocked('Reprice answered ' + em(rp).slice(0, 140));
    const ex = await exchange(t, b); const samePnr = (ex.doc || {}).pnr === b.ctx.booking.pnr;
    t.ck('sameDay:exchange', ex.status === 200 && samePnr && tix(ex.doc).length > 0, `Exchange: ${ex.status === 200 ? 'HTTP 200, same pnr ' + samePnr + ', ' + tix(ex.doc).length + ' ticket(s)' : em(ex).slice(0, 140)}`, { step: ex.alias, exp: '200, same pnr, new tickets' });
    if (ex.status !== 200) return; const rt = await retrieve(t, b, { as: 'Retrieve_after' }); const s1 = segs(rt.doc)[0] || {};
    t.ck('sameDay:retrieve', s1.departureDateTime === newDep, `Retrieve departs ${s1.departureDateTime} flight ${s1.marketingCarrierCode}${s1.marketingFlightNumber} (expected ${newDep})`, { step: rt.alias, exp: 'the new flight on the same date', path: '$.flightSegments' });
  });

  def('TC-RESHOP-VAL-15', async t => {
    const b = await t.bk('C_A1'); const city = 'LON', LON = ['LHR', 'LGW', 'STN', 'LTN', 'LCY', 'SEN']; const dt = addDays(b.date, 3);
    const p = await probe(t, b, { origin: HOME.o, dest: city, date: dt }); const sr = p.rec || {};
    const r = await reshop(t, b, { dest: city, date: dt, as: 'Reshop_cityLON' }); never500(t, 'city:no5xx', r, 'Reshop with a city code');
    const cls = (st, j) => st === 200 ? (((j || {}).offers || []).length ? 'offers' : 'empty') : st >= 400 && st < 500 ? '4xx' : String(st);
    const a = cls(sr.status, sr.json), c = cls(r.status, r.doc);
    if (c === 'offers') { const arr = [...new Set(r.doc.offers.map(o => { const L = legsOf(r.doc, o); return (L[L.length - 1] || {}).to; }))];
      t.ck('city:airports', arr.every(x => LON.includes(x) || x === city), `Reshop arrival airport(s): ${arr.join(', ')}`, { step: r.alias, exp: 'every arrival airport belongs to LON' }); }
    else t.ck('city:clean', [200, 400, 409].includes(r.status), `Reshop with LON: ${em(r).slice(0, 140)}`, { step: r.alias, exp: 'offers to a LON airport, or a clean 400/409' });
    t.ck('city:sameAsSearch', a === c || (a !== 'offers' && c !== 'offers'), `V2 Search with LON: ${a} (HTTP ${sr.status}); Reshop with LON: ${c} (HTTP ${r.status})`, { step: r.alias, exp: 'Reshop handles the city code the way V2 Search does' });
  });

  // ------------------------------------------------------------ B. booking data after Exchange
  def('TC-RETRIEVE-BIZ-05', async t => {
    const b = await t.own('C_PAX'); const before = await retrieve(t, b, { as: 'Retrieve_before' }); const p0 = pxOf(before.doc), c0 = JSON.stringify(before.doc.contacts || null);
    await xchg(t, b); const af = await retrieve(t, b, { as: 'Retrieve_after' }); const p1 = pxOf(af.doc), c1 = JSON.stringify(af.doc.contacts || null); const diff = [];
    for (const a of p0) { const m = p1.find(x => x.k === a.k); if (!m) { diff.push(`${a.type} passenger key missing after Exchange`); continue; }
      const f = ['type', 'title', 'name', 'birthDate', 'gender', 'nationality', 'doc'].filter(k => JSON.stringify(a[k]) !== JSON.stringify(m[k])); if (f.length) diff.push(`${a.type}: ${f.join(',')} changed`); }
    if (p1.length !== p0.length) diff.push(`passenger count ${p0.length} -> ${p1.length}`);
    t.ck('pax:unchanged', p0.length > 0 && !diff.length, diff.length ? 'passenger data changed: ' + diff.join('; ') : `all ${p0.length} passengers identical (key, type, title, name, birth date, gender, nationality, document)`, { step: af.alias, exp: 'passengersList identical before and after Exchange', path: '$.passengersList', sev: 'High' });
    const empty = c0 === '{}' || c0 === 'null';
    t.ck('pax:contacts', c0 === c1, `contacts ${c0 === c1 ? 'identical' : 'changed'}${empty ? ' (Retrieve returns no contacts, before or after)' : ''}`, { step: af.alias, exp: 'contacts identical', path: '$.contacts' });
    if (empty) t.note('Retrieve returns an empty contacts object although the booking was made with an email and phone; contacts could only be compared as empty');
  });

  def('TC-RETRIEVE-BIZ-06', async t => {
    const b = await t.own('C_INF2'); const before = await retrieve(t, b, { as: 'Retrieve_before' }); const p0 = pxOf(before.doc); const inf0 = p0.find(p => p.type === 'INF');
    if (!inf0) throw new Blocked('the setup booking shows no infant in Retrieve');
    const who = (ps, k) => { const a = ps.find(p => p.k === k); return a ? JSON.stringify([a.name, a.birthDate]) : null; }; const adults = p0.filter(p => p.type === 'ADT');
    const adult0 = who(p0, inf0.parent); t.note(`before Exchange the infant is linked to ${inf0.parent ? (adults.findIndex(p => p.k === inf0.parent) === 1 ? 'the second adult (as requested)' : 'adult #' + (adults.findIndex(p => p.k === inf0.parent) + 1) + ' (the second was requested)') : 'NO adult'}`);
    await xchg(t, b); const af = await retrieve(t, b, { as: 'Retrieve_after' }); const p1 = pxOf(af.doc); const inf1 = p1.find(p => p.type === 'INF');
    const same = !!inf1 && !!adult0 && who(p1, inf1.parent) === adult0;
    t.ck('inf:sameAdult', same, `infant parent ref before ${inf0.parent ? 'set' : 'missing'}, after ${inf1 ? (inf1.parent ? 'set' : 'missing') : 'NO INFANT'}; points to the same adult: ${same}`, { step: af.alias, exp: 'the infant is linked to the same adult as before', path: '$.passengersList', sev: 'High' });
    const tk = tix(af.doc); t.ck('inf:ticket', tk.length === b.types.length || tk.some(x => /INF/i.test(x.k)), `tickets after Exchange: ${tk.length} for ${b.types.length} passengers (types ${tk.map(x => x.k.slice(0, 3)).join(',')})`, { step: af.alias, exp: 'the infant has a new ticket' });
  });

  def('TC-RETRIEVE-INT-02', async t => {
    const b = await t.own('C_A1'); const saved = { ...b.ctx.booking }; const orig = tix(b.base).map(x => x.no);
    const { rs, ex } = await xchg(t, b); const d = ex.doc || {}; const nd = day((legsOf(rs.doc, rs.doc.offers[0])[0] || {}).dep);
    const chg = ['gdsPNR', 'bookingToken'].filter(k => d[k] && d[k] !== saved[k]); t.note('Exchange response ' + (chg.length ? 'returns a NEW ' + chg.join(' and ') : 'returns the same gdsPNR and bookingToken'));
    const rt = await retrieve(t, b, { as: 'Retrieve_oldIds' }); const deps = segs(rt.doc).map(s => day(s.departureDateTime));
    t.ck('old:retrieve', rt.status === 200 && deps.length > 0 && deps.every(x => x === nd), `Retrieve with the pre-reissue values: ${rt.status === 200 ? 'HTTP 200, segments on ' + deps.join(',') + ' (reissued ' + nd + ')' : em(rt).slice(0, 140)}`, { step: rt.alias, exp: '200 with the reissued itinerary', sev: 'High' });
    const el = await elig(t, b, { as: 'Eligibility_oldIds' }); t.ck('old:eligibility', el.status === 200, `Eligibility with the pre-reissue values: ${el.status === 200 ? 'HTTP 200 isChangeable=' + (el.doc || {}).isChangeable : em(el).slice(0, 140)}`, { step: el.alias, exp: '200' });
    const nt = tix(d).map(x => x.no); let v = await t.call(b, 'Void', { as: 'Void_oldIds' });
    if (v.status !== 200 && orig.length && !NOVOID.test(em(v))) { t.note('Void with voidTickets [] answered ' + em(v).slice(0, 120) + '; retried with the new and the original tickets'); v = await t.call(b, 'Void', { as: 'Void_oldIds_allTickets', override: { voidTickets: [...nt, ...orig] } }); }
    if (v.status === 200) b.voided = true;
    if (v.status !== 200 && NOVOID.test(em(v))) throw new Blocked('Void is not supported for this supplier on this host (' + em(v).slice(0, 120) + '), so the Void part cannot be judged');
    t.ck('old:void', v.status === 200, `Void with the pre-reissue values: ${v.status === 200 ? 'HTTP 200' : em(v).slice(0, 160)}`, { step: v.alias, exp: '200, booking voided' });
  });

  def('TC-RETRIEVE-BIZ-07', async t => {
    const b = await t.own('C_MIN'); const fam0 = b.family || []; let hit = null;
    for (const n of [2, 3, 5, 7, 9]) { const r = await reshop(t, b, { days: n, as: 'Reshop_family' }); const offs = (r.status === 200 && r.doc.offers) || [];
      const i = offs.findIndex(o => { const f = familyOf(r.doc, o); return f.length && f.join() !== fam0.join(); }); if (i >= 0) { hit = { r, i }; break; }
      t.note(`Reshop D+${n}: ${r.status === 200 ? offs.length + ' offer(s), families ' + [...new Set(offs.flatMap(o => familyOf(r.doc, o)))].join('/') : em(r).slice(0, 100)}`); }
    if (!hit) throw new Blocked(`no Reshop offer in a fare family other than the booked ${fam0.join('/') || '?'} on 5 dates`);
    const ch = hit.r.doc.offers[hit.i]; const fam1 = familyOf(hit.r.doc, ch), bag1 = bagOf(hit.r.doc, ch), bag0 = bagOf(b.base, (b.base || {}).selectedOffer); pickRids(b, hit.r, hit.i);
    await xchg(t, b, { rs: hit.r }); const rt = await retrieve(t, b, { as: 'Retrieve_after' }); const famR = familyOf(rt.doc, rt.doc.selectedOffer || {}), bagR = bagOf(rt.doc, rt.doc.selectedOffer);
    t.ck('fam:new', famR.join() === fam1.join(), `fare family booked ${fam0.join('/')}, chosen ${fam1.join('/')}, Retrieve after ${famR.join('/') || 'none'}`, { step: rt.alias, exp: 'Retrieve shows the new fare family', path: '$.priceClasses', sev: 'High' });
    t.ck('bag:new', bagR.length > 0 && bagR.join() === bag1.join(), `check-in baggage booked ${bag0.join('/') || '?'}, chosen offer ${bag1.join('/') || '?'}, Retrieve after ${bagR.join('/') || 'none'}`, { step: rt.alias, exp: 'Retrieve baggage = the new offer', path: '$.baggageDetails' });
  });

  def('TC-RETRIEVE-BIZ-08', async t => {
    const b = await t.own('C_A1'); await xchg(t, b); const rt = await retrieve(t, b, { as: 'Retrieve_after' }); const vc = (rt.doc || {}).voidCapability;
    const v = await t.call(b, 'Void', { as: 'Void' }); if (v.status === 200) b.voided = true; const rt2 = await retrieve(t, b, { as: 'Retrieve_afterVoid' });
    const allows = vc != null && !/none|notallowed/i.test(String(vc));
    t.ck('vc:matches', (v.status === 200) === allows, `voidCapability after Exchange = ${JSON.stringify(vc)}; Void ${v.status === 200 ? 'HTTP 200' : em(v).slice(0, 120)}`, { step: rt.alias, exp: 'a value that allows Void when Void succeeds; VoidNotAllowed when it is rejected', path: '$.voidCapability', field: 'voidCapability' });
    t.note('Retrieve after the Void: ' + (rt2.status === 200 ? 'bookingStatus ' + (rt2.doc || {}).bookingStatus : em(rt2).slice(0, 100)));
  });

  // ------------------------------------------------------------ C. time and state
  def('TC-RESHOP-BND-13', async t => {
    const b = await t.own('C_SOON'); const s0 = segs(b.base)[0] || {}; const dep = new Date(String(s0.departureDateTime) + '+02:00'); const hrs = Math.round((dep - Date.now()) / 36e5 * 10) / 10;
    t.note(`booked flight departs ${s0.departureDateTime} local, about ${hrs} h from now (Cairo time UTC+2 assumed)`);
    if (!(hrs > 0 && hrs <= 30)) throw new Blocked(`no bookable flight within 24 h: the earliest booked flight departs in about ${hrs} h`);
    const today = new Date().toISOString().slice(0, 10); const before = await snap(t, b, 'Retrieve_before');
    const { r, dt } = await reshopDates(t, b, d => ({ date: d }), [30, 31, 32, 34].map(n => addDays(today, n)), 'Reshop_Dplus30');
    const calls = [r]; let ex = null, last = r;
    if (dt) { const rp = await reprice(t, b); calls.push(rp); last = rp; if (rp.status === 200) { ex = await exchange(t, b); calls.push(ex); last = ex; } }
    for (const x of calls) never500(t, 'soon:no5xx:' + x.alias, x, x.alias);
    if (ex && ex.status === 200) { const rt = await retrieve(t, b, { as: 'Retrieve_after' }); const d1 = day((segs(rt.doc)[0] || {}).departureDateTime);
      t.ck('soon:handled', d1 === dt, `reissue ${hrs} h before departure: Exchange 200, Retrieve departs ${d1} (requested ${dt})`, { step: rt.alias, exp: 'full chain 200 and Retrieve on the new date, or a clean 409 with the booking unchanged' }); t.note(`observed: change allowed ${hrs} h before departure`); return; }
    if (!dt && MORE.test(em(r))) throw new Blocked('Reshop answered only the same-or-higher-fare rule, so the departure cut-off was not reached');
    const af = await snap(t, b, 'Retrieve_after');
    t.ck('soon:handled', [400, 409].includes(last.status) && sameSnap(before, af), `reissue ${hrs} h before departure stopped at ${last.alias}: ${em(last).slice(0, 150)}; booking unchanged ${sameSnap(before, af)}`, { step: last.alias, exp: 'a clean 409 naming a time limit, booking unchanged' });
  });

  def('TC-REPRICE-BND-02', async t => {
    const b = await t.own('C_A1'); const rs = await reshopOk(t, b); const o0 = rs.doc.offers[0]; const L0 = JSON.stringify(legsOf(rs.doc, o0)); const p0 = num(o0.priceDetails.totalAmount);
    t.note('waiting 30 minutes between Reshop and Reprice (on purpose)'); await sleep(30 * 60 * 1000);
    const rp = await reprice(t, b); never500(t, 'wait:no5xx', rp, 'Reprice after 30 min'); const so = (rp.doc || {}).selectedOffer;
    if (rp.status === 200) { const L1 = JSON.stringify(legsOf(rp.doc, so || {})); const p1 = num(((so || {}).priceDetails || {}).totalAmount);
      t.ck('wait:sameFlight', L1 === L0, `Reprice after 30 min: HTTP 200, same flight ${L1 === L0}; price Reshop ${p0} -> Reprice ${p1}`, { step: rp.alias, exp: '200 for the same flight (a price change is allowed and recorded), or a clean 400/409' });
      const ex = await exchange(t, b); never500(t, 'wait:exNo5xx', ex, 'Exchange after the late Reprice'); t.note('Exchange after the late Reprice: ' + (ex.status === 200 ? 'HTTP 200' : em(ex).slice(0, 120))); }
    else t.ck('wait:expired', [400, 409].includes(rp.status) && !so, `Reprice after 30 min: ${em(rp).slice(0, 160)}`, { step: rp.alias, exp: 'clean 400/409 saying the offer expired, no selectedOffer' });
  });

  def('TC-REISSUE-BIZ-12', async t => {
    const b = await t.own('C_A1'); const a = await full(t, b, 'Retrieve_before'); await reshopOk(t, b); const rp = await reprice(t, b); if (rp.status !== 200) throw new Blocked('Reprice answered ' + em(rp).slice(0, 140));
    const c1 = await full(t, b, 'Retrieve_afterReprice'); t.note('waiting 30 minutes after the abandoned Reprice (on purpose)'); await sleep(30 * 60 * 1000); const c2 = await full(t, b, 'Retrieve_after30min');
    const same = (x, y) => sameSnap(x.s, y.s) && eq2(x.price, y.price);
    t.ck('abandon:now', same(a, c1), `right after Reprice: tickets/itinerary/status unchanged ${sameSnap(a.s, c1.s)}, price ${a.price} -> ${c1.price}`, { step: 'Retrieve_afterReprice', exp: 'identical to before', sev: 'High' });
    t.ck('abandon:30min', same(a, c2), `30 min later: unchanged ${sameSnap(a.s, c2.s)}, price ${a.price} -> ${c2.price}`, { step: 'Retrieve_after30min', exp: 'identical to before', sev: 'High' });
    const el = await elig(t, b, { as: 'Eligibility_fresh' }); const rs2 = await reshopOk(t, b, { as: 'Reshop_fresh' }); const rp2 = await reprice(t, b, { as: 'Reprice_fresh' }); const ex = rp2.status === 200 ? await exchange(t, b, { as: 'Exchange_fresh' }) : rp2;
    t.ck('abandon:freshWorks', ex.status === 200, `fresh reissue afterwards: Eligibility ${el.status}, Reshop ${rs2.status}, Reprice ${rp2.status}, Exchange ${ex.status === 200 ? 200 : em(ex).slice(0, 120)}`, { step: ex.alias, exp: 'the fresh reissue completes (no lock left)' });
  });

  def('TC-RESHOP-VAL-16', async t => {
    const b = await t.bk('C_A1'); const base = await reshopOk(t, b, { as: 'Reshop_baseline' }); const D = base.q.date; const days = r => [...new Set((r.doc.offers || []).map(o => day((legsOf(r.doc, o)[0] || {}).dep)))];
    const vals = [`${D}T23:30:00`, `${D}T23:30:00+04:00`, `${D}T01:00:00-05:00`, `${D}T00:00:00Z`]; const bad = [], res = [];
    t.note(`baseline ${D}T00:00:00: ${base.doc.offers.length} offer(s) departing ${days(base).join(',')}`);
    for (const v of vals) { const r = await reshop(t, b, { date: D, rawDate: v, as: 'Reshop_' + v.slice(10).replace(/[^0-9TZ+-]/g, '') }); never500(t, 'tz:no5xx:' + v.slice(10), r, v);
      const ds = r.status === 200 ? days(r) : []; res.push(`${v.slice(10)} -> ${r.status === 200 ? 'HTTP 200 departing ' + (ds.join(',') || 'no offers') : em(r).slice(0, 60)}`);
      if (r.status === 200 && ds.some(x => x !== D)) bad.push(`${v} searched ${ds.join(',')}`); else if (r.status !== 200 && r.status !== 400 && !MORE.test(em(r))) bad.push(`${v}: ${em(r).slice(0, 60)}`); }
    t.note(res.join(' | ')); t.ck('tz:noShift', !bad.length, bad.length ? 'date moved or unclean answer: ' + bad.join('; ') : `every value answered 400 or offers departing ${D}`, { exp: `400, or offers whose local departure date is ${D}` });
  });

  def('TC-REISSUE-BIZ-13', async t => {
    const b = await t.own('C_A1'); const s0 = segs(b.base)[0] || {}; const d0 = day(s0.departureDateTime);
    // ticket B fare = the A->B Reprice base (AJet's Exchange priceDetails splits the bundle out of totalBaseAmount, so it is not the fare paid)
    const { rp: rp1 } = await xchg(t, b, { rpAs: 'Reprice_AtoB', exAs: 'Exchange_AtoB' }); const bBase = num((((rp1.doc || {}).selectedOffer || {}).priceDetails || {}).totalBaseAmount);
    const r = await reshop(t, b, { date: d0, as: 'Reshop_BtoA' }); const offs = (r.status === 200 && r.doc.offers) || []; const i = offs.findIndex(o => (legsOf(r.doc, o)[0] || {}).dep === s0.departureDateTime);
    if (i < 0) { if (MORE.test(em(r))) throw new Blocked('back to flight A: Reshop answered the same-or-higher-fare rule (' + em(r).slice(0, 90) + '), so the penalty rule was not reached');
      throw new Blocked(`back to flight A: no Reshop offer for the original flight ${s0.departureDateTime} (${r.status === 200 ? offs.length + ' offer(s)' : em(r).slice(0, 100)})`); }
    pickRids(b, r, i); const rp = await reprice(t, b, { as: 'Reprice_BtoA' }); if (rp.status !== 200) throw new Blocked('Reprice B->A answered ' + em(rp).slice(0, 120));
    const so = rp.doc.selectedOffer || {}; const mp = so.modifyPrice || {}; const m = { base: num(mp.baseDifference), tax: num(mp.taxDifference), pen: num(mp.penalty), tot: num(mp.totalPayable) }; const aBase = num((so.priceDetails || {}).totalBaseAmount);
    t.ck('back:baseVsTicketB', eq2(m.base, aBase - bBase) || eq2(m.base, Math.max(0, aBase - bBase)), `B->A baseDifference ${m.base}; new fare base ${aBase} - ticket B base ${bBase} = ${Math.round((aBase - bBase) * 100) / 100}`, { step: rp.alias, exp: 'baseDifference measured against the ticket from the first reissue', path: '$.selectedOffer.modifyPrice.baseDifference' });
    t.ck('back:sum', eq2(m.tot, m.base + m.tax + m.pen), `totalPayable ${m.tot} vs base ${m.base} + tax ${m.tax} + penalty ${m.pen}`, { step: rp.alias, exp: 'totalPayable = base + tax + penalty', path: '$.selectedOffer.modifyPrice' });
    if (eq2(aBase, bBase)) t.ck('back:penaltyOnly', eq2(m.base, 0), `same fare as ticket B: baseDifference ${m.base}, penalty ${m.pen}, tax difference ${m.tax}, totalPayable ${m.tot}`, { step: rp.alias, exp: 'only the change penalty (plus any tax difference) is charged' });
    const ex2 = await exchange(t, b, { as: 'Exchange_BtoA' }); const rt = await retrieve(t, b, { as: 'Retrieve_after' }); const d2 = (segs(rt.doc)[0] || {}).departureDateTime;
    t.ck('back:onA', ex2.status === 200 && d2 === s0.departureDateTime, `second Exchange ${ex2.status === 200 ? 'HTTP 200' : em(ex2).slice(0, 100)}; Retrieve departs ${d2} (flight A ${s0.departureDateTime})`, { step: rt.alias, exp: 'back on flight A' });
  });

  // ------------------------------------------------------------ D. resilience and idempotency
  def('TC-EXCHANGE-NEG-06', async t => {
    const b = await t.own('C_A1'); await reshopOk(t, b); const rp = await reprice(t, b); if (rp.status !== 200) throw new Blocked('Reprice answered ' + em(rp).slice(0, 140));
    const before = await retrieve(t, b, { as: 'Retrieve_before' }); const tb = tix(before.doc).map(x => x.no); const body = { ...b.ctx.sup, responseId: b.ctx.rids.responseId, selectedOfferId: b.ctx.rids.offerId };
    const first = await hx(t, 'Exchange_clientTimeout1500ms', { route: 'Exchange', json: body, timeout: 1500 });
    if (first.status !== 0) throw new Blocked(`Exchange answered HTTP ${first.status} in ${first.ms} ms, before the 1.5 s client timeout, so the lost-answer retry could not be created`);
    t.note(`first Exchange aborted by the client after ${first.ms} ms (${first.error})`); await sleep(60000);
    const mid = await retrieve(t, b, { as: 'Retrieve_after60s' }); const tm = tix(mid.doc).map(x => x.no);
    const retry = await hx(t, 'Exchange_retry', { route: 'Exchange', json: body, timeout: 180000 }); const af = await retrieve(t, b, { as: 'Retrieve_after' }); const ta = tix(af.doc).map(x => x.no);
    const freshMid = tm.filter(n => !tb.includes(n)), freshAfter = ta.filter(n => !tb.includes(n)); const rtk = tix(retry.json || {}).map(x => x.no);
    t.note(`tickets before ${tb.length}; after the aborted call ${tm.length} (${freshMid.length} new); after the retry ${ta.length} (${freshAfter.length} new); retry ${retry.status === 200 ? 'HTTP 200 with ' + rtk.length + ' ticket(s)' : em(retry).slice(0, 120)}`);
    never500(t, 'retry:no5xx', retry, 'retry');
    t.ck('retry:oneSet', freshAfter.length === b.types.length && ta.length === tb.length, `new ticket numbers after the retry: ${freshAfter.length} (passengers ${b.types.length}); ticket entries before ${tb.length}, after ${ta.length}`, { step: af.alias, exp: 'exactly one set of new tickets', sev: 'High' });
    t.ck('retry:idempotent', (retry.status === 200 && rtk.length > 0 && rtk.every(n => ta.includes(n))) || retry.status === 409, `retry answered ${retry.status}${retry.status === 200 ? '; its tickets are the booking\'s tickets: ' + rtk.every(n => ta.includes(n)) : ''}`, { step: retry.alias, exp: '200 with the same tickets, or 409 already used; never a second ticket set', sev: 'High' });
  });

  def('TC-EXCHANGE-NEG-07', async t => {
    const b = await t.own('C_A1'); const rs = await reshopOk(t, b); if (rs.doc.offers.length < 2) throw new Blocked('Reshop returned fewer than 2 offers');
    pickRids(b, rs, 0); const r1 = await reprice(t, b, { as: 'Reprice_offer0' }); if (r1.status !== 200) throw new Blocked('Reprice offer 0: ' + em(r1).slice(0, 120)); const ids1 = { ...b.ctx.rids };
    pickRids(b, rs, 1); const r2 = await reprice(t, b, { as: 'Reprice_offer1' }); if (r2.status !== 200) throw new Blocked('Reprice offer 1: ' + em(r2).slice(0, 120)); const ids2 = { ...b.ctx.rids };
    const before = await retrieve(t, b, { as: 'Retrieve_before' }); const tb = tix(before.doc).map(x => x.no); const mk = ids => ({ ...b.ctx.sup, responseId: ids.responseId, selectedOfferId: ids.offerId });
    const outs = await Promise.all([hx(t, 'Exchange_parallel_offer0', { route: 'Exchange', json: mk(ids1), timeout: 180000 }), hx(t, 'Exchange_parallel_offer1', { route: 'Exchange', json: mk(ids2), timeout: 180000 })]);
    const st = outs.map(r => r.status); const af = await retrieve(t, b, { as: 'Retrieve_after' }); const ta = tix(af.doc).map(x => x.no), fresh = ta.filter(n => !tb.includes(n)); const win = outs.find(r => r.status === 200);
    t.note('parallel Exchange answers: ' + outs.map(r => `${r.alias} ${r.status}${r.status === 200 ? '' : ' ' + em(r).slice(0, 80)}`).join(' | '));
    t.ck('par:oneWinner', st.filter(s => s === 200).length === 1 && st.filter(s => s !== 200).every(s => s === 409 || s === 400), `statuses ${st.join(', ')}`, { step: (win || outs[0]).alias, exp: 'one 200 and one 409', sev: 'High' });
    t.ck('par:no5xx', st.every(s => s > 0 && s < 500), `no 5xx or transport error: ${st.every(s => s > 0 && s < 500)}`, { step: outs[0].alias, exp: 'no 5xx', sev: 'High' });
    t.ck('par:oneSet', fresh.length === (win ? b.types.length : 0) && ta.length === tb.length, `new ticket numbers ${fresh.length} (passengers ${b.types.length}); entries before ${tb.length}, after ${ta.length}`, { step: af.alias, exp: 'one ticket set, equal to the 200 answer', sev: 'High' });
    if (win) { const wt = tix(win.json).map(x => x.no), wd = (legsOf(win.json || {}, (win.json || {}).selectedOffer || {})[0] || {}).dep, ad = (segs(af.doc)[0] || {}).departureDateTime;
      t.ck('par:matchesWinner', wt.length > 0 && wt.every(n => ta.includes(n)) && (!wd || wd === ad), `Retrieve tickets include the winner's: ${wt.every(n => ta.includes(n))}; departs ${ad} (winner ${wd})`, { step: af.alias, exp: 'Retrieve equals the 200 response', sev: 'High' }); }
  });

  def('TC-EXCHANGE-NEG-08', async t => {
    const b = await t.own('C_A1'); await reshopOk(t, b); const rp = await reprice(t, b); if (rp.status !== 200) throw new Blocked('Reprice answered ' + em(rp).slice(0, 140));
    const before = await retrieve(t, b, { as: 'Retrieve_before' }); const tb = tix(before.doc).map(x => x.no); const bk = b.ctx.booking;
    const nm = (Object.values((before.doc || {}).passengersList || {})[0] || {}).name || {}; const vbody = { ...b.ctx.sup, pnr: bk.pnr, gdsPNR: bk.gdsPNR, bookingToken: bk.bookingToken, surName: nm.last || S.steps.LAST, voidTickets: [] };
    const [ex, v] = await Promise.all([hx(t, 'Exchange_parallel', { route: 'Exchange', json: { ...b.ctx.sup, responseId: b.ctx.rids.responseId, selectedOfferId: b.ctx.rids.offerId }, timeout: 180000 }), hx(t, 'Void_parallel', { route: 'Void', json: vbody, timeout: 180000 })]);
    if (v.status === 200) b.voided = true; const af = await retrieve(t, b, { as: 'Retrieve_after' }); const ta = tix(af.doc).map(x => x.no), fresh = ta.filter(n => !tb.includes(n));
    t.note(`Exchange ${ex.status}${ex.status === 200 ? '' : ' ' + em(ex).slice(0, 90)} | Void ${v.status}${v.status === 200 ? '' : ' ' + em(v).slice(0, 90)} | Retrieve after ${af.status === 200 ? 'bookingStatus ' + (af.doc || {}).bookingStatus + ', ' + fresh.length + ' new ticket(s)' : em(af).slice(0, 80)}`);
    t.ck('race:no5xx', [ex.status, v.status].every(s => s > 0 && s < 500), `Exchange ${ex.status}, Void ${v.status}`, { step: ex.alias, exp: 'no 5xx', sev: 'High' });
    const voided = af.status === 409 || /void|cancel/i.test(String((af.doc || {}).bookingStatus || '')) || (tix(af.doc).length > 0 && tix(af.doc).every(x => /void|cancel/i.test(x.st || '')));
    const stateA = v.status === 200 && ex.status !== 200 && voided && !fresh.length, stateB = ex.status === 200 && v.status !== 200 && !voided && fresh.length === b.types.length;
    if (v.status !== 200 && NOVOID.test(em(v))) throw new Blocked('Void is rejected for every booking of this supplier on this host (' + em(v).slice(0, 90) + '), so the race cannot happen; Exchange ' + ex.status + (stateB ? ', state consistent' : ', state NOT (b)'));
    t.ck('race:consistent', stateA || stateB, `final state: ${stateA ? '(a) voided, Exchange rejected' : stateB ? '(b) reissued, Void rejected' : 'NEITHER: Exchange ' + ex.status + ', Void ' + v.status + ', voided ' + voided + ', new tickets ' + fresh.length}`, { step: af.alias, exp: 'exactly one of: voided + Exchange rejected, or reissued + Void rejected', sev: 'High' });
  });

  def('TC-REPRICE-BIZ-04', async t => {
    const b = await t.own('C_A1'); let hit = null, n = 0; const tried = [];
    for (const d of [2, 3, 4, 5, 6]) { const r = await reshop(t, b, { days: d, as: 'Reshop_D' + d }); if (r.status !== 200 || !(r.doc.offers || []).length) { tried.push(`D+${d}: ${em(r).slice(0, 50)}`); continue; }
      pickRids(b, r, 0); const o = r.doc.offers[0]; const rp = await reprice(t, b, { as: 'Reprice_D' + d }); n++; if (rp.status !== 200) { tried.push(`D+${d} Reprice ${rp.status}`); continue; }
      const a = num(o.priceDetails.totalAmount), c = num(((rp.doc.selectedOffer || {}).priceDetails || {}).totalAmount); tried.push(`D+${d}: Reshop ${a} / Reprice ${c}`);
      if (!eq2(a, c)) { hit = { r, rp, a, c }; break; } }
    t.note('offer totals, Reshop vs Reprice: ' + tried.join('; ') + (AJ ? ' (AJet Reshop modifyPrice is all zeros until Reprice, so offer totals are compared)' : ''));
    if (!hit) throw new Blocked(`no price change between Reshop and Reprice in ${n} comparison(s)`);
    const tp = num(((hit.rp.doc.selectedOffer || {}).modifyPrice || {}).totalPayable); const ex = await exchange(t, b); const xs = (ex.doc || {}).selectedOffer || {}; const xt = num((xs.priceDetails || {}).totalAmount), xp = num((xs.modifyPrice || {}).totalPayable);
    t.ck('chg:repriceShows', Number.isFinite(hit.c), `Reprice shows the new amount ${hit.c} (Reshop ${hit.a})`, { step: hit.rp.alias, exp: 'Reprice shows the new amount' });
    t.ck('chg:exchangeCharges', ex.status === 200 && (eq2(xt, hit.c) || eq2(xp, tp)) && !eq2(xt, hit.a), `Exchange ${ex.status === 200 ? 'HTTP 200' : em(ex).slice(0, 80)}: offer total ${xt} (Reprice ${hit.c}, Reshop ${hit.a}); totalPayable ${xp} (Reprice ${tp})`, { step: ex.alias, exp: 'Exchange charges the Reprice amount, not the Reshop amount', sev: 'High' });
  });

  // ------------------------------------------------------------ E. cross-version and contract tricks
  def('TC-REISSUE-INT-01', async t => {
    if (!S.cfg.allowBooking) throw new Blocked('Book not authorised for this run (no --allow-booking)', 'auth');
    const L = S.steps, sup = { supplier: S.cfg.supplier, credentialsSelector: S.cfg.selector }; let sr = null, dt = null;
    for (const n of [30, 32, 34, 36]) { dt = addDays(new Date().toISOString().slice(0, 10), n); sr = await t.raw('V1_Search_D' + n, 'api/FlightSearch/Search', { ...sup, searchCriteria: [{ origin: HOME.o, destination: HOME.d, date: dt }], passengers: [{ passengerTypeCode: 'ADT', count: 1 }] }); if (sr.status === 200 && ((sr.json || {}).offers || []).length) break; }
    if (!(sr.status === 200 && (sr.json.offers || []).length)) throw new Blocked(`V1 Search finds no offer for ${S.cfg.supplier} ${HOME.o}-${HOME.d} (last: ${em(sr).slice(0, 120)})`);
    const fc = await t.raw('V1_FareConfirm', 'api/FlightSearch/FareConfirm', { ...sup, searchResponseId: sr.json.responseId, selectedOfferId: sr.json.offers[0].offerId });
    if (fc.status !== 200 || !(fc.json || {}).selectedOffer) throw new Blocked('V1 FareConfirm answered ' + em(fc).slice(0, 140));
    const bk = await t.raw('V1_Book', 'api/FlightBooking/Book', { ...sup, fareConfirmResponseId: fc.json.responseId, selectedOfferId: fc.json.selectedOffer.offerId, passengersList: L.mkPassengers(['ADT']), contactsList: L.CONTACTS, selectedBundles: [] });
    if (bk.status !== 200 || !(bk.json || {}).pnr) throw new Blocked(`V1 Book does not work for ${S.cfg.supplier} on this host: ${em(bk).slice(0, 140)}`);
    const j = bk.json; const b = { key: 'v1:' + t.tag, spec: { mode: 'book', pax: 'ADT:1' }, types: ['ADT'], date: dt,
      ctx: { sup, fixture: { searchCriteria: [{ origin: HOME.o, destination: HOME.d }], passengers: [{ passengerTypeCode: 'ADT', count: 1 }] }, types: ['ADT'], notes: [], hops: t.hops, seq: t.seq, evidenceDir: t.dir, evidenceRel: t.rel, cleanup: [], ids: { responseId: 'v1-booking', offerId: 'v1-booking' }, booking: { pnr: j.pnr, gdsPNR: j.gdsPNR || j.gdsPnr, bookingToken: j.bookingToken } } };
    t.ownList = (t.ownList || []).concat([b]); t.note('V1 booking made through V1 Search -> FareConfirm -> Book (pnr in the Cleanup section)');
    const el = await elig(t, b); t.ck('v1:eligibility', el.status === 200 && (el.doc || {}).isChangeable === true, `Eligibility on the V1 booking: ${el.status === 200 ? 'HTTP 200 isChangeable=' + el.doc.isChangeable : em(el).slice(0, 120)}`, { step: el.alias, exp: '200 with isChangeable = true' });
    const rs = await reshopOk(t, b); const rp = await reprice(t, b); t.ck('v1:reprice', rp.status === 200, `Reprice: ${rp.status === 200 ? 'HTTP 200' : em(rp).slice(0, 120)}`, { step: rp.alias, exp: '200' }); if (rp.status !== 200) return;
    const ex = await exchange(t, b); const samePnr = (ex.doc || {}).pnr === j.pnr;
    t.ck('v1:exchange', ex.status === 200 && samePnr && tix(ex.doc).length > 0, `Exchange: ${ex.status === 200 ? 'HTTP 200, same pnr ' + samePnr + ', ' + tix(ex.doc).length + ' ticket(s)' : em(ex).slice(0, 140)}`, { step: ex.alias, exp: '200, same pnr, new tickets', sev: 'High' });
    if (ex.status !== 200) return; const rt = await retrieve(t, b, { as: 'Retrieve_after' }); const nd = day((legsOf(rs.doc, rs.doc.offers[0])[0] || {}).dep); const deps = segs(rt.doc).map(s => day(s.departureDateTime));
    t.ck('v1:retrieve', rt.status === 200 && deps.length > 0 && deps.every(x => x === nd), `V2 Retrieve: ${rt.status === 200 ? 'segments on ' + deps.join(',') + ' (reissued ' + nd + ')' : em(rt).slice(0, 100)}`, { step: rt.alias, exp: 'the reissued itinerary' });
  });

  def('TC-REISSUE-REG-06', async t => {
    const b = await t.own('C_A1'); await xchg(t, b); const v2 = await retrieve(t, b, { as: 'Retrieve_V2_after' }); const bk = b.ctx.booking;
    const v1 = await t.raw('V1_RetrieveBooking', 'api/FlightBooking/RetrieveBooking', { ...b.ctx.sup, pnr: bk.pnr, gdsPnr: bk.gdsPNR, bookingToken: bk.bookingToken });
    const T = d => tix(d).map(x => x.no).sort().join(','), D = d => segs(d).map(s => s.departureDateTime).sort().join(',');
    t.ck('v1r:200', v1.status === 200, `V1 RetrieveBooking: ${v1.status === 200 ? 'HTTP 200' : em(v1).slice(0, 140)}`, { step: v1.alias, exp: '200, no deserialization error' });
    if (v1.status === 200) t.ck('v1r:same', T(v1.doc) === T(v2.doc) && D(v1.doc) === D(v2.doc), `V1 vs V2 after the reissue: tickets equal ${T(v1.doc) === T(v2.doc)}, segment departures equal ${D(v1.doc) === D(v2.doc)} (V1 ${D(v1.doc)} / V2 ${D(v2.doc)})`, { step: v1.alias, exp: 'V1 journeys, segments and tickets match V2' });
  });

  def('TC-RESHOP-VAL-17', async t => {
    const b = await t.bk('C_A1'); await reshopOk(t, b, { as: 'Reshop_baseline' }); const before = await snap(t, b, 'Retrieve_before');
    for (const v of [9999, -1, '9999', 1.5]) {        // out-of-range only: an in-range number could reach another supplier (CLAUDE.md rule 4)
      const r = await reshop(t, b, { override: { supplier: v }, as: 'Reshop_supplier_' + String(v).replace(/[^0-9]/g, 'x') }); never500(t, 'num:no5xx:' + v, r, 'supplier ' + JSON.stringify(v));
      rejected(t, 'num:400:' + String(v), r, { allow: [400], what: 'supplier ' + JSON.stringify(v), exp: '400 naming the supplier field' }); const h = t.hops[t.hops.length - 1] || {};
      t.note(`supplier ${JSON.stringify(v)}: HTTP ${r.status} in ${h.ms} ms | ${em(r).slice(0, 100)}`); }
    const af = await snap(t, b, 'Retrieve_after'); t.ck('num:unchanged', sameSnap(before, af), `booking unchanged: ${sameSnap(before, af)}`, { step: 'Retrieve_after', exp: 'unchanged' });
  });

  def('TC-RESHOP-VAL-18', async t => {
    const b = await t.bk('C_A1'); const base = await reshopOk(t, b, { as: 'Reshop_baseline' }); const body = { ...b.ctx.sup, pnr: b.ctx.booking.pnr, gdsPNR: b.ctx.booking.gdsPNR, bookingToken: b.ctx.booking.bookingToken, searchCriteria: base.q.searchCriteria };
    const txt = v => JSON.stringify({ ...body, passengers: [{ passengerTypeCode: 'ADT', count: '__C__' }] }).replace('"__C__"', v); const res = {};
    for (const [k, v] of [['string1', '"1"'], ['decimal', '1.5'], ['overflow', '2147483648'], ['exp1e2', '1e2'], ['bool', 'true']]) { const r = await hx(t, 'Reshop_count_' + k, { route: 'Reshop', body: txt(v), timeout: 120000 }); res[k] = r; never500(t, 'cnt:no5xx:' + k, r, 'count ' + v); }
    const must = ['decimal', 'overflow', 'exp1e2', 'bool'].filter(k => res[k].status !== 400);
    t.ck('cnt:400', !must.length, must.length ? 'not 400: ' + must.map(k => `${k} ${res[k].status} ${em(res[k]).slice(0, 70)}`).join('; ') : 'decimal, overflow, 1e2 and true all answered 400', { step: (res[must[0]] || res.decimal).alias, exp: '400 naming count' });
    const s = res.string1; const n1 = ((s.json || {}).offers || []).length; const same = s.status === 200 && n1 === base.doc.offers.length;
    t.ck('cnt:string1', s.status === 400 || same, `"1" as a string: ${s.status === 200 ? 'HTTP 200 with ' + n1 + ' offer(s) (count 1 gave ' + base.doc.offers.length + ')' : em(s).slice(0, 100)}`, { step: s.alias, exp: '400, or the same result as count 1' });
    const trace = Object.entries(res).filter(([, r]) => /StackTrace|\.cs:line|System\.\w+Exception|Newtonsoft/.test(String(r.text || ''))).map(([k]) => k);
    t.ck('cnt:noTrace', !trace.length, trace.length ? 'stack trace or framework detail for: ' + trace.join(', ') : 'no stack trace in any answer', { exp: 'no stack trace' });
  });

  def('TC-ELIG-VAL-10', async t => {
    const b = await t.bk('C_A1'); const base = await reshopOk(t, b, { as: 'Reshop_baseline' }); const id = { pnr: b.ctx.booking.pnr, gdsPNR: b.ctx.booking.gdsPNR, bookingToken: b.ctx.booking.bookingToken };
    const mkE = () => ({ ...b.ctx.sup, ...id }), mkR = () => ({ ...b.ctx.sup, ...id, searchCriteria: base.q.searchCriteria, passengers: base.q.passengers });
    const V = { PNR: x => { x.PNR = x.pnr; delete x.pnr; }, Supplier: x => { x.Supplier = x.supplier; delete x.supplier; }, pnrNull: x => { x.pnr = null; }, pnrMissing: x => { delete x.pnr; } }; const out = {};
    for (const route of ['Eligibility', 'Reshop']) for (const [k, f] of Object.entries(V)) { const x = route === 'Eligibility' ? mkE() : mkR(); f(x); const r = await hx(t, `${route}_${k}`, { route, json: x, timeout: 120000 }); out[route + ':' + k] = r; never500(t, `case:no5xx:${route}:${k}`, r, `${route} ${k}`); }
    const cls = r => r.status === 200 ? 'accepted' : r.status >= 400 && r.status < 500 ? 'rejected' : 'other'; const row = k => `${k}: Eligibility ${out['Eligibility:' + k].status}, Reshop ${out['Reshop:' + k].status}`;
    t.note(Object.keys(V).map(row).join(' | '));
    const inc = ['PNR', 'Supplier'].filter(k => cls(out['Eligibility:' + k]) !== cls(out['Reshop:' + k]));
    t.ck('case:consistent', !inc.length, inc.length ? 'case-changed names handled differently: ' + inc.map(row).join('; ') : 'case-changed names handled the same way on Eligibility and Reshop', { step: out['Eligibility:PNR'].alias, exp: 'the same outcome on both endpoints' });
    const nm = ['Eligibility', 'Reshop'].filter(rt => !(out[rt + ':pnrNull'].status === 400 && out[rt + ':pnrMissing'].status === 400));
    t.ck('null:missingSame', !nm.length, nm.length ? 'pnr null / missing not both 400: ' + nm.map(rt => `${rt} ${out[rt + ':pnrNull'].status}/${out[rt + ':pnrMissing'].status}`).join('; ') : 'pnr null and pnr missing both answer 400 on Eligibility and Reshop', { step: out['Eligibility:pnrNull'].alias, exp: 'null and missing give the same 400' });
  });

  def('FLOW-V2-RI-01-NEGHOP6', async t => {
    const b = await t.bk('C_A1'); await reshopOk(t, b, { as: 'Reshop_baseline' }); const before = await snap(t, b, 'Retrieve_before'); const tok = String(b.ctx.booking.bookingToken); const flip = tok.slice(0, -1) + (tok.slice(-1) === 'A' ? 'B' : 'A');
    const e1 = await elig(t, b, { as: 'Eligibility_tamperedToken', override: { bookingToken: flip } }); const e2 = await elig(t, b, { as: 'Eligibility_unknownPnr', override: { pnr: 'ZZZZZZ' } });
    t.note(`Eligibility tampered token: ${e1.status} isChangeable=${(e1.doc || {}).isChangeable}; unknown pnr: ${e2.status} isChangeable=${(e2.doc || {}).isChangeable} (SPEC 2.16: Eligibility does not evaluate the booking yet)`);
    never500(t, 'hop6:eligNo5xx:token', e1, 'Eligibility tampered token'); never500(t, 'hop6:eligNo5xx:pnr', e2, 'Eligibility unknown pnr');
    const r1 = await reshop(t, b, { as: 'Reshop_tamperedToken', override: { bookingToken: flip } }); const r2 = await reshop(t, b, { as: 'Reshop_unknownPnr', override: { pnr: 'ZZZZZZ' } });
    rejected(t, 'hop6:reshopToken', r1, { allow: [400, 409], what: 'Reshop with the tampered bookingToken' }); rejected(t, 'hop6:reshopPnr', r2, { allow: [400, 409], what: 'Reshop with pnr ZZZZZZ' });
    const af = await snap(t, b, 'Retrieve_after'); t.ck('hop6:unchanged', sameSnap(before, af), `booking unchanged: ${sameSnap(before, af)}`, { step: 'Retrieve_after', exp: 'unchanged' });
  });

  // ------------------------------------------------------------ F. non-functional baselines and parity
  def('TC-REISSUE-REG-07', async t => {
    const b = await t.own('C_A1'); const T = { Eligibility: [], Reshop: [], Reprice: [], Exchange: [] }; const bad = []; const d0 = (await reshopOk(t, b, { as: 'Reshop_warmup' })).q.date;
    for (let i = 1; i <= 10; i++) for (const [st, fn] of [['Eligibility', () => elig(t, b, { as: 'Eligibility_' + i })], ['Reshop', () => reshop(t, b, { date: d0, as: 'Reshop_' + i })], ['Reprice', () => reprice(t, b, { as: 'Reprice_' + i })]]) {
      const r = await fn(); T[st].push((t.hops[t.hops.length - 1] || {}).ms); if (r.status !== 200) bad.push(`${r.alias} ${r.status}`); }
    const ex = await exchange(t, b); T.Exchange.push((t.hops[t.hops.length - 1] || {}).ms); if (ex.status !== 200) bad.push(`Exchange ${ex.status}`);
    const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.max(0, Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1))]; };
    const line = Object.entries(T).map(([k, a]) => `${k} n=${a.length} p50 ${pct(a, 50)} ms p95 ${pct(a, 95)} ms max ${Math.max(...a)} ms`).join(' | '); t.note('baseline (build not exposed, first baseline for this supplier): ' + line);
    t.ck('perf:all200', !bad.length, bad.length ? 'non-200 answers: ' + bad.join(', ') : 'all 31 calls answered 200', { exp: 'every call 200' });
    const slow = Object.entries(T).flatMap(([k, a]) => a.filter(x => x > 60000).map(x => `${k} ${x} ms`));
    t.ck('perf:under60s', !slow.length, slow.length ? 'calls over 60 s: ' + slow.join(', ') : 'no call over 60 s; ' + line, { exp: 'no call over 60 s (no earlier baseline to compare)' });
  });

  def('TC-REISSUE-VAL-01', async t => {
    const b = await t.own('C_A1'); const rs = await reshopOk(t, b, { as: 'Reshop_valid' }); const R = [];
    R.push(await elig(t, b, { as: 'Eligibility_valid' })); R.push(await elig(t, b, { as: 'Eligibility_noSupplier', drop: ['supplier'] })); R.push(rs); R.push(await reshop(t, b, { as: 'Reshop_noSupplier', drop: ['supplier'] }));
    pickRids(b, rs, 0); R.push(await reprice(t, b, { as: 'Reprice_valid' })); const keep = { ...b.ctx.rids }; R.push(await reprice(t, b, { as: 'Reprice_noSupplier', drop: ['supplier'] })); b.ctx.rids = keep;
    R.push(await exchange(t, b, { as: 'Exchange_noSupplier', drop: ['supplier'] })); R.push(await exchange(t, b, { as: 'Exchange_valid' }));
    const idOf = r => { const h = (t.steps[r.alias] || {}).headers || {}; const k = Object.keys(h).filter(x => /correlat|trace|request-?id/i.test(x)); return { k, v: k.map(x => h[x]).join('|') }; };
    const ids = R.map(r => ({ a: r.alias, s: r.status, ...idOf(r) })); const miss = ids.filter(x => !x.k.length); const vals = ids.map(x => x.v).filter(Boolean); const dup = vals.length !== new Set(vals).size; const names = [...new Set(ids.flatMap(x => x.k))];
    t.note('id header(s): ' + (names.join(', ') || 'none') + ' | ' + ids.map(x => `${x.a} ${x.s}`).join(', '));
    t.ck('cid:present', !miss.length, miss.length ? 'no correlation/trace id on: ' + miss.map(x => `${x.a} (${x.s})`).join(', ') : `all ${ids.length} responses carry an id (${names.join(', ')})`, { step: (miss[0] || ids[0]).a, exp: 'a correlation or trace id on every response, errors included' });
    t.ck('cid:unique', vals.length > 0 && !dup, dup ? 'the same id value appears on more than one response' : `every id value is different (${vals.length})`, { exp: 'unique per call' });
    const errs = ids.filter(x => x.s >= 400); t.ck('cid:errorsToo', errs.every(x => x.k.length), `error responses with an id: ${errs.filter(x => x.k.length).length}/${errs.length}`, { exp: '4xx responses carry the id too' });
  });

  def('TC-RESHOP-BIZ-17', async t => {
    const b = await t.bk('C_A1'); const rs = await reshopOk(t, b, { as: 'Reshop_parity' }); const D = rs.q.date; let p = await probe(t, b, { origin: HOME.o, dest: HOME.d, date: D });
    if (!p.n) p = await probe(t, b, { origin: HOME.o, dest: HOME.d, date: D });     // rule 10: re-check one empty result
    if (!p.n) throw new Blocked(`V2 Search returned no offers twice for ${HOME.o}-${HOME.d} ${D}`);
    const fl = (resp, offs) => [...new Set(offs.flatMap(o => flightsOf(resp, o)))]; const sj = p.rec.json; const inR = fl(rs.doc, rs.doc.offers), inS = fl(sj, sj.offers);
    const onlyR = inR.filter(x => !inS.includes(x)), onlyS = inS.filter(x => !inR.includes(x));
    t.note(`Reshop flights ${inR.length}, V2 Search flights ${inS.length}; only in Search: ${onlyS.join(' ; ') || 'none'}`);
    t.ck('parity:subset', !onlyR.length, onlyR.length ? 'flights in Reshop but not in V2 Search: ' + onlyR.join(' ; ') : `every Reshop flight (${inR.length}) is in the V2 Search result`, { step: rs.alias, exp: 'every Reshop flight is also in V2 Search' });
  });
};
