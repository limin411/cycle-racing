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
  private mode: 'rain' | 'sunny' | 'none' = 'none';

  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'WeatherVfx';
    this.group.frustumCulled = false;
  }

  setPreset(preset: 'sunny_day' | 'neon_night', enabled: boolean): void {
    const next: 'rain' | 'sunny' | 'none' = !enabled
      ? 'none'
      : preset === 'neon_night'
        ? 'rain'
        : 'sunny';
    if (next === this.mode) return;
    this.mode = next;
    if (this.rainLines) this.rainLines.visible = next === 'rain';
    if (this.motes) this.motes.visible = next === 'sunny';
    if (next === 'rain' && !this.rainLines) this.buildRain();
    if (next === 'sunny' && !this.motes) this.buildMotes();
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
    } else if (this.mode === 'sunny' && this.motes) {
      const attr = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += Math.sin(arr[i + 1] * 0.7 + i) * 0.35 * dt;
        arr[i + 1] += 0.28 * dt;
        if (arr[i + 1] > 14) arr[i + 1] = 0.6;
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
