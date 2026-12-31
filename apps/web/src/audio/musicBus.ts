import { gainForDb } from "./playback";

// Both MP3s carry 120 ms of the opposite side of the loop at each end.
// The loop stays in periodic audio even on decoders that retain encoder delay.
export const tracks = {
  lobby: { url: new URL("./clips/lobby.mp3", import.meta.url), seconds: 125.616 },
  match: { url: new URL("./clips/match.mp3", import.meta.url), seconds: 129.216 },
};
export type Track = keyof typeof tracks;
const GUARD = 0.12;
const CROSSFADE = 1.75;
const QUICK_FADE = 0.045;

interface Loop {
  track: Track;
  source: AudioBufferSourceNode;
  gain: GainNode;
  started: number;
  offset: number;
}

function ramp(param: AudioParam, now: number, to: number, seconds: number) {
  const current = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now).linearRampToValueAtTime(to, now + seconds);
}

export class MusicBus {
  private readonly filter: BiquadFilterNode;
  private readonly focus: GainNode;
  private readonly ducking: GainNode;
  private focused = false;
  private duckStart = 0;
  private duckEnd = 0;
  private current: Loop | null = null;
  private readonly fading = new Set<Loop>();
  private lobbyOffset = 0;

  constructor(
    private readonly context: AudioContext,
    output: AudioNode,
  ) {
    this.filter = context.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = context.sampleRate / 2;
    this.filter.Q.value = -3;
    this.focus = context.createGain();
    this.ducking = context.createGain();
    this.filter.connect(this.focus).connect(this.ducking).connect(output);
  }

  get track() {
    return this.current?.track;
  }

  zoom(open: boolean) {
    if (open === this.focused) return;
    this.focused = open;
    const now = this.context.currentTime;
    const at = now + (open ? 0.5 : 0);
    const frequency = open ? 2200 : this.context.sampleRate / 2;
    this.focus.gain.cancelScheduledValues(now).setTargetAtTime(open ? gainForDb(-3) : 1, at, 0.1);
    this.filter.frequency.cancelScheduledValues(now).setTargetAtTime(frequency, at, 0.1);
  }

  duck(at: number, duration: number) {
    const now = this.context.currentTime;
    const gain = this.ducking.gain;
    // A group of prizes and the result phrase share one release.
    this.duckStart = now >= this.duckEnd ? at : Math.min(at, this.duckStart);
    this.duckEnd = Math.max(this.duckEnd, at + duration);
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(gainForDb(-4.5), Math.max(now, this.duckStart), 0.01);
    gain.setTargetAtTime(1, this.duckEnd, 0.24);
  }

  clearDuck() {
    const now = this.context.currentTime;
    this.duckEnd = now;
    this.ducking.gain.cancelScheduledValues(now).setTargetAtTime(1, now, 0.08);
  }

  start(track: Track, buffer: AudioBuffer) {
    // Keep the old track playing while the replacement downloads and decodes.
    const { context } = this;
    const now = context.currentTime;
    const seconds = this.current ? CROSSFADE : 0.35;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = GUARD;
    source.loopEnd = GUARD + tracks[track].seconds;
    const gain = context.createGain();
    source.connect(gain).connect(this.filter);
    // The masters already carry the intended 2.5 LU difference.
    gain.gain.setValueAtTime(0, now).linearRampToValueAtTime(0.5, now + seconds);
    const offset = track === "lobby" ? this.lobbyOffset : 0;
    source.start(now, GUARD + offset);
    if (this.current) this.fade(this.current, seconds);
    this.current = { track, source, gain, started: now, offset };
  }

  private fade(loop: Loop, seconds: number) {
    const now = this.context.currentTime;
    if (loop.track === "lobby") {
      this.lobbyOffset = (loop.offset + now + seconds - loop.started) % tracks.lobby.seconds;
    }
    ramp(loop.gain.gain, now, 0, seconds);
    this.fading.add(loop);
    loop.source.onended = () => this.fading.delete(loop);
    loop.source.stop(now + seconds);
  }

  stop() {
    // A fast opt-out also silences a track still fading from an earlier switch.
    for (const loop of this.fading) this.fade(loop, QUICK_FADE);
    if (this.current) this.fade(this.current, QUICK_FADE);
    this.current = null;
  }
}
