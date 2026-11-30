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

The skill stops and asks when:
- an input is missing;
- the bug sheet has no Severity column (you confirm its proposed Critical list);
- a critical bug has no description in the repo, in which case it uses the title only, or you re-export the sheet with Description and Repro Steps.
