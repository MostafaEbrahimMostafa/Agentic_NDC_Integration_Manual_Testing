# Agentic NDC Integration Manual Testing

An **AI-assisted, agentic QA framework** for testing the NDC Integration API across airline and GDS suppliers. The project combines API specifications, Postman collections, structured manual test cases, reusable execution harnesses, Claude Code skills, and evidence-based reporting into one repeatable testing workflow.

It is designed to support the tester across the QA lifecycle — from understanding requirements and designing test cases to executing API scenarios, validating results, documenting defects, and maintaining the living specification. **AI assists the workflow; the tester remains responsible for scope, approvals, interpretation, and release decisions.**

---

## Project at a glance

| Area | Description |
|---|---|
| System under test | NDC Integration API — a normalized API layer over airline/GDS supplier integrations |
| API contracts | V1 and V2 |
| Test approach | Manual API testing supported by AI agents, Postman, and reusable execution harnesses |
| API tooling | Postman collections and Postman MCP integration |
| Agent environment | Claude Code skills and project-specific instructions |
| Execution | PowerShell-based V1 harness; Node.js-based V2 harnesses |
| Evidence | Request/response call records, JSONL execution logs, Markdown and HTML reports |
| Defect management | Evidence-gated bug reports and a centralized Bug Registry |
| Test management integration | Azure DevOps test-case upload workflow |
| Source of truth | `NDC_Integration/SPEC.md` |

## Why this project exists

The NDC Integration API provides a common JSON interface over multiple airline and GDS back ends. Although the API contract is normalized, supplier capabilities, booking behavior, supported flows, and live environment behavior can differ.

This project brings the testing knowledge and workflow together so that test design and execution are:

- **Specification-driven:** expected behavior is checked against the maintained API specification.
- **Supplier-aware:** tests are scoped to an explicit supplier, credentials selector, host, and API version.
- **Evidence-based:** verdicts are supported by captured execution evidence rather than assumptions.
- **Repeatable:** test cases, prompts, harnesses, and reporting formats can be reused.
- **Human-supervised:** ambiguous requirements, risky actions, specification changes, and defect decisions require human review or approval.

## QA lifecycle

The main workflow connects requirement analysis, test design, execution, reporting, defect handling, and specification maintenance.

```mermaid
flowchart TD
    A[Requirement / User Story] --> B[Analyze scope and acceptance criteria]
    B --> C[Generate structured test cases]
    C --> D[Review scope, supplier, host, selector and version]
    D --> E[Execute API test cases]
    E --> F[Capture requests, responses and evidence]
    F --> G[Validate actual results against SPEC]
    G --> H[Generate QA report]
    G --> I{Defect meets evidence gate?}
    I -- Yes --> J[Generate bug report and update registry]
    I -- No --> K[Record finding / risk / unknown]
    H --> L[Review results]
    J --> L
    K --> L
    L --> M[Propose SPEC and Knowledge Base updates]
    M --> N[Human review and approval]
```

## Core capabilities

### 1. Requirement analysis and test design

Claude Code skills help transform a user story, requirement, endpoint, or existing specification into testable coverage.

- Analyze user stories and acceptance criteria; identify ambiguity and scope gaps.
- Generate structured test cases from the API specification.
- Cover positive, negative, boundary, validation, business-rule, security, integration, and regression scenarios.
- Keep generated test cases aligned with the repository's CSV conventions and references to the specification.

### 2. API execution and validation

Test cases can be executed using the project's harnesses or through a Postman collection workflow.

- Execute endpoint-level and end-to-end booking scenarios.
- Support V1 and V2 contracts.
- Scope each run to a selected supplier and credentials selector.
- Capture response status, execution details, timing, and relevant evidence.
- Validate actual behavior against the expected rules in `SPEC.md`.
- Track PASS, FAIL, BLOCKED, and cases where the expected behavior remains UNKNOWN or INFERRED.

### 3. QA reporting and defect documentation

The reporting workflow persists run data and renders human-readable outputs.

