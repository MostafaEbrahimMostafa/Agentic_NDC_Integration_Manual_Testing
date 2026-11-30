# Feature Kickoff Pages — input reference

The workspace is `NDC_Integration/Artifacts/Kickoff/<Feature>/`. Full working example: `../Re-Issue/` in that folder.

| File | Needed for | Written by |
|---|---|---|
| `feature.json` | kickoff page | Claude, from SPEC / KB / Postman / owner decisions |
| `results.config.json` | supplier results | Claude, from the user's inputs |
| `severity.json` | results, when the bug sheet has no Severity column | Claude proposes, user confirms |
| `critical-details.json` | results, for every Critical bug without description columns | Claude, from repo bug reports / test cases / titles |
| `results-data.json`, `kickoff.html`, `<Code>-results.html` | output | `build-pages.js` |
| `published.json` | links of the published Artifacts | Claude after publishing |

## results.config.json

```json
{
 "feature": "Re-Issue",                       // shown in titles and text
 "bugTracker": "Azure DevOps",                // optional, used in sentences
 "casesDir": "NDC_Integration/TestCases/Reissue",   // repo-relative
 "casesLabel": "TestCases/Reissue",           // shown on the page
 "excludeDirs": ["Pending_TestCases"],        // counted as pending, not shown
 "categoryOrder": ["Positive", "Negative", "..."],  // others follow alphabetically
 "categoryDescriptions": {"Positive": "Happy path end to end"},
 "steps": ["Eligibility", "Reshop", "Reprice", "Exchange", "Retrieve"],  // journey order; bug titles' [tags] map to these
 "extraEndpoints": ["Book"],                  // other tags worth their own bubble
 "generalEndpoint": "Re-Issue (general)",     // bugs whose tags match nothing
 "chips": [["Host", "supplier-integration-uat"], ["Selector", "EGY"], ["API", "V2"]],
 "criticalMeaning": "One sentence: what makes a bug critical for this feature.",
 "severityRule": "Critical = …  Major = …  Minor = …",
 "severityFile": "severity.json",
 "criticalDetailsFile": "critical-details.json",
 "leakAllow": [],                             // 6-char codes after "pnr" that are not real (SAMPLE is built in)
 "suppliers": [
  {"code": "OmanAirV17", "name": "Oman Air", "runLabel": "23-24 Nov 2026, 6 category runs",
   "logs": ["NDC_Integration/Artifacts/Logs/<slug>.jsonl", "..."],          // later files win
   "bugSheet": "Resources/<Feature>/BugsReports/<sheet>.xlsx",
   "chips": null}                                                         // optional per-supplier chips
 ]
}
```

Verdicts: the latest `test_case` line per TC-ID across the listed logs. A TC-ID that is not in `casesDir`
is reported as "not in the suite" and not counted.

## severity.json

A flat map of bug ID to `Critical` | `Major` | `Minor`. Keys starting with `_` are ignored. It overrides the sheet's
Severity column (the override count is shown on the page). ADO severities map 1 → Critical, 2 → Major, 3/4 → Minor.

## critical-details.json

A flat map of bug ID to an object. Every field is optional except `plain` and `why`.

```json
{
 "69255": {
  "plain": "The title in plain words.",
  "why": "Why it is critical (the severity rule applied to this bug).",
  "source": "report | testcase | title",
  "file": "NDC_Integration/Artifacts/BugReports/<slug>/<BUG-nn_…>/",       // source = report
  "description": "…", "steps": ["…"], "actual": "…", "expected": "…", "impact": "…",
  "testcase": {"id": "TC-…", "label": "Test case named in the bug title | Closest test case in our suite (…)",
               "title": "…", "steps": ["…"], "expected": "…", "rule": "SPEC §… | INFERRED (…)"},
  "caveat": "Known environment issue that may explain it."
 }
}
```

## feature.json

Every section except `title` is optional and appears only when present. Fields named `lede` and `footnote`
may contain simple HTML (`<span class="flag">…</span>`, `<span class="ex">example</span>`); everything else is plain text.

