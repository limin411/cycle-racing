/**
 * Fun procedural Web Audio BGM synthesizer for Cycle Racing.
 *
 * Zero external audio files: uses a lookahead step sequencer (64 steps / 4 bars
 * per loop) with distinct synthesized instruments (marimba, steel-drum plucks,
 * pulsing synthwave bass, warm pads, shimmering arpeggio bells, bongo/clap/kick/
 * snare/hat percussion). Supports automatic theme switching, manual jukebox
 * selection, independent mute/volume, and Mario-Kart-style final-lap speed-up.
 */

export type BgmTrackId =
  | 'lobby'
  | 'sunny_day'
  | 'neon_night'
  | 'results'
  | 'forest_morning'
  | 'snow_dusk'
  | 'desert_noon'
  | 'sky_candy';
export type BgmTrackMode = 'auto' | BgmTrackId;

export const BGM_TRACK_MODES: readonly BgmTrackMode[] = [
  'auto',
  'lobby',
  'sunny_day',
  'neon_night',
  'forest_morning',
  'snow_dusk',
  'desert_noon',
  'sky_candy',
  'results',
];

export const BGM_TRACK_LABELS: Record<BgmTrackMode, string> = {
  auto: '自动跟随场景',
  lobby: '糖果单车派对',
  sunny_day: '海风椰林大冒险',
  neon_night: '雨夜霓虹冲刺',
  forest_morning: '晨雾林道漫游',
  snow_dusk: '雪镇铃铛黄昏',
  desert_noon: '赤岩峡谷狂飙',
  sky_candy: '云端糖果漫步',
  results: '领奖台欢呼',
};

export function isBgmTrackMode(value: unknown): value is BgmTrackMode {
  return typeof value === 'string' && (BGM_TRACK_MODES as readonly string[]).includes(value);
}

/** Resolve which loop should actually play given manual jukebox mode and scene context. */
export function resolveBgmTrack(
  mode: BgmTrackMode,
  phase: 'lobby' | 'countdown' | 'racing' | 'results',
  skyPreset: string,
): BgmTrackId {
  if (mode !== 'auto') return mode;
  if (phase === 'lobby') return 'lobby';
  if (phase === 'results') return 'results';
  if (
    skyPreset === 'neon_night' ||
    skyPreset === 'forest_morning' ||
    skyPreset === 'snow_dusk' ||
    skyPreset === 'desert_noon' ||
    skyPreset === 'sky_candy'
  ) {
    return skyPreset;
  }
  return 'sunny_day';
}

const NOTE_MAP: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

