import type { AdPlayResult, AdSlot, RemoteConfig } from '../../core';
import type { MusicTrack, SoundName } from '../audioAssets';
import type { AnalyticsEvent, IAdPlayer, IAnalytics, IAudio, ICloudSave, IRemoteConfig, IShare, IStorage, Platform, ShareCard, SaveAlbumResult } from '../types';

/** 假广告：不播放视频，按预设结果返回。可在调试面板切换三种结果 */
export class MockAdPlayer implements IAdPlayer {
  outcome: 'ended' | 'closed' | 'noAd' | 'failed' = 'ended';
  plays = 0;

  constructor(private readonly wait: () => Promise<void> = () => Promise.resolve()) {}

  init(): void {}

  isReady(_slot: AdSlot): boolean {
    return this.outcome !== 'noAd';
  }

  async play(_slot: AdSlot): Promise<AdPlayResult> {
    this.plays += 1;
    await this.wait();
    if (this.outcome === 'ended') return 'ended';
    if (this.outcome === 'closed') return 'closed';
    return 'failed';
  }
}

export class MemoryStorage implements IStorage {
  private data = new Map<string, string>();
  get(key: string) {
    return this.data.get(key) ?? null;
  }
  set(key: string, value: string) {
    this.data.set(key, value);
  }
  remove(key: string) {
    this.data.delete(key);
  }
}

export class MemoryCloudSave implements ICloudSave {
  data: string | null = null;
  async load() {
    return this.data;
  }
  async save(data: string) {
    this.data = data;
  }
}

export class StaticRemoteConfig implements IRemoteConfig {
  constructor(private readonly config: RemoteConfig = {}) {}
  async fetch() {
    return this.config;
  }
}

/** 把埋点记在内存里，测试和调试面板可以查看 */
export class MemoryAnalytics implements IAnalytics {
  readonly events: { event: AnalyticsEvent; props: Record<string, unknown> }[] = [];
  track(event: AnalyticsEvent, props: Record<string, unknown>) {
    this.events.push({ event, props });
  }
}

export class MockAudio implements IAudio {
  playing = true;
  musicEnabled = true;
  soundEnabled = true;
  hapticsEnabled = true;
  track: MusicTrack = 'workshop';
  readonly sounds: SoundName[] = [];
  /** 每次播放的速度（和 sounds 一一对应） */
  readonly rates: number[] = [];
  vibrations = 0;
  unlocked = false;
  unlock() { this.unlocked = true; }
  setMusic(track: MusicTrack) { this.track = track; }
  playSound(sound: SoundName, rate = 1) {
    if (this.unlocked && this.soundEnabled) {
      this.sounds.push(sound);
      this.rates.push(rate);
    }
  }
  vibrate() {
    if (this.hapticsEnabled) this.vibrations++;
  }
  setHapticsEnabled(enabled: boolean) {
    this.hapticsEnabled = enabled;
    return true;
  }
  setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    this.playing = enabled;
    return true;
  }
  setSoundEnabled(enabled: boolean) {
    this.soundEnabled = enabled;
    return true;
  }
  pauseBgm() {
    this.playing = false;
  }
  resumeBgm() {
    this.playing = this.musicEnabled;
  }
}

/** 假分享：记下设置的默认卡片和每次分享，测试和调试面板可以查看 */
export class MockShare implements IShare {
  private card: ShareCard | (() => ShareCard) | null = null;
  readonly shared: ShareCard[] = [];
  renderCalls = 0;
  failRender = false;
  /** 「存成明信片」：存过的图片和下一次返回的结果（测试里改它模拟拒绝权限等） */
  readonly savedToAlbum: string[] = [];
  saveResult: SaveAlbumResult = 'saved';
  constructor(readonly available = true) {}
  saveToAlbum(filePath: string): Promise<SaveAlbumResult> {
    if (this.saveResult === 'saved') this.savedToAlbum.push(filePath);
    return Promise.resolve(this.saveResult);
  }
  renderImage(_width: number, _height: number, _draw: (ctx: CanvasRenderingContext2D) => void): string | null {
    this.renderCalls++;
    return this.failRender ? null : `mock://card/${this.renderCalls}`;
  }
  get defaultCard(): ShareCard | null {
    return typeof this.card === 'function' ? this.card() : this.card;
  }
  setDefault(card: ShareCard | (() => ShareCard)) {
    this.card = card;
  }
  share(card: ShareCard) {
    this.shared.push(card);
  }
}

export function createMockPlatform(config: RemoteConfig = {}): Platform & {
  ads: MockAdPlayer;
  analytics: MemoryAnalytics;
  audio: MockAudio;
  share: MockShare;
} {
  return {
    ads: new MockAdPlayer(),
    storage: new MemoryStorage(),
    cloud: new MemoryCloudSave(),
    remoteConfig: new StaticRemoteConfig(config),
    analytics: new MemoryAnalytics(),
    audio: new MockAudio(),
    share: new MockShare(),
  };
}
