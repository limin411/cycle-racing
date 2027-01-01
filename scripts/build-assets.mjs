#!/usr/bin/env node
/**
 * Cycle Racing asset build pipeline (04-blender-export-pipeline.md §7).
 *
 * Usage:
 *   node scripts/build-assets.mjs            # incremental (mtime cache)
 *   node scripts/build-assets.mjs --force    # force re-export + re-compress
 *
 * Flow:
 *   1. Scan blender/{vehicles,tracks,props}/*.blend (incremental cache keyed on
 *      blend mtime/size + exporter tooling fingerprint; bypassed by --force).
 *   2. Run Blender headless export scripts into build/raw/... using
 *      --python-exit-code 1 (any Python failure fails the build).
 *   3. Post-process raw GLBs with @gltf-transform:
 *        dedup() -> prune({keepLeaves:true, keepSolidTextures:true})
 *        -> join() [static track.glb ONLY]
 *        -> textureCompress(sharp, webp, resize 1024, palette_main EXEMPT)
 *        -> meshopt(MeshoptEncoder, level 'medium')
 *        -> bake prop node transforms back to identity (keeps 03 §5 origins
 *           exact in the shipped GLB; see bakePropNodeTransforms).
 *   4. Size redline warnings (vehicle > 1.5 MB, track > 5.0 MB).
 *   5. Sync outputs into packages/client/public/assets + packages/shared/src/assets,
 *      remove orphaned generated assets, regenerate catalog.json (04 §7.1).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, dequantize, join, meshopt, prune, quantize, reorder, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BLENDER = process.env.BLENDER_PATH || '/Applications/Blender.app/Contents/MacOS/Blender';

const BLENDER_DIR = path.join(ROOT, 'blender');
const SCRIPTS_DIR = path.join(BLENDER_DIR, 'scripts');
const VEHICLES_DIR = path.join(BLENDER_DIR, 'vehicles');
const TRACKS_DIR = path.join(BLENDER_DIR, 'tracks');
const PROPS_DIR = path.join(BLENDER_DIR, 'props');

const BUILD_DIR = path.join(ROOT, 'build');
const RAW_DIR = path.join(BUILD_DIR, 'raw');
const RAW_VEHICLES_DIR = path.join(RAW_DIR, 'vehicles');
const RAW_TRACKS_DIR = path.join(RAW_DIR, 'tracks');
const RAW_PROPS_DIR = path.join(RAW_DIR, 'props');
const CACHE_PATH = path.join(BUILD_DIR, '.assets-export-cache.json');

const CLIENT_ASSETS_DIR = path.join(ROOT, 'packages', 'client', 'public', 'assets');
const SHARED_ASSETS_DIR = path.join(ROOT, 'packages', 'shared', 'src', 'assets');

/** All Python modules that can change exporter output (cache invalidation). */
const TOOLING_FILES = [
  'export_vehicle.py',
  'export_track.py',
  'export_prop.py',
  'generate_palette.py',
  'pbr_kit.py',
  'common/__init__.py',
  'common/coords.py',
  'common/validator.py',
  'common/spline.py',
  'common/blender_util.py',
].map((rel) => path.join(SCRIPTS_DIR, rel));

const SIZE_REDLINES = {
  vehicle: { bytes: 8.0 * 1024 * 1024, label: '8.0 MB' },
  track: { bytes: 25.0 * 1024 * 1024, label: '25.0 MB' },
};

/** Negative lookahead: keep palette_main and normal/chibi_face maps lossless PNG. */
const PALETTE_EXEMPT_PATTERN = /^(?!.*(palette_main|_normal|chibi_face)).*$/;
const PALETTE_MARKER = 'palette_main';

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