/** Parse note name like "C4", "F#5", "Bb2" -> MIDI number, or null for rest ("."). */
export function noteToMidi(note: string | null | undefined): number | null {
  if (!note || note === '.' || note === '-') return null;
  const m = /^([A-G][#b]?)(-?\d)$/.exec(note.trim());
  if (!m) return null;
  const semi = NOTE_MAP[m[1]];
  const oct = Number(m[2]);
  if (semi === undefined || !Number.isFinite(oct)) return null;
  return (oct + 1) * 12 + semi;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface BgmSong {
  bpm: number;
  swing: number; // 0..0.35 applied to odd 16th steps
  steps: number; // 64 (4 bars of 16th notes)
  leadType: 'marimba' | 'synth' | 'brass';
  bassType: 'bounce' | 'synth' | 'tropical';
  lead: Array<string | null>;
  leadDur: number; // in steps
  bass: Array<string | null>;
  arp: Array<string | null>;
  chords: Array<string[] | null>; // chord stab per step
  kick: string; // 'x' hit
  snare: string; // 's' snare, 'c' clap
  hat: string; // 'h' closed, 'o' open
  perc: string; // 'b' bongo low, 'p' bongo hi, 'w' woodblock
}

function parseNotes(str: string): Array<string | null> {
  return str
    .trim()
    .split(/\s+/)
    .map((tok) => (tok === '.' || tok === '-' ? null : tok));
}

function parseChords(str: string): Array<string[] | null> {
  return str
    .trim()
    .split(/\s+/)
    .map((tok) => (tok === '.' || tok === '-' ? null : tok.split(',')));
}

const SONGS: Record<BgmTrackId, BgmSong> = {
  // 1) Bouncy, cheeky marimba candy-party loop (C major: C - Am - F - G7)
  lobby: {
    bpm: 122,
    swing: 0.14,
    steps: 64,
    leadType: 'marimba',
    bassType: 'bounce',
    leadDur: 1.8,
    lead: parseNotes(
      'E5 . G5 . A5 . G5 . E5 . D5 . C5 . . . ' +
      'E5 . G5 . C6 . B5 . A5 . . . . . G5 . ' +
      'A5 . F5 . A5 . C6 . B5 . A5 . G5 . . . ' +
      'G5 . F5 . E5 . D5 . E5 . D5 . C5 . . .'
    ),
    bass: parseNotes(
      'C3 . . . G2 . . . C3 . G2 . C3 . E3 . ' +
      'A2 . . . E2 . . . A2 . E2 . A2 . B2 . ' +
      'F2 . . . C3 . . . F2 . C3 . F2 . G2 . ' +
      'G2 . . . D3 . . . G2 . A2 . B2 . G2 .'
    ),
    arp: parseNotes(
      'C5 . E5 . G5 . E5 . C5 . E5 . G5 . . . ' +
      'A4 . C5 . E5 . C5 . A4 . C5 . E5 . . . ' +
      'F4 . A4 . C5 . A4 . F4 . A4 . C5 . . . ' +
      'G4 . B4 . D5 . F5 . E5 . D5 . B4 . . .'
    ),
    chords: parseChords(
      '. . C4,E4,G4 . . . C4,E4,G4 . . . C4,E4,G4 . . . . . ' +
      '. . A3,C4,E4 . . . A3,C4,E4 . . . A3,C4,E4 . . . . . ' +
      '. . F3,A3,C4 . . . F3,A3,C4 . . . F3,A3,C4 . . . . . ' +
      '. . G3,B3,F4 . . . G3,B3,F4 . . . G3,B3,D4 . . . . .'
    ),
    kick:  'x...x...x...x...x...x...x...x...x...x...x...x...x...x...x..x....',
    snare: '....c.......c.......c.......c.......c.......c.......c...c...c...',
    hat:   '..h...h...h...h...h...h...h...o...h...h...h...h...h...h...h.o.h.',
    perc:  '.w.....p..w...b..w.....p..w...b..w.....p..w...b..w..p..b..w.p...',
  },

  // 2) Upbeat tropical seaside Mario-Kart style anthem (G major: G - D - Em - C)
  sunny_day: {
    bpm: 134,
    swing: 0.08,
    steps: 64,
    leadType: 'marimba',
    bassType: 'tropical',
    leadDur: 1.7,
    lead: parseNotes(
      'B5 . G5 . D5 . G5 A5 B5 . D6 . B5 . . . ' +
      'A5 . F#5 . D5 . F#5 G5 A5 . C6 . B5 . A5 . ' +
      'G5 . E5 . B4 . E5 G5 B5 . A5 . G5 . E5 . ' +
      'C6 . B5 . A5 . G5 . F#5 . G5 . A5 . . .'
    ),
    bass: parseNotes(
      'G2 . . G2 D3 . . D3 G2 . B2 . D3 . B2 . ' +
      'D2 . . D2 A2 . . A2 D2 . F#2 . A2 . C3 . ' +
      'E2 . . E2 B2 . . B2 E2 . G2 . B2 . E3 . ' +
      'C2 . . C2 G2 . . G2 D2 . F#2 . A2 . D3 .'
    ),
    arp: parseNotes(
      'G5 . B5 . D6 . B5 . G5 . B5 . D6 . G5 . ' +
      'F#5 . A5 . D6 . A5 . F#5 . A5 . D6 . F#5 . ' +
      'E5 . G5 . B5 . G5 . E5 . G5 . B5 . E5 . ' +
      'C5 . E5 . G5 . C6 . D5 . F#5 . A5 . D6 .'
    ),
    chords: parseChords(
      '. . G4,B4,D5 . . . G4,B4,D5 . . G4,B4,D5 . . . . G4,B4,D5 . ' +
      '. . D4,F#4,A4 . . . D4,F#4,A4 . . D4,F#4,A4 . . . . D4,F#4,A4 . ' +
      '. . E4,G4,B4 . . . E4,G4,B4 . . E4,G4,B4 . . . . E4,G4,B4 . ' +
      '. . C4,E4,G4 . . . C4,E4,G4 . . D4,F#4,A4 . . D4,F#4,A4 . . .'
    ),
    kick:  'x...x...x...x...x...x...x...x.x.x...x...x...x...x...x...x..xx...',
    snare: '....s.......s..s....s.......s.......s.......s..s....s...s.s.c...',
    hat:   'h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.o.o.',
    perc:  '..b.p..b..p..b.p..b.p..b..p..b.p..b.p..b..p..b.p..b.p..b.p.p.b..',
  },

  // 3) Energetic rain-slick synthwave electro-dash (A minor: Am - F - C - G)
  neon_night: {
    bpm: 140,
    swing: 0.0,
    steps: 64,
    leadType: 'synth',
    bassType: 'synth',
    leadDur: 1.9,
    lead: parseNotes(
      'A5 . . E5 C6 . B5 . A5 . G5 . E5 . . . ' +
      'F5 . . A5 C6 . D6 . C6 . A5 . F5 . . . ' +
      'G5 . . E5 G5 . C6 . B5 . G5 . E5 . D5 . ' +
      'E5 . G5 . B5 . D6 . C6 . B5 . G#5 . A5 .'
    ),
    bass: parseNotes(
      'A2 A3 A2 A3 A2 A3 A2 A3 A2 A3 A2 A3 A2 A3 G2 G2 ' +
      'F2 F3 F2 F3 F2 F3 F2 F3 F2 F3 F2 F3 F2 F3 G2 G2 ' +
      'C2 C3 C2 C3 C2 C3 C2 C3 C2 C3 C2 C3 C2 C3 E2 E2 ' +
      'G2 G3 G2 G3 G2 G3 G2 G3 E2 E3 E2 E3 E2 G#2 B2 E3'
    ),
    arp: parseNotes(
      'A5 C6 E6 C6 A5 C6 E6 C6 A5 C6 E6 C6 A5 E6 C6 A5 ' +
      'F5 A5 C6 A5 F5 A5 C6 A5 F5 A5 C6 A5 F5 C6 A5 F5 ' +
      'G5 C6 E6 C6 G5 C6 E6 C6 G5 C6 E6 C6 G5 E6 C6 G5 ' +
      'G5 B5 D6 B5 G5 B5 D6 B5 E5 G#5 B5 E6 D6 B5 G#5 E5'
    ),
    chords: parseChords(
      'A3,C4,E4 . . . . . A3,C4,E4 . . . . . . . . . ' +
      'F3,A3,C4 . . . . . F3,A3,C4 . . . . . . . . . ' +
      'C4,E4,G4 . . . . . C4,E4,G4 . . . . . . . . . ' +
      'G3,B3,D4 . . . . . G3,B3,D4 . E3,G#3,B3 . . . E3,G#3,B3 . . .'
    ),
    kick:  'x...x...x...x...x...x...x...x...x...x...x...x...x...x...x..x.x..',
    snare: '....s.......s.......s.......s.......s.......s.......s...s.s.s...',
    hat:   '..h.o.h...h.o.h...h.o.h...h.o.h...h.o.h...h.o.h...h.o.h.h.h.o.h.',
    perc:  '................................................................',
  },

  // 4) Celebratory podium victory fanfare groove (F major: F - C - Dm - Bb)
  results: {
    bpm: 128,
    swing: 0.1,
    steps: 64,
    leadType: 'brass',
    bassType: 'bounce',
    leadDur: 2.2,
    lead: parseNotes(
      'F5 . . A5 C6 . . A5 F6 . E6 . C6 . . . ' +
      'E5 . . G5 C6 . . G5 E6 . D6 . C6 . . . ' +
      'D5 . . F5 A5 . . F5 D6 . C6 . A5 . . . ' +
      'Bb5 . A5 . G5 . F5 . G5 . A5 . F5 . . .'
    ),
    bass: parseNotes(
      'F2 . . . C3 . . . F2 . A2 . C3 . A2 . ' +
      'C2 . . . G2 . . . C2 . E2 . G2 . E2 . ' +
      'D2 . . . A2 . . . D2 . F2 . A2 . F2 . ' +
      'Bb2 . . . F2 . . . C3 . G2 . F2 . C3 .'
    ),
    arp: parseNotes(
      'F5 . A5 . C6 . F6 . C6 . A5 . F5 . . . ' +
      'E5 . G5 . C6 . E6 . C6 . G5 . E5 . . . ' +
      'D5 . F5 . A5 . D6 . A5 . F5 . D5 . . . ' +
      'Bb4 . D5 . F5 . Bb5 . C5 . E5 . G5 . C6 .'
    ),
    chords: parseChords(
      'F3,A3,C4 . . . . . F3,A3,C4 . . . F3,A3,C4 . . . . . ' +
      'C3,E3,G3 . . . . . C3,E3,G3 . . . C3,E3,G3 . . . . . ' +
      'D3,F3,A3 . . . . . D3,F3,A3 . . . D3,F3,A3 . . . . . ' +
      'Bb3,D4,F4 . . . . . C3,E3,G3 . . . F3,A3,C4 . . . . .'
    ),
    kick:  'x...x...x...x...x...x...x...x...x...x...x...x...x...x...x...x...',
    snare: '....c.......c...c...c.......c.......c.......c...c...c...c.c.c...',
    hat:   'h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.o.h.o.',
    perc:  '.w...p...w...p...w...p...w...p...w...p...w...p...w..p..w.p.p....',
  },

  // 5) Forest morning adventure groove (D major)
  forest_morning: {
    bpm: 126,
    swing: 0.12,
    steps: 64,
    leadType: 'marimba',
    bassType: 'tropical',
    leadDur: 1.8,
    lead: parseNotes(
      'F#5 . A5 . D6 . A5 . G5 . F#5 . E5 . . . ' +
      'E5 . G5 . B5 . G5 . F#5 . E5 . D5 . . . ' +
      'D5 . F#5 . A5 . D6 . C#6 . B5 . A5 . . . ' +
      'B5 . A5 . G5 . F#5 . E5 . D5 . . . . .'
    ),
    bass: parseNotes(
      'D2 . . . A2 . . . D2 . F#2 . A2 . F#2 . ' +
      'G2 . . . D3 . . . G2 . B2 . D3 . B2 . ' +
      'A2 . . . E3 . . . A2 . C#3 . E3 . C#3 . ' +
      'B2 . . . G2 . . . A2 . . . D2 . . .'
    ),
    arp: parseNotes(
      'D5 . F#5 . A5 . D6 . A5 . F#5 . D5 . . . ' +
      'G4 . B4 . D5 . G5 . D5 . B4 . G4 . . . ' +
      'A4 . C#5 . E5 . A5 . E5 . C#5 . A4 . . . ' +
      'B4 . D5 . F#5 . G5 . A5 . D5 . . . . .'
    ),
    chords: parseChords(
      '. . D4,F#4,A4 . . . D4,F#4,A4 . . . D4,F#4,A4 . . . . . ' +
      '. . G3,B3,D4 . . . G3,B3,D4 . . . G3,B3,D4 . . . . . ' +
      '. . A3,C#4,E4 . . . A3,C#4,E4 . . . A3,C#4,E4 . . . . . ' +
      '. . B3,D4,F#4 . . . G3,B3,D4 . . . A3,C#4,E4 . . . . .'
    ),
    kick:  'x...x...x...x...x...x...x...x...x...x...x...x...x...x...x..x....',
    snare: '....c.......c.......c.......c.......c.......c.......c...c...c...',
    hat:   'h.h.h.h.h.h.h.o.h.h.h.h.h.h.h.o.h.h.h.h.h.h.h.o.h.h.h.h.h.h.o.h.',
    perc:  '.w..b...p..w...b.w..b...p..w...b.w..b...p..w...b.w..p..b..w.p...',
  },

  // 6) Crisp alpine snow dusk bells (E minor)
  snow_dusk: {
    bpm: 130,
    swing: 0.06,
    steps: 64,
    leadType: 'brass',
    bassType: 'bounce',
    leadDur: 2.0,
    lead: parseNotes(
      'B5 . G5 . E5 . G5 . A5 . F#5 . D5 . . . ' +
      'G5 . E5 . C5 . E5 . F#5 . D5 . B4 . . . ' +
      'E5 . G5 . B5 . E6 . D6 . C6 . B5 . . . ' +
      'A5 . G5 . F#5 . G5 . A5 . B5 . E5 . . .'
    ),
    bass: parseNotes(
      'E2 . . E2 B2 . . B2 D2 . . D2 A2 . . A2 ' +
      'C2 . . C2 G2 . . G2 B1 . . B1 F#2 . . F#2 ' +
      'E2 . . E2 B2 . . B2 C2 . . C2 G2 . . G2 ' +
      'A2 . . A2 D2 . . D2 B1 . . B1 E2 . . .'
    ),
    arp: parseNotes(
      'E5 G5 B5 G5 E5 G5 B5 G5 D5 F#5 A5 F#5 D5 F#5 A5 F#5 ' +
      'C5 E5 G5 E5 C5 E5 G5 E5 B4 D5 F#5 D5 B4 D5 F#5 D5 ' +
      'E5 G5 B5 G5 E5 G5 B5 G5 C5 E5 G5 E5 C5 E5 G5 E5 ' +
      'A4 C5 E5 C5 D5 F#5 A5 F#5 B4 D#5 F#5 B5 E5 . . .'
    ),
    chords: parseChords(
      'E3,G3,B3 . . . . . . . D3,F#3,A3 . . . . . . . ' +
      'C3,E3,G3 . . . . . . . B2,D3,F#3 . . . . . . . ' +
      'E3,G3,B3 . . . . . . . C3,E3,G3 . . . . . . . ' +
      'A3,C4,E4 . . . D3,F#3,A3 . . . B2,D#3,F#3 . . . E3,G3,B3 . . .'
    ),
    kick:  'x...x...x...x...x...x...x...x...x...x...x...x...x...x...x...x...',
    snare: '....s.......s.......s.......s.......s.......s.......s...s.s.s...',
    hat:   '..h.o.h...h.o.h...h.o.h...h.o.h...h.o.h...h.o.h...h.o.h.h.h.o.h.',
    perc:  '.p...p...p...p...p...p...p...p...p...p...p...p...p...p...p.p.p..',
  },

  // 7) High-speed desert canyon gallop (D minor)
  desert_noon: {
    bpm: 138,
    swing: 0.04,
    steps: 64,
    leadType: 'synth',
    bassType: 'synth',
    leadDur: 1.6,
    lead: parseNotes(
      'D5 . F5 . A5 . G5 F5 E5 . D5 . C5 . A4 . ' +
      'D5 . F5 . A5 . D6 . C6 . Bb5 . A5 . . . ' +
      'Bb5 . A5 . G5 . F5 . G5 . A5 . E5 . . . ' +
      'F5 . E5 . D5 . C#5 . D5 . A4 . D5 . . .'
    ),
    bass: parseNotes(
      'D2 D3 D2 D3 D2 D3 D2 D3 C2 C3 C2 C3 C2 C3 C2 C3 ' +
      'Bb1 Bb2 Bb1 Bb2 Bb1 Bb2 Bb1 Bb2 A1 A2 A1 A2 A1 A2 A1 A2 ' +
      'G2 G3 G2 G3 G2 G3 G2 G3 C2 C3 C2 C3 C2 C3 C2 C3 ' +
      'D2 D3 D2 D3 A1 A2 C#2 C#3 D2 . D2 . D2 . . .'
    ),
    arp: parseNotes(
      'D5 . A5 . F5 . A5 . C5 . G5 . E5 . G5 . ' +
      'Bb4 . F5 . D5 . F5 . A4 . E5 . C#5 . E5 . ' +
      'G4 . D5 . Bb4 . D5 . C5 . G5 . E5 . G5 . ' +
      'D5 . A5 . A4 . E5 . D5 . F5 . A5 . D6 .'
    ),
    chords: parseChords(
      'D3,F3,A3 . . . D3,F3,A3 . . . C3,E3,G3 . . . C3,E3,G3 . . . ' +
      'Bb2,D3,F3 . . . Bb2,D3,F3 . . . A2,C#3,E3 . . . A2,C#3,E3 . . . ' +
      'G2,Bb2,D3 . . . G2,Bb2,D3 . . . C3,E3,G3 . . . C3,E3,G3 . . . ' +
      'D3,F3,A3 . . . A2,C#3,E3 . . . D3,F3,A3 . . . . . . .'
    ),
    kick:  'x..xx..xx..xx..xx..xx..xx..xx..xx..xx..xx..xx..xx..xx..xx..xx...',
    snare: '....s.......s..s....s.......s..s....s.......s..s....s...s.s.s...',
    hat:   'h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.h.h.h.o.o.',
    perc:  '.b.p.b.w.b.p.b.w.b.p.b.w.b.p.b.w.b.p.b.w.b.p.b.w.b.p.b.w.b.p.w..',
  },

  // 8) Bouncy cloud-top candy carnival (Bb major)
  sky_candy: {
    bpm: 136,
    swing: 0.14,
    steps: 64,
    leadType: 'marimba',
    bassType: 'bounce',
    leadDur: 1.7,
    lead: parseNotes(
      'D6 . Bb5 . F5 . Bb5 . C6 . D6 . F6 . . . ' +
      'Eb6 . C6 . G5 . C6 . D6 . Eb6 . G6 . . . ' +
      'F6 . D6 . Bb5 . D6 . Eb6 . C6 . A5 . . . ' +
      'Bb5 . A5 . G5 . F5 . C6 . D6 . Bb5 . . .'
    ),
    bass: parseNotes(
      'Bb2 . . . F2 . . . Bb2 . D3 . F3 . D3 . ' +
      'Eb2 . . . Bb2 . . . Eb2 . G2 . Bb2 . G2 . ' +
      'C2 . . . G2 . . . F2 . . . C3 . A2 . ' +
      'Bb2 . . . F2 . . . F2 . A2 . Bb2 . . .'
    ),
    arp: parseNotes(
      'Bb4 . D5 . F5 . D5 . Bb4 . D5 . F5 . . . ' +
      'Eb5 . G5 . Bb5 . G5 . Eb5 . G5 . Bb5 . . . ' +
      'C5 . Eb5 . G5 . Eb5 . F5 . A5 . C6 . . . ' +
      'Bb4 . D5 . F5 . D5 . F5 . A5 . Bb5 . . .'
    ),
    chords: parseChords(
      '. . Bb3,D4,F4 . . . Bb3,D4,F4 . . . Bb3,D4,F4 . . . . . ' +
      '. . Eb4,G4,Bb4 . . . Eb4,G4,Bb4 . . . Eb4,G4,Bb4 . . . . . ' +
      '. . C4,Eb4,G4 . . . C4,Eb4,G4 . . . F3,A3,C4 . . . . . ' +
      '. . Bb3,D4,F4 . . . F3,A3,C4 . . . Bb3,D4,F4 . . . . .'
    ),
    kick:  'x...x...x...x...x...x...x...x.x.x...x...x...x...x...x...x..x.x..',
    snare: '....c.......c...c...c.......c...c...c.......c...c...c...c.c.c...',
    hat:   '..h.o.h...h.o.h...h.o.h...h.o.h...h.o.h...h.o.h...h.o.h.h.o.h.o.',
    perc:  '.w.p..b..w.p..b..w.p..b..w.p..b..w.p..b..w.p..b..w.p..b.p.w.p...',
  },
};

export { SONGS as _BGM_SONGS_FOR_TEST };

export interface BgmOptions {
  getContext: () => AudioContext | null;
}

const LOOKAHEAD_SEC = 0.14;
const TICK_MS = 40;

export class BgmPlayer {
  private readonly getContext: () => AudioContext | null;
  private enabled = true;
  private masterEnabled = true;
  private volume = 0.42;
  private masterVolume = 0.7;
  private mode: BgmTrackMode = 'auto';
  private activeTrack: BgmTrackId = 'lobby';
  private finalLap = false;
  private suspended = false;
  private disposed = false;

  private busGain: GainNode | null = null;
  private warmthFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextStepTime = 0;

  constructor(options: BgmOptions) {
    this.getContext = options.getContext;
  }

  get currentTrack(): BgmTrackId {
    return this.activeTrack;
  }

  get trackMode(): BgmTrackMode {
    return this.mode;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  get isFinalLap(): boolean {
    return this.finalLap;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = Boolean(enabled);
    this.applyGain();
    if (this.enabled) this.start();
    else this.stopScheduler();
  }

  setMasterEnabled(enabled: boolean): void {
    this.masterEnabled = Boolean(enabled);
    this.applyGain();
    if (this.masterEnabled && this.enabled) this.start();
    else if (!this.masterEnabled) this.stopScheduler();
  }

  setVolume(volume: number): void {
    this.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.42;
    this.applyGain();
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.7;
    this.applyGain();
  }

  setMode(mode: BgmTrackMode): void {
    this.mode = mode;
  }

  setContextTrack(phase: 'lobby' | 'countdown' | 'racing' | 'results', skyPreset: string, finalLap = false): void {
    const next = resolveBgmTrack(this.mode, phase, skyPreset);
    const nextFinal = phase === 'racing' && Boolean(finalLap);
    if (next !== this.activeTrack) {
      this.activeTrack = next;
      this.step = 0;
      const ctx = this.getContext();
      if (ctx) this.nextStepTime = ctx.currentTime + 0.04;
    }
    this.finalLap = nextFinal;
  }

  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended) {
      this.stopScheduler();
    } else if (this.enabled && this.masterEnabled) {
      this.start();
    }
  }

  start(): void {
    if (this.disposed || this.suspended || !this.enabled || !this.masterEnabled) return;
    const ctx = this.getContext();
    if (!ctx || ctx.state !== 'running') return;
    this.ensureBus(ctx);
    this.applyGain();
    if (this.timer !== null) return;
    this.nextStepTime = ctx.currentTime + 0.05;
    this.timer = setInterval(() => this.schedulerTick(), TICK_MS);
  }

  stop(): void {
    this.stopScheduler();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopScheduler();
    try {
      this.warmthFilter?.disconnect();
      this.busGain?.disconnect();
    } catch {
      /* ignore */
    }
    this.warmthFilter = null;
    this.busGain = null;
    this.noiseBuffer = null;
  }

  private stopScheduler(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private ensureBus(ctx: AudioContext): void {
    if (this.busGain) return;
    try {
      const gain = ctx.createGain();
      gain.gain.value = this.targetGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 6200;
      gain.connect(filter);
      const anyCtx = ctx as AudioContext & { createDynamicsCompressor?: () => DynamicsCompressorNode };
      if (typeof anyCtx.createDynamicsCompressor === 'function') {
        const comp = anyCtx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        filter.connect(comp);
        comp.connect(ctx.destination);
      } else {
        filter.connect(ctx.destination);
      }
      this.busGain = gain;
      this.warmthFilter = filter;
    } catch {
      this.busGain = null;
      this.warmthFilter = null;
    }
  }

  private targetGain(): number {
    if (!this.enabled || !this.masterEnabled || this.suspended) return 0;
    return this.volume * this.masterVolume * 0.65;
  }

  private applyGain(): void {
    const bus = this.busGain;
    const ctx = this.getContext();
    if (!bus || !ctx) return;
    try {
      bus.gain.setTargetAtTime(this.targetGain(), ctx.currentTime, 0.04);
    } catch {
      bus.gain.value = this.targetGain();
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) return this.noiseBuffer;
    try {
      const len = Math.max(1, Math.floor(ctx.sampleRate * 0.5));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let s = 2463534242;
      for (let i = 0; i < len; i++) {
        s ^= s << 13;
        s ^= s >>> 17;
        s ^= s << 5;
        ch[i] = ((s >>> 0) / 4294967296) * 2 - 1;
      }
      this.noiseBuffer = buf;
      return buf;
    } catch {
      return null;
    }
  }

  private schedulerTick(): void {
    if (this.disposed || this.suspended || !this.enabled || !this.masterEnabled) {
      this.stopScheduler();
      return;
    }
    const ctx = this.getContext();
    if (!ctx || ctx.state !== 'running') return;
    this.ensureBus(ctx);
    if (!this.busGain) return;

    const song = SONGS[this.activeTrack];
    const bpm = song.bpm * (this.finalLap ? 1.12 : 1.0);
    const stepDur = 60 / bpm / 4; // 16th note
    const transpose = this.finalLap ? 1 : 0;

    // Guard against huge jumps after backgrounding or GC pauses.
    if (this.nextStepTime < ctx.currentTime - 0.1) {
      this.nextStepTime = ctx.currentTime + 0.02;
    }
    while (this.nextStepTime < ctx.currentTime + LOOKAHEAD_SEC) {
      const idx = this.step % song.steps;
      const swingDelay = idx % 2 === 1 ? stepDur * song.swing : 0;
      const t = this.nextStepTime + swingDelay;
      this.scheduleStep(ctx, song, idx, t, stepDur, transpose);
      this.nextStepTime += stepDur;
      this.step = (this.step + 1) % song.steps;
    }
  }

  private scheduleStep(
    ctx: AudioContext,
    song: BgmSong,
    idx: number,
    t: number,
    stepDur: number,
    transpose: number,
  ): void {
    try {
      const leadNote = song.lead[idx];
      if (leadNote) {
        const midi = noteToMidi(leadNote);
        if (midi !== null) this.playLead(ctx, midiToFreq(midi + transpose), t, stepDur * song.leadDur, song.leadType);
      }

      const bassNote = song.bass[idx];
      if (bassNote) {
        const midi = noteToMidi(bassNote);
        if (midi !== null) this.playBass(ctx, midiToFreq(midi + transpose), t, stepDur * 1.4, song.bassType);
      }

      const arpNote = song.arp[idx];
      if (arpNote) {
        const midi = noteToMidi(arpNote);
        if (midi !== null) this.playBell(ctx, midiToFreq(midi + transpose), t, stepDur * 1.5);
      }

      const chord = song.chords[idx];
      if (chord) {
        for (const n of chord) {
          const midi = noteToMidi(n);
          if (midi !== null) this.playChord(ctx, midiToFreq(midi + transpose), t, stepDur * 1.9);
        }
      }

      if (song.kick[idx] === 'x') this.playKick(ctx, t);
      const sn = song.snare[idx];
      if (sn === 's') this.playSnare(ctx, t);
      else if (sn === 'c') this.playClap(ctx, t);

      const h = song.hat[idx];
      if (h === 'h') this.playHat(ctx, t, false);
      else if (h === 'o') this.playHat(ctx, t, true);
      else if (this.finalLap && idx % 2 === 1) this.playHat(ctx, t, false, 0.05);

      const p = song.perc[idx];
      if (p === 'b') this.playBongo(ctx, t, 280, 165);
      else if (p === 'p') this.playBongo(ctx, t, 460, 290);
      else if (p === 'w') this.playBongo(ctx, t, 880, 740, 0.045, 0.08);
    } catch {
      /* BGM synthesis must never interrupt gameplay */
    }
  }

  private playLead(ctx: AudioContext, freq: number, t: number, dur: number, kind: BgmSong['leadType']): void {
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    if (kind === 'marimba') {
      osc.type = 'sine';
      osc2.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc2.frequency.setValueAtTime(freq * 2, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(3400, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.14, dur));
    } else if (kind === 'synth') {
      osc.type = 'sawtooth';
      osc2.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc2.frequency.setValueAtTime(freq * 1.005, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2800, t);
      filter.frequency.exponentialRampToValueAtTime(900, t + Math.max(0.12, dur));
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.16, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.14, dur));
    } else {
      osc.type = 'triangle';
      osc2.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc2.frequency.setValueAtTime(freq, t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.20, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.20, dur));
    }
    const g2 = ctx.createGain();
    g2.gain.value = kind === 'marimba' ? 0.25 : 0.45;
    osc.connect(filter);
    osc2.connect(g2);
    g2.connect(filter);
    filter.connect(gain);
    gain.connect(this.busGain!);
    osc.start(t);
    osc2.start(t);
    osc.stop(t + dur + 0.04);
    osc2.stop(t + dur + 0.04);
  }

  private playBass(ctx: AudioContext, freq: number, t: number, dur: number, kind: BgmSong['bassType']): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = kind === 'synth' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(kind === 'synth' ? 980 : 620, t);
    filter.frequency.exponentialRampToValueAtTime(180, t + Math.max(0.09, dur));
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(kind === 'synth' ? 0.24 : 0.30, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.10, dur));
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.busGain!);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  private playBell(ctx: AudioContext, freq: number, t: number, dur: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.075, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.10, dur));
    osc.connect(gain);
    gain.connect(this.busGain!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private playChord(ctx: AudioContext, freq: number, t: number, dur: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.055, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.10, dur));
    osc.connect(gain);
    gain.connect(this.busGain!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private playKick(ctx: AudioContext, t: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(155, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    gain.gain.setValueAtTime(0.42, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain);
    gain.connect(this.busGain!);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  private playSnare(ctx: AudioContext, t: number): void {
    const buf = this.getNoiseBuffer(ctx);
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1900;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.busGain!);
      src.start(t);
      src.stop(t + 0.12);
    }
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, t);
    osc.frequency.exponentialRampToValueAtTime(120, t + 0.06);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    osc.connect(g);
    g.connect(this.busGain!);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  private playClap(ctx: AudioContext, t: number): void {
    const buf = this.getNoiseBuffer(ctx);
    if (!buf) return;
    for (const dt of [0, 0.011, 0.022]) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1400;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.12, t + dt);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.07);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.busGain!);
      src.start(t + dt);
      src.stop(t + dt + 0.08);
    }
  }

  private playHat(ctx: AudioContext, t: number, open: boolean, amp = 0.08): void {
    const buf = this.getNoiseBuffer(ctx);
    if (!buf) return;
    const dur = open ? 0.11 : 0.038;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(open ? amp : amp * 0.85, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.busGain!);
    src.start(t);
    src.stop(t + dur + 0.01);
  }

  private playBongo(
    ctx: AudioContext,
    t: number,
    fromHz: number,
    toHz: number,
    dur = 0.09,
    amp = 0.13,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fromHz, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, toHz), t + dur);
    gain.gain.setValueAtTime(amp, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.02);
    osc.connect(gain);
    gain.connect(this.busGain!);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }
}
