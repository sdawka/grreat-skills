# Skill releases

## 1.5.0

- App sync places a record kept under a Roadmap record on that step: Execution and Time records support it, Research and Analysis records inform it. A relation synced earlier under the old kind is archived and created again with the new one.
- `validate.mjs` checks that each brief under a vault's `briefs/` folder names a step record that exists, and reports `BRIEF_STEP` when it does not. Briefs are not counted as records.
- Task briefs (cutting a brief, checking a brief or report, filing the report as journal evidence, and `TASK.md` for the subagent) are not part of this skill. They are the separate `grreat-briefs` skill.

## 1.4.0

- Added standalone zero-dependency `workspace.mjs` for folder-native GRREAT Git workspaces (`validate`, `proposal`, `commit` with `GRREAT-*` trailers, and local multi-repo `index` for selective context retrieval).
- Preserves full compatibility with `docs/grreat/` vaults, `validate.mjs`, `project.mjs`, and optional RPC sync.

## 1.3.2

- App sync maps an **Outputs** list on Goals and Roadmap records to native outputs: `- [ ]` planned, `- [x]` done, optional `— check: …`. Removing the list clears outputs the sync owned.

## 1.3.1

- Occasionally check `https://grreat.ca/downloads/grreat.version` at session start and offer an upgrade when a newer release exists; never upgrade without permission or block work.
- Earlier versioned download URLs redirect to the current release.

## 1.3.0

- Goals and roadmap milestones keep outputs (deliverables) distinct from the outcome they should cause; completing outputs does not establish the outcome.
- A milestone too large to do directly can become a child Goal; a GET is the base case you would not break down.
- Delegated subagents get a GET or a child GRREAT sized to the task, report outputs and evidence, and the delegating agent judges the outcome.

## 1.2.0

- Resume the manifest's selected active roadmap and execution records; show a bounded, read-only Git summary alongside recorded evidence.
- Keep routine progress in Now and the journal. Review milestone criteria against evidence and remaining gaps.
- Preview app sync with `--dry-run`; bind checkpoints to the verified endpoint and workspace. Existing populated checkpoints require explicit binding before their next sync.
- Publish versioned archives and SHA-256 checksums alongside the latest download. Local Markdown tracking still needs no account or external dependency beyond Node.js.

## 1.1.0

Consolidated the GRREAT project protocol and user skill into one standalone skill: Plan-mode handoff, ongoing-project adoption, linked Markdown, optional app sync, and optional project-scoped semantic retrieval. The preserved 1.1.0 archive matches released commit `ffd6a19`, including canonical-file containment and support for symlinked vault roots.