const log = (msg) => console.log(`[assets] ${msg}`);
const warn = (msg) => console.warn(`[assets] WARN: ${msg}`);

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function relPath(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

function listBlends(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.blend'))
    .sort()
    .map((f) => path.join(dir, f));
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, value) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

/** Copy src -> dst only when missing or byte-different (no false negatives). */
function copyIfChanged(src, dst) {
  ensureDir(path.dirname(dst));
  const srcBuf = fs.readFileSync(src);
  if (fs.existsSync(dst)) {
    const dstBuf = fs.readFileSync(dst);
    if (srcBuf.length === dstBuf.length && srcBuf.equals(dstBuf)) return false;
  }
  fs.writeFileSync(dst, srcBuf);
  return true;
}

function parseArgs(argv) {
  const unknown = argv.filter((a) => a !== '--force' && a !== '--');
  if (unknown.length > 0) {
    throw new Error(`unknown argument(s): ${unknown.join(' ')} (usage: build-assets.mjs [--force])`);
  }
  return { force: argv.includes('--force') };
}

function resolveBlender() {
  if (BLENDER.includes('/') || BLENDER.includes('\\') || path.isAbsolute(BLENDER)) {
    if (!fs.existsSync(BLENDER)) {
      throw new Error(`Blender executable not found: ${BLENDER} (set BLENDER_PATH to override)`);
    }
  }
  // A bare command name (e.g. BLENDER_PATH=blender) is resolved through PATH by spawnSync.
  return BLENDER;
}

// ---------------------------------------------------------------------------
// Incremental export cache
// ---------------------------------------------------------------------------

function loadCache() {
  try {
    const cache = readJson(CACHE_PATH);
    if (cache && typeof cache === 'object' && cache.sources) return cache;
  } catch {
    // missing or corrupt cache -> start fresh
  }
  return { version: 2, sources: {} };
}

function saveCache(cache) {
  writeJson(CACHE_PATH, cache);
}

function fileFingerprint(filePath) {
  const stat = fs.statSync(filePath);
  return { mtimeMs: stat.mtimeMs, size: stat.size };
}

function toolingFingerprint() {
  return TOOLING_FILES.map((filePath) => {
    if (!fs.existsSync(filePath)) {
      throw new Error(`missing exporter module: ${relPath(filePath)}`);
    }
    const stat = fs.statSync(filePath);
    return `${path.basename(filePath)}:${stat.mtimeMs}:${stat.size}`;
  }).join('|');
}

function isExportUpToDate(cache, relBlend, blendStat, toolsFingerprintValue, requiredRawPaths) {
  const prev = cache.sources[relBlend];
  if (!prev) return false;
  if (prev.mtimeMs !== blendStat.mtimeMs || prev.size !== blendStat.size) return false;
  if (prev.toolsFingerprint !== toolsFingerprintValue) return false;
  return requiredRawPaths.every((p) => fs.existsSync(p));
}

function stampCacheEntry(cache, relBlend, blendStat, toolsFingerprintValue) {
  cache.sources[relBlend] = { ...blendStat, toolsFingerprint: toolsFingerprintValue };
  saveCache(cache);
}

// ---------------------------------------------------------------------------
// Blender headless export
// ---------------------------------------------------------------------------

function runBlenderExport(scriptName, blendPath, scriptArgs) {
  const scriptPath = path.join(SCRIPTS_DIR, scriptName);
  const res = spawnSync(
    BLENDER,
    ['-b', blendPath, '--python-exit-code', '1', '--python', scriptPath, '--', ...scriptArgs],
    {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  const output = `${res.stdout ?? ''}${res.stderr ?? ''}`;
  if (res.error) {
    throw new Error(`failed to launch Blender ("${BLENDER}"): ${res.error.message}`);
  }
  if (res.status === null) {
    throw new Error(
      `Blender export terminated by signal ${res.signal} for ${relPath(blendPath)} via ${scriptName}`,
    );
  }
  if (res.status !== 0) {
    console.error(output.trimEnd());
    throw new Error(
      `Blender export failed (exit ${res.status}) for ${relPath(blendPath)} via ${scriptName}`,
    );
  }
  return output;
}

/** Print the exporter summary line plus any validator WARN lines. */
function surfaceExportOutput(output) {
  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    if (/^\[(export_vehicle|export_track|export_prop)\]/.test(line)) {
      log(`  ${line.trim()}`);
    } else if (line.startsWith('[WARN]')) {
      warn(`  ${line.trim()}`);
    }
  }
}

// ---------------------------------------------------------------------------
// GLB helpers (raw JSON chunk inspection, no decode required)
// ---------------------------------------------------------------------------

function readGlbJson(filePath) {
  const data = fs.readFileSync(filePath);
  if (data.length < 20 || data.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error(`${relPath(filePath)} is not a valid GLB file`);
  }
  const version = data.readUInt32LE(4);
  if (version !== 2) throw new Error(`${relPath(filePath)} is not glTF 2.0`);
  const jsonLength = data.readUInt32LE(12);
  const jsonType = data.toString('ascii', 16, 20);
  if (jsonType !== 'JSON') throw new Error(`${relPath(filePath)}: first GLB chunk is not JSON`);
  return JSON.parse(data.toString('utf8', 20, 20 + jsonLength));
}

function glbStats(gltf) {
  const images = (gltf.images ?? []).map((img) => ({
    name: img.name ?? '',
    mimeType: img.mimeType ?? '',
  }));
  const materials = (gltf.materials ?? []).map((m) => m.name ?? '');
  const animations = (gltf.animations ?? []).length;
  const primitives = (gltf.meshes ?? []).reduce((sum, m) => sum + (m.primitives?.length ?? 0), 0);
  const extensionsUsed = gltf.extensionsUsed ?? [];
  return { images, materials, animations, primitives, extensionsUsed };
}

function findImage(images, marker) {
  const needle = marker.toLowerCase();
  return images.find((img) => img.name.toLowerCase().includes(needle));
}

function isIdentityTransform(node) {
  const t = node.translation ?? [0, 0, 0];
  const s = node.scale ?? [1, 1, 1];
  const r = node.rotation ?? [0, 0, 0, 1];
  const near = (a, b) => Math.abs(a - b) < 1e-4;
  return (
    t.every((v) => near(v, 0)) &&
    s.every((v) => near(v, 1)) &&
    near(r[0], 0) &&
    near(r[1], 0) &&
    near(r[2], 0) &&
    near(Math.abs(r[3]), 1)
  );
}

// ---------------------------------------------------------------------------
// glTF-Transform post-processing
// ---------------------------------------------------------------------------

/**
 * Blender glTF exports embedded PNG images without a texture URI; the reader
 * assigns `texture.getName()` from the image name (e.g. "palette_main") but
 * leaves `getURI()` empty.  textureCompress's `pattern` filter skips a texture
 * only when BOTH name and URI miss the pattern, and an empty URI matches the
 * negative lookahead — so give every texture a stable name+URI derived from
 * its image name before running the transform.
 */
function normalizeTextureLabels(doc) {
  for (const texture of doc.getRoot().listTextures()) {
    const raw = texture.getName() || texture.getURI() || 'texture';
    const label = raw.replace(/\.[a-z0-9]+$/i, '') || 'texture';
    const mime = texture.getMimeType() || 'image/png';
    const ext =
      mime === 'image/jpeg' ? 'jpeg' : mime === 'image/webp' ? 'webp' : mime === 'image/avif' ? 'avif' : 'png';
    if (!texture.getName()) texture.setName(label);
    if (!texture.getURI()) texture.setURI(`${label}.${ext}`);
  }
}

/**
 * Undo the node-space compensation that `meshopt()`'s internal `quantize()`
 * step adds (node translation/scale per mesh).  Props must keep their 03 §5
 * origin contract (bottom-centre / geometric centre, scale 1) in the shipped
 * GLB so InstancedMesh consumers can use the geometry directly, so:
 *   1. dequantize() attributes back to float32 (still meshopt-compressed
 *      bufferViews; KHR_mesh_quantization removed),
 *   2. bake each mesh node's TRS into its POSITION data,
 *   3. reset the node transform to identity.
 * Vehicles/tracks keep the standard quantized node transforms (world geometry
 * is identical and the required named nodes/hierarchy stay intact).
 */
async function bakePropNodeTransforms(doc) {
  const meshNodes = doc.getRoot().listNodes().filter((node) => node.getMesh());
  if (meshNodes.length === 0) return;

  const seenMeshes = new Set();
  for (const node of meshNodes) {
    const mesh = node.getMesh();
    if (seenMeshes.has(mesh)) {
      throw new Error('prop mesh is shared by multiple nodes; cannot bake node transforms safely');
    }
    seenMeshes.add(mesh);
  }

  await doc.transform(dequantize());

  for (const node of meshNodes) {
    const t = node.getTranslation();
    const s = node.getScale();
    const [qx, qy, qz, qw] = node.getRotation();
    const hasScale = Math.abs(s[0] - 1) > 1e-6 || Math.abs(s[1] - 1) > 1e-6 || Math.abs(s[2] - 1) > 1e-6;
    const hasTranslation = Math.abs(t[0]) > 1e-6 || Math.abs(t[1]) > 1e-6 || Math.abs(t[2]) > 1e-6;
    const hasRotation = Math.abs(qx) > 1e-6 || Math.abs(qy) > 1e-6 || Math.abs(qz) > 1e-6;
    if (!hasScale && !hasTranslation && !hasRotation) continue;

    for (const prim of node.getMesh().listPrimitives()) {
      const attr = prim.getAttribute('POSITION');
      if (!attr) continue;
      const arr = attr.getArray();
      const out = new Float32Array(arr.length);
      for (let i = 0; i < arr.length; i += 3) {
        const x = arr[i] * s[0];
        const y = arr[i + 1] * s[1];
        const z = arr[i + 2] * s[2];
        if (hasRotation) {
          const tx = 2 * (qy * z - qz * y);
          const ty = 2 * (qz * x - qx * z);
          const tz = 2 * (qx * y - qy * x);
          out[i] = x + qw * tx + (qy * tz - qz * ty) + t[0];
          out[i + 1] = y + qw * ty + (qz * tx - qx * tz) + t[1];
          out[i + 2] = z + qw * tz + (qx * ty - qy * tx) + t[2];
        } else {
          out[i] = x + t[0];
          out[i + 1] = y + t[1];
          out[i + 2] = z + t[2];
        }
      }
      attr.setArray(out);
    }
    node.setTranslation([0, 0, 0]).setScale([1, 1, 1]).setRotation([0, 0, 0, 1]);
  }
}

function verifyProcessedGlb(gltf, { kind, id }) {
  const stats = glbStats(gltf);

  if (!stats.extensionsUsed.includes('EXT_meshopt_compression')) {
    throw new Error(`${kind} "${id}": EXT_meshopt_compression missing after meshopt()`);
  }

  const paletteImage = findImage(stats.images, PALETTE_MARKER);
  if (paletteImage && paletteImage.mimeType !== 'image/png') {
    throw new Error(
      `${kind} "${id}": palette_main must stay lossless image/png, got "${paletteImage.mimeType}"`,
    );
  }
  if (id.startsWith('graybox_') && !paletteImage) {
    throw new Error(`${kind} "${id}": palette_main image missing from processed GLB`);
  }

  if (kind === 'track') {
    const arrowImage = findImage(stats.images, 'boost_pad_arrow');
    if (id.startsWith('graybox_') && !arrowImage) {
      throw new Error(`track "${id}": boost_pad_arrow image missing from processed GLB`);
    }
    if (arrowImage && arrowImage.mimeType !== 'image/webp') {
      throw new Error(
        `track "${id}": boost_pad_arrow should be image/webp, got "${arrowImage.mimeType}"`,
      );
    }
    if (stats.primitives > 64) {
      throw new Error(
        `track "${id}": ${stats.primitives} primitives after join() exceeds the <= 64 draw-call budget`,
      );
    }
  }

  if (kind === 'prop') {
    const meshNodes = (gltf.nodes ?? []).filter((n) => n.mesh !== undefined);
    if (meshNodes.length === 0) {
      throw new Error(`prop "${id}": processed GLB has no mesh node`);
    }
    for (const node of meshNodes) {
      if (!isIdentityTransform(node)) {
        throw new Error(
          `prop "${id}": node "${node.name ?? '<unnamed>'}" transform was not reset to identity after bake`,
        );
      }
    }
  }

  return stats;
}

async function processGlb(io, rawPath, outPath, { kind, id, joinStatic }) {
  const doc = await io.read(rawPath);
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  normalizeTextureLabels(doc);

  const transforms = [dedup(), prune({ keepLeaves: true, keepSolidTextures: true })];
  if (joinStatic) transforms.push(join());
  transforms.push(
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [1024, 1024],
      quality: 88,
      pattern: PALETTE_EXEMPT_PATTERN,
    }),
  );

  if (kind === 'track') {
    // Keep float32 POSITION on tracks so thin road markings (3~4 cm above the
    // asphalt) never snap into the road plane when joined with the ~1,400 m
    // ground/water disc (14-bit quantization gives ~8.5 cm steps).
    transforms.push(
      reorder({ encoder: MeshoptEncoder, target: 'size' }),
      quantize({
        pattern: /^(TEXCOORD|JOINTS|WEIGHTS|COLOR)(_\d+)?$/,
        patternTargets: /^(TEXCOORD|JOINTS|WEIGHTS|COLOR)(_\d+)?$/,
      }),
    );
  } else {
    transforms.push(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  }

  await doc.transform(...transforms);
  if (kind === 'track') {
    doc
      .createExtension(EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  }
  if (kind === 'prop') {
    await bakePropNodeTransforms(doc);
  }

  ensureDir(path.dirname(outPath));
  // Keep a .glb suffix so NodeIO writes binary GLB, then verify before atomic rename.
  const tmpPath = `${outPath}.tmp-${process.pid}.glb`;
  try {
    await io.write(tmpPath, doc);
    const gltf = readGlbJson(tmpPath);
    const stats = verifyProcessedGlb(gltf, { kind, id });
    fs.renameSync(tmpPath, outPath);
    return stats;
  } catch (error) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup failure
    }
    throw error;
  }
}

