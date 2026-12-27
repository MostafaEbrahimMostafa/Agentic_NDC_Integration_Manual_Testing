// Code-decided checks for one executed plan (AI guardrail G-2: sums and cross-step equality come from code).
// Every SPEC-backed check carries the SPEC text VERBATIM (quote) and a bare section id (specRef), because
// verify-evidence.js matches the quote against SPEC.md before a defect can be filed. Checks whose rule is not
// stated in SPEC carry src:'INFERRED' and can only ever become a question for the user, never a defect.

const Q = {
  A_STATUS: { specRef: '6.3', quote: '`bookingStatus` (via Retrieve) = a booked/confirmed status' },
  A_OFFER: { specRef: '6.3', quote: "`selectedOffer` on both Book's and Retrieve's responses should match (same `offerId`, same `priceDetails.totalAmount`)." },
  A_PAX: { specRef: '6.3', quote: '`passengersList` on Retrieve should match what was submitted (V1: at Book; V2: at AddPassenger) — same names, types, document numbers.' },
  B_STATE: { specRef: '6.3', quote: '`bookingStatus` = a held (not yet ticketed) status; `holdExpirationDate` present and in the future at the time of Retrieve.' },
  C_VOID: { specRef: '6.3', quote: 'a subsequent (manual, not scripted — §2.15) Retrieve should show a voided `bookingStatus`.' },
  C_WINDOW: { specRef: '6.3', quote: 'Voiding only succeeds within the window implied by `voidCapability`' },
  D_STATE: { specRef: '6.3', quote: '`bookingStatus` transitions from held to booked/confirmed; `pnr`/`bookingToken`/`gdsPNR` **unchanged** from Hold' },
  PRICE: { specRef: '2.1', quote: 'per passenger type: `sum(taxesAndFees[].amount.amount) == paxTotalTaxAmount.amount`' },
  FCK: { specRef: '6.4', quote: "the final booking price should equal FareCheck's re-priced total, not the pre-ancillary FareConfirm/AddPassenger-era total" },
  ANC: { specRef: '6.4', quote: '`passengersSelectedAncillaries` on Book/Hold/Retrieve should list exactly the ancillary codes selected at GetAncillary/FareCheck time' },
};

const a = x => x && typeof x === 'object' ? Number(x.amount) : Number(x);
const near = (x, y) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) < 0.01;
// simple JSONPath reader for the paths these checks emit: $.a.b[0].c (same syntax verify-evidence.js reads)
const get = (o, p) => p.replace(/^\$\.?/, '').replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean).reduce((v, k) => v == null ? undefined : v[k], o);

