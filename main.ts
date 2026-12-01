// main.ts — 荒野求生 · 五日生存 (Survival Game)
// 提交任务：make.fun — Make the best survival game
//   https://make.fun/bounty/best-survival-game-20261130-2200
// 提交人 make.fun 用户名：@daring-sparrow-89-6896（花花本人提供）
// 原创生存游戏源码（TypeScript）。可玩构建在 game/ 目录：
//   game/index.html + game/game.js（本文件的编译后纯 JS 构建，双击 game/index.html 即可离线游玩）
// 构建方式：把本文件用 tsc 编译为 game.js，或直接使用已提供的 game.js（逻辑与本文件一致）。
// 玩法：WASD 移动，E 采集，Q 吃东西，空格攻击，B 篝火，N 木墙，M 工作台，P 暂停。
// 目标：活过 5 天（到第 6 天早上胜利）；生命归零失败。

type Kind = 'tree' | 'rock' | 'berry';
type Scene = 'day' | 'night' | 'build' | 'hunt' | '';

interface Vec { x: number; y: number }
interface Resource extends Vec { kind: Kind; amount: number; max: number }
interface Wolf extends Vec { r: number; hp: number; speed: number }
interface Building extends Vec { r?: number }

export interface GameState {
  running: boolean; over: boolean; won: boolean; paused: boolean;
  day: number; time: number;
  hp: number; hunger: number;
  wood: number; stone: number; food: number;
  player: Vec & { r: number; speed: number; face: number };
  resources: Resource[]; wolves: Wolf[]; fires: Building[]; walls: Building[]; benches: Building[];
  axe: boolean; kills: number; gathered: number;
}

export const DAY_LEN = 75; // 一天 75 秒：白天 50 秒，夜晚 25 秒
export const WIN_DAY = 6;  // 到第 6 天早上即胜利（活过 5 天）

export function isNight(s: GameState): boolean { return s.time >= 50; }

function rand(a: number, b: number): number { return a + Math.random() * (b - a); }

function makeResource(kind: Kind): Resource {
  return { kind, x: rand(50, 910), y: rand(70, 560), amount: kind === 'berry' ? 2 : 3, max: kind === 'berry' ? 2 : 3 };
}

export function newState(scene: Scene = ''): GameState {
  const s: GameState = {
    running: false, over: false, won: false, paused: false,
    day: 1, time: 0, hp: 100, hunger: 100, wood: 0, stone: 0, food: 2,
    player: { x: 480, y: 300, r: 16, speed: 3.2, face: 1 },
    resources: [], wolves: [], fires: [], walls: [], benches: [],
    axe: false, kills: 0, gathered: 0,
  };
  (['tree','tree','tree','tree','tree','tree','rock','rock','rock','rock','berry','berry','berry','berry','berry'] as Kind[])
    .forEach(k => s.resources.push(makeResource(k)));
  if (scene === 'night') { s.time = 55; s.wood = 8; s.stone = 5; s.food = 3; spawnWolf(s); spawnWolf(s); }
  if (scene === 'build') { s.wood = 12; s.stone = 8; s.food = 5; s.fires.push({ x: 390, y: 360, r: 26 }); s.walls.push({ x: 560, y: 260 }); s.benches.push({ x: 520, y: 380 }); s.axe = true; }
  if (scene === 'hunt') { s.time = 58; s.wood = 6; s.food = 4; const w = spawnWolf(s); w.x = s.player.x + 90; w.y = s.player.y + 30; }
  return s;
}

export function spawnWolf(s: GameState): Wolf {
  const w: Wolf = { x: rand(40, 920), y: rand(80, 560), r: 15, hp: 3, speed: rand(1.4, 1.9) };
  s.wolves.push(w); return w;
}

