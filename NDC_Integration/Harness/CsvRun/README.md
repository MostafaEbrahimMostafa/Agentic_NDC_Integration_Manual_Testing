# CsvRun — one pipeline for a V2 test-case CSV

Runs rows of a V2 test-case CSV (e.g. `TestCases/_Generic/TestCases_V2.csv`) against a live host and
carries every SPEC-backed FAIL through the defect gate to a filed bug report. It replaces the
per-run scratch scripts (exec / judge / findings / bugs) used before 2026-11-22.

It reuses, and does not copy:
`Retest/lib/steps.js` (V2 chain + ID chaining), `_shared/lib.js` (transport, key from `.env`),
`_shared/recorder.js` (run JSONL + live MD), `Retest/registry.js` (Bug Registry),
`.claude/Skills/_shared/scripts/verify-evidence.js` and `validate-output.js`, and the
`Generate_QA_Report` renderers.

## Pipeline

| # | Command | What it does |
|---|---|---|
| 0 | `run.js plan --csv <f> --rows <sel> --supplier S [--allow-booking --allow-void]` | Dry run: chain per row, or why it is BLOCKED. No API call. |
| 1 | `run.js run --csv <f> --rows <sel> --supplier S --selector C --host <url> --env <name> [--allow-booking] [--allow-void] [--route DXB-MCT] [--offset 30] [--pax ADT:1] [--scope Tag] [--build "<RC>"]` | Mints the slug, opens the log, runs each row sequentially, judges it in code, logs one `test_case` line per TC-ID plus cleanup lines. Re-running with `--slug` resumes (logged TCs are skipped). |
| 2 | `run.js repro --slug <slug>` | For every SPEC-backed FAIL: a second run from a fresh Search, then a second-opinion prompt per reproduced check in `out/<slug>/second-opinion/`. |
| 3 | *(Claude)* | One **fresh** `general-purpose` sub-agent per `*.prompt.txt` (never a fork, never the first verdict). Save its JSON reply unchanged as `<same name>.answer.json`. |
| 4 | `run.js defects --slug <slug>` | Logs `finding kind:"defect"` lines (verbatim SPEC quote, both repro records, the second opinion) and prints the `verify-evidence.js` gate. |
| 5 | `run.js bugs --slug <slug>` | For each **FILE** gate: links to an existing registry row (same `[check:<id>]` tag, or same API + field) or adds a new `NDC-BUG-nnnn`, then writes `Artifacts/BugReports/<slug>/BUG-NN_<API>_<field>/` (report + `requests-responses/`) and the README index. |
| 6 | `run.js propose --slug <slug> --tc <TC> --section 2.10 --old "<verbatim SPEC text>" --new "<text>"` | Logs a pending SPEC proposal only if `--old` occurs exactly once in SPEC.md. Decide it with `Update_Spec_From_Findings`. |
| 7 | `run.js close --slug <slug>` | Phase end, `run_end`, renders MD + HTML + Time Breakdown, runs the evidence gate and the output validator, prints counts and the Cleanup list. |

`--rows`: `all`, `first:N`, `ids:A,B`, `range:a-b` (1-based).

## What is checked (`checks.js`)

Every SPEC-backed check carries the SPEC text verbatim and a bare section id, so the defect gate can
verify it. Checks without a SPEC rule are `INFERRED`: their FAILs are questions for the user, never defects.

| Check | Source |
|---|---|
| Family A: Retrieve `bookingStatus` booked; offerId + total equal Book; passengers equal AddPassenger | SPEC §6.3 A |
| Family B: Retrieve `bookingStatus` held; `holdExpirationDate` present and in the future | SPEC §6.3 B |
| Family C/E: Void 200 when `voidCapability` allows it; Retrieve after Void shows a voided status | SPEC §6.3 C |
| Family D/E: BookAfterHold 200, booked status, pnr/bookingToken/gdsPNR unchanged from Hold | SPEC §6.3 D |
| Family F: CancelAfterHold and the Retrieve after it | INFERRED (SPEC §6.3 F is UNKNOWN) |
| Per pax: sum(taxesAndFees) == paxTotalTaxAmount at every priced step | SPEC §2.1 |
| FareCheck total == final booking total; selected ancillary codes on the booking | SPEC §6.4 |
| Totals add up, PnrReprice drift, seats on the booking, hop failures, injected faults | INFERRED |

## What is BLOCKED (`plan.js`) and why

- Endpoint rows (`RowType` other than `Flow`): not automated yet.
- Rows that name another supplier, and fault `CROSS ID`: supplier-only scope (CLAUDE.md rule 4).
- `POST EXPIRY` and "wait past holdExpirationDate" rows: need hours of waiting; run by hand.
- Fault classes without an injector. Implemented: `STALE ADDPAX`, `MISMATCH TRIPLET`, `DOUBLE ACTION`,
  `VOID NOTALLOWED`, `HOLD NONHOLDABLE`. Add one in `plan.js` `FAULTS` + `run.js` `execPlan` + `checks.js`.
- Booking / Void chains without `--allow-booking` / `--allow-void` (CLAUDE.md rule 2).
- No usable offer after date shifts (`steps.js`, rule 10) or a 502/503/504/transport error.

## Outputs

- `Artifacts/Logs/<slug>.jsonl|.md|.html|_TimeBreakdown.html|_evidence.md`, raw calls in `Artifacts/Logs/<slug>_raw/<TC>[_repro2]/`
  (x-api-key and supplier payloads redacted).
- `Artifacts/BugReports/<slug>/`, `Artifacts/Registry/Bug_Registry.csv`.
- `Harness/CsvRun/out/<slug>/` (git-ignored): `config.json`, `state/<TC>.json`, `second-opinion/`, `bug_ids.json`.

Every booking the run leaves open is a `cleanup` line in the log and is listed by `close`. Negative rows
whose chain planned a Void get an un-judged `Void_cleanup` when `--allow-void` is set.
