/**
 * Feedback audio via Web Audio API (pas de fichiers externes).
 * Sons générés par synthèse : oscillateur + gain enveloppe exponentielle.
 * Nécessite interaction utilisateur pour unlock (politique navigateur).
 *
 * @module game/audio
 */

/**
 * Gestionnaire audio du jeu : glissade, réussite, chute.
 * Lazy-initialise AudioContext au premier unlock().
 */
export class GameAudio {
  private context: AudioContext | null = null;

  /**
   * Crée/lance l'AudioContext (nécessite geste utilisateur).
   * Reprend le contexte s'il était suspendu.
   * À appeler sur premier clic/tap utilisateur.
   */
  unlock(): void {
    if (!this.context) {
      const AudioContextConstructor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextConstructor) this.context = new AudioContextConstructor();
    }
    if (this.context?.state === 'suspended') void this.context.resume();
  }

  /**
   * Joue un ton pur (onde sinusoïdale) avec enveloppe exponentielle.
   * @param frequency Fréquence en Hz
   * @param duration Durée en secondes
   * @param volume Gain initial (0-1)
   */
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

  /** Son de glissade : grave court (180 Hz, 160ms, vol 0.08). */
  slip(): void {
    this.tone(180, 0.16, 0.08);
  }

  /** Son de réussite : deux tons aigus montants (520Hz + 780Hz). */
  success(): void {
    this.tone(520, 0.18, 0.06);
    window.setTimeout(() => this.tone(780, 0.22, 0.05), 120);
  }

  /** Son de chute : grave long (90 Hz, 350ms, vol 0.1). */
  fall(): void {
    this.tone(90, 0.35, 0.1);
  }
}
