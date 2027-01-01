import { describe, expect, it, vi } from 'vitest';

import { AudioManager, clampVolume, soundForGameEvent } from './AudioManager';

describe('AudioManager helpers', () => {
  it('maps protocol events to cues for one local player', () => {
    expect(soundForGameEvent('boost_start', { playerId: 'p1' }, 'p1')).toBe('boost_start');
    expect(soundForGameEvent('boost_start', { playerId: 'p2' }, 'p1')).toBeNull();
    expect(soundForGameEvent('item_use', { playerId: 'p1', itemId: 'aero_shield' }, 'p1')).toBe(
      'use_aero_shield',
    );
    expect(soundForGameEvent('item_hit', { victimId: 'p1', blocked: false }, 'p1')).toBe('item_hit');
    expect(soundForGameEvent('item_hit', { victimId: 'p1', blocked: true }, 'p1')).toBe(
      'shield_break',
    );
    expect(soundForGameEvent('item_roll_ready', { playerId: 'p1', itemId: 'energy_drink' }, 'p1')).toBe(
      'item_roll_ready',
    );
    expect(soundForGameEvent('item_expire', {}, 'p1')).toBeNull();
  });

  it('clamps volume and stays safe without an AudioContext', () => {
    expect(clampVolume(-5)).toBe(0);
    expect(clampVolume(5)).toBe(1);
    expect(clampVolume(0.42)).toBeCloseTo(0.42);
    const audio = new AudioManager(() => null);
    expect(audio.volumeLevel).toBeCloseTo(0.7);
    audio.setVolume(0.25);
    audio.setEnabled(false);
    expect(audio.volumeLevel).toBe(0.25);
    expect(() => audio.unlock()).not.toThrow();
    expect(() => audio.play('item_pickup')).not.toThrow();
    expect(() => audio.updateEngine({ speed: 16, boosting: false, drafting: false, spinning: false, active: true }, 0.016)).not.toThrow();
    expect(() => audio.dispose()).not.toThrow();
  });

  it('synthesises cues and engine nodes against a running mock AudioContext', () => {
    const created: string[] = [];
    const gainParam = () => ({
      value: 0,
      setValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      setTargetAtTime: () => {},
    });
    const node = (name: string) => ({
      name,
      type: '',
      frequency: gainParam(),
      frequencyValue: 0,
      gain: gainParam(),
      buffer: null as unknown,
      loop: false,
      sampleRate: 8000,
      connect: () => {},
      disconnect: () => {},
      start: () => created.push(`start:${name}`),
      stop: () => created.push(`stop:${name}`),
    });
    const ctx = {
      state: 'running',
      currentTime: 0,
      sampleRate: 8000,
      destination: node('dest'),
      createGain: () => node('gain'),
      createOscillator: () => node('osc'),
      createBiquadFilter: () => node('filter'),
      createBufferSource: () => node('src'),
      createBuffer: (_channels: number, length: number) => ({
        getChannelData: () => new Float32Array(length),
      }),
      resume: async () => {},
      suspend: async () => {},
    } as unknown as AudioContext;

    const audio = new AudioManager(() => ctx);
    audio.unlock();
    audio.play('boost_start');
    audio.play('use_aero_shield');
    audio.updateEngine({ speed: 16, boosting: true, drafting: true, spinning: false, active: true }, 0.1);
    audio.setEnabled(false);
    audio.setEnabled(true);
    audio.setSuspended(true);
    expect(created.length).toBeGreaterThan(0);
    audio.dispose();
  });
});

