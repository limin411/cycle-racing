#!/usr/bin/env node
/**
 * Automated 3D track corridor-clearance & surface-integrity audit.
 *
 * Verifies every formal track GLB against its physics meta.json:
 *   1. Lateral ray-triangle sweep at rider heights (0.35, 0.75, 1.35, 2.0 m)
 *      across [-wall, +wall] finds zero non-ramp obstacles inside the corridor.
 *   2. Downward ray-triangle sweep across [-0.95, 0.95] * roadWidth/2 confirms
 *      continuous road surface coverage and zero non-ramp bumps > 0.15 m.
 *   3. Instanced roadside props (oriented XZ footprint at rider height
 *      0.1..2.4 m) stay strictly outside |d| <= wall.
 *   4. neon_city includes continuous visible safety rails aligned just outside
 *      the physics wall (wall..wall+0.5 m) on both sides.
 *
 * Usage:
 *   node scripts/check-track-clearance.mjs          # checks standard public assets
 *   node scripts/check-track-clearance.mjs --hd     # also checks build/hd-dist
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FORMAL_TRACKS = [
  'sunny_seaside',
  'neon_city',
  'forest_trail',
  'snow_village',
  'desert_canyon',
  'sky_park',
  'shenzhen_bay',
  'water_park',
  'west_lake',
  'toy_factory',
  'space_colony',
];
const RAY_HEIGHTS = [0.35, 0.75, 1.35, 2.0];
const SKIP_LATERAL_MAT_PARTS = ['Road', 'Water', 'BoostPad', 'CityGround', 'Ground_'];
const SKIP_PROPS = new Set(['cloud', 'sailboat', 'car']);
const RAMP_MAT_PARTS = ['Ramp', 'LineWhite', 'Steel_V03', 'Steel_Neon', 'Steel_White', 'Steel_Space'];

function rayTri(orig, dir, a, b, c, eps = 1e-6) {
  const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
  const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
  const hx = dir[1] * e2z - dir[2] * e2y;
  const hy = dir[2] * e2x - dir[0] * e2z;
  const hz = dir[0] * e2y - dir[1] * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-8) return null;
  const f = 1 / det;
  const sx = orig[0] - a[0], sy = orig[1] - a[1], sz = orig[2] - a[2];
  const u = f * (sx * hx + sy * hy + sz * hz);
  if (u < -eps || u > 1 + eps) return null;
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = f * (dir[0] * qx + dir[1] * qy + dir[2] * qz);
  if (v < -eps || u + v > 1 + eps) return null;
  const t = f * (e2x * qx + e2y * qy + e2z * qz);
  return t >= 0 ? t : null;
}

function isInsideRamp(meta, s, d) {
  const total = meta.totalLength;
  return meta.triggers.some((tg) => {
    if (tg.type !== 'JUMP_RAMP') return false;
    let ds = (s - tg.s + total) % total;
    if (ds > total / 2) ds -= total;
    return Math.abs(ds) <= (tg.length ?? 5) / 2 + 0.8 && Math.abs(d - tg.d) <= (tg.width ?? 3) / 2 + 0.6;
  });
}

function rotateByQuat(v, q) {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

function extractTriangles(doc) {
  const tris = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m4 = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const mat = prim.getMaterial()?.getName() || 'NO_MAT';
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const idx = prim.getIndices();
      const arr = pos.getArray();
      const tx = (i) => {
        const lx = arr[i * 3], ly = arr[i * 3 + 1], lz = arr[i * 3 + 2];
        return [
          m4[0] * lx + m4[4] * ly + m4[8] * lz + m4[12],
          m4[1] * lx + m4[5] * ly + m4[9] * lz + m4[13],
          m4[2] * lx + m4[6] * ly + m4[10] * lz + m4[14],
        ];
      };
      const len = idx ? idx.getCount() : pos.getCount();
      for (let t = 0; t < len; t += 3) {
        const a = tx(idx ? idx.getScalar(t) : t);
        const b = tx(idx ? idx.getScalar(t + 1) : t + 1);
        const c = tx(idx ? idx.getScalar(t + 2) : t + 2);
        tris.push({
          mat,
          a,
          b,
          c,
          minX: Math.min(a[0], b[0], c[0]),
          maxX: Math.max(a[0], b[0], c[0]),
          minY: Math.min(a[1], b[1], c[1]),
          maxY: Math.max(a[1], b[1], c[1]),
          minZ: Math.min(a[2], b[2], c[2]),
          maxZ: Math.max(a[2], b[2], c[2]),
        });
      }
    }
  }
  return tris;
}

async function loadPropFootprints(io, propsDir) {
  const footprints = {};
  if (!fs.existsSync(propsDir)) return footprints;
  for (const file of fs.readdirSync(propsDir)) {
    if (!file.endsWith('.glb')) continue;
    const pid = file.replace(/\.glb$/, '');
    if (SKIP_PROPS.has(pid)) continue;
    const doc = await io.read(path.join(propsDir, file));
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      const m4 = node.getWorldMatrix();
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const arr = pos.getArray();
        for (let i = 0; i < pos.getCount(); i++) {
          const lx = arr[i * 3], ly = arr[i * 3 + 1], lz = arr[i * 3 + 2];
          const x = m4[0] * lx + m4[4] * ly + m4[8] * lz + m4[12];
          const y = m4[1] * lx + m4[5] * ly + m4[9] * lz + m4[13];
          const z = m4[2] * lx + m4[6] * ly + m4[10] * lz + m4[14];
          if (y >= 0.1 && y <= 2.4) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minZ = Math.min(minZ, z);
            maxZ = Math.max(maxZ, z);
          }
        }
      }
    }
    if (Number.isFinite(minX)) {
      footprints[pid] = [
        [minX, 0, minZ],
        [maxX, 0, minZ],
        [maxX, 0, maxZ],
        [minX, 0, maxZ],
      ];
    }
  }
  return footprints;
}

async function auditTrack(io, label, id, glbPath, metaPath, propFootprints) {
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const doc = await io.read(glbPath);
  const tris = extractTriangles(doc);
  const lateralTris = tris.filter((tr) => !SKIP_LATERAL_MAT_PARTS.some((p) => tr.mat.includes(p)));
  const errors = [];
  const seenBuckets = new Set();

  // 0. Draw-call primitive budget & material richness
  let primCount = 0;
  const matNames = new Set();
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      primCount += 1;
      const mn = prim.getMaterial()?.getName();
      if (mn) matNames.add(mn);
    }
  }
  if (primCount > 64) {
    errors.push(`primitive count ${primCount} exceeds <= 64 draw-call budget`);
  }
  if (matNames.size < 8) {
    errors.push(`material count ${matNames.size} is unexpectedly low (< 8)`);
  }
  if (!matNames.has('MAT_BoostPad')) {
    errors.push('missing MAT_BoostPad material');
  }

  // 1. Lateral corridor sweep across [-wall, +wall]
  for (const sp of meta.samples) {
    const wall = sp.roadWidth / 2 + sp.shoulderWidth;
    for (const h of RAY_HEIGHTS) {
      const orig = [
        sp.pos[0] - sp.right[0] * wall + sp.up[0] * h,
        sp.pos[1] - sp.right[1] * wall + sp.up[1] * h,
        sp.pos[2] - sp.right[2] * wall + sp.up[2] * h,
      ];
      const maxT = 2 * wall;
      const dir = sp.right;
      const minX = Math.min(orig[0], orig[0] + dir[0] * maxT) - 0.5;
      const maxX = Math.max(orig[0], orig[0] + dir[0] * maxT) + 0.5;
      const minY = Math.min(orig[1], orig[1] + dir[1] * maxT) - 0.5;
      const maxY = Math.max(orig[1], orig[1] + dir[1] * maxT) + 0.5;
      const minZ = Math.min(orig[2], orig[2] + dir[2] * maxT) - 0.5;
      const maxZ = Math.max(orig[2], orig[2] + dir[2] * maxT) + 0.5;
      for (const tr of lateralTris) {
        if (tr.maxX < minX || tr.minX > maxX || tr.maxY < minY || tr.minY > maxY || tr.maxZ < minZ || tr.minZ > maxZ) continue;
        const t = rayTri(orig, dir, tr.a, tr.b, tr.c);
        if (t === null || t > maxT) continue;
        const d = t - wall;
        if (RAMP_MAT_PARTS.some((p) => tr.mat.includes(p)) && isInsideRamp(meta, sp.s, d)) continue;
        const bucket = `${tr.mat}:${Math.round(sp.s / 6) * 6}`;
        if (!seenBuckets.has(bucket)) {
          seenBuckets.add(bucket);
          errors.push(`lateral blocker mat=${tr.mat} s=${sp.s.toFixed(1)} d=${d.toFixed(2)} h=${h} (wall=${wall.toFixed(2)})`);
        }
      }
    }
  }

  // 2. Downward road surface coverage & bump check
  let missingRoad = 0;
  for (const sp of meta.samples) {
    const rw2 = sp.roadWidth / 2;
    for (const frac of [-0.95, -0.5, 0, 0.5, 0.95]) {
      const d = frac * rw2;
      const orig = [
        sp.pos[0] + sp.right[0] * d + sp.up[0] * 2.0,
        sp.pos[1] + sp.right[1] * d + sp.up[1] * 2.0,
        sp.pos[2] + sp.right[2] * d + sp.up[2] * 2.0,
      ];
      const dir = [-sp.up[0], -sp.up[1], -sp.up[2]];
      const minX = Math.min(orig[0], orig[0] + dir[0] * 3.0) - 0.1;
      const maxX = Math.max(orig[0], orig[0] + dir[0] * 3.0) + 0.1;
      const minZ = Math.min(orig[2], orig[2] + dir[2] * 3.0) - 0.1;
      const maxZ = Math.max(orig[2], orig[2] + dir[2] * 3.0) + 0.1;
      let bestH = -999;
      let bestMat = null;
      for (const tr of tris) {
        if (tr.maxX < minX || tr.minX > maxX || tr.maxZ < minZ || tr.minZ > maxZ) continue;
        if (tr.maxY < sp.pos[1] - 1.0 || tr.minY > sp.pos[1] + 2.0) continue;
        const t = rayTri(orig, dir, tr.a, tr.b, tr.c, 1e-3);
        if (t !== null && t <= 3.0) {
          const h = 2.0 - t;
          if (h > bestH) {
            bestH = h;
            bestMat = tr.mat;
          }
        }
      }
      if (bestMat === null) {
        missingRoad += 1;
        if (missingRoad <= 5) errors.push(`missing road surface at s=${sp.s.toFixed(1)} d=${d.toFixed(2)}`);
      } else if (bestH > 0.15 && !bestMat.includes('Ramp') && !isInsideRamp(meta, sp.s, d)) {
        errors.push(`road bump mat=${bestMat} s=${sp.s.toFixed(1)} d=${d.toFixed(2)} h=${bestH.toFixed(2)}`);
      }
    }
  }

  // 3. Oriented instanced prop footprint check (standard pass only to avoid duplicate noise)
  if (label === 'STD') {
    for (const [pid, list] of Object.entries(meta.instances || {})) {
      if (SKIP_PROPS.has(pid)) continue;
      const corners = propFootprints[pid];
      if (!corners) continue;
      for (let idx = 0; idx < list.length; idx++) {
        const inst = list[idx];
        const worldCorners = corners.map((c) => {
          const sc = [c[0] * inst.scale[0], c[1] * inst.scale[1], c[2] * inst.scale[2]];
          const rot = rotateByQuat(sc, inst.quat);
          return [inst.pos[0] + rot[0], inst.pos[1] + rot[1], inst.pos[2] + rot[2]];
        });
        // Check each corner and edge midpoint of oriented XZ rectangle
        const testPts = [...worldCorners];
        for (let k = 0; k < 4; k++) {
          const a = worldCorners[k];
          const b = worldCorners[(k + 1) % 4];
          testPts.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
        }
        let hit = false;
        for (const p of testPts) {
          for (const sp of meta.samples) {
            const dx = p[0] - sp.pos[0], dy = p[1] - sp.pos[1], dz = p[2] - sp.pos[2];
            const along = dx * sp.tangent[0] + dy * sp.tangent[1] + dz * sp.tangent[2];
            if (Math.abs(along) > 1.8) continue;
            const d = dx * sp.right[0] + dy * sp.right[1] + dz * sp.right[2];
            const h = dx * sp.up[0] + dy * sp.up[1] + dz * sp.up[2];
            const wall = sp.roadWidth / 2 + sp.shoulderWidth;
            if (Math.abs(h) < 2.2 && Math.abs(d) < wall) {
              errors.push(`prop ${pid}[${idx}] intrudes at s=${sp.s.toFixed(1)} d=${d.toFixed(2)} (wall=${wall.toFixed(2)})`);
              hit = true;
              break;
            }
          }
          if (hit) break;
        }
      }
    }
  }

  // 4. neon_city must have visible safety rails immediately outside +/-wall on both sides
  if (id === 'neon_city') {
    let missingRails = 0;
    const railTris = tris.filter((tr) => tr.mat.includes('Steel_Neon') || tr.mat.includes('NeonCyan') || tr.mat.includes('NeonPink'));
    for (let i = 0; i < meta.samples.length; i += 5) {
      const sp = meta.samples[i];
      const wall = sp.roadWidth / 2 + sp.shoulderWidth;
      for (const sd of [-1, 1]) {
        const orig = [
          sp.pos[0] + sp.right[0] * (sd * (wall - 0.1)) + sp.up[0] * 0.5,
          sp.pos[1] + sp.right[1] * (sd * (wall - 0.1)) + sp.up[1] * 0.5,
          sp.pos[2] + sp.right[2] * (sd * (wall - 0.1)) + sp.up[2] * 0.5,
        ];
        const dir = [sp.right[0] * sd, sp.right[1] * sd, sp.right[2] * sd];
        let found = false;
        for (const tr of railTris) {
          const t = rayTri(orig, dir, tr.a, tr.b, tr.c);
          if (t !== null && t >= 0.3 && t <= 0.95) {
            found = true;
            break;
          }
        }
        if (!found) {
          missingRails += 1;
          if (missingRails <= 4) errors.push(`missing neon_city boundary rail s=${sp.s.toFixed(1)} side=${sd > 0 ? 'R' : 'L'}`);
        }
      }
    }
  }

  return errors;
}

async function main() {
  const checkHd = process.argv.includes('--hd');
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

  const propFootprints = await loadPropFootprints(io, path.join(ROOT, 'packages/client/public/assets/props'));
  let totalErrors = 0;

  for (const id of FORMAL_TRACKS) {
    const metaPath = path.join(ROOT, `packages/shared/src/assets/tracks/${id}.meta.json`);
    const stdGlb = path.join(ROOT, `packages/client/public/assets/tracks/${id}/track.glb`);
    const stdErrors = await auditTrack(io, 'STD', id, stdGlb, metaPath, propFootprints);
    if (stdErrors.length > 0) {
      totalErrors += stdErrors.length;
      console.error(`[track-clearance] FAIL STD ${id} (${stdErrors.length}):`);
      for (const e of stdErrors.slice(0, 15)) console.error(`  - ${e}`);
    } else {
      console.log(`[track-clearance] PASS STD ${id}`);
    }

    if (checkHd) {
      const hdGlb = path.join(ROOT, `build/hd-dist/tracks/${id}/track.glb`);
      if (!fs.existsSync(hdGlb)) {
        totalErrors += 1;
        console.error(`[track-clearance] FAIL HD ${id}: missing ${hdGlb}`);
        continue;
      }
      const hdErrors = await auditTrack(io, 'HD', id, hdGlb, metaPath, propFootprints);
      if (hdErrors.length > 0) {
        totalErrors += hdErrors.length;
        console.error(`[track-clearance] FAIL HD ${id} (${hdErrors.length}):`);
        for (const e of hdErrors.slice(0, 15)) console.error(`  - ${e}`);
      } else {
        console.log(`[track-clearance] PASS HD ${id}`);
      }
    }
  }

  if (totalErrors > 0) {
    console.error(`[track-clearance] FAILED with ${totalErrors} issue(s)`);
    process.exit(1);
  }
  console.log(`[track-clearance] ALL ${FORMAL_TRACKS.length} formal tracks clean${checkHd ? ' (STD + HD)' : ' (STD)'}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
