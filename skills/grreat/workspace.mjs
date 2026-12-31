#!/usr/bin/env node
/**
 * Standalone GRREAT folder-native workspace helper (Node 22+, zero npm dependencies).
 * Works when extracted outside the GRREAT repository.
 *
 * Subcommands:
 *   validate  --directory <dir>
 *   proposal  --directory <dir> --run <run-id>
 *   commit    --directory <dir> --message <subject> [--run <id>] [--actor <actor>] [--intent <text>]
 *   index     --directory <dir> [--directory <dir2> ...] [--query <text>] [--limit <n>]
 */

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RECORD_ID_RE = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const WORKSPACE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,62}$/;
const CROSS_REPO_REF_RE = /^(workspace|project):([a-zA-Z0-9][a-zA-Z0-9._-]{1,62})#([a-z][a-z0-9]*(?:[._-][a-z0-9]+)*)$/;
const RECORD_COMMENT_RE = /<!--\s*grreat:record\s+([^>]+?)\s*-->/g;

const FORBIDDEN_PATHS = [
  /(^|\/)\.sync\.json$/,
  /(^|\/)\.env(\..+)?$/,
  /(^|\/)\.dev\.vars$/,
  /(^|\/)\.zvec-grep(\/|$)/,
  /(^|\/)\.grreat\/local(\/|$)/,
];

const SECRET_PATTERNS = [
  { re: /\bart_v[12]_[a-z0-9_]{20,}/, label: 'Cloudflare Artifacts token' },
  { re: /\bsk_(live|test)_[A-Za-z0-9]{16,}/, label: 'Secret API key' },
  { re: /\bgh[pousr]_[A-Za-z0-9]{20,}/, label: 'GitHub token' },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, label: 'Private key block' },
];

function readDirFiles(rootDir) {
  const files = new Map();
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (entry === '.git' || entry === 'node_modules') continue;
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) {
        const rel = relative(rootDir, full).replace(/\\/g, '/').replace(/^\/+/, '');
        files.set(rel, readFileSync(full, 'utf8'));
      }
    }
  };
  walk(rootDir);
  return files;
}