- Append execution events to JSONL run logs.
- Generate Markdown and shareable HTML QA reports.
- Produce time-breakdown reports when timing data is available.
- Generate structured bug reports for defects that satisfy the project's evidence rules.
- Maintain a central Bug Registry to connect permanent defect IDs, runs, and retest status.

### 4. Retesting and regression support

The retest workflow uses reusable reproduction recipes and a common runner to re-check reported defects.

- Resolve bug references through the Bug Registry.
- Execute approved reproduction steps.
- Report outcomes such as Fixed, Still reproduces, Blocked, or Behaviour changed.
- Run relevant neighbouring regression flows where configured.
- Keep retest outputs and registry updates traceable.

### 5. Living specification and knowledge base

The API specification is the expected-behavior oracle; the Knowledge Base records observed supplier and environment facts.

- Propose updates when execution confirms behavior currently marked UNKNOWN.
- Show changes for review rather than silently changing expected behavior.
- Keep supplier-specific capabilities, routes, known issues, and environment notes organized.
- Require approval before applying specification or Knowledge Base changes.

### 6. Azure DevOps integration

A dedicated workflow supports uploading test cases to Azure DevOps under a user story, including Test Case work items and Tested By relationships. The workflow includes dry-run and approval steps; credentials are supplied locally and must never be committed.

---

## Agentic skills and workflows

The project uses focused Claude Code skills rather than one unrestricted agent. Each skill has a defined responsibility and works with the repository's specification, prompts, templates, and output rules.

| Skill / workflow | Responsibility |
|---|---|
| `Optimize_Prompt` | Clarifies incomplete testing requests and prepares an actionable prompt; it does not execute tests. |
| `Analyze_User_Story` | Reviews requirements and acceptance criteria, identifying ambiguity and testable scope. |
| `Generate_Test_Cases` | Creates structured test cases from the specification and requested scope. |
| `Execute_Test_cases` | Coordinates test execution, evidence collection, and validation against expected results. |
| `Generate_QA_Report` | Persists run data and renders Markdown, HTML, and timing reports. |
| `Generate_Bug_Report` | Creates defect documentation for findings that pass the evidence gate. |
| `Update_Spec_From_Findings` | Proposes specification and Knowledge Base updates based on confirmed findings. |
| `Retest_Issues` | Re-tests registered defects using reusable recipes and the retest runner. |
| `Upload_Test_Cases_To_ADO` | Uploads reviewed test cases to Azure DevOps through a controlled workflow. |
| `Feature_Kickoff_Pages` | Creates feature-focused kickoff and review pages from project testing information. |
| `Validate_TestData_Search` | Legacy workflow; unavailable since 2026-11-22 because the `TestData/` fixtures were removed. |

Skills are maintained under `.claude/Skills/`. Their individual `SKILL.md` files define detailed behavior, inputs, guardrails, and output expectations. Reusable prompt templates are maintained under `NDC_Integration/Prompts/`.

## Execution modes

### Harness mode

The recommended mode for repeatable CSV, TC-ID, endpoint, and flow execution where detailed evidence and QA verdicts are required.

- **V1:** PowerShell 5.1 harness under `NDC_Integration/Harness/V1/`.
- **V2:** Node.js harnesses using shared utilities under `NDC_Integration/Harness/_shared/`, with feature/supplier runners such as Availability, AirArabiaPlus, and Retest.
- Produces run artifacts, including JSONL data and rendered reports.
- Supports evidence collection and the project's defect verification process.

See `NDC_Integration/KB/03_Technical/Harness_Guide.md` and `NDC_Integration/Harness/README.md`.

### Postman MCP mode

The Postman MCP server allows Claude Code to inspect and run configured Postman collections and environments.

- Useful for collection-level smoke runs and checking collection behavior.
- Collection runs execute the collection as a whole; the MCP workflow does not provide a folder filter.
- A Postman collection result alone is not a substitute for the project's full QA evidence, JSONL reporting, or defect verification workflow.
- Findings intended to become formal QA results or defects should be processed through the execution skills and, where needed, reproduced with the harness.

See `NDC_Integration/KB/03_Technical/Postman_MCP_Guide.md` for setup, collection IDs, environment checks, and safety rules.

---

## Getting started

### Prerequisites

