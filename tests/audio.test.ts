import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameAudio, type AudioBackend } from '../src/platform/audio';
import { MUSIC, MUSIC_FILES, SOUNDS } from '../src/platform/audioAssets';
import { MemoryStorage } from '../src/platform/mock';

// 曲库每组第一首是原来的居家、工作台音乐：测试里固定抽它
beforeEach(() => { vi.spyOn(Math, 'random').mockReturnValue(0); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function backend(loadMusic?: () => Promise<void>, play?: () => void | Promise<void>) {
  const players: ReturnType<typeof makePlayer>[] = [];
  function makePlayer(src: string, loop: boolean, volume: number, error: (e: unknown) => void) {
    return { src, loop, volume, error, play: vi.fn(play), pause: vi.fn(), seek: vi.fn(), stop: vi.fn(), destroy: vi.fn() };
  }
  const driver: AudioBackend = {
    loadMusic,
    create(src, loop, volume, error) {
      const p = makePlayer(src, loop, volume, error);
      players.push(p);
      return p;
    },
  };
  return { driver, players };
}

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

describe('音频生命周期', () => {
  it('首次触摸后才下载；等待中切场景、静音和退后台，以完成时的状态为准', async () => {
    let ready!: () => void;
    const load = vi.fn(() => new Promise<void>((r) => { ready = r; }));
    const b = backend(load);
    const audio = new GameAudio(b.driver, new MemoryStorage());
    audio.setMusic('workshop');
    expect(load).not.toHaveBeenCalled();
    audio.unlock();
    audio.unlock();
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(b.players).toHaveLength(0);
    audio.setMusic('home');
    audio.setMusicEnabled(false);
    audio.setPaused('hidden', true);
    ready();
    await flush();
    audio.setMusicEnabled(true);
    expect(b.players).toHaveLength(0);
    audio.setPaused('hidden', false);
    expect(b.players).toHaveLength(1);
    expect(b.players[0]).toMatchObject({ src: MUSIC.home[0], loop: true, volume: 0.3 });
    expect(b.players[0]!.play).toHaveBeenCalledTimes(1);
    audio.unlock();
    expect(b.players[0]!.play).toHaveBeenCalledTimes(1);
  });

  it('后台、音频中断和广告各自暂停，不互相提前恢复，也不越过玩家静音设置', () => {
    const b = backend();
    const audio = new GameAudio(b.driver, new MemoryStorage());
    audio.unlock();
    const p = b.players[0]!;
    audio.pauseBgm();
    audio.setPaused('hidden', true);
    audio.setPaused('interrupted', true);
    audio.setPaused('hidden', false);
    audio.resumeBgm();
    expect(p.play).toHaveBeenCalledTimes(1);
    audio.setMusicEnabled(false);
    audio.setPaused('interrupted', false);
    expect(p.play).toHaveBeenCalledTimes(1);
    audio.setMusicEnabled(true);
    expect(p.play).toHaveBeenCalledTimes(2);
    expect(p.pause).toHaveBeenCalledTimes(1);
    audio.setMusic('home');
    expect(p.destroy).toHaveBeenCalledTimes(1);
    expect(b.players[1]!.src).toBe(MUSIC.home[0]);
  });

  it('旧播放迟到的 AbortError 不会妨碍恢复后的音乐再次静音', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const b = backend();
    const audio = new GameAudio(b.driver, new MemoryStorage());
    audio.unlock();
    const player = b.players[0]!;
    audio.setMusicEnabled(false);
    let abort!: (reason: Error) => void;
    player.play.mockImplementationOnce(() => new Promise<void>((_, reject) => { abort = reject; }));
    audio.setMusicEnabled(true);
    audio.setPaused('hidden', true);
    audio.setPaused('hidden', false);
    abort(new DOMException('播放已暂停', 'AbortError'));
    await flush();
    audio.setMusicEnabled(false);
    expect(player.pause).toHaveBeenCalledTimes(3);
    expect(player.play).toHaveBeenCalledTimes(3);
  });

  it('按下的播放仍未完成时，抬手可立即重试；成功后下一次触摸不会重复播放', async () => {
    let rejectStart!: (reason: Error) => void;
    const play = vi.fn<() => Promise<void>>()
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectStart = reject; }))
      .mockResolvedValue(undefined);
    const audio = new GameAudio(backend(undefined, play).driver, new MemoryStorage());
    audio.unlock('start');
    audio.unlock('end');
    expect(play).toHaveBeenCalledTimes(2); // 在抬手回调内同步请求，保留用户手势权限
    await flush();
    rejectStart(new DOMException('需要用户手势', 'NotAllowedError'));
    await flush();
    audio.unlock('start');
    audio.unlock('end');
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('音乐分包下载失败时音效仍可用，稍后触摸可以重试且不会重复并发下载', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let time = 1000;
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const b = backend(load);
    const audio = new GameAudio(b.driver, new MemoryStorage(), () => time);
    audio.unlock();
    await flush();
    audio.playSound('tap');
    expect(b.players[0]!.src).toBe(SOUNDS.tap);
    audio.unlock();
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    time += 3000;
    audio.unlock();
    audio.unlock();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(b.players[1]!.src).toBe(MUSIC.workshop[0]);
  });

  it('解码失败或播放 Promise 拒绝不会影响游戏，后续触摸可重试', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const b = backend();
    const audio = new GameAudio(b.driver, new MemoryStorage());
    audio.unlock();
    const p = b.players[0]!;
    p.error(new Error('decode'));
    p.play.mockImplementationOnce(() => Promise.reject(new Error('autoplay blocked')));
    expect(() => audio.unlock()).not.toThrow();
    await flush();
    audio.unlock();
    expect(p.play).toHaveBeenCalledTimes(3);
    p.error(new Error('decode'));
    audio.pauseBgm();
    expect(p.pause).toHaveBeenCalledOnce(); // 即使刚收到错误，也要真正暂停底层播放器
  });

  it('同一音效在 90ms 后复用播放器，先暂停、归零再播放；静音才停止实例', () => {
    let time = 0;
    const b = backend();
    const audio = new GameAudio(b.driver, new MemoryStorage(), () => time);
    audio.setMusicEnabled(false);
    audio.unlock();
    audio.playSound('tap');
    const p = b.players[0]!;
    time = 89;
    audio.playSound('tap');
    expect(p.pause).not.toHaveBeenCalled();
    time = 90;
    audio.playSound('tap');
    expect(b.players).toHaveLength(1);
    expect(p.play).toHaveBeenCalledTimes(2);
    expect(p.seek).toHaveBeenCalledWith(0);
    expect(p.pause.mock.invocationCallOrder[0]).toBeLessThan(p.seek.mock.invocationCallOrder[0]!);
    expect(p.seek.mock.invocationCallOrder[0]).toBeLessThan(p.play.mock.invocationCallOrder[1]!);
    expect(p.stop).not.toHaveBeenCalled();
    audio.setSoundEnabled(false);
    expect(p.stop).toHaveBeenCalledOnce();
  });

  it('最多保留三个音效播放器，连续同音效限频，关闭音效和退后台立即停止', () => {
    let time = 1000;
    const b = backend();
    const audio = new GameAudio(b.driver, new MemoryStorage(), () => time);
    audio.setMusicEnabled(false);
    audio.playSound('tap');
    expect(b.players).toHaveLength(0);
    audio.unlock();
    audio.playSound('tap');
    audio.playSound('tap');
    expect(b.players[0]!.play).toHaveBeenCalledTimes(1);
    for (const sound of ['merge', 'coins', 'pet'] as const) {
      time += 100;
      audio.playSound(sound);
    }
    expect(b.players.filter((p) => p.destroy.mock.calls.length === 0)).toHaveLength(3);
    audio.setSoundEnabled(false);
    for (const p of b.players.slice(1)) expect(p.stop).toHaveBeenCalledTimes(1);
    audio.playSound('tap');
    expect(b.players).toHaveLength(4);
    audio.setSoundEnabled(true);
    audio.setPaused('hidden', true);
    audio.playSound('tap');
    expect(b.players).toHaveLength(4);
  });
});