function describeImages(images) {
  return images.map((img) => `${img.name || '<unnamed>'}=${img.mimeType || '?'}`).join(', ');
}

// ---------------------------------------------------------------------------
// Orphan cleanup & size redlines
// ---------------------------------------------------------------------------

function pruneDirEntries(dir, validNames, predicate, stats) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    if (validNames.has(entry)) continue;
    const entryPath = path.join(dir, entry);
    if (predicate && !predicate(entryPath, entry)) continue;
    fs.rmSync(entryPath, { recursive: true, force: true });
    stats.removed += 1;
    log(`removed orphan: ${relPath(entryPath)}`);
  }
}

function cleanupOrphans(ids, stats) {
  const vehicleIds = new Set(ids.vehicles);
  const trackIds = new Set(ids.tracks);
  const propIds = new Set(ids.props);
  const isDir = (entryPath) => fs.statSync(entryPath).isDirectory();

  pruneDirEntries(path.join(CLIENT_ASSETS_DIR, 'vehicles'), vehicleIds, isDir, stats);
  pruneDirEntries(RAW_VEHICLES_DIR, vehicleIds, isDir, stats);

  pruneDirEntries(path.join(CLIENT_ASSETS_DIR, 'tracks'), trackIds, isDir, stats);
  pruneDirEntries(RAW_TRACKS_DIR, trackIds, isDir, stats);
  pruneDirEntries(
    path.join(SHARED_ASSETS_DIR, 'tracks'),
    new Set(ids.tracks.map((id) => `${id}.meta.json`)),
    (_entryPath, entry) => entry.endsWith('.meta.json'),
    stats,
  );

  pruneDirEntries(
    path.join(CLIENT_ASSETS_DIR, 'props'),
    new Set(ids.props.map((id) => `${id}.glb`)),
    (_entryPath, entry) => entry.endsWith('.glb'),
    stats,
  );
  pruneDirEntries(
    RAW_PROPS_DIR,
    new Set(ids.props.map((id) => `${id}.glb`)),
    (_entryPath, entry) => entry.endsWith('.glb'),
    stats,
  );
}

