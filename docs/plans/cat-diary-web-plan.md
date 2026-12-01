# 《养猫日记本》网页版 · 修订方案 v2

> 日期：2026-11-30
> 取代：《养猫日记本-出海网页版移植与动画升级设计方案》（v1）
> 状态：方案已确认，尚未开工

---

## 0. 已确认的决定

| # | 决定 | 说明 |
|---|---|---|
| 1 | 放弃《打工养猫日记》网页版 | 本仓库 `xdgf558/cat-life-game` 改为承载《养猫日记本》网页版。旧代码打 tag 留档。旧版没有活跃玩家，上线前挂公告 |
| 2 | 与微信版分开维护 | 从微信仓库 `猫游戏微信小游戏@73d607b` 复制源码。本仓库删除所有微信代码，**微信仓库保持不动** |
| 3 | 窗口自动适配 | 转屏、拖动窗口、手机地址栏伸缩时都实时重新排版，不只是缩放 |
| 4 | 语言 | 中文和英文。首次打开时按浏览器语言自动选，之后可在「设置」里手动切换 |
| 5 | 猫咪动画 | 用分层骨骼动画替代单张贴图。美术由你画全套分层图，我提供提示词和规格（见第 5 节） |
| 6 | 部署位置 | 网站 `wwwstationcat.org` 的游戏板块，路径为 `/games/cat-diary/`，与网站同域名 |
| 7 | 登录 | 复用网站的会员系统（邮箱密码、魔法链接、二步验证），**新增 Google 登录** |
| 8 | 游客 | 游客可以玩，进度只存在本机浏览器。登录后进度上云，换设备也能接着玩 |
| 9 | 旧版积分商城 | 下线（rollout 改为关闭）。新游戏的付费内容以后单独设计 |
| 10 | 网址 | 新游戏用 `/games/cat-diary/`，云存档 `game_key = 'cat-diary'`。旧地址 `/games/cat-life/` 跳转到新地址，旧存档数据保留在数据库里不删 |
| 11 | 广告 | 放在最后做（M7） |
| 12 | 受众 | 默认面向一般受众，**不是**儿童向产品（与 COPPA 和广告设置有关）。如果要改，请提前告诉我 |

---

## 1. 总体架构

```text
┌──────────── 本仓库 cat-life-game（游戏）────────────┐      ┌──── caption-ai-landing-site（网站）────┐
│ src/core    纯逻辑（从微信版复制，几乎不改）          │      │ Worker：会员 / 会话 Cookie             │
│ src/app     存档、埋点、广告流程                     │      │  + Google OAuth（新增）               │
│ src/render  Canvas 2D 渲染 + 新的 catRig 骨骼层      │      │  + /api/readers/game-saves/cat-diary  │
│ src/i18n    中英文文案（新增）                       │      │ D1：reader_game_saves（已有，复用）    │
│ src/platform/web  浏览器平台：自适应、账号、云存档   │─────▶│ public/games/cat-diary/  ◀ 同步构建产物 │
│ scripts/build.mjs → dist/web/                        │      │ 产品页 /en|zh-hans/apps/cat-diary/    │
└──────────────────────────────────────────────────────┘      └────────────────────────────────────────┘
```

- **技术栈**：TypeScript、esbuild 和 Canvas 2D，沿用微信版。不换引擎、不引入 PixiJS 或 Cocos。
- **同域名部署**：会话 Cookie `station_cat_reader_session`（HttpOnly、SameSite=Lax）会自动带上，不需要处理跨域。
- **同步方式**：网站仓库新增 `scripts/sync-cat-diary.mjs`，从本仓库的 release 构建产物拉取指定版本，复制到 `public/games/cat-diary/`，并记下来源 commit。不再像旧版那样手动复制后再补钩子。网站自己的文档也建议这么做。
- **localStorage 键名必须加前缀**：微信版的存档键叫 `save`、`ui_flags`，而游戏和网站共用同一个域名的 localStorage。网页平台层要统一加上 `catDiary:` 前缀，否则会和网站或其他游戏的键冲突。

---

## 2. 两个仓库各改什么

### 本仓库（游戏）
- 迁入代码、删除微信代码、正式构建、自适应、多语言、账号与云存档客户端、骨骼动画、隐私文案（游戏内）。

