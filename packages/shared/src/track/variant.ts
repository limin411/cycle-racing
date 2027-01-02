/**
 * Track layout variants (normal / mirror / reverse) — v1.2.
 *
 * Pure mathematical transform of TrackMeta so server physics and client
 * rendering/prediction stay 100% aligned with zero extra baked track GLBs.
 */
import { wrapArcLength, type TrackMeta, type TrackSample, type TrackTrigger, type Vec3, type Vec4 } from './spline.js';

export type LayoutVariant = 'normal' | 'mirror' | 'reverse';
export const LAYOUT_VARIANTS: readonly LayoutVariant[] = ['normal', 'mirror', 'reverse'];
export const DEFAULT_LAYOUT_VARIANT: LayoutVariant = 'normal';

export function isLayoutVariant(value: unknown): value is LayoutVariant {
  return value === 'normal' || value === 'mirror' || value === 'reverse';
}

function mirrorVec3X(v: Vec3): Vec3 {
  return [-v[0], v[1], v[2]];
}

function mirrorQuatX(q: Vec4): Vec4 {
  // Reflecting across the YZ plane (x -> -x) mirrors a rotation quaternion via (-x, y, z, -w).
  return [-q[0], q[1], q[2], -q[3]];
}

function negateVec3(v: Vec3): Vec3 {
  return [-v[0], -v[1], -v[2]];
}

/**
 * Return a deterministically transformed copy of `meta` for the requested variant.
 * For `'normal'`, returns `meta` unchanged.
 */
export function transformTrackMetaForVariant(
  meta: TrackMeta,
  variant: LayoutVariant | undefined,
): TrackMeta {
  const v: LayoutVariant = variant && isLayoutVariant(variant) ? variant : 'normal';
  if (v === 'normal') return meta;

  const total = meta.totalLength;
  if (!(total > 0) || meta.samples.length === 0) return meta;

  if (v === 'mirror') {
    // Flip world X -> -X, lateral offset d -> -d, curvature -> -curvature, bank -> -bank.
    const samples: TrackSample[] = meta.samples.map((s) => ({
      ...s,
      pos: mirrorVec3X(s.pos),
      tangent: mirrorVec3X(s.tangent),
      // R = T x U under x-reflection points opposite to mirrored R, keeping +d = rider's right.
      right: negateVec3(mirrorVec3X(s.right)),
      up: mirrorVec3X(s.up),
      bank: -s.bank,
      curvature: -s.curvature,
    }));
    const triggers: TrackTrigger[] = meta.triggers.map((t) => ({
      ...t,
      d: -t.d,
      ...(t.force !== undefined ? { force: -t.force } : {}),
    }));
    const instances: TrackMeta['instances'] = {};
    for (const [key, list] of Object.entries(meta.instances ?? {})) {
      instances[key] = list.map((inst) => ({
        ...inst,
        pos: mirrorVec3X(inst.pos),
        quat: mirrorQuatX(inst.quat),
        ...(inst.anim && inst.anim.offset !== undefined
          ? { anim: { ...inst.anim, offset: -inst.anim.offset } }
          : {}),
      }));
    }
    return {
      ...meta,
      samples,
      triggers,
      instances,
    };
  }

  // 'reverse': walk the same 3D loop backwards starting at s = 0 while keeping uniform sample indices.
  const count = meta.samples.length;
  const step = meta.sampleStep > 0 ? meta.sampleStep : total / count;
  const reversedSamples: TrackSample[] = [];
  for (let i = 0; i < count; i++) {
    const src = meta.samples[(count - i) % count];
    reversedSamples.push({
      ...src,
      s: i * step,
      tangent: negateVec3(src.tangent),
      right: negateVec3(src.right),
      slope: -src.slope,
      bank: -src.bank,
      curvature: -src.curvature,
    });
  }

  const maxCpOrder = meta.triggers
    .filter((t) => t.type === 'CHECKPOINT')
    .reduce((acc, t) => Math.max(acc, t.order ?? 0), 0);

  const triggers: TrackTrigger[] = meta.triggers.map((t) => {
    // Trigger `s` is the centre of the arc zone (see spline.ts isInsideArcZone), so reverse mirrors around 0/T.
    const nextS = t.s === 0 ? 0 : wrapArcLength(total - t.s, total);
    const next: TrackTrigger = {
      ...t,
      s: nextS,
      d: -t.d,
      ...(t.force !== undefined ? { force: -t.force } : {}),
    };
    if (t.type === 'CHECKPOINT' && maxCpOrder > 0 && t.order !== undefined) {
      next.order = maxCpOrder + 1 - t.order;
    }
    return next;
  });

  const instances: TrackMeta['instances'] = {};
  for (const [key, list] of Object.entries(meta.instances ?? {})) {
    instances[key] = list.map((inst) => ({
      ...inst,
      ...(inst.anim && inst.anim.kind === 'drive'
        ? {
            anim: {
              ...inst.anim,
              dir: -(inst.anim.dir ?? 1),
              offset: inst.anim.offset !== undefined ? -inst.anim.offset : undefined,
              phase:
                inst.anim.phase !== undefined
                  ? wrapArcLength(total - inst.anim.phase, total)
                  : undefined,
            },
          }
        : {}),
    }));
  }

  return {
    ...meta,
    samples: reversedSamples,
    triggers,
    instances,
  };
}
