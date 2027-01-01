/**
 * Lightweight camera-anchored atmospheric particle systems:
 *   * `neon_night` -> crisp falling rain streaks
 *   * `sunny_day`  -> gentle floating sunlit coastal sparkles / sea-breeze motes
 */

import * as THREE from 'three';

export class WeatherVfx {
  readonly group: THREE.Group;
  private rainLines: THREE.LineSegments | null = null;
  private rainPositions: Float32Array | null = null;
  private rainVelocities: Float32Array | null = null;
  private motes: THREE.Points | null = null;
  private mode: 'rain' | 'sunny' | 'snow' | 'leaves' | 'sand' | 'candy' | 'none' = 'none';

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'WeatherVfx';
    this.group.frustumCulled = false;
  }

  setPreset(preset: string, enabled: boolean): void {
    const next: 'rain' | 'sunny' | 'snow' | 'leaves' | 'sand' | 'candy' | 'none' = !enabled
      ? 'none'
      : preset === 'neon_night'
        ? 'rain'
        : preset === 'snow_dusk'
          ? 'snow'
          : preset === 'forest_morning'
            ? 'leaves'
            : preset === 'desert_noon'
              ? 'sand'
              : preset === 'sky_candy'
                ? 'candy'
                : 'sunny';
    if (next === this.mode) return;
    this.mode = next;
    if (this.rainLines) this.rainLines.visible = next === 'rain';
    const isPoints = next !== 'none' && next !== 'rain';
    if (this.motes) {
      this.motes.visible = isPoints;
      if (isPoints) {
        const mat = this.motes.material as THREE.PointsMaterial;
        const colorMap = {
          sunny: 0xfff8d6,
          snow: 0xf8fbff,
          leaves: 0x9be564,
          sand: 0xffd08a,
          candy: 0xff9ad5,
        };
        mat.color.setHex(colorMap[next]);
        mat.size = next === 'snow' ? 0.22 : next === 'leaves' ? 0.24 : 0.16;
        mat.opacity = next === 'snow' ? 0.85 : 0.62;
      }
    }
    if (next === 'rain' && !this.rainLines) this.buildRain();
    if (isPoints && !this.motes) this.buildMotes();
  }

  private buildRain(): void {
    const count = 420;
    const pos = new Float32Array(count * 6);
    const vel = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 38;
      const y = Math.random() * 22;
      const z = (Math.random() - 0.5) * 38;
      const len = 0.7 + Math.random() * 0.65;
      vel[i] = 24 + Math.random() * 10;
      const idx = i * 6;
      pos[idx] = x;
      pos[idx + 1] = y;
      pos[idx + 2] = z;
      pos[idx + 3] = x - 0.14;
      pos[idx + 4] = y - len;
      pos[idx + 5] = z + 0.08;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xa5e8ff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    this.rainPositions = pos;
    this.rainVelocities = vel;
    this.rainLines = lines;
    this.group.add(lines);
  }

  private buildMotes(): void {
    const count = 120;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 36;
      pos[i * 3 + 1] = 0.8 + Math.random() * 12;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 36;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfff8d6,
      size: 0.14,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.motes = pts;
    this.group.add(pts);
  }

  update(dt: number, anchor: THREE.Vector3): void {
    if (this.mode === 'none') return;
    this.group.position.copy(anchor);
    if (this.mode === 'rain' && this.rainLines && this.rainPositions && this.rainVelocities) {
      const pos = this.rainPositions;
      const vel = this.rainVelocities;
      const count = vel.length;
      for (let i = 0; i < count; i++) {
        const idx = i * 6;
        const drop = vel[i] * dt;
        pos[idx + 1] -= drop;
        pos[idx + 4] -= drop;
        if (pos[idx + 1] < -2) {
          const x = (Math.random() - 0.5) * 38;
          const y = 16 + Math.random() * 8;
          const z = (Math.random() - 0.5) * 38;
          const len = 0.7 + Math.random() * 0.65;
          pos[idx] = x;
          pos[idx + 1] = y;
          pos[idx + 2] = z;
          pos[idx + 3] = x - 0.14;
          pos[idx + 4] = y - len;
          pos[idx + 5] = z + 0.08;
        }
      }
      (this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    } else if (this.mode !== 'rain' && this.motes) {
      const attr = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const falling = this.mode === 'snow' || this.mode === 'leaves';
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += (this.mode === 'sand' ? 4.2 : Math.sin(arr[i + 1] * 0.7 + i) * 0.45) * dt;
        arr[i + 1] += (falling ? -2.2 : 0.28) * dt;
        if (arr[i] > 18) arr[i] = -18;
        if (falling && arr[i + 1] < -1.0) arr[i + 1] = 14.0;
        else if (!falling && arr[i + 1] > 14) arr[i + 1] = 0.6;
      }
      attr.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.rainLines) {
      this.rainLines.geometry.dispose();
      (this.rainLines.material as THREE.Material).dispose();
      this.rainLines = null;
    }
    if (this.motes) {
      this.motes.geometry.dispose();
      (this.motes.material as THREE.Material).dispose();
      this.motes = null;
    }
  }
}