function parseRecordsFromMarkdown(file, md) {
  const records = [];
  if (md.startsWith('---\n') || md.startsWith('---\r\n')) {
    const end = /\r?\n---(?:\r?\n|$)/.exec(md.slice(3));
    if (end) {
      const attrs = {};
      const relations = [];
      let inRels = false;
      let cur = null;
      for (const raw of md.slice(3, 3 + end.index).split(/\r?\n/)) {
        const t = raw.trim();
        if (!t || t.startsWith('#')) continue;
        if (inRels) {
          if (!raw.startsWith(' ') && !raw.startsWith('\t') && !t.startsWith('-')) {
            if (cur?.kind && cur?.target) relations.push(cur);
            cur = null;
            inRels = false;
          } else {
            if (t.startsWith('-')) {
              if (cur?.kind && cur?.target) relations.push(cur);
              cur = {};
              const kv = /^([a-zA-Z0-9_-]+):\s*(.+)$/.exec(t.slice(1).trim());
              if (kv) cur[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
            } else if (cur) {
              const kv = /^([a-zA-Z0-9_-]+):\s*(.+)$/.exec(t);
              if (kv) cur[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
            }
            continue;
          }
        }
        if (/^relations:\s*$/.test(t)) { inRels = true; continue; }
        const kv = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(t);
        if (kv) attrs[kv[1]] = kv[2].replace(/^["']|["']$/g, '');
      }
      if (cur?.kind && cur?.target) relations.push(cur);
      if (attrs.id) {
        records.push({
          id: attrs.id,
          file,
          section: attrs.section,
          parent: attrs.parent && attrs.parent !== 'none' ? attrs.parent : null,
          relations,
        });
      }
    }
  }
  for (const m of md.matchAll(RECORD_COMMENT_RE)) {
    const attrs = {};
    for (const kv of m[1].matchAll(/([a-z][a-z0-9_-]*)=([^\s]+)/gi)) attrs[kv[1]] = kv[2];
    if (!attrs.id) continue;
    const relations = [];
    if (attrs.relations) {
      for (const pair of attrs.relations.split(',').filter(Boolean)) {
        const at = pair.indexOf('@');
        if (at > 0 && at < pair.length - 1) relations.push({ kind: pair.slice(0, at), target: pair.slice(at + 1) });
      }
    }
    records.push({
      id: attrs.id,
      file,
      section: attrs.section,
      parent: attrs.parent && attrs.parent !== 'none' ? attrs.parent : null,
      relations,
    });
  }
  return records;
}

export function validateWorkspaceDirectory(dir) {
  const files = readDirFiles(resolve(dir));
  const errors = [];
  const warnings = [];

  for (const [path, content] of files.entries()) {
    if (FORBIDDEN_PATHS.some((re) => re.test(path))) {
      errors.push({ code: 'FORBIDDEN_FILE', path, message: `Forbidden file committed: ${path}` });
    }
    for (const s of SECRET_PATTERNS) {
      if (s.re.test(content)) {
        errors.push({ code: 'SECRET_DETECTED', path, message: `Potential ${s.label} in ${path}` });
      }
    }
  }

  const map = files.get('AGENTS.md');
  if (!map || !map.trim()) {
    errors.push({ code: 'MISSING_MAP', path: 'AGENTS.md', message: 'Root AGENTS.md map is required' });
  } else if (map.split(/\r?\n/).length > 200) {
    warnings.push({ code: 'LONG_MAP', path: 'AGENTS.md', message: 'AGENTS.md exceeds 200 lines' });
  }

  let manifest = null;
  const manifestRaw = files.get('.grreat/workspace.json');
  if (!manifestRaw) {
    errors.push({ code: 'MISSING_MANIFEST', path: '.grreat/workspace.json', message: 'Missing .grreat/workspace.json' });
  } else {
    try {
      manifest = JSON.parse(manifestRaw);
      if (manifest.formatVersion !== 1 || !WORKSPACE_ID_RE.test(manifest.workspaceId ?? '') || !['user', 'project', 'get'].includes(manifest.kind)) {
        errors.push({ code: 'INVALID_MANIFEST', path: '.grreat/workspace.json', message: 'Invalid workspace manifest fields' });
      }
    } catch {
      errors.push({ code: 'INVALID_MANIFEST_JSON', path: '.grreat/workspace.json', message: 'Invalid JSON in .grreat/workspace.json' });
    }
  }

  const records = [];
  const byId = new Map();
  for (const [path, content] of files.entries()) {
    if (!path.endsWith('.md')) continue;
    for (const rec of parseRecordsFromMarkdown(path, content)) {
      records.push(rec);
      if (!RECORD_ID_RE.test(rec.id)) {
        errors.push({ code: 'INVALID_RECORD_ID', path, message: `Invalid record id: ${rec.id}` });
      }
      if (byId.has(rec.id)) {
        errors.push({ code: 'DUPLICATE_RECORD_ID', path, message: `Duplicate record id: ${rec.id}` });
      } else {
        byId.set(rec.id, rec);
      }
    }
  }

  for (const rec of records) {
    const targets = [...(rec.parent ? [rec.parent] : []), ...rec.relations.map((r) => r.target)];
    for (const target of targets) {
      if (target.includes(':')) {
        if (!CROSS_REPO_REF_RE.test(target)) {
          errors.push({ code: 'INVALID_CROSS_REF', path: rec.file, message: `Malformed cross-repo ref: ${target}` });
        }
      } else if (!byId.has(target)) {
        errors.push({ code: 'MISSING_TARGET', path: rec.file, message: `Missing local target: ${target}` });
      }
    }
  }

  return { valid: errors.length === 0, manifest, recordCount: records.length, errors, warnings };
}

export function indexWorkspaceDirectories(dirs, query = '', limit = 5) {
  const maps = [];
  const nodes = new Map();
  const nodeTexts = new Map();
  const edges = [];

  for (const dir of dirs) {
    const abs = resolve(dir);
    const files = readDirFiles(abs);
    let workspaceId = abs.split('/').pop() ?? 'workspace';
    if (files.has('.grreat/workspace.json')) {
      try {
        workspaceId = JSON.parse(files.get('.grreat/workspace.json')).workspaceId ?? workspaceId;
      } catch { /* ignore */ }
    }
    for (const [path, content] of files.entries()) {
      if (path === 'AGENTS.md' || path.endsWith('/AGENTS.md')) {
        maps.push({ workspaceId, path, content });
        continue;
      }
      if (!path.endsWith('.md')) continue;
      for (const rec of parseRecordsFromMarkdown(path, content)) {
        const key = `${workspaceId}#${rec.id}`;
        const title = (/^#\s+(.+)$/m.exec(content)?.[1] ?? rec.id).trim();
        nodes.set(key, { key, workspaceId, id: rec.id, file: path, section: rec.section, title });
        nodeTexts.set(key, `${rec.id} ${title} ${content}`.toLowerCase());
        const rels = [...(rec.parent ? [{ kind: 'belongs-to', target: rec.parent }] : []), ...rec.relations];
        for (const r of rels) {
          const cross = CROSS_REPO_REF_RE.exec(r.target);
          const to = cross ? `${cross[2]}#${cross[3]}` : `${workspaceId}#${r.target}`;
          edges.push({ from: key, to, kind: r.kind, crossRepo: Boolean(cross) });
        }
      }
    }
  }

  if (!query.trim()) {
    return { maps, nodeCount: nodes.size, edgeCount: edges.length, edges };
  }

  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  const scored = [];
  for (const [key, node] of nodes.entries()) {
    const text = nodeTexts.get(key) ?? '';
    let score = 0;
    for (const t of terms) {
      if (node.id.toLowerCase().includes(t)) score += 5;
      if (node.title.toLowerCase().includes(t)) score += 4;
      if (text.includes(t)) score += 1;
    }
    if (score > 0) scored.push({ node, score });
  }
  scored.sort((a, b) => b.score - a.score || a.node.key.localeCompare(b.node.key));
  const directHits = scored.slice(0, limit);
  const hitKeys = new Set(directHits.map((h) => h.node.key));
  const related = [];
  const seenRel = new Set();
  for (const h of directHits) {
    for (const e of edges) {
      const other = e.from === h.node.key ? e.to : e.to === h.node.key ? e.from : null;
      if (other && !hitKeys.has(other) && !seenRel.has(other) && nodes.has(other)) {
        seenRel.add(other);
        related.push(nodes.get(other));
      }
    }
  }
  return { maps, directHits, relatedNodes: related, edges: edges.filter((e) => hitKeys.has(e.from) || hitKeys.has(e.to)) };
}

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  const opts = { directories: [] };
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    if (flag === '--directory' || flag === '-d') opts.directories.push(rest[++i]);
    else if (flag === '--run') opts.run = rest[++i];
    else if (flag === '--message' || flag === '-m') opts.message = rest[++i];
    else if (flag === '--actor') opts.actor = rest[++i];
    else if (flag === '--intent') opts.intent = rest[++i];
    else if (flag === '--query' || flag === '-q') opts.query = rest[++i];
    else if (flag === '--limit') opts.limit = Number(rest[++i]);
  }
  if (opts.directories.length === 0) opts.directories.push(process.cwd());
  return { command, opts };
}

function main(argv) {
  const { command, opts } = parseCliArgs(argv);
  const dir = resolve(opts.directories[0]);

  if (command === 'validate') {
    const res = validateWorkspaceDirectory(dir);
    console.log(JSON.stringify(res, null, 2));
    if (!res.valid) process.exit(1);
    return;
  }

  if (command === 'proposal') {
    if (!opts.run || !/^[a-zA-Z0-9._-]+$/.test(opts.run)) {
      console.error('Expected --run <alphanumeric-run-id>');
      process.exit(1);
    }
    const branch = `proposal/${opts.run}`;
    execFileSync('git', ['checkout', '-B', branch], { cwd: dir, stdio: 'inherit' });
    console.log(`Switched to proposal branch ${branch}`);
    return;
  }

  if (command === 'commit') {
    if (!opts.message) {
      console.error('Expected --message <subject>');
      process.exit(1);
    }
    const check = validateWorkspaceDirectory(dir);
    if (!check.valid) {
      console.error(JSON.stringify(check.errors, null, 2));
      process.exit(1);
    }
    const trailers = [
      `GRREAT-Actor: ${opts.actor ?? 'agent:local'}`,
      ...(opts.run ? [`GRREAT-Run: ${opts.run}`] : []),
      ...(opts.intent ? [`GRREAT-Intent: ${opts.intent}`] : []),
    ];
    const msg = `${opts.message.trim()}\n\n${trailers.join('\n')}\n`;
    execFileSync('git', ['add', '-A'], { cwd: dir, stdio: 'inherit' });
    execFileSync('git', ['commit', '-m', msg], { cwd: dir, stdio: 'inherit' });
    return;
  }

  if (command === 'index') {
    const out = indexWorkspaceDirectories(opts.directories, opts.query ?? '', opts.limit ?? 5);
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  console.error('Usage: workspace.mjs <validate|proposal|commit|index> [--directory <dir>] ...');
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2));
}
