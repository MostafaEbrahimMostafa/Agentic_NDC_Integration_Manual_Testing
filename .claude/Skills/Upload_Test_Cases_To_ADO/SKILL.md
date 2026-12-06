---
name: upload-test-cases-to-ado
description: >-
  Uploads the test-case CSVs of a feature folder (e.g. NDC_Integration/TestCases/Reissue/) to Azure DevOps
  as Test Case work items, each linked to a user story with a Tested By link, using
  NDC_Integration/Harness/Ado/ado-upload.js. Dry run first, then ONE case for the user to approve, then the
  rest in one batch; a map file (TC-ID -> work item id) makes re-runs idempotent. Use when asked to "upload /
  push / publish the test cases to Azure / ADO under user story <id>". Not for generating test cases
  (Generate_Test_Cases), running them (Execute_Test_cases) or filing bugs (Generate_Bug_Report).
---

# Upload test cases to Azure DevOps

Worked example: Re-Issue, story 66441 "Implement Oman Air Reissue", org `tilde-technology`, project
`NDCIntegrations`, 315 cases uploaded 2026-12-06 (work items 78802..79392).

## 1. Ask first (never default)

| Slot | Notes |
|---|---|
| User story id / URL | Required. Cases get a `Microsoft.VSTS.Common.TestedBy-Reverse` link to it. |
| Org + project | From the URL (`dev.azure.com/<org>/<project>`). |
| Scope | Which CSVs: `active`, `active+creative`, or `all` (adds creative and Pending). Pending cases depend on open acceptance criteria: say so when offering them. |
| Area / iteration path | Default: inherit from the story (the script reads them). Offer `--area` / `--iteration` overrides. |
| Test Plan suite | Not created by the script. Ask only if the user wants one. |

## 2. Token (secret)

- PAT lives only in the git-ignored repo-root `.env` as `ADO_PAT=`. Never print it, never put it in a file
  other than `.env`, never repeat it in chat, reports or commits.
- If the user pastes a token in chat: store it in `.env` (check `git check-ignore .env` first), do not echo
  it, and advise revoking/rotating it afterwards because it is in the chat transcript.
- Required scope: Work Items **Read & write** (Test Management Read & write only if suites are needed).
- Use PowerShell `Invoke-RestMethod` or the Node script. Plain `curl` in Git Bash failed with
  `curl: (100)` on this machine.

## 3. Procedure

1. **Check auth, read-only:** GET `_apis/wit/workitems/<story>?api-version=7.1`. Confirm type, title,
   state, area and iteration with the user.
2. **Dry run** (creates nothing):
   `node NDC_Integration/Harness/Ado/ado-upload.js --story <id> --scope <scope> --show 1`
   Check: unique case count, duplicate IDs, "Cases with no steps parsed: 0".
3. **Upload ONE case and stop.** `... --limit 1 --apply`. Give the user the work item URL and the checklist
   (title, priority, description fields, steps, expected result on last step, Related Work link). **Wait for
   approval.** Approval for one case is not approval for the batch.
4. **Upload the rest:** `... --scope <scope> --apply`. Mapped IDs are skipped, so it is safe to re-run.
5. **Verify in Azure, not from the script's tally:** GET the story with `$expand=relations` and count
   `Microsoft.VSTS.Common.TestedBy-Forward`; it must equal the number of mapped cases.
6. Report: counts per scope, id range, failures, and what was NOT done (no suite, no tags, pending mixed in).

## 4. Field mapping

| CSV column | ADO field |
|---|---|
| Title | `System.Title` (max 255, already in house style `[Supplier][Area] Verify ...`) |
| Priority (Critical/High/Medium/Low) | `Microsoft.VSTS.Common.Priority` 1/2/3/4 |
| Steps / Endpoint Chain | `Microsoft.VSTS.TCM.Steps` (split on `1. 2. 3.`) |
| Expected Result | expected-result cell of the **last** step |
| ID, Version, Category, Risk, SpecReference, Capabilities / Test Data, Preconditions, Notes, source file | `System.Description` (HTML) |
| (story) | TestedBy-Reverse relation |

## 5. Gotchas (all hit on the Re-Issue upload)

- **Tags:** creating tags failed with `TF401289 ... does not have permissions to create tags`, and that was
  the whole 403 on the first attempt. The script no longer sends tags. TC-ID and category are in the
  description. Add tags only if the account has the permission.
- **Diagnose a 403 without creating anything:** POST to `.../workitems/$Test%20Case?validateOnly=true` with one
  field/relation at a time (area, iteration, link, tags) and read `message`.
- **Duplicates:** the map file `NDC_Integration/Artifacts/Ado/ado_testcase_map.json` is the idempotency key.
  If it is lost, do NOT re-run blindly: query ADO by title first.
- **Not reversible by the script:** there is no delete step. Removing items is manual in ADO (or a separate,
  explicitly approved call).
- **Edits after upload:** changing a CSV does not update existing work items. Updating is a separate task.
- Sequential POSTs, about 315 items finished in a single call under the 10 min tool limit.

## 6. Hard rules

- Outward-facing and hard to reverse: confirm scope and the one-case approval before the batch.
- Upload only what the user named. Do not touch other work items.
- Never claim a count that was not verified in Azure.