| Tool | Purpose |
|---|---|
| Git | Clone and manage the repository |
| Node.js 18+ | Run Node.js harnesses and Claude Code CLI |
| Claude Code CLI | Run the project's agentic skills |
| PowerShell 5.1+ | Run the V1 harness on Windows |
| Postman desktop | Optional: inspect and manually explore collections |
| Postman API key | Required only when using the Postman MCP server |

You also need authorized access to the target NDC environment and its API key. Obtain credentials through the team's approved secret-sharing channel.

### 1. Clone the repository

```bash
git clone https://github.com/MostafaEbrahimMostafa/Agentic_NDC_Integration_Manual_Testing.git
cd Agentic_NDC_Integration_Manual_Testing
```

### 2. Configure local environment variables

Copy `.env.example` to `.env` in the repository root and provide the authorized values:

```dotenv
NDC_API_KEY=your_authorized_staging_key
NDC_CLIENT_ID=NDC-Core
```

The actual API key is not stored in the repository. The root `.env` file is git-ignored. **Never commit or print API keys, supplier credentials, or sensitive supplier debug payloads.**

For Postman desktop usage, configure the `x_api_key` variable's Current value in the appropriate local Postman environment. Do not place secrets in shared or committed files.

### 3. Open the project in Claude Code

From the repository root:

```bash
claude
```

Claude Code uses the project instructions in `CLAUDE.md` and the skills under `.claude/Skills/`. Review the project rules before running any tests.

### 4. Read the essential project references

Start with these documents:

1. `CLAUDE.md` — project conventions, safety rules, and navigation.
2. `NDC_Integration/KB/00_Start_Here.md` — onboarding path and first smoke-test guidance.
3. `NDC_Integration/SPEC.md` — endpoint contracts, supplier capabilities, flows, and validation rules.
4. `NDC_Integration/KB/03_Technical/Environments.md` — environment hosts and their usage.
5. `NDC_Integration/KB/03_Technical/Harness_Guide.md` — execution harnesses and commands.
6. `NDC_Integration/KB/03_Technical/Execution_Pipeline.md` — end-to-end execution and reporting pipeline.

The supplier Knowledge Base under `NDC_Integration/KB/02_Suppliers/` should also be checked before choosing a supplier or route.

### 5. Import Postman collections (optional)

The collections are maintained under `Postman_Collection/`:

- `Collection_V1/`
- `Collection_V2/`
- `Environment/`

Import the relevant collection and environment into Postman when you want to inspect requests or perform manual exploration. Confirm the environment host, supplier, and credentials selector before sending requests.

### 6. Run a test cycle

Use the prompt template at `NDC_Integration/Prompts/Execute_Test_Cases_Prompt_Template.md`. A complete execution request must identify:

- Test scope (CSV file, TC-IDs, endpoint, or flow).
- Target host/environment.
- Supplier.
- Credentials selector.
- API version (V1, V2, or both).
- Run mode (harness or Postman MCP).
- Whether booking-related calls are authorized.

Example request:

```text
Use Execute_Test_cases to run:
- Scope: NDC_Integration/TestCases/_Generic/TestCases_Generic.csv
- Host: <approved-staging-host>
- Supplier: <supplier-name>
- Credentials Selector: <selector>
- Version: V2
- Run mode: harness
- Booking calls: not allowed

Execute the requested scope and report each test case with its evidence and verdict.
```

The example uses placeholders intentionally. Select a supplier, host, selector, and test scope that are currently verified for your environment; do not assume that a sample route or supplier is still available.

---

## Project structure

```text
.
├── CLAUDE.md
├── .env.example
├── .claude/
│   └── Skills/                  # Agentic QA skills and shared guardrails
├── NDC_Integration/
│   ├── SPEC.md                  # API testing source of truth
│   ├── Docs/                    # Project and framework documentation
│   ├── KB/                      # Business, supplier, technical and decision knowledge
│   ├── TestCases/               # Structured test-case CSV files
│   ├── Prompts/                 # Reusable prompts for QA workflows
│   ├── Harness/                 # V1/V2 execution and retest harnesses
│   └── Artifacts/
│       ├── Logs/                # Run logs and QA reports
│       ├── BugReports/          # Evidence-backed defect reports
│       ├── Registry/            # Central Bug Registry
│       ├── Retest/              # Retest outputs
│       ├── Analysis/             # Requirement and analysis artifacts
│       ├── Ado/                  # Azure DevOps integration artifacts
│       └── Kickoff/              # Feature kickoff/review workspaces
└── Postman_Collection/
    ├── Collection_V1/
    ├── Collection_V2/
    └── Environment/
```

