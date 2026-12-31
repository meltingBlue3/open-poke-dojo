import { CONTACT_MS } from "../hooks/battle/fx/combat";
import type { BattleSound } from "./battleSounds";

const effects = {
  draw: new URL("./clips/draw.wav", import.meta.url),
  place: new URL("./clips/place.wav", import.meta.url),
  energy: new URL("./clips/energy.wav", import.meta.url),
  hit: new URL("./clips/hit.wav", import.meta.url),
  coin: new URL("./clips/coin.wav", import.meta.url),
  shuffle: new URL("./clips/shuffle.wav", import.meta.url),
} satisfies Record<BattleSound, URL>;

const tracks = {
  lobby: new URL("./clips/lobby.mp3", import.meta.url),
  match: new URL("./clips/match.mp3", import.meta.url),
};

type Track = keyof typeof tracks;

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
  private track: Track | null = null;
  private loading = new AbortController();
  private music: { track: Track; source: AudioBufferSourceNode; gain: GainNode } | null = null;

  private readonly lifetime = new AbortController();
  private readonly clips = new Map<BattleSound, Promise<AudioBuffer>>();
  private readonly voices = new Set<AudioBufferSourceNode>();
  private generation = 0;
  private paused = false;

  constructor() {
    this.master.gain.value = 0;
    this.master.connect(this.context.destination);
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

  setMusic(track: Track | null) {
    if (this.track === track) return;
    this.track = track;
    this.loading.abort();
    if (!track) {
      this.fadeOut(0.045);
      return;
    }
    if (this.music?.track === track) return;
    this.loading = new AbortController();
    const { signal } = this.loading;
    void this.startMusic(track, signal).catch(() => {
      if (!signal.aborted) this.fadeOut(0.35);
    });
  }

  private fadeOut(seconds: number) {
    if (!this.music) return;
    const { source, gain } = this.music;
    const now = this.context.currentTime;
    const end = now + seconds;
    const current = gain.gain.value;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(current, now).linearRampToValueAtTime(0, end);
    source.stop(end);
    this.music = null;
  }

  private async startMusic(track: Track, signal: AbortSignal) {
    const context = this.context;
    const buffer = await decode(context, tracks[track], signal);
    if (signal.aborted) return;
    // Leave the outgoing loop intact on slow links until its successor is ready.
    this.fadeOut(0.35);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    source.connect(gain).connect(this.master);
    const level = track === "lobby" ? 0.66 : 0.48;
    const now = context.currentTime;
    gain.gain.setValueAtTime(0, now).linearRampToValueAtTime(level, now + 0.35);
    source.start();
    this.music = { track, source, gain };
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

  play(sounds: BattleSound[], speed: number) {
    const when = this.context.currentTime;
    const generation = this.generation;
    for (const [i, sound] of sounds.entries()) {
      // The hit transient is 20 ms into the clip. Align it with the impact,
      // leaving a little room between different cues from one resolution.
      const delay = sound === "hit" ? Math.max(0, CONTACT_MS * speed - 20) : 95 * i * speed;
      const at = when + delay / 1000;
      void this.clip(sound)
        .then((buffer) => {
          if (this.generation !== generation || this.context.state !== "running") return;
          if (this.context.currentTime > at + 0.15 || this.voices.size >= 4) return;
          const voice = this.context.createBufferSource();
          voice.buffer = buffer;
          const gain = this.context.createGain();
          gain.gain.value = 0.72 / Math.sqrt(1 + this.voices.size);
          voice.connect(gain).connect(this.master);
          voice.onended = () => this.voices.delete(voice);
          voice.start(at);
          this.voices.add(voice);
        })
        .catch(() => this.clips.delete(sound));
    }
  }

  stopEffects() {
    ++this.generation;
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
  }

  close() {
    this.stopEffects();
    this.lifetime.abort();
    this.loading.abort();
    const disconnect = () => {
      this.master.disconnect();
      void this.context.close().catch(() => {});
    };
    if (!this.music || this.context.state !== "running") return disconnect();
    this.fadeOut(0.035);
    window.setTimeout(disconnect, 50);
  }
}
