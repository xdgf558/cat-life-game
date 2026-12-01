# 音频来源与转换

复用用户授权使用的《猫游戏 Mac 版》`CatLife/Audio/` 素材：11 首背景音乐，以及点击、放置、合成、金币、购买、喂食、猫叫、呼噜、照片提示和升级十个短音效。素材的既有授权不因仓库公开而改变。

背景音乐来源：

- 项目原创合成（来源工程 `NOTICE.md`）：阳光小家 `bgm-home`、灯下小屋 `bgm-night`、安睡的小爪 `bgm-sleep`、发薪日的小步子 `bgm-work`、小镇散步 `bgm-town`、门上的铃铛 `bgm-shop`
- Suno 生成（负责人确认均在 Suno 付费会员期间生成，可商用）：[猫町慢步](https://suno.com/song/5ca1e37d-0b5a-473d-8888-88f392167329) `bgm-promenade`、[阁楼暖阳](https://suno.com/song/edfb7222-51b9-4e79-bd7d-282cedc40627) `bgm-upstairs`、[雨天窗边](https://suno.com/song/0868e856-9605-4c93-9ac2-091a22531512) `bgm-rainy-window`、[午后花园](https://suno.com/song/85b2a4da-c44d-43cb-b45a-1c56de38de07) `bgm-garden-afternoon`、[星夜暖炉](https://suno.com/song/3c4be21f-aa44-4c4c-8d7b-411aef7f642d) `bgm-starlit-hearth`

Mac 版的开场曲 `bgm-cover` 和医院 `bgm-hospital` 没有用（微信版没有这两个场景）。

`sources.json` 记录每个 CAF 源文件的 SHA-256 与转换后文件名。音乐保留完整循环（Mac 版已做好无缝循环和统一音量），转换为 64 kbps AAC / M4A；短音效转换为 22.05 kHz、单声道、16 位 PCM / WAV。使用 macOS 自带 `afconvert`：

```sh
afconvert -f m4af -d aac -b 64000 -q 127 -s 0 <原始音乐.caf> <输出.m4a>
afconvert -f WAVE -d LEI16@22050 -c 1 <原始音效.caf> <输出.wav>
```

2026-11-24 新加的 9 首在 Linux 上用 ffmpeg 自带的 AAC 编码器转换，码率相同：

```sh
ffmpeg -i <原始音乐.caf> -c:a aac -b:a 64k -ar 44100 -ac 2 -movflags +faststart <输出.m4a>
```

音效转换后将 WAVE_FORMAT_EXTENSIBLE 头规范为标准 PCM WAV 头，保留原始 PCM 数据，兼容不同解码器。

运行时清单见 `src/platform/audioAssets.ts`。构建时 11 首音乐复制到 `minigame/music/` 独立分包，十个音效复制到主包 `minigame/audio/`；来源说明和哈希清单不进入游戏包。浏览器预览使用相同文件。

家里和工作台各有一组曲库（家里 7 首温馨安静的，工作台 4 首轻快的），每次进游戏各随机抽一首，这一局都放它；日记沿用进入前的音乐。首次触摸后开始播放；声音开关在「家 → 设置 → 音乐与音效」，与游戏进度分开保存。微信遵循 iPhone 的系统静音开关，后台、音频中断和广告期间暂停。音乐分包失败不阻止游戏，稍后触摸时可重试。
