/**
 * Off-main-thread AudioWorklet + HRTF 3D Spatial Audio engine for Cycle Racing v2.
 * Zero external copyrighted audio files — loads `/audio/synth-worklet.js` and
 * binds an HRTF `AudioListener` to the chase camera so passing racers & item
 * cues pan accurately in 3D space.
 */
export interface SpatialCueOptions {
  x: number;
  y: number;
  z: number;
  freq: number;
  endFreq?: number;
  durationSec?: number;
  gain?: number;
  wave?: OscillatorType;
}

export class WorkletAudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private active = false;
  private volume = 0.7;
  private enabled = true;

  async init(existingCtx?: AudioContext | null): Promise<void> {
    if (this.active) return;
    if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return;
    try {
      this.ctx = existingCtx ?? new AudioContext();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? this.volume : 0;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85;
      this.sfxGain.connect(this.masterGain);

      if (this.ctx.audioWorklet) {
        await this.ctx.audioWorklet.addModule('/audio/synth-worklet.js');
        this.workletNode = new AudioWorkletNode(this.ctx, 'cycle-synth-processor', {
          outputChannelCount: [2],
        });
        this.workletNode.connect(this.sfxGain);
      }
      this.active = true;
    } catch (err) {
      console.warn('[WorkletAudioEngine] AudioWorklet unavailable, continuing silently:', err);
    }
  }

  getContext(): AudioContext | null {
    return this.ctx;
  }

  resume(): void {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted') {
      void this.ctx.resume().catch(() => undefined);
    }
  }

  setVolume(vol: number, enabled: boolean): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? this.volume : 0, this.ctx.currentTime, 0.03);
    }
  }

  updateEngine(speedNorm: number, boosting: boolean, drafting: boolean): void {
    if (!this.workletNode || !this.ctx) return;
    const t = this.ctx.currentTime;
    const params = this.workletNode.parameters as unknown as Map<string, AudioParam>;
    params.get('speedNorm')?.setTargetAtTime(Math.max(0, Math.min(2, speedNorm)), t, 0.04);
    params.get('boosting')?.setTargetAtTime(boosting ? 1 : 0, t, 0.04);
    params.get('drafting')?.setTargetAtTime(drafting ? 1 : 0, t, 0.05);
    params.get('gain')?.setTargetAtTime(this.enabled ? 0.3 : 0, t, 0.04);
  }

  updateListener(pos: { x: number; y: number; z: number }, fwd: { x: number; y: number; z: number }): void {
    if (!this.ctx) return;
    const listener = this.ctx.listener;
    if (listener.positionX) {
      listener.positionX.value = pos.x;
      listener.positionY.value = pos.y;
      listener.positionZ.value = pos.z;
      listener.forwardX.value = fwd.x;
      listener.forwardY.value = fwd.y;
      listener.forwardZ.value = fwd.z;
      listener.upX.value = 0;
      listener.upY.value = 1;
      listener.upZ.value = 0;
    }
  }

  playTone(freq: number, endFreq = freq, dur = 0.14, amp = 0.2, wave: OscillatorType = 'triangle'): void {
    if (!this.enabled) return;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'tone', freq, endFreq, dur, amp, wave });
    }
  }

  playSpatialCue(opts: SpatialCueOptions): void {
    if (!this.enabled || !this.ctx || !this.sfxGain) return;
    try {
      const now = this.ctx.currentTime;
      const dur = opts.durationSec ?? 0.22;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 6;
      panner.maxDistance = 120;
      panner.rolloffFactor = 1.2;
      panner.positionX.value = opts.x;
      panner.positionY.value = opts.y;
      panner.positionZ.value = opts.z;

      osc.type = opts.wave ?? 'sawtooth';
      osc.frequency.setValueAtTime(opts.freq, now);
      if (opts.endFreq && opts.endFreq !== opts.freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), now + dur);
      }

      const amp = Math.min(0.4, opts.gain ?? 0.22);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(gain);
      gain.connect(panner);
      panner.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch {
      /* ignore Web Audio restrictions */
    }
  }

  dispose(): void {
    this.workletNode?.disconnect();
    this.sfxGain?.disconnect();
    this.masterGain?.disconnect();
    this.workletNode = null;
    this.active = false;
  }
}
