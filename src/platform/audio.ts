import { MUSIC, SOUNDS, type MusicTrack, type SoundName } from './audioAssets';
import type { IAudio, IStorage } from './types';

export interface AudioPlayer {
  play(): void | Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  stop(): void;
  destroy(): void;
  /** 播放速度（音调跟着变）；不支持的环境没有这个方法 */
  setRate?(rate: number): void;
}

export interface AudioBackend {
  create(src: string, loop: boolean, volume: number, onError: (error: unknown) => void): AudioPlayer;
  /** 浏览器直接读取本地资源；微信先下载音乐分包。 */
  loadMusic?(): Promise<void>;
  /** 极轻的一下震动（微信 vibrateShort light）；没有的环境不提供 */
  vibrate?(): void;
}

/** 两次震动至少隔多久：连着合成、交货时不连成一片 */
const VIBRATE_GAP_MS = 60;

const SETTINGS_KEY = 'cat-diary.audio.v1';
type PauseReason = 'hidden' | 'interrupted' | 'ad';

/** 最多一首音乐、三个短音效；下载或播放失败不能打断游戏。 */
export class GameAudio implements IAudio {
  private settings = { music: true, sound: true, haptics: true };
  private vibratedAt = -Infinity;
  private unlocked = false;
  private track: MusicTrack = 'workshop';
  private pauses = new Set<PauseReason>();
  private musicReady: boolean;
  private loading = false;
  private retryAt = 0;
  private bgm: {
    track: MusicTrack;
    player: AudioPlayer;
    seq: number;
    state: 'idle' | 'pending' | 'playing' | 'paused';
  } | null = null;
  private sounds: { sound: SoundName; player: AudioPlayer; at: number }[] = [];
  /** 这一局家里、工作台各放哪首：进游戏时各从曲库里随机抽一首 */
  readonly songs: Readonly<Record<MusicTrack, string>>;

  constructor(
    private readonly backend: AudioBackend,
    private readonly storage: IStorage,
    private readonly now: () => number = Date.now,
    random: () => number = Math.random,
  ) {
    const pick = (list: readonly string[]) => list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
    this.songs = { home: pick(MUSIC.home), workshop: pick(MUSIC.workshop) };
    this.musicReady = !backend.loadMusic;
    try {
      const raw = storage.get(SETTINGS_KEY);
      const saved: unknown = raw ? JSON.parse(raw) : null;
      if (saved && typeof saved === 'object') {
        const s = saved as Record<string, unknown>;
        if (typeof s.music === 'boolean') this.settings.music = s.music;
        if (typeof s.sound === 'boolean') this.settings.sound = s.sound;
        if (typeof s.haptics === 'boolean') this.settings.haptics = s.haptics;
      }
    } catch (e) {
      console.warn('声音设置读取失败，使用默认设置', e);
    }
  }

  get musicEnabled() { return this.settings.music; }
  get soundEnabled() { return this.settings.sound; }
  get hapticsEnabled() { return this.settings.haptics; }

  setHapticsEnabled(enabled: boolean): boolean {
    this.settings.haptics = enabled;
    return this.saveSettings();
  }

  vibrate(): void {
    if (!this.settings.haptics || this.pauses.size > 0 || !this.backend.vibrate) return;
    const at = this.now();
    if (at - this.vibratedAt < VIBRATE_GAP_MS) return;
    this.vibratedAt = at;
    try {
      this.backend.vibrate();
    } catch (e) {
      console.warn('震动失败', e);
    }
  }

  setMusicEnabled(enabled: boolean): boolean {
    this.settings.music = enabled;
    this.syncMusic();
    return this.saveSettings();
  }

  setSoundEnabled(enabled: boolean): boolean {
    this.settings.sound = enabled;
    if (!enabled) this.stopSounds();
    return this.saveSettings();
  }

  unlock(phase: 'start' | 'end' = 'start'): void {
    this.unlocked = true;
    this.syncMusic(phase === 'end');
  }

  setMusic(track: MusicTrack): void {
    this.track = track;
    this.syncMusic();
  }

  pauseBgm(): void { this.setPaused('ad', true); }
  resumeBgm(): void { this.setPaused('ad', false); }