```json
{
 "title": "Re-Issue Kickoff Review",          // Artifact name: 2-4 words
 "eyebrow": "QA kickoff review · Product Owner",
 "headline": ["Re-Issue:", "change a ticketed flight"],   // lines of the H1
 "lede": "One paragraph: what the feature does for the traveller.",
 "hero": {                                    // the animated "old ticket → new ticket" picture
  "aria": "Illustration: …",
  "before": {"tag": "Original ticket", "from": "DXB", "to": "MCT",
             "rows": [["Booking ref", "SAMPLE", true], ["Ticket", "•••• 0001"]],   // [label, value, highlight?, suffix?]
             "stub": ["ECONOMY", "1 ADT"]},
  "after":  {"…": "same shape"},
  "stamp": "EXCHANGED", "note": "Example data only."
 },
 "summary": [{"n": 5, "label": "steps in the traveller's journey"}],   // count-up tiles (1-4 best)
 "journey": {
  "eyebrow": "The journey", "title": "…", "lede": "…",
  "lanes": ["Travel app", "Our API", "Airline"],
  "postman": {"folder": "5. Reissue", "headers": [["x-api-key", "{{apiKey}}"], ["Client-Id", "{{clientId}}"]]},   // or false
  "steps": [ STEP, … ],                       // when there are no variants
  "variantPrompt": "What does the traveller change?",
  "variants": [{
    "id": "date", "label": "Date", "sub": "Same route, new day",
    "icon": "calendar | takeoff | landing | seat | passenger | bag | dot",
    "strip": {"label": "Date change", "before": ["DXB", "→", "MCT", "14 Dec"], "after": ["DXB", "→", "MCT", "21 Dec"], "hot": [3]},
    "board": {"Flight date": ["14 DEC", "21 DEC"]},          // row k → [before, after]
    "boardLabel": "DATE CHANGE",                             // optional
    "steps": [ STEP, … ]                                     // same count in every variant
  }]
 },
 "board": {"eyebrow": "…", "title": "…", "lede": "…", "beforeLabel": "BEFORE EXCHANGE", "afterLabel": "AFTER EXCHANGE",
  "runLabel": "Run the exchange", "resetLabel": "Show the original",
  "rows": [{"k": "Booking ref", "before": "SAMPLE", "after": "SAMPLE", "badge": "STAYS", "badgeClass": "keep"},
           {"k": "Flight date", "before": "14 DEC", "after": "21 DEC"}]},   // no badge → CHANGES/STAYS computed
 "rules": {"eyebrow": "…", "title": "…", "lede": "…",
  "cards": [{"anim": "check | party | lock | pay | none", "title": "…", "text": "…", "lock": ["SAMPLE", "ticket •••• 0001", "ticket •••• 0004"]}]},
 "price": {"eyebrow": "…", "title": "…", "lede": "…",
  "toggles": [{"id": "fare", "label": "Fare family", "options": [["comfort", "Economy Comfort"], ["flex", "Flex"]]}],
  "terms": [{"key": "baseDifference", "label": "Fare difference", "short": "Fare"}],      // 1-3 terms read best
  "totalKey": "totalPayable", "totalLabel": "Traveller pays (EGP)",
  "cases": {"comfort|adt": {"values": [1500, 240, 2967], "note": "Shown under the bar."}},   // one per toggle combination, in toggle order
  "footnote": "Which numbers are examples and which were seen live."},
 "scope": {"eyebrow": "…", "title": "…", "labels": {"later": "Later, on your decision"},
  "in": ["…"], "later": ["…"], "out": ["…"]},
 "timeline": [{"k": "Today", "b": "Kickoff", "t": "Walk through the flow together.", "now": true}]
}
```

STEP:
```json
{"nm": "Check", "ep": "Eligibility", "say": "\"Can I change my flight?\"",
 "req": "Eligibility", "res": "isChangeable: yes",          // labels on the moving message pills
 "sys": ["What the API does"], "qa": ["What QA checks"],
 "screen": "<h4>My trip</h4><div class=\"card\">…</div>",   // phone mock-up, classes below
 "pm": {"method": "POST", "url": "{{baseUrl}}api/v2/…", "body": "{ … }", "response": "{ … }", "status": "200 OK",
        "checks": ["Status code is 200"], "next": "Saved: … → sent to …"}}
```

### Phone screen classes (`screen`)

Children of the screen animate in one after another.

| Class | Use |
|---|---|
| `h4` | screen title |
| `.card` (+ `.row` for label/value lines) | a boxed block |
| `.pill` / `.pill.amb` | small status tag (accent / amber) |
| `.cta.tap` | primary button with a tap ripple |
| `.opt` / `.opt.sel` | an offer row: `<b>name</b><b>price</b><small>detail</small><small>unit</small>` |
| `.dates` with `<span>` / `<span class="on">` | chip row (dates, cabins, choices) |
| `.bar` with `<i>` | progress bar that fills |
| `.late` | appears after the progress bar (about 2.4 s) |
| `.fadeout` | dims after 1 s (the "replaced" item) |
| `.strike` / `.hl` | old value / changed value (amber) |
| `.big`, `.muted`, `.small`, `.mono` | text styles |

### Postman bodies

Write JSON with `\n` line breaks and two-space indents. `{{variables}}` are highlighted, and `// comments` or
`/* … */` mark trimmed parts. Use `…` for values SPEC does not define. Never use real keys, booking references
or tokens.
