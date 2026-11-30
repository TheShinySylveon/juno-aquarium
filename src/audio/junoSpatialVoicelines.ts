import * as THREE from 'three';

export interface JunoVoicelineClip {
  id: string;
  text: string;
  audioUrl: string;
  estimatedDurationMs: number;
  /** Optional exact cutoff timestamp in seconds (e.g. trimming 'Oh moons! Not again...' right after 'moons'). */
  trimEndSec?: number;
}

export type VoicelineIntervalId = 'fast' | 'default' | 'calm' | 'off';

export interface VoicelineIntervalOption {
  id: VoicelineIntervalId;
  label: string;
  minMs: number | null;
  maxMs: number | null;
}

export const VOICELINE_INTERVAL_OPTIONS: readonly VoicelineIntervalOption[] = [
  { id: 'fast', label: '5–10s', minMs: 5_000, maxMs: 10_000 },
  { id: 'default', label: '15–30s', minMs: 15_000, maxMs: 30_000 },
  { id: 'calm', label: '30–60s', minMs: 30_000, maxMs: 60_000 },
  { id: 'off', label: 'Off', minMs: null, maxMs: null },
];

/**
 * Dedicated scared voiceline played whenever the user taps on the aquarium glass.
 * Waveform-measured silence between "Oh, moons!" and "Not again..." begins at 1.104s,
 * so trimEndSec = 1.14s (with a 35ms fade-out) cuts off cleanly right after "moons".
 * Source: https://overwatch.weirdgloop.org/w/Juno/Quotes
 */
export const SCARED_OH_MOONS_CLIP: JunoVoicelineClip = {
  id: 'oh-moons',
  text: 'Oh Moons!',
  audioUrl: 'https://overwatch.weirdgloop.org/images/Juno_-_Oh_moons%21_Not_again.ogg?6675e',
  estimatedDurationMs: 1140,
  trimEndSec: 1.14,
};

/**
 * Curated roster of Juno's most popular & fan-favorite Overwatch 2 voicelines from
 * https://overwatch.weirdgloop.org/w/Juno/Quotes
 */
export const JUNO_VOICELINE_CLIPS: readonly JunoVoicelineClip[] = [
  {
    id: 'no-idea',
    text: 'I have no idea what is going on!',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_I_have_no_idea_what_is_going_on.ogg?55898',
    estimatedDurationMs: 2800,
  },
  {
    id: 'chicken-fried-rice',
    text: 'You mean a chicken fried this rice?',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_You_mean_a_chicken_fried_this_rice.ogg?4987a',
    estimatedDurationMs: 2900,
  },
  {
    id: 'apartment-complex',
    text: 'Apartment complex? Well, it does sound complicated.',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_Apartment_complex._Well%2C_it_does_sound_complicated.ogg?5999f',
    estimatedDurationMs: 3700,
  },
  {
    id: 'evil-laugh',
    text: 'Mwahahaha!',
    audioUrl: 'https://overwatch.weirdgloop.org/images/Juno_-_%28evil_laugh%29.ogg?04589',
    estimatedDurationMs: 2800,
  },
  {
    id: 'uh-do-not-panic',
    text: 'Ahh... do not panic!',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_Uh..._do_not_panic.ogg?17df9',
    estimatedDurationMs: 2300,
  },
  {
    id: 'do-not-panic-medic',
    text: 'Do not panic! I will call a medic! But I am a medic... I will call another medic.',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_Do_not_panic%21_I_will_call_a_medic%21_But_I_am_a_medic..._I_will_call_another_medic.ogg?a611d',
    estimatedDurationMs: 5200,
  },
  {
    id: 'chicken-nuggets',
    text: 'I tried the chicken nuggets you suggested. But... why are they shaped like dinosaurs?',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_I_tried_the_chicken_nuggets_you_suggested._But..._why_are_they_shaped_like_dinosaurs.ogg?912c3',
    estimatedDurationMs: 5200,
  },
  {
    id: 'real-horse',
    text: 'I would like to encounter a real horse!',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_%28gasp%29_I_would_like_to_encounter_a_real_horse.ogg?16032',
    estimatedDurationMs: 3200,
  },
  {
    id: 'you-are-purple',
    text: 'Oh, moons! You are purple! Are you feeling unwell?',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_Oh_moons%21_You_are_purple%21_Are_you_feeling_unwell.ogg?0d1c5',
    estimatedDurationMs: 3800,
  },
  {
    id: 'do-not-scare-me',
    text: 'You do not scare me! At all!',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Juno_-_You_do_not_scare_me%21_At_all.ogg?a5b9e',
    estimatedDurationMs: 2900,
  },
];

