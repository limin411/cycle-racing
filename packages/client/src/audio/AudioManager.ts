/**
 * Fully procedural Web Audio sound system (06-phase2 §5 T2.5).
 *
 * Zero audio files / external assets: every cue is synthesised with oscillators,
 * filtered noise buffers and gain envelopes. The AudioContext is supplied by
 * InputManager and only resumed from a user-gesture callback.
 */

export type SoundName =
  | 'boost_start'
  | 'boost_stall'
  | 'boost_pad'
  | 'boost_sprint'
  | 'lap_complete'
  | 'finish'
  | 'countdown_3'
  | 'countdown_2'
  | 'countdown_1'
  | 'countdown_go'
  | 'item_pickup'
  | 'item_roll_start'
  | 'item_roll_ready'
  | 'use_energy_drink'
  | 'use_banana_peel'
  | 'use_traffic_cone'
  | 'use_crosswind_gust'
  | 'use_aero_shield'
  | 'use_slipstream_magnet'
  | 'use_peloton_bell'
  | 'use_decoy_box'
  | 'use_triple_drink'
  | 'use_mud_slick'
  | 'leader_warning'
  | 'item_hit'
  | 'shield_break'
  | 'item_expire'
  | 'ui_ready'
  | 'ui_start'
  | 'ui_click'
  | 'bell'
  | 'emote'
  | 'cheer'
  | 'air_trick'
  | 'perfect_landing'
  | 'landing'
  | 'new_record'
  | 'cup_win'
  | 'use_hyper_bazooka'
  | 'bazooka_lock'
  | 'explosion'
  | 'use_funnel_barrage'
  | 'funnel_shot'
  | 'use_ifield_shield'
  | 'ifield_reflect'
  | 'use_emp_pulse'
  | 'use_trans_am'
  | 'use_space_mine'
  | 'use_gravity_well'
  | 'use_stealth_mirage'
  | 'stealth_break_lock'
  | 'emp_blocked';

export interface EngineState {
  speed: number;
  boosting: boolean;
  drafting: boolean;
  spinning: boolean;
  active: boolean;
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.7;
  return Math.min(1, Math.max(0, value));
}

function ignoreRejection(result: Promise<void> | undefined): void {
  if (result && typeof result.catch === 'function') {
    void result.catch(() => undefined);
  }
}

/** Map protocol events to a sound cue (pure helper for tests). */
export function soundForGameEvent(
  kind: string,
  payload: Record<string, unknown>,
  localPlayerId?: string | null,
): SoundName | null {
  const playerId = typeof payload.playerId === 'string' ? payload.playerId : null;
  const victimId = typeof payload.victimId === 'string' ? payload.victimId : null;
  const local = localPlayerId ?? null;
  const relevantToLocal =
    local === null ||
    playerId === local ||
    victimId === local ||
    (local !== null && payload.attackerId === local);
  switch (kind) {
    case 'boost_start':
      return relevantToLocal ? 'boost_start' : null;
    case 'boost_stall':
      return relevantToLocal ? 'boost_stall' : null;
    case 'boost_pad':
      return relevantToLocal ? 'boost_pad' : null;
    case 'lap_complete':
      return relevantToLocal ? 'lap_complete' : null;
    case 'finish':
      return relevantToLocal ? 'finish' : null;
    case 'item_pickup':
      return relevantToLocal ? 'item_pickup' : null;
    case 'item_roll_start':
      return relevantToLocal ? 'item_roll_start' : null;
    case 'item_roll_ready':
      return relevantToLocal ? 'item_roll_ready' : null;
    case 'shield_break':
      return relevantToLocal ? 'shield_break' : null;
    case 'item_use': {
      if (!relevantToLocal) return null;
      const itemId = typeof payload.itemId === 'string' ? payload.itemId : '';
      const map: Record<string, SoundName> = {
        energy_drink: 'use_energy_drink',
        banana_peel: 'use_banana_peel',
        traffic_cone: 'use_traffic_cone',
        crosswind_gust: 'use_crosswind_gust',
        aero_shield: 'use_aero_shield',
        slipstream_magnet: 'use_slipstream_magnet',
        peloton_bell: 'use_peloton_bell',
        decoy_box: 'use_decoy_box',
        triple_drink: 'use_triple_drink',
        mud_slick: 'use_mud_slick',
        hyper_bazooka: 'use_hyper_bazooka',
        funnel_barrage: 'use_funnel_barrage',
        ifield_shield: 'use_ifield_shield',
        emp_pulse: 'use_emp_pulse',
        trans_am: 'use_trans_am',
        space_mine: 'use_space_mine',
        gravity_well: 'use_gravity_well',
        stealth_mirage: 'use_stealth_mirage',
      };
      return map[itemId] ?? 'ui_click';
    }
    case 'bazooka_lock':
      return payload.targetId === local || local === null ? 'bazooka_lock' : null;
    case 'explosion':
      return 'explosion';
    case 'funnel_shot':
      return relevantToLocal || payload.targetId === local ? 'funnel_shot' : null;
    case 'ifield_reflect':
      return relevantToLocal ? 'ifield_reflect' : null;
    case 'emp_pulse':
      return 'use_emp_pulse';
    case 'stealth_break_lock':
      return relevantToLocal ? 'stealth_break_lock' : null;
    case 'emp_blocked':
      return relevantToLocal ? 'emp_blocked' : null;
    case 'leader_warning':
      return payload.targetId === local || local === null ? 'leader_warning' : null;
    case 'item_hit':
      if (!relevantToLocal) return null;
      return payload.blocked === true ? 'shield_break' : 'item_hit';
    case 'item_expire': {
      const ownerId = typeof payload.ownerId === 'string' ? payload.ownerId : null;
      const relevant = relevantToLocal || (local !== null && ownerId === local) || local === null;
      return relevant ? 'item_expire' : null;
    }
    case 'emote':
      return payload.bell === true ? 'bell' : 'emote';
    case 'cheer':
      return 'cheer';
    case 'air_trick':
      return relevantToLocal ? 'air_trick' : null;
    case 'perfect_landing':
      return relevantToLocal ? 'perfect_landing' : null;
    case 'new_record':
      return 'new_record';
    case 'cup_complete':
      return 'cup_win';
    default:
      return null;
  }
}

