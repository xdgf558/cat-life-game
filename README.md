# 养猫日记本 · 网页版

在工作台合成物品、完成街坊的订单赚钱，回家陪小橘长大的养猫游戏。网页版从微信小游戏移植而来，计划部署在 `wwwstationcat.org/games/cat-diary/`。

- 总体方案与里程碑：[docs/plans/cat-diary-web-plan.md](docs/plans/cat-diary-web-plan.md)
- 玩法与数值设计：[docs/design/](docs/design/)
- 开发约定：[AGENTS.md](AGENTS.md)

## 本地开发

需要 Node.js 24 和 Git LFS（原图在 `art/raw/`）。

```bash
git lfs install && git lfs pull
npm ci
npm run dev        # 浏览器预览 http://localhost:8080，改代码自动刷新
```

预览页支持以下调试参数：
- `?safeTop=47&safeBottom=34`：模拟刘海屏；
- `?fill=1`：铺满整个窗口；
- `?festival=christmas`：不管日期，强制开启节日活动；
- `?packageDelay=3000`：模拟资源分组加载变慢。

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm run typecheck` | 类型检查 |
| `npm test` | 单元测试与经济模拟 |
| `npm run build` | 生成 `build/web/`（图片、音频、代码、页面），可用任意静态服务器打开 |
| `npm run build:code` | 只打包代码（CI 用） |

## 目录

```text
src/core       游戏规则（纯逻辑）
src/app        存档、埋点、广告流程
src/render     Canvas 画面与交互
src/platform   浏览器实现（web/）与测试替身（mock/）
src/entry      浏览器入口
tests/         vitest 测试
art/raw        原图（Git LFS）
audio/         音乐与音效
web/           页面壳
scripts/       构建脚本
```

旧版《打工养猫日记》网页版的代码保留在 tag `legacy-dagong-final`。
