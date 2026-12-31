---
name: grreat-briefs
description: "Hand one bounded task to a subagent with a task brief and get checked evidence back. Use when you are about to delegate work to a subagent (cut a brief, hand it over, validate the report, file it as journal evidence), or when you have been handed a grreat:brief file to work from. Works in a GRREAT vault or in any folder."
metadata:
  version: "1.0.0"
---

# GRREAT task briefs

A brief is one Markdown file that tells an agent who knows nothing else what should be true at the end, which files it may change, and how to prove it. The report that comes back is checked evidence, not a promise.

**Handed a brief?** Read [TASK.md](TASK.md) and follow it. You need nothing else from this skill.

## When to use

Cut a brief when the task has one check, a known set of files, and needs none of the project's history. Work that needs its own research or plan is a goal of its own, not a brief.

## Cut, hand over, validate, file

```sh
node /path/to/grreat-briefs/brief.mjs cut --directory <folder> --step <record id>[#<n>] [--slug <slug>]
node /path/to/grreat-briefs/brief.mjs validate <folder>/briefs/<slug>.md
node /path/to/grreat-briefs/brief.mjs file --directory <folder> --report <folder>/briefs/<slug>.report.md [--date YYYY-MM-DD]
```

1. **Cut.** `cut` writes `briefs/<slug>.md` prefilled from a step: its title, its text as the Outcome, its `- Check:` lines. It never overwrites. Then fill in Outputs and Files owned (cut as "none", so the agent may change nothing) and make the Outcome read alone. You may also write a brief by hand.
2. **Hand over.** Give the subagent the brief and `TASK.md` only. It writes `briefs/<slug>.report.md`.
3. **Validate.** `validate` checks a brief or a report and prints one line per problem.
4. **File.** `file` validates the report, appends one entry to `journals/<date>.md` (brief, step, result, what changed, check, minutes as actual time or "not measured"), and marks the brief `filed`. Filing the same report again changes nothing.

The report is evidence of outputs. Read it, rerun the check when the result matters, and judge the outcome yourself.

## With or without a GRREAT vault

`brief.mjs` needs Node.js 22 or later and no install. `--directory` defaults to `docs/grreat`.

- `validate` needs no vault: it checks any file.
- `file` needs only a folder holding `briefs/<slug>.md` and `briefs/<slug>.report.md`. It creates `journals/` there. It reads no records.
- `cut` needs a record to cut from: a `<!-- grreat:record id=<id> ... -->` line in one of `README.md`, `goals.md`, `research.md`, `roadmap.md`, `execution.md`, `analysis.md` or `time.md` in that folder. `#<n>` picks the milestone line `**<n>. Title.**` inside it. Without a vault, a one-line `roadmap.md` such as `<!-- grreat:record id=task.login-limit -->` followed by a heading and the task text is enough, or write the brief by hand.

A brief's `step` must look like a record id (`roadmap.next#2`, `task.login-limit`). Only the `grreat` skill's `validate.mjs` checks that the record exists, as part of validating a vault.