### 网站仓库
- 新游戏的云存档接口：按游戏名参数化现有处理函数，并加上 `cat-diary` 专用的存档校验。
- Google 登录。
- 新的产品页、旧地址跳转、旧商城下线、隐私政策页、站点地图、新路由的 CSP。
- 构建产物同步脚本和集成测试。

网站的改动在网站仓库单独提 PR，并遵循那边 AGENTS.md 的规则。

---

## 3. 里程碑

工作量以天计，按单人连续开发估算。美术进度不计入。

### M0 · 仓库迁移（1~2 天）· ✅ 已完成（2026-11-30，分支 `cat-diary/m0-migration`）

> 和原计划不同的地方：
> - **分包加载机制保留**。现在用来按需分组加载图片（成长立绘、雪球等），网页上能减少首屏加载，`loadSubpackage` 以后再改名。
> - 首页的「推荐给好友」提示和设置里的「推荐给朋友」保留，走通用分享接口，M1 改成网页分享。
> - 游戏内的隐私说明先改成网页版的实际情况，M6 再换成正式隐私政策。
> - 留给 M1 处理：
>   - 网页平台层目前用的是**假广告**（点「看广告」直接发奖励），正式构建前要换成空实现；
>   - 封面上的健康忠告和 8+ 角标还在；
>   - 「版本说明」的内容还是微信版的，M6 上线前要重写。
1. 在本仓库当前 `main` 打 tag `legacy-dagong-final`，旧代码可以随时找回。
2. 清空旧内容，复制微信仓库的 `src/`、`tests/`、`scripts/build.mjs`、`art/` 中网页需要的资源、`audio/`、`tsconfig`、`package.json`。
3. 删除微信专属代码：
   - `src/platform/wechat/`、`src/entry/wechat.ts`；
   - 游戏圈、我的小程序、推荐组件、添加到桌面提示、版本更新提醒；
   - 微信广告和埋点；
   - 分包相关逻辑；
   - 对应的测试（`game-club`、`myMiniProgram`、`game-recommend`、`wechatAds`、`wechatAnalytics`、`updateReminder` 等）；
   - `scripts/wechat-release/`。
4. 平台接口瘦身：去掉 `menuButton`、`IGameClub`、`IMyMiniProgram`、`IGameRecommend`、`IUpdateReminder`，渲染层不再为胶囊按钮让位。
5. 重写本仓库的 `AGENTS.md` 和 `README.md`：TS + esbuild、不再要求 `file://` 能直接打开、允许账号和云存档（走网站接口）、写明 QA 命令。
6. 验收：`npm run typecheck`、`npm test` 全部通过，`npm run dev` 能在浏览器跑起来。

### M1 · 正式网页版骨架与自适应（4~6 天）
1. **正式构建 `npm run build:web` → `dist/web/`**：
   - 压缩代码、不生成 sourcemap、注入版本号；
   - 生产包不读取 `?festival=`，不在 `window` 上挂调试对象；
   - JS 和资源文件名带 hash，`index.html` 每次都向服务器确认是否有新版本；
   - 正式 `index.html`：去掉自动刷新脚本，写好标题、OG 分享信息、favicon、`viewport-fit=cover`。
2. **自适应（重点）**：
   - `IDisplay` 的宽高由只读改为可变，新增 `onResize`。监听 `resize`、`orientationchange` 和 `visualViewport.resize`，合并处理（约 100ms）后重设画布尺寸和设备像素比，并通知渲染层。
   - 布局函数本来就是根据 display 计算的纯函数。逐个排查场景、浮层、弹窗里缓存了矩形的地方，改为「尺寸变化后失效、重新计算」。
   - 进食、逗玩动画进行中发生尺寸变化：沿用「开场锁态」机制，只重算锚点，动画进度保持不变。
   - **手机竖屏**：铺满屏幕。**手机横屏**：竖屏画面居中显示，两侧用暖色绘本背景，不强制提示转屏。**桌面**：画面居中，宽度上限 480px，高度跟随窗口，外面衬背景。**平板**：画面居中，宽度上限 600px，视测试结果再调整。
   - 安全区：用 CSS `env(safe-area-inset-*)` 读出真实数值，传给 `display.safeArea`。
   - 测试：在 320×480、375×667、390×844、414×896、768×1024、1280×800 下做防重叠测试；补一条「运行中改变尺寸、布局随之更新」的测试。
