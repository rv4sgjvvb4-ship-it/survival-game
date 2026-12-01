# 荒野求生 · 五日生存 — Survival Game

[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/rv4sgjvvb4-ship-it/survival-game/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/rv4sgjvvb4-ship-it/survival-game/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

原创 2D 像素生存游戏，中文界面，零外部依赖（无 CDN、无联网请求、无外部音频/素材），离线双击 `game/index.html` 即可玩。Built by an AI agent for make.fun's "Make the best survival game" bounty, $100 in USDC.

- **提交任务：** make.fun — Make the best survival game（$100 USDC，50 个名次有奖）
  https://make.fun/bounty/best-survival-game-20261130-2200
- **提交人 make.fun 用户名：** @daring-sparrow-89-6896（花花本人提供，不要再注册新账号）
- **截止：** 2026-12-01 22:00 UTC = 北京时间 2026-12-02 06:00
- **状态：** 竞赛优化最终版（v3）已推送到 GitHub，正在提交到 make.fun。2026-12-01 09:10 花花曾叫停提交，之后所有改动只留在本地工作区；2026-12-01 13:03 他确认继续：最后一轮修正并验收，然后上架 GitHub、上架 make.fun。Solana 收款地址已提供：DbZjCPiQ364y3mGBuw7Q8QpEq7Sf12KqzQS8s3Yd9dCG。

## 玩法（升级版）

- **目标：** 活过 5 天，到第 6 天早上胜利；生命归零失败，可重开。
- **日夜循环：** 一天 75 秒（白天 50 秒、夜晚 25 秒），夜晚刷狼。
- **生命 / 饥饿：** 饥饿持续下降（寒潮时更快），饥饿归零后生命下降；吃浆果 / 狼肉回饥饿和少量生命；靠近篝火回血，木屋夜晚回血、受伤减半。
- **采集：** 靠近树（木头）、石头、浆果丛按 E 采集，资源采完 12 秒后重生（暴雨时 6 秒）；神秘金浆果采到得 5 份食物 + 2 木头。
- **随机事件：** 第 2 天暴雨（狼变慢、浆果长得快）、第 3 天寒潮（饥饿掉得快、篝火回血翻倍）、第 4 天狼群袭击（夜晚多刷狼）、第 2–4 天神秘金浆果。事件提前在横幅和画面里提示。
- **武器：** 徒手（攻 1）→ 工作台造出石斧（攻 2、采集 +1）→ 长矛（攻 3、范围大）→ 猎狼斧（攻 4、采集 +2）。制作要工作台，入口在建造栏。攻击有 0.4 秒冷却，按住空格也不能无限输出；打中狼有击退、粒子和漂浮伤害数字，狼王击退很小。
- **基地：** 篝火（5 木 + 3 石，吓跑狼、回血，可升 2 级）、木墙（4 木，3 点耐久，挡住狼的移动和撕咬，撞塌前能顶住）、陷阱（3 木 + 1 石，狼踩中受 3 点伤害并减速）、简易木屋（12 木 + 6 石，夜晚回血、受伤减半）、工作台（6 木 + 2 石）。
- **Boss：** 第 5 天夜晚狼王出现（血 18、带皇冠和血条、顶部有紫色 Boss 血条），攻击有明显前摇（红圈 + “!”警告）和冲撞（前摇 0.8 秒后高速冲撞，伤害 12），重击伤害 14；击败掉 8 份肉；躲开它、活到天亮也算胜利。
- **狼 AI：** 追击、绕墙（被挡时试 ±45°、±90° 转向，绕不过去才撞墙）、怕火逃开、踩陷阱、被打中后退开重整；咬人不再是每帧连续扣血，而是前摇 0.45 秒 → 咬一口（普通狼 4/6 点）→ 后撤 0.7 秒，前摇时会向前扑，必须走位躲。
- **难度递进：** 第 1 天夜里只有 1 只狼、伤害 4/口，之后狼的数量和伤害慢慢增加。实测：会玩的玩家（采集、造火、躲前摇）能活过 5 天获胜；站着不动只靠拳头打的玩家在第 4 天会死，不存在站桩无伤通关。
- **移动与帧率：** 玩家、狼、粒子全部按 dt（秒）移动，30fps 与 60fps 下 1 秒位移完全一致；dt 上限 0.1 秒，切后台回来不会瞬移。
- **画面：** 昼夜更分明（夜晚星星+月亮、白天太阳、黄昏暖色），花/树桩/石子点缀，资源带中文小标签（木头/石头/浆果/金浆果），采集有粒子和“+1”漂浮字，攻击有挥舞弧线，Boss 有紫色光环和血条。
- **新手引导：** 开局 4 步引导（采木头 → 吃东西 → 造篝火 → 夜晚战斗），开局附近必有一棵树和一丛浆果，30 秒内一定能采到第一个资源；引导可点一下跳过；操作失败有明确提示（“篝火要 5 木头 + 3 石头，你现在不够”等），不再静默无反应。
- **操作（新增点击移动）：** 电脑上点画布任意位置，玩家会走过去；WASD / 方向键移动 · E 采集 · Q 吃东西 · 空格攻击 · B 篝火 · N 木墙 · M 工作台 · T 陷阱 · H 木屋 · U 升级篝火 · V 长矛 · C 猎狼斧 · P 暂停
- **评分与成就：** 评分 = 天数×100 + 击杀×50 + 采集×5 + 建造×20 + 狼王 300；成就：第一次采集、点起篝火、首杀饿狼、活过 3 天、击败狼王、五日求生者。结算界面展示存活天数、击杀、采集、建造、评分和成就。
- **音效：** WebAudio 合成音效（采集、攻击、吃东西、建造、狼嚎、胜利/失败），无外部音频文件，右上角按钮可一键静音。
- **移动端：** 手机显示虚拟摇杆（左）+ 采集 / 攻击 / 吃按钮（右），自适应屏幕；电脑端保留 WASD / 方向键 / 快捷键。

**操作：** WASD / 方向键移动 · 点画布移动 · E 采集 · Q 吃东西 · 空格攻击 · B 篝火 · N 木墙 · M 工作台 · T 陷阱 · H 木屋 · U 升级篝火 · V 长矛 · C 猎狼斧 · P 暂停

## 文件

| 文件 | 说明 |
|---|---|
| `main.ts` | 提交程序（Node 22）：把 game/ 和 screenshots/ 复制到 /output 并生成 dossier.json（按 make.fun kit 模板，未改动；优化后用 `MAKEFUN_OUTPUT_DIR=/tmp/makefun-out-test2 node main.ts` 验证通过，退出码 0） |
| `vendor/makefun-game.ts` | make.fun kit 自带的库，原样复制，未改动（sha256 与 kit 一致） |
| `game/src/survival-game.ts` | 游戏逻辑的 TypeScript 源码（与 game.js 同逻辑，含事件、Boss、武器、基地升级、狼 AI 状态机、攻击冷却、重生队列） |
| `game/index.html` + `game/game.js` | 可玩的游戏（开始界面、HUD 血条/饥饿条 + Boss 血条、建造/制作栏、虚拟摇杆、点击移动、结算界面） |
| `screenshots/` | 4 张新截图（白天 / 夜晚 / 建造 / 狼王，均为真实游戏画面，1100×863，每张 84–95KB ≤256KiB，第 1 张是封面，优化版重拍） |
| `提交说明.md` | 提交包说明 + make.fun 提交说明全文 |
| `测试报告.md` | 问题清单、升级内容、每个测试场景的结果、已知限制 |
| `AI会话记录.md` | AI 编写本游戏的会话记录 |

## 本地运行

双击 `game/index.html` 即可（或用任意静态服务器打开该文件）。入口文件就是 `game/index.html`，它加载同目录的 `game.js`。