export const WINTON_EMITTER_ID = -1;

/**
 * Curated Winston voicelines from https://overwatch.weirdgloop.org/w/Winston/Quotes
 * for the Winton aquarium decoration cameo!
 */
export const WINSTON_VOICELINE_CLIPS: readonly JunoVoicelineClip[] = [
  {
    id: 'winton-peanut-butter',
    text: 'Did someone say... peanut butter?',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Winston_-_Did_someone_say_peanut_butter.ogg?90e9e',
    estimatedDurationMs: 2500,
  },
  {
    id: 'winton-diving-in',
    text: 'Excuse me for diving in!',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Winston_-_Excuse_me_for_diving_in.ogg?27c06',
    estimatedDurationMs: 2100,
  },
  {
    id: 'winton-how-embarrassing',
    text: 'How embarrassing!',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Winston_-_How_embarrassing.ogg?a24bd',
    estimatedDurationMs: 1800,
  },
  {
    id: 'winton-greetings',
    text: 'Greetings!',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Winston_-_Greetings.ogg?a481e',
    estimatedDurationMs: 1400,
  },
  {
    id: 'winton-no-banana',
    text: 'No, I do not want a banana.',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Winston_-_No%2C_I_do_not_want_a_banana.ogg?8f2ed',
    estimatedDurationMs: 2400,
  },
  {
    id: 'winton-gorilla-scientist',
    text: "Actually, I'm a gorilla! And a scientist.",
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Winston_-_Actually%2C_I%27m_a_gorilla%21_And_a_scientist.ogg?34860',
    estimatedDurationMs: 2900,
  },
  {
    id: 'winton-curious',
    text: 'Curious...',
    audioUrl:
      'https://overwatch.weirdgloop.org/images/Winston_-_Curious.ogg?1b080',
    estimatedDurationMs: 1500,
  },
];

export interface SpatialVoicelineCallbacks {
  onVoicelineStart: (junoId: number, clip: JunoVoicelineClip, scared: boolean) => void;
  onVoicelineEnd: (junoId: number, clip: JunoVoicelineClip) => void;
}

interface EmitterEntry {
  object: THREE.Object3D;
  audio: THREE.PositionalAudio;
  filter: BiquadFilterNode;
  seq: number;
  endTimerId: number | null;
  staggerTimerId: number | null;
}

/**
 * Slices an AudioBuffer cleanly at `trimEndSec` with a smooth 35ms linear fade-out
 * so edited voicelines (like "Oh, moons!" trimmed before "Not again...") have zero clicks.
 */
function trimAudioBuffer(
  ctx: AudioContext,
  source: AudioBuffer,
  trimEndSec: number,
): AudioBuffer {
  const sampleRate = source.sampleRate;
  const targetSamples = Math.min(source.length, Math.max(1, Math.floor(trimEndSec * sampleRate)));
  const fadeSamples = Math.min(targetSamples, Math.floor(0.035 * sampleRate));

  const trimmed = ctx.createBuffer(source.numberOfChannels, targetSamples, sampleRate);
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const srcData = source.getChannelData(ch);
    const dstData = trimmed.getChannelData(ch);
    dstData.set(srcData.subarray(0, targetSamples));
    const fadeStart = targetSamples - fadeSamples;
    for (let i = 0; i < fadeSamples; i++) {
      const gain = 1 - i / fadeSamples;
      dstData[fadeStart + i] *= gain;
    }
  }
  return trimmed;
}

