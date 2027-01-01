#!/usr/bin/env node
/**
 * Cycle Racing Ultra HD asset build pipeline (docs/specs/14-ultra-hd-blender-tripo-plan.md).
 *
 * Optimizations applied:
 *   1. Canonical shared PBR KTX2 library under `build/hd-dist/textures/*.ktx2`
 *      (encoded directly from lossless `blender/textures-4k/final/*.png`):
 *      - 4K hero albedo (`asphalt*`, `concrete`, `grass`, `rock`, `roof`, `sand`, `wood`)
 *        in ETC1S qlevel 255 (8x less VRAM than RGBA, crisp & smaller than WebP).
 *      - `bark_albedo` at 2K ETC1S qlevel 255; `plaster*_albedo` at 1K ETC1S qlevel 255.
 *      - All `*_normal` at 2K linear UASTC q2 + RDO + Zstd12 (4x less VRAM, ~2x smaller than PNG).
 *      - All `*_rough` at 1K linear ETC1S qlevel 220 (32x less VRAM than 2K RGBA).
 *   2. Cross-GLB deduplication: strips shared PBR images out of individual `.glb`s
 *      and stores material bindings (including `KHR_texture_transform`, `texCoord`,
 *      wrap modes and `normalScale`) in `material.extras.hdTextures`, so every
 *      track/prop shares ONE GPU texture copy in `AssetManager`.
 *   3. Embedded non-shared textures (billboards, facades, banners, emissive signs,
 *      tire/fabric normals) are compressed in-GLB to KTX2 (`KHR_texture_basisu`,
 *      UASTC q2 + Zstd12), while `palette_main` and `chibi_face` stay lossless PNG.
 *
 * Usage:
 *   node scripts/build-assets-hd.mjs              # incremental (mtime cache)
 *   node scripts/build-assets-hd.mjs --repack     # reuse build/hd-raw, rebuild KTX2 + GLBs
 *   node scripts/build-assets-hd.mjs --force      # force re-export Blender + repack KTX2
 *
 * Standard assets under blender/{vehicles,tracks,props} and
 * packages/client/public/assets are NEVER modified.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Logger, NodeIO } from '@gltf-transform/core';
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
  KHRTextureBasisu,
} from '@gltf-transform/extensions';
import {
  dedup,
  dequantize,
  join,
  meshopt,
  prune,
  quantize,
  reorder,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BLENDER = process.env.BLENDER_PATH || '/Applications/Blender.app/Contents/MacOS/Blender';

const BLENDER_SCRIPTS_DIR = path.join(ROOT, 'blender', 'scripts');
const HD_SOURCE_DIR = path.join(ROOT, 'blender', 'hd');
const TEXTURES_4K_FINAL_DIR = path.join(ROOT, 'blender', 'textures-4k', 'final');
const VEHICLES_DIR = path.join(HD_SOURCE_DIR, 'vehicles');
const TRACKS_DIR = path.join(HD_SOURCE_DIR, 'tracks');
const PROPS_DIR = path.join(HD_SOURCE_DIR, 'props');

const BUILD_DIR = path.join(ROOT, 'build');
const RAW_DIR = path.join(BUILD_DIR, 'hd-raw');
const RAW_VEHICLES_DIR = path.join(RAW_DIR, 'vehicles');
const RAW_TRACKS_DIR = path.join(RAW_DIR, 'tracks');
const RAW_PROPS_DIR = path.join(RAW_DIR, 'props');
const DIST_DIR = path.join(BUILD_DIR, 'hd-dist');
const DIST_TEXTURES_DIR = path.join(DIST_DIR, 'textures');
const CACHE_PATH = path.join(BUILD_DIR, '.assets-hd-export-cache.json');
const KTX_CACHE_PATH = path.join(BUILD_DIR, '.assets-hd-ktx-cache.json');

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
].map((rel) => path.join(BLENDER_SCRIPTS_DIR, rel));

const SIZE_REDLINES = {
  vehicle: { bytes: 20.0 * 1024 * 1024, label: '20.0 MB' },
  track: { bytes: 120.0 * 1024 * 1024, label: '120.0 MB' },
  prop: { bytes: 25.0 * 1024 * 1024, label: '25.0 MB' },
};

const DEFAULT_HERO_4K_PROPS = new Set([
  'lifeguard_tower',
  'spectator_stand',
  'bus_stop',
  'billboard',
  'sailboat',
]);

/** Canonical shared PBR texture library extracted out of GLBs into `textures/*.ktx2`. */
const SHARED_PBR_TEXTURE_RE =
  /^(asphalt|bark|concrete|grass|plaster|rock|roof|sand|wood)(_sunny|_wet|_cream)?_(albedo|normal|rough)$/;

/** Keep palette_main and chibi_face strictly lossless PNG (no block artifacts/bleed). */
const EXEMPT_PNG_RE = /(palette_main|chibi_face)/i;

