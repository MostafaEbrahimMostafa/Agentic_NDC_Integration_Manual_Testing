# Feature Kickoff Pages — prompt template

Skill: `.claude/Skills/Feature_Kickoff_Pages/SKILL.md` · worked example: `NDC_Integration/Artifacts/Kickoff/Re-Issue/`

```
Build the kickoff pages for the <Feature name> feature.

Audience: <Product Owner | team | …>
Pages: <kickoff + supplier results | kickoff only | results only>

Test cases: NDC_Integration/TestCases/<Folder>/   (leave out: <Pending folder or none>)
Feature sources: SPEC.md §<x>, <KB pages>, <Postman collection/folder>, <user story / PRD>

Suppliers:
- <Code> (<display name>): logs <run slugs or .jsonl paths>; bug sheet <path .xlsx/.csv>; run label "<dates, how>"
- <Code> (<display name>): …

Chips: Host <host> · Selector <selector> · API <V2>
Change types / variants (optional): <e.g. date, origin, destination, booking class>
```

## Add a supplier to an existing feature's pages

```
Add <Code> (<display name>) to the existing <Feature> kickoff pages.
Logs: <run slugs or .jsonl paths>; bug sheet: <path>; run label: "<dates, how>"
```

The kickoff keeps its link and gains the new supplier's tab, and the supplier gets its own new page. The skill
shows you any kickoff text that names the suppliers (for example "3 suppliers") before changing it.

## When the skill asks

The skill always asks first whether this is a new feature or an existing one (add a supplier, or refresh results).
It also stops and asks when:
- an input is missing;
- the bug sheet has no Severity column (you confirm its proposed Critical list);
- a critical bug has no description in the repo, in which case it uses the title only, or you re-export the sheet with Description and Repro Steps.