function maybeWarnSize(kind, id, filePath) {
  const limit = SIZE_REDLINES[kind];
  if (!limit) return;
  const bytes = fs.statSync(filePath).size;
  if (bytes > limit.bytes) {
    warn(
      `${kind} "${id}" exceeds size redline: ${formatBytes(bytes)} > ${limit.label} (${relPath(filePath)})`,
    );
  }
}

// ---------------------------------------------------------------------------
// Asset pipelines
// ---------------------------------------------------------------------------

async function buildVehicles(io, cache, { force, stats, catalog, toolsFp }, blendPaths) {
  if (blendPaths.length === 0) warn(`no .blend files found in ${relPath(VEHICLES_DIR)}`);
  for (const blendPath of blendPaths) {
    const id = path.basename(blendPath, '.blend');
    const relBlend = relPath(blendPath);
    const blendStat = fileFingerprint(blendPath);
    const assetRawDir = path.join(RAW_VEHICLES_DIR, id);
    const rawGlb = path.join(assetRawDir, 'vehicle.glb');
    const rawManifest = path.join(assetRawDir, 'vehicle_manifest.json');

    let exported = false;
    if (force || !isExportUpToDate(cache, relBlend, blendStat, toolsFp, [rawGlb, rawManifest])) {
      log(`export vehicle ${id} ...`);
      surfaceExportOutput(
        runBlenderExport('export_vehicle.py', blendPath, ['--id', id, '--out', assetRawDir]),
      );
      stampCacheEntry(cache, relBlend, blendStat, toolsFp);
      stats.exported += 1;
      exported = true;
    } else {
      log(`up-to-date, skipping export: ${relBlend}`);
      stats.skipped += 1;
    }

    const targetGlb = path.join(CLIENT_ASSETS_DIR, 'vehicles', id, 'vehicle.glb');
    const targetManifest = path.join(CLIENT_ASSETS_DIR, 'vehicles', id, 'manifest.json');
    const rawSize = fs.statSync(rawGlb).size;
    const needProcess =
      force ||
      exported ||
      !fs.existsSync(targetGlb) ||
      fs.statSync(rawGlb).mtimeMs > fs.statSync(targetGlb).mtimeMs;

    if (needProcess) {
      const glbJson = await processGlb(io, rawGlb, targetGlb, {
        kind: 'vehicle',
        id,
        joinStatic: false,
      });
      log(
        `compress vehicle ${id}: ${formatBytes(rawSize)} -> ${formatBytes(fs.statSync(targetGlb).size)} ` +
          `(primitives=${glbJson.primitives}, animations=${glbJson.animations}, images=[${describeImages(glbJson.images)}])`,
      );
      stats.compressed += 1;
    } else {
      log(`up-to-date, skipping compress: ${relPath(targetGlb)}`);
    }

    if (copyIfChanged(rawManifest, targetManifest)) stats.synced += 1;
    maybeWarnSize('vehicle', id, targetGlb);

    const manifest = readJson(rawManifest);
    catalog.vehicles.push({
      id,
      displayName: manifest.displayName ?? id,
      modelUrl: `/assets/vehicles/${id}/vehicle.glb`,
      manifestUrl: `/assets/vehicles/${id}/manifest.json`,
      triangles: manifest.stats?.triangles ?? 0,
      ...(manifest.hiddenInLobby === true ? { hidden: true } : {}),
    });
  }
}