  setPaused(reason: PauseReason, paused: boolean): void {
    if (paused) this.pauses.add(reason);
    else this.pauses.delete(reason);
    if (paused) this.stopSounds();
    this.syncMusic();
  }

  playSound(sound: SoundName, rate = 1): void {
    if (!this.unlocked || !this.settings.sound || this.pauses.size > 0) return;
    const at = this.now();
    let slot = this.sounds.find((s) => s.sound === sound);
    if (slot && at - slot.at < 90) return;
    try {
      if (!slot) {
        if (this.sounds.length === 3) {
          this.sounds.sort((a, b) => a.at - b.at);
          this.sounds.shift()!.player.destroy();
        }
        slot = { sound, at, player: this.backend.create(SOUNDS[sound], false, 0.7, (e) => console.warn('音效播放失败', e)) };
        this.sounds.push(slot);
      } else {
        // 微信的 stop 可能异步完成，重播时直接回到开头。
        slot.player.pause();
        slot.player.seek(0);
      }
      slot.at = at;
      // 每次都设一遍：同一个音效这次升调、下次原速
      try { slot.player.setRate?.(Math.max(0.5, Math.min(2, rate))); } catch { /* 不支持变速就按原速播 */ }
      void Promise.resolve(slot.player.play()).catch((e) => console.warn('音效播放失败', e));
    } catch (e) {
      console.warn('音效播放失败', e);
    }
  }

  private syncMusic(retryPending = false): void {
    if (!this.unlocked || !this.settings.music || this.pauses.size > 0) {
      const bgm = this.bgm;
      if (bgm && bgm.state !== 'paused') {
        ++bgm.seq;
        bgm.state = 'paused';
        try { bgm.player.pause(); } catch (e) {
          bgm.state = 'idle';
          console.warn('音乐暂停失败', e);
        }
      }
      return;
    }
    if (!this.musicReady) {
      if (!this.loading && this.now() >= this.retryAt) {
        this.loading = true;
        void Promise.resolve().then(() => this.backend.loadMusic!()).then(() => {
          this.loading = false;
          this.musicReady = true;
          // 下载时可能已切换场景、静音或进入后台，只按最新状态播放。
          this.syncMusic();
        }, (e) => {
          this.loading = false;
          this.retryAt = this.now() + 3000;
          console.warn('音乐分包下载失败，稍后触摸时重试', e);
        });
      }
      return;
    }
    try {
      if (this.bgm?.track !== this.track) {
        this.bgm?.player.destroy();
        this.bgm = null;
        const track = this.track;
        const player = this.backend.create(this.songs[track], true, 0.3, (e) => {
          if (this.bgm && this.bgm.player === player && this.bgm.state !== 'paused') {
            ++this.bgm.seq;
            this.bgm.state = 'idle';
          }
          console.warn('音乐播放失败', e);
        });
        this.bgm = { track, player, seq: 0, state: 'idle' };
      }
      const bgm = this.bgm;
      if (bgm.state === 'playing' || (bgm.state === 'pending' && !retryPending)) return;
      const seq = ++bgm.seq;
      bgm.state = 'pending';
      const started = bgm.player.play();
      if (started) {
        // 抬手重试、暂停或切歌后，旧 play() 的结果都不再代表当前播放状态。
        void started.then(() => {
          if (this.bgm === bgm && bgm.seq === seq) bgm.state = 'playing';
        }, (e) => {
          if (this.bgm !== bgm || bgm.seq !== seq) return;
          bgm.state = 'idle';
          console.warn('音乐播放失败', e);
        });
      } else if (bgm.seq === seq) {
        bgm.state = 'playing';
      }
    } catch (e) {
      if (this.bgm) this.bgm.state = 'idle';
      console.warn('音乐播放失败', e);
    }
  }

  private stopSounds(): void {
    for (const s of this.sounds) {
      try { s.player.stop(); } catch (e) { console.warn('音效停止失败', e); }
    }
  }

  private saveSettings(): boolean {
    try {
      this.storage.set(SETTINGS_KEY, JSON.stringify(this.settings));
      return true;
    } catch (e) {
      console.warn('声音设置保存失败', e);
      return false;
    }
  }
}
