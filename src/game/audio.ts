export class GameAudio {
  private context: AudioContext | null = null;

  unlock(): void {
    if (!this.context) {
      const AudioContextConstructor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextConstructor) this.context = new AudioContextConstructor();
    }
    if (this.context?.state === 'suspended') void this.context.resume();
  }

  private tone(frequency: number, duration: number, volume: number): void {
    if (!this.context) return;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.frequency.setValueAtTime(frequency, this.context.currentTime);
    gain.gain.setValueAtTime(volume, this.context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.context.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(this.context.destination);
    oscillator.start();
    oscillator.stop(this.context.currentTime + duration);
  }

  slip(): void {
    this.tone(180, 0.16, 0.08);
  }

  success(): void {
    this.tone(520, 0.18, 0.06);
    window.setTimeout(() => this.tone(780, 0.22, 0.05), 120);
  }

  fall(): void {
    this.tone(90, 0.35, 0.1);
  }
}