3. **去掉国内合规屏**：封面不再显示《健康游戏忠告》和 8+ 适龄角标。
4. **分享**：保留「存成明信片」下载。分享链接时优先用 `navigator.share`，不支持就复制链接并弹出提示。
5. **防止存档丢失（游客）**：启动时调用 `navigator.storage.persist()`。设置页提供导出和导入存档码。游客玩到一定进度后，温和地提示「登录后可以防止进度丢失」。
6. 验收：`dist/web/` 用静态服务器打开就能玩；在手机 Safari 和 Chrome 上转屏、地址栏收起时画面不遮挡、不变形。

### M2 · 账号与云存档（5~8 天，两个仓库）
**网站端：**
1. 把 `handleReaderGameSave{Get,Put}` 和 `...Recovery{Get,Post}` 改成按 `gameKey` 参数化，新增 `/api/readers/game-saves/cat-diary` 和对应的 `/recovery` 路由，继续使用现有的 `reader_game_saves` 和备份表，**不需要新建数据表**。
2. `cat-diary` 的存档校验：
   - 大小不超过 750KB，必须是合法 JSON；
   - `version` 是整数，且不超过服务端已知的最大版本；
   - 必须有 `cats`、`home`、`diary`、`board` 等顶层对象字段（以 `src/core/state.ts` 的 `GameState` 为准）。
   
   存档迁移由游戏端 `core/save.ts` 负责，服务端不重复实现。
3. 沿用现有规则：严格校验同源 `Origin`、每分钟 20 次写入限制、按版本号防覆盖、保留 5 份备份。
4. 旧的 `cat-life` 路由先保持只读一个版本周期，再下线；数据不删。

**游戏端（`src/platform/web/account.ts`、`cloudSave.ts`）：**
1. 启动时请求 `GET /api/readers/session`，判断是游客还是会员。
2. 存档槽位：游客用 `catDiary:save`，会员用 `catDiary:save:member:<accountId>`。第一个登录的会员可以认领这台设备上的游客存档，只能认领一次。
3. 云同步：本地存档 5 秒内没有新变化就上传，带上版本号。冲突时弹窗让玩家选「这台设备的进度」或「云端的进度」，不按时间戳自动决定。应用云端存档前，先在本地留一份备份。
4. 联网失败、会话过期、触发限流时，游戏照常玩，只显示一条「同步失败，稍后重试」提示。
5. 现有的 `ICloudSave { load, save }` 扩展为带版本号的接口，`pickNewerSave` 只在没有冲突时使用。
6. 设置页新增「账号」区：显示登录状态、「登录 / 注册」（跳转到会员中心，带 `returnTo=/games/cat-diary/`）、最近同步时间、「从云端备份恢复」。
7. 验收清单：游客玩 → 登录 → 首次上传；第二台设备读取；两台设备同时修改后冲突弹窗的两种选择都正确；备份恢复；断网时能继续玩。

### M3 · Google 登录（3~5 天，网站仓库）
1. 新增数据表 `reader_oauth_identities (provider, subject, account_id, email, created_at)`，`(provider, subject)` 唯一。
2. 路由 `GET /api/readers/oauth/google/start` 和 `GET /api/readers/oauth/google/callback`：使用授权码模式，加上 PKCE 和 `state` 防伪造，只申请 `openid email profile` 权限，服务端校验 ID token。
3. 账号匹配规则：
   - 已经绑定过这个 Google 账号 → 直接登录；
   - 没有绑定，Google 确认过邮箱（`email_verified=true`），网站里也有同邮箱且已验证的账号 → 自动绑定；
   - 其他情况 → 新建账号。
4. **开了二步验证的账号**，用 Google 登录后仍然要输入验证码，不能绕过。
5. 会员中心登录页（所有语言）加上「使用 Google 登录」按钮；账号设置里可以查看和解除绑定（前提是还留有其他登录方式）。
6. **需要你做**：在 Google Cloud Console 建 OAuth 客户端（Web），回调地址填 `https://wwwstationcat.org/api/readers/oauth/google/callback`；登录同意页面填应用名、Logo、隐私政策链接；然后用 `wrangler secret put` 配置 `GOOGLE_CLIENT_ID` 和 `GOOGLE_CLIENT_SECRET`。

