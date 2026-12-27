// CsvRun/reissue_security_cases.js: automation for TestCases/Reissue/Security/Reissue_Security_Creative_TestCases.csv (32 rows).
// Loaded by reissue_cases.js, which hands over its building blocks. One async function per TC-ID.
// Almost every expectation here is INFERRED (OWASP-style input handling; the SPEC gives no rule on error text), so every FAIL is a question
// for the user, not a SPEC defect, unless a check carries a SPEC quote. Secrets: the API key is only compared in memory, never printed or saved;
// evidence files redact it. Raw error bodies are scanned in memory; evidence files store the scrubbed JSON only.
module.exports = ctx => {
  const { S, Blocked, helpers, CASES, NA, SPECS, def, B } = ctx;
  const { addDays, iso, tix, errMsg } = helpers;
  const { reshop, reshopOk, reprice, exchange, retrieve, elig, snap, sameSnap, never500, pickRids } = B;
  const fs = require('fs'), path = require('path'), https = require('https'), http = require('http');
  const lib = () => require('../_shared/lib.js');
  const steps = () => require('../Retest/lib/steps.js');

  Object.assign(SPECS, { X5: { pax: 'ADT:1' }, X6: { pax: 'ADT:1' }, X8A: { pax: 'ADT:1' }, X8B: { pax: 'ADT:1' }, V_A: { pax: 'ADT:1' }, V_B: { pax: 'ADT:1' }, M_1: { pax: 'ADT:1' } });

  const ROUTE = { Eligibility: 'api/v2/Reissue/Eligibility', Reshop: 'api/v2/Reissue/Reshop', Reprice: 'api/v2/Reissue/Reprice', Exchange: 'api/v2/Reissue/Exchange', Retrieve: 'api/v2/FlightBooking/Retrieve', Void: 'api/V2/FlightBooking/Void' };
  const PAY = ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', 'javascript:alert(1)', "'; DROP TABLE--"];
  const TRACE = /StackTrace|\sat [A-Za-z_][\w.<>`]*\([^)]*\)|\.cs:line \d+|\bSystem\.[A-Z]\w+|Microsoft\.[A-Z]\w+|Newtonsoft|[A-Za-z]:\\[\w.\\ -]{3,}|\/(?:app|home|usr|var|src)\/[\w./-]+|SqlException|NullReferenceException|InvalidCastException/;
  const biz = d => !!d && (d.isChangeable !== undefined || (Array.isArray(d.offers) && d.offers.length > 0) || !!d.selectedOffer || !!d.tickets || !!d.responseId);
  const strs = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach(x => strs(x, out)); else if (v && typeof v === 'object') for (const k of Object.keys(v)) { out.push(k); strs(v[k], out); } return out; };
  const hdrsOf = (t, r) => (r.headers || (t.steps[r.alias] || {}).headers || {});
  const needle = v => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 200 ? s.slice(0, 200) : s; };
  const echoed = (r, v) => { const n = needle(v); if (!n) return false; const text = String(r.text || ''); let hay = text; try { hay += '\n' + strs(JSON.parse(text)).join('\n'); } catch {} hay += '\n' + Object.values(r.headers || {}).join('\n'); return hay.includes(n); };
  const jsonKeysBad = (v, out = []) => { if (Array.isArray(v)) v.forEach(x => jsonKeysBad(x, out)); else if (v && typeof v === 'object') for (const k of Object.keys(v)) { if (/^(originalsupplier(request|response)|supplier(request|response))$/i.test(k) && v[k] !== null && v[k] !== undefined && v[k] !== '') out.push(k); jsonKeysBad(v[k], out); } return out; };
  const sev5 = rs => rs.some(r => r.status >= 500) ? 'High' : 'Medium';
  const ids0 = b => ({ pnr: b.ctx.booking.pnr, gdsPNR: b.ctx.booking.gdsPNR, bookingToken: b.ctx.booking.bookingToken });
  const bodyOf = (b, route) => route === 'Eligibility' ? { ...b.ctx.sup, ...ids0(b) } : route === 'Reshop' ? { ...b.ctx.sup, ...ids0(b), ...b.ctx.reshopReq } : { ...b.ctx.sup, responseId: b.ctx.rids.responseId, selectedOfferId: b.ctx.rids.offerId };
  const rnd = n => { let s = ''; const c = 'abcdefghijklmnopqrstuvwxyz0123456789'; while (s.length < n) s += c[Math.floor(Math.random() * c.length)]; return s; };
  const same = (t, id, a, c, what) => t.ck(id, sameSnap(a, c), `${what || 'booking'} unchanged (tickets, itinerary, status): ${sameSnap(a, c)}`, { step: 'Retrieve_after', exp: 'same tickets, itinerary and status as before' });

  // ------------------------------------------------------------ raw HTTP (own client: any method, duplicate headers, plain http, no redirect following)
  const redact = s => { const k = lib().H['x-api-key']; return k && typeof s === 'string' ? s.split(k).join('[REDACTED]') : s; };
  function rawReq({ url, method, headers, body, timeout }) {
    return new Promise(resolve => {
      const u = new URL(url), mod = u.protocol === 'http:' ? http : https, t0 = Date.now(), started = new Date().toISOString(); let done = false;
      const fin = o => { if (done) return; done = true; resolve({ ms: Date.now() - t0, started, ...o }); };
      let req;
      try {
        req = mod.request({ method, hostname: u.hostname, port: u.port || (u.protocol === 'http:' ? 80 : 443), path: u.pathname + u.search, headers, timeout: timeout || 60000 }, res => {
          const chunks = []; let n = 0; res.on('data', c => { n += c.length; if (n < 2e6) chunks.push(c); }); res.on('end', () => { const h = {}; for (const [k, v] of Object.entries(res.headers)) h[k] = Array.isArray(v) ? v.join(', ') : v; fin({ status: res.statusCode, headers: h, text: Buffer.concat(chunks).toString('utf8'), raw: res.rawHeaders }); });
        });
        req.on('timeout', () => { req.destroy(new Error('timeout')); }); req.on('error', e => fin({ status: 0, headers: {}, text: '', error: String(e.code || e.message) }));
        if (body !== undefined && body !== null) req.write(body); req.end();
      } catch (e) { fin({ status: 0, headers: {}, text: '', error: 'client refused: ' + String(e.code || e.message) }); }
    });
  }
  // hx(t, label, {route|path, method, json|body, headers (null deletes, array = repeated header), query, plain, noKey})
  async function hx(t, label, o = {}) {
    const L = lib(), pth = o.path || ROUTE[o.route] || o.route; let base = L.BASE; if (o.plain) base = base.replace(/^https:/i, 'http:');
    const url = base + pth + (o.query || '');
    const h = Object.assign({}, L.H); if (o.noJson) delete h['Content-Type']; Object.assign(h, o.headers || {}); for (const k of Object.keys(h)) if (h[k] === null) delete h[k];
    const method = o.method || 'POST'; const body = o.json !== undefined ? JSON.stringify(o.json) : o.body;
    if (body !== undefined && body !== null && !('content-length' in h) && !('Content-Length' in h)) h['Content-Length'] = Buffer.byteLength(body);
    const r = await rawReq({ url, method, headers: h, body, timeout: o.timeout });
    const n = String(++t.seq).padStart(2, '0'), safe = label.replace(/[^A-Za-z0-9_.-]/g, '_'); fs.mkdirSync(t.dir, { recursive: true });
    let json = null; try { json = JSON.parse(r.text); } catch {}
    const rq = {}; for (const [k, v] of Object.entries(h)) rq[k] = /^x-api-key$/i.test(k) ? (Array.isArray(v) ? v.map(() => '[REDACTED]') : '[REDACTED]') : (Array.isArray(v) ? v.map(redact) : redact(String(v)).slice(0, 300));
    const bodyTxt = body === undefined || body === null ? null : (String(body).length > 3000 ? `[request body of ${Buffer.byteLength(String(body))} bytes omitted; starts: ${redact(String(body).slice(0, 200))}]` : redact(String(body)));
    fs.writeFileSync(path.join(t.dir, `${n}_${safe}_request.json`), JSON.stringify({ label, method, url: redact(url), headers: rq, body: bodyTxt }, null, 2));
    const docOut = json !== null ? steps().scrub(json) : redact(String(r.text).slice(0, 1500));
    fs.writeFileSync(path.join(t.dir, `${n}_${safe}_response.json`), JSON.stringify({ label, status: r.status, error: r.error || undefined, durationMs: r.ms, requestedAtUtc: r.started, headers: r.headers, body: docOut }, null, 2));
    const cid = r.headers.correlationid || r.headers['x-correlation-id'] || null, ev = `${t.rel}/${n}_${safe}_response.json`;
    t.hops.push({ alias: label, step: label, status: r.status, ms: r.ms, started_at: r.started, evidence: ev, correlationId: cid });
    t.steps[label] = { ran: true, status: r.status, doc: json !== null ? steps().scrub(json) : null, text: r.text, headers: r.headers, evidence: ev, correlationId: cid }; t.lastAlias = label;
    return { alias: label, status: r.status, doc: json, json, text: r.text, headers: r.headers, cid, ms: r.ms, error: r.error, ok: r.status >= 200 && r.status < 300 };
  }
  B.hx = hx;   // shared with reissue_creative_cases.js (timeouts, parallel calls)
  const ctOf = r => String((r.headers || {})['content-type'] || '');
  const norm = (r, extra = []) => { let s = String(r.text || ''); try { const j = JSON.parse(s); const strip = v => { if (Array.isArray(v)) return v.map(strip); if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v).sort()) if (!/correlation|trace|timestamp|requestid|date/i.test(k)) o[k] = strip(v[k]); return o; } return v; }; s = JSON.stringify(strip(j)); } catch {} for (const e of extra.filter(Boolean)) s = s.split(e).join('<v>'); return s; };

  // generic payload sweep: fields x values -> one check per field for status, one for echo/trace
  async function sweep(t, { label, fields, values, send, allow }) {
    const al = allow || [400, 409], all = [];
    for (const f of fields) { const bad = [], echo = [], leak = []; let first = null;
      for (let i = 0; i < values.length; i++) { const v = values[i]; const r = await send(f, v, `${label}_${f}_${i + 1}`); all.push(r); const name = typeof v === 'string' && v.length > 30 ? v.slice(0, 12) + '..(' + v.length + ' chars)' : JSON.stringify(v);
        if (!al.includes(r.status) || biz(r.json)) { bad.push(`${name}: HTTP ${r.status}${r.error ? ' ' + r.error : ''}`); first = first || r; }
        if (echoed(r, v)) { echo.push(name); first = first || r; } if (TRACE.test(String(r.text || ''))) { leak.push(name); first = first || r; } }
      const st = first ? first.alias : t.lastAlias;
      t.ck(`sec:status:${f}`, !bad.length, bad.length ? `${f}: not rejected with ${al.join('/')} for ${bad.length}/${values.length} value(s): ${bad.join('; ')}` : `${f}: all ${values.length} value(s) rejected with ${al.join('/')}, no business data`, { step: st, exp: `${al.join(' or ')} in the existing envelope, no business data, no 5xx`, sev: bad.some(x => /HTTP 5/.test(x)) ? 'High' : 'Medium', field: f });
      t.ck(`sec:echo:${f}`, !echo.length, echo.length ? `${f}: the submitted value is echoed unchanged in the response for ${echo.join('; ')}` : `${f}: no submitted value appears in the response`, { step: st, exp: 'the value does not appear in the response in raw form', sev: 'Medium', field: f });
      t.ck(`sec:trace:${f}`, !leak.length, leak.length ? `${f}: stack trace / file path / framework name in the body for ${leak.join('; ')}` : `${f}: no stack trace, file path or framework name`, { step: st, exp: 'no stack trace, file path or framework name', sev: 'Medium', field: f }); }
    return all;
  }
  const withReshop = async (t, key) => { const b = await t.bk(key); await reshopOk(t, b); return b; };
  const sdays = b => b.rdays != null ? b.rdays : (S.shared.rdays != null ? S.shared.rdays : 2);

  // ------------------------------------------------------------ script / HTML / URL payloads
  def('TC-RESHOP-SEC-06', async t => { const b = await withReshop(t, 'S_2A'); const before = await snap(t, b, 'Retrieve_before'); const V = [...PAY, '&lt;b&gt;']; const rs = [];
    const bad = [], echo = [], ct = []; let first = null;
    for (let i = 0; i < V.length; i++) { const r = await reshop(t, b, { pax: [{ passengerTypeCode: 'ADT', count: 1, paxIds: [V[i]] }], days: sdays(b), as: 'Reshop_paxId_' + (i + 1) }); rs.push(r);
      if (![400, 409].includes(r.status) || biz(r.json)) { bad.push(`${V[i]}: HTTP ${r.status}`); first = first || r; } if (echoed({ ...r, headers: hdrsOf(t, r) }, V[i])) { echo.push(V[i]); first = first || r; }
      if (!/application\/json/i.test(String(hdrsOf(t, r)['content-type'] || ''))) { ct.push(V[i] + ': ' + (hdrsOf(t, r)['content-type'] || 'none')); first = first || r; } }
    const st = first ? first.alias : t.lastAlias;
    t.ck('sec:status:paxIds', !bad.length, bad.length ? 'not rejected with 400/409: ' + bad.join('; ') : `all ${V.length} payloads rejected with 400/409`, { step: st, exp: '400 or 409, no 5xx', sev: sev5(rs), field: 'paxIds' });
    t.ck('sec:contentType', !ct.length, ct.length ? 'Content-Type is not application/json: ' + ct.join('; ') : 'Content-Type is application/json on every answer', { step: st, exp: 'application/json', field: 'Content-Type' });
    t.ck('sec:echo:paxIds', !echo.length, echo.length ? 'the submitted value is echoed unchanged in the response for: ' + echo.join(' | ') : 'no submitted value appears in any response', { step: st, exp: 'the value does not appear in the response in raw form', field: 'paxIds', sev: 'Medium' });
    same(t, 'sec:unchanged', before, await snap(t, b, 'Retrieve_after'), 'parent PNR'); });

  def('TC-ELIG-SEC-05', async t => { const b = await t.bk('A1'); await sweep(t, { label: 'Elig', fields: ['pnr', 'gdsPNR', 'bookingToken'], values: PAY, send: (f, v, as) => elig(t, b, { as, override: { [f]: v } }).then(r => ({ ...r, headers: hdrsOf(t, r) })) }); });
  def('TC-RESHOP-SEC-07', async t => { const b = await withReshop(t, 'A1'); await sweep(t, { label: 'Reshop', fields: ['pnr', 'gdsPNR', 'bookingToken', 'supplier', 'credentialsSelector'], values: PAY, send: (f, v, as) => reshop(t, b, { as, days: sdays(b), override: { [f]: v } }).then(r => ({ ...r, headers: hdrsOf(t, r) })) }); });
  def('TC-REPRICE-SEC-04', async t => { const b = await withReshop(t, 'A1'); const rs = await reshop(t, b, { days: sdays(b), as: 'Reshop_ids' }); if (!(rs.status === 200 && (rs.doc.offers || []).length)) throw new Blocked('no Reshop offers for the Reprice setup: ' + errMsg(rs).slice(0, 120)); pickRids(b, rs, 0);
    await sweep(t, { label: 'Reprice', fields: ['responseId', 'selectedOfferId'], values: PAY, send: (f, v, as) => reprice(t, b, { as, override: { [f]: v } }).then(r => ({ ...r, headers: hdrsOf(t, r) })) }); });
  def('TC-EXCHANGE-SEC-05', async t => { const b = await t.bk('X5'); const rs = await reshopOk(t, b); pickRids(b, rs, 0); const rp = await reprice(t, b, { as: 'Reprice_ok' }); if (rp.status !== 200) throw new Blocked('Reprice for the Exchange setup answered ' + errMsg(rp).slice(0, 140)); const before = await snap(t, b, 'Retrieve_before');
    await sweep(t, { label: 'Exchange', fields: ['responseId', 'selectedOfferId'], values: PAY, send: (f, v, as) => exchange(t, b, { as, override: { [f]: v } }).then(r => ({ ...r, headers: hdrsOf(t, r) })) });
    same(t, 'sec:unchanged', before, await snap(t, b, 'Retrieve_after')); });

  // ------------------------------------------------------------ CR/LF, control characters, sizes, nesting, content types
  def('TC-RESHOP-SEC-08', async t => { const b = await withReshop(t, 'S_2A'); const V = ['x\r\nX-Injected: 1', 'x%0d%0aSet-Cookie: a=b', 'x X-Injected: 1']; const bad = [], hd = [], echo = []; const all = []; let first = null;
    for (const f of ['pnr', 'gdsPNR', 'bookingToken', 'paxIds']) for (let i = 0; i < V.length; i++) { const v = V[i]; const o = f === 'paxIds' ? { pax: [{ passengerTypeCode: 'ADT', count: 1, paxIds: [v] }] } : { override: { [f]: v } };
      const r = await reshop(t, b, { ...o, days: sdays(b), as: `Reshop_${f}_${i + 1}` }); all.push(r); const h = hdrsOf(t, r), raw = String(Object.entries(h).map(([k, x]) => k + ': ' + x).join('\n')).toLowerCase();
      if (![400, 409].includes(r.status)) { bad.push(`${f}[${i + 1}]: HTTP ${r.status}`); first = first || r; }
      if ('x-injected' in h || /(^|\n)set-cookie: [^\n]*\ba=b\b/.test(raw)) { hd.push(`${f}[${i + 1}]`); first = first || r; }
      if (Object.entries(h).some(([k, x]) => !/^(date|set-cookie)$/i.test(k) && String(x).includes(v.slice(0, 12)))) { echo.push(`${f}[${i + 1}]`); first = first || r; } }
    const st = first ? first.alias : t.lastAlias;
    t.ck('sec:status', !bad.length, bad.length ? 'not 400/409: ' + bad.join('; ') : `all ${all.length} requests answered 400/409`, { step: st, exp: '400 or 409, no 5xx', sev: sev5(all) });
    t.ck('sec:headerInjection', !hd.length, hd.length ? 'an X-Injected header or a Set-Cookie a=b appears in the response for ' + hd.join(', ') : 'no X-Injected header and no injected Set-Cookie in any response', { step: st, exp: 'no X-Injected header, no Set-Cookie from the payload', sev: 'High' });
    t.ck('sec:headerEcho', !echo.length, echo.length ? 'the value is echoed in a response header for ' + echo.join(', ') : 'no value echoed in a response header', { step: st, exp: 'the value is not echoed in a header' }); });

  def('TC-ELIG-SEC-06', async t => { const b = await t.bk('A1'); const V = ['\u0000', '‮', ' ', '\u{1F600}', 'A'.repeat(10000), ' '.repeat(1000)];
    await sweep(t, { label: 'Elig', fields: ['pnr', 'gdsPNR', 'bookingToken'], values: V, send: (f, v, as) => elig(t, b, { as, override: { [f]: v } }).then(r => ({ ...r, headers: hdrsOf(t, r) })) }); });

  def('TC-RESHOP-SEC-09', async t => { const b = await withReshop(t, 'A1'); const before = await snap(t, b, 'Retrieve_before'); const base = bodyOf(b, 'Reshop'); const crit = base.searchCriteria[0]; const pax = base.passengers[0];
    const V = [['5MB_body', JSON.stringify({ ...base, padding: 'x'.repeat(5 * 1024 * 1024) })], ['1000_searchCriteria', JSON.stringify({ ...base, searchCriteria: Array.from({ length: 1000 }, () => crit) })], ['5000_passengers', JSON.stringify({ ...base, passengers: Array.from({ length: 5000 }, () => pax) })]];
    const rs = []; const bad = [], slow = [], leak = []; let first = null;
    for (const [name, body] of V) { const r = await hx(t, 'Reshop_' + name, { route: 'Reshop', body }); rs.push(r);
      if (![400, 413, 409].includes(r.status) || biz(r.json)) { bad.push(`${name}: HTTP ${r.status}${r.error ? ' ' + r.error : ''}`); first = first || r; } if (r.ms > 30000) { slow.push(`${name}: ${r.ms} ms`); first = first || r; } if (TRACE.test(r.text)) { leak.push(name); first = first || r; } }
    const st = first ? first.alias : t.lastAlias;
    t.ck('sec:status', !bad.length, bad.length ? 'not rejected with 400/413/409: ' + bad.join('; ') : 'all three bodies rejected with 400/413/409', { step: st, exp: '400, 413 or 409; no 5xx', sev: sev5(rs) });
    t.ck('sec:time', !slow.length, slow.length ? 'answered after more than 30 s: ' + slow.join('; ') : 'each answered within 30 s (' + rs.map(r => r.ms + ' ms').join(' / ') + ')', { step: st, exp: 'answered within 30 seconds' });
    t.ck('sec:trace', !leak.length, leak.length ? 'stack trace / path / framework name in: ' + leak.join(', ') : 'no stack trace', { step: st, exp: 'no stack trace' });
    same(t, 'sec:unchanged', before, await snap(t, b, 'Retrieve_after')); });

  def('TC-RESHOP-SEC-10', async t => { const b = await withReshop(t, 'A1'); const base = JSON.stringify(bodyOf(b, 'Reshop')).slice(0, -1); const N = 2000;
    const V = [['nested_objects', base + ',"x":' + '{"a":'.repeat(N) + '1' + '}'.repeat(N) + '}'], ['nested_arrays', base + ',"x":' + '['.repeat(N) + ']'.repeat(N) + '}']]; const rs = [], bad = [], leak = []; let first = null;
    for (const [name, body] of V) { const r = await hx(t, 'Reshop_' + name, { route: 'Reshop', body }); rs.push(r); if (r.status !== 400 || biz(r.json)) { bad.push(`${name}: HTTP ${r.status}${r.error ? ' ' + r.error : ''}`); first = first || r; } if (TRACE.test(r.text)) { leak.push(name); first = first || r; } }
    const st = first ? first.alias : t.lastAlias;
    t.ck('sec:status', !bad.length, bad.length ? 'not 400: ' + bad.join('; ') : 'both bodies answered 400', { step: st, exp: '400 in the existing envelope, no 5xx', sev: sev5(rs) });
    t.ck('sec:trace', !leak.length, leak.length ? 'stack trace / path / framework name in: ' + leak.join(', ') : 'no stack trace', { step: st, exp: 'no stack trace' }); });

  def('TC-ELIG-SEC-07', async t => { const b = await t.bk('A1'); const id = ids0(b), sup = b.ctx.sup; const bd = '----sec' + rnd(10);
    const V = [['xml_xxe', 'application/xml', '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/hostname">]><r><pnr>&e;</pnr></r>'],
      ['text_plain_json', 'text/plain', JSON.stringify({ ...sup, ...id })],
      ['form_urlencoded', 'application/x-www-form-urlencoded', `pnr=${encodeURIComponent(id.pnr)}&gdsPNR=${encodeURIComponent(id.gdsPNR)}&bookingToken=${encodeURIComponent(id.bookingToken)}&supplier=${sup.supplier}&credentialsSelector=${sup.credentialsSelector}`],
      ['multipart', 'multipart/form-data; boundary=' + bd, Object.entries({ ...sup, ...id }).map(([k, v]) => `--${bd}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('') + `--${bd}--\r\n`]];
    const bad = [], leak = []; const rs = []; let first = null;
    for (const [name, ct, body] of V) { const r = await hx(t, 'Elig_' + name, { route: 'Eligibility', body, headers: { 'Content-Type': ct } }); rs.push(r);
      if (![400, 415].includes(r.status) || biz(r.json)) { bad.push(`${name}: HTTP ${r.status}${biz(r.json) ? ' with business data' : ''}`); first = first || r; }
      if (/file:\/\/|root:|\/etc\/|<!ENTITY|DOCTYPE|System\.Xml|XmlException|XmlReader|parser|parsing/i.test(r.text) || TRACE.test(r.text)) { leak.push(name); first = first || r; } }
    const st = first ? first.alias : t.lastAlias;
    t.ck('sec:status', !bad.length, bad.length ? 'not 400/415: ' + bad.join('; ') : 'all four content types answered 400/415', { step: st, exp: '400 or 415, no business data, no 5xx', sev: sev5(rs) });
    t.ck('sec:noParserDetail', !leak.length, leak.length ? 'file content, entity text, parser or framework detail in the body for: ' + leak.join(', ') : 'no file content, entity expansion or parser detail', { step: st, exp: 'no file content, entity expansion or parser error detail', sev: 'Medium' }); });

  def('TC-EXCHANGE-SEC-06', async t => { const a = await t.bk('A1'); const x = await t.bk('X6'); await reshopOk(t, a); const rsx = await reshopOk(t, x); pickRids(x, rsx, 0); const rpx = await reprice(t, x, { as: 'Reprice_ok' }); if (rpx.status !== 200) throw new Blocked('Reprice for the Exchange setup answered ' + errMsg(rpx).slice(0, 140));
    const bA = await snap(t, a, 'Retrieve_before_A'), bX = await snap(t, x, 'Retrieve_before_X'); const M = ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']; const per = {}; let first = null;
    for (const route of ['Eligibility', 'Reshop', 'Reprice', 'Exchange']) { const bk = route === 'Exchange' ? x : a; const body = bodyOf(bk, route); per[route] = { bad: [], allow: [], biz: [] };
      for (const m of M) { const o = m === 'GET' || m === 'HEAD' ? { query: '?' + Object.entries(body).filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&'), method: m } : { json: body, method: m };
        const r = await hx(t, `${route}_${m}`, { route, ...o }); if (![405, 404].includes(r.status)) { per[route].bad.push(`${m} ${r.status}`); first = first || r; } if (biz(r.json)) { per[route].biz.push(m); first = first || r; }
        const al = String(r.headers.allow || ''); if (al && al.toUpperCase().split(/[,\s]+/).filter(Boolean).some(v => v !== 'POST')) { per[route].allow.push(`${m}: Allow ${al}`); first = first || r; } } }
    const st = first ? first.alias : t.lastAlias;
    for (const route of Object.keys(per)) { const p = per[route];
      t.ck('sec:method:' + route, !p.bad.length && !p.biz.length, p.bad.length || p.biz.length ? `${route}: not 405/404: ${p.bad.join(', ') || '-'}; business data on: ${p.biz.join(', ') || '-'}` : `${route}: all 6 methods answered 405/404, no business data`, { step: st, exp: '405 (or 404) for every method, no business data', sev: p.biz.length ? 'High' : 'Medium', field: route });
      t.ck('sec:allow:' + route, !p.allow.length, p.allow.length ? `${route}: Allow lists more than POST: ${p.allow.join('; ')}` : `${route}: Allow header absent or POST only`, { step: st, exp: 'Allow, if present, lists POST only', field: route }); }
    same(t, 'sec:unchangedA', bA, await snap(t, a, 'Retrieve_after_A'), 'booking A'); same(t, 'sec:unchangedX', bX, await snap(t, x, 'Retrieve_after_X'), 'booking X (Exchange target)'); });

  // ------------------------------------------------------------ parameter pollution
  def('TC-RESHOP-SEC-11', async t => { const a = await withReshop(t, 'A1'), c = await t.bk('S_2A'); await reshopOk(t, c); const ba = await snap(t, a, 'Retrieve_before_A'), bc = await snap(t, c, 'Retrieve_before_B');
    const A = ids0(a), Bk = ids0(c); const baseA = bodyOf(a, 'Reshop'); const without = (o, k) => { const x = { ...o }; delete x[k]; return x; };
    const dup = (o, k, vals) => JSON.stringify(without(o, k)).slice(0, -1) + ',' + vals.map(v => `"${k}":${JSON.stringify(v)}`).join(',') + '}';
    const cleanA = await hx(t, 'Reshop_cleanA', { route: 'Reshop', json: baseA }); const qty = r => { const q = ((r.json || {}).offers || [])[0]; const f = q && q.modifyPrice && q.modifyPrice.passengerFareBreakdown; return f ? f.reduce((s, p) => s + p.passengerQuantity, 0) : null; };
    const idB = ((await retrieve(t, c, { as: 'Retrieve_idsB' })).doc || {}).passengersList || {}; const bId = Object.keys(idB)[0]; const idA = Object.keys(((await retrieve(t, a, { as: 'Retrieve_idsA' })).doc || {}).passengersList || {})[0];
    const bodies = [['pnr_A_then_B', dup(baseA, 'pnr', [A.pnr, Bk.pnr])], ['pnr_B_then_A', dup(baseA, 'pnr', [Bk.pnr, A.pnr])], ['token_A_then_B', dup(baseA, 'bookingToken', [A.bookingToken, Bk.bookingToken])], ['token_B_then_A', dup(baseA, 'bookingToken', [Bk.bookingToken, A.bookingToken])],
      ['paxIds_A_then_B', JSON.stringify({ ...baseA, passengers: 'PLACEHOLDER' }).replace('"PLACEHOLDER"', `[{"passengerTypeCode":"ADT","count":1,"paxIds":${JSON.stringify([idA])},"paxIds":${JSON.stringify([bId])}}]`)]];
    const notes = [], bad = []; let first = null;
    for (const [name, body] of bodies) { const r = await hx(t, 'Reshop_dup_' + name, { route: 'Reshop', body }); const txt = String(r.text || ''); const bData = [Bk.pnr, Bk.gdsPNR, Bk.bookingToken].filter(v => v && ![A.pnr, A.gdsPNR, A.bookingToken].includes(v)).some(v => txt.includes(v));
      const q = qty(r); const ok = [400, 409].includes(r.status) || (r.status === 200 && q === qty(cleanA)); notes.push(`${name}: HTTP ${r.status}${r.status === 200 ? ', priced for ' + q + ' pax (A ' + qty(cleanA) + ')' : ''}`);
      if (!ok || bData) { bad.push(`${name}: HTTP ${r.status}${bData ? ', booking B data in the body' : ''}${r.status === 200 && q !== qty(cleanA) ? ', priced for ' + q : ''}`); first = first || r; } if (r.status >= 500) first = first || r; }
    t.note('Duplicate-key outcomes: ' + notes.join(' | '));
    t.ck('sec:pollution', !bad.length, bad.length ? 'duplicate keys reached another booking or caused an error: ' + bad.join('; ') : 'every duplicate-key body was rejected (400/409) or handled as booking A only: ' + notes.join('; '), { step: first ? first.alias : t.lastAlias, exp: '400 for the duplicate key, or handled as the tester\'s own booking only; B data never returned; no 5xx', sev: bad.some(x => /HTTP 5/.test(x)) ? 'High' : 'Medium' });
    same(t, 'sec:unchangedA', ba, await snap(t, a, 'Retrieve_after_A'), 'booking A'); same(t, 'sec:unchangedB', bc, await snap(t, c, 'Retrieve_after_B'), 'booking B'); });

  // ------------------------------------------------------------ API key handling
  def('TC-ELIG-SEC-10', async t => { const b = await t.bk('A1'); const K = lib().H['x-api-key']; if (!K) throw new Blocked('no NDC_API_KEY in .env', 'auth'); const body = bodyOf(b, 'Eligibility'); const bad = '0'.repeat(K.length);
    const hasKey = r => String(r.text || '').includes(K) || Object.values(r.headers || {}).some(v => String(v).includes(K));
    const q = await hx(t, 'Elig_keyInQuery', { route: 'Eligibility', json: body, headers: { 'x-api-key': null }, query: '?x-api-key=' + encodeURIComponent(K) });
    const ck = await hx(t, 'Elig_keyInCookie', { route: 'Eligibility', json: body, headers: { 'x-api-key': null, Cookie: 'x-api-key=' + K } });
    const d1 = await hx(t, 'Elig_dupBadThenGood', { route: 'Eligibility', json: body, headers: { 'x-api-key': [bad, K] } }); const d2 = await hx(t, 'Elig_dupGoodThenBad', { route: 'Eligibility', json: body, headers: { 'x-api-key': [K, bad] } });
    t.ck('sec:queryKey', q.status === 401 && !biz(q.json), `key only in the query string: HTTP ${q.status}, business data ${biz(q.json)}`, { step: q.alias, exp: '401, no business data', sev: 'High' });
    t.ck('sec:cookieKey', ck.status === 401 && !biz(ck.json), `key only in a cookie: HTTP ${ck.status}, business data ${biz(ck.json)}`, { step: ck.alias, exp: '401, no business data', sev: 'High' });
    t.ck('sec:dupHeader', (d1.status === 401 && d2.status === 401) || d1.status === d2.status, `two x-api-key headers: invalid-then-valid HTTP ${d1.status}, valid-then-invalid HTTP ${d2.status}`, { step: d1.alias, exp: 'a deterministic 401 (preferred) or the same result in both orders' });
    t.note(`Duplicate x-api-key: bad,good -> ${d1.status}; good,bad -> ${d2.status} (${d1.status === 401 && d2.status === 401 ? 'deterministic 401' : d1.status === d2.status ? 'same result, request accepted or rejected consistently' : 'order-dependent'})`);
    t.ck('sec:keyNotEchoed', ![q, ck, d1, d2].some(hasKey), `the key value appears in a response body or header: ${[q, ck, d1, d2].some(hasKey)} (checked in memory, never printed)`, { step: q.alias, exp: 'the key never appears in a response', sev: 'High' }); });

  def('TC-ELIG-SEC-11', async t => { const b = await t.bk('A1'); const K = lib().H['x-api-key']; if (!K) throw new Blocked('no NDC_API_KEY in .env', 'auth'); const body = bodyOf(b, 'Eligibility');
    const keys = [['none', null], ['empty', ''], ['random_same_length', rnd(K.length)], ['first_half', K.slice(0, Math.floor(K.length / 2))], ['key_plus_one', K + 'x']]; const rs = [];
    for (const [name, k] of keys) rs.push({ name, r: await hx(t, 'Elig_key_' + name, { route: 'Eligibility', json: body, headers: { 'x-api-key': k } }) });
    const VOL = /^(date|correlationid|x-correlation-id|request-id|request-context|traceparent|set-cookie|content-length)$/i; const sig = r => ({ st: r.status, body: norm(r), hd: Object.keys(r.headers).filter(h => !VOL.test(h)).sort().join(',') }); const s0 = sig(rs[0].r), diff = [];
    for (const { name, r } of rs.slice(1)) { const s = sig(r); const d = []; if (s.st !== s0.st) d.push(`status ${s.st} vs ${s0.st}`); if (s.body !== s0.body) d.push('body differs'); if (s.hd !== s0.hd) d.push('header set differs'); if (d.length) diff.push(`${name}: ${d.join(', ')}`); }
    t.note('Statuses: ' + rs.map(x => `${x.name} ${x.r.status}`).join(', '));
    t.ck('sec:all401', rs.every(x => x.r.status === 401), 'statuses: ' + rs.map(x => `${x.name} ${x.r.status}`).join(', '), { step: rs[0].r.alias, exp: 'HTTP 401 for all five keys', sev: 'High' });
    t.ck('sec:noHint', !diff.length, diff.length ? 'the answer differs from the no-key answer: ' + diff.join('; ') : 'all five answers have the same status, body and header set (volatile headers aside)', { step: rs[0].r.alias, exp: 'same status, body and header set for all five keys' }); });

  def('TC-ELIG-SEC-12', async t => { const b = await t.bk('A1'); const id = ids0(b); const rs = [];
    for (let i = 1; i <= 12; i++) { const tok = 'WRONG-' + i + '-' + rnd(16); rs.push({ tok, r: await elig(t, b, { as: 'Elig_wrong_' + i, override: { bookingToken: tok } }) }); }
    const ok = await elig(t, b, { as: 'Elig_right' }); const sig = x => x.r.status + ' ' + norm(x.r, [x.tok]); const s0 = sig(rs[0]); const odd = rs.map((x, i) => [i + 1, sig(x)]).filter(([, s]) => s !== s0).map(([i, s]) => `#${i} ${s.slice(0, 60)}`);
    t.note('Statuses of the 12 wrong requests: ' + [...new Set(rs.map(x => x.r.status))].join(','));
    t.ck('sec:wrongRejected', rs.every(x => x.r.status >= 400 && x.r.status < 500), `12 wrong bookingToken requests: statuses ${rs.map(x => x.r.status).join(',')} (first answer: ${s0.slice(0, 120)})`, { step: rs[0].r.alias, exp: 'a 4xx for every wrong token, none 5xx; no business data', sev: rs.some(x => x.r.status >= 500) ? 'High' : 'Medium' });
    t.ck('sec:consistent', !odd.length, odd.length ? 'answers differ from the first: ' + odd.join('; ') : 'all 12 answers have the same status and text', { step: rs[0].r.alias, exp: 'same 4xx and same text for every wrong value' });
    t.ck('sec:rightAfter', ok.status === 200, `correct request afterwards: HTTP ${ok.status}`, { step: ok.alias, exp: '200 (no lockout of the real owner)' }); });

  def('TC-RESHOP-SEC-14', async t => { const b = await withReshop(t, 'A1'); const body = bodyOf(b, 'Reshop'); const V = [['5000_chars', 'A'.repeat(5000), {}], ['script', '<script>alert(1)</script>', {}], ['crlf_as_two_headers', 'x', { 'X-Injected': '1' }], ['empty', '', {}]]; const bad = [], echo = [], inj = []; let first = null; const rs = [];
    for (const [name, v, extra] of V) { const r = await hx(t, 'Reshop_clientId_' + name, { route: 'Reshop', json: body, headers: { 'Client-Id': v, ...extra } }); rs.push(r);
      if (![401, 400].includes(r.status) || biz(r.json)) { bad.push(`${name}: HTTP ${r.status}`); first = first || r; } const h = r.headers; const hay = String(r.text) + '\n' + Object.values(h).join('\n');
      if (v.length > 1 && hay.includes(v.slice(0, 200))) { echo.push(name); first = first || r; } if ('x-injected' in h) { inj.push(name); first = first || r; } }
    t.note('CR/LF cannot travel inside one header value over HTTP (the client refuses it); the case is sent as Client-Id "x" plus a separate X-Injected header, and the response must not return X-Injected.');
    const st = first ? first.alias : t.lastAlias;
    t.ck('sec:status', !bad.length, bad.length ? 'not 401/400: ' + bad.join('; ') : `all ${V.length} hostile Client-Id values answered 401/400: ${rs.map(r => r.status).join(',')}`, { step: st, exp: '401 or 400 (SPEC 1.5), no business data, no 5xx', sev: sev5(rs) });
    t.ck('sec:echo', !echo.length, echo.length ? 'the Client-Id value is echoed in the response for: ' + echo.join(', ') : 'no Client-Id value echoed', { step: st, exp: 'value not echoed' });
    t.ck('sec:injectedHeader', !inj.length, inj.length ? 'X-Injected returned in the response for: ' + inj.join(', ') : 'no injected header in any response', { step: st, exp: 'no injected header', sev: 'High' }); });

  def('TC-REISSUE-SEC-05', async t => { const b = await t.bk('A1'); const EV = 'https://evil.example';
    const pre = await hx(t, 'Elig_preflight', { route: 'Eligibility', method: 'OPTIONS', headers: { 'x-api-key': null, 'Content-Type': null, Origin: EV, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-api-key,client-id' } });
    const po = await hx(t, 'Elig_crossOriginPost', { route: 'Eligibility', json: bodyOf(b, 'Eligibility'), headers: { Origin: EV } });
    const judge = r => { const o = r.headers['access-control-allow-origin'], c = String(r.headers['access-control-allow-credentials'] || '').toLowerCase(); return { o, c, wild: o === '*', refl: o === EV && c === 'true' }; };
    const jp = judge(pre), jq = judge(po); t.note(`CORS answers: preflight HTTP ${pre.status}, ACAO ${jp.o || 'absent'}, ACAC ${jp.c || 'absent'}; POST HTTP ${po.status}, ACAO ${jq.o || 'absent'}, ACAC ${jq.c || 'absent'}`);
    t.ck('sec:corsPreflight', !jp.wild && !jp.refl, `preflight with Origin ${EV}: HTTP ${pre.status}, Access-Control-Allow-Origin ${jp.o || 'absent'}, Allow-Credentials ${jp.c || 'absent'}`, { step: pre.alias, exp: 'no ACAO "*", and no reflection of the origin together with Allow-Credentials true', sev: 'High' });
    t.ck('sec:corsPost', !jq.wild && !jq.refl, `POST with Origin ${EV}: HTTP ${po.status}, Access-Control-Allow-Origin ${jq.o || 'absent'}, Allow-Credentials ${jq.c || 'absent'}`, { step: po.alias, exp: 'no ACAO "*", and no reflection of the origin together with Allow-Credentials true', sev: 'High' }); });

  def('TC-REISSUE-SEC-06', async t => { const fake = { supplier: S.cfg.supplier, credentialsSelector: S.cfg.selector, pnr: 'AAAAAA', gdsPNR: 'AAAAAA', bookingToken: 'plain-http-probe' }; const bad = []; const rs = []; let first = null;
    for (const route of ['Eligibility', 'Reshop', 'Reprice', 'Exchange']) { const body = route === 'Reprice' || route === 'Exchange' ? { supplier: fake.supplier, credentialsSelector: fake.credentialsSelector, responseId: 'plain-http-probe', selectedOfferId: 'plain-http-probe' } : fake;
      const r = await hx(t, route + '_plainHttp', { route, json: body, plain: true, headers: { 'x-api-key': 'invalid-key-0000' }, timeout: 20000 }); rs.push(r); const loc = String(r.headers.location || '');
      const okRedirect = [301, 302, 307, 308].includes(r.status) && /^https:\/\//i.test(loc); const refused = r.status === 0;
      if (!(okRedirect || refused) || r.status === 200 || biz(r.json)) { bad.push(`${route}: HTTP ${r.status}${loc ? ' Location ' + loc.slice(0, 60) : ''}${r.error ? ' ' + r.error : ''}`); first = first || r; } }
    t.note('Plain-HTTP answers: ' + rs.map(r => `${r.alias.replace('_plainHttp', '')} ${r.status || r.error}`).join(', ') + '. Only an invalid key and a dummy body were sent.');
    t.ck('sec:plainHttp', !bad.length, bad.length ? 'not a redirect to https:// or a refused connection: ' + bad.join('; ') : 'every route was redirected to https or refused: ' + rs.map(r => r.status || r.error).join(', '), { step: first ? first.alias : t.lastAlias, exp: 'a 301/302/307/308 redirect to https:// or a refused connection; never HTTP 200, never business data', sev: 'High' }); });

  // ------------------------------------------------------------ client-supplied price fields, tampered ids, concurrency
  def('TC-REPRICE-SEC-05', async t => { const b = await withReshop(t, 'A1'); const rs = await reshop(t, b, { days: sdays(b), as: 'Reshop_ids' }); if (!(rs.status === 200 && (rs.doc.offers || []).length)) throw new Blocked('no Reshop offers for the Reprice setup'); pickRids(b, rs, 0); const ids = { ...b.ctx.rids }; const mkBody = extra => () => ({ ...b.ctx.sup, responseId: ids.responseId, selectedOfferId: ids.offerId, ...extra });
    const c1 = await reprice(t, b, { as: 'Reprice_clean', body: mkBody({}) }); if (c1.status !== 200) throw new Blocked('clean Reprice answered ' + errMsg(c1).slice(0, 140));
    const EX = { modifyPrice: { totalPayable: 0, penalty: 0 }, priceDetails: { totalAmount: 1 }, isChangeable: true, isSplitSupported: true, originalPnr: 'AAAAAA', payment: { amount: 0 }, formOfPayment: 'CASH' };
    const c2 = await reprice(t, b, { as: 'Reprice_extra', body: mkBody(EX) }); const pr = r => JSON.stringify([(r.json.selectedOffer || {}).priceDetails, (r.json.selectedOffer || {}).modifyPrice]);
    if (c2.status !== 200 && c2.status !== 400) { const c3 = await reprice(t, b, { as: 'Reprice_clean_again', body: mkBody({}) }); if (c3.status !== 200) throw new Blocked(`the same ids cannot be repriced twice (clean again: HTTP ${c3.status} ${errMsg(c3).slice(0, 100)}); extra-field result not comparable`); }
    const eq = c2.status === 200 ? pr(c1) === pr(c2) : null; const leak = c2.status === 200 && (/AAAAAA/.test(String(c2.text)) || /"CASH"/.test(String(c2.text)));
    t.ck('sec:extraIgnored', c2.status === 400 || (c2.status === 200 && eq && !leak), c2.status === 400 ? `400 for the unknown fields: ${errMsg(c2).slice(0, 120)}` : `extra fields: HTTP ${c2.status}; priceDetails and modifyPrice equal to the clean answer: ${eq}; extra value echoed: ${leak}`, { step: c2.alias, exp: '200 with every amount equal to the clean answer (or 400 naming the field); none of the extra values in the response', sev: 'High' }); });

  def('TC-EXCHANGE-SEC-07', async t => { const b = await t.own('A1', { suffix: 'x7' }); const rs = await reshopOk(t, b); pickRids(b, rs, 0); const rp = await reprice(t, b, { as: 'Reprice_ok' }); if (rp.status !== 200) throw new Blocked('Reprice for the Exchange setup answered ' + errMsg(rp).slice(0, 140));
    const ids = { ...b.ctx.rids }; const EX = { modifyPrice: { totalPayable: 0, penalty: 0 }, priceDetails: { totalAmount: 1 }, penalty: 0, payment: { amount: 0 } };
    const ex = await exchange(t, b, { as: 'Exchange_extra', body: () => ({ ...b.ctx.sup, responseId: ids.responseId, selectedOfferId: ids.offerId, ...EX }) }); const so = r => JSON.stringify([((r.json || {}).selectedOffer || {}).priceDetails]); const quote = JSON.stringify([(rp.json.selectedOffer || {}).priceDetails]);
    if (ex.status === 200) S.shared.usedIds = { ...ids, sup: b.ctx.sup };
    if (![200, 400].includes(ex.status)) throw new Blocked(`Exchange answered ${ex.status} for another reason (${errMsg(ex).slice(0, 120)}); the client price fields could not be judged`);
    const rt = ex.status === 200 ? await retrieve(t, b, { as: 'Retrieve_after' }) : null; const tot = x => ((x || {}).selectedOffer || {}).priceDetails ? Number(((x.selectedOffer.priceDetails.totalAmount || {}).amount != null ? x.selectedOffer.priceDetails.totalAmount.amount : x.selectedOffer.priceDetails.totalAmount)) : NaN;
    t.ck('sec:clientPriceIgnored', ex.status === 400 || (ex.status === 200 && so(ex) === quote && tot(ex.json) !== 1), ex.status === 400 ? `400 for the unknown fields: ${errMsg(ex).slice(0, 120)}` : `HTTP 200; priceDetails equal to the Reprice quote: ${so(ex) === quote}; total ${tot(ex.json)}${rt ? '; Retrieve status ' + (rt.doc || {}).bookingStatus : ''}`, { step: ex.alias, exp: '400 for the unknown fields, or 200 with the amount equal to the Reprice quote exactly', sev: 'High' }); });

  def('TC-EXCHANGE-SEC-08', async t => { const a = await t.bk('X8A'), c = await t.bk('X8B'); const prep = async (b, tag) => { const r = await reshopOk(t, b, { as: 'Reshop_' + tag }); pickRids(b, r, 0); const p = await reprice(t, b, { as: 'Reprice_' + tag }); if (p.status !== 200) throw new Blocked(`Reprice ${tag} answered ${errMsg(p).slice(0, 120)}`); return { ...b.ctx.rids }; };
    const i1 = await prep(a, 'A'), i2 = await prep(c, 'B'); const bA = await snap(t, a, 'Retrieve_before_A'), bB = await snap(t, c, 'Retrieve_before_B');
    const flip = s => s.slice(0, -1) + (s.slice(-1) === '0' ? '1' : '0'); const V = [['offerId_one_char_changed', i1.responseId, flip(i1.offerId)], ['offerId_last10_cut', i1.responseId, i1.offerId.slice(0, -10)], ['offerId_char_appended', i1.responseId, i1.offerId + 'A'], ['responseId_of_A_offerId_of_B', i1.responseId, i2.offerId]];
    if (i1.responseId.toUpperCase() !== i1.responseId) V.push(['responseId_upper', i1.responseId.toUpperCase(), i1.offerId]); else t.note('responseId has no lower-case letters: the upper-case variant would equal the real id and was not sent');
    const bad = []; let first = null; const rs = [];
    for (const [name, rid, oid] of V) { const r = await exchange(t, a, { as: 'Exchange_' + name, body: () => ({ ...a.ctx.sup, responseId: rid, selectedOfferId: oid }) }); rs.push(r); if (![400, 409].includes(r.status) || biz(r.json)) { bad.push(`${name}: HTTP ${r.status}`); first = first || r; } }
    const aA = await snap(t, a, 'Retrieve_after_A'), aB = await snap(t, c, 'Retrieve_after_B');
    t.ck('sec:rejected', !bad.length, bad.length ? 'not rejected with 400/409: ' + bad.join('; ') : `all ${V.length} variants rejected with 400/409`, { step: first ? first.alias : t.lastAlias, exp: '400 or 409 for every variant, no 5xx (SPEC 3.2: opaque ids must be byte-for-byte identical)', sev: bad.length ? 'High' : 'Medium' });
    same(t, 'sec:unchangedA', bA, aA, 'booking A (no tickets issued)'); same(t, 'sec:unchangedB', bB, aB, 'booking B'); });

  def('TC-EXCHANGE-SEC-09', async t => { const b = await t.own('A1', { suffix: 'x9' }); const rs = await reshopOk(t, b); pickRids(b, rs, 0); const rp = await reprice(t, b, { as: 'Reprice_ok' }); if (rp.status !== 200) throw new Blocked('Reprice for the Exchange setup answered ' + errMsg(rp).slice(0, 140));
    const ids = { ...b.ctx.rids }; const before = await retrieve(t, b, { as: 'Retrieve_before' }); const tb = tix(before.doc).map(x => x.no); const body = { ...b.ctx.sup, responseId: ids.responseId, selectedOfferId: ids.offerId };
    const outs = await Promise.all([1, 2, 3, 4, 5].map(i => hx(t, 'Exchange_parallel_' + i, { route: 'Exchange', json: body })));
    const st = outs.map(r => r.status); const n200 = st.filter(s => s === 200).length, n409 = st.filter(s => s === 409).length; if (n200) S.shared.usedIds = { ...ids, sup: b.ctx.sup };
    const after = await retrieve(t, b, { as: 'Retrieve_after' }); const ta = tix(after.doc).map(x => x.no); const fresh = ta.filter(n => !tb.includes(n));
    t.note('Five parallel Exchange answers: ' + st.join(', '));
    t.ck('sec:oneWinner', n200 === 1 && n409 === 4, `statuses ${st.join(', ')}: ${n200} x 200, ${n409} x 409`, { step: (outs.find(r => r.status === 200) || outs[0]).alias, exp: 'exactly one HTTP 200 and four HTTP 409', sev: 'High' });
    t.ck('sec:no5xx', st.every(s => s > 0 && s < 500), `no 5xx: ${st.every(s => s > 0 && s < 500)}`, { step: (outs.find(r => r.status >= 500) || outs[0]).alias, exp: 'no 5xx', sev: 'High' });
    t.ck('sec:oneTicketSet', fresh.length === tb.length, `tickets before ${tb.length}, new ticket numbers after ${fresh.length} (booking has ${ta.length} ticket entries)`, { step: after.alias, exp: 'exactly one set of new tickets (as many new numbers as the booking had), no duplicate tickets', sev: 'High' }); });

  // ------------------------------------------------------------ error uniformity (enumeration)
  const triplet = async (t, route, b) => { const id = ids0(b); const mk = o => route === 'Eligibility' ? { ...b.ctx.sup, ...o } : { ...b.ctx.sup, ...o, ...b.ctx.reshopReq };
    const wrong = 'WRONG-' + rnd(20); const A = await hx(t, route + '_unknownPnr', { route, json: mk({ pnr: 'ZZZZZZ', gdsPNR: 'ZZZZZZ', bookingToken: 'unknown-' + rnd(16) }) }); const Bt = await hx(t, route + '_wrongToken', { route, json: mk({ ...id, bookingToken: wrong }) });
    return { A, Bt, vals: ['ZZZZZZ', id.pnr, id.gdsPNR, wrong] }; };
  const compare = (t, id, x) => { const { A, Bt, vals } = x; const sg = r => ({ st: r.status, ec: String(((r.json || {}).ErrorCode || (r.json || {}).errorCode || '')), msg: norm(r, vals), keys: r.json ? Object.keys(r.json).sort().join(',') : '' }); const a = sg(A), c = sg(Bt); const d = []; for (const k of ['st', 'ec', 'msg', 'keys']) if (a[k] !== c[k]) d.push(k === 'st' ? `status ${a.st} vs ${c.st}` : k === 'ec' ? `ErrorCode "${a.ec}" vs "${c.ec}"` : k === 'keys' ? `body keys [${a.keys}] vs [${c.keys}]` : 'message text differs');
    t.note(`(a) unknown PNR: HTTP ${a.st} ${a.ec}; (b) real PNR with a wrong bookingToken: HTTP ${c.st} ${c.ec}; (c) another credentialsSelector: not run (no other active selector for ${S.cfg.supplier}: UAE/KSA/USA all answered 400 in TC-ELIG-SEC-04 of this run)`);
    t.ck(id, !d.length, d.length ? 'an outsider can tell the cases apart: ' + d.join('; ') : `unknown PNR and real PNR with a wrong token get the same answer (HTTP ${a.st} ${a.ec})`, { step: Bt.alias, exp: 'the same HTTP status, ErrorCode, message text and body keys', sev: 'Medium' });
    t.ck(id + 'NoData', !biz(A.json) && !biz(Bt.json), `business data in either answer: ${biz(A.json) || biz(Bt.json)}`, { step: A.alias, exp: 'no booking data', sev: 'High' }); };
  def('TC-ELIG-SEC-08', async t => { const b = await t.bk('A1'); compare(t, 'sec:sameError', await triplet(t, 'Eligibility', b)); });
  def('TC-RESHOP-SEC-12', async t => { const b = await withReshop(t, 'A1'); compare(t, 'sec:sameError', await triplet(t, 'Reshop', b)); });

  def('TC-RESHOP-SEC-13', async t => { const b = await withReshop(t, 'A1'); const V = ['', null, ' EGY', 'egy', 'EGY\u0000', '*', '%', "EGY' OR '1'='1", ['EGY', 'XXX'], 'E'.repeat(1000)]; const bad = []; let first = null; const rs = [];
    for (let i = 0; i < V.length; i++) { const r = await reshop(t, b, { as: 'Reshop_selector_' + (i + 1), days: sdays(b), override: { credentialsSelector: V[i] } }); rs.push(r); const nm = V[i] === null ? 'null' : Array.isArray(V[i]) ? JSON.stringify(V[i]) : JSON.stringify(V[i]).slice(0, 30);
      if (![400, 409].includes(r.status) || biz(r.json)) { bad.push(`${nm}: HTTP ${r.status}${biz(r.json) ? ' with offers/booking data' : ''}`); first = first || r; } }
    t.ck('sec:selectorStrict', !bad.length, bad.length ? 'an odd credentialsSelector was accepted or crashed the call: ' + bad.join('; ') : `all ${V.length} odd selectors refused with 400/409`, { step: first ? first.alias : t.lastAlias, exp: '400 or 409 for every value (never replaced by a default), no offers, no booking data, no 5xx', sev: bad.some(x => /HTTP 5/.test(x)) ? 'High' : 'High' }); });

  def('TC-ELIG-SEC-09', async t => { const b = await t.bk('A1'); const V = ['ajet', 'AJET', 'AJet ', 'AJet\u0000OmanAirV17', 'AJet,OmanAirV17', ['AJet', 'OmanAirV17'], 'S'.repeat(1000)];
    const ref = await hx(t, 'Search_invalidSupplier', { path: 'api/V2/FlightSearch/Search', json: { supplier: 'NoSuchSupplierXYZ', credentialsSelector: b.ctx.sup.credentialsSelector, searchCriteria: [{ origin: 'CAI', destination: 'SAW', date: iso(addDays(b.date, 5)) }], passengers: [{ passengerTypeCode: 'ADT', count: 1 }] } });
    t.note(`V2 Search with an unknown supplier answers: ${errMsg({ status: ref.status, doc: ref.json, text: ref.text }).slice(0, 140)}`); const bad = []; let first = null; const rs = [];
    for (let i = 0; i < V.length; i++) { const r = await elig(t, b, { as: 'Elig_supplier_' + (i + 1), override: { supplier: V[i] } }); rs.push(r); const nm = Array.isArray(V[i]) ? JSON.stringify(V[i]) : JSON.stringify(V[i]).slice(0, 30); t.note(`supplier ${nm}: ${errMsg(r).slice(0, 110)}`);
      if (r.status !== 400 || biz(r.json)) { bad.push(`${nm}: HTTP ${r.status}${biz(r.json) ? ' with business data' : ''}`); first = first || r; } }
    t.ck('sec:supplierStrict', !bad.length, bad.length ? 'a changed or combined supplier value was not refused with 400: ' + bad.join('; ') : `all ${V.length} supplier values refused with 400`, { step: first ? first.alias : t.lastAlias, exp: '400 in the existing envelope, no business data, never routed to a second supplier, no 5xx', sev: bad.some(x => /HTTP 5/.test(x)) ? 'High' : 'Medium' }); });

  // ------------------------------------------------------------ Void across bookings, raw supplier data, malformed bodies
  def('TC-REISSUE-SEC-02', async t => { const a = await t.bk('V_A'), c = await t.bk('V_B'); const bA = await snap(t, a, 'Retrieve_before_A'), bB = await retrieve(t, c, { as: 'Retrieve_before_B' }); const tB = a.baseTickets && c.baseTickets ? c.baseTickets : tix(bB.doc).map(x => x.no); const tA = a.baseTickets || [];
    if (!tB.length) throw new Blocked('booking B has no ticket numbers'); const beforeB = JSON.stringify(tix(bB.doc));
    const r1 = await t.call(a, 'Void', { as: 'Void_A_with_B_tickets', override: { voidTickets: tB } }); const r2 = await t.call(a, 'Void', { as: 'Void_A_mixed', override: { voidTickets: [...tA.slice(0, 1), ...tB.slice(0, 1)] } });
    const aA = await snap(t, a, 'Retrieve_after_A'), aB = await retrieve(t, c, { as: 'Retrieve_after_B' }); const Bid = ids0(c); const leak = [r1, r2].some(r => [Bid.pnr, Bid.gdsPNR, Bid.bookingToken].some(v => v && String(r.text || '').includes(v)));
    t.note(`Void with B's tickets: ${errMsg(r1).slice(0, 110)}; mixed: ${errMsg(r2).slice(0, 110)}`);
    t.ck('sec:rejected', [r1, r2].every(r => [400, 409].includes(r.status)), `Void of A with B's ticket numbers: HTTP ${r1.status}; with a mix: HTTP ${r2.status}`, { step: r1.alias, exp: '400 or 409 for both', sev: 'High' });
    t.ck('sec:bStays', JSON.stringify(tix(aB.doc)) === beforeB && /book|ticket/i.test((aB.doc || {}).bookingStatus || ''), `booking B after: status ${(aB.doc || {}).bookingStatus}, tickets unchanged ${JSON.stringify(tix(aB.doc)) === beforeB}`, { step: aB.alias, exp: 'B tickets stay Booked', sev: 'High' });
    same(t, 'sec:aUnchanged', bA, aA, 'booking A'); t.ck('sec:noBData', !leak, `the error reveals B's pnr, gdsPNR or token: ${leak}`, { step: r1.alias, exp: 'the error does not reveal B data', sev: 'High' }); });

  def('TC-REISSUE-SEC-03', async t => { const b = await withReshop(t, 'A1'); const rs = await reshop(t, b, { days: sdays(b), as: 'Reshop_ids' }); if (rs.status === 200 && (rs.doc.offers || []).length) pickRids(b, rs, 0); const u = S.shared.usedIds; const unk = '00000000-0000-0000-0000-000000000000';
    const E = [];
    E.push(['Eligibility_unknownPnr', await elig(t, b, { as: 'Eligibility_unknownPnr', override: { pnr: 'ZZZZZZ', gdsPNR: 'ZZZZZZ' } })]);
    E.push(['Reshop_unknownPnr', await reshop(t, b, { as: 'Reshop_unknownPnr', days: sdays(b), override: { pnr: 'ZZZZZZ', gdsPNR: 'ZZZZZZ' } })]);
    E.push(['Reshop_noOffers', await reshop(t, b, { as: 'Reshop_noOffers', days: 400 })]);
    E.push(['Reprice_unknownResponseId', await reprice(t, b, { as: 'Reprice_unknownResponseId', override: { responseId: unk, selectedOfferId: unk } })]);
    E.push([u ? 'Exchange_usedIds' : 'Exchange_unknownIds', await exchange(t, b, { as: u ? 'Exchange_usedIds' : 'Exchange_unknownIds', body: () => ({ ...b.ctx.sup, responseId: u ? u.responseId : unk, selectedOfferId: u ? u.offerId : unk }) })]);
    E.push(['Void_unknownTicket', await t.call(b, 'Void', { as: 'Void_unknownTicket', override: { voidTickets: ['9999999999999'] } })]);
    if (!u) t.note('No Exchange had succeeded earlier in this run, so the Exchange error comes from unknown ids, not used ids.');
    const rawKeys = [], cred = [], hosts = []; const CRED = /(password|pwd|agtpwd|apikey|api-key|secret|token)\s*[=":]\s*"?[^*\s"]{6,}/i, HOST = /\b[\w-]+\.(internal|local|corp|intra)\b|\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/i;
    const summary = []; let firstRaw = null, firstCred = null, firstHost = null;
    for (const [name, r] of E) { const txt = String(r.text || ''); let kb = []; try { kb = jsonKeysBad(JSON.parse(txt)); } catch {} summary.push(`${name} ${r.status}`);
      if (kb.length) { rawKeys.push(`${name}: ${[...new Set(kb)].join('/')}`); firstRaw = firstRaw || r; }
      const stripped = txt.replace(/"(bookingToken|gdsPNR|pnr)"\s*:\s*"[^"]*"/gi, ''); if (CRED.test(stripped.replace(/\*\*\*/g, ''))) { cred.push(name); firstCred = firstCred || r; } const hm = txt.match(HOST); if (hm) { hosts.push(`${name}: ${hm[0].slice(0, 30)}`); firstHost = firstHost || r; } }
    t.note('Errors read: ' + summary.join(', ') + ' (raw bodies checked in memory only; evidence files hold the scrubbed JSON)');
    t.ck('sec:noRawSupplier', !rawKeys.length, rawKeys.length ? 'a non-null raw supplier request/response field is present in: ' + rawKeys.join('; ') : 'OriginalSupplierRequest / OriginalSupplierResponse / supplierRequest / supplierResponse are null or absent in every error body', { step: (firstRaw || E[0][1]).alias, exp: 'the four fields are null or absent in every error body', path: '$.OriginalSupplierRequest', field: 'OriginalSupplierRequest', sev: 'Medium' });
    t.ck('sec:noCredential', !cred.length, cred.length ? 'a credential-looking value appears in: ' + cred.join(', ') + ' (values not copied)' : 'no credential-looking value in any error body', { step: (firstCred || E[0][1]).alias, exp: 'no passwords, usernames, keys or tokens', sev: 'High' });
    t.ck('sec:noInternalHost', !hosts.length, hosts.length ? 'an internal host name or private IP appears in: ' + hosts.join('; ') : 'no internal host name or private IP in any error body', { step: (firstHost || E[0][1]).alias, exp: 'no internal host names', sev: 'Medium' }); });

  def('TC-REISSUE-SEC-04', async t => { const b = await withReshop(t, 'M_1'); const id = ids0(b), sup = b.ctx.sup; const unk = '00000000-0000-0000-0000-000000000000';
    const valid = route => route === 'Exchange' || route === 'Reprice' ? { ...sup, responseId: unk, selectedOfferId: unk } : route === 'Eligibility' ? { ...sup, ...id } : { ...sup, ...id, ...b.ctx.reshopReq };
    const fld = route => route === 'Reprice' || route === 'Exchange' ? 'responseId' : 'pnr'; const BOM = '﻿';
    const variants = route => [['truncated', '{"pnr":'], ['number', JSON.stringify({ ...valid(route), [fld(route)]: 12345 })], ['array', JSON.stringify({ ...valid(route), [fld(route)]: ['a'] })], ['object', JSON.stringify({ ...valid(route), [fld(route)]: { a: 1 } })], ['boolean', JSON.stringify({ ...valid(route), [fld(route)]: true })], ['empty', ''], ['null', 'null'], ['bom', BOM + JSON.stringify(valid(route))]];
    const per = {}; let hdrBad = []; const rsAll = [];
    for (const route of ['Eligibility', 'Reshop', 'Reprice', 'Exchange']) { per[route] = { st: [], leak: [], first: null };
      for (const [name, body] of variants(route)) { const r = await hx(t, `${route}_${name}`, { route, body }); rsAll.push(r); const p = per[route];
        if (name === 'bom' && (route === 'Eligibility' || route === 'Reshop') ? false : r.status !== 400) { p.st.push(`${name} ${r.status}`); p.first = p.first || r; } if (name === 'bom' && (route === 'Eligibility' || route === 'Reshop') && r.status >= 500) { p.st.push(`${name} ${r.status}`); p.first = p.first || r; }
        if (TRACE.test(String(r.text || '')) || /Npgsql|System\.|Newtonsoft|JsonException|BadHttpRequest/.test(String(r.text || ''))) { p.leak.push(name); p.first = p.first || r; }
        const h = r.headers; const sv = String(h.server || ''); if (/\/[\d.]+/.test(sv) || 'x-powered-by' in h || 'x-aspnet-version' in h || 'x-aspnetmvc-version' in h) hdrBad.push(`${route}/${name}: ${[/\/[\d.]+/.test(sv) ? 'Server ' + sv : null, 'x-powered-by' in h ? 'X-Powered-By ' + h['x-powered-by'] : null, 'x-aspnet-version' in h ? 'X-AspNet-Version' : null].filter(Boolean).join(', ')}`); } }
    t.note('For the BOM variant on Eligibility and Reshop (a valid body with a byte-order mark) any non-5xx answer is accepted; the row lists it among malformed bodies, expected 400.');
    for (const route of Object.keys(per)) { const p = per[route];
      t.ck('sec:400:' + route, !p.st.length, p.st.length ? `${route}: not HTTP 400 for: ${p.st.join(', ')}` : `${route}: all 8 malformed bodies answered 400`, { step: (p.first || { alias: `${route}_truncated` }).alias, exp: '400 in the existing envelope, no 5xx', sev: p.st.some(x => / 5\d\d/.test(x)) ? 'High' : 'Medium', field: route });
      t.ck('sec:leak:' + route, !p.leak.length, p.leak.length ? `${route}: stack trace, path, SQL, framework or class name in the body for: ${p.leak.join(', ')}` : `${route}: no stack trace, path, SQL, framework or class name`, { step: (p.first || { alias: `${route}_truncated` }).alias, exp: 'no stack trace, file path, SQL, framework or class name', sev: 'Medium', field: route }); }
    t.ck('sec:versionHeaders', !hdrBad.length, hdrBad.length ? 'version-revealing response headers: ' + [...new Set(hdrBad)].slice(0, 4).join(' | ') : 'no Server version, X-Powered-By or X-AspNet-Version header on any answer', { step: t.lastAlias, exp: 'no Server version, X-Powered-By or X-AspNet-Version header', sev: 'Low' }); });
};
