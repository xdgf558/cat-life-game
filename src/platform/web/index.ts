import type { RemoteConfig } from '../../core';
import { GameAudio } from '../audio';
import { createMockPlatform, MockShare } from '../mock';
import { SaveLease } from '../saveLease';
import type { IDisplay, ImageLike, IStorage, ShareCard, TouchPhase, TouchPoint, SaveAlbumResult } from '../types';

/**
 * 浏览器平台实现：画面、存储、音频、分享用浏览器的；广告、云存档、远程配置暂时用假实现
 * （云存档在 M2 接网站接口，广告在 M7 接入；正式构建前要换掉假广告）。
 */

/** 浏览器里模拟的手机屏幕上限，桌面上居中显示 */
const MAX_WIDTH = 430;
const PHONE_RATIO = 19.5 / 9;

export function createWebDisplay(canvas: HTMLCanvasElement): IDisplay {
  // ?fill=1 时铺满整个窗口，用来看平板、横向较宽的屏幕
  const params = new URLSearchParams(window.location.search);
  const fill = params.get('fill') === '1';
  const width = fill ? window.innerWidth : Math.min(window.innerWidth, MAX_WIDTH);
  const height = fill ? window.innerHeight : Math.min(window.innerHeight, Math.round(width * PHONE_RATIO));
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 3);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(pixelRatio, pixelRatio);

  // 用 URL 参数模拟刘海屏，例如 ?safeTop=47&safeBottom=34（M1 改为读取 CSS env(safe-area-inset-*)）
  const safeArea = {
    top: Number(params.get('safeTop') ?? 0),
    bottom: Number(params.get('safeBottom') ?? 0),
  };

  return {
    width,
    height,
    pixelRatio,
    safeArea,
    ctx,
    loadImage(path) {
      return new Promise<ImageLike>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`图片加载失败：${path}`));
        img.src = path;
      });
    },
    loadSubpackage() {
      // 浏览器里图片都在同一个目录，不用下载分包。?packageDelay=3000 模拟每个分包下载 3 秒，看加载完成前的样子
      const delay = Number(params.get('packageDelay') ?? 0);
      return new Promise((resolve) => window.setTimeout(resolve, delay));
    },
    onTouch(handler) {
      // 鼠标和触摸都走 Pointer Events，桌面上用鼠标就能拖动
      const point = (e: PointerEvent): TouchPoint[] => {
        const r = canvas.getBoundingClientRect();
        return [{ id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top }];
      };
      // 鼠标没按下时的移动不算触摸
      const down = new Set<number>();
      const on = (type: string, phase: TouchPhase) =>
        canvas.addEventListener(type, (e) => {
          const pe = e as PointerEvent;
          if (phase === 'start') {
            // 鼠标只认左键：右键、中键不当作点击
            if (pe.pointerType === 'mouse' && pe.button !== 0) return;
            down.add(pe.pointerId);
            canvas.setPointerCapture(pe.pointerId);
          } else if (!down.has(pe.pointerId)) {
            return;
          }
          if (phase === 'end' || phase === 'cancel') down.delete(pe.pointerId);
          handler(phase, point(pe));
        });
      on('pointerdown', 'start');
      on('pointermove', 'move');
      on('pointerup', 'end');
      on('pointercancel', 'cancel');
    },
    onKey(handler) {
      window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        if (e.key === ' ' || e.key === 'Escape' || e.key === 'Enter') e.preventDefault();
        handler(e.key);
      });
    },
    onWheel(handler) {
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        // deltaMode 1 是按行滚（约 16px 一行）
        handler(e.deltaY * (e.deltaMode === 1 ? 16 : 1), { x: e.clientX - r.left, y: e.clientY - r.top });
      }, { passive: false });
    },
    onVisibilityChange(handler) {
      document.addEventListener('visibilitychange', () => handler(document.visibilityState === 'visible'));
    },
    requestFrame(cb) {
      window.requestAnimationFrame(cb);
    },
  };
}

export class LocalStorage implements IStorage {
  get(key: string) {
    return window.localStorage.getItem(key);
  }
  set(key: string, value: string) {
    window.localStorage.setItem(key, value);
  }
  remove(key: string) {
    window.localStorage.removeItem(key);
  }
}

class WebShare extends MockShare {
  renderImage(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): string | null {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      draw(ctx);
      const url = canvas.toDataURL('image/jpeg', 0.85);
      return url.startsWith('data:image/') ? url : null;
    } catch {
      return null;
    }
  }
  share(card: ShareCard) {
    super.share(card);
    console.info('[分享]', card);
  }
  /** 浏览器预览：「存成明信片」直接下载这张图，方便看排版 */
  saveToAlbum(filePath: string): Promise<SaveAlbumResult> {
    try {
      const a = document.createElement('a');
      a.href = filePath;
      a.download = '养猫日记本明信片.jpg';
      a.click();
      console.info('[存成明信片]', filePath.slice(0, 64) + '…');
      return Promise.resolve('saved');
    } catch {
      return Promise.resolve('failed');
    }
  }
}

const SAVE_LOCK = 'catDiary:save';
let saveLock: Promise<void> | null = null;
/** 不支持 Web Locks 时退回 localStorage 租约 */
let saveLease: SaveLease | null = null;

/**
 * 保证同一时间只有一个页面写存档。优先用 Web Locks（锁一直持有到页面关闭）；
 * 不支持的浏览器用 localStorage 租约，页面关闭时让出
 */
function acquireSaveLock(onWaiting: () => void): Promise<void> {
  if (saveLock) return saveLock;
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) {
    const lease = new SaveLease(new LocalStorage(), {
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => window.setTimeout(r, ms)),
      every: (ms, fn) => {
        const t = window.setInterval(fn, ms);
        return () => window.clearInterval(t);
      },
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
    });
    saveLease = lease;
    window.addEventListener('pagehide', () => lease.release());
    return (saveLock = lease.acquire(onWaiting));
  }
  const hold = () => new Promise<void>(() => {});
  saveLock = new Promise<void>((resolve, reject) => {
    locks.request(SAVE_LOCK, { ifAvailable: true }, (lock) => {
      if (lock) {
        resolve();
        return hold();
      }
      onWaiting();
      locks.request(SAVE_LOCK, () => {
        resolve();
        return hold();
      }).catch(reject);
      return undefined;
    }).catch(reject);
  });
  return saveLock;
}

function ownsSave(): boolean {
  return saveLease ? saveLease.owns() : true;
}

export function createWebPlatform(config: RemoteConfig = {}) {
  const share = new WebShare(new URLSearchParams(window.location.search).get('share') === '1');
  const storage = new LocalStorage();
  const audio = new GameAudio({
    create(src, loop, volume, onError) {
      const player = new Audio(src);
      player.loop = loop;
      player.volume = volume;
      player.addEventListener('error', () => onError(player.error));
      return {
        play: () => player.play(),
        pause: () => player.pause(),
        seek(seconds) { player.currentTime = seconds; },
        stop() { player.pause(); player.currentTime = 0; },
        destroy() { player.pause(); player.removeAttribute('src'); player.load(); },
        setRate(rate) {
          // 浏览器默认变速不变调；这里要的是音调跟着升
          (player as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = false;
          player.playbackRate = rate;
        },
      };
    },
    vibrate() {
      navigator.vibrate?.(8);
    },
  }, storage);
  const visibility = () => audio.setPaused('hidden', document.hidden);
  document.addEventListener('visibilitychange', visibility);
  visibility();
  return { ...createMockPlatform(config), storage, audio, share, reload: () => window.location.reload(), acquireSaveLock, ownsSave };
}