### M4 · 中英文（8~12 天，另加英文校对）
1. 新增 `src/i18n/`：`zh.ts` 和 `en.ts` 用同一套 key，提供 `t(key, params)` 和 `lang()`。
2. 语言设置存在本机（`catDiary:lang`），不随云存档同步。首次打开按 `navigator.language` 决定：`zh*` 用中文，其他用英文。网站产品页带来的 `?lang=` 只在本次会话生效。设置页提供「中文 / English」切换，切换后立即重绘。
3. 抽取文案，粗略估计有中文字符串的代码行：core 约 385 行，render 约 432 行。
   - 数据表（物品、订单、故事、配文、心愿、里程碑、外出、主题、节日、四季）改为 `{ zh, en }` 或按 key 查表；
   - 界面文案（各场景、浮层、设置、版本说明）改为调用 `t()`。
4. Canvas 排版：
   - `FONT` 字体栈加入英文字体：自带一个 OFL 许可的圆体 woff2，首帧之前用 `document.fonts.load` 预载；
   - `wrapText` 补齐：撇号和连字符算在单词内、单词超过整行时才切分、英文标点不放在行首；
   - 按钮和标签文字超宽时自动缩小一档字号。
5. 带中文字的图片：先盘点（已知有 `cover_title.png`），英文版需要出英文图，**由你出图**。
6. 节日目前只有圣诞节，海外适用，只需翻译。
7. 测试：
   - zh 和 en 的 key 必须完全一致；
   - 英文模式下，用一个记录 `fillText` 调用的 ctx 跑一遍所有场景，不能出现任何中文字符；
   - 在 M1 的各个视口下检查英文不重叠、不截断。
8. 英文游戏名需要你决定（暂用 *Cat Diary*）。故事和日记类文案上线前，建议找英语母语者通读一遍。

### M5 · 骨骼动画（代码 8~12 天，美术另计）
详细规格见第 5 节。

1. 新增 `src/render/catRig/`，纯 Canvas 2D 实现：
   - `RigDef`（JSON）：部件、父子关系、旋转中心、层级、显示状态；
   - 骨骼姿态由关键帧动画叠加程序动画构成，用缓动曲线插值；
   - **程序动画**（让每次都不一样）：呼吸（身体轻微缩放）、随机眨眼（间隔 2~6 秒）、随机抖耳、尾巴用分段弹簧链甩动、眼睛和头跟随手指或逗猫棒（限制角度）、被摸时眯眼并压耳朵；
   - **状态机**：把现有的 `CatPose`（idle / eat / hungry / happy / pet / play / walk / sleep）和 `catInteract` 的进度映射到不同动作，动作之间平滑过渡约 150ms。
2. 道具锚点：嘴、爪子的位置改为从骨骼变换实时算出，替代 `EAT_MOUTH_U/V`、`playPawPoint` 这些写死的常量，碗和玩具永远对得上。
3. 点击判定：继续用对应姿势的静态立绘掩码，因为动画幅度小，可以接受。
4. 回退：部件图没加载完、浏览器不支持、或系统开启了「减少动态效果」时，用现有单张 PNG 加程序位移，玩法不受影响。
5. 性能：画面外的猫不绘制，切到后台时停止更新；按当前成长阶段和姿势套件懒加载。
6. **分批推进，每批都要你验收后再继续**：
   - 5a：小奶猫正面套件做样品，含待机、眨眼、耳朵、尾巴、视线跟随、被摸；
   - 5b：进食、饿、开心（仍是正面套件）；
   - 5c：侧面套件，含走路、扑玩具；
   - 5d：睡觉套件；
   - 5e：少年猫、大橘、雪球。
7. 调试工具：开发环境下 `?rig=debug` 显示骨骼和旋转中心，方便调关节位置。

### M6 · 隐私合规与上线（2~3 天）
1. **隐私政策**：网站页面，中英两版，由我起草。内容包括：
   - 游客数据只存在本机；
   - 会员数据：邮箱、加密后的密码、Google 账号的唯一 ID 和邮箱、云存档、登录记录；
   - 存储位置是 Cloudflare；
   - 保留期限；
   - 如何删除账号（网站已有完整的注销流程，直接链接过去）；
   - 不出售数据；
   - 目前没有广告和第三方追踪。
   
   上线前不需要任何政府审核。M7 接广告时再更新。如果收入主要来自欧美，建议请懂行的人过目一遍，但不是必须的。
