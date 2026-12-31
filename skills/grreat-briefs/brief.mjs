#!/usr/bin/env node
/**
 * Task briefs: hand one bounded task to an agent that knows nothing else, and file what
 * comes back as journal evidence. Briefs and reports are Markdown files under `briefs/`
 * in a GRREAT vault or any folder. Zero dependencies; Node.js 22 or newer.
 *
 *   brief.mjs cut --directory <vault> --step <record id>[#<n>] [--slug <slug>]
 *   brief.mjs validate <file>
 *   brief.mjs file --directory <vault> --report <file> [--date <YYYY-MM-DD>]
 */
import { createHash } from 'node:crypto';
import { appendFile, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRIEF_SECTIONS = ['Outcome', 'Outputs', 'Check', 'Files owned', 'Files not to touch', 'Limits', 'Report'];
export const BRIEF_REQUIRED_SECTIONS = ['Outcome', 'Outputs', 'Check', 'Report'];
export const BRIEF_STATUSES = ['open', 'returned', 'filed'];
export const REPORT_SECTIONS = ['What changed', 'Check', 'Findings', 'Questions'];
export const REPORT_REQUIRED_SECTIONS = ['What changed', 'Check'];
export const REPORT_RESULTS = ['done', 'partial', 'blocked'];

// The vault notes that may declare records. Kept here so this script needs no other file.
const RECORD_FILES = ['README.md', 'goals.md', 'research.md', 'roadmap.md', 'execution.md', 'analysis.md', 'time.md'];
// The declaration is the first thing in the file, so an example further down is never one.
const HEADER_RE = /^\uFEFF?\s*(<!--\s*grreat:(brief|report)(?:\s+([^>]*?))?\s*-->)/;
// What `cut` writes under Outputs. A brief still carrying it has not been filled in.
const OUTPUTS_PLACEHOLDER = '- The changes that make the Check below pass, each named under "What changed" in the report.';
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const RECORD_RE = /<!--\s*grreat:record\s+([^>]+?)\s*-->/g;
const RECORD_ID = '[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*';
const STEP_RE = new RegExp(`^(${RECORD_ID})(?:#(\\d+))?$`);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BRIEF_ID_RE = /^brief\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MILESTONE_RE = /^\*\*(\d+)\.\s+(.+?)\*\*\s*(.*)$/;
const CHECK_RE = /^\s*[-*]\s+Check:\s*(.*)$/i;

class Refusal extends Error {}

function parseAttributes(source) {
  const attributes = {};
  for (const match of source.matchAll(/([a-z][a-z0-9_-]*)=([^\s]+)/gi)) attributes[match[1]] = match[2];
  return attributes;
}

/** The `grreat:brief` or `grreat:report` declaration that opens a file, or null. It must be the first non-blank line. */
export function parseHeader(markdown) {
  const match = HEADER_RE.exec(markdown);
  if (!match) return null;
  return { kind: match[2], attributes: parseAttributes(match[3] ?? ''), index: match[0].length - match[1].length, length: match[1].length };
}

/**
 * Body text under each `## ` heading, trimmed, with `\n` line endings. A repeated heading
 * keeps its first body. A `## ` line inside a fenced code block is content, not a heading.
 */
export function parseSections(markdown) {
  const found = {};
  let heading = null;
  let body = [];
  let fence = null;
  const close = () => {
    if (heading !== null && !Object.hasOwn(found, heading)) found[heading] = body.join('\n').trim();
  };
  for (const line of markdown.split(/\r?\n/)) {
    const mark = FENCE_RE.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
    } else if (mark && !(mark[1][0] === '`' && mark[2].includes('`'))) {
      fence = mark[1];
    } else {
      const title = /^## +(.+?)[ \t]*$/.exec(line)?.[1];
      if (title !== undefined) {
        close();
        heading = title;
        body = [];
        continue;
      }
    }
    body.push(line);
  }
  close();
  return found;
}

