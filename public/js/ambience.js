/**
 * Zero-KB Procedural Study Ambience Mixer (Web Audio API)
 * Synthesizes 3 calm study atmospheres with 0 external audio files:
 *   - rain: Gentle window rain (filtered pink noise + subtle wind sway)
 *   - fire: Warm fireplace crackle (deep ember rumble + organic soft pops)
 *   - brown: Cozy study brown noise (smooth low-pass Brownian drift)
 * Persists slider levels in localStorage and couples gently with Pomodoro
 * (full set level while focusing, softly ducked during break, silent when muted/0).
 */

const STORAGE_KEY = 'cet_ambience_mixer_v1';

const DEFAULT_STATE = {
  rain: 0,
  fire: 0,
  brown: 0,
  muted: false
};

function clampLevel(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw);
    return {
      rain: clampLevel(parsed?.rain),
      fire: clampLevel(parsed?.fire),
      brown: clampLevel(parsed?.brown),
      muted: Boolean(parsed?.muted)
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function saveState(st) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
  } catch {
    // ignore storage errors
  }
}

class AmbienceMixer {
  constructor() {
    this.state = loadState();
    this.ctx = null;
    this.masterGain = null;
    this.channels = null;
    this.duckFactor = 1.0; // 1.0 during focus/manual, 0.4 during break
    this.running = false;
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    const snap = this.getState();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch {
        // ignore listener errors
      }
    });
  }

  getState() {
    return {
      ...this.state,
      hasActiveLevel: this.state.rain > 0 || this.state.fire > 0 || this.state.brown > 0,
      isAudible:
        !this.state.muted &&
        this.running &&
        (this.state.rain > 0 || this.state.fire > 0 || this.state.brown > 0)
    };
  }

  _ensureGraph() {
    if (this.ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.connect(ctx.destination);

      const sampleRate = ctx.sampleRate || 44100;

      // 1) Window Rain — 4-second looping stereo pink noise through gentle bandpass + soft shelf
      const rainLen = sampleRate * 4;
      const rainBuf = ctx.createBuffer(2, rainLen, sampleRate);
      for (let ch = 0; ch < 2; ch += 1) {
        const out = rainBuf.getChannelData(ch);
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        let b3 = 0;
        let b4 = 0;
        let b5 = 0;
        let b6 = 0;
        for (let i = 0; i < rainLen; i += 1) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
          b6 = white * 0.115926;
        }
      }
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = rainBuf;
      rainSrc.loop = true;

      const rainHp = ctx.createBiquadFilter();
      rainHp.type = 'highpass';
      rainHp.frequency.value = 320;
      const rainLp = ctx.createBiquadFilter();
      rainLp.type = 'lowpass';
      rainLp.frequency.value = 3200;

      const rainGain = ctx.createGain();
      rainGain.gain.setValueAtTime(0, ctx.currentTime);
      rainSrc.connect(rainHp);
      rainHp.connect(rainLp);
      rainLp.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start();

      // 2) Fireplace — warm low ember rumble + sparse crackle impulse loop
      const fireLen = sampleRate * 5;
      const rumbleBuf = ctx.createBuffer(2, fireLen, sampleRate);
      const crackleBuf = ctx.createBuffer(2, fireLen, sampleRate);
      for (let ch = 0; ch < 2; ch += 1) {
        const rumble = rumbleBuf.getChannelData(ch);
        const crackle = crackleBuf.getChannelData(ch);
        let last = 0;
        let popDecay = 0;
        for (let i = 0; i < fireLen; i += 1) {
          const w = Math.random() * 2 - 1;
          last = (last + 0.018 * w) / 1.018;
          rumble[i] = last * 2.4;

          // Organic occasional wood crackle & embers
          if (Math.random() < 0.00028) {
            popDecay = 0.55 + Math.random() * 0.45;
          }
          if (popDecay > 0.002) {
            crackle[i] = (Math.random() * 2 - 1) * popDecay * 0.65;
            popDecay *= 0.978;
          } else {
            crackle[i] = 0;
          }
        }
      }
      const rumbleSrc = ctx.createBufferSource();
      rumbleSrc.buffer = rumbleBuf;
      rumbleSrc.loop = true;
      const rumbleLp = ctx.createBiquadFilter();
      rumbleLp.type = 'lowpass';
      rumbleLp.frequency.value = 165;

      const crackleSrc = ctx.createBufferSource();
      crackleSrc.buffer = crackleBuf;
      crackleSrc.loop = true;
      const crackleBp = ctx.createBiquadFilter();
      crackleBp.type = 'bandpass';
      crackleBp.frequency.value = 2100;
      crackleBp.Q.value = 1.2;

      const fireGain = ctx.createGain();
      fireGain.gain.setValueAtTime(0, ctx.currentTime);
      rumbleSrc.connect(rumbleLp);
      rumbleLp.connect(fireGain);
      crackleSrc.connect(crackleBp);
      crackleBp.connect(fireGain);
      fireGain.connect(master);
      rumbleSrc.start();
      crackleSrc.start();

      // 3) Study Brown Noise — warm deep Brownian blanket
      const brownLen = sampleRate * 4;
      const brownBuf = ctx.createBuffer(2, brownLen, sampleRate);
      for (let ch = 0; ch < 2; ch += 1) {
        const out = brownBuf.getChannelData(ch);
        let last = 0;
        for (let i = 0; i < brownLen; i += 1) {
          const w = Math.random() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          out[i] = last * 1.9;
        }
      }
      const brownSrc = ctx.createBufferSource();
      brownSrc.buffer = brownBuf;
      brownSrc.loop = true;
      const brownLp = ctx.createBiquadFilter();
      brownLp.type = 'lowpass';
      brownLp.frequency.value = 340;

      const brownGain = ctx.createGain();
      brownGain.gain.setValueAtTime(0, ctx.currentTime);
      brownSrc.connect(brownLp);
      brownLp.connect(brownGain);
      brownGain.connect(master);
      brownSrc.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.channels = {
        rain: { gain: rainGain, scale: 0.34 },
        fire: { gain: fireGain, scale: 0.42 },
        brown: { gain: brownGain, scale: 0.36 }
      };
      return true;
    } catch {
      return false;
    }
  }

  _applyGains(rampSec = 0.25) {
    if (!this.ctx || !this.channels || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const hasAny = this.state.rain > 0 || this.state.fire > 0 || this.state.brown > 0;
    const targetMaster = !this.state.muted && this.running && hasAny ? this.duckFactor : 0.0001;

    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.linearRampToValueAtTime(targetMaster, now + rampSec);

    for (const key of ['rain', 'fire', 'brown']) {
      const ch = this.channels[key];
      const norm = this.state[key] / 100;
      const curved = norm * norm * ch.scale; // perceptual loudness curve
      ch.gain.gain.cancelScheduledValues(now);
      ch.gain.gain.setValueAtTime(ch.gain.gain.value, now);
      ch.gain.gain.linearRampToValueAtTime(curved, now + rampSec);
    }

    if (targetMaster <= 0.0002) {
      window.setTimeout(() => {
        const latest = this.getState();
        if (!latest.isAudible && this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }, Math.round(rampSec * 1000) + 120);
    }
  }

  setChannel(channel, level) {
    if (!['rain', 'fire', 'brown'].includes(channel)) return;
    this.state[channel] = clampLevel(level);
    if (this.state[channel] > 0) {
      this.state.muted = false;
      this.running = true;
      if (this._ensureGraph() && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }
    saveState(this.state);
    this._applyGains(0.2);
    this._emit();
  }

  applyPreset(presetName) {
    if (presetName === 'rain-study') {
      this.state = { rain: 52, fire: 14, brown: 24, muted: false };
      this.running = true;
    } else if (presetName === 'winter-hearth') {
      this.state = { rain: 16, fire: 58, brown: 18, muted: false };
      this.running = true;
    } else {
      this.state = { ...this.state, rain: 0, fire: 0, brown: 0, muted: true };
      this.running = false;
    }
    saveState(this.state);
    if (this.running && this._ensureGraph() && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this._applyGains(0.45);
    this._emit();
  }

  toggleMute() {
    this.state.muted = !this.state.muted;
    if (!this.state.muted && (this.state.rain > 0 || this.state.fire > 0 || this.state.brown > 0)) {
      this.running = true;
      if (this._ensureGraph() && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }
    saveState(this.state);
    this._applyGains(0.28);
    this._emit();
    return this.state.muted;
  }

  // Coupled smoothly with Pomodoro phase transitions
  syncWithPomodoro({ running, phase }) {
    const hasAny = this.state.rain > 0 || this.state.fire > 0 || this.state.brown > 0;
    if (!hasAny || this.state.muted) {
      this._applyGains(0.4);
      this._emit();
      return;
    }
    if (running) {
      this.running = true;
      this.duckFactor = phase === 'break' ? 0.38 : 1.0;
      if (this._ensureGraph() && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this._applyGains(0.85);
    } else {
      this.duckFactor = 1.0;
      // Gently fade down when timer pauses if user explicitly started Pomodoro with ambience
      this.running = false;
      this._applyGains(0.55);
    }
    this._emit();
  }
}

export const ambience = new AmbienceMixer();