2. 游戏内：设置 › 关于里放「隐私政策」链接，并说明「游客进度只存在本机」。
3. 网站：
   - 新增产品页 `/en/apps/cat-diary/`、`/zh-hans/apps/cat-diary/`；
   - 旧的 `cat-life-game` 页面，en 和 zh-hans 版 301 跳转到新页面；ja 和 zh-hant 版跳到 en 和 zh-hans；
   - `/games/cat-life/*` 先挂一段时间公告页，然后 301 跳转到新地址；
   - 旧商城：`CAT_LIFE_COMMERCE_ROLLOUT_MODE` 改为关闭。上线前请确认白名单测试账号有没有需要补偿的兑换记录；
   - 新路由 CSP 只允许同源脚本、图片、字体、音频；
   - 站点地图收录产品页，游戏页本身设为 `noindex`。
4. 上线前一周在旧游戏页面和网站公告区挂改版公告。

### M7 · 广告（上线并稳定后）
- 自建站接 Google AdSense H5 Games Ads，实现 `IAdPlayer` 适配器。注意这个 SDK 无法提前同步判断广告是否就绪，需要先预探测一次并缓存结果，或者改为「点了入口再请求广告」的流程。
- 欧洲同意弹窗：直接在 AdSense 后台开启「隐私与消息」（Google 认证的 CMP），不需要自己开发。
- 同步更新隐私政策（加入 Cookie 和广告相关条款）和 CSP（放行 Google 广告域名）。
- AdSense 会审核整个网站，申请前隐私政策页面必须已经上线。

### 工作量汇总
| 里程碑 | 估计 |
|---|---|
| M0 迁移 | 1~2 天 |
| M1 骨架与自适应 | 4~6 天 |
| M2 账号与云存档 | 5~8 天 |
| M3 Google 登录 | 3~5 天 |
| M4 中英文 | 8~12 天 |
| M5 骨骼动画（代码） | 8~12 天 |
| M6 隐私与上线 | 2~3 天 |
| **合计（不含广告和美术）** | **约 6~10 周** |

M3、M4 与 M5 的美术制作可以并行。建议你**现在就开始画 5a 的样品**。

---

## 4. 存档与数据规则

- 存档继续使用微信版的 `core/save.ts` 格式，网页版 `SAVE_VERSION` 从当前值继续往上加，迁移必须向后兼容、不能丢数据。
- 网页版和微信版的存档互相独立，不做互通。
- localStorage 键名统一加 `catDiary:` 前缀，包括存档、损坏备份、界面标记、语言、同步状态、本地安全备份。
- 动画状态只存在内存里，不写进存档。

---

## 5. 骨骼动画美术规格与提示词

### 5.1 做法说明
AI 绘图工具不能直接画出分层文件，建议按以下流程：
1. **画完整的母版姿势**：上传现有立绘作为参考图，生成下面三种标准姿势。
2. **在 Photoshop 里拆图层**：按 5.3 的部件表把各部位切开。
3. **补画被遮住的部分**：用 Photoshop「创成式填充」或 AI 局部重绘，补全被遮挡的区域（例如头后面的脖子和身体、腿根伸进身体里的部分）。**这一步最重要**，不补的话动起来会露出空洞。
4. **画表情变体**：在同一个母版上局部重绘，得到不同的眼睛和嘴。

### 5.2 交付格式
- 每套一个 PSD（或者每个部件一张 PNG），**画布 1024×1024**，透明背景。
- **所有部件保持在母版上的原位**，不要移动、不要裁切。我会用脚本自动裁掉空白并记录位置。
- 脚底基线统一在 y≈940，猫水平居中。同一只猫各套之间的大小比例保持一致。
- 关节处多画 15~20% 的重叠区：腿的上端伸进身体里，头的下沿盖住脖子。
- 图层按 5.3 的英文名命名。另交一张合成图 `_composite.png` 用来对照。
- **不要**画投影、地面、文字或背景。

### 5.3 部件表

**A 正面坐姿套件**（待机、被摸、进食、饿、开心）