describe('AudioManager Phase 2 lifecycle and cue coverage', () => {
  it('maps every item use cue and item_expire for local/relevant events', () => {
    const items: Array<[string, string]> = [
      ['energy_drink', 'use_energy_drink'],
      ['banana_peel', 'use_banana_peel'],
      ['traffic_cone', 'use_traffic_cone'],
      ['crosswind_gust', 'use_crosswind_gust'],
      ['aero_shield', 'use_aero_shield'],
      ['slipstream_magnet', 'use_slipstream_magnet'],
    ];
    for (const [itemId, cue] of items) {
      expect(soundForGameEvent('item_use', { playerId: 'p1', itemId }, 'p1')).toBe(cue);
    }
    expect(soundForGameEvent('item_expire', { playerId: 'p1', itemId: 'slipstream_magnet' }, 'p1')).toBe(
      'item_expire',
    );
    expect(soundForGameEvent('item_expire', { ownerId: 'p1', itemId: 'banana_peel' }, 'p1')).toBe(
      'item_expire',
    );
    expect(soundForGameEvent('item_expire', { ownerId: 'p2', itemId: 'banana_peel' }, 'p1')).toBeNull();
    expect(soundForGameEvent('item_hit', { attackerId: 'p1', victimId: 'p2' }, 'p1')).toBe('item_hit');
    expect(soundForGameEvent('item_hit', { playerId: 'p2', blocked: false }, 'p1')).toBeNull();
    expect(soundForGameEvent('boost_stall', { playerId: 'p1' }, 'p1')).toBe('boost_stall');
    expect(soundForGameEvent('boost_pad', { playerId: 'p1' }, 'p1')).toBe('boost_pad');
    expect(soundForGameEvent('lap_complete', { playerId: 'p1' }, 'p1')).toBe('lap_complete');
    expect(soundForGameEvent('finish', { playerId: 'p1' }, 'p1')).toBe('finish');
    expect(soundForGameEvent('item_pickup', { playerId: 'p1' }, 'p1')).toBe('item_pickup');
    expect(soundForGameEvent('item_roll_start', { playerId: 'p1' }, 'p1')).toBe('item_roll_start');
    expect(soundForGameEvent('shield_break', { playerId: 'p1' }, 'p1')).toBe('shield_break');
    expect(soundForGameEvent('item_use', { playerId: 'p1', itemId: 'unknown' }, 'p1')).toBe('ui_click');
    expect(soundForGameEvent('item_use', { playerId: 'p1', itemId: 'aero_shield' }, null)).toBe(
      'use_aero_shield',
    );
    expect(soundForGameEvent('unknown_event', {}, 'p1')).toBeNull();
  });

  it('unlocks a suspended context, applies mute/suspend, and does not allocate after dispose', () => {
    let state: AudioContextState = 'suspended';
    const created: string[] = [];
    const param = () => ({
      value: 0,
      setValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      setTargetAtTime: () => {},
    });
    const node = (name: string) => {
      const obj = {
        name,
        type: '',
        frequency: param(),
        gain: param(),
        buffer: null as unknown,
        loop: false,
        sampleRate: 8000,
        connect: () => {},
        disconnect: () => {},
        start: () => created.push(`start:${name}`),
        stop: () => created.push(`stop:${name}`),
      };
      return obj;
    };
    const resume = () => {
      state = 'running';
      return Promise.resolve();
    };
    const suspend = () => {
      state = 'suspended';
      return Promise.resolve();
    };
    const ctx = {
      get state() {
        return state;
      },
      currentTime: 0,
      sampleRate: 8000,
      destination: node('dest'),
      createGain: () => node('gain'),
      createOscillator: () => node('osc'),
      createBiquadFilter: () => node('filter'),
      createBufferSource: () => node('src'),
      createBuffer: (_channels: number, length: number) => ({
        getChannelData: () => new Float32Array(length),
      }),
      resume,
      suspend,
    } as unknown as AudioContext;

    const audio = new AudioManager(() => ctx);
    audio.play('item_pickup');
    expect(created).toHaveLength(0);
    audio.unlock();
    expect(state).toBe('running');
    expect(created.length).toBeGreaterThan(0);

    audio.setEnabled(false);
    audio.setEnabled(true);
    audio.setSuspended(true);
    expect(state).toBe('suspended');
    audio.setSuspended(false);
    expect(state).toBe('running');

    // iOS Safari may enter 'interrupted' after backgrounding/calls; unlock and resume must recover it.
    state = 'interrupted' as AudioContextState;
    audio.unlock();
    expect(state).toBe('running');
    state = 'interrupted' as AudioContextState;
    audio.setSuspended(false);
    expect(state).toBe('running');

    audio.dispose();
    const afterDispose = created.length;
    audio.unlock();
    audio.setEnabled(true);
    audio.play('item_pickup');
    audio.updateEngine({ speed: 16, boosting: true, drafting: false, spinning: false, active: true }, 0.1);
    expect(created.length).toBe(afterDispose);
  });

  it('catches rejected resume/suspend promises without unhandled rejections', async () => {
    const ctx = {
      state: 'suspended',
      currentTime: 0,
      sampleRate: 8000,
      destination: {} as AudioDestinationNode,
      createGain: () => ({
        gain: {
          value: 0,
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
          setTargetAtTime: () => {},
        },
        connect: () => {},
        disconnect: () => {},
      }),
      createOscillator: () => ({
        type: '',
        frequency: {
          value: 0,
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
          setTargetAtTime: () => {},
        },
        connect: () => {},
        start: () => {},
        stop: () => {},
        disconnect: () => {},
      }),
      createBuffer: (_c: number, length: number) => ({
        getChannelData: () => new Float32Array(length),
      }),
      createBufferSource: () => ({
        buffer: null,
        loop: false,
        connect: () => {},
        start: () => {},
        stop: () => {},
        disconnect: () => {},
      }),
      createBiquadFilter: () => ({
        type: '',
        frequency: {
          value: 0,
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
          setTargetAtTime: () => {},
        },
        connect: () => {},
        disconnect: () => {},
      }),
      resume: () => Promise.reject(new Error('autoplay blocked')),
      suspend: () => Promise.reject(new Error('suspend blocked')),
    } as unknown as AudioContext;
    const audio = new AudioManager(() => ctx);
    expect(() => audio.unlock()).not.toThrow();
    expect(() => audio.setSuspended(false)).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(() => audio.dispose()).not.toThrow();
  });

  it('plays roulette ticks over the 1.2s roll and stops cleanly', () => {
    vi.useFakeTimers();
    try {
      const audio = new AudioManager(() => null);
      const spy = vi.spyOn(audio, 'play').mockImplementation(() => {});
      audio.startRoulette(1200);
      vi.advanceTimersByTime(1300);
      const ticks = spy.mock.calls.filter((call) => call[0] === 'item_roll_start').length;
      expect(ticks).toBeGreaterThanOrEqual(4);
      audio.startRoulette(1200);
      audio.stopRoulette();
      spy.mockClear();
      vi.advanceTimersByTime(2000);
      expect(spy).not.toHaveBeenCalled();
      audio.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
