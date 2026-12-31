# grreat-briefs releases

## 1.0.0

- First release as its own skill. Task briefs were drafted inside the `grreat` skill and never released there.
- `brief.mjs cut` writes a brief from a step record or a numbered milestone in it; `validate` checks a brief or a report; `file` appends the report to the dated journal as evidence with actual time and marks the brief filed.
- `TASK.md` is the one file a subagent loads to work from a brief.
- Works in a GRREAT vault or any folder; Node.js 22 or later, no install.