/** Bump when changing KTX2 encoding settings so cached `.ktx2` files rebuild automatically. */
const KTX_RECIPE_VERSION = 'ktx2-v1-etc255-uastc2rdo15z12';

const THREE_REPEAT_WRAPPING = 1000;
const THREE_CLAMP_TO_EDGE_WRAPPING = 1001;
const THREE_MIRRORED_REPEAT_WRAPPING = 1002;

function gltfWrapToThree(wrap) {
  if (wrap === 33071) return THREE_CLAMP_TO_EDGE_WRAPPING;
  if (wrap === 33648) return THREE_MIRRORED_REPEAT_WRAPPING;
  return THREE_REPEAT_WRAPPING;
}

const log = (msg) => console.log(`[assets-hd] ${msg}`);
const warn = (msg) => console.warn(`[assets-hd] WARN: ${msg}`);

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

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function parseArgs(argv) {
  let force = false;
  let repack = false;
  const hero4k = new Set(DEFAULT_HERO_4K_PROPS);
  for (const arg of argv) {
    if (arg === '--' || arg === '') continue;
    if (arg === '--force') {
      force = true;
    } else if (arg === '--repack') {
      repack = true;
    } else if (arg.startsWith('--hero-4k=')) {
      hero4k.clear();
      for (const id of arg.slice('--hero-4k='.length).split(',')) {
        const trimmed = id.trim();
        if (trimmed) hero4k.add(trimmed);
      }
    } else {
      throw new Error(
        `unknown argument "${arg}" (usage: build-assets-hd.mjs [--force] [--repack] [--hero-4k=id1,id2])`,
      );
    }
  }
  return { force, repack, hero4k };
}

function resolveBlender() {
  if (BLENDER.includes('/') || BLENDER.includes('\\') || path.isAbsolute(BLENDER)) {
    if (!fs.existsSync(BLENDER)) {
      throw new Error(`Blender executable not found: ${BLENDER} (set BLENDER_PATH to override)`);
    }
  }
  return BLENDER;
}