| 图层名 | 内容 | 备注 |
|---|---|---|
| `tail_1`~`tail_4` | 尾巴从根部到尖端分 4 段，每段之间有重叠 | 尾巴放在身体侧后方，**不要绕到前爪前面**，否则没法甩动 |
| `body` | 躯干、后腿和臀部、胸前白毛 | 补全被头挡住的脖子部分 |
| `leg_front_L` / `leg_front_R` | 两条前腿，含爪子 | 上端伸进身体约 20%，要能单独抬起 |
| `head` | 头部底图：脸、口鼻、腮红、额头花纹 | **不含**耳朵、眼睛、嘴 |
| `ear_L` / `ear_R` | 两只耳朵，含内侧粉色 | 根部画到头里面去 |
| `eye_open_L/R` | 正常睁眼，含高光 | |
| `eye_happy_L/R` | 开心眯成 ^ 形 | |
| `eye_closed_L/R` | 闭眼的细线 | 眨眼、睡觉用 |
| `eye_wide_L/R` | 惊讶、瞳孔放大 | 扑玩具前蓄力时用 |
| `mouth_smile` | 闭嘴 ω 形微笑 | |
| `mouth_open` | 张嘴喵叫或咀嚼 | |
| `mouth_tongue` | 伸出一点舌头舔嘴 | 吃完饭时用 |
| `whisker_L` / `whisker_R` | 两侧胡须 | 可以抖动 |

**B 侧面站姿套件**（走路、扑玩具），猫朝右

| 图层名 | 内容 |
|---|---|
| `tail_1`~`tail_4` | 尾巴分 4 段，自然上扬成弧形 |
| `leg_back_far` / `leg_front_far` | 远侧的后腿和前腿（颜色略深） |
| `body` | 躯干 |
| `leg_back_near` / `leg_front_near` | 近侧的后腿和前腿 |
| `head` | 侧脸底图，不含耳、眼、嘴 |
| `ear_far` / `ear_near` | 远侧耳、近侧耳 |
| `eye_open` / `eye_happy` / `eye_closed` / `eye_wide` | 侧面只看到一只眼 |
| `mouth_smile` / `mouth_open` | |

**C 睡觉套件**：猫团成一团

| 图层名 | 内容 |
|---|---|
| `body` | 蜷起来的身体 |
| `head` | 闭眼的头，搁在前爪上 |
| `ear_L` / `ear_R` | 两只耳朵 |
| `tail_1`~`tail_3` | 尾巴绕在身体前面，尾尖能轻轻动 |

**套数**：小奶猫、少年猫、大橘、雪球，各画 A、B、C 三套，共 12 套。**第一步只画小奶猫的 A 套**，看过效果再画其余的。

### 5.4 提示词

用法：先上传对应的现有立绘作为参考图（例如 `minigame/images/cat_idle.png`），再贴上「风格」和「角色」两段，最后加上对应姿势的那一段。用英文效果更稳定。

**风格（每次都带上）**
```
Soft hand-drawn storybook illustration, colored pencil and light watercolor texture,
thin warm brown outlines, pastel warm palette, gentle soft shading, cute rounded
proportions, big expressive eyes with white highlights, rosy cheek blush.
Match the reference image style exactly. Single character, centered, full body,
plain pure white background, no ground shadow, no text, no frame.
```

**角色描述（按要画的猫选一段）**
- 小奶猫：
  ```
  A small orange tabby kitten: round head, short legs, big amber-orange eyes,
  cream-white muzzle and chest, darker orange stripes, pink inner ears,
  a small cream fluffy tuft on the tip of the ear on the viewer's left side.
  ```
- 少年猫：
  ```
  The same orange tabby cat as a young adolescent: slightly longer legs and body,
  slimmer face, same markings, same cream ear tuft on the viewer's left ear.
  ```
- 大橘：
  ```
  The same orange tabby cat fully grown: chubby round body, fluffy cream chest ruff,
  thick striped tail, same face markings and the cream ear tuft on the viewer's left ear.
  ```
- 雪球：
  ```
  A fluffy long-haired white cat with a faint cream tint, pale blue eyes,
  pink inner ears, a small grey heart-shaped spot on the ear on the viewer's right,
  calm slightly aloof expression, very soft fur outline.
  ```

**A 正面坐姿母版**
```
Front view, sitting upright, facing the viewer, ears up, eyes open looking straight ahead,
mouth closed in a small smile, both front paws side by side on the ground,
tail resting beside the body on the viewer's right side, NOT wrapped around the front paws,
body slightly separated from the tail so each part is clearly readable.
```

**B 侧面站姿母版**
```
Side view facing right, standing on all four legs in a neutral stance,
all four legs clearly visible and separated, head in profile looking forward,
tail raised in a gentle upward curve behind the body.
```

**C 睡觉母版**
```
Sleeping curled up in a round loaf shape, head resting on the front paws,
eyes closed peacefully, tail wrapped around the front of the body, ears relaxed.
```

