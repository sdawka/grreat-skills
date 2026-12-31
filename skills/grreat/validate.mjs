#!/usr/bin/env node
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { validateWorkspace } from './validator.mjs';
import { readCanonicalFiles } from './sync.mjs';

// Task briefs (the separate grreat-briefs skill) live in a vault's `briefs/` folder. They are
// not records. The one thing checked here is that each brief names a step record that exists;
// the rest of a brief is checked by grreat-briefs. Kept here so this script needs no other skill.
const BRIEF_HEADER_RE = /^\uFEFF?\s*<!--\s*grreat:brief(?:\s+([^>]*?))?\s*-->/;
const BRIEF_STEP_RE = /^([a-z][a-z0-9]*(?:[.-][a-z0-9]+)*)(?:#\d+)?$/;

async function briefStepProblems(directory, recordIds) {
  const known = new Set(recordIds);
  let names;
  try { names = await readdir(join(directory, 'briefs')); } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return [];
    throw error;
  }
  const problems = [];
  for (const name of names.filter((entry) => entry.endsWith('.md') && !entry.endsWith('.report.md')).sort()) {
    let text;
    try { text = await readFile(join(directory, 'briefs', name), 'utf8'); } catch { continue; }
    const header = BRIEF_HEADER_RE.exec(text);
    if (!header) continue;
    const attributes = Object.fromEntries([...(header[1] ?? '').matchAll(/([a-z][a-z0-9_-]*)=([^\s]+)/gi)].map((match) => [match[1], match[2]]));
    const record = BRIEF_STEP_RE.exec(attributes.step ?? '')?.[1];
    const path = `briefs/${name}`;
    const id = attributes.id ?? 'brief';
    if (!record) problems.push({ path, message: `${id} has no usable step (${attributes.step ?? 'missing'})` });
    else if (!known.has(record)) problems.push({ path, message: `${id} names step ${attributes.step}, but record ${record} does not exist` });
  }
  return problems;
}

const directory = resolve(process.argv[2] ?? 'docs/grreat');
const files = await readCanonicalFiles(directory);
const report = validateWorkspace(files);
const errors = [
  ...report.errors,
  ...(await briefStepProblems(directory, report.records.map((record) => record.id)))
    .map((problem) => ({ code: 'BRIEF_STEP', ...problem })),
];
if (errors.length) {
  for (const error of errors) console.error(`${error.code}: ${error.path ? `${error.path}: ` : ''}${error.message}`);
  process.exitCode = 1;
} else {
  console.log(`GRREAT protocol v${report.manifest.version}: ${report.records.length} records valid`);
}
