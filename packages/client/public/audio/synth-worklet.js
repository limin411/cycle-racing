/**
 * Off-main-thread AudioWorkletProcessor for Cycle Racing v2.
 * Synthesizes continuous wind noise, pedal/ratchet hum, boost jet shimmer,
 * and low-latency percussive/synth voice bursts without main-thread frame drops.
 */

class CycleSynthProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'speedNorm', defaultValue: 0, minValue: 0, maxValue: 2, automationRate: 'k-rate' },
      { name: 'boosting', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'drafting', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'gain', defaultValue: 0.25, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.noiseState = 0x12345678;
    this.lpWind = 0;
    this.lpWind2 = 0;
    this.phaseHum = 0;
    this.phaseBoost = 0;
    this.phaseClick = 0;
    this.voices = [];
    this.port.onmessage = (event) => {
      const msg = event.data;
      if (msg && msg.type === 'tone') {
        this.voices.push({
          freq: Math.max(40, Number(msg.freq) || 440),
          endFreq: Math.max(40, Number(msg.endFreq) || Number(msg.freq) || 440),
          amp: Math.min(0.6, Math.max(0.01, Number(msg.amp) || 0.2)),
          dur: Math.max(0.02, Math.min(2.0, Number(msg.dur) || 0.14)),
          age: 0,
          wave: msg.wave || 'triangle',
          phase: 0,
        });
      }
    };
  }

  nextNoise() {
    // Fast xorshift32 white noise in [-1, 1]
    let x = this.noiseState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.noiseState = x;
    return (x >>> 0) / 0xffffffff * 2 - 1;
  }

  sampleWave(wave, phase) {
    const p = phase - Math.floor(phase);
    if (wave === 'square') return p < 0.5 ? 1 : -1;
    if (wave === 'sawtooth') return p * 2 - 1;
    if (wave === 'triangle') return p < 0.5 ? p * 4 - 1 : 3 - p * 4;
    return Math.sin(p * Math.PI * 2);
  }

  process(_inputs, outputs, parameters) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const ch0 = output[0];
    const ch1 = output[1] || ch0;
    const sr = sampleRate;
    const speedNorm = parameters.speedNorm[0];
    const boosting = parameters.boosting[0];
    const drafting = parameters.drafting[0];
    const master = parameters.gain[0];

    // One-pole wind filter coefficient tracks speed smoothly
    const windCutoff = Math.min(0.45, 0.018 + speedNorm * 0.075 + boosting * 0.14 + drafting * 0.05);
    const windGain = Math.min(0.28, speedNorm * 0.08 + boosting * 0.12 + drafting * 0.05);
    const humFreq = 58 + speedNorm * 110 + boosting * 85;
    const boostFreq = 165 + speedNorm * 140;

    for (let i = 0; i < ch0.length; i += 1) {
      const w = this.nextNoise();
      this.lpWind += windCutoff * (w - this.lpWind);
      this.lpWind2 += windCutoff * 0.65 * (this.lpWind - this.lpWind2);
      const wind = (this.lpWind - this.lpWind2) * windGain * 2.2;

      this.phaseHum = (this.phaseHum + humFreq / sr) % 1;
      this.phaseBoost = (this.phaseBoost + boostFreq / sr) % 1;
      this.phaseClick = (this.phaseClick + (1.5 + speedNorm * 11.5) / sr) % 1;

      const hum = Math.sin(this.phaseHum * Math.PI * 2) * (0.012 + speedNorm * 0.018);
      const boostTone =
        boosting > 0.05
          ? (Math.sin(this.phaseBoost * Math.PI * 2) * 0.6 +
              Math.sin(this.phaseBoost * Math.PI * 4) * 0.4) *
            0.055 *
            boosting
          : 0;
      const ratchet =
        speedNorm > 0.08 && this.phaseClick < 0.04 ? (0.016 * Math.min(1, speedNorm)) : 0;

      let burst = 0;
      for (let v = this.voices.length - 1; v >= 0; v -= 1) {
        const voice = this.voices[v];
        const t = voice.age / voice.dur;
        if (t >= 1) {
          this.voices.splice(v, 1);
          continue;
        }
        const f = voice.freq + (voice.endFreq - voice.freq) * t;
        voice.phase = (voice.phase + f / sr) % 1;
        const env = (1 - t) * Math.min(1, voice.age / 0.008);
        burst += this.sampleWave(voice.wave, voice.phase) * voice.amp * env;
        voice.age += 1 / sr;
      }

      const sample = Math.max(-0.95, Math.min(0.95, (wind + hum + boostTone + ratchet + burst) * master));
      ch0[i] = sample;
      if (ch1 !== ch0) ch1[i] = sample;
    }

    return true;
  }
}

registerProcessor('cycle-synth-processor', CycleSynthProcessor);
