/**
 * Procedural Web Audio synthesizer for AETHERIA RUN.
 * Zero external MP3/WAV dependencies; respects settings and unlocks on user gesture.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private volume = 0.7;

  public configure(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType,
    gainPeak: number,
    delaySec = 0,
    endFreq?: number
  ): void {
    if (!this.enabled || this.volume <= 0.01) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + durationSec);
    }

    const scaledGain = gainPeak * this.volume;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, scaledGain), now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  public playFootstep(): void {
    const pitchJitter = 0.92 + Math.random() * 0.16;
    this.playTone(105 * pitchJitter, 0.06, 'triangle', 0.06);
  }

  public playJump(): void {
    this.playTone(260, 0.18, 'sine', 0.16, 0, 540);
  }

  public playLand(): void {
    this.playTone(115, 0.09, 'triangle', 0.12, 0, 68);
  }

  public playDodge(): void {
    this.playTone(320, 0.1, 'triangle', 0.11, 0, 440);
  }

  public playSlide(): void {
    this.playTone(210, 0.16, 'sine', 0.11, 0, 125);
  }

  public playCrystalCollect(): void {
    this.playTone(659.25, 0.16, 'sine', 0.17, 0);
    this.playTone(987.77, 0.22, 'sine', 0.15, 0.05);
  }

  public playCrash(): void {
    this.playTone(180, 0.35, 'sawtooth', 0.18, 0, 52);
    this.playTone(120, 0.42, 'triangle', 0.2, 0.05, 42);
  }

  public playCalibrationConfirm(): void {
    this.playTone(523.25, 0.22, 'sine', 0.14, 0);
    this.playTone(783.99, 0.32, 'sine', 0.14, 0.1);
  }
}

export const soundEngine = new SoundEngine();
