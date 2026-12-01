import { connectAnalytics } from './app/analytics';
import { storageFlags } from './app/localFlags';
import { storageSeen } from './app/milestonesSeen';
import { AutoSaver, loadLocal } from './app/persistence';
import { configureBalance, Game, resolveAdConfig, seededRng, type RemoteConfig } from './core';
import type { IDisplay, Platform } from './platform/types';
import { startRender } from './render';

/**
 * 启动流程：读远程配置 → 读档 → 创建 Game → 开始渲染。
 * 渲染开始之前的任何失败都显示提示画面，点击屏幕重试，不会停在空白画面。
 */
export function boot(
  platform: Platform,
  display: IDisplay,
  onReady: (game: Game) => void = () => {},
): void {
  const message = new MessageScreen(display);

  const attempt = async () => {
    message.hide();
    try {
      await start(platform, display, message, attempt, onReady);
    } catch (e) {
      console.error(e);
      message.show('启动失败，点击屏幕重试', attempt);
    }
  };
  void attempt();
}

async function start(
  platform: Platform,
  display: IDisplay,
  message: MessageScreen,
  retry: () => void,
  onReady: (game: Game) => void,
): Promise<void> {
  const now = () => Date.now();

  const remote = await platform.remoteConfig.fetch().catch((): RemoteConfig => ({}));
  configureBalance(remote.balance);
  const adConfig = resolveAdConfig(remote);

  // 同一个浏览器里只让一个页面读写存档：别的页面开着时在这里等，那边关掉后自动继续
  await platform.acquireSaveLock?.(() => message.show('游戏已经在别的页面打开了\n关掉那个页面后，这里会自动继续'));
  message.hide();

  // 读出来的存档先在副本上试跑一下（建 Game、补订单），出错就备份后开新档，不会每次启动都失败
  const save = loadLocal(platform.storage, now(), (s) => {
    new Game(s, { now, rng: seededRng(1), adConfig: () => adConfig }).start();
  });
  if (save.kind === 'tooNew') {
    message.show('存档来自更新版本的游戏，请更新到最新版本');
    return;
  }
  if (save.kind === 'storageError') {
    console.error(save.error);
    message.show('读取存档失败，点击屏幕重试', retry);
    return;
  }

  // 家里的随机事件单独一串随机数：小橘在不在家、拍没拍到照片都不会改变工作台掉落
  const game = new Game(save.state, { now, rng: seededRng(now()), homeRng: seededRng((now() ^ 0x5bd1e995) >>> 0), adConfig: () => adConfig });
  const saver = new AutoSaver(game, platform.storage, undefined, { lastRaw: save.raw, reload: platform.reload, owns: platform.ownsSave });
  connectAnalytics(game, platform.analytics, remote.group);
  game.start();
  onReady(game);
  await startRender(game, display, saver, {
    share: platform.share, audio: platform.audio, analytics: platform.analytics, seenMilestones: storageSeen(platform.storage),
    flags: storageFlags(platform.storage), newPlayer: save.isNew, ads: platform.ads,
  });
}

/** 启动阶段的提示画面。带 onTap 时点击屏幕执行它（重试） */
class MessageScreen {
  private onTap: (() => void) | null = null;

  constructor(private readonly display: IDisplay) {
    display.onTouch((phase) => {
      if (phase !== 'end' || !this.onTap) return;
      const fn = this.onTap;
      this.onTap = null;
      fn();
    });
  }

  show(text: string, onTap?: () => void) {
    this.onTap = onTap ?? null;
    const { ctx, width, height } = this.display;
    ctx.fillStyle = '#f6ead8';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#684a37';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    const lines = text.split('\n');
    lines.forEach((line, i) => ctx.fillText(line, width / 2, height / 2 + (i - (lines.length - 1) / 2) * 24));
  }

  hide() {
    this.onTap = null;
  }
}
