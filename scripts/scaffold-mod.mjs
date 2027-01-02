#!/usr/bin/env node
/**
 * Community mod scaffold generator for custom Cycle Racing tracks & vehicles.
 *
 * Usage:
 *   node scripts/scaffold-mod.mjs --type track --id sakura_loop --name "Sakura Loop" [--out mod-templates]
 *   node scripts/scaffold-mod.mjs --type vehicle --id cargo_trike --name "Cargo Trike" [--out mod-templates]
 */
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const val = argv[i + 1];
    if (!val || val.startsWith('--')) {
      args[key] = 'true';
    } else {
      args[key] = val;
      i += 1;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const type = args.type;
const id = args.id;
const displayName = (args.name || id || '').trim();
const outBase = path.resolve(args.out || 'mod-templates');

if (type !== 'track' && type !== 'vehicle') {
  console.error('Error: --type must be "track" or "vehicle".');
  process.exit(1);
}
if (!id || !/^[a-z][a-z0-9_]{2,31}$/.test(id)) {
  console.error('Error: --id must match /^[a-z][a-z0-9_]{2,31}$/ (lowercase snake_case).');
  process.exit(1);
}

const targetDir = path.resolve(outBase, `${type}s`, id);
if (!targetDir.startsWith(outBase + path.sep)) {
  console.error('Error: output path escapes target base directory.');
  process.exit(1);
}
if (fs.existsSync(targetDir)) {
  console.error(`Error: target directory already exists: ${targetDir}`);
  process.exit(1);
}

fs.mkdirSync(targetDir, { recursive: true });

if (type === 'track') {
  fs.writeFileSync(
    path.join(targetDir, 'spec.json'),
    JSON.stringify(
      {
        schemaVersion: 2,
        id,
        kind: 'track',
        displayName,
        version: '2.0.0',
        modelFile: 'track.glb',
        colliderFile: 'collider.glb',
        lods: { lod1: 'track_lod1.glb', lod2: 'track_lod2.glb' },
        defaultLaps: 2,
        skyPreset: 'sunny_day',
        targetLengthM: 1000,
        roadWidthM: 10.5,
        budgets: { maxTriangles: 70000, maxDecorTriangles: 50000 },
        requiredCollections: ['TRACK_VISUAL', 'TRACK_TRIGGERS', 'TRACK_INSTANCES', 'COL_WORLD'],
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(targetDir, 'build_track.py'),
    `"""Starter Blender 5.3 track script for '${id}' (${displayName}).
Follows docs/specs/03-blender-asset-spec.md & 04-blender-export-pipeline.md.
"""
# TODO: build closed spline centerline, road mesh, triggers (CHECKPOINT, BOOST_PAD,
# JUMP_RAMP, ITEM_BOX) and save to blender/tracks/${id}.blend, then run:
#   pnpm assets:build
TRACK_ID = ${JSON.stringify(id)}
DISPLAY_NAME = ${JSON.stringify(displayName)}
print(f"[scaffold] Ready to author track {TRACK_ID} ({DISPLAY_NAME})")
`,
    'utf8',
  );
} else {
  fs.writeFileSync(
    path.join(targetDir, 'spec.json'),
    JSON.stringify(
      {
        id,
        displayName,
        stats: { speedMult: 1.0, offroadPenaltyMult: 1.0, airTrickBonus: 0, collisionPushMult: 1.0 },
        budgets: { maxTriangles: 10000 },
        requiredNodes: ['Bike_Root', 'Wheel_Front', 'Wheel_Rear', 'Fork_Front', 'Crank_Pedals', 'Mount_Hat'],
        requiredActions: ['Sit', 'Sprint', 'Tuck', 'Air', 'Spin', 'Celebrate'],
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(targetDir, 'build_vehicle.py'),
    `"""Starter Blender 5.3 vehicle script for '${id}' (${displayName}).
Follows docs/specs/03-blender-asset-spec.md & 04-blender-export-pipeline.md.
"""
# TODO: generate bike meshes with origin at ground contact Z=0.0, apply scale,
# attach shared rider rig and 6 core actions, save to blender/vehicles/${id}.blend,
# then run:
#   pnpm assets:build
VEHICLE_ID = ${JSON.stringify(id)}
DISPLAY_NAME = ${JSON.stringify(displayName)}
print(f"[scaffold] Ready to author vehicle {VEHICLE_ID} ({DISPLAY_NAME})")
`,
    'utf8',
  );
}

fs.writeFileSync(
  path.join(targetDir, 'README.md'),
  `# ${displayName} (\`${id}\`)\n\nType: \`${type}\`\n\n## Next Steps\n\n1. Edit \`spec.json\` and \`build_${type}.py\`.\n2. Save the generated Blender file into \`blender/${type}s/${id}.blend\`.\n3. Run \`pnpm assets:test-pipeline\` and \`pnpm assets:build\`.\n4. Register metadata (for tracks, import \`${id}.meta.json\` in \`packages/shared/src/assets/index.ts\`; for vehicles, add stats in \`packages/shared/src/vehicles/stats.ts\`).\n5. Run \`pnpm check\` and test live in the lobby.\n`,
  'utf8',
);

console.log(`[scaffold-mod] Created ${type} template at ${targetDir}`);
