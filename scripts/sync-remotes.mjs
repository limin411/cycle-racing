#!/usr/bin/env node
/**
 * Push the current branch (and optional tags) to all configured remotes
 * (`origin` and `mirror` when present) so dual remotes stay aligned.
 *
 * Usage:
 *   node scripts/sync-remotes.mjs
 *   node scripts/sync-remotes.mjs --tags
 */

import { spawnSync } from 'node:child_process';

const pushTags = process.argv.includes('--tags');

function capture(args) {
  const res = spawnSync('git', args, { encoding: 'utf8' });
  if (res.status !== 0) {
    console.error(`[sync-remotes] git ${args.join(' ')} failed:\n${res.stderr}`);
    process.exit(res.status ?? 1);
  }
  return res.stdout.trim();
}

const branch = capture(['rev-parse', '--abbrev-ref', 'HEAD']);
const remotes = capture(['remote']).split(/\r?\n/).filter(Boolean);

if (remotes.length === 0) {
  console.error('[sync-remotes] No git remotes configured.');
  process.exit(1);
}

for (const remote of remotes) {
  const args = ['push', remote, branch];
  if (pushTags) args.push('--tags');
  console.log(`[sync-remotes] git ${args.join(' ')}`);
  const res = spawnSync('git', args, { stdio: 'inherit' });
  if (res.status !== 0) process.exit(res.status ?? 1);
}