/**
 * 3D Spatially-mapped voiceline manager for one or more Junos inside the aquarium:
 * - Attaches THREE.AudioListener to the camera.
 * - Attaches an HRTF THREE.PositionalAudio emitter + aquarium glass lowpass filter to each Juno.
 * - Automatically plays a random Juno voiceline on a configurable interval (default 15–30s).
 * - Trims "Oh Moons!" cleanly right after "moons" (1.14s) when startled.
 */
export class JunoSpatialVoicelinePlayer {
  private camera: THREE.Camera;
  private callbacks: SpatialVoicelineCallbacks;

  private listener: THREE.AudioListener;
  private audioLoader = new THREE.AudioLoader();
  private bufferCache = new Map<string, AudioBuffer>();
  private emitters = new Map<number, EmitterEntry>();

  private muted = false;
  private disposed = false;
  private lastRandomClipIndex = -1;
  private lastWintonClipIndex = -1;
  private lastRandomSpeakerId = -1;
  private intervalMinMs: number | null = 15_000;
  private intervalMaxMs: number | null = 30_000;
  private randomTimerId: number | null = null;
  private activeFallbackAudio: HTMLAudioElement | null = null;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientBubbleTimerId: number | null = null;

  constructor(camera: THREE.Camera, callbacks: SpatialVoicelineCallbacks) {
    this.camera = camera;
    this.callbacks = callbacks;

    // 1. Attach 3D AudioListener to the camera
    this.listener = new THREE.AudioListener();
    this.camera.add(this.listener);

    // 2. Fallback speech voice setup
    this.initSpeechFallbackVoice();

    // 3. Unlock Web Audio context on first user gesture
    window.addEventListener('pointerdown', this.unlockAudioContext, { passive: true });
    window.addEventListener('keydown', this.unlockAudioContext, { passive: true });

    // 4. Preload & trim the "Oh Moons!" clip right away for zero-latency glass-tap response
    this.loadClipBuffer(SCARED_OH_MOONS_CLIP).catch(() => {});

    // 5. Start the default 15–30 second random voiceline scheduler
    this.scheduleNextRandom();
  }

  public registerEmitter(junoId: number, headObject: THREE.Object3D): void {
    if (this.emitters.has(junoId) || this.disposed) return;

    const audio = new THREE.PositionalAudio(this.listener);
    audio.panner.panningModel = 'HRTF';
    audio.setDistanceModel('inverse');
    audio.setRefDistance(3.4);
    audio.setRolloffFactor(1.45);
    audio.setMaxDistance(26);
    audio.setDirectionalCone(360, 360, 1);

    // Subtle aquarium glass/water acoustic filter
    const filter = this.listener.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3350;
    filter.Q.value = 0.85;
    audio.setFilter(filter);

    headObject.add(audio);

    this.emitters.set(junoId, {
      object: headObject,
      audio,
      filter,
      seq: 0,
      endTimerId: null,
      staggerTimerId: null,
    });
  }

  public unregisterEmitter(junoId: number): void {
    const entry = this.emitters.get(junoId);
    if (!entry) return;
    this.stopEmitter(entry);
    entry.object.remove(entry.audio);
    this.emitters.delete(junoId);
  }

  public setIntervalOption(intervalId: VoicelineIntervalId): void {
    const opt =
      VOICELINE_INTERVAL_OPTIONS.find((o) => o.id === intervalId) ??
      VOICELINE_INTERVAL_OPTIONS[1];
    this.intervalMinMs = opt.minMs;
    this.intervalMaxMs = opt.maxMs;
    this.scheduleNextRandom();
  }

