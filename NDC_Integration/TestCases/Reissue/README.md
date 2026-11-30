# Reissue test cases (V2)

Contract: SPEC.md §2.16 (Eligibility → Reshop → Reprice → Exchange, then V2 Retrieve). Request source:
`Postman_Collection/Re-Issue/` folder `5. Reissue`. Generated 2026-11-23: 169 cases, all `Not Run`.
There are 154 active cases and 13 pending cases. On 2026-11-24, 22 price-calculation cases were added in
`Price/`, giving 176 active cases. On 2026-11-23 the AegeanV21 and Ajet CAPCHECK gates
were removed from `Positive/`. Before an AegeanV21 or Ajet run, confirm the supplier value, selector
and route with the user, and check them with a V2 Search (FLOW-V2-RI-09/10 preconditions).

## Active cases, by category

| Folder | File | Cases |
|---|---|---|
| `Positive/` | `Reissue_Positive_TestCases.csv` (includes the OmanAirV17 CAPCHECK gate) | 18 |
| `Negative/` | `Reissue_Negative_TestCases.csv` | 28 |
| `Boundary/` | `Reissue_Boundary_TestCases.csv` | 15 |
| `Validation/` | `Reissue_Validation_TestCases.csv` | 36 |
| `Business_Rule/` | `Reissue_Business_Rule_TestCases.csv` | 14 |
| `Security/` | `Reissue_Security_TestCases.csv` | 18 |
| `Integration/` | `Reissue_Integration_TestCases.csv` (5 hand-offs + 11 `FLOW-V2-RI-*` flows) | 16 |
| `Regression/` | `Reissue_Regression_TestCases.csv` | 9 |
| `Price/` | `Reissue_Price_TestCases.csv` (price-calculation cases, mixed categories; added 2026-11-24) | 22 |

### Price folder (added 2026-11-24)

These 22 cases check the reissue amount. They cover the `modifyPrice` formula (base difference + tax
difference + penalty = totalPayable), per-passenger totals, the penalty per passenger type and per
fare family, the upgrade fare difference, rounding, Reprice → Exchange → Retrieve price carry-over,
and how ancillaries are priced. `modifyPrice` is not in SPEC §2.16, so **every row is `INFERRED`**.
The field names and sample values come from the 2026-11-23 uat runs. A FAIL is a question for the
user until the owner confirms the pricing contract. The IDs continue the per-endpoint sequences
(for example `TC-RESHOP-BIZ-05`), so they do not clash with the category files.

## Pending cases: do not run until the user says OK

On 2026-11-23 these cases were moved out of the category files, one file per acceptance criterion.
They keep their IDs and categories, and each row's `Notes` starts with `PENDING`.

| File | AC | Cases | IDs |
|---|---|---|---|
| `Pending_TestCases/AC-03_PerTicket_Split_MultipleReissues.csv` | AC-03 Per-ticket reissue, split, multiple reissues | 11 | TC-REISSUE-BIZ-02, TC-REISSUE-BIZ-08, TC-EXCHANGE-POS-02, TC-EXCHANGE-BIZ-01, TC-RESHOP-NEG-05, TC-RESHOP-NEG-08, TC-RESHOP-NEG-09, TC-EXCHANGE-BND-01, TC-EXCHANGE-BND-02, FLOW-V2-RI-03, FLOW-V2-RI-06 |
| `Pending_TestCases/AC-04_Split_NewPNR_Linking.csv` | AC-04 A split creates a new PNR, with linking | 1 | TC-REISSUE-BIZ-09 |
| `Pending_TestCases/AC-10_Discount_Rule.csv` | AC-10 Discount rule | 1 | TC-REISSUE-BIZ-04 |
| `Pending_TestCases/Split_Passenger_TestCases.csv` | AC-03 + AC-04 Passenger split, every split-capable supplier (`isSplitSupported`, `paxIds`, `originalPnr`) | 66 | TC-CAPCHECK-SPLIT-POS-01, TC-SPLIT-* (59), FLOW-V2-RI-SPLIT-01..06 |

### Passenger split (added 2026-11-30)

The file applies to **every Reissue supplier whose Eligibility returns `isSplitSupported = true`**.
Today that is only AJet. Run it once per split-capable supplier, as a supplier-only run, with that
supplier's selector and route (`<ORIG>-><DEST>`, picked by `TC-CAPCHECK-SPLIT-POS-01`).
`TC-SPLIT-POS-01` is the split gate: if a supplier returns `false`, its other split rows are
`BLOCKED (not supported)`. The four `TC-SPLIT-REG-01/03/04` and `TC-SPLIT-NEG-10` rows check suppliers
with `isSplitSupported = false` (today OmanAirV17 and AegeanV21) and run only in those suppliers' runs.

Source: `Resources/Re-Issue_Feature/ajet-reissue-split-dtos.md` (DTO revision 3, 2026-11-29). Analysis:
`Artifacts/Analysis/UserStoryAnalysis/Re-Issue_Analysis.md`, addendum of 2026-11-30. The split rules were folded
into SPEC §2.16 ("Passenger split") on 2026-11-30, so rows cite SPEC §2.16; they are not yet confirmed
live. Rows on behaviour that SPEC lists as undecided say `UNKNOWN`. This file replaces `TC-REISSUE-BIZ-09` (AC-04) for split-capable suppliers.

When one is released, move its rows back to the category file named in its `Category` column and
remove the `PENDING` prefix.

Counts come from `validate-output.js`. When you add cases, append them to the CSV for their category
and re-run `node .claude/Skills/_shared/scripts/validate-output.js <file.csv> --new`.

## Rules applied
- Owner decisions of 2026-11-22 (SPEC §2.16) override the 2026-11-17 analysis: the PNR stays the
  same, and Eligibility returns `true`. Since 2026-11-30 (SPEC §2.16 "Passenger split"), a supplier
  with `isSplitSupported = true` (AJet) can reissue some passengers on a new PNR; all other suppliers
  still reissue the whole booking.
- Every row's `Notes` names its source: `SPEC §x`, or `INFERRED`. A FAIL against an `INFERRED` row
  goes to the user as a question, never straight to a defect.
- Default data: `OmanAirV17` / `EGY`. Run `AegeanV21` and `Ajet` as separate supplier-only runs
  (CLAUDE.md rule 4).
- Most rows Book and Exchange real tickets. Void them the same day and list every PNR in the run
  report's Cleanup section.

## Not covered
- **AC-07 (Reissue Action and Reissue Lookup): removed from this suite's scope by the user on
  2026-11-23.** No case was written for the Lookup or for NDCCore. The Integration-layer endpoints
  that NDCCore calls (Eligibility, Reshop, Reprice, Exchange) are still tested under AC-05 (the
  Search, Review and Reissue stages).
- Payment / form of payment, the CORE kick-off (AC-01) and V1 are also not covered.
