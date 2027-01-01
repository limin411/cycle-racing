#!/usr/bin/env node
/**
 * Validate relative Markdown links, HTML href/src references, and anchorless
 * file paths across the repository (excluding build outputs and dependencies).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'build', 'dist', '.agents', '.pi', 'coverage']);

function collectMarkdown(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectMarkdown(full, out);
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

const LINK_RE = /\[[^\]]*\]\(([^)#]+)(?:#[^)]*)?\)|href="([^"#]+)(?:#[^"]*)?"|src="([^"#]+)"/g;
const files = collectMarkdown(ROOT).sort();
const broken = [];

for (const file of files) {
  const raw = fs.readFileSync(file, 'utf8');
  const stripped = raw.replace(/```[\s\S]*?```/g, '');
  let match;
  while ((match = LINK_RE.exec(stripped)) !== null) {
    const target = (match[1] || match[2] || match[3] || '').trim();
    if (!target || /^(https?:|mailto:|#)/.test(target)) continue;
    const resolved = path.resolve(path.dirname(file), target);
    if (!fs.existsSync(resolved)) {
      broken.push(`${path.relative(ROOT, file)} -> ${target}`);
    }
  }
}

if (broken.length > 0) {
  console.error(`[check-docs-links] Found ${broken.length} broken link(s):`);
  for (const item of broken) console.error(`  - ${item}`);
  process.exit(1);
}

console.log(`[check-docs-links] Checked ${files.length} Markdown files: 0 broken links.`);