/** Split a step reference into its record id and optional milestone number. */
export function parseStep(step) {
  const match = STEP_RE.exec(step ?? '');
  if (!match) return null;
  return { record: match[1], milestone: match[2] === undefined ? null : Number(match[2]) };
}

function sectionProblems(markdown, all, required) {
  const problems = [];
  const sections = parseSections(markdown);
  for (const heading of all) {
    if (!Object.hasOwn(sections, heading)) problems.push(`section "${heading}" is missing`);
    else if (required.includes(heading) && !sections[heading]) problems.push(`section "${heading}" is empty`);
  }
  return problems;
}

/** Every rule a brief or report breaks, one sentence each. An empty list means valid. */
export function validateDocument(markdown) {
  const header = parseHeader(markdown);
  if (!header) return { kind: null, problems: ['not a brief or a report: no grreat:brief or grreat:report declaration found'] };
  const { kind, attributes } = header;
  const problems = [];
  if (kind === 'brief') {
    if (!attributes.id) problems.push('id is missing');
    else if (!BRIEF_ID_RE.test(attributes.id)) problems.push(`id "${attributes.id}" must look like brief.<slug>, in lower case with hyphens`);
    if (!attributes.step) problems.push('step is missing');
    else if (!parseStep(attributes.step)) problems.push(`step "${attributes.step}" must be a record id, optionally followed by #<number>`);
    if (!attributes.status) problems.push('status is missing');
    else if (!BRIEF_STATUSES.includes(attributes.status)) problems.push(`status "${attributes.status}" must be one of ${BRIEF_STATUSES.join(', ')}`);
    problems.push(...sectionProblems(markdown, BRIEF_SECTIONS, BRIEF_REQUIRED_SECTIONS));
    if (attributes.status === 'open' && (parseSections(markdown).Outputs ?? '').replace(/\s+/g, ' ') === OUTPUTS_PLACEHOLDER) {
      problems.push('section "Outputs" still holds the line cut wrote: fill it in with the things this task must produce');
    }
  } else {
    if (!attributes.brief) problems.push('brief is missing: the report must name the brief it answers');
    if (!attributes.result) problems.push('result is missing');
    else if (!REPORT_RESULTS.includes(attributes.result)) problems.push(`result "${attributes.result}" must be one of ${REPORT_RESULTS.join(', ')}`);
    if (attributes.minutes === undefined) problems.push('minutes is missing: write a whole number, or unknown');
    else if (attributes.minutes !== 'unknown' && !/^\d+$/.test(attributes.minutes)) {
      problems.push(`minutes "${attributes.minutes}" must be a whole number, or unknown`);
    }
    problems.push(...sectionProblems(markdown, REPORT_SECTIONS, REPORT_REQUIRED_SECTIONS));
  }
  return { kind, attributes, problems };
}

/** The briefs in a vault (not their reports): path within the vault, declared attributes, text. */
export async function readBriefs(directory) {
  const folder = join(resolve(directory), 'briefs');
  let names;
  try { names = await readdir(folder); } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return [];
    throw error;
  }
  const briefs = [];
  for (const name of names.filter((entry) => entry.endsWith('.md') && !entry.endsWith('.report.md')).sort()) {
    let text;
    try { text = await readFile(join(folder, name), 'utf8'); } catch { continue; }
    const header = parseHeader(text);
    if (header?.kind === 'brief') briefs.push({ path: `briefs/${name}`, attributes: header.attributes, text });
  }
  return briefs;
}

/** One problem per brief whose `step` names a record that is not in `recordIds`. */
export async function briefStepProblems(directory, recordIds) {
  const known = new Set(recordIds);
  const problems = [];
  for (const brief of await readBriefs(directory)) {
    const step = parseStep(brief.attributes.step);
    if (!step) {
      problems.push({ path: brief.path, message: `${brief.attributes.id ?? 'brief'} has no usable step (${brief.attributes.step ?? 'missing'})` });
    } else if (!known.has(step.record)) {
      problems.push({ path: brief.path, message: `${brief.attributes.id ?? 'brief'} names step ${brief.attributes.step}, but record ${step.record} does not exist` });
    }
  }
  return problems;
}

