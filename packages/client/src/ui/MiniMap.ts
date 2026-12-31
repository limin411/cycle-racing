/**
 * Lightweight Canvas-2D minimap overlay (06-phase2 §5 T2.6).
 * Zero WebGL draw calls; projects the closed track samples and racer dots.
 */
import {
  getTrackMeta,
  sampleTrack,
  type TrackMeta,
} from '@cycle-racing/shared';

export interface MiniMapRacer {
  id: string;
  s: number;
  d: number;
  color?: string;
  isLocal?: boolean;
  isAi?: boolean;
  finished?: boolean;
}

export interface MiniMapPoint {
  x: number;
  y: number;
}

export interface MiniMapProjection {
  points: MiniMapPoint[];
  project(s: number, d: number): MiniMapPoint;
  width: number;
  height: number;
}

/** Build a fit-to-box orthographic projection of the track centreline + lateral offset. */
export function buildMiniMapProjection(
  meta: TrackMeta,
  width: number,
  height: number,
  padding = 12,
): MiniMapProjection {
  const samples = meta.samples.length > 0 ? meta.samples : [];
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const sample of samples) {
    const x = sample.pos[0];
    const z = sample.pos[2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minZ)) {
    minX = -1;
    maxX = 1;
    minZ = -1;
    maxZ = 1;
  }
  const spanX = Math.max(1e-3, maxX - minX);
  const spanZ = Math.max(1e-3, maxZ - minZ);
  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);
  const scale = Math.min(usableW / spanX, usableH / spanZ);
  const offsetX = padding + (usableW - spanX * scale) / 2;
  const offsetY = padding + (usableH - spanZ * scale) / 2;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const mapX = (x: number) => padding + usableW / 2 + (x - centerX) * scale;
  const mapY = (z: number) => padding + usableH / 2 + (z - centerZ) * scale;
  void offsetX;
  void offsetY;

  const project = (s: number, d: number): MiniMapPoint => {
    if (!meta.samples.length) return { x: width / 2 + d, y: height / 2 };
    const sample = sampleTrack(meta, s);
    const x = sample.pos[0] + sample.right[0] * d;
    const z = sample.pos[2] + sample.right[2] * d;
    return { x: mapX(x), y: mapY(z) };
  };

  const points = samples.map((sample) => ({
    x: mapX(sample.pos[0]),
    y: mapY(sample.pos[2]),
  }));
  return { points, project, width, height };
}

export class MiniMap {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private meta: TrackMeta | null = null;
  private trackId: string | null = null;
  private racers: MiniMapRacer[] = [];
  private projection: MiniMapProjection | null = null;
  private width = 120;
  private height = 120;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    try {
      this.ctx = canvas.getContext('2d');
    } catch {
      this.ctx = null;
    }
  }

  setTrack(trackId: string): void {
    if (trackId === this.trackId && this.meta) return;
    try {
      this.meta = getTrackMeta(trackId);
      this.trackId = trackId;
      this.rebuildProjection();
    } catch {
      /* unknown track: keep previous minimap or blank */
    }
  }

  setRacers(racers: MiniMapRacer[]): void {
    this.racers = racers;
  }

  resize(cssWidth?: number, cssHeight?: number): void {
    const rect = this.canvas.getBoundingClientRect?.();
    const width = Math.max(40, Math.round(cssWidth ?? rect?.width ?? 120));
    const height = Math.max(40, Math.round(cssHeight ?? rect?.height ?? 120));
    const dpr = Math.min(2, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
    const pixelW = Math.round(width * dpr);
    const pixelH = Math.round(height * dpr);
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }
    if (this.width !== width || this.height !== height) {
      this.width = width;
      this.height = height;
      this.rebuildProjection();
    }
  }

  render(): void {
    if (this.disposed || !this.ctx) return;
    const ctx = this.ctx;
    this.resize();
    const dpr = this.canvas.width / Math.max(1, this.width);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (!this.meta || !this.projection) return;
    const points = this.projection.points;
    if (points.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // Start/finish marker at s = 0.
    const start = this.projection.project(0, 0);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(start.x - 2, start.y - 2, 4, 4);

    // Draw AI / remote racers first, local racer last for visibility.
    const ordered = [...this.racers].sort((a, b) => Number(Boolean(a.isLocal)) - Number(Boolean(b.isLocal)));
    for (const racer of ordered) {
      const pt = this.projection.project(racer.s, racer.d);
      const radius = racer.isLocal ? 4.2 : racer.isAi ? 2.6 : 3.2;
      if (racer.isLocal) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius + 2.4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius + 1.2, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = racer.color || '#f87171';
      ctx.fill();
      if (racer.finished) {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  }

  private rebuildProjection(): void {
    if (!this.meta) {
      this.projection = null;
      return;
    }
    this.projection = buildMiniMapProjection(this.meta, this.width, this.height, 10);
  }

  dispose(): void {
    this.disposed = true;
    this.meta = null;
    this.projection = null;
    this.racers = [];
  }
}
