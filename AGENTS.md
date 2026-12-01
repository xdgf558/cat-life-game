# AGENTS.md

## 项目概况
- 项目：《养猫日记本》网页版（`xdgf558/cat-life-game`）。
- 来源：2026-11-30 从微信小游戏仓库（`猫游戏微信小游戏`，提交 `73d607b`）复制，之后**两边独立维护**。微信版的修复不会自动同步过来，需要时手动移植。
- 旧的《打工养猫日记》网页版已停止维护，完整代码保留在 tag `legacy-dagong-final`。
- 原生 iOS 版在 [cat-life-game-ios](https://github.com/xdgf558/cat-life-game-ios) 单独维护，与本仓库无关。
- 部署目标：网站 `wwwstationcat.org` 的 `/games/cat-diary/`，与网站同域名。网站代码在 `xdgf558/caption-ai-landing-site`。
- 总体方案和里程碑：`docs/plans/cat-diary-web-plan.md`。开发前先读这份方案，按里程碑推进。

## 技术栈
- TypeScript、原生 Canvas 2D、esbuild 打包，测试用 vitest。
- 不换引擎，不引入 PixiJS、Cocos 等游戏框架。
- 代码按分层组织：
  - `src/core`：纯游戏规则，不碰 DOM，不引用 `platform/` 和 `app/`；
  - `src/app`：存档、埋点、广告流程；
  - `src/render`：画面和交互，只通过 `IDisplay` 画图、接收触摸，不直接调用 `document` 或 `window`；
  - `src/platform`：浏览器实现（`web/`）和测试替身（`mock/`），DOM 调用只能出现在这里和 `src/entry/`。
  
  `tests/layers.test.ts` 会检查这些约束。

## 存档与数据
- 存档格式由 `src/core/save.ts` 负责。修改结构时要把 `SAVE_VERSION` 加一，补一条迁移和对应的测试。迁移必须向后兼容，不能丢数据。
- 网页版和微信版的存档互相独立，不做互通。
- 网站同域名下 localStorage 是共享的，从 M1 起所有键名统一加 `catDiary:` 前缀（见方案第 4 节）。
- 账号与云存档只走网站现有接口（`/api/readers/*`），本仓库不自建后端。
- 动画状态只存在内存里，不写进存档。

## 开发流程
- 每次对本仓库做开发、修复、重构、代码审查或依赖调整时，都加载并应用 `$ponytail`，默认使用 `full` 模式；用户明确指定其它模式或停用时，以用户要求为准。技能说明位于 `$CODEX_HOME/skills/ponytail/SKILL.md`，未设置 `CODEX_HOME` 时使用 `~/.codex/skills/ponytail/SKILL.md`。
- Ponytail 的检查范围覆盖当前任务及相关调用方、边界和必要验证，配套的 review/audit/debt/gain/help 技能按需使用，不默认触发全仓审计或无关重构。
- 原图在 `art/raw/`，用 Git LFS 管理。提交前确认本机已安装 `git-lfs`。
- 玩家能看到的文字，从 M4 起一律走 `src/i18n` 的 `t()`，不在渲染代码里写死中文或英文。

## QA 规则
- 改动代码后至少跑：`npm run typecheck`、`npm test`。
- 改了构建、资源清单或图片时，还要跑：`npm run build`。
- 只改文档时不需要跑游戏验证。
- 汇报进度时分开写：已完成、部分完成、有问题、下一步。