export class AudioManager {
  private readonly getContext: () => AudioContext | null;
  private enabled = true;
  private volume = 0.7;
  private masterGain: GainNode | null = null;
  private engineNodes: {
    osc: OscillatorNode;
    oscGain: GainNode;
    noise: AudioBufferSourceNode;
    noiseFilter: BiquadFilterNode;
    noiseGain: GainNode;
  } | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ratchetTimer = 0;
  private engineActive = false;
  private suspended = false;
  private disposed = false;
  private boostCueActive = false;
  private rouletteTimers: ReturnType<typeof setTimeout>[] = [];

  constructor(getContext: () => AudioContext | null) {
    this.getContext = getContext;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  get volumeLevel(): number {
    return this.volume;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = Boolean(enabled);
    this.applyMasterGain();
  }

  setVolume(volume: number): void {
    this.volume = clampVolume(volume);
    this.applyMasterGain();
  }

  /** Resume the context from a user-gesture callback. */
  unlock(): void {
    if (this.disposed) return;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const state = ctx.state as string;
      if (state === 'suspended' || state === 'interrupted') ignoreRejection(ctx.resume());
    } catch {
      /* blocked or unavailable */
    }
    this.ensureMaster(ctx);
    this.ensureEngine(ctx);
    this.applyMasterGain();
  }