async function findRecord(directory, id) {
  for (const file of RECORD_FILES) {
    let text;
    try { text = (await readFile(join(directory, file), 'utf8')).replace(/\r\n/g, '\n'); } catch { continue; }
    const matches = [...text.matchAll(RECORD_RE)];
    for (let index = 0; index < matches.length; index += 1) {
      const attributes = parseAttributes(matches[index][1]);
      if (attributes.id !== id) continue;
      const start = matches[index].index + matches[index][0].length;
      const end = index + 1 < matches.length ? matches[index + 1].index : text.length;
      return { file, attributes, body: text.slice(start, end) };
    }
  }
  return null;
}

function slugify(title) {
  return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Separate "Check:" list items from the rest of a step's lines. */
function splitChecks(lines) {
  const text = [];
  const checks = [];
  for (const line of lines) {
    const match = CHECK_RE.exec(line);
    if (match) checks.push(match[1].trim());
    else text.push(line);
  }
  return { text, checks: checks.filter(Boolean) };
}

/** Headings inside a step would read as brief sections, so they become bold lines. */
function withoutHeadings(lines) {
  return lines.map((line) => line.replace(/^#{1,6}\s+(.+?)\s*$/, '**$1**'));
}

function milestoneStep(record, number) {
  const lines = record.body.split('\n');
  const start = lines.findIndex((line) => Number(MILESTONE_RE.exec(line)?.[1] ?? NaN) === number);
  if (start === -1) return null;
  const [, , rawTitle, rest] = MILESTONE_RE.exec(lines[start]);
  const block = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (MILESTONE_RE.test(line) || /^#{1,6}\s/.test(line) || /^(?:---+|\*\*\*+)\s*$/.test(line)) break;
    if (!line.trim()) {
      // A blank line ends the milestone unless its list simply continues after it.
      const next = lines.slice(index + 1).find((later) => later.trim());
      if (next === undefined || !/^\s*[-*]\s/.test(next) || MILESTONE_RE.test(next)) break;
    }
    block.push(line);
  }
  const { text, checks } = splitChecks(block);
  const requirements = [...new Set((/\bFulfils\b([^;.]*)/i.exec(rest)?.[1] ?? '').match(/\bR\d+\b/g) ?? [])];
  return {
    title: rawTitle.trim().replace(/\.$/, ''),
    outcome: [rest.trim(), text.join('\n').trim()].filter(Boolean).join('\n\n'),
    checks,
    requirements,
  };
}

function recordStep(record) {
  const lines = record.body.split('\n');
  const headingIndex = lines.findIndex((line) => /^#{1,6}\s+\S/.test(line));
  const title = headingIndex === -1 ? record.attributes.id : lines[headingIndex].replace(/^#{1,6}\s+/, '').trim();
  if (headingIndex !== -1) lines.splice(headingIndex, 1);
  const { text, checks } = splitChecks(lines);
  return { title, outcome: withoutHeadings(text).join('\n').trim(), checks, requirements: [] };
}

function renderBrief({ slug, step, goal, requirements, title, outcome, checks }) {
  const attributes = [`id=brief.${slug}`, `step=${step}`];
  if (goal) attributes.push(`goal=${goal}`);
  if (requirements.length) attributes.push(`requirements=${requirements.join(',')}`);
  attributes.push('status=open');
  const check = checks.length > 1 ? checks.map((line) => `- ${line}`).join('\n') : (checks[0] ?? '');
  return [
    `<!-- grreat:brief ${attributes.join(' ')} -->`,
    `# ${title}`,
    '',
    '## Outcome', '', outcome, '',
    '## Outputs', '', OUTPUTS_PLACEHOLDER, '',
    '## Check', '', check, '',
    '## Files owned', '', 'none', '',
    '## Files not to touch', '', 'none', '',
    '## Limits', '', 'none', '',
    '## Report', '',
    `Write \`briefs/${slug}.report.md\`. Its first line declares \`grreat:report\` with \`brief=brief.${slug}\`, a \`result\` of \`done\`, \`partial\` or \`blocked\`, and \`minutes\` as a whole number or \`unknown\`. Then four sections: What changed, Check, Findings, Questions.`,
    '',
  ].join('\n').replace(/\n{3,}/g, '\n\n');
}

function options(args, allowed) {
  const values = {};
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (!name.startsWith('--') || !allowed.includes(name.slice(2))) throw new Refusal(`Unknown argument: ${name}`);
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Refusal(`${name} needs a value`);
    values[name.slice(2)] = value;
    index += 1;
  }
  return values;
}

/** Write a brief prefilled from a roadmap step. Returns the new file's path. */
export async function cutBrief({ directory, step, slug }) {
  const root = resolve(directory);
  const reference = parseStep(step);
  if (!reference) throw new Refusal(`Step "${step}" must be a record id, optionally followed by #<number>`);
  const record = await findRecord(root, reference.record);
  if (!record) throw new Refusal(`Record ${reference.record} was not found in ${root}`);
  const source = reference.milestone === null ? recordStep(record) : milestoneStep(record, reference.milestone);
  if (!source) throw new Refusal(`Record ${reference.record} (${record.file}) has no milestone numbered ${reference.milestone}`);
  const name = slug ?? slugify(source.title);
  if (!SLUG_RE.test(name)) throw new Refusal(`Slug "${name}" must be lower-case letters and digits joined by hyphens; pass --slug`);
  const parent = record.attributes.parent && record.attributes.parent !== 'none' ? record.attributes.parent : null;
  const text = renderBrief({ ...source, slug: name, step, goal: parent });
  const path = join(root, 'briefs', `${name}.md`);
  const notAFolder = () => new Refusal(`${join(root, 'briefs')} exists but is not a folder, so no brief can be written there. Move or rename it, then cut again`);
  try { await mkdir(join(root, 'briefs'), { recursive: true }); } catch (error) {
    if (error?.code === 'EEXIST' || error?.code === 'ENOTDIR') throw notAFolder();
    throw error;
  }
  try { await writeFile(path, text, { flag: 'wx' }); } catch (error) {
    if (error?.code === 'EEXIST') throw new Refusal(`briefs/${name}.md already exists; it was not overwritten. Pass --slug to cut another brief for this step`);
    if (error?.code === 'ENOTDIR') throw notAFolder();
    throw error;
  }
  // An unfilled Outputs section is reported here and refused by `validate`, not by `cut`.
  return { path, problems: validateDocument(text).problems };
}

function today() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

const entryMarker = (id) => `Task brief \`${id}\``;

/** Identifies a report by its content, whatever its line endings, so the same report is journaled once. */
function fingerprint(reportText) {
  const normal = reportText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  return `sha256:${createHash('sha256').update(normal).digest('hex').slice(0, 16)}`;
}

/** One journal list item. Text that opens with a list, fence, quote or table goes under the label, not beside it. */
function journalItem(label, text) {
  const lines = text.split('\n');
  const indented = (rest) => rest.map((line) => (line.trim() ? `  ${line}` : ''));
  if (/^\s*(?:[-*+]\s|\d+[.)]\s|`{3,}|~{3,}|>|\||#)/.test(lines[0])) return [`- ${label}`, ...indented(lines)].join('\n');
  return [`- ${label}: ${lines[0]}`, ...indented(lines.slice(1))].join('\n');
}

/** Whether some journal already holds an entry for this brief written from this very report. */
async function alreadyJournaled(journals, id, print) {
  let names;
  try { names = await readdir(journals); } catch { return false; }
  for (const name of names.filter((entry) => entry.endsWith('.md'))) {
    const text = await readFile(join(journals, name), 'utf8').catch(() => '');
    let inEntry = false;
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('## ')) inEntry = line.includes(entryMarker(id));
      else if (inEntry && line.includes(print)) return true;
    }
  }
  return false;
}

async function sameFolder(one, other) {
  const [first, second] = await Promise.all([one, other].map((path) => realpath(path).catch(() => resolve(path))));
  return first === second;
}

/** The one brief a report may file: `briefs/<slug>.md` with id `brief.<slug>`, for `briefs/<slug>.report.md`. */
async function briefForReport(root, reportPath, briefId) {
  const slug = /^(.+)\.report\.md$/.exec(basename(reportPath))?.[1];
  if (!slug || !await sameFolder(dirname(reportPath), join(root, 'briefs'))) {
    throw new Refusal(`Report ${reportPath} is not where a report belongs: it must be ${join(root, 'briefs')}/<slug>.report.md, beside the brief briefs/<slug>.md it answers`);
  }
  if (briefId !== `brief.${slug}`) {
    throw new Refusal(`Report briefs/${slug}.report.md declares brief=${briefId}, but a report with that file name answers brief.${slug}. Correct the declaration or rename the report; nothing was filed`);
  }
  const briefs = await readBriefs(root);
  const path = `briefs/${slug}.md`;
  const sameId = briefs.filter((candidate) => candidate.attributes.id === briefId);
  if (sameId.length > 1) {
    throw new Refusal(`${sameId.length} briefs carry the id ${briefId}: ${sameId.map((candidate) => candidate.path).join(', ')}. Give each brief its own id, matching its file name; nothing was filed`);
  }
  const brief = briefs.find((candidate) => candidate.path === path);
  if (brief && brief.attributes.id !== briefId) {
    throw new Refusal(`${path} declares id=${brief.attributes.id ?? '(none)'}, but its file name makes it ${briefId}. Make the id and the file name agree; nothing was filed`);
  }
  if (!brief && sameId.length) {
    throw new Refusal(`Brief ${briefId} is declared by ${sameId[0].path}, but a brief with that id belongs in ${path}. Make the id and the file name agree; nothing was filed`);
  }
  if (!brief) throw new Refusal(`Brief ${briefId} was not found: ${join(root, path)} is missing or does not open with a grreat:brief declaration`);
  return brief;
}

/** Add one entry to the end of the dated journal. Bytes already in the journal are never rewritten. */
async function appendEntry(journals, day, entry) {
  const journal = join(journals, `${day}.md`);
  await mkdir(journals, { recursive: true });
  let existing = null;
  try { existing = await readFile(journal, 'utf8'); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
  if (existing === null) {
    await writeFile(journal, `# ${day}\n\n${entry}`, { flag: 'wx' });
  } else if (!existing.trim()) {
    await appendFile(journal, `# ${day}\n\n${entry}`);
  } else {
    const windows = existing.includes('\r\n');
    const addition = `${existing.endsWith('\n') ? '' : '\n'}\n${entry}`;
    await appendFile(journal, windows ? addition.replace(/\n/g, '\r\n') : addition);
  }
  return journal;
}

/**
 * Validate a report, append it to the dated journal as evidence, and mark its brief filed.
 * A report already journaled (the same content, for the same brief) is not journaled again.
 */
export async function fileReport({ directory, report, date }) {
  const root = resolve(directory);
  const day = date ?? today();
  if (!validDate(day)) throw new Refusal(`Invalid --date "${day}": use a real date written as YYYY-MM-DD`);
  const reportPath = resolve(report);
  let reportText;
  try { reportText = await readFile(reportPath, 'utf8'); } catch { throw new Refusal(`Report ${reportPath} could not be read`); }
  const checked = validateDocument(reportText);
  if (checked.kind !== 'report') checked.problems.unshift('not a report: no grreat:report declaration found');
  if (checked.problems.length) throw new Refusal(checked.problems.map((problem) => `${reportPath}: ${problem}`).join('\n'));

  const { brief: briefId, result, minutes } = checked.attributes;
  const brief = await briefForReport(root, reportPath, briefId);
  const briefProblems = validateDocument(brief.text).problems;
  if (briefProblems.length) throw new Refusal(briefProblems.map((problem) => `${brief.path}: ${problem}`).join('\n'));

  const journals = join(root, 'journals');
  const print = fingerprint(reportText);
  const filed = brief.attributes.status === 'filed';
  let journal = null;
  if (!await alreadyJournaled(journals, briefId, print)) {
    const sections = parseSections(reportText);
    const title = /^# +(.+?)\s*$/m.exec(brief.text)?.[1];
    const lines = [
      `## ${day} — ${entryMarker(briefId)}: ${result}`,
      '',
      `- Brief: \`${briefId}\` (\`${brief.path}\`)${title ? `, ${title}` : ''}.`,
      `- Step: \`${brief.attributes.step}\`.`,
      `- Result: ${result}, as reported in \`${brief.path.replace(/\.md$/, '.report.md')}\` (\`${print}\`).`,
      journalItem('What changed', sections['What changed']),
      journalItem('Check', sections.Check),
    ];
    if (sections.Findings) lines.push(journalItem('Findings', sections.Findings));
    if (sections.Questions) lines.push(journalItem('Questions', sections.Questions));
    lines.push(minutes === 'unknown' ? '- Time: not measured.' : `- Time: ${Number(minutes)} minutes actual.`);
    journal = await appendEntry(journals, day, `${lines.join('\n')}\n`);
  } else if (filed) {
    return { changed: false, brief: brief.path };
  }

  if (!filed) {
    // Only the status value changes, so a declaration closed without a space stays a comment.
    const header = parseHeader(brief.text);
    const declaration = brief.text.slice(header.index, header.index + header.length).replace(/(\s)status=\S+?(?=\s|-->)/, '$1status=filed');
    await writeFile(join(root, brief.path), `${brief.text.slice(0, header.index)}${declaration}${brief.text.slice(header.index + header.length)}`);
  }
  return { changed: true, brief: brief.path, journal };
}

const USAGE = `Usage:
  brief.mjs cut --directory <vault> --step <record id>[#<n>] [--slug <slug>]
  brief.mjs validate <file>
  brief.mjs file --directory <vault> --report <file> [--date <YYYY-MM-DD>]`;

async function main([command, ...args]) {
  if (command === 'cut') {
    const { directory = 'docs/grreat', step, slug } = options(args, ['directory', 'step', 'slug']);
    if (!step) throw new Refusal(`cut needs --step\n${USAGE}`);
    const { path, problems } = await cutBrief({ directory, step, slug });
    console.log(`Wrote ${path}`);
    for (const problem of problems) console.log(`Still to fill in: ${problem}`);
    console.log('Before handing it over: list the Outputs and the Files owned (now "none", so the agent may change nothing), and check the Outcome reads alone.');
  } else if (command === 'validate') {
    if (args.length !== 1) throw new Refusal(`validate needs one file\n${USAGE}`);
    const path = resolve(args[0]);
    let text;
    try { text = await readFile(path, 'utf8'); } catch { throw new Refusal(`${path} could not be read`); }
    const { kind, problems } = validateDocument(text);
    if (problems.length) throw new Refusal(problems.map((problem) => `${path}: ${problem}`).join('\n'));
    console.log(`${kind} valid: ${path}`);
  } else if (command === 'file') {
    const { directory = 'docs/grreat', report, date } = options(args, ['directory', 'report', 'date']);
    if (!report) throw new Refusal(`file needs --report\n${USAGE}`);
    const outcome = await fileReport({ directory, report, date });
    console.log(outcome.changed
      ? `Filed ${outcome.brief}${outcome.journal ? ` in ${outcome.journal}` : ' (its journal entry already existed)'}`
      : `${outcome.brief} is already filed; nothing changed`);
  } else {
    throw new Refusal(USAGE);
  }
}

if (process.argv[1] && await realpath(process.argv[1]).catch(() => undefined) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Refusal ? error.message : (error?.stack ?? String(error)));
    process.exitCode = 1;
  });
}
