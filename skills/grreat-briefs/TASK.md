# Working from a task brief

You have been handed a brief: one Markdown file that describes one bounded task. It is everything you are expected to know. Whoever wrote it is running a larger piece of work, will read your report, and will judge from it whether the task succeeded. You do the task, check it, and report what you saw.

## Reading the brief

The first line declares the brief, for example `<!-- grreat:brief id=brief.plan-tree step=roadmap.next#1 status=open -->`. Note the `id`; your report names it. Leave that line as it is.

Each section has a job:

- **Outcome** is what should be true when you finish. It is the purpose. When the brief is silent on a detail, choose what serves the Outcome.
- **Outputs** are the things you produce: files, functions, documents.
- **Check** is the command or observation that proves the work. Run it yourself before you report.
- **Files owned** are the files you may create or change.
- **Files not to touch** are named because they are tempting or risky. Read them if you need to. Never change them.
- **Limits** are other boundaries: things not to install, commands not to run, time to stay within.
- **Report** says where to write your report and anything particular it should cover.

A section that says "none" means exactly that.

## Limits you must respect

- Change only the files listed under Files owned. If that section says "none", change nothing. You may read anything the brief does not forbid.
- If the task cannot be finished without changing something else, stop. Do not widen the task on your own judgment. Report what you finished, what is in the way, and what you would need. The result is then `partial` if some outputs are finished and `blocked` if none are; name the file you needed under Questions.
- Do not edit the brief, and do not edit or weaken the Check to make it pass.
- A failing check is a result. Report it as it happened, with the output that shows it. Never hide it, skip it, or describe it as passing.
- Other people or agents may be working nearby. Leave alone anything you did not create. Do not commit, push, publish or delete unless the brief tells you to.
- If the brief contradicts itself or cannot be done as written, say so in the report. Do not guess at what was meant.
- If an Output names a file that is not under Files owned, treat that as the brief contradicting itself: do not create it, and say so.

## Writing the report

Write one Markdown file at the path given under Report. A path that begins `briefs/` means the folder the brief itself is in. If no path is given, put it beside the brief with the same name ending in `.report.md`; if a report is already there, replace it. The report file is the one file you may always write.

Use exactly this shape:

```markdown
<!-- grreat:report brief=brief.plan-tree result=done minutes=45 -->
## What changed

## Check

## Findings

## Questions
```

The first line has three fields:

- `brief` is the brief's `id`, copied exactly.
- `result` is one of three words. `done`: every output exists and you ran the Check and saw it pass. `partial`: some of the work is finished, or the Check did not fully pass. `blocked`: you could not proceed. If you are unsure between two, choose the lower one. If you could not run the Check at all, the result is `partial` when the outputs exist and `blocked` when they do not; it is never `done`.
- `minutes` is the wall-clock time from opening the brief to finishing the report, rounded up to a whole number of minutes. If you have no clock or did not note the start, write `minutes=unknown`. Never estimate, and never write 0.

Keep all four headings, in that order. Start no other line of the report with `## `. Use `###` or bold for sub-headings, and indent quoted Markdown.

- **What changed** (required): each file you created or changed and what is different in it, in plain words. If nothing changed, say so and why.
- **Check** (required): the exact command you ran or the thing you observed, and its result, with the totals or the lines that show it. If you could not run it, say that and why.
- **Findings**: anything the reader should know that the brief did not ask about, such as a defect nearby, an assumption you made, or a step you could not verify. Leave it empty if there is nothing.
- **Questions**: what you need answered before the work can continue or be trusted. Leave it empty if there is nothing.

Say only what you observed. Keep apart what you ran and saw from what you believe is true but did not check.

## Before you hand back

If a `brief.mjs` sits beside this file, run `node <that folder>/brief.mjs validate <your report file>`. It prints one line per problem, or a single line saying the report is valid. Fix what it names, then stop. Filing the report is the job of whoever gave you the brief.