async function buildTracks(io, cache, { force, stats, catalog, toolsFp }, blendPaths) {
  if (blendPaths.length === 0) warn(`no .blend files found in ${relPath(TRACKS_DIR)}`);
  for (const blendPath of blendPaths) {
    const id = path.basename(blendPath, '.blend');
    const relBlend = relPath(blendPath);
    const blendStat = fileFingerprint(blendPath);
    const assetRawDir = path.join(RAW_TRACKS_DIR, id);
    const rawGlb = path.join(assetRawDir, 'track.glb');
    const rawMeta = path.join(assetRawDir, 'track_meta.json');

    let exported = false;
    if (force || !isExportUpToDate(cache, relBlend, blendStat, toolsFp, [rawGlb, rawMeta])) {
      log(`export track ${id} ...`);
      surfaceExportOutput(
        runBlenderExport('export_track.py', blendPath, [
          '--id',
          id,
          '--step',
          '2.0',
          '--out',
          assetRawDir,
        ]),
      );
      stampCacheEntry(cache, relBlend, blendStat, toolsFp);
      stats.exported += 1;
      exported = true;
    } else {
      log(`up-to-date, skipping export: ${relBlend}`);
      stats.skipped += 1;
    }

    const targetGlb = path.join(CLIENT_ASSETS_DIR, 'tracks', id, 'track.glb');
    const targetMetaClient = path.join(CLIENT_ASSETS_DIR, 'tracks', id, 'meta.json');
    const targetMetaShared = path.join(SHARED_ASSETS_DIR, 'tracks', `${id}.meta.json`);
    const rawSize = fs.statSync(rawGlb).size;
    const needProcess =
      force ||
      exported ||
      !fs.existsSync(targetGlb) ||
      fs.statSync(rawGlb).mtimeMs > fs.statSync(targetGlb).mtimeMs;

    if (needProcess) {
      const glbJson = await processGlb(io, rawGlb, targetGlb, {
        kind: 'track',
        id,
        joinStatic: true,
      });
      log(
        `compress track ${id}: ${formatBytes(rawSize)} -> ${formatBytes(fs.statSync(targetGlb).size)} ` +
          `(primitives=${glbJson.primitives}, images=[${describeImages(glbJson.images)}])`,
      );
      stats.compressed += 1;
    } else {
      log(`up-to-date, skipping compress: ${relPath(targetGlb)}`);
    }

    if (copyIfChanged(rawMeta, targetMetaClient)) stats.synced += 1;
    if (copyIfChanged(rawMeta, targetMetaShared)) stats.synced += 1;
    maybeWarnSize('track', id, targetGlb);

    const meta = readJson(rawMeta);
    catalog.tracks.push({
      id,
      displayName: meta.displayName ?? id,
      modelUrl: `/assets/tracks/${id}/track.glb`,
      metaUrl: `/assets/tracks/${id}/meta.json`,
      totalLength: meta.totalLength,
      defaultLaps: meta.defaultLaps,
      skyPreset: meta.skyPreset,
      ...(meta.hiddenInLobby === true ? { hidden: true } : {}),
    });
  }
}

