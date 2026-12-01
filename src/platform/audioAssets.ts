/** 构建和播放共用的音频路径。音乐单独下载，短音效随主包提供。 */
export const MUSIC_PACKAGE = { name: 'music', root: 'music/' };

/**
 * 背景音乐曲库：家里一组温馨安静的、工作台一组轻快的。每次进游戏各随机抽一首，这一局都放它。
 * 每组第一首是最早的那首（居家、工作台），测试里固定抽它
 */
export const MUSIC = {
  home: [
    'music/bgm-home.m4a', // 阳光小家
    'music/bgm-night.m4a', // 灯下小屋
    'music/bgm-sleep.m4a', // 安睡的小爪
    'music/bgm-upstairs.m4a', // 阁楼暖阳
    'music/bgm-rainy-window.m4a', // 雨天窗边
    'music/bgm-starlit-hearth.m4a', // 星夜暖炉
    'music/bgm-garden-afternoon.m4a', // 午后花园
  ],
  workshop: [
    'music/bgm-work.m4a', // 发薪日的小步子
    'music/bgm-town.m4a', // 小镇散步
    'music/bgm-promenade.m4a', // 猫町慢步
    'music/bgm-shop.m4a', // 门上的铃铛
  ],
} as const satisfies Record<string, readonly string[]>;

/** 所有要打包的音乐文件 */
export const MUSIC_FILES: readonly string[] = [...MUSIC.home, ...MUSIC.workshop];

export const SOUNDS = {
  tap: 'audio/sfx-tap.wav',
  place: 'audio/sfx-place.wav',
  merge: 'audio/sfx-claim.wav',
  coins: 'audio/sfx-coins.wav',
  purchase: 'audio/sfx-purchase.wav',
  feed: 'audio/sfx-feed.wav',
  catHappy: 'audio/cat-happy.wav',
  pet: 'audio/cat-purr.wav',
  photo: 'audio/sfx-pin.wav',
  levelUp: 'audio/sfx-level-up.wav',
} as const;

export type MusicTrack = keyof typeof MUSIC;
export type SoundName = keyof typeof SOUNDS;