function resolveToktx() {
  const candidates = [
    process.env.TOKTX_PATH,
    path.join(os.homedir(), '.local', 'bin', 'toktx'),
    '/opt/homebrew/bin/toktx',
    '/usr/local/bin/toktx',
    'toktx',
  ].filter(Boolean);
  for (const candidate of candidates) {
    const res = spawnSync(candidate, ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (res.status === 0) return candidate;
  }
  throw new Error(
    'toktx not found (install KTX-Software v4.x or set TOKTX_PATH to the toktx binary)',
  );
}

function loadCache(filePath) {
  try {
    const cache = readJson(filePath);
    if (cache && typeof cache === 'object' && cache.sources) return cache;
  } catch {
    // start fresh
  }
  return { version: 1, sources: {} };
}

function saveCache(filePath, cache) {
  writeJson(filePath, cache);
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

function isExportUpToDate(cache, relBlend, blendStat, toolsFp, requiredPaths) {
  const prev = cache.sources[relBlend];
  if (!prev) return false;
  if (prev.mtimeMs !== blendStat.mtimeMs || prev.size !== blendStat.size) return false;
  if (prev.toolsFingerprint !== toolsFp) return false;
  return requiredPaths.every((p) => fs.existsSync(p));
}

function stampCacheEntry(cache, relBlend, blendStat, toolsFp) {
  cache.sources[relBlend] = { ...blendStat, toolsFingerprint: toolsFp };
  saveCache(CACHE_PATH, cache);
}

function runBlenderExport(scriptName, blendPath, scriptArgs) {
  const scriptPath = path.join(BLENDER_SCRIPTS_DIR, scriptName);
  const res = spawnSync(
    BLENDER,
    ['-b', blendPath, '--python-exit-code', '1', '--python', scriptPath, '--', ...scriptArgs],
    {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const output = `${res.stdout ?? ''}${res.stderr ?? ''}`;
  if (res.error) throw new Error(`failed to launch Blender ("${BLENDER}"): ${res.error.message}`);
  if (res.status !== 0) {
    console.error(output.trimEnd());
    throw new Error(
      `Blender export failed (exit ${res.status ?? res.signal}) for ${relPath(blendPath)}`,
    );
  }
  for (const line of output.split(/\r?\n/)) {
    if (/^\[(export_vehicle|export_track|export_prop)\]/.test(line)) {
      log(`  ${line.trim()}`);
    } else if (line.startsWith('[WARN]')) {
      warn(`  ${line.trim()}`);
    }
  }
}

function readGlbJson(filePath) {
  const data = fs.readFileSync(filePath);
  if (data.length < 20 || data.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error(`${relPath(filePath)} is not a valid GLB file`);
  }
  const jsonLength = data.readUInt32LE(12);
  return JSON.parse(data.toString('utf8', 20, 20 + jsonLength));
}

function canonicalTextureName(rawName) {
  return (rawName || '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/\.(\d{3})$/, '')
    .trim();
}

function normalizeTextureLabels(doc) {
  for (const texture of doc.getRoot().listTextures()) {
    const raw = texture.getName() || texture.getURI() || 'texture';
    const label = canonicalTextureName(raw) || 'texture';
    const mime = texture.getMimeType() || 'image/png';
    const ext =
      mime === 'image/jpeg'
        ? 'jpeg'
        : mime === 'image/webp'
          ? 'webp'
          : mime === 'image/avif'
            ? 'avif'
            : mime === 'image/ktx2'
              ? 'ktx2'
              : 'png';
    if (!texture.getName()) texture.setName(label);
    if (!texture.getURI()) texture.setURI(`${label}.${ext}`);
  }
}

function sharedTextureProfile(name) {
  if (name.endsWith('_normal')) {
    return { size: 2048, colorSpace: 'linear', mode: 'uastc', rdo: 1.5, zcmp: 12 };
  }
  if (name.endsWith('_rough')) {
    return { size: 1024, colorSpace: 'linear', mode: 'etc1s', clevel: 2, qlevel: 220 };
  }
  if (name.startsWith('plaster_')) {
    return { size: 1024, colorSpace: 'srgb', mode: 'etc1s', clevel: 2, qlevel: 255 };
  }
  if (name === 'bark_albedo') {
    return { size: 2048, colorSpace: 'srgb', mode: 'etc1s', clevel: 2, qlevel: 255 };
  }
  return { size: 4096, colorSpace: 'srgb', mode: 'etc1s', clevel: 2, qlevel: 255 };
}

function encodePngToKtx2(toktx, srcPng, dstKtx2, { size, width, height, colorSpace, hasAlpha, mode, rdo, zcmp, clevel, qlevel }) {
  ensureDir(path.dirname(dstKtx2));
  const args = ['--t2', '--genmipmap'];
  if (size) {
    args.push('--resize', `${size}x${size}`);
  } else if (width && height) {
    args.push('--resize', `${width}x${height}`);
  }
  args.push('--target_type', hasAlpha ? 'RGBA' : 'RGB');
  args.push('--assign_oetf', colorSpace === 'srgb' ? 'srgb' : 'linear');
  if (mode === 'uastc') {
    args.push('--encode', 'uastc', '--uastc_quality', '2', '--zcmp', String(zcmp ?? 12));
    if (rdo) args.push('--uastc_rdo_l', String(rdo));
  } else {
    args.push(
      '--encode',
      'etc1s',
      '--clevel',
      String(clevel ?? 2),
      '--qlevel',
      String(qlevel ?? 255),
    );
  }
  args.push(dstKtx2, srcPng);
  const res = spawnSync(toktx, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.status !== 0) {
    throw new Error(`toktx failed for ${path.basename(srcPng)}: ${(res.stderr || res.stdout || '').trim()}`);
  }
}

function buildSharedTextureLibrary(toktx, { force }) {
  ensureDir(DIST_TEXTURES_DIR);
  const ktxCache = loadCache(KTX_CACHE_PATH);
  const sharedManifest = {};
  const validFiles = new Set();

  if (!fs.existsSync(TEXTURES_4K_FINAL_DIR)) {
    warn(`missing ${relPath(TEXTURES_4K_FINAL_DIR)} — skipping shared KTX2 texture extraction`);
    return sharedManifest;
  }

  const files = fs
    .readdirSync(TEXTURES_4K_FINAL_DIR)
    .filter((f) => f.endsWith('.png'))
    .sort();

  let builtCount = 0;
  let totalBytes = 0;
  for (const file of files) {
    const name = path.basename(file, '.png');
    if (!SHARED_PBR_TEXTURE_RE.test(name)) continue;
    const srcPng = path.join(TEXTURES_4K_FINAL_DIR, file);
    const dstKtx2 = path.join(DIST_TEXTURES_DIR, `${name}.ktx2`);
    validFiles.add(`${name}.ktx2`);

    const profile = sharedTextureProfile(name);
    const stat = fileFingerprint(srcPng);
    const prev = ktxCache.sources[name];
    const upToDate =
      !force &&
      prev &&
      prev.recipe === KTX_RECIPE_VERSION &&
      prev.mtimeMs === stat.mtimeMs &&
      prev.size === stat.size &&
      fs.existsSync(dstKtx2);

    if (!upToDate) {
      const t0 = Date.now();
      encodePngToKtx2(toktx, srcPng, dstKtx2, {
        ...profile,
        hasAlpha: false,
      });
      ktxCache.sources[name] = { ...stat, recipe: KTX_RECIPE_VERSION };
      saveCache(KTX_CACHE_PATH, ktxCache);
      const outSize = fs.statSync(dstKtx2).size;
      log(
        `ktx2 shared ${name} (${profile.size}px ${profile.mode}/${profile.colorSpace}): ` +
          `${formatBytes(outSize)} in ${((Date.now() - t0) / 1000).toFixed(1)}s`,
      );
      builtCount += 1;
    }

    const sizeBytes = fs.statSync(dstKtx2).size;
    totalBytes += sizeBytes;
    const sha256 = sha256File(dstKtx2);
    sharedManifest[name] = {
      url: `/assets-hd/textures/${name}.ktx2`,
      sizeBytes,
      sha256,
      version: sha256.slice(0, 12),
      mimeType: 'image/ktx2',
      colorSpace: profile.colorSpace,
    };
  }

  for (const existing of fs.readdirSync(DIST_TEXTURES_DIR)) {
    if (!validFiles.has(existing)) {
      fs.rmSync(path.join(DIST_TEXTURES_DIR, existing), { force: true });
      log(`removed orphan texture: textures/${existing}`);
    }
  }

  log(
    `shared KTX2 library ready: ${Object.keys(sharedManifest).length} textures ` +
      `(${formatBytes(totalBytes)}, rebuilt=${builtCount})`,
  );
  return sharedManifest;
}

function nearestMult4(n, maxSize) {
  const clamped = Math.min(n, maxSize);
  return Math.max(4, Math.round(clamped / 4) * 4);
}

async function encodeEmbeddedTexturesToKtx2(toktx, doc, sharedManifest, { maxTextureSize, tmpDir }) {
  const embeddedCache = new Map();
  let hasKtx2 = false;

  const isLinearTexture = new Set();
  for (const mat of doc.getRoot().listMaterials()) {
    const nrm = mat.getNormalTexture();
    const mr = mat.getMetallicRoughnessTexture();
    const occ = mat.getOcclusionTexture();
    if (nrm) isLinearTexture.add(nrm);
    if (mr) isLinearTexture.add(mr);
    if (occ) isLinearTexture.add(occ);
  }

  for (const texture of doc.getRoot().listTextures()) {
    const name = canonicalTextureName(texture.getName() || texture.getURI() || '');
    if (name && Object.prototype.hasOwnProperty.call(sharedManifest, name)) continue;
    if (EXEMPT_PNG_RE.test(name)) continue;
    const image = texture.getImage();
    if (!image || image.byteLength === 0) continue;
    if (texture.getMimeType() === 'image/ktx2') {
      hasKtx2 = true;
      continue;
    }

    const colorSpace = isLinearTexture.has(texture) || /_(normal|rough|orm)$/i.test(name) ? 'linear' : 'srgb';
    const digest = crypto.createHash('sha256').update(image).digest('hex').slice(0, 16);
    const cacheKey = `${digest}:${colorSpace}:${maxTextureSize}`;

    if (embeddedCache.has(cacheKey)) {
      texture.setImage(embeddedCache.get(cacheKey)).setMimeType('image/ktx2');
      texture.setURI(`${name || 'texture'}.ktx2`);
      hasKtx2 = true;
      continue;
    }

    const meta = await sharp(image).metadata();
    const srcW = meta.width ?? 0;
    const srcH = meta.height ?? 0;
    if (srcW < 16 || srcH < 16) continue;

    let hasAlpha = false;
    if (meta.hasAlpha) {
      const stats = await sharp(image).stats();
      const alphaChannel = stats.channels[3];
      if (alphaChannel && alphaChannel.min < 250) hasAlpha = true;
    }

    const targetW = nearestMult4(srcW, maxTextureSize);
    const targetH = nearestMult4(srcH, maxTextureSize);
    const tmpPng = path.join(tmpDir, `${cacheKey}.png`);
    const tmpKtx = path.join(tmpDir, `${cacheKey}.ktx2`);

    const pipeline = sharp(image).resize(targetW, targetH, { fit: 'fill' });
    await (hasAlpha ? pipeline.ensureAlpha() : pipeline.removeAlpha()).png().toFile(tmpPng);

    encodePngToKtx2(toktx, tmpPng, tmpKtx, {
      width: targetW,
      height: targetH,
      colorSpace,
      hasAlpha,
      mode: 'uastc',
      zcmp: 12,
    });
    const ktxBuf = new Uint8Array(fs.readFileSync(tmpKtx));
    embeddedCache.set(cacheKey, ktxBuf);
    texture.setImage(ktxBuf).setMimeType('image/ktx2');
    texture.setURI(`${name || 'texture'}.ktx2`);
    hasKtx2 = true;
  }

  if (hasKtx2) {
    doc.createExtension(KHRTextureBasisu).setRequired(true);
  }
}

function readTextureBinding(name, info, { normalScale, bindMetalness } = {}) {
  const binding = { name };
  if (info) {
    const texCoord = info.getTexCoord();
    if (texCoord) binding.channel = texCoord;
    const wrapS = gltfWrapToThree(info.getWrapS());
    const wrapT = gltfWrapToThree(info.getWrapT());
    if (wrapS !== THREE_REPEAT_WRAPPING) binding.wrapS = wrapS;
    if (wrapT !== THREE_REPEAT_WRAPPING) binding.wrapT = wrapT;
    const xform = info.getExtension('KHR_texture_transform');
    if (xform) {
      const offset = xform.getOffset();
      if (offset && (Math.abs(offset[0]) > 1e-6 || Math.abs(offset[1]) > 1e-6)) {
        binding.offset = [offset[0], offset[1]];
      }
      const scale = xform.getScale();
      if (scale && (Math.abs(scale[0] - 1) > 1e-6 || Math.abs(scale[1] - 1) > 1e-6)) {
        binding.repeat = [scale[0], scale[1]];
      }
      const rot = xform.getRotation();
      if (rot && Math.abs(rot) > 1e-6) binding.rotation = rot;
    }
  }
  if (typeof normalScale === 'number' && Math.abs(normalScale - 1) > 1e-6) {
    binding.normalScale = normalScale;
  }
  if (bindMetalness) binding.bindMetalness = true;
  return binding;
}

function extractSharedTextureBindings(doc, sharedManifest) {
  let strippedSlots = 0;
  for (const mat of doc.getRoot().listMaterials()) {
    const hdTextures = {};
    const baseTex = mat.getBaseColorTexture();
    if (baseTex) {
      const name = canonicalTextureName(baseTex.getName() || baseTex.getURI());
      if (Object.prototype.hasOwnProperty.call(sharedManifest, name)) {
        hdTextures.map = readTextureBinding(name, mat.getBaseColorTextureInfo());
        mat.setBaseColorTexture(null);
        strippedSlots += 1;
      }
    }
    const normalTex = mat.getNormalTexture();
    if (normalTex) {
      const name = canonicalTextureName(normalTex.getName() || normalTex.getURI());
      if (Object.prototype.hasOwnProperty.call(sharedManifest, name)) {
        hdTextures.normalMap = readTextureBinding(name, mat.getNormalTextureInfo(), {
          normalScale: mat.getNormalScale(),
        });
        mat.setNormalTexture(null);
        strippedSlots += 1;
      }
    }
    const mrTex = mat.getMetallicRoughnessTexture();
    if (mrTex) {
      const name = canonicalTextureName(mrTex.getName() || mrTex.getURI());
      if (Object.prototype.hasOwnProperty.call(sharedManifest, name)) {
        hdTextures.roughnessMap = readTextureBinding(name, mat.getMetallicRoughnessTextureInfo(), {
          bindMetalness: mat.getMetallicFactor() > 0,
        });
        mat.setMetallicRoughnessTexture(null);
        strippedSlots += 1;
      }
    }
    if (Object.keys(hdTextures).length > 0) {
      mat.setExtras({ ...(mat.getExtras() || {}), hdTextures });
    }
  }

  for (const tex of [...doc.getRoot().listTextures()]) {
    const name = canonicalTextureName(tex.getName() || tex.getURI());
    if (!Object.prototype.hasOwnProperty.call(sharedManifest, name)) continue;
    const onlyRoot = tex.listParents().every((p) => p.propertyType === 'Root');
    if (onlyRoot) tex.dispose();
  }
  return strippedSlots;
}

async function bakePropNodeTransforms(doc) {
  const meshNodes = doc
    .getRoot()
    .listNodes()
    .filter((node) => node.getMesh());
  if (meshNodes.length === 0) return;
  const seen = new Set();
  for (const node of meshNodes) {
    const mesh = node.getMesh();
    if (seen.has(mesh)) throw new Error('prop mesh shared by multiple nodes; cannot bake');
    seen.add(mesh);
  }
  await doc.transform(dequantize());
  for (const node of meshNodes) {
    const t = node.getTranslation();
    const s = node.getScale();
    const [qx, qy, qz, qw] = node.getRotation();
    const hasScale = Math.abs(s[0] - 1) > 1e-6 || Math.abs(s[1] - 1) > 1e-6 || Math.abs(s[2] - 1) > 1e-6;
    const hasT = Math.abs(t[0]) > 1e-6 || Math.abs(t[1]) > 1e-6 || Math.abs(t[2]) > 1e-6;
    const hasR = Math.abs(qx) > 1e-6 || Math.abs(qy) > 1e-6 || Math.abs(qz) > 1e-6;
    if (!hasScale && !hasT && !hasR) continue;
    for (const prim of node.getMesh().listPrimitives()) {
      const attr = prim.getAttribute('POSITION');
      if (!attr) continue;
      const arr = attr.getArray();
      const out = new Float32Array(arr.length);
      for (let i = 0; i < arr.length; i += 3) {
        const x = arr[i] * s[0];
        const y = arr[i + 1] * s[1];
        const z = arr[i + 2] * s[2];
        if (hasR) {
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

async function processGlb(toktx, io, rawPath, outPath, sharedManifest, tmpDir, { kind, id, joinStatic, maxTextureSize }) {
  const doc = await io.read(rawPath);
  doc.setLogger(new Logger(Logger.Verbosity.WARN));
  normalizeTextureLabels(doc);

  // Deduplicate, prune and optionally join while all original texture refs are intact.
  const preTransforms = [dedup(), prune({ keepLeaves: true, keepSolidTextures: true })];
  if (joinStatic) preTransforms.push(join());
  await doc.transform(...preTransforms);

  // Strip canonical shared PBR textures out of the GLB (recorded in material.extras.hdTextures).
  const strippedSlots = extractSharedTextureBindings(doc, sharedManifest);

  // Compress remaining non-shared embedded textures (banners, billboards, facades, normals) to KTX2.
  await encodeEmbeddedTexturesToKtx2(toktx, doc, sharedManifest, { maxTextureSize, tmpDir });

  // Compress geometry (keep float32 POSITION on tracks so thin road markings never Z-fight).
  if (kind === 'track') {
    await doc.transform(
      reorder({ encoder: MeshoptEncoder, target: 'size' }),
      quantize({
        pattern: /^(TEXCOORD|JOINTS|WEIGHTS|COLOR)(_\d+)?$/,
        patternTargets: /^(TEXCOORD|JOINTS|WEIGHTS|COLOR)(_\d+)?$/,
      }),
    );
    doc
      .createExtension(EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  } else {
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  }

  if (kind === 'prop') await bakePropNodeTransforms(doc);

  ensureDir(path.dirname(outPath));
  const tmpPath = `${outPath}.tmp-${process.pid}.glb`;
  try {
    await io.write(tmpPath, doc);
    const gltf = readGlbJson(tmpPath);
    if (!(gltf.extensionsUsed ?? []).includes('EXT_meshopt_compression')) {
      throw new Error(`${kind} "${id}": EXT_meshopt_compression missing`);
    }
    const paletteImg = (gltf.images ?? []).find((img) =>
      (img.name ?? '').toLowerCase().includes('palette_main'),
    );
    if (paletteImg && paletteImg.mimeType !== 'image/png') {
      throw new Error(`${kind} "${id}": palette_main must remain PNG`);
    }
    const faceImg = (gltf.images ?? []).find((img) =>
      (img.name ?? '').toLowerCase().includes('chibi_face'),
    );
    if (faceImg && faceImg.mimeType !== 'image/png') {
      throw new Error(`${kind} "${id}": chibi_face must remain PNG`);
    }
    const anyKtx2 = (gltf.images ?? []).some((img) => img.mimeType === 'image/ktx2');
    if (anyKtx2 && !(gltf.extensionsUsed ?? []).includes('KHR_texture_basisu')) {
      throw new Error(`${kind} "${id}": KHR_texture_basisu missing for embedded KTX2 images`);
    }
    fs.renameSync(tmpPath, outPath);
    const stat = fs.statSync(outPath);
    const redline = SIZE_REDLINES[kind];
    if (redline && stat.size > redline.bytes) {
      warn(
        `${kind} "${id}" exceeds ultra size redline: ${formatBytes(stat.size)} > ${redline.label}`,
      );
    }
    return {
      sizeBytes: stat.size,
      primitives: (gltf.meshes ?? []).reduce((s, m) => s + (m.primitives?.length ?? 0), 0),
      strippedSlots,
      embeddedImgs: (gltf.images ?? []).length,
    };
  } catch (error) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // ignore
    }
    throw error;
  }
}

function makeAssetRecord(filePath, modelUrl, extra = {}) {
  const sizeBytes = fs.statSync(filePath).size;
  const sha256 = sha256File(filePath);
  return {
    ...extra,
    modelUrl,
    sizeBytes,
    sha256,
    version: sha256.slice(0, 12),
  };
}

function pruneOrphans(ids) {
  const pruneDir = (dir, valid, match) => {
    if (!fs.existsSync(dir)) return;
    for (const name of fs.readdirSync(dir)) {
      if (valid.has(name)) continue;
      const full = path.join(dir, name);
      if (match && !match(full, name)) continue;
      fs.rmSync(full, { recursive: true, force: true });
      log(`removed orphan: ${relPath(full)}`);
    }
  };
  const isDir = (p) => fs.statSync(p).isDirectory();
  pruneDir(path.join(DIST_DIR, 'vehicles'), new Set(ids.vehicles), isDir);
  pruneDir(path.join(DIST_DIR, 'tracks'), new Set(ids.tracks), isDir);
  pruneDir(
    path.join(DIST_DIR, 'props'),
    new Set(ids.props.map((id) => `${id}.glb`)),
    (_p, name) => name.endsWith('.glb'),
  );
}

function sortById(list) {
  return list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

async function main() {
  const { force, repack, hero4k } = parseArgs(process.argv.slice(2));
  ensureDir(DIST_DIR);
  ensureDir(RAW_VEHICLES_DIR);
  ensureDir(RAW_TRACKS_DIR);
  ensureDir(RAW_PROPS_DIR);

  const vehicleBlends = listBlends(VEHICLES_DIR);
  const trackBlends = listBlends(TRACKS_DIR);
  const propBlends = listBlends(PROPS_DIR);
  const totalSources = vehicleBlends.length + trackBlends.length + propBlends.length;

  const catalog = {
    schemaVersion: 1,
    profile: 'ultra',
    generatedAt: new Date().toISOString(),
    textures: {},
    vehicles: [],
    tracks: [],
    props: { items: [], hats: [], decor: [] },
  };

  if (totalSources === 0) {
    log(`no .blend files found under ${relPath(HD_SOURCE_DIR)} — writing empty catalog-hd.json`);
    writeJson(path.join(DIST_DIR, 'catalog-hd.json'), catalog);
    return;
  }

  const toktx = resolveToktx();
  if (!repack) resolveBlender();
  log(`toktx: ${toktx}`);
  log(`Blender: ${BLENDER}`);
  log(
    `mode: ${force ? 'force' : repack ? 'repack' : 'incremental'} | hero-4k: [${[...hero4k].join(', ')}]`,
  );

  const sharedManifest = buildSharedTextureLibrary(toktx, { force });
  catalog.textures = sharedManifest;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cycle-hd-ktx2-'));
  try {
    const toolsFp = toolingFingerprint();
    const cache = loadCache(CACHE_PATH);
    await MeshoptEncoder.ready;
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({
        'meshopt.encoder': MeshoptEncoder,
        'meshopt.decoder': MeshoptDecoder,
      });

    const ids = { vehicles: [], tracks: [], props: [] };
    const shouldRepack = force || repack;

    for (const blendPath of vehicleBlends) {
      const id = path.basename(blendPath, '.blend');
      ids.vehicles.push(id);
      const relBlend = relPath(blendPath);
      const blendStat = fileFingerprint(blendPath);
      const rawDir = path.join(RAW_VEHICLES_DIR, id);
      const rawGlb = path.join(rawDir, 'vehicle.glb');
      const rawManifest = path.join(rawDir, 'vehicle_manifest.json');
      let exported = false;
      const hasRaw = fs.existsSync(rawGlb) && fs.existsSync(rawManifest);
      if (force || (!repack && !isExportUpToDate(cache, relBlend, blendStat, toolsFp, [rawGlb, rawManifest])) || (repack && !hasRaw)) {
        resolveBlender();
        log(`export HD vehicle ${id} ...`);
        runBlenderExport('export_vehicle.py', blendPath, [
          '--id',
          id,
          '--out',
          rawDir,
          '--profile',
          'ultra',
        ]);
        stampCacheEntry(cache, relBlend, blendStat, toolsFp);
        exported = true;
      } else {
        log(`up-to-date: ${relBlend}`);
      }
      const targetGlb = path.join(DIST_DIR, 'vehicles', id, 'vehicle.glb');
      const targetManifest = path.join(DIST_DIR, 'vehicles', id, 'manifest.json');
      if (
        shouldRepack ||
        exported ||
        !fs.existsSync(targetGlb) ||
        fs.statSync(rawGlb).mtimeMs > fs.statSync(targetGlb).mtimeMs
      ) {
        const info = await processGlb(toktx, io, rawGlb, targetGlb, sharedManifest, tmpDir, {
          kind: 'vehicle',
          id,
          joinStatic: false,
          maxTextureSize: 2048,
        });
        log(
          `pack HD vehicle ${id}: ${formatBytes(info.sizeBytes)} ` +
            `(prims=${info.primitives}, stripped=${info.strippedSlots}, embedded=${info.embeddedImgs})`,
        );
      }
      copyIfChanged(rawManifest, targetManifest);
      const manifest = readJson(rawManifest);
      catalog.vehicles.push(
        makeAssetRecord(targetGlb, `/assets-hd/vehicles/${id}/vehicle.glb`, {
          id,
          displayName: manifest.displayName ?? id,
          manifestUrl: `/assets-hd/vehicles/${id}/manifest.json`,
          triangles: manifest.stats?.triangles ?? 0,
        }),
      );
    }

    for (const blendPath of trackBlends) {
      const id = path.basename(blendPath, '.blend');
      ids.tracks.push(id);
      const relBlend = relPath(blendPath);
      const blendStat = fileFingerprint(blendPath);
      const rawDir = path.join(RAW_TRACKS_DIR, id);
      const rawGlb = path.join(rawDir, 'track.glb');
      const rawMeta = path.join(rawDir, 'track_meta.json');
      let exported = false;
      const hasRaw = fs.existsSync(rawGlb) && fs.existsSync(rawMeta);
      if (force || (!repack && !isExportUpToDate(cache, relBlend, blendStat, toolsFp, [rawGlb, rawMeta])) || (repack && !hasRaw)) {
        resolveBlender();
        log(`export HD track ${id} ...`);
        runBlenderExport('export_track.py', blendPath, [
          '--id',
          id,
          '--step',
          '2.0',
          '--out',
          rawDir,
          '--profile',
          'ultra',
        ]);
        stampCacheEntry(cache, relBlend, blendStat, toolsFp);
        exported = true;
      } else {
        log(`up-to-date: ${relBlend}`);
      }
      const targetGlb = path.join(DIST_DIR, 'tracks', id, 'track.glb');
      const targetMeta = path.join(DIST_DIR, 'tracks', id, 'meta.json');
      if (
        shouldRepack ||
        exported ||
        !fs.existsSync(targetGlb) ||
        fs.statSync(rawGlb).mtimeMs > fs.statSync(targetGlb).mtimeMs
      ) {
        const info = await processGlb(toktx, io, rawGlb, targetGlb, sharedManifest, tmpDir, {
          kind: 'track',
          id,
          joinStatic: true,
          maxTextureSize: 4096,
        });
        log(
          `pack HD track ${id}: ${formatBytes(info.sizeBytes)} ` +
            `(prims=${info.primitives}, stripped=${info.strippedSlots}, embedded=${info.embeddedImgs})`,
        );
      }
      copyIfChanged(rawMeta, targetMeta);
      const meta = readJson(rawMeta);
      catalog.tracks.push(
        makeAssetRecord(targetGlb, `/assets-hd/tracks/${id}/track.glb`, {
          id,
          displayName: meta.displayName ?? id,
          metaUrl: `/assets-hd/tracks/${id}/meta.json`,
          totalLength: meta.totalLength,
          defaultLaps: meta.defaultLaps,
          skyPreset: meta.skyPreset,
        }),
      );
    }

    for (const blendPath of propBlends) {
      const id = path.basename(blendPath, '.blend');
      ids.props.push(id);
      const relBlend = relPath(blendPath);
      const blendStat = fileFingerprint(blendPath);
      const rawGlb = path.join(RAW_PROPS_DIR, `${id}.glb`);
      let exported = false;
      const hasRaw = fs.existsSync(rawGlb);
      if (force || (!repack && !isExportUpToDate(cache, relBlend, blendStat, toolsFp, [rawGlb])) || (repack && !hasRaw)) {
        resolveBlender();
        log(`export HD prop ${id} ...`);
        runBlenderExport('export_prop.py', blendPath, [
          '--id',
          id,
          '--out',
          RAW_PROPS_DIR,
          '--profile',
          'ultra',
        ]);
        stampCacheEntry(cache, relBlend, blendStat, toolsFp);
        exported = true;
      } else {
        log(`up-to-date: ${relBlend}`);
      }
      const targetGlb = path.join(DIST_DIR, 'props', `${id}.glb`);
      const maxTextureSize = hero4k.has(id) ? 4096 : 2048;
      if (
        shouldRepack ||
        exported ||
        !fs.existsSync(targetGlb) ||
        fs.statSync(rawGlb).mtimeMs > fs.statSync(targetGlb).mtimeMs
      ) {
        const info = await processGlb(toktx, io, rawGlb, targetGlb, sharedManifest, tmpDir, {
          kind: 'prop',
          id,
          joinStatic: false,
          maxTextureSize,
        });
        log(
          `pack HD prop ${id} (${maxTextureSize}px): ${formatBytes(info.sizeBytes)} ` +
            `(prims=${info.primitives}, stripped=${info.strippedSlots}, embedded=${info.embeddedImgs})`,
        );
      }
      const record = makeAssetRecord(targetGlb, `/assets-hd/props/${id}.glb`, { id });
      if (id.startsWith('item_')) catalog.props.items.push(record);
      else if (id.startsWith('hat_')) catalog.props.hats.push(record);
      else catalog.props.decor.push(record);
    }

    sortById(catalog.vehicles);
    sortById(catalog.tracks);
    sortById(catalog.props.items);
    sortById(catalog.props.hats);
    sortById(catalog.props.decor);

    pruneOrphans(ids);
    const catalogPath = path.join(DIST_DIR, 'catalog-hd.json');
    writeJson(catalogPath, catalog);
    log(
      `wrote ${relPath(catalogPath)} (textures=${Object.keys(catalog.textures).length}, ` +
        `vehicles=${catalog.vehicles.length}, tracks=${catalog.tracks.length}, ` +
        `items=${catalog.props.items.length}, hats=${catalog.props.hats.length}, decor=${catalog.props.decor.length})`,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[assets-hd] ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