  private initSpeechFallbackVoice(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const resolve = () => {
      const voices = window.speechSynthesis.getVoices();
      if (!voices.length) return;
      const preferred = ['Samantha', 'Google US English', 'Victoria', 'Karen', 'Zira', 'Aria'];
      for (const name of preferred) {
        const hit = voices.find(
          (v) => v.lang.startsWith('en') && v.name.toLowerCase().includes(name.toLowerCase()),
        );
        if (hit) {
          this.preferredVoice = hit;
          return;
        }
      }
      this.preferredVoice =
        voices.find((v) => v.lang.startsWith('en-US')) ||
        voices.find((v) => v.lang.startsWith('en')) ||
        voices[0] ||
        null;
    };
    resolve();
    window.speechSynthesis.onvoiceschanged = resolve;
  }

  private startAmbientAquarium(): void {
    if (this.disposed || this.ambientSource) return;
    const ctx = this.listener.context;
    if (ctx.state === 'suspended') return;

    // Gentle lowpass-filtered brown-noise water filter hum (3s seamless loop)
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 3;
    const buf = ctx.createBuffer(1, length, sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 1.4;
    }
    // Crossfade tail into head for click-free looping
    const fade = Math.floor(sampleRate * 0.12);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      data[i] = data[i] * t + data[length - fade + i] * (1 - t);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    filter.Q.value = 0.7;

    const gain = ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.042;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.listener.getInput());
    src.start();

