import { QuestKind } from './types';

type AudioContextConstructor = typeof AudioContext;
type AudioGroup = 'sfx' | 'ui';

export class SoftAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private ui: GainNode | null = null;
  private ambience: GainNode | null = null;
  private ambienceSources: AudioScheduledSourceNode[] = [];
  private muted = false;
  private paused = false;

  async unlock(): Promise<void> {
    if (this.context === null) {
      const AudioCtor = (window.AudioContext || window.webkitAudioContext) as AudioContextConstructor;
      this.context = new AudioCtor();
      this.master = this.context.createGain();
      this.sfx = this.context.createGain();
      this.ui = this.context.createGain();
      this.ambience = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : 0.28;
      this.sfx.gain.value = 0.92;
      this.ui.gain.value = 0.72;
      this.ambience.gain.value = 0.74;
      this.sfx.connect(this.master);
      this.ui.connect(this.master);
      this.ambience.connect(this.master);
      this.master.connect(this.context.destination);
      this.startAmbience();
    }
    if (this.context.state !== 'running') {
      await this.context.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.28, this.context.currentTime, 0.03);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (this.ambience && this.context) {
      this.ambience.gain.setTargetAtTime(paused ? 0.12 : 0.74, this.context.currentTime, 0.16);
    }
  }

  playQuest(): void {
    this.playTone([659, 880, 1174, 1568], 0.72, 'sine', 0.032);
    this.playSparkle(0.18, 0.42);
  }

  playJump(): void {
    this.playTone([493, 659], 0.3, 'triangle', 0.022);
  }

  playLand(): void {
    this.playNoise(0.12, 0.018, 720);
  }

  playBoost(): void {
    this.playTone([659, 880, 1174], 0.34, 'triangle', 0.024);
    this.playNoise(0.24, 0.026, 1450);
  }

  playMote(step: number): void {
    const root = [784, 988, 1174][Math.min(2, Math.max(0, step - 1))];
    this.playTone([root, root * 1.5], 0.26, 'sine', 0.026);
  }

  playRitual(kind: QuestKind, step: number, success = true): void {
    if (!success) {
      this.playTone([330, 294], 0.2, 'sine', 0.014, 'ui');
      return;
    }
    const roots: Record<QuestKind, number> = {
      sprout: 523,
      crystal: 698,
      star: 880,
      bell: 587,
      lantern: 440,
    };
    const root = roots[kind] * (1 + Math.max(0, step - 1) * 0.12);
    const type: OscillatorType = kind === 'bell' ? 'sine' : kind === 'crystal' ? 'triangle' : 'sine';
    this.playTone([root, root * 1.25], kind === 'bell' ? 0.58 : 0.36, type, kind === 'bell' ? 0.032 : 0.022);
    if (kind === 'crystal' || kind === 'star') this.playSparkle(0.1, 0.22);
  }

  playPortal(): void {
    this.playTone([261, 392, 523, 784, 1046], 1.25, 'triangle', 0.038);
    this.playNoise(0.8, 0.022, 980);
  }

  playUi(): void {
    this.playTone([880], 0.14, 'sine', 0.016, 'ui');
  }

  dispose(): void {
    this.ambienceSources.forEach((source) => {
      try {
        source.stop();
      } catch {
        // The source may already have ended.
      }
    });
    this.ambienceSources = [];
    void this.context?.close();
    this.context = null;
    this.master = null;
    this.sfx = null;
    this.ui = null;
    this.ambience = null;
  }

  private startAmbience(): void {
    if (!this.context || !this.ambience || this.ambienceSources.length > 0) return;

    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    filter.Q.value = 0.45;
    filter.connect(this.ambience);

    const bedGain = this.context.createGain();
    bedGain.gain.value = 0.016;
    bedGain.connect(filter);
    [110, 164.81, 220].forEach((frequency, index) => {
      const oscillator = this.context!.createOscillator();
      const gain = this.context!.createGain();
      oscillator.type = index === 1 ? 'triangle' : 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.value = index === 0 ? 0.7 : index === 1 ? 0.18 : 0.1;
      oscillator.connect(gain).connect(bedGain);
      oscillator.start();
      this.ambienceSources.push(oscillator);
    });

    const lfo = this.context.createOscillator();
    const lfoGain = this.context.createGain();
    lfo.frequency.value = 0.075;
    lfoGain.gain.value = 0.005;
    lfo.connect(lfoGain).connect(bedGain.gain);
    lfo.start();
    this.ambienceSources.push(lfo);

    const noiseBuffer = this.context.createBuffer(1, this.context.sampleRate * 3, this.context.sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    let last = 0;
    for (let index = 0; index < samples.length; index += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.985 + white * 0.015;
      samples[index] = last * 0.42;
    }
    const wind = this.context.createBufferSource();
    const windGain = this.context.createGain();
    const windFilter = this.context.createBiquadFilter();
    wind.buffer = noiseBuffer;
    wind.loop = true;
    windGain.gain.value = 0.034;
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.7;
    wind.connect(windFilter).connect(windGain).connect(this.ambience);
    wind.start();
    this.ambienceSources.push(wind);
  }

  private playTone(
    frequencies: number[],
    duration: number,
    type: OscillatorType,
    volume: number,
    group: AudioGroup = 'sfx',
  ): void {
    const output = group === 'ui' ? this.ui : this.sfx;
    if (!this.context || !output || this.muted || this.paused) return;
    const now = this.context.currentTime;
    frequencies.forEach((frequency, index) => {
      const oscillator = this.context!.createOscillator();
      const gain = this.context!.createGain();
      const start = now + index * 0.045;
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, start);
      oscillator.frequency.exponentialRampToValueAtTime(frequency * 1.008, start + duration);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain).connect(output);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.04);
    });
  }

  private playSparkle(delay: number, duration: number): void {
    if (!this.context || !this.sfx || this.muted || this.paused) return;
    const now = this.context.currentTime + delay;
    for (let index = 0; index < 4; index += 1) {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      const start = now + index * 0.045;
      oscillator.type = 'sine';
      oscillator.frequency.value = 1200 + index * 340;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.009, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(gain).connect(this.sfx);
      oscillator.start(start);
      oscillator.stop(start + duration + 0.02);
    }
  }

  private playNoise(duration: number, volume: number, cutoff: number): void {
    if (!this.context || !this.sfx || this.muted || this.paused) return;
    const length = Math.max(1, Math.floor(this.context.sampleRate * duration));
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) {
      const envelope = 1 - index / length;
      samples[index] = (Math.random() * 2 - 1) * envelope;
    }
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    gain.gain.value = volume;
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(this.sfx);
    source.start();
  }
}

declare global {
  interface Window {
    webkitAudioContext?: AudioContextConstructor;
  }
}