/** 每帧推进：移动、时间、饥饿、篝火回血、夜晚刷狼、狼追咬、胜负判定。完整实现见 game/game.js（与本文件同逻辑）。 */
export function step(s: GameState, dt: number, keys: Record<string, boolean>): void {
  if (!s.running || s.over || s.paused) return;
  const p = s.player;
  const dx = (keys['arrowright'] || keys['d'] ? 1 : 0) - (keys['arrowleft'] || keys['a'] ? 1 : 0);
  const dy = (keys['arrowdown'] || keys['s'] ? 1 : 0) - (keys['arrowup'] || keys['w'] ? 1 : 0);
  if (dx || dy) { const n = Math.hypot(dx, dy); p.x += dx / n * p.speed; p.y += dy / n * p.speed; }
  p.x = Math.max(24, Math.min(936, p.x)); p.y = Math.max(56, Math.min(576, p.y));
  s.time += dt;
  if (s.time >= DAY_LEN) { s.time = 0; s.day += 1; if (s.day >= WIN_DAY) { s.won = true; s.over = true; s.running = false; return; } }
  s.hunger -= dt * 0.55;
  if (s.hunger <= 0) { s.hunger = 0; s.hp -= dt * 2; }
  s.fires.forEach(f => { if (Math.hypot(p.x - f.x, p.y - f.y) < 90) s.hp = Math.min(100, s.hp + dt * 1.5); });
  if (isNight(s) && s.wolves.length < 2 + Math.floor(s.day / 2) && Math.random() < 0.008) spawnWolf(s);
  if (!isNight(s) && s.wolves.length) s.wolves = [];
  s.wolves.forEach(w => {
    const d = Math.hypot(w.x - p.x, w.y - p.y);
    const nearFire = s.fires.some(f => Math.hypot(w.x - f.x, w.y - f.y) < 90);
    if (!nearFire && d > 10) { w.x += (p.x - w.x) / d * w.speed; w.y += (p.y - w.y) / d * w.speed; }
    if (d < 30) s.hp -= dt * 6;
  });
  if (s.hp <= 0) { s.hp = 0; s.over = true; s.running = false; }
}

export function gather(s: GameState): string {
  let best: Resource | null = null; let bd = 1e9;
  s.resources.forEach(r => { const d = Math.hypot(s.player.x - r.x, s.player.y - r.y); if (d < bd) { bd = d; best = r; } });
  if (!best || bd >= 55) return '附近没有可采集的东西';
  const gain = 1 + (s.axe ? 1 : 0); best.amount -= 1; s.gathered += gain;
  if (best.kind === 'tree') s.wood += gain;
  if (best.kind === 'rock') s.stone += gain;
  if (best.kind === 'berry') s.food += gain;
  if (best.amount <= 0) s.resources = s.resources.filter(x => x !== best);
  return `采集 +${gain}`;
}

export function eat(s: GameState): boolean {
  if (s.food <= 0) return false;
  s.food -= 1; s.hunger = Math.min(100, s.hunger + 30); s.hp = Math.min(100, s.hp + 5); return true;
}

export function attack(s: GameState): number {
  let hit = 0;
  s.wolves.forEach(w => { if (Math.hypot(s.player.x - w.x, s.player.y - w.y) < 70) { w.hp -= 1; hit += 1; } });
  s.wolves = s.wolves.filter(w => { if (w.hp <= 0) { s.kills += 1; s.food += 2; return false; } return true; });
  return hit;
}

export function build(s: GameState, kind: 'fire' | 'wall' | 'bench'): boolean {
  const p = s.player;
  if (kind === 'fire' && s.wood >= 5 && s.stone >= 3) { s.wood -= 5; s.stone -= 3; s.fires.push({ x: p.x + 40, y: p.y + 30, r: 26 }); return true; }
  if (kind === 'wall' && s.wood >= 4) { s.wood -= 4; s.walls.push({ x: p.x + 50, y: p.y }); return true; }
  if (kind === 'bench' && s.wood >= 6 && s.stone >= 2) { s.wood -= 6; s.stone -= 2; s.benches.push({ x: p.x + 40, y: p.y + 40 }); s.axe = true; return true; }
  return false;
}