  setSuspended(suspended: boolean): void {
    if (this.disposed) return;
    this.suspended = suspended;
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const state = ctx.state as string;
      if (suspended) ignoreRejection(ctx.suspend());
      else if (state === 'suspended' || state === 'interrupted') ignoreRejection(ctx.resume());
    } catch {
      /* ignore */
    }
  }

  /** Repeated roulette ticks during the 1.2s item roll (timer-based, no per-frame nodes). */
  startRoulette(durationMs = 1200): void {
    this.stopRoulette();
    if (this.disposed || !this.enabled) return;
    const tickMs = 150;
    const ticks = Math.max(1, Math.floor(durationMs / tickMs));
    for (let i = 1; i <= ticks; i++) {
      const timer = setTimeout(() => {
        if (this.disposed || !this.enabled || this.suspended) return;
        this.play('item_roll_start');
      }, i * tickMs);
      this.rouletteTimers.push(timer);
    }
  }

  stopRoulette(): void {
    for (const timer of this.rouletteTimers) clearTimeout(timer);
    this.rouletteTimers = [];
  }

  play(name: SoundName): void {
    if (!this.enabled || this.disposed || this.suspended) return;
    const ctx = this.getContext();
    if (!ctx || ctx.state !== 'running') return;
    this.ensureMaster(ctx);
    try {
      const t = ctx.currentTime;
      switch (name) {
        case 'boost_start':
          this.blip(ctx, 440, 880, 0.28, 'triangle', 0.3, t);
          break;
        case 'boost_stall':
          this.noiseBurst(ctx, 0.22, 0.22, 500, t);
          break;
        case 'boost_pad':
          this.blip(ctx, 520, 1040, 0.2, 'sine', 0.25, t);
          break;
        case 'boost_sprint':
          this.blip(ctx, 220, 520, 0.35, 'sawtooth', 0.16, t);
          break;
        case 'lap_complete':
          this.blip(ctx, 660, 880, 0.16, 'triangle', 0.26, t);
          break;
        case 'finish':
          this.blip(ctx, 523, 1046, 0.45, 'triangle', 0.3, t);
          this.blip(ctx, 784, 1568, 0.5, 'sine', 0.2, t + 0.12);
          break;
        case 'countdown_3':
        case 'countdown_2':
        case 'countdown_1':
          this.blip(ctx, 440, 440, 0.14, 'square', 0.2, t);
          break;
        case 'countdown_go':
          this.blip(ctx, 880, 880, 0.35, 'square', 0.26, t);
          break;
        case 'item_pickup':
          this.blip(ctx, 740, 990, 0.12, 'triangle', 0.22, t);
          break;
        case 'item_roll_start':
          this.blip(ctx, 330, 330, 0.06, 'square', 0.14, t);
          break;
        case 'item_roll_ready':
          this.blip(ctx, 880, 1320, 0.2, 'triangle', 0.26, t);
          break;
        case 'use_energy_drink':
          this.blip(ctx, 300, 1200, 0.35, 'sawtooth', 0.24, t);
          break;
        case 'use_banana_peel':
          this.blip(ctx, 420, 180, 0.22, 'sine', 0.2, t);
          break;
        case 'use_traffic_cone':
          this.noiseBurst(ctx, 0.18, 0.22, 1200, t);
          break;
        case 'use_crosswind_gust':
          this.noiseBurst(ctx, 0.5, 0.2, 700, t);
          break;
        case 'use_aero_shield':
          this.blip(ctx, 660, 990, 0.35, 'sine', 0.2, t);
          break;
        case 'use_slipstream_magnet':
          this.blip(ctx, 200, 700, 0.4, 'sawtooth', 0.18, t);
          break;
        case 'use_peloton_bell':
          this.blip(ctx, 1175, 1760, 0.25, 'triangle', 0.24, t);
          this.blip(ctx, 1568, 2093, 0.28, 'sine', 0.2, t + 0.08);
          break;
        case 'use_decoy_box':
          this.blip(ctx, 560, 260, 0.18, 'square', 0.16, t);
          break;
        case 'use_triple_drink':
          this.blip(ctx, 420, 1080, 0.24, 'sawtooth', 0.2, t);
          break;
        case 'use_mud_slick':
          this.noiseBurst(ctx, 0.26, 0.22, 420, t);
          break;
        case 'leader_warning':
          this.blip(ctx, 880, 620, 0.12, 'square', 0.18, t);
          this.blip(ctx, 880, 620, 0.12, 'square', 0.18, t + 0.16);
          break;
        case 'item_hit':
          this.noiseBurst(ctx, 0.16, 0.3, 300, t);
          break;
        case 'shield_break':
          this.noiseBurst(ctx, 0.25, 0.28, 2400, t);
          break;
        case 'item_expire':
          this.blip(ctx, 420, 160, 0.18, 'triangle', 0.15, t);
          break;
        case 'ui_ready':
        case 'ui_start':
        case 'ui_click':
          this.blip(ctx, 620, 620, 0.08, 'triangle', 0.16, t);
          break;
        case 'bell':
          // Crisp dual-ring classic bicycle bell!
          this.blip(ctx, 2093, 2093, 0.16, 'sine', 0.22, t);
          this.blip(ctx, 2637, 2637, 0.14, 'triangle', 0.14, t);
          this.blip(ctx, 2093, 2093, 0.22, 'sine', 0.22, t + 0.14);
          this.blip(ctx, 2637, 2637, 0.2, 'triangle', 0.14, t + 0.14);
          break;
        case 'emote':
          this.blip(ctx, 680, 920, 0.1, 'sine', 0.16, t);
          break;
        case 'cheer':
          this.blip(ctx, 587, 880, 0.12, 'triangle', 0.14, t);
          this.blip(ctx, 880, 1175, 0.16, 'sine', 0.12, t + 0.08);
          break;
        case 'air_trick':
          this.blip(ctx, 620, 1240, 0.16, 'triangle', 0.22, t);
          break;
        case 'perfect_landing':
          this.blip(ctx, 523, 784, 0.12, 'triangle', 0.24, t);
          this.blip(ctx, 784, 1318, 0.22, 'sine', 0.22, t + 0.08);
          break;
        case 'landing':
          this.blip(ctx, 135, 58, 0.09, 'sine', 0.16, t);
          this.noiseBurst(ctx, 0.06, 0.08, 420, t);
          break;
        case 'new_record':
        case 'cup_win':
          this.blip(ctx, 523, 523, 0.12, 'triangle', 0.24, t);
          this.blip(ctx, 659, 659, 0.12, 'triangle', 0.24, t + 0.11);
          this.blip(ctx, 784, 784, 0.14, 'triangle', 0.24, t + 0.22);
          this.blip(ctx, 1046, 1046, 0.42, 'sine', 0.26, t + 0.34);
          break;
        case 'use_hyper_bazooka':
          this.blip(ctx, 190, 52, 0.30, 'sawtooth', 0.32, t);
          this.noiseBurst(ctx, 0.34, 0.34, 520, t);
          break;
        case 'bazooka_lock':
          this.blip(ctx, 1320, 1760, 0.08, 'square', 0.20, t);
          this.blip(ctx, 1320, 1760, 0.08, 'square', 0.20, t + 0.12);
          this.blip(ctx, 1760, 2093, 0.10, 'square', 0.20, t + 0.24);
          break;
        case 'explosion':
          this.blip(ctx, 118, 32, 0.48, 'sawtooth', 0.36, t);
          this.noiseBurst(ctx, 0.52, 0.40, 260, t);
          this.noiseBurst(ctx, 0.18, 0.24, 1400, t);
          break;
        case 'use_funnel_barrage':
          this.blip(ctx, 480, 960, 0.14, 'triangle', 0.20, t);
          this.blip(ctx, 620, 1280, 0.16, 'sine', 0.18, t + 0.09);
          break;
        case 'funnel_shot':
          this.blip(ctx, 1540, 380, 0.12, 'sawtooth', 0.18, t);
          break;
        case 'use_ifield_shield':
          this.blip(ctx, 320, 640, 0.24, 'sine', 0.22, t);
          this.blip(ctx, 640, 960, 0.26, 'triangle', 0.14, t + 0.04);
          break;
        case 'ifield_reflect':
          this.blip(ctx, 920, 1480, 0.12, 'triangle', 0.26, t);
          this.noiseBurst(ctx, 0.12, 0.20, 2200, t);
          break;
        case 'use_emp_pulse':
          this.blip(ctx, 980, 110, 0.36, 'sawtooth', 0.26, t);
          this.noiseBurst(ctx, 0.28, 0.22, 1800, t);
          break;
        case 'use_trans_am':
          this.blip(ctx, 260, 1180, 0.42, 'sawtooth', 0.24, t);
          this.noiseBurst(ctx, 0.32, 0.18, 1200, t);
          break;
        case 'use_space_mine':
          this.blip(ctx, 740, 520, 0.09, 'square', 0.18, t);
          this.blip(ctx, 980, 740, 0.10, 'square', 0.18, t + 0.11);
          break;
        case 'use_gravity_well':
          this.blip(ctx, 160, 72, 0.45, 'sine', 0.30, t);
          this.blip(ctx, 240, 96, 0.42, 'triangle', 0.18, t);
          break;
        case 'use_stealth_mirage':
          this.blip(ctx, 840, 420, 0.22, 'sine', 0.20, t);
          this.blip(ctx, 1260, 620, 0.22, 'triangle', 0.14, t + 0.05);
          break;
        case 'stealth_break_lock':
          this.blip(ctx, 1120, 560, 0.09, 'triangle', 0.18, t);
          this.blip(ctx, 740, 380, 0.12, 'triangle', 0.18, t + 0.10);
          break;
        case 'emp_blocked':
          this.blip(ctx, 180, 140, 0.09, 'square', 0.18, t);
          this.blip(ctx, 160, 120, 0.09, 'square', 0.16, t + 0.11);
          break;
        default:
          break;
      }
    } catch {
      /* audio must never break gameplay */
    }
  }

  /** Per-frame engine/wind/ratchet update (nodes are created once, not per frame). */
  updateEngine(state: EngineState, dt: number): void {
    const ctx = this.getContext();
    if (!ctx || ctx.state !== 'running' || this.disposed || this.suspended) {
      this.engineActive = false;
      return;
    }
    this.ensureEngine(ctx);
    const nodes = this.engineNodes;
    if (!nodes) return;
    const active = this.enabled && state.active;
    this.engineActive = active;
    const boostCue = active && state.boosting;
    if (boostCue && !this.boostCueActive) this.play('boost_sprint');
    this.boostCueActive = boostCue;
    const speedNorm = Math.min(1, Math.max(0, state.speed / 24));
    const t = ctx.currentTime;
    try {
      const targetOscGain = active ? 0.02 + speedNorm * 0.05 + (state.boosting ? 0.03 : 0) : 0;
      nodes.oscGain.gain.setTargetAtTime(targetOscGain, t, 0.08);
      nodes.osc.frequency.setTargetAtTime(55 + speedNorm * 80 + (state.boosting ? 35 : 0), t, 0.08);
      const targetNoiseGain = active
        ? 0.015 + speedNorm * (0.05 + (state.drafting ? 0.02 : 0))
        : 0;
      nodes.noiseGain.gain.setTargetAtTime(targetNoiseGain, t, 0.1);
      nodes.noiseFilter.frequency.setTargetAtTime(500 + speedNorm * 1500, t, 0.1);

      // Ratchet clicking rate scales with speed; a few clicks/sec instead of per-frame nodes.
      if (active && state.speed > 1.5 && !state.spinning) {
        this.ratchetTimer -= dt;
        if (this.ratchetTimer <= 0) {
          this.ratchetTimer = Math.max(0.05, 0.26 - speedNorm * 0.19);
          this.blip(ctx, 1500 + speedNorm * 500, 1100, 0.035, 'square', 0.04, t);
        }
      }
    } catch {
      /* ignore */
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopRoulette();
    this.boostCueActive = false;
    const nodes = this.engineNodes;
    this.engineNodes = null;
    if (nodes) {
      try {
        nodes.osc.stop();
        nodes.noise.stop();
        nodes.osc.disconnect();
        nodes.noiseFilter.disconnect();
        nodes.oscGain.disconnect();
        nodes.noiseGain.disconnect();
      } catch {
        /* already stopped */
      }
    }
    try {
      this.masterGain?.disconnect();
    } catch {
      /* ignore */
    }
    this.masterGain = null;
  }

  // -------------------------------------------------------------------------
  // Internal synthesis helpers
  // -------------------------------------------------------------------------

  private ensureMaster(ctx: AudioContext): void {
    if (this.disposed || this.masterGain) return;
    const gain = ctx.createGain();
    gain.gain.value = this.enabled ? this.volume * 0.7 : 0;
    gain.connect(ctx.destination);
    this.masterGain = gain;
  }

  private applyMasterGain(): void {
    const gain = this.masterGain;
    const ctx = this.getContext();
    if (!gain || !ctx) return;
    try {
      gain.gain.setTargetAtTime(this.enabled ? this.volume * 0.7 : 0, ctx.currentTime, 0.03);
    } catch {
      gain.gain.value = this.enabled ? this.volume * 0.7 : 0;
    }
  }

  private ensureEngine(ctx: AudioContext): void {
    if (this.disposed || this.engineNodes || !this.enabled) return;
    this.ensureMaster(ctx);
    try {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 60;
      const oscGain = ctx.createGain();
      oscGain.gain.value = 0;
      osc.connect(oscGain);
      oscGain.connect(this.masterGain!);
      osc.start();

      if (!this.noiseBuffer) {
        const length = Math.max(1, Math.floor(ctx.sampleRate * 1.5));
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        let seed = 123456789;
        for (let i = 0; i < length; i++) {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          data[i] = (seed / 4294967296) * 2 - 1;
        }
        this.noiseBuffer = buffer;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.value = 600;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0;
      noise.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(this.masterGain!);
      noise.start();

      this.engineNodes = { osc, oscGain, noise, noiseFilter, noiseGain };
    } catch {
      this.engineNodes = null;
    }
  }

  private blip(
    ctx: AudioContext,
    fromFreq: number,
    toFreq: number,
    duration: number,
    type: OscillatorType,
    gainValue: number,
    startAt: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fromFreq, startAt);
    if (toFreq !== fromFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, toFreq), startAt + duration);
    }
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainValue), startAt + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    osc.connect(gain);
    gain.connect(this.masterGain ?? ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.02);
  }

  private noiseBurst(
    ctx: AudioContext,
    duration: number,
    gainValue: number,
    filterFreq: number,
    startAt: number,
  ): void {
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 987654321;
      for (let i = 0; i < length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(gainValue, startAt);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain ?? ctx.destination);
      src.start(startAt);
      src.stop(startAt + duration + 0.02);
    } catch {
      /* ignore */
    }
  }
}
