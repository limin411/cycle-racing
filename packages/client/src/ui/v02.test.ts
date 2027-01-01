import { describe, expect, it } from 'vitest';

import { soundForGameEvent } from '../audio/AudioManager';
import { formatDeltaMs, formatRaceTimeMs } from './hudState';

describe('v0.2 client helpers', () => {
  it('formats race timers and deltas cleanly', () => {
    expect(formatRaceTimeMs(null)).toBe('--:--.--');
    expect(formatRaceTimeMs(0)).toBe('00:00.00');
    expect(formatRaceTimeMs(64289)).toBe('01:04.28');
    expect(formatDeltaMs(-420)).toBe('-0.42s');
    expect(formatDeltaMs(1050)).toBe('+1.05s');
  });

  it('maps v0.2 social, trick and record events to procedural sound cues', () => {
    expect(soundForGameEvent('emote', { playerId: 'p2', bell: true }, 'p1')).toBe('bell');
    expect(soundForGameEvent('emote', { playerId: 'p2', bell: false }, 'p1')).toBe('emote');
    expect(soundForGameEvent('cheer', { targetPlayerId: 'p1' }, 'p1')).toBe('cheer');
    expect(soundForGameEvent('air_trick', { playerId: 'p1' }, 'p1')).toBe('air_trick');
    expect(soundForGameEvent('air_trick', { playerId: 'p2' }, 'p1')).toBeNull();
    expect(soundForGameEvent('perfect_landing', { playerId: 'p1' }, 'p1')).toBe('perfect_landing');
    expect(soundForGameEvent('new_record', { playerId: 'p2' }, 'p1')).toBe('new_record');
    expect(soundForGameEvent('cup_complete', {}, 'p1')).toBe('cup_win');
  });
});
