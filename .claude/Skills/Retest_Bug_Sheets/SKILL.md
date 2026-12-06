---
name: retest-bug-sheets
description: >-
  After a supplier's Re-Issue run, collects EVERY bug sheet in Resources/Re-Issue_Feature/BugsReports
  (ADO exports of other suppliers' bugs, .xlsx/.csv with ID + Title) and checks whether the same
  defects exist on the supplier just tested. One case per ADO bug (TC-ID BUGRT-<ado>) runs through
  CsvRun/reissue.js --rows bugs on a shared Reshop -> Reprice -> Exchange -> Retrieve chain, twice,
  then every defect that fails in both runs becomes a bug report (new NDC-BUG id, or linked to an
  existing registry row). Use when asked to "run the bug sheets on <supplier>", "check the past
  Re-Issue bugs on <supplier>", "do the bug-sheet regression after the run", or at the end of any
  per-supplier Re-Issue run. Not for re-testing a supplier's OWN registered bugs (use Retest_Issues)
  and not for running the Reissue test-case CSVs (Execute_Test_cases / CsvRun reissue.js --rows all).
---

# Retest Bug Sheets — do the other suppliers' Re-Issue bugs exist here?

Each Re-Issue supplier run finds bugs; the team keeps the ADO exports of them in
`Resources/Re-Issue_Feature/BugsReports/` (today `AgeanV21_BugsReprt.xlsx`, `OmainAirV17_BugReport.xlsx`).
The same defect often exists on the next supplier. This skill re-checks **all** sheets in that folder
against the supplier that was just run, so nothing depends on someone remembering to do it.

Worked example (AJet/EGY, ne-3, 2026-12-01): 41 sheet bugs -> 31 not present / 9 present (5 distinct
defects) / 1 blocked; reports in `NDC_Integration/Artifacts/BugReports/20261201-bugretest_AJet-EGY-Reissue-BugSheets-R2-ne-3/`.

## Inputs (ask, don't default — CLAUDE.md rule 5)

Supplier, `credentialsSelector`, host (full URL; resolve short names with `KB/03_Technical/Environments.md`),
route profile (`--route`, e.g. `CAI-SAW` for AJet; see the supplier's KB file), build label.
Booking authorization: the chain books and exchanges one booking per run plus a few read-only ones
(about 4 bookings per run, 8 for the two runs). Non-staging hosts need an explicit second yes (rule 2);
`ndc-supplier-integration` is not staging. Void is only needed for the `BUGRT-68627` case and for cleanup.
Run for ONE supplier only (rule 4).

## Procedure (repo root)

1. **Collect the sheets (no API call).**
   `node NDC_Integration/Harness/CsvRun/bugsheets.js`
   Lists every bug in every sheet of the folder and whether it has a case. Exit 1 = some bug has none.
   - Sheets that are not `.xlsx`/`.csv` with `ID` and `Title` columns are skipped with a warning: tell the user.
   - **A bug without a case:** read its title (and the sheet's repro steps if the new sheet has any),
     add a row to `BUGS` and a `def('BUGRT-<ado>', ...)` check in
     `NDC_Integration/Harness/CsvRun/reissue_bug_cases.js`. Rules for a check: it tests the symptom in the
     title on the shared chain (`fx(t)`) or a read-only booking (`bkRetry(t,'A1',...)`); it states the
     expectation and its source (`INFERRED` unless SPEC §2.16 or a live-confirmed KB fact says it; most are
     INFERRED); it never decides to file. Show the user the new check and wait for a yes before running.
     Never loosen or tighten a check after seeing a result to get a different verdict (KB D-04); if a check was
     wrong (e.g. matched `REFUNDWITHPENALTY2H` as an exchange penalty), fix it and **re-run both runs**.
   - A case whose ADO id disappeared from the sheets is reported as `cases whose ADO id is not in any sheet`: ask before removing it.
2. **Read the supplier's KB file** (`KB/02_Suppliers/<Supplier>.md`) for route, gotchas and which bugs are already registered
   (`node NDC_Integration/Harness/Retest/registry.js list --supplier <S>`).
3. **Run twice, back to back** (sequential, rule 9), two different slugs; a failure counts only if it fails in both:
   `node NDC_Integration/Harness/CsvRun/reissue.js run --rows bugs --supplier <S> --selector <C> --host <url> --env <env> --route <O-D> --allow-booking --allow-void --build "<label or not exposed>" --slug <YYYYMMDD>-bugretest_<S>-<C>-Reissue-BugSheets-R2-<env>`
   then the same with `...-R3-...`. Run in the background and wait for the notification; do not poll.
   - **Setup blips:** a 5xx on FareConfirm/Book of the shared booking blocks every chain case. `bkRetry` retries
     3 times (20 s apart). If a run still shows many `BLOCKED (setup booking ... failed)`, that run is void: stop it,
     use a NEW slug (a resumed slug skips logged cases) and run again. Never count BLOCKED cases as "not present".
   - Never start a second run in parallel on the same supplier.
4. **Compare the two runs.** `grep -v ": PASS"` each run's output. Per case:
   - FAIL in both runs -> **present on this supplier**.
   - FAIL in one run only -> flaky: say so, run a third time for that case (`--only BUGRT-<id> --slug <new>` is not
     enough for chain cases; re-run the whole set) before calling it.
   - PASS in both -> not present. BLOCKED -> say why (e.g. `BUGRT-69255`: AJet only quotes same-or-higher fares).
5. **Group the failing cases into distinct defects.** Several sheet bugs share one symptom (e.g. 69134 / 69241 / 69178 =
   wrong `taxDifference`). One report per defect, listing every ADO id it covers. Check the registry first:
   same defect already registered for this supplier -> `registry.js link <GlobalId> --run "<slug>:BUG-NN" --env <env>`
   (recurring), otherwise `registry.js add ... --run "<slug>:BUG-NN"` (title `[V2][<Supplier>][<API>] – <symptom>`).
6. **Write the bug reports** with the `Generate_Bug_Report` template (sections Description, Steps to Reproduce, Actual,
   Expected, System Information, Severity, Evidence, Request / response files, Impact, Observations), one folder per
   defect under `NDC_Integration/Artifacts/BugReports/<run-1 slug>/BUG-NN_<API>_<field>/` with `requests-responses/`
   holding the full flow of ONE test case from run 1 only (Generate_Bug_Report "Request / response files" rule 1):
   every call in that case's `hops[]`, in order, from its first endpoint call (Search included, and the shared
   chain's calls when the case runs on `fx(t)`) to the last call of the flow. When a defect covers several
   `BUGRT-` cases, use the first one and list the other TC-IDs and ADO ids in the `.md` only. No run-2 files and no
   calls from other cases; run 2 stays the proof of reproduction (FAIL in both runs) and is stated in the `.md`.
   Evidence paths come from `Harness/CsvRun/out/<run-1 slug>/state/<TC>.json` `hops[].evidence`; include the
   correlation ids. Copy the `.md` structure of the AJet
   example folder (its `Run2_` files predate this rule; do not copy that part). State the expectation source (`INFERRED` from ADO <ids> on <other supplier>) and, when the user asked
   to file bugs, that they are filed on the user's instruction. Add `README.md` index. Validate:
   `node .claude/Skills/_shared/scripts/validate-output.js <folder>/` must say PASS for every report.
   Defects the evidence gate would not mark FILE (INFERRED expectation) are reported as such; never file them as
   SPEC-backed. Do not file in ADO yourself.
7. **Close and clean up.** `node NDC_Integration/Harness/CsvRun/run.js close --slug <R2>` (and `<R3>`), then
   `node NDC_Integration/Harness/CsvRun/reissue.js cleanup --slug <slug>` for every slug you ran, including void/partial ones
   (it Voids pooled bookings; an exchanged booking may be un-voidable on some suppliers, e.g. AJet answers 409).
   List every PNR left open (rule 8) in the final answer.
8. **Report** (short, pyramid): counts per run (PASS/FAIL/BLOCKED of N), the distinct defects with registry id and the ADO
   ids they cover, the not-reproduced list in one line, blocked cases and why, leftover PNRs, files. Then offer the follow-ups:
   KB update proposal (`Update_Spec_From_Findings` step 9: add the run to the supplier's Run history and the new bugs to its
   known-defects table) and a memory note. Do not edit KB/SPEC without approval.

## Rules

- Supplier-only scope; one supplier per run (rule 4). Bug sheets of other suppliers are only a source of *symptoms*.
- Every verdict is code-decided by the case; you never re-judge from the responses, never type counts by hand.
- All expectations here are INFERRED unless the case quotes SPEC; a FAIL means "same symptom present", not "SPEC violated".
- Secrets: never print or write the API key, supplier credentials or raw `supplierRequest`/`supplierResponse` bodies
  (evidence files are redacted; scan new reports for the key before finishing).
- Registry changes only through `registry.js`. Do not reuse ids; one row per defect.
- Keep the shared chain read-only for the other cases: only `BUGRT-68627` calls Void, and it is the last row on purpose.
- The helper script and checks live in the repo (`CsvRun/bugsheets.js`, `CsvRun/reissue_bug_cases.js`); do not write
  per-run scratch generators for new work — extend them.

## Files

| What | Where |
|---|---|
| Bug sheets (input) | `Resources/Re-Issue_Feature/BugsReports/` |
| Coverage check | `NDC_Integration/Harness/CsvRun/bugsheets.js` |
| One case per ADO bug | `NDC_Integration/Harness/CsvRun/reissue_bug_cases.js` (registered in `reissue_cases.js`, rows via `reissue.js --rows bugs`) |
| Run logs / raw evidence | `NDC_Integration/Artifacts/Logs/<slug>.jsonl`, `<slug>_raw/` |
| Bug reports | `NDC_Integration/Artifacts/BugReports/<slug>/` |
| Registry | `NDC_Integration/Artifacts/Registry/Bug_Registry.csv` (via `Harness/Retest/registry.js`) |
