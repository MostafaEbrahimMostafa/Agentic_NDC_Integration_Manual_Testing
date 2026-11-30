# Ajet — Supplier Knowledge

> Observed live behaviour and team know-how. Expected behaviour is in SPEC.md §4 and §2.16 — link, don't copy.
> **Every fact ends with `Last verified: <date> / <env> / <run key>`.** No live run exists yet for this
> supplier: facts below come from the feature owner and say so.
> Re-check any fact older than 14 days or from another host before relying on it.
> Never write here: keys, Client-Id, supplier usernames, passenger names, PNR/locator codes, raw payloads.

**Selectors:** unknown. The roster's TestData folder `EGY Ajet` suggests EGY. Ask before a run (CLAUDE.md rule 5).
**Hosts used:** unknown — see [../03_Technical/Environments.md](../03_Technical/Environments.md)
**Protocol / type:** IATA / XML / LCC (SPEC §4.1 row `AJet`)
**Overall status:** One of the three Reissue suppliers (SPEC §2.16). Not yet called by QA.

**Enum name:** `AJet`, selector `EGY`, from the split DTO doc examples (SPEC §2.16, *DTO 2026-11-29*). SPEC §4.5 lists the TestData folder `EGY Ajet`. Confirm the value with TC-CAPCHECK-SPLIT-POS-01 before the first run. — Last verified: not yet live (source: DTO rev 3, 2026-11-29)

## 1. Live capabilities

| Endpoint | V1 | V2 | Notes | Last verified |
|---|---|---|---|---|
| Hold | ? | ? | SPEC §4.6 row `EGY Ajet`: Hold = Supported; everything else Unknown. | not yet live |
| Booking chain (Search → Book / Hold → Retrieve) | ? | ? | Needed as the arrange chain for Reissue. | not yet live |
| Void | ? | ? | Needed for Reissue cleanup (Q22b). | not yet live |
| **Reissue** (Eligibility, Reshop, Reprice, Exchange) | n/a | Implemented | SPEC §2.16. Details in §3. | owner 2026-11-22, not yet live |
| **Reissue passenger split** (`isSplitSupported = true`) | n/a | Implemented | SPEC §2.16 "Passenger split". The only split-capable supplier so far. | DTO rev 3 2026-11-29, not yet live |

## 2. Carriers, routes and test data

- Routes: unknown. Pick Ajet routes from `Resources/Supplier Routes.md` or a plain V2 Search before a run. — Last verified: not yet live

## 3. Supplier rules (Reissue, from the feature owner 2026-11-22 and the split DTO doc 2026-11-29; not yet verified live)

- Eligibility always returns `isChangeable = true`. It does not evaluate the booking yet. — Last verified: not yet live (source: feature owner, 2026-11-22)
- Eligibility returns `isSplitSupported = true`. — Last verified: not yet live (source: DTO rev 3, 2026-11-29)
- AJet ignores `PaxRefID` in its reissue preview and always quotes and reissues every passenger of the PNR. To change some passengers, the API moves them to a new PNR (supplier call `doSplit`) at Exchange, right before the commit. — Last verified: not yet live (source: DTO rev 3, 2026-11-29)
- Reshop without `paxIds` must list every passenger of the booking with the same types and counts. With `paxIds` covering some passengers, it is a split reissue (rules in SPEC §2.16). — Last verified: not yet live (source: feature owner 2026-11-22; DTO rev 3, 2026-11-29)
- Without a split, Exchange keeps the same PNR (`originalPnr` null) and issues new ticket numbers. After a split, Exchange `pnr` is the new PNR and `originalPnr` the parent; the parent keeps the other passengers on the original flight. — Last verified: not yet live (source: feature owner 2026-11-22; DTO rev 3, 2026-11-29)
- Reprice calls the supplier: it runs the reissue preview on the parent PNR and changes nothing. The preview quotes every passenger as its own item; the API builds the quote from the selected passengers' items only. — Last verified: not yet live (source: DTO rev 3, 2026-11-29)
- The feature owner reports split runs on staging (1 of 2 and 2 of 3 passengers). QA has no logs for them. — Last verified: not yet live (source: DTO rev 3, 2026-11-29)
- Payment and a Reissue Lookup are out of QA scope. — Last verified: owner decision 2026-11-22

## 4. Known open defects

None yet (no run).

| Run key : Bug | Summary | Severity | Status at last check | Last verified |
|---|---|---|---|---|

## 5. Gotchas (how not to get false results)

- Run the Reissue suite for this supplier on its own. Send nothing to other suppliers (CLAUDE.md rule 4).
- After a split, two PNRs exist (parent and new). Capture the new PNR from the Exchange response (or from the 409 message, if the price changed after the split): it is the only place that names it. Void and list both PNRs in the Cleanup section.

## 6. Cleanup notes

- Leftover reissued tickets go in the run report's Cleanup section; never list codes here.

## 7. Run history

| Run key | Date | Env | Scope | Result (P/F/B) | Slug |
|---|---|---|---|---|---|
| — | — | — | No run yet | — | — |
