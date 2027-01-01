#!/usr/bin/env node
/**
 * Cross-platform Blender CLI launcher.
 *
 * Resolution order:
 *   1. BLENDER_PATH environment variable
 *   2. `blender` executable on PATH
 *   3. Common macOS / Windows default installation paths
 *
 * Usage:
 *   node scripts/run-blender.mjs --background --factory-startup --python ...
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function findOnPath(cmd) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const result = spawnSync(probe, [cmd], { encoding: 'utf8' });
  if (result.status !== 0) return null;
  const line = result.stdout.split(/\r?\n/).find((entry) => entry.trim().length > 0);
  return line ? line.trim() : null;
}

function resolveBlender() {
  const fromEnv = process.env.BLENDER_PATH?.trim();
  if (fromEnv) {
    if (fs.existsSync(fromEnv)) return fromEnv;
    console.error(`[run-blender] BLENDER_PATH does not exist: ${fromEnv}`);
    process.exit(1);
  }

  const onPath = findOnPath('blender');
  if (onPath) return onPath;

  const candidates =
    process.platform === 'darwin'
      ? ['/Applications/Blender.app/Contents/MacOS/Blender']
      : process.platform === 'win32'
        ? [
            path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Blender Foundation', 'Blender 5.3', 'blender.exe'),
            path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Blender Foundation', 'Blender 5.1', 'blender.exe'),
          ]
        : ['/usr/bin/blender', '/usr/local/bin/blender', '/snap/bin/blender'];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  console.error(
    '[run-blender] Blender executable not found. Install Blender 5.3+ or set BLENDER_PATH=/path/to/blender.',
  );
  process.exit(1);
}

const blenderBin = resolveBlender();
const args = process.argv.slice(2);
const run = spawnSync(blenderBin, args, { stdio: 'inherit' });
if (run.error) {
  console.error('[run-blender] Failed to start Blender:', run.error);
  process.exit(1);
}
process.exit(run.status ?? 1);
