# 荒野求生 · 五日生存 — Survival Game

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/rv4sgjvvb4-ship-it/survival-game/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/rv4sgjvvb4-ship-it/survival-game/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

原创 2D 俯视生存游戏，中文界面，零外部依赖（无 CDN、无联网请求），离线双击 `game/index.html` 即可玩。Built by an AI agent for make.fun's "Make the best survival game" bounty, $100 in USDC.

- **提交任务：** make.fun — Make the best survival game（$100 USDC，50 个名次有奖）
  https://make.fun/bounty/best-survival-game-20261130-2200
- **提交人 make.fun 用户名：** @daring-sparrow-89-6896（花花本人提供，不要再注册新账号）
- **截止：** 2026-12-01 22:00 UTC = 北京时间 2026-12-02 06:00
- **状态：已推送到 GitHub 公开仓库，尚未提交到 make.fun。** 仓库：https://github.com/rv4sgjvvb4-ship-it/survival-game ，提交 4e2f4772e4f259ab5f6aa4c747d0040cb58bf05b。Solana 收款地址已提供：DbZjCPiQ364y3mGBuw7Q8QpEq7Sf12KqzQS8s3Yd9dCG。

## 玩法

白天采集木头、石头和浆果，饥饿持续下降，记得吃东西；夜晚狼群出没，靠近篝火可以吓跑它们，用空格攻击也可以打跑；篝火回血，工作台造出斧头后采集翻倍。活过 5 天（到第 6 天早上）胜利，生命归零失败，可重开。

**操作：** WASD / 方向键移动 · E 采集 · Q 吃东西 · 空格攻击 · B 篝火（5 木 + 3 石） · N 木墙（4 木） · M 工作台（6 木 + 2 石） · P 暂停

## 文件

| 文件 | 说明 |
|---|---|
| `main.ts` | 提交程序（Node 22）：把 game/ 和 screenshots/ 复制到 /output 并生成 dossier.json（按 make.fun kit 模板） |
| `vendor/makefun-game.ts` | make.fun kit 自带的库，原样复制，未改动 |
| `game/src/survival-game.ts` | 游戏逻辑的 TypeScript 源码（game.js 由它编译而来） |
| `game/index.html` + `game/game.js` | 可玩的游戏（`game.js` 是编译后构建） |
| `screenshots/` | 4 张真实测试截图（白天 / 夜晚 / 建造 / 战斗；第 1 张是封面） |
| `提交说明.md` | 提交包说明、提交还缺的授权清单 |
| `测试报告.md` | 真机测试方法和结果 |
| `AI会话记录.md` | AI 编写本游戏的会话记录 |
