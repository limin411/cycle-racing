import { describe, expect, it } from 'vitest';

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