    this.ambientSource = src;
    this.ambientGain = gain;
    this.scheduleAmbientBubble();
  }

  private scheduleAmbientBubble(): void {
    if (this.ambientBubbleTimerId !== null) {
      window.clearTimeout(this.ambientBubbleTimerId);
      this.ambientBubbleTimerId = null;
    }
    if (this.disposed) return;

    const delay = 2200 + Math.random() * 4400;
    this.ambientBubbleTimerId = window.setTimeout(() => {
      this.ambientBubbleTimerId = null;
      if (this.disposed) return;
      if (!this.muted && this.listener.context.state === 'running') {
        const ctx = this.listener.context;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const baseFreq = 320 + Math.random() * 240;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.95, now + 0.085);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.018, now + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
        osc.connect(g);
        g.connect(this.listener.getInput());
        osc.start(now);
        osc.stop(now + 0.11);
      }
      this.scheduleAmbientBubble();
    }, delay);
  }

  private unlockAudioContext = (): void => {
    const ctx = this.listener.context;
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => this.startAmbientAquarium())
        .catch(() => {});
    } else {
      this.startAmbientAquarium();
    }
  };

  private loadClipBuffer(clip: JunoVoicelineClip): Promise<AudioBuffer> {
    const cacheKey = `${clip.audioUrl}#${clip.trimEndSec ?? 'full'}`;
    const cached = this.bufferCache.get(cacheKey);
    if (cached) return Promise.resolve(cached);

    return new Promise((resolve, reject) => {
      this.audioLoader.load(
        clip.audioUrl,
        (rawBuffer) => {
          const finalBuffer =
            clip.trimEndSec !== undefined && rawBuffer.duration > clip.trimEndSec
              ? trimAudioBuffer(this.listener.context, rawBuffer, clip.trimEndSec)
              : rawBuffer;
          this.bufferCache.set(cacheKey, finalBuffer);
          resolve(finalBuffer);
        },
        undefined,
        (err) => reject(err),
      );
    });
  }

  private clearRandomTimer(): void {
    if (this.randomTimerId !== null) {
      window.clearTimeout(this.randomTimerId);
      this.randomTimerId = null;
    }
  }

  public scheduleNextRandom(): void {
    this.clearRandomTimer();
    if (this.disposed || this.intervalMinMs === null || this.intervalMaxMs === null) return;

    const delayMs =
      this.intervalMinMs + Math.random() * (this.intervalMaxMs - this.intervalMinMs);

    this.randomTimerId = window.setTimeout(() => {
      this.randomTimerId = null;
      if (this.disposed) return;
      this.playRandomVoiceline();
    }, delayMs);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.listener.setMasterVolume(muted ? 0 : 1);
    if (this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(
        muted ? 0 : 0.042,
        this.listener.context.currentTime,
        0.08,
      );
    }
    if (muted) {
      this.stopAllEmitters();
    }
  }

  private stopEmitter(entry: EmitterEntry): void {
    if (entry.endTimerId !== null) {
      window.clearTimeout(entry.endTimerId);
      entry.endTimerId = null;
    }
    if (entry.staggerTimerId !== null) {
      window.clearTimeout(entry.staggerTimerId);
      entry.staggerTimerId = null;
    }
    if (entry.audio.isPlaying) {
      try {
        entry.audio.stop();
      } catch {
        // Ignore
      }
    }
  }

  private stopAllEmitters(): void {
    this.emitters.forEach((entry) => this.stopEmitter(entry));
    if (this.activeFallbackAudio) {
      try {
        this.activeFallbackAudio.pause();
        this.activeFallbackAudio.currentTime = 0;
      } catch {
        // Ignore
      }
      this.activeFallbackAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
  }

  private pickRandomEmitterId(): number | null {
    const ids = Array.from(this.emitters.keys()).filter((id) => id !== WINTON_EMITTER_ID);
    if (ids.length === 0) return null;
    if (ids.length === 1) return ids[0];
    let pick = ids[Math.floor(Math.random() * ids.length)];
    if (pick === this.lastRandomSpeakerId) {
      const idx = (ids.indexOf(pick) + 1) % ids.length;
      pick = ids[idx];
    }
    this.lastRandomSpeakerId = pick;
    return pick;
  }

  /**
   * Plays one of Winston's iconic voicelines spatially from the Winton decoration.
   */
  public playWintonVoiceline(): void {
    if (this.disposed || WINSTON_VOICELINE_CLIPS.length === 0) return;
    if (!this.emitters.has(WINTON_EMITTER_ID)) return;

    let idx = Math.floor(Math.random() * WINSTON_VOICELINE_CLIPS.length);
    if (idx === this.lastWintonClipIndex && WINSTON_VOICELINE_CLIPS.length > 1) {
      idx = (idx + 1) % WINSTON_VOICELINE_CLIPS.length;
    }
    this.lastWintonClipIndex = idx;

    this.stopAllEmitters();
    this.playClipOnEmitter(WINTON_EMITTER_ID, WINSTON_VOICELINE_CLIPS[idx], false, 1.0);
    this.scheduleNextRandom();
  }

  /**
   * Plays a specific Juno voiceline by clip ID spatially from the given Juno.
   */
  public playSpecificVoiceline(junoId: number, clipId: string): void {
    if (this.disposed || !this.emitters.has(junoId)) return;
    const clip = JUNO_VOICELINE_CLIPS.find((c) => c.id === clipId);
    if (!clip) return;
    this.stopAllEmitters();
    this.playClipOnEmitter(junoId, clip, false, 1.0);
    this.scheduleNextRandom();
  }

  /**
   * Picks a random non-repeating voiceline and plays it spatially from a random Juno
   * (or occasionally from Winton!) in the aquarium.
   */
  public playRandomVoiceline(preferredJunoId?: number): void {
    if (this.disposed || JUNO_VOICELINE_CLIPS.length === 0) return;

    if (preferredJunoId === WINTON_EMITTER_ID) {
      this.playWintonVoiceline();
      return;
    }

    // ~24% chance for Winton to chime in during unprompted/random voicelines!
    if (
      preferredJunoId === undefined &&
      this.emitters.has(WINTON_EMITTER_ID) &&
      Math.random() < 0.24
    ) {
      this.playWintonVoiceline();
      return;
    }

    const speakerId =
      preferredJunoId !== undefined && this.emitters.has(preferredJunoId)
        ? preferredJunoId
        : this.pickRandomEmitterId();
    if (speakerId === null) return;

    let idx = Math.floor(Math.random() * JUNO_VOICELINE_CLIPS.length);
    if (idx === this.lastRandomClipIndex && JUNO_VOICELINE_CLIPS.length > 1) {
      idx = (idx + 1) % JUNO_VOICELINE_CLIPS.length;
    }
    this.lastRandomClipIndex = idx;

    this.stopAllEmitters();
    this.playClipOnEmitter(speakerId, JUNO_VOICELINE_CLIPS[idx], false, 1.0);
    this.scheduleNextRandom();
  }

  /**
   * Triggers the trimmed "Oh Moons!" voiceline spatially from the startled Juno(s).
   * If multiple Junos are in the tank, staggers up to 3 voices slightly so they sound like a startled chorus.
   */
  public playScaredChorus(orderedJunoIds: number[]): void {
    if (this.disposed || orderedJunoIds.length === 0) return;
    this.stopAllEmitters();

    // Play audio on up to 3 closest Junos with subtle natural stagger & slight detune
    const activeIds = orderedJunoIds.slice(0, 3);
    activeIds.forEach((junoId, index) => {
      const entry = this.emitters.get(junoId);
      if (!entry) return;
      const delayMs = index === 0 ? 0 : 75 + index * 95;
      const volumeScale = index === 0 ? 1.12 : Math.max(0.55, 0.85 - index * 0.16);
      const playbackRate = index === 0 ? 1.0 : 0.96 + (index % 2) * 0.08;

      if (delayMs === 0) {
        this.playClipOnEmitter(junoId, SCARED_OH_MOONS_CLIP, true, volumeScale, playbackRate);
      } else {
        entry.staggerTimerId = window.setTimeout(() => {
          entry.staggerTimerId = null;
          if (!this.disposed) {
            this.playClipOnEmitter(junoId, SCARED_OH_MOONS_CLIP, true, volumeScale, playbackRate);
          }
        }, delayMs);
      }
    });

    this.scheduleNextRandom();
  }

  private playClipOnEmitter(
    junoId: number,
    clip: JunoVoicelineClip,
    scared: boolean,
    volumeScale: number,
    playbackRate = 1.0,
  ): void {
    const entry = this.emitters.get(junoId);
    if (!entry) return;

    this.stopEmitter(entry);
    const seq = ++entry.seq;

    this.callbacks.onVoicelineStart(junoId, clip, scared);

    const finishClip = () => {
      if (this.disposed || entry.seq !== seq) return;
      this.callbacks.onVoicelineEnd(junoId, clip);
    };

    if (this.muted) {
      entry.endTimerId = window.setTimeout(finishClip, clip.estimatedDurationMs);
      return;
    }

    const ctx = this.listener.context;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    this.loadClipBuffer(clip)
      .then((buffer) => {
        if (this.disposed || entry.seq !== seq || this.muted) return;

        entry.filter.frequency.setValueAtTime(
          scared ? 4100 : 3350,
          this.listener.context.currentTime,
        );

        if (entry.audio.isPlaying) {
          entry.audio.stop();
        }
        entry.audio.setBuffer(buffer);
        entry.audio.setPlaybackRate(playbackRate);
        entry.audio.setVolume(volumeScale * (scared ? 1.05 : 0.95));
        entry.audio.play();

        const durationMs = Math.max(700, (buffer.duration / playbackRate) * 1000);
        entry.endTimerId = window.setTimeout(finishClip, durationMs);
      })
      .catch(() => {
        if (this.disposed || entry.seq !== seq || this.muted) return;
        this.playNonSpatialFallback(entry, seq, clip, scared, finishClip);
      });
  }

  private playNonSpatialFallback(
    entry: EmitterEntry,
    seq: number,
    clip: JunoVoicelineClip,
    scared: boolean,
    onDone: () => void,
  ): void {
    const audio = new Audio(clip.audioUrl);
    audio.crossOrigin = 'anonymous';
    audio.volume = scared ? 0.92 : 0.8;
    this.activeFallbackAudio = audio;

    let trimTimer: number | null = null;
    let fellBackToSpeech = false;

    const cleanupTrim = () => {
      if (trimTimer !== null) {
        window.clearTimeout(trimTimer);
        trimTimer = null;
      }
    };

    const runSpeech = () => {
      cleanupTrim();
      if (fellBackToSpeech || this.muted || this.disposed || entry.seq !== seq) return;
      fellBackToSpeech = true;
      if ('speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(clip.text);
          if (this.preferredVoice) u.voice = this.preferredVoice;
          u.lang = 'en-US';
          u.pitch = scared ? 1.46 : 1.24;
          u.rate = scared ? 1.16 : 1.04;
          u.volume = scared ? 0.9 : 0.78;
          u.onend = () => onDone();
          window.speechSynthesis.speak(u);
          return;
        } catch {
          // Ignore
        }
      }
      entry.endTimerId = window.setTimeout(onDone, clip.estimatedDurationMs);
    };

    audio.onended = () => {
      cleanupTrim();
      if (this.activeFallbackAudio === audio) {
        this.activeFallbackAudio = null;
      }
      onDone();
    };
    audio.onerror = runSpeech;

    audio
      .play()
      .then(() => {
        if (clip.trimEndSec !== undefined) {
          trimTimer = window.setTimeout(() => {
            try {
              audio.pause();
              audio.currentTime = 0;
            } catch {
              // Ignore
            }
            if (this.activeFallbackAudio === audio) {
              this.activeFallbackAudio = null;
            }
            onDone();
          }, clip.trimEndSec * 1000);
        }
      })
      .catch((err: unknown) => {
        const name = err instanceof Error ? err.name : '';
        if (name !== 'NotAllowedError') {
          runSpeech();
        } else {
          entry.endTimerId = window.setTimeout(onDone, clip.estimatedDurationMs);
        }
      });
  }

  /**
   * Plays a procedural 3D-spatialized glass tap + underwater thump at the exact 3D glass hit point.
   */
  public playGlassTapAt(worldPoint: THREE.Vector3): void {
    if (this.muted || this.disposed) return;
    const ctx = this.listener.context;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 3.5;
    panner.rolloffFactor = 1.2;
    panner.positionX.setValueAtTime(worldPoint.x, now);
    panner.positionY.setValueAtTime(worldPoint.y, now);
    panner.positionZ.setValueAtTime(worldPoint.z, now);
    panner.connect(this.listener.getInput());

    // 1. Crisp glass ping harmonic
    const ping1 = ctx.createOscillator();
    const ping1Gain = ctx.createGain();
    ping1.type = 'sine';
    ping1.frequency.setValueAtTime(2440, now);
    ping1.frequency.exponentialRampToValueAtTime(1690, now + 0.055);
    ping1Gain.gain.setValueAtTime(0.0001, now);
    ping1Gain.gain.linearRampToValueAtTime(0.24, now + 0.003);
    ping1Gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    ping1.connect(ping1Gain);
    ping1Gain.connect(panner);
    ping1.start(now);
    ping1.stop(now + 0.1);

    // 2. Glass overtone click
    const ping2 = ctx.createOscillator();
    const ping2Gain = ctx.createGain();
    ping2.type = 'triangle';
    ping2.frequency.setValueAtTime(4020, now);
    ping2.frequency.exponentialRampToValueAtTime(3280, now + 0.035);
    ping2Gain.gain.setValueAtTime(0.0001, now);
    ping2Gain.gain.linearRampToValueAtTime(0.11, now + 0.002);
    ping2Gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);
    ping2.connect(ping2Gain);
    ping2Gain.connect(panner);
    ping2.start(now);
    ping2.stop(now + 0.052);

    // 3. Muffled underwater tank resonance thump
    const thump = ctx.createOscillator();
    const thumpFilter = ctx.createBiquadFilter();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(195, now);
    thump.frequency.exponentialRampToValueAtTime(64, now + 0.17);
    thumpFilter.type = 'lowpass';
    thumpFilter.frequency.setValueAtTime(310, now);
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(0.28, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
    thump.connect(thumpFilter);
    thumpFilter.connect(thumpGain);
    thumpGain.connect(panner);
    thump.start(now);
    thump.stop(now + 0.21);

    // 4. Startled bubble bloop
    const bubble = ctx.createOscillator();
    const bubbleGain = ctx.createGain();
    bubble.type = 'sine';
    bubble.frequency.setValueAtTime(360, now + 0.06);
    bubble.frequency.exponentialRampToValueAtTime(790, now + 0.15);
    bubbleGain.gain.setValueAtTime(0.0001, now + 0.06);
    bubbleGain.gain.linearRampToValueAtTime(0.075, now + 0.08);
    bubbleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    bubble.connect(bubbleGain);
    bubbleGain.connect(panner);
    bubble.start(now + 0.06);
    bubble.stop(now + 0.18);

    window.setTimeout(() => {
      try {
        panner.disconnect();
      } catch {
        // Ignore
      }
    }, 280);
  }

  /**
   * Plays cute synthesized 3D sound effects for clickable Overwatch props & feeding snacks.
   */
  public playPropSfx(
    kind: 'pachimari' | 'lootbox' | 'turret' | 'snack-drop' | 'snack-catch',
    worldPoint: THREE.Vector3,
  ): void {
    if (this.muted || this.disposed) return;
    const ctx = this.listener.context;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 3.5;
    panner.rolloffFactor = 1.2;
    panner.positionX.setValueAtTime(worldPoint.x, now);
    panner.positionY.setValueAtTime(worldPoint.y, now);
    panner.positionZ.setValueAtTime(worldPoint.z, now);
    panner.connect(this.listener.getInput());

    if (kind === 'pachimari') {
      // Iconic cute double Pachimari squeak!
      for (const offset of [0, 0.13]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(980, now + offset);
        osc.frequency.exponentialRampToValueAtTime(1620, now + offset + 0.055);
        osc.frequency.exponentialRampToValueAtTime(1180, now + offset + 0.1);
        g.gain.setValueAtTime(0.0001, now + offset);
        g.gain.linearRampToValueAtTime(0.14, now + offset + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.11);
        osc.connect(g);
        g.connect(panner);
        osc.start(now + offset);
        osc.stop(now + offset + 0.12);
      }
    } else if (kind === 'lootbox') {
      // Sparkly ascending Overwatch Loot Box arpeggio chime!
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const t = now + i * 0.065;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
        osc.connect(g);
        g.connect(panner);
        osc.start(t);
        osc.stop(t + 0.26);
      });
    } else if (kind === 'turret') {
      // Symmetra hard-light beam hum pulse
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(840, now);
      filter.frequency.exponentialRampToValueAtTime(1420, now + 0.18);
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.22);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.09, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(filter);
      filter.connect(g);
      g.connect(panner);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (kind === 'snack-drop') {
      // Soft water plop
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.09);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.09, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(g);
      g.connect(panner);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (kind === 'snack-catch') {
      // Happy chime pop when a Juno catches a snack!
      const notes = [659.25, 987.77];
      notes.forEach((freq, i) => {
        const t = now + i * 0.06;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.11, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        osc.connect(g);
        g.connect(panner);
        osc.start(t);
        osc.stop(t + 0.18);
      });
    }

    window.setTimeout(() => {
      try {
        panner.disconnect();
      } catch {
        // Ignore
      }
    }, 520);
  }

  public dispose(): void {
    this.disposed = true;
    this.clearRandomTimer();
    if (this.ambientBubbleTimerId !== null) {
      window.clearTimeout(this.ambientBubbleTimerId);
      this.ambientBubbleTimerId = null;
    }
    try {
      this.ambientSource?.stop();
      this.ambientSource?.disconnect();
    } catch {
      // Ignore
    }
    this.ambientSource = null;
    this.ambientGain = null;
    this.stopAllEmitters();
    window.removeEventListener('pointerdown', this.unlockAudioContext);
    window.removeEventListener('keydown', this.unlockAudioContext);

    this.emitters.forEach((entry) => entry.object.remove(entry.audio));
    this.emitters.clear();
    this.camera.remove(this.listener);
    this.bufferCache.clear();
  }
}
