export type AmbientPreset = 'off' | 'rain' | 'library' | 'warmth';

export interface AmbientAudioState {
  preset: AmbientPreset;
  volume: number;
  isPlaying: boolean;
  supported: boolean;
}

const FADE_SECONDS = 0.25;

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let activeNodes: AudioNode[] = [];
let activeSources: AudioBufferSourceNode[] = [];
let activeOscillators: OscillatorNode[] = [];
let stopTimer: number | null = null;

let currentPreset: AmbientPreset = 'off';
let currentVolume = 0.45;
let isPlaying = false;

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 0.45;
  return Math.min(1, Math.max(0, v));
}

function ensureContext(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!ctx || ctx.state === 'closed') {
    try {
      ctx = new Ctor();
    } catch {
      ctx = null;
      return null;
    }
  }
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

function cleanupActiveNodes(): void {
  for (const src of activeSources) {
    try {
      src.stop();
      src.disconnect();
    } catch {
      // Ignore already stopped sources
    }
  }
  for (const osc of activeOscillators) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // Ignore already stopped oscillators
    }
  }
  for (const node of activeNodes) {
    try {
      node.disconnect();
    } catch {
      // Ignore disconnect errors
    }
  }
  activeSources = [];
  activeOscillators = [];
  activeNodes = [];
}

function createNoiseBuffer(
  audioCtx: AudioContext,
  kind: Exclude<AmbientPreset, 'off'>,
): AudioBuffer {
  const durationSec = 4;
  const length = Math.max(1, Math.floor(audioCtx.sampleRate * durationSec));
  const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);

  if (kind === 'rain') {
    for (let i = 0; i < length; i++) {
      // White noise with subtle sparse droplet spikes
      const base = Math.random() * 2 - 1;
      const droplet = Math.random() < 0.0025 ? (Math.random() * 2 - 1) * 1.4 : 0;
      data[i] = Math.max(-1, Math.min(1, base * 0.45 + droplet * 0.35));
    }
  } else if (kind === 'library') {
    // Paul Kellet's pink noise approximation
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
      data[i] = Math.max(-1, Math.min(1, pink));
    }
  } else {
    // Brownian noise for warm hearth rumble
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = Math.max(-1, Math.min(1, lastOut * 2.6));
    }
  }

  return buffer;
}

function buildGraph(audioCtx: AudioContext, preset: Exclude<AmbientPreset, 'off'>): void {
  cleanupActiveNodes();

  const source = audioCtx.createBufferSource();
  source.buffer = createNoiseBuffer(audioCtx, preset);
  source.loop = true;

  const gain = audioCtx.createGain();
  const now = audioCtx.currentTime;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(Math.max(0.0001, currentVolume), now + FADE_SECONDS);

  if (preset === 'rain') {
    const bandpass = audioCtx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1150;
    bandpass.Q.value = 0.65;

    const lfoGain = audioCtx.createGain();
    lfoGain.gain.value = 0.85;

    const lfo = audioCtx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.24;

    const lfoDepth = audioCtx.createGain();
    lfoDepth.gain.value = 0.12;

    lfo.connect(lfoDepth);
    lfoDepth.connect(lfoGain.gain);

    source.connect(bandpass);
    bandpass.connect(lfoGain);
    lfoGain.connect(gain);
    gain.connect(audioCtx.destination);

    lfo.start();
    activeOscillators.push(lfo);
    activeNodes.push(bandpass, lfoGain, lfoDepth, gain);
  } else if (preset === 'library') {
    const lowpass = audioCtx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1700;
    lowpass.Q.value = 0.5;

    source.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(audioCtx.destination);

    activeNodes.push(lowpass, gain);
  } else {
    const lowpass = audioCtx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 280;
    lowpass.Q.value = 0.7;

    source.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(audioCtx.destination);

    activeNodes.push(lowpass, gain);
  }

  source.start();
  activeSources.push(source);
  masterGain = gain;
}

export function startAmbientAudio(preset?: Exclude<AmbientPreset, 'off'>): AmbientAudioState {
  if (stopTimer !== null) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }

  const targetPreset: Exclude<AmbientPreset, 'off'> =
    preset ?? (currentPreset === 'off' ? 'rain' : currentPreset);
  currentPreset = targetPreset;

  const audioCtx = ensureContext();
  if (!audioCtx) {
    isPlaying = false;
    return getAmbientAudioState();
  }

  try {
    buildGraph(audioCtx, targetPreset);
    isPlaying = true;
  } catch {
    cleanupActiveNodes();
    isPlaying = false;
  }

  return getAmbientAudioState();
}

export function stopAmbientAudio(): AmbientAudioState {
  currentPreset = 'off';
  isPlaying = false;

  if (stopTimer !== null) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }

  if (ctx && masterGain) {
    try {
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
      masterGain.gain.linearRampToValueAtTime(0.0001, now + FADE_SECONDS);
    } catch {
      // Ignore Web Audio scheduling errors
    }
    stopTimer = window.setTimeout(() => {
      cleanupActiveNodes();
      masterGain = null;
      stopTimer = null;
    }, Math.ceil(FADE_SECONDS * 1000) + 20);
  } else {
    cleanupActiveNodes();
    masterGain = null;
  }

  return getAmbientAudioState();
}

export function setAmbientPreset(preset: AmbientPreset): AmbientAudioState {
  if (preset === 'off') {
    return stopAmbientAudio();
  }
  return startAmbientAudio(preset);
}

export function setAmbientVolume(volume: number): AmbientAudioState {
  currentVolume = clampVolume(volume);
  if (ctx && masterGain && isPlaying) {
    try {
      const now = ctx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
      masterGain.gain.linearRampToValueAtTime(Math.max(0.0001, currentVolume), now + 0.08);
    } catch {
      // Ignore Web Audio scheduling errors
    }
  }
  return getAmbientAudioState();
}

export function getAmbientAudioState(): AmbientAudioState {
  return {
    preset: currentPreset,
    volume: currentVolume,
    isPlaying,
    supported: getAudioContextCtor() !== null,
  };
}