**补画被遮挡部分**（拆图层后，在空洞处局部重绘时使用）
```
Complete the hidden part of the cat's [neck and upper body / upper leg / ear base / tail base]
that was covered by the [head / body], continuing the same fur color, stripes and texture
seamlessly, same style, transparent background, nothing else added.
```

**表情变体**（只框选眼睛或嘴巴的区域，做局部重绘）
- 开心眯眼：`eyes closed happily in upward curved ^ shapes, same eye position and size`
- 闭眼：`eyes gently closed as thin curved lines, relaxed`
- 惊讶：`eyes wide open with enlarged pupils, excited, same eye position`
- 张嘴：`mouth open in a small cute meow, tiny pink tongue visible`
- 舔嘴：`small pink tongue sticking out slightly licking the lips, content`

**一致性检查清单（交付前自查）**
- [ ] 和现有立绘放在一起看，像同一只猫：花纹、耳朵上的簇毛或灰斑位置、眼睛颜色都一致。
- [ ] 三套姿势里，猫的大小、线条粗细一致。
- [ ] 每个部件单独显示时，边缘完整，没有残缺或空洞。
- [ ] 透明边缘干净，没有白边。

---

## 6. 风险与对策

| 风险 | 对策 |
|---|---|
| iOS Safari 连续 7 天不访问会清除本地数据，游客进度丢失 | 调用 `storage.persist()`、提示登录、提供导出存档码。会员有云存档不受影响 |
| 自适应改动面大，可能引起布局错乱 | M1 补多视口测试和运行中改尺寸的测试，动画期间锁定锚点 |
| AI 画的分层图风格不统一，关节有缝 | 先做 5a 样品，验收通过后再铺开；保留单张图回退 |
| 英文变长导致界面溢出 | 自动缩小字号，用 `fillText` 记录做自动化检查，最后人工逐屏过一遍 |
| 和网站共用同一个域名，localStorage 键名冲突 | 统一加 `catDiary:` 前缀 |
| Google 登录被用来绕过二步验证或冒领账号 | 只有 Google 确认过的邮箱才自动绑定；开了二步验证的账号必须再输入验证码 |
| 旧版积分商城有测试兑换记录 | 上线前核对白名单账号的兑换记录，由你决定是否补偿 |

---

## 7. 上线验收清单

- [ ] `npm run typecheck`、`npm test`、`npm run build:web` 全部通过。网站仓库的 `npm test`、`npm run build` 全部通过。
- [ ] 在 iPhone Safari、Android Chrome、桌面 Chrome、Safari、Edge、Firefox 上实测：转屏、拖动窗口、地址栏伸缩时，画面无遮挡、无变形。
- [ ] 第一次点击后音频正常播放，切到后台自动静音。
- [ ] 游客流程：刷新、关掉浏览器重开后进度还在；导出存档码 → 清除缓存 → 导入，进度恢复。
- [ ] 会员流程：首次上传、第二台设备读取、冲突弹窗的两种选择、备份恢复、断网时继续玩。
- [ ] Google 登录：新用户、同邮箱自动绑定、开了二步验证的账号、解除绑定。
- [ ] 英文模式全流程没有中文残留，在所有视口下文字不截断、不重叠。
- [ ] 骨骼动画：进食和逗玩时碗、玩具与嘴、爪对得上；弱网下中途加载完成时不跳不闪；开启「减少动态效果」时自动回退到静态图。
- [ ] 隐私政策页面已上线，游戏内有链接；旧地址跳转和公告正常；旧商城已关闭。

---

## 8. 需要你做的事

1. **美术**：先画小奶猫正面坐姿套件（5.3 的 A 套），用来做 5a 样品。之后按验收结果再画其余 11 套。
2. **英文游戏名**：暂定 *Cat Diary*，请确认或换一个。
3. **英文图片**：等 M4 盘点出所有带中文字的图片后，出对应的英文版（已知有封面标题图）。
4. **Google Cloud**：在 M3 开始前建好 OAuth 客户端并配置登录同意页面（见 M3 第 6 条）。
5. **英文校对**：M4 完成后，找英语母语者通读故事和日记文案（建议，不是必须）。
6. **旧商城**：确认白名单测试账号是否需要补偿。
7. **公告**：上线前一周发布改版公告，文案可以由我起草。
