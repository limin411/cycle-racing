import { describe, expect, it, vi } from 'vitest';

import {
  BGM_TRACK_MODES,
  BgmPlayer,
  _BGM_SONGS_FOR_TEST,
  isBgmTrackMode,
  midiToFreq,
  noteToMidi,
  resolveBgmTrack,
} from './BgmPlayer';

describe('BgmPlayer compositions and helpers', () => {
  it('validates every song has exact 64-step patterns and parseable notes', () => {
    for (const [id, song] of Object.entries(_BGM_SONGS_FOR_TEST)) {
      expect(song.steps, id).toBe(64);
      expect(song.lead.length, `${id}.lead`).toBe(64);
      expect(song.bass.length, `${id}.bass`).toBe(64);
      expect(song.arp.length, `${id}.arp`).toBe(64);
      expect(song.chords.length, `${id}.chords`).toBe(64);
      expect(song.kick.length, `${id}.kick`).toBe(64);
      expect(song.snare.length, `${id}.snare`).toBe(64);
      expect(song.hat.length, `${id}.hat`).toBe(64);
      expect(song.perc.length, `${id}.perc`).toBe(64);
      for (const arr of [song.lead, song.bass, song.arp]) {
        for (const n of arr) {
          if (n !== null) {
            expect(noteToMidi(n), `${id} note "${n}"`).not.toBeNull();
          }
        }
      }
      for (const ch of song.chords) {
        if (ch !== null) {
          for (const n of ch) {
            expect(noteToMidi(n), `${id} chord note "${n}"`).not.toBeNull();
          }
        }
      }
    }
  });

  it('converts note names to MIDI frequencies and resolves tracks by context', () => {
    expect(noteToMidi('A4')).toBe(69);
    expect(midiToFreq(69)).toBeCloseTo(440);
    expect(noteToMidi('C4')).toBe(60);
    expect(noteToMidi('G#5')).toBe(80);
    expect(noteToMidi('.')).toBeNull();
    expect(noteToMidi('invalid')).toBeNull();

    expect(BGM_TRACK_MODES).toContain('auto');
    expect(isBgmTrackMode('sunny_day')).toBe(true);
    expect(isBgmTrackMode('unknown')).toBe(false);

    expect(resolveBgmTrack('auto', 'lobby', 'sunny_day')).toBe('lobby');
    expect(resolveBgmTrack('auto', 'racing', 'sunny_day')).toBe('sunny_day');
    expect(resolveBgmTrack('auto', 'countdown', 'neon_night')).toBe('neon_night');
    expect(resolveBgmTrack('auto', 'results', 'neon_night')).toBe('results');
    expect(resolveBgmTrack('neon_night', 'lobby', 'sunny_day')).toBe('neon_night');
  });

  it('schedules notes cleanly against a mock AudioContext and stops on dispose', () => {
    vi.useFakeTimers();
    try {
      const started: number[] = [];
      let t = 0;
      const param = () => ({
        value: 0,
        setValueAtTime: () => {},
        linearRampToValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
        setTargetAtTime: () => {},
      });
      const node = () => ({
        type: '',
        frequency: param(),
        gain: param(),
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        buffer: null as unknown,
        connect: () => {},
        disconnect: () => {},
        start: (when: number) => started.push(when),
        stop: () => {},
      });
      const ctx = {
        state: 'running',
        get currentTime() {
          return t;
        },
        sampleRate: 8000,
        destination: node(),
        createGain: node,
        createOscillator: node,
        createBiquadFilter: node,
        createDynamicsCompressor: node,
        createBufferSource: node,
        createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
      } as unknown as AudioContext;

      const bgm = new BgmPlayer({ getContext: () => ctx });
      bgm.setContextTrack('racing', 'sunny_day', false);
      expect(bgm.currentTrack).toBe('sunny_day');
      bgm.start();
      t = 0.25;
      vi.advanceTimersByTime(120);
      expect(started.length).toBeGreaterThan(0);

      bgm.setContextTrack('racing', 'neon_night', true);
      expect(bgm.currentTrack).toBe('neon_night');
      expect(bgm.isFinalLap).toBe(true);
      t = 0.5;
      vi.advanceTimersByTime(120);

      bgm.setEnabled(false);
      const countAfterMute = started.length;
      t = 1.0;
      vi.advanceTimersByTime(200);
      expect(started.length).toBe(countAfterMute);

      bgm.setEnabled(true);
      bgm.setSuspended(true);
      t = 1.5;
      vi.advanceTimersByTime(200);
      expect(started.length).toBe(countAfterMute);

      bgm.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