async function buildProps(io, cache, { force, stats, catalog, toolsFp }, blendPaths) {
  if (blendPaths.length === 0) warn(`no .blend files found in ${relPath(PROPS_DIR)}`);
  for (const blendPath of blendPaths) {
    const id = path.basename(blendPath, '.blend');
    const relBlend = relPath(blendPath);
    const blendStat = fileFingerprint(blendPath);
    const rawGlb = path.join(RAW_PROPS_DIR, `${id}.glb`);

    let exported = false;
    if (force || !isExportUpToDate(cache, relBlend, blendStat, toolsFp, [rawGlb])) {
      log(`export prop ${id} ...`);
      surfaceExportOutput(
        runBlenderExport('export_prop.py', blendPath, ['--id', id, '--out', RAW_PROPS_DIR]),
      );
      stampCacheEntry(cache, relBlend, blendStat, toolsFp);
      stats.exported += 1;
      exported = true;
    } else {
      log(`up-to-date, skipping export: ${relBlend}`);
      stats.skipped += 1;
    }

    const targetGlb = path.join(CLIENT_ASSETS_DIR, 'props', `${id}.glb`);
    const rawSize = fs.statSync(rawGlb).size;
    const needProcess =
      force ||
      exported ||
      !fs.existsSync(targetGlb) ||
      fs.statSync(rawGlb).mtimeMs > fs.statSync(targetGlb).mtimeMs;

    if (needProcess) {
      const glbJson = await processGlb(io, rawGlb, targetGlb, {
        kind: 'prop',
        id,
        joinStatic: false,
      });
      log(
        `compress prop ${id}: ${formatBytes(rawSize)} -> ${formatBytes(fs.statSync(targetGlb).size)} ` +
          `(primitives=${glbJson.primitives}, images=[${describeImages(glbJson.images)}])`,
      );
      stats.compressed += 1;
    } else {
      log(`up-to-date, skipping compress: ${relPath(targetGlb)}`);
    }

    const entry = { id, modelUrl: `/assets/props/${id}.glb` };
    if (id.startsWith('item_')) catalog.props.items.push(entry);
    else if (id.startsWith('hat_')) catalog.props.hats.push(entry);
    else catalog.props.decor.push(entry);
  }
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

function sortById(list) {
  return list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function writeCatalogs(catalog) {
  const targets = [
    path.join(CLIENT_ASSETS_DIR, 'catalog.json'),
    path.join(SHARED_ASSETS_DIR, 'catalog.json'),
  ];
  for (const target of targets) writeJson(target, catalog);
  return targets;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const { force } = parseArgs(process.argv.slice(2));
  resolveBlender();

  log(`Blender: ${BLENDER}`);
  log(`mode: ${force ? 'force rebuild' : 'incremental (mtime cache)'}`);
  const toolsFp = toolingFingerprint();

  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder,
    });

  ensureDir(BUILD_DIR);
  ensureDir(RAW_VEHICLES_DIR);
  ensureDir(RAW_TRACKS_DIR);
  ensureDir(RAW_PROPS_DIR);
  ensureDir(CLIENT_ASSETS_DIR);
  ensureDir(SHARED_ASSETS_DIR);

  const vehicleBlends = listBlends(VEHICLES_DIR);
  const trackBlends = listBlends(TRACKS_DIR);
  const propBlends = listBlends(PROPS_DIR);

  const cache = loadCache();
  // Drop cache entries for removed/renamed .blend files
  const scannedRel = new Set([...vehicleBlends, ...trackBlends, ...propBlends].map(relPath));
  for (const key of Object.keys(cache.sources)) {
    if (!scannedRel.has(key)) delete cache.sources[key];
  }

  const ids = {
    vehicles: vehicleBlends.map((p) => path.basename(p, '.blend')),
    tracks: trackBlends.map((p) => path.basename(p, '.blend')),
    props: propBlends.map((p) => path.basename(p, '.blend')),
  };

  const stats = { exported: 0, skipped: 0, compressed: 0, synced: 0, removed: 0 };
  const catalog = { vehicles: [], tracks: [], props: { items: [], hats: [], decor: [] } };
  const ctx = { force, stats, catalog, toolsFp };

  await buildVehicles(io, cache, ctx, vehicleBlends);
  await buildTracks(io, cache, ctx, trackBlends);
  await buildProps(io, cache, ctx, propBlends);

  cleanupOrphans(ids, stats);

  const catalogDoc = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    vehicles: sortById(catalog.vehicles),
    tracks: sortById(catalog.tracks),
    props: {
      items: sortById(catalog.props.items),
      hats: sortById(catalog.props.hats),
      decor: sortById(catalog.props.decor),
    },
  };
  const catalogPaths = writeCatalogs(catalogDoc);
  log(`catalog written: ${catalogPaths.map((p) => relPath(p)).join(' + ')}`);

  saveCache(cache);
  log(
    `done: ${stats.exported} exported, ${stats.skipped} skipped (up-to-date), ` +
      `${stats.compressed} compressed, ${stats.synced} files synced, ${stats.removed} orphans removed`,
  );
}

main().catch((error) => {
  console.error(`[assets] ERROR: ${error.message}`);
  process.exit(1);
});
