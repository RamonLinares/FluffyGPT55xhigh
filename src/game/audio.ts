type AudioContextConstructor = typeof AudioContext;

export class SoftAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambience: OscillatorNode | null = null;
  private muted = false;

  async unlock(): Promise<void> {
    if (this.context === null) {
      const AudioCtor = (window.AudioContext || window.webkitAudioContext) as AudioContextConstructor;
      this.context = new AudioCtor();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : 0.26;
      this.master.connect(this.context.destination);
      this.startAmbience();
    }
    if (this.context.state !== 'running') {
      await this.context.resume();
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.26, this.context?.currentTime ?? 0, 0.03);
    }
  }

  playQuest(): void {
    this.playTone([659, 880, 1174], 0.55, 'sine', 0.035);
  }

  playJump(): void {
    this.playTone([523, 784], 0.32, 'triangle', 0.024);
  }

  playBoost(): void {
    this.playTone([784, 988, 1318], 0.28, 'triangle', 0.026);
  }

  playPortal(): void {
    this.playTone([392, 523, 784, 1046], 0.9, 'triangle', 0.045);
  }

  playUi(): void {
    this.playTone([880], 0.14, 'sine', 0.018);
  }

  dispose(): void {
    this.ambience?.stop();
    this.context?.close();
    this.context = null;
    this.master = null;
    this.ambience = null;
  }

  private startAmbience(): void {
    if (!this.context || !this.master || this.ambience) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 110;
    gain.gain.value = 0.018;
    oscillator.connect(gain).connect(this.master);
    oscillator.start();
    this.ambience = oscillator;
  }

  private playTone(frequencies: number[], duration: number, type: OscillatorType, volume: number): void {
    if (!this.context || !this.master || this.muted) return;
    const now = this.context.currentTime;
    frequencies.forEach((frequency, index) => {
      const oscillator = this.context!.createOscillator();
      const gain = this.context!.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, now + index * 0.035);
      gain.gain.setValueAtTime(0, now + index * 0.035);
      gain.gain.linearRampToValueAtTime(volume, now + 0.03 + index * 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration + index * 0.04);
      oscillator.connect(gain).connect(this.master!);
      oscillator.start(now + index * 0.035);
      oscillator.stop(now + duration + index * 0.06);
    });
  }
}

declare global {
  interface Window {
    webkitAudioContext?: AudioContextConstructor;
  }
}