function judge(plan, st, readRequest) {
  const checks = [];
  const doc = al => ((st.steps[al] || {}).doc) || {};
  const ran = al => !!st.steps[al];
  const status = al => (st.steps[al] || {}).status;
  const last = st.hops.length ? st.hops[st.hops.length - 1] : null;
  // c(): one check. sev/field/example/impact feed the bug report if it becomes a defect.
  const c = (o) => checks.push(Object.assign({ src: 'SPEC' }, o));

  // ---------------- hop failures (chain broke on a product error)
  if (st.stop && st.stop.kind === 'product') c({ id: 'hop:' + st.stop.step, step: st.stop.step, path: '$status', ok: false, src: 'INFERRED', field: 'HTTP status',
    msg: `${st.stop.step} failed: ${st.stop.why}`, expectedText: 'HTTP 2xx so the flow can continue', sev: /^5/.test(String(status(st.stop.step))) ? 'High' : 'Medium' });

  // ---------------- price reconciliation on every priced booking step (SPEC 2.1)
  const priced = ['FareCheck', 'Book', 'Hold', 'PnrReprice', 'BookAfterHold', 'Retrieve', 'Retrieve_2'].filter(al => ran(al) && doc(al).selectedOffer);
  for (const al of priced) {
    const so = doc(al).selectedOffer;
    (so.passengerFareBreakdown || []).forEach((p, i) => {
      const sum = (p.taxesAndFees || []).reduce((s, t) => s + a(t.amount), 0);
      c({ id: `price:${al}:${i}`, step: al, path: `$.selectedOffer.passengerFareBreakdown[${i}].paxTotalTaxAmount.amount`, ok: near(sum, a(p.paxTotalTaxAmount)), ...Q.PRICE, field: 'paxTotalTaxAmount',
        msg: `${al} ${p.passengerTypeCode}: sum(taxesAndFees)=${sum} vs paxTotalTaxAmount=${a(p.paxTotalTaxAmount)}`, expectedText: String(sum), sev: 'High' });
    });
    const pd = so.priceDetails || {};
    const t2 = a(pd.totalBaseAmount) + a(pd.totalTaxAmount) + (a(pd.totalAncillariesAmount) || 0) + (a(pd.totalSelectedSeatsAmount) || 0);
    c({ id: `total:${al}`, step: al, path: '$.selectedOffer.priceDetails.totalAmount.amount', ok: near(t2, a(pd.totalAmount)), src: 'INFERRED', field: 'priceDetails.totalAmount',
      msg: `${al}: totalBase+totalTax+anc+seats=${t2} vs totalAmount=${a(pd.totalAmount)}`, expectedText: String(t2), sev: 'High' });
  }

  const fam = plan.family;
  const book = ran('Book') ? 'Book' : null, hold = ran('Hold') ? 'Hold' : null;
  // ---------------- Family A / C (Book ... Retrieve)
  if (!plan.fault && book && ran('Retrieve') && status('Retrieve') === 200) {
    const b = doc('Book'), r = doc('Retrieve');
    c({ id: 'A:bookingStatus', step: 'Retrieve', path: '$.bookingStatus', ok: /book|confirm|ticket/i.test(r.bookingStatus || ''), ...Q.A_STATUS, field: 'bookingStatus',
      msg: `Retrieve bookingStatus=${r.bookingStatus}`, expectedText: '"Booked"', sev: 'Medium' });
    c({ id: 'A:offerId', step: 'Retrieve', path: '$.selectedOffer.offerId', ok: (r.selectedOffer || {}).offerId === (b.selectedOffer || {}).offerId, ...Q.A_OFFER, field: 'selectedOffer.offerId',
      msg: `offerId Book=${(b.selectedOffer || {}).offerId} Retrieve=${(r.selectedOffer || {}).offerId}`, expectedText: JSON.stringify((b.selectedOffer || {}).offerId), sev: 'High' });
    const bt = a(get(b, 'selectedOffer.priceDetails.totalAmount')), rt = a(get(r, 'selectedOffer.priceDetails.totalAmount'));
    c({ id: 'A:total', step: 'Retrieve', path: '$.selectedOffer.priceDetails.totalAmount.amount', ok: near(bt, rt), ...Q.A_OFFER, field: 'priceDetails.totalAmount',
      msg: `totalAmount Book=${bt} Retrieve=${rt}`, expectedText: String(bt), sev: 'High' });
    const sent = readRequest('AddPassenger');
    if (sent && sent.passengersList) {
      const key = p => [((p.name || {}).first || ''), ((p.name || {}).last || ''), p.passengerTypeCode, ((p.travelDocument || {}).documentNumber || '')].join('|').toUpperCase();
      const want = Object.values(sent.passengersList).map(key).sort().join(';'), got = Object.values(r.passengersList || {}).map(key).sort().join(';');
      c({ id: 'A:passengers', step: 'Retrieve', path: '$.passengersList', ok: want === got, ...Q.A_PAX, field: 'passengersList',
        msg: want === got ? 'passengersList names/types/documents match AddPassenger' : 'passengersList differs from AddPassenger (names/types/documents)', expectedText: 'same names, types and document numbers as AddPassenger', sev: 'High' });
    }
  }
  // ---------------- Family B / D / E / F (Hold ... Retrieve)
  if (!plan.fault && hold && ran('Retrieve') && status('Retrieve') === 200) {
    const r = doc('Retrieve');
    c({ id: 'B:bookingStatus', step: 'Retrieve', path: '$.bookingStatus', ok: /hold|held/i.test(r.bookingStatus || ''), ...Q.B_STATE, field: 'bookingStatus',
      msg: `Retrieve bookingStatus=${r.bookingStatus}`, expectedText: '"OnHold"', sev: 'Medium' });
    const he = r.holdExpirationDate, at = (st.hops.find(h => h.alias === 'Retrieve') || {}).started_at;
    c({ id: 'B:holdExpirationDate', step: 'Retrieve', path: '$.holdExpirationDate', ok: !!he && Date.parse(he) > Date.parse(at), ...Q.B_STATE, field: 'holdExpirationDate',
      msg: `holdExpirationDate=${he} (Retrieve at ${at})`, expectedText: '"<ISO date-time later than the Retrieve time>"', sev: 'Medium', also: ['Hold response', 'PnrReprice response', 'all levels of the Retrieve body'] });
    if (ran('PnrReprice') && status('PnrReprice') === 200) {
      const h = a(get(doc('Hold'), 'selectedOffer.priceDetails.totalAmount')), p = a(get(doc('PnrReprice'), 'selectedOffer.priceDetails.totalAmount'));
      c({ id: 'B:noDrift', step: 'PnrReprice', path: '$.selectedOffer.priceDetails.totalAmount.amount', ok: near(h, p), src: 'INFERRED', field: 'priceDetails.totalAmount',
        msg: `price Hold=${h} PnrReprice=${p} (SPEC 6.3: a mismatch is not necessarily a bug)`, expectedText: String(h), sev: 'Low' });
    }
  }
  if (!plan.fault && hold && ran('BookAfterHold')) {
    c({ id: 'D:bookAfterHold', step: 'BookAfterHold', path: '$status', ok: status('BookAfterHold') === 200, ...Q.D_STATE, field: 'HTTP status', msg: `BookAfterHold HTTP ${status('BookAfterHold')}`, expectedText: '200', sev: 'High' });
    if (ran('Retrieve_2') && status('Retrieve_2') === 200) {
      const r2 = doc('Retrieve_2'), h = doc('Hold');
      c({ id: 'D:bookingStatus', step: 'Retrieve_2', path: '$.bookingStatus', ok: /book|confirm|ticket/i.test(r2.bookingStatus || ''), ...Q.D_STATE, field: 'bookingStatus', msg: `Retrieve after BookAfterHold bookingStatus=${r2.bookingStatus}`, expectedText: '"Booked"', sev: 'Medium' });
      for (const k of ['pnr', 'bookingToken', 'gdsPNR'])
        c({ id: 'D:' + k, step: 'Retrieve_2', path: '$.' + k, ok: r2[k] === h[k], ...Q.D_STATE, field: k, msg: `${k} unchanged from Hold: ${r2[k] === h[k]}`, expectedText: JSON.stringify(h[k]), sev: 'High' });
    }
  }
  // ---------------- Void (Family C / E)
  if (!plan.fault && ran('Void')) {
    const vc = (doc('BookAfterHold').voidCapability) || doc('Book').voidCapability;
    if (vc && vc !== 'VoidNotAllowed') c({ id: 'C:void', step: 'Void', path: '$status', ok: status('Void') === 200, ...Q.C_WINDOW, field: 'HTTP status', msg: `Void HTTP ${status('Void')} (voidCapability=${vc})`, expectedText: '200', sev: 'High' });
    if (ran('Retrieve_afterVoid')) {
      const rv = doc('Retrieve_afterVoid');
      c({ id: 'C:bookingStatus', step: 'Retrieve_afterVoid', path: '$.bookingStatus', ok: status('Retrieve_afterVoid') === 200 && /void|cancel/i.test(rv.bookingStatus || ''), ...Q.C_VOID, field: 'bookingStatus',
        msg: `Retrieve after Void: HTTP ${status('Retrieve_afterVoid')}, bookingStatus=${rv.bookingStatus}`, expectedText: '"Voided"', sev: 'Medium', also: ['whole Retrieve body at every level', 'Void response (voided, voidedTickets)'] });
    }
  }
  // ---------------- CancelAfterHold (Family F): SPEC 6.3 F is INFERRED/UNKNOWN
  if (!plan.fault && ran('CancelAfterHold')) {
    c({ id: 'F:cancel', step: 'CancelAfterHold', path: '$status', ok: status('CancelAfterHold') === 200, src: 'INFERRED', field: 'HTTP status', msg: `CancelAfterHold HTTP ${status('CancelAfterHold')}`, expectedText: '200', sev: 'Medium' });
    if (ran('Retrieve_afterCancel')) { const rc = doc('Retrieve_afterCancel');
      c({ id: 'F:bookingStatus', step: 'Retrieve_afterCancel', path: '$.bookingStatus', ok: status('Retrieve_afterCancel') === 200 && /cancel|void|terminat/i.test(rc.bookingStatus || ''), src: 'INFERRED', field: 'bookingStatus',
        msg: `Retrieve after CancelAfterHold: HTTP ${status('Retrieve_afterCancel')}, bookingStatus=${rc.bookingStatus}`, expectedText: '"Cancelled"', sev: 'Medium' }); }
  }
  // ---------------- enrichment (SPEC 6.4)
  const fin = ['BookAfterHold', 'Book', 'Hold'].find(al => ran(al) && status(al) === 200);
  if (!plan.fault && fin && ran('FareCheck') && status('FareCheck') === 200) {
    const f = a(get(doc('FareCheck'), 'selectedOffer.priceDetails.totalAmount')), b = a(get(doc(fin), 'selectedOffer.priceDetails.totalAmount'));
    c({ id: 'FCK:total', step: fin, path: '$.selectedOffer.priceDetails.totalAmount.amount', ok: near(f, b), ...Q.FCK, field: 'priceDetails.totalAmount', msg: `${fin} total=${b} vs FareCheck total=${f}`, expectedText: String(f), sev: 'High' });
  }
  if (!plan.fault && fin && st.selectedAnc && st.selectedAnc.length) {
    const txt = JSON.stringify(doc(fin).passengersSelectedAncillaries || {});
    const miss = st.selectedAnc.filter(code => !txt.includes(code));
    c({ id: 'ANC:codes', step: fin, path: '$.passengersSelectedAncillaries', ok: !miss.length, ...Q.ANC, field: 'passengersSelectedAncillaries',
      msg: miss.length ? `selected ancillary code(s) missing from ${fin}: ${miss.join(', ')}` : `all selected ancillary codes present in ${fin}`, expectedText: JSON.stringify(st.selectedAnc), sev: 'High' });
  }
  if (!plan.fault && fin && st.selectedSeats && st.selectedSeats.length) {
    const txt = JSON.stringify(doc(fin).passengersSelectedSeats || {}) + JSON.stringify(doc(fin).passengersSelectedAncillaries || {});
    const miss = st.selectedSeats.filter(s => !txt.includes(s));
    c({ id: 'SM:seats', step: fin, path: '$.passengersSelectedSeats', ok: !miss.length, src: 'INFERRED', field: 'passengersSelectedSeats',
      msg: miss.length ? `selected seat(s) missing from ${fin}: ${miss.join(', ')}` : `all selected seats present in ${fin}`, expectedText: JSON.stringify(st.selectedSeats), sev: 'High' });
  }
  // ---------------- injected faults (row expectations are UNKNOWN-status in SPEC -> INFERRED)
  if (plan.fault && st.fault) {
    const fa = st.fault, s = fa.status;
    if (fa.skipped) { /* BLOCKED, decided in run.js */ }
    else if (plan.fault === 'DOUBLE ACTION') {
      const dup = s >= 200 && s < 300 && fa.pnr && fa.firstPnr && fa.pnr !== fa.firstPnr;
      c({ id: 'fault:double', step: fa.alias, path: '$status', ok: !dup, src: 'INFERRED', field: 'HTTP status', msg: `second ${plan.target}: HTTP ${s}${dup ? ' created a second PNR' : ''}`, expectedText: 'rejected or idempotent (no second booking)', sev: 'High' });
    } else if (plan.fault === 'VOID NOTALLOWED') {
      c({ id: 'fault:voidNotAllowed', step: fa.alias, path: '$status', ok: s >= 400 && s < 500, ...Q.C_WINDOW, field: 'HTTP status', msg: `Void on voidCapability=VoidNotAllowed: HTTP ${s}`, expectedText: 'a 4xx rejection', sev: 'High' });
    } else {
      c({ id: 'fault:' + plan.fault, step: fa.alias, path: '$status', ok: s >= 400 && s < 500, src: 'INFERRED', field: 'HTTP status', msg: `${plan.target} with fault "${plan.fault}": HTTP ${s}`, expectedText: 'a 4xx rejection', sev: 'High' });
    }
  }

  const failed = checks.filter(x => !x.ok);
  let verdict = 'PASS', blocked = null;
  if (st.stop && st.stop.kind === 'env') { verdict = 'BLOCKED'; blocked = st.stop.why; }
  else if (st.fault && st.fault.skipped) { verdict = 'BLOCKED'; blocked = st.fault.skipped; }
  else if (failed.length) verdict = 'FAIL';
  else if (!checks.length) { verdict = 'BLOCKED'; blocked = 'no check could be evaluated (chain did not reach a judged step)'; }
  const specFail = failed.find(x => x.src === 'SPEC');
  return { verdict, blocked, checks, failed,
    expectation_source: verdict === 'FAIL' ? (specFail ? 'SPEC' : 'INFERRED') : undefined,
    expectation_quote: specFail ? specFail.quote : undefined,
    candidates: verdict === 'FAIL' ? failed.filter(x => x.src === 'SPEC') : [] };
}

module.exports = { judge, Q, get };