Generated run outputs and sensitive raw request/response data are local artifacts. Follow the repository's ignore rules and evidence-redaction requirements before sharing or committing any output.

## Evidence, safety, and quality rules

The project applies explicit guardrails to prevent unsupported conclusions and unsafe test execution:

1. **Specification is the oracle.** Expected results must be supported by `SPEC.md`. Unconfirmed behavior is labeled UNKNOWN or INFERRED.
2. **No guessed execution context.** Supplier, host, credentials selector, version, scope, and run mode must be explicit.
3. **Protect credentials and supplier data.** Never commit API keys, supplier usernames/passwords, or sensitive supplier request/response debug bodies.
4. **Control booking actions.** Book, BookAfterHold, Void, and CancelAfterHold must not run against a non-staging host without explicit authorization. Production Postman environments must not be used for collection runs.
5. **Respect supplier scope.** A supplier-specific run must not send requests to unrelated suppliers.
6. **Prefer sequential execution.** Parallel requests can cause supplier-side rate limits and false failures; follow the supplier-specific guidance.
7. **Re-check empty inventory.** A single empty offers response is not sufficient evidence that no inventory exists.
8. **Require evidence before filing defects.** A defect must pass the project's evidence verification gate, including reproducibility, a confirmed non-INFERRED specification rule, and an independent second opinion.
9. **Require human approval for changes.** Specification and Knowledge Base updates are proposed for review before they are applied.
10. **Track cleanup.** Any live hold or PNR left by a run must be recorded in the run report.

Full rules are maintained in `CLAUDE.md` and `.claude/Skills/_shared/AI_Guardrails.md`.

## Test outputs

Depending on the workflow, a completed run can produce:

| Artifact | Location |
|---|---|
| JSONL execution data | `NDC_Integration/Artifacts/Logs/<run-slug>.jsonl` |
| Markdown QA report | `NDC_Integration/Artifacts/Logs/<run-slug>.md` |
| HTML QA report | `NDC_Integration/Artifacts/Logs/<run-slug>.html` |
| HTML time breakdown | `NDC_Integration/Artifacts/Logs/<run-slug>_TimeBreakdown.html` |
| Bug reports | `NDC_Integration/Artifacts/BugReports/<run-slug>/` |
| Bug Registry | `NDC_Integration/Artifacts/Registry/Bug_Registry.csv` |
| Retest reports | `NDC_Integration/Artifacts/Retest/` |

Exact outputs depend on the selected skill and run mode. Not every workflow produces every artifact.

## Documentation map

| Topic | Reference |
|---|---|
| API endpoints, versions, flows, and validation | `NDC_Integration/SPEC.md` |
| Project onboarding | `NDC_Integration/KB/00_Start_Here.md` |
| Supplier capabilities and known behavior | `NDC_Integration/KB/02_Suppliers/` |
| Environment hosts | `NDC_Integration/KB/03_Technical/Environments.md` |
| Execution pipeline | `NDC_Integration/KB/03_Technical/Execution_Pipeline.md` |
| Harness usage | `NDC_Integration/KB/03_Technical/Harness_Guide.md` |
| Postman MCP usage | `NDC_Integration/KB/03_Technical/Postman_MCP_Guide.md` |
| AI guardrails | `.claude/Skills/_shared/AI_Guardrails.md` |
| Output formats and validation | `.claude/Skills/_shared/Output_Contracts.md` |
| Reusable prompts | `NDC_Integration/Prompts/` |

---

## Project focus

**Agentic QA with a tester in control:** use AI to accelerate analysis, test design, execution support, evidence organization, and reporting — while preserving specification-based validation, traceability, safety checks, and human approval at critical decision points.
