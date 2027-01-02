#!/usr/bin/env node
/**
 * Build Cycle Racing v2.0 physics collider packs (collider.json + collider.glb),
 * simplified LOD1/LOD2 glTF meshes, and catalog-v2.json for all tracks & vehicles.
 *
 * Reads existing exported track/vehicle GLBs (or authored collider.glb if present
 * in build/raw/tracks/<id>/collider.glb) and uses @gltf-transform + MeshoptSimplifier
 * so Rapier 3D runs cleanly against compact, tagged world geometry.
 *
 * Usage:
 *   node scripts/build-colliders-v2.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIENT_ASSETS_DIR = path.join(ROOT, 'packages', 'client', 'public', 'assets');
const SHARED_ASSETS_DIR = path.join(ROOT, 'packages', 'shared', 'src', 'assets');
const HD_TRACKS_DIR = path.join(ROOT, 'blender', 'hd', 'tracks');

const SKIP_COLLIDER_MAT_PARTS = ['cloud', 'sky', 'water_deep', 'linewhite', 'linemark', 'foliage', 'leaf', 'petal', 'grass_tuft'];

function inferSurfaceTag(name, trackId) {
  const n = name.toLowerCase();
  if (n.includes('boostpad') || n.includes('boost_pad')) return 'boost_pad';
  if (n.includes('ramp')) return 'ramp';
  if (n.includes('conveyor_rev') || n.includes('belt_rev')) return 'conveyor_rev';
  if (n.includes('conveyor') || n.includes('belt')) return 'conveyor_fwd';
  if (n.includes('mud')) return 'mud';
  if (n.includes('ice')) return 'ice';
  if (n.includes('snow')) return 'snow';
  if (n.includes('sand') || n.includes('desert')) return 'sand';
  if (n.includes('water') || n.includes('shallow')) return 'water_shallow';
  if (n.includes('grass') || n.includes('lawn')) return 'grass';
  if (n.includes('wood') || n.includes('plank') || n.includes('deck')) return 'wood';
  if (n.includes('metal') || n.includes('steel') || n.includes('hangar')) return 'metal';
  if (n.includes('concrete') || n.includes('paver') || n.includes('granite')) return 'concrete';
  if (n.includes('dirt') || n.includes('trail')) return 'dirt';
  if (n.includes('road') || n.includes('asphalt') || n.includes('track')) {
    if (trackId === 'forest_trail') return 'dirt';
    if (trackId === 'snow_village') return 'snow';
    if (trackId === 'space_colony') return 'metal';
    return 'asphalt';
  }
  return 'concrete';
}

function shouldIncludeColliderPrim(matName, nodeName) {
  const matLow = matName.toLowerCase();
  const fullLow = `${matName} ${nodeName}`.toLowerCase();
  if (matLow.includes('road') || matLow.includes('ramp') || matLow.includes('curb') || matLow.includes('shoulder') || matLow.includes('boostpad') || matLow.includes('conveyor') || matLow.includes('hangar')) {
    return true;
  }
  // Check skip keywords ONLY against material name so track IDs like "sky_park" are never skipped!
  if (SKIP_COLLIDER_MAT_PARTS.some((p) => matLow.includes(p)) && !matLow.includes('ground_cloud')) return false;
  if (['ground', 'rail', 'wall', 'barrier', 'bridge', 'deck', 'tunnel', 'stone', 'cliff', 'concrete', 'rock', 'wood', 'snow', 'sand', 'metal', 'steel', 'ice', 'mud', 'dirt', 'grass', 'building', 'arch', 'slide', 'pagoda'].some((k) => fullLow.includes(k))) {
    return true;
  }
  return false;
}

function transformPoint(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function quantRound(n) {
  return Math.round(n * 1000) / 1000;
}

function buildCheckpoints(meta) {
  const samples = Array.isArray(meta.samples) ? meta.samples : [];
  if (samples.length < 4) return [];
  const total = Number(meta.totalLength) || 1;
  const count = Math.max(4, Math.min(8, Math.round(total / 150)));
  const cps = [];
  for (let i = 0; i < count; i += 1) {
    const idx = Math.floor((i * samples.length) / count) % samples.length;
    const smp = samples[idx];
    const p = smp.pos ?? smp.position ?? [0, 0, 0];
    const fwd = smp.tangent ?? smp.forward ?? [0, 0, 1];
    const right = smp.right ?? [1, 0, 0];
    const halfW = Math.max(8, (Number(smp.width) || 12) * 0.85 + (Number(smp.shoulderWidth) || 3));
    cps.push({
      order: i,
      center: [quantRound(p[0]), quantRound(p[1] + 2.5), quantRound(p[2])],
      forward: [quantRound(fwd[0]), quantRound(fwd[1]), quantRound(fwd[2])],
      right: [quantRound(right[0]), quantRound(right[1]), quantRound(right[2])],
      halfExtents: [quantRound(halfW), 10, 14],
      s: quantRound(Number(smp.s) || (i * total) / count),
    });
  }
  return cps;
}

async function generateTrackColliderAndLods(io, trackEntry) {
  const trackDir = path.join(CLIENT_ASSETS_DIR, 'tracks', trackEntry.id);
  const srcGlb = path.join(trackDir, 'track.glb');
  const metaPath = path.join(SHARED_ASSETS_DIR, 'tracks', `${trackEntry.id}.meta.json`);
  if (!fs.existsSync(srcGlb) || !fs.existsSync(metaPath)) return null;

  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const authoredColPath = path.join(ROOT, 'build', 'raw', 'tracks', trackEntry.id, 'collider.glb');
  const doc = await io.read(fs.existsSync(authoredColPath) ? authoredColPath : srcGlb);

  // Synthesize a clean world-space collider pack grouped by surfaceTag
  const groups = new Map();
  let minY = Infinity;
  let totalTris = 0;

  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const mat4 = node.getWorldMatrix();
    const nodeName = node.getName() || mesh.getName() || 'world';
    for (const prim of mesh.listPrimitives()) {
      const matName = prim.getMaterial()?.getName() || '';
      if (!fs.existsSync(authoredColPath) && !shouldIncludeColliderPrim(matName, nodeName)) continue;
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const triCount = (prim.getIndices()?.getCount() ?? pos.getCount()) / 3;
      // Skip absurdly huge decorative foliage/cloud blocks that slip past name filters
      if (triCount > 45000 && !matName.toLowerCase().includes('road') && !matName.toLowerCase().includes('ground')) continue;

      const surfaceTag = inferSurfaceTag(`${matName} ${nodeName}`, trackEntry.id);
      const kind = surfaceTag === 'boost_pad' || surfaceTag === 'conveyor_fwd' || surfaceTag === 'conveyor_rev' ? 'sensor' : 'world';
      const key = `${kind}:${surfaceTag}`;
      let grp = groups.get(key);
      if (!grp) {
        grp = { name: `col_${surfaceTag}`, surfaceTag, kind, vertices: [], indices: [], vertCount: 0 };
        groups.set(key, grp);
      }

      const indices = prim.getIndices();
      const idxArr = indices ? indices.getArray() : null;
      const vertOffset = grp.vertCount;
      const posCount = pos.getCount();
      const tmp = [0, 0, 0];
      for (let i = 0; i < posCount; i += 1) {
        pos.getElement(i, tmp);
        const [wx, wy, wz] = transformPoint(mat4, tmp[0], tmp[1], tmp[2]);
        if (wy < minY) minY = wy;
        grp.vertices.push(quantRound(wx), quantRound(wy), quantRound(wz));
      }
      grp.vertCount += posCount;

      if (idxArr) {
        for (let i = 0; i < idxArr.length; i += 3) {
          grp.indices.push(vertOffset + idxArr[i], vertOffset + idxArr[i + 1], vertOffset + idxArr[i + 2]);
          totalTris += 1;
        }
      } else {
        for (let i = 0; i + 2 < posCount; i += 3) {
          grp.indices.push(vertOffset + i, vertOffset + i + 1, vertOffset + i + 2);
          totalTris += 1;
        }
      }
    }
  }

  const meshes = [...groups.values()].map(({ name, surfaceTag, kind, vertices, indices }) => ({
    name,
    surfaceTag,
    kind,
    vertices,
    indices,
  }));

  const killY = Number.isFinite(minY) ? quantRound(minY - 22) : -35;
  const pack = {
    schemaVersion: 2,
    trackId: trackEntry.id,
    generatedAt: new Date().toISOString(),
    totalLength: Number(meta.totalLength) || 0,
    killY,
    meshes,
    checkpoints: buildCheckpoints(meta),
  };

  const colJsonPath = path.join(trackDir, 'collider.json');
  fs.writeFileSync(colJsonPath, JSON.stringify(pack));

  // Build compact binary collider.glb for tooling/inspection & modding
  const colDoc = new Document();
  const colBuf = colDoc.createBuffer();
  const colScene = colDoc.createScene('Colliders');
  for (const m of meshes) {
    if (m.vertices.length === 0 || m.indices.length === 0) continue;
    const posAcc = colDoc.createAccessor().setType('VEC3').setArray(new Float32Array(m.vertices)).setBuffer(colBuf);
    const idxAcc = colDoc.createAccessor().setType('SCALAR').setArray(new Uint32Array(m.indices)).setBuffer(colBuf);
    const prim = colDoc.createPrimitive().setAttribute('POSITION', posAcc).setIndices(idxAcc);
    const mesh = colDoc.createMesh(m.name).addPrimitive(prim);
    const node = colDoc.createNode(m.name).setMesh(mesh).setExtras({ surfaceTag: m.surfaceTag, kind: m.kind });
    colScene.addChild(node);
  }
  const colGlbPath = path.join(trackDir, 'collider.glb');
  await io.write(colGlbPath, colDoc);

  // Build LOD1 (ratio 0.55) and LOD2 (ratio 0.25) from srcGlb for distance scaling on large tracks
  const lodUrls = { lod0: `/assets/tracks/${trackEntry.id}/track.glb` };
  if (!trackEntry.hidden) {
    for (const [tier, ratio, err] of [
      ['lod1', 0.55, 0.02],
      ['lod2', 0.25, 0.06],
    ]) {
      const lodDoc = await io.read(srcGlb);
      await lodDoc.transform(
        dedup(),
        simplify({ simplifier: MeshoptSimplifier, ratio, error: err }),
        prune({ keepLeaves: true, keepSolidTextures: true }),
        meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
      );
      const lodPath = path.join(trackDir, `track_${tier}.glb`);
      await io.write(lodPath, lodDoc);
      lodUrls[tier] = `/assets/tracks/${trackEntry.id}/track_${tier}.glb`;
    }
  }

  const hdAvailable = fs.existsSync(path.join(HD_TRACKS_DIR, `${trackEntry.id}.blend`));
  console.log(
    `[colliders-v2] track ${trackEntry.id}: groups=${meshes.length} tris=${totalTris} checkpoints=${pack.checkpoints.length} killY=${killY} collider=${(fs.statSync(colJsonPath).size / 1024).toFixed(0)}KB hd=${hdAvailable}`,
  );
  return {
    ...trackEntry,
    colliderUrl: `/assets/tracks/${trackEntry.id}/collider.json`,
    lods: lodUrls,
    hdAvailable,
  };
}

async function generateVehicleLods(io, vehicleEntry) {
  const vehDir = path.join(CLIENT_ASSETS_DIR, 'vehicles', vehicleEntry.id);
  const srcGlb = path.join(vehDir, 'vehicle.glb');
  if (!fs.existsSync(srcGlb)) return { ...vehicleEntry };
  const lodUrls = { lod0: `/assets/vehicles/${vehicleEntry.id}/vehicle.glb` };
  if (!vehicleEntry.hidden) {
    const lodDoc = await io.read(srcGlb);
    await lodDoc.transform(
      dedup(),
      simplify({ simplifier: MeshoptSimplifier, ratio: 0.45, error: 0.03 }),
      prune({ keepLeaves: true, keepSolidTextures: true }),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    );
    const lodPath = path.join(vehDir, 'vehicle_lod1.glb');
    await io.write(lodPath, lodDoc);
    lodUrls.lod1 = `/assets/vehicles/${vehicleEntry.id}/vehicle_lod1.glb`;
    console.log(`[colliders-v2] vehicle ${vehicleEntry.id}: lod1=${(fs.statSync(lodPath).size / 1024).toFixed(0)}KB`);
  }
  return { ...vehicleEntry, lods: lodUrls };
}

async function main() {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  await MeshoptSimplifier.ready;

  const io = new NodeIO()
    .registerExtensions([...ALL_EXTENSIONS, EXTMeshoptCompression])
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder,
    });

  const catalogPath = path.join(SHARED_ASSETS_DIR, 'catalog.json');
  const catalogV1 = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

  const tracks = [];
  for (const t of catalogV1.tracks) {
    const entry = await generateTrackColliderAndLods(io, t);
    if (entry) tracks.push(entry);
  }

  const vehicles = [];
  for (const v of catalogV1.vehicles) {
    vehicles.push(await generateVehicleLods(io, v));
  }

  const catalogV2 = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    vehicles,
    tracks,
    props: catalogV1.props,
  };

  for (const out of [
    path.join(CLIENT_ASSETS_DIR, 'catalog-v2.json'),
    path.join(SHARED_ASSETS_DIR, 'catalog-v2.json'),
  ]) {
    fs.writeFileSync(out, JSON.stringify(catalogV2, null, 2) + '\n');
  }
  console.log(`[colliders-v2] wrote catalog-v2.json (${tracks.length} tracks, ${vehicles.length} vehicles)`);
}

main().catch((err) => {
  console.error('[colliders-v2] ERROR:', err);
  process.exit(1);
});
