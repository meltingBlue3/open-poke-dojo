import type { BattleCue, BattleSound, ResultSound } from "./battleSounds";
import { MusicBus, tracks, type Track } from "./musicBus";
import { playbackPlan, type Playback } from "./playback";

const effects = {
  draw: new URL("./clips/draw.wav", import.meta.url),
  place: new URL("./clips/place.wav", import.meta.url),
  energy: new URL("./clips/energy.wav", import.meta.url),
  hit: new URL("./clips/hit.wav", import.meta.url),
  coin: new URL("./clips/coin.wav", import.meta.url),
  shuffle: new URL("./clips/shuffle.wav", import.meta.url),
  turn: new URL("./clips/turn.wav", import.meta.url),
  ko: new URL("./clips/ko.wav", import.meta.url),
  prize: new URL("./clips/prize.wav", import.meta.url),
  evolve: new URL("./clips/evolve.wav", import.meta.url),
  victory: new URL("./clips/victory.wav", import.meta.url),
  defeat: new URL("./clips/defeat.wav", import.meta.url),
} satisfies Record<BattleSound, URL>;

const ducking = new Set<BattleSound>(["ko", "prize", "evolve", "victory", "defeat"]);

async function decode(context: AudioContext, url: URL, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error("Audio unavailable");
  const data = await response.arrayBuffer();
  signal.throwIfAborted();
  return context.decodeAudioData(data);
}

/** One context per signed-in session, created only in a user gesture. */
export class DojoAudio {
  private readonly context = new AudioContext();
  private readonly master = this.context.createGain();
  private readonly limiter = this.context.createDynamicsCompressor();
  private readonly music = new MusicBus(this.context, this.limiter);
  private track: Track | null = null;
  private readonly loading = new Map<Track, AbortController>();
  private readonly lifetime = new AbortController();
  private readonly clips = new Map<BattleSound, Promise<AudioBuffer>>();
  private readonly voices = new Map<AudioBufferSourceNode, () => void>();
  private generation = 0;
  private paused = false;

  constructor() {
    const { limiter, master } = this;
    limiter.threshold.value = -3;
    limiter.knee.value = 5;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    master.gain.value = 0;
    limiter.connect(master).connect(this.context.destination);
  }

  volume(value: number) {
    const { context, master } = this;
    master.gain.setTargetAtTime(value / 100, context.currentTime, 0.01);
    this.resume();
  }

  resume() {
    if (this.paused || this.context.state !== "running") {
      this.paused = false;
      void this.context.resume().catch(() => {});
    }
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.stopEffects();
    this.master.gain.cancelScheduledValues(this.context.currentTime);
    this.master.gain.value = 0;
    void this.context.suspend().catch(() => {});
  }

  zoom(open: boolean) {
    this.music.zoom(open);
  }

  setMusic(track: Track | null, after?: Promise<void>) {
    if (this.track === track) return;
    this.track = track;
    if (!track || track === this.music.track) {
      this.cancelLoads();
      if (!track) this.music.stop();
      return;
    }
    if (this.loading.has(track)) return;
    const request = new AbortController();
    this.loading.set(track, request);
    const { signal } = request;
    // Decode during the result phrase but wait for its actual end before fading.
    void Promise.all([decode(this.context, tracks[track].url, signal), after])
      .then(([buffer]) => {
        if (signal.aborted) return;
        this.loading.delete(track);
        // On a fast match launch the lobby may still be decoding. Let it fill
        // the gap on a slow connection, but never replace a newer playing loop.
        if (this.track === track) this.cancelLoads();
        else if (this.music.track) return;
        this.music.start(track, buffer);
      })
      .catch(() => {
        if (signal.aborted) return;
        this.loading.delete(track);
        if (this.track === track) this.setMusic(null);
      });
  }

  private cancelLoads() {
    for (const request of this.loading.values()) request.abort();
    this.loading.clear();
  }

  private clip(sound: BattleSound) {
    const cached = this.clips.get(sound);
    if (cached) return cached;
    const task = decode(this.context, effects[sound], this.lifetime.signal);
    this.clips.set(sound, task);
    return task;
  }

  preload() {
    for (const key of Object.keys(effects) as BattleSound[]) {
      void this.clip(key).catch(() => this.clips.delete(key));
    }
  }

  play(sounds: BattleCue[], speed: number) {
    const when = this.context.currentTime;
    const plan = playbackPlan(sounds, speed);
    for (const sound of new Set(plan.map((cue) => cue.sound))) {
      void this.schedule(
        sound,
        plan.filter((cue) => cue.sound === sound),
        when,
      );
    }
  }

  finish(sound: ResultSound, delay: number) {
    return this.schedule(sound, [{ sound, delay, rate: 1, level: 1 }], this.context.currentTime);
  }

  private async schedule(sound: BattleSound, cues: Playback[], when: number) {
    const { context, generation } = this;
    try {
      const buffer = await this.clip(sound);
      if (generation !== this.generation || context.state !== "running") return;
      // A late decode can move a whole deal, never bunch up its first cards.
      const late = context.currentTime - (when + cues[0]!.delay);
      if (late > 0.15) return;
      const base = when + Math.max(0, late);
      await Promise.all(cues.map((cue) => this.startVoice(cue, buffer, base + cue.delay)));
    } catch {
      this.clips.delete(sound);
    }
  }

  private startVoice({ sound, rate, level }: Playback, buffer: AudioBuffer, at: number) {
    if (this.voices.size >= 12 && sound !== "victory" && sound !== "defeat") return;
    const voice = this.context.createBufferSource();
    voice.buffer = buffer;
    voice.playbackRate.value = rate;
    const gain = this.context.createGain();
    gain.gain.value = 0.8 * level;
    voice.connect(gain).connect(this.limiter);
    voice.start(at);
    if (ducking.has(sound)) this.music.duck(at, buffer.duration / rate);
    return new Promise<void>((resolve) => {
      const done = () => {
        this.voices.delete(voice);
        resolve();
      };
      this.voices.set(voice, done);
      voice.onended = done;
    });
  }

  stopEffects() {
    ++this.generation;
    for (const [voice, done] of this.voices) {
      voice.stop();
      done();
    }
    this.music.clearDuck();
  }

  close() {
    this.stopEffects();
    this.lifetime.abort();
    this.cancelLoads();
    this.music.stop();
    const disconnect = () => {
      this.master.disconnect();
      void this.context.close().catch(() => {});
    };
    if (this.context.state !== "running") return disconnect();
    window.setTimeout(disconnect, 60);
  }
}
