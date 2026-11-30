---
name: feature-kickoff-pages
description: >-
  Builds the animated, Product-Owner-friendly kickoff pages for an NDC Integration feature and publishes
  them as Artifacts: (1) a kickoff walk-through (hero, animated journey with phone screens, message flow
  and a Postman-style request/response per endpoint, optional change-type variants, before/after
  split-flap board, rules, optional price builder, scope and timeline) and (2) per-supplier results
  (test cases run by category, bugs per journey step, critical bugs with click-to-open descriptions),
  both as a tabbed section inside the kickoff page and as one standalone page per supplier.
  Inputs: the feature name plus its resources — the test-case folder (NDC_Integration/TestCases/<Feature>/),
  and for each supplier the run logs (NDC_Integration/Artifacts/Logs/*.jsonl) and the bug sheet (.xlsx/.csv
  ADO export). Numbers come only from scripts; severity and critical-bug descriptions are never invented.
  Use when asked for a kickoff, review, walkthrough, demo or results page for a feature, for the PO or the
  team, or to refresh one after a new run, or to add a newly tested supplier to an existing feature's pages
  (it first asks: new feature, or existing feature + new supplier / refreshed results?). Re-Issue is the
  worked example (NDC_Integration/Artifacts/Kickoff/Re-Issue/).
  Not for running tests (Execute_Test_cases), writing bug reports (Generate_Bug_Report) or the per-run QA
  report (Generate_QA_Report).
---

# Feature Kickoff Pages

One workspace per feature, two scripts, three templates. The worked example is Re-Issue:
`NDC_Integration/Artifacts/Kickoff/Re-Issue/` (inputs + built pages + `published.json` with the live links).

| Piece | Path |
|---|---|
| Workspace (inputs and outputs) | `NDC_Integration/Artifacts/Kickoff/<Feature>/` |
| Kickoff content schema, results config, screen CSS classes | `references/feature-config.md` |
| Numbers: categories, verdicts, bugs, severity, pop-up content | `scripts/build-results-data.js` |
| Render + check every page | `scripts/build-pages.js <workspace>` |
| List workspaces, add or refresh a supplier | `scripts/workspace.js list \| show \| add-supplier \| refresh-supplier` |
| Templates (do not edit per feature) | `templates/kickoff.html`, `kickoff.css`, `sp-component.html`, `supplier-wrapper.html` |

## Step 0 — New or existing feature? (always ask first)

Run `node .claude/Skills/Feature_Kickoff_Pages/scripts/workspace.js list` to see which features already have pages,
their suppliers and their live links. Then ask with AskUserQuestion, even if the request seems clear:

**"Is this a new feature, or an existing feature?"**
1. **New feature.** Build everything: Steps 0a → 6.
2. **Existing feature: add a new supplier's results** (e.g. AJet after Oman Air and Aegean). Follow *Add a supplier* below.
3. **Existing feature: refresh results** (a new run or a new bug sheet for a supplier already on the pages). Follow *Refresh* below.

For 2 and 3, also ask **which feature**, showing the names from `workspace.js list`. If the feature the user names
has no workspace, it is a new feature; say so and switch to option 1.

### Add a supplier to an existing feature

1. Ask for the new supplier's inputs (code, display name, run logs, bug sheet, run label, and any chips that differ
   from the feature's). Never guess them.
2. `node .claude/Skills/Feature_Kickoff_Pages/scripts/workspace.js add-supplier <Feature> --code <Code> --name "<Name>" --logs <a.jsonl,b.jsonl> --bug-sheet <sheet> --run-label "<…>"`
   It refuses a code that is already there, missing inputs and paths that don't exist. Use `--dry-run` first if unsure.
3. Run Step 2's data script. Exit 2 lists **only the new supplier's** unclassified bugs and critical bugs without
   descriptions. Add those to `severity.json` / `critical-details.json`; get the user's OK on the new Critical list.
   Never change another supplier's entries.
4. **Check `feature.json` for text that names the suppliers** (summary tiles, scope "in", timeline steps such as
   "Add AJet", rules that say "the three suppliers"). Show the user the lines that should change and edit them only
   after the user agrees.
5. Build (Step 4), then publish (Step 5) using `published.json`:
   - `kickoff.html` with its existing `url`. The link stays the same and gains the new supplier's tab.
   - the new `<Code>-results.html` as a **new** Artifact; add its link to `published.json`.
   - existing suppliers' pages: republish with their `url` only if the shared template changed; their numbers do not change.
6. Hand-over: the new supplier's numbers and critical list, the comparison row it now has next to the others, and
   the links (same kickoff link, one new page).

### Refresh an existing supplier

`workspace.js refresh-supplier <Feature> --code <Code> [--logs …] [--bug-sheet …] [--run-label …]`, then Steps 2 → 6.
New bugs in the sheet go through the same severity and critical-detail decisions. Republish the kickoff and that
supplier's page with their existing `url`s. In the hand-over, say what changed against the last build: compare
the new `results-data.json` with the committed one (totals and bug counts).

## Step 0a — Inputs for a new feature (ask, don't default: CLAUDE.md rule 5)

Required. If any is missing, ask in one message and wait:

1. **Feature name** (e.g. `Re-Issue`), used for titles and the workspace folder.
2. **Test-case folder**: one subfolder per category (`Positive/`, `Negative/` …), or CSVs with a `Category` column.
   Folders to leave out of the counts (e.g. `Pending_TestCases`).
3. **Per supplier**: code (`OmanAirV17`), display name (`Oman Air`), the run logs (`.jsonl` paths or run slugs;
   list several rounds in time order, later ones win), the bug sheet (`.xlsx`/`.csv` with at least `ID` and `Title`;
   `State`, `Severity`, `Description`, `Repro Steps` are used when present), and a one-line run label
   (dates and how it was run).
4. **Chips**: host, selector and API version shown on each supplier header.
5. **Which pages**: kickoff + results (default), kickoff only, or results only.

Optional: the feature's SPEC section, KB pages, Postman collection folder, user story or PRD. Read these to write the kickoff content.

## Step 1 — Workspace

Create `NDC_Integration/Artifacts/Kickoff/<Feature>/` and start from the Re-Issue files. Copy their shape; never copy their content.

## Step 2 — Results data (scripted; skip for kickoff-only)

1. Write `results.config.json` (schema in `references/feature-config.md`).
2. Run `node .claude/Skills/Feature_Kickoff_Pages/scripts/build-results-data.js <ws>/results.config.json`.
   - **Exit 2 means a human decision is needed**. Do not work around it:
     - *Bug without severity* (the sheet has no Severity column). Propose `severity.json` using the rule in
       `severityRule`: Critical = wrong amount charged, wrong flight offered or issued, data exposed, or the flow
       cannot complete; Major = the response is wrong but the flow works; Minor = wording, missing fields or input
       checks. **Show the user the Critical list and wait for OK.** The pages label it a QA classification.
     - *Critical bug without pop-up content*. Write `critical-details.json` from, in this order: the matching
       QA bug report in `NDC_Integration/Artifacts/BugReports/` (description, steps, actual, expected, impact);
       the test case the title names (its title, steps and expected result from the CSV); otherwise the title only
       (`plain` + `why`). Mark a "closest match" test case as such. Add a `caveat` when a known environment issue
       may explain the bug.
       **Never invent a description, and never copy booking references, tokens, keys or supplier payloads.**
       The script refuses PNR-like codes and key values.
       If many bugs are title-only, tell the user to re-export the ADO query with Description and Repro Steps.
       The script then fills the pop-ups from the sheet.
   - Exit 1: wrong path, missing column or a sensitive value. Fix it and re-run.
3. Report the per-supplier line the script prints (run, pass, fail, blocked; bugs by severity). Report the IDs it
   lists as "not in the suite" (TC-IDs in the logs that the folder no longer has). Never hand-count.

## Step 3 — Kickoff content (`feature.json`; skip for results-only)

Write it for the **Product Owner**: plain words, one idea per line, traveller's point of view first, API names second.
Sources: the feature's SPEC section (the oracle), the KB, the test-case README (scope and "not covered"),
owner decisions, the Postman collection (URLs, field names, `{{variables}}`).

- **Journey**: one step per endpoint in call order. For each step write `say` (the traveller), `sys` (what the API
  does), `qa` (what QA checks), `screen` (phone mock-up, using the classes in the reference) and `pm` (Postman
  url, body, trimmed response, checks, hand-off). Bodies use `{{variables}}`, never real values. Where a response
  field's value is not in SPEC, show `…`; never invent it.
- **Variants**: add them when the feature has kinds of the same flow (Re-Issue: date / origin / destination /
  booking class). Each variant carries its own full `steps`, a `strip` (before → after tokens, with `hot` marking
  what changes) and `board` values.
- **Board, rules, price, scope, timeline**: rules come only from SPEC or owner decisions. The price builder is
  only for features that charge an amount; mark example numbers "example" and say which numbers were seen live.
- Label anything not in SPEC as INFERRED in the wording, or leave it out.

## Step 4 — Build and check

```
node .claude/Skills/Feature_Kickoff_Pages/scripts/build-pages.js NDC_Integration/Artifacts/Kickoff/<Feature>
```
This writes `kickoff.html`, `<Code>-results.html` per supplier and `results-data.json`. It also syntax-checks every
script, checks the `feature.json` structure (step counts, price cases) and scans for sensitive values. It must end
without "problems".

Runtime smoke test (headless Chrome is installed on this machine). Run it once per page:
```
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --virtual-time-budget=6000 --dump-dom "file:///<abs path>/kickoff.html" > dom.html
```
Check that `dom.html` has the nav links, journey stages, supplier tabs, category rows and critical cards.
Re-run with `--enable-logging=stderr --v=0` and check there is no `Uncaught` or `TypeError`.

## Step 5 — Publish

Publish with the Artifact tool: `kickoff.html` and each `<Code>-results.html`. On the first publish pass
`icon` (`ticket` for the kickoff, `chart` for results) and a one-sentence `description`.
Record every URL in `<ws>/published.json`, keyed by file name. **Before publishing, always read `published.json`.**
A file that already has a link is published with that `url`, so the link stays the same. Only a file with no link
becomes a new Artifact, and its link is added to `published.json`.
The pages are private until the user shares them; say so.

## Step 6 — Hand-over message

Start with "Written for: <audience>". Give the links and the per-supplier numbers from the script. List the
critical bugs and say how their severity was set (sheet or QA classification) and which pop-ups are title-only.
Say what was checked (build checks, headless render) and what was not (a human look in a real browser).

## House style (user preferences, 2026-11-30)

- No "Sources: …" footer lines and no source line under the supplier results. The data's origin stays in
  `results-data.json` and the workspace.
- No owner-date labels (e.g. "Owner 2026-11-22") on rule cards, and no API / Suppliers / Date chips in the hero.
- Lots of motion (it is a presentation), always with a `prefers-reduced-motion` fallback. Every page must read
  correctly without animation.
- Critical bugs are highlighted (red cards, ticker, pulse) and open a pop-up with the description.
- Example values are labelled "example". No real booking references, ticket numbers, keys or payloads anywhere.

## Guardrails

- SPEC.md is the oracle. Never write an expected behaviour that SPEC or the owner did not state; INFERRED stays INFERRED.
- Numbers come only from `build-results-data.js`; never edit a number in a built page. Fix the input and rebuild.
- Severity: from the sheet if it has a Severity column, otherwise a QA classification the user has confirmed.
- Pop-up content: from a repo bug report, the test case named in the title, or the title only. Nothing else.
- Never hand-edit the built `.html` files. Change `feature.json` / the config / a template and rebuild.
