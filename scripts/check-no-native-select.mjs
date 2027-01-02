#!/usr/bin/env node
/**
 * Guardrail ensuring packages/client uses CustomSelect instead of native
 * <select> / HTMLSelectElement elements.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGETS = [
  path.join(ROOT, 'packages', 'client', 'index.html'),
  path.join(ROOT, 'packages', 'client', 'src'),
];

function collectFiles(target, out = []) {
  if (!fs.existsSync(target)) return out;
  const stat = fs.statSync(target);
  if (stat.isFile()) {
    out.push(target);
    return out;
  }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else if (/\.(ts|tsx|js|jsx|html|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1');
}

const PATTERN = /<select\b|HTMLSelectElement|createElement\(['"]select['"]\)/g;
const violations = [];

for (const target of TARGETS) {
  for (const file of collectFiles(target)) {
    const cleaned = stripComments(fs.readFileSync(file, 'utf8'));
    const hits = cleaned.match(PATTERN);
    if (hits && hits.length > 0) {
      violations.push(`${path.relative(ROOT, file)}: ${[...new Set(hits)].join(', ')}`);
    }
  }
}

if (violations.length > 0) {
  console.error('[check-no-native-select] Native <select> usage detected:');
  for (const item of violations) console.error(`  - ${item}`);
  process.exit(1);
}

console.log('[check-no-native-select] OK: zero native <select> elements in client.');