describe('声音偏好', () => {
  it('音乐和音效单独记住，重新进入后不自动打开已关闭的音乐', () => {
    const storage = new MemoryStorage();
    const a = new GameAudio(backend().driver, storage);
    expect(a.setMusicEnabled(false)).toBe(true);
    const b = backend();
    const restored = new GameAudio(b.driver, storage);
    expect(restored.musicEnabled).toBe(false);
    expect(restored.soundEnabled).toBe(true);
    restored.unlock();
    expect(b.players).toHaveLength(0);
    restored.playSound('tap');
    expect(b.players).toHaveLength(1);
  });

  it('损坏的设置使用默认值；存储写失败仍立即静音并向界面返回失败', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = new MemoryStorage();
    vi.spyOn(storage, 'get').mockReturnValue('invalid json');
    vi.spyOn(storage, 'set').mockImplementation(() => { throw new Error('full'); });
    const b = backend();
    const audio = new GameAudio(b.driver, storage);
    audio.unlock();
    expect(audio.setMusicEnabled(false)).toBe(false);
    expect(audio.musicEnabled).toBe(false);
    expect(b.players[0]!.pause).toHaveBeenCalledOnce();
  });
});

describe('背景音乐随机', () => {
  it('每次进游戏家里、工作台各从自己的曲库里抽一首，这一局都放它', () => {
    const b = backend();
    const rolls = [0.99, 0.3];
    const audio = new GameAudio(b.driver, new MemoryStorage(), Date.now, () => rolls.shift()!);
    expect(audio.songs).toEqual({ home: MUSIC.home[MUSIC.home.length - 1], workshop: MUSIC.workshop[1] });
    audio.unlock();
    audio.setMusic('home');
    expect(b.players[b.players.length - 1]!.src).toBe(audio.songs.home);
    audio.setMusic('workshop');
    expect(b.players[b.players.length - 1]!.src).toBe(audio.songs.workshop);
    audio.setMusic('home');
    expect(b.players[b.players.length - 1]!.src).toBe(audio.songs.home);
  });

  it('曲库：家里 7 首、工作台 4 首，不重复，都在音乐分包里', () => {
    expect(MUSIC.home).toHaveLength(7);
    expect(MUSIC.workshop).toHaveLength(4);
    expect(new Set(MUSIC_FILES).size).toBe(11);
    for (const f of MUSIC_FILES) expect(f).toMatch(/^music\/bgm-[a-z-]+\.m4a$/);
  });

  it('抽到的概率大致平均：每首都有机会', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 70; i++) {
      const r = (i % 7) / 7 + 0.01;
      seen.add(new GameAudio(backend().driver, new MemoryStorage(), Date.now, () => r).songs.home);
    }
    expect(seen.size).toBe(7);
  });
});

describe('变调与震动', () => {
  function rig(opts: { vibrate?: boolean } = {}) {
    const rates: number[] = [];
    let vib = 0;
    let time = 1000;
    const driver: AudioBackend = {
      create: () => ({ play: vi.fn(), pause: vi.fn(), seek: vi.fn(), stop: vi.fn(), destroy: vi.fn(), setRate: (r: number) => rates.push(r) }),
      vibrate: opts.vibrate === false ? undefined : () => { vib++; },
    };
    const storage = new MemoryStorage();
    const audio = new GameAudio(driver, storage, () => time);
    audio.unlock();
    return { audio, rates, storage, vib: () => vib, tick: (ms: number) => (time += ms) };
  }

  it('音效按给的速度播，下一次不传就回到原速；超出 0.5～2 的速度夹住', () => {
    const { audio, rates, tick } = rig();
    audio.playSound('merge', 1.12);
    tick(100);
    audio.playSound('merge');
    tick(100);
    audio.playSound('merge', 5);
    expect(rates).toEqual([1.12, 1, 2]);
  });

  it('震动：默认开，关掉后不震、设置存下来；后台和广告期间不震；60 毫秒内只震一次', () => {
    const { audio, storage, vib, tick } = rig();
    expect(audio.hapticsEnabled).toBe(true);
    audio.vibrate();
    audio.vibrate();
    expect(vib()).toBe(1);
    tick(61);
    audio.vibrate();
    expect(vib()).toBe(2);
    audio.setPaused('hidden', true);
    tick(100);
    audio.vibrate();
    expect(vib()).toBe(2);
    audio.setPaused('hidden', false);
    audio.pauseBgm();
    tick(100);
    audio.vibrate();
    expect(vib()).toBe(2);
    audio.resumeBgm();
    audio.setHapticsEnabled(false);
    tick(100);
    audio.vibrate();
    expect(vib()).toBe(2);
    const again = new GameAudio({ create: () => ({ play() {}, pause() {}, seek() {}, stop() {}, destroy() {} }) }, storage);
    expect(again.hapticsEnabled).toBe(false);
    expect(again.musicEnabled).toBe(true);
  });

  it('没有震动接口的环境调用 vibrate 不出错', () => {
    const { audio } = rig({ vibrate: false });
    expect(() => audio.vibrate()).not.toThrow();
  });
});
