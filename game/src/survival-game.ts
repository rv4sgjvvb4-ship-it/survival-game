// survival-game.ts — 荒野求生 · 五日生存（TypeScript 源码，与 game/game.js 同逻辑）
// 浏览器可玩构建在 game/ 目录：game/index.html + game/game.js（本文件的 JS 构建）。
// 核心保留：5 天生存 / 日夜 75 秒 / 饥饿 / 狼群 / 采集建造 / 胜负。
// 升级：随机事件（暴雨、寒潮、狼群袭击、神秘金浆果）、第五天夜晚 Boss 狼王、
// 武器系统（徒手→石斧→长矛→猎狼斧）、基地升级（篝火升级/陷阱/木屋）、
// 新手引导、评分与成就。
// 竞赛优化版修复：全实体 dt 帧率无关移动；狼绕墙转向 + 撞墙攻击（墙 HP 3）；
// 攻击冷却 0.4 秒；资源重生进本局队列（重启不带旧资源）；胜利成就先解锁再结算；
// 狼攻击前摇 + 狼王冲撞（前摇 0.8 秒、冲撞 12 伤）。音效、绘制与粒子只在 game.js 里，
// 本文件只含可独立验证的纯游戏逻辑。

export type Kind = 'tree' | 'rock' | 'berry' | 'gold';
export type Scene = 'day' | 'night' | 'build' | 'hunt' | 'boss' | '';
export type EventType = 'rain' | 'cold' | 'pack';
export type WolfAI = 'chase' | 'windup' | 'recover' | 'chargeTele' | 'charging';

export interface Vec { x: number; y: number }
export interface Resource extends Vec { kind: Kind; amount: number; max: number }
export interface Wolf extends Vec {
  r: number; hp: number; maxHp: number; speed: number; dmg: number; boss: boolean; slowUntil: number;
  ai: WolfAI; aiT: number; chargeCd: number; chargeTx: number; chargeTy: number;
  wallCd: number; walkPhase: number; struck: boolean; retreatT: number;
}
export interface Fire extends Vec { r: number; level: number }
export interface Wall extends Vec { hp: number }
export interface Building extends Vec { r?: number }
export interface Trap extends Vec { used: boolean }
export interface GameEvent { type: EventType; name: string; desc: string; until: number; day: number }
export interface RespawnItem { kind: Kind; at: number }

export interface GameState {
  sessionId: number;
  running: boolean; over: boolean; won: boolean; paused: boolean; started: boolean;
  day: number; time: number;
  hp: number; hunger: number; wood: number; stone: number; food: number;
  player: Vec & { r: number; speed: number; face: number; walkPhase: number };
  resources: Resource[]; wolves: Wolf[]; fires: Fire[]; walls: Wall[]; benches: Building[];
  traps: Trap[]; huts: Building[];
  weapon: number; axe: boolean; kills: number; gathered: number; built: number;
  bossKilled: boolean; bossSpawned: boolean;
  achievements: Record<string, boolean>; lastHurt: number; hurtFlash: number; shake: number;
  event: GameEvent | null; weather: 'clear' | 'rain' | 'snow';
  tutorialStep: number; tutorialDone: boolean;
  eventDayDone: Record<number, boolean>; goldSpawnedDay: number; nightSpawnedDay: number;
  respawnQueue: RespawnItem[]; attackCd: number; swingT: number;
  moveTarget: Vec | null; lastMissMsg: number;
}

export const DAY_LEN = 75; // 一天 75 秒：白天 50 秒，夜晚 25 秒
export const DAY_PART = 50;
export const WIN_DAY = 6;  // 到第 6 天早上即胜利（活过 5 天）
export const FPS = 60;
export const ATTACK_CD = 0.4; // 攻击冷却（秒）

let sessionCounter = 0;

export const WEAPONS = [
  { name: '徒手', dmg: 1, range: 70, gather: 0 },
  { name: '石斧', dmg: 2, range: 75, gather: 1 },
  { name: '长矛', dmg: 3, range: 95, gather: 1 },
  { name: '猎狼斧', dmg: 4, range: 85, gather: 2 },
];
export const ACHIEVEMENTS: Record<string, string> = {
  first_gather: '第一次采集', first_fire: '点起篝火', first_kill: '首杀饿狼',
  day3: '活过 3 天', boss: '击败狼王', win: '五日求生者',
};

export function isNight(s: GameState): boolean { return s.time >= DAY_PART; }
export function score(s: GameState): number {
  return (s.day - 1) * 100 + s.kills * 50 + s.gathered * 5 + s.built * 20 + (s.bossKilled ? 300 : 0);
}
export function unlock(s: GameState, id: string): void { s.achievements[id] = true; }
export function eventActive(s: GameState, type: EventType): boolean {
  return !!(s.event && s.event.type === type && (type === 'pack' || s.time < s.event.until));
}
export function segHitsCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number): boolean {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / len2)) : 0;
  const px = ax + dx * t, py = ay + dy * t;
  return Math.hypot(px - cx, py - cy) < r;
}
export function wallBetween(s: GameState, ax: number, ay: number, bx: number, by: number): Wall | null {
  for (const wl of s.walls) if (segHitsCircle(ax, ay, bx, by, wl.x, wl.y, 26)) return wl;
  return null;
}

function rand(a: number, b: number): number { return a + Math.random() * (b - a); }
function clamp(v: number, a: number, b: number): number { return Math.max(a, Math.min(b, v)); }

function makeResource(kind: Kind, x?: number, y?: number): Resource {
  return { kind, x: x ?? rand(50, 910), y: y ?? rand(70, 560), amount: kind === 'berry' ? 2 : kind === 'gold' ? 1 : 3, max: kind === 'berry' ? 2 : kind === 'gold' ? 1 : 3 };
}

export function makeWolf(s: GameState, boss = false, x?: number, y?: number): Wolf {
  return boss
    ? { x: x ?? rand(40, 920), y: y ?? rand(80, 560), r: 26, hp: 18, maxHp: 18, speed: 132, dmg: 14, boss: true, slowUntil: 0, ai: 'chase', aiT: 0, chargeCd: 3, chargeTx: 0, chargeTy: 0, wallCd: 0, walkPhase: 0, struck: false, retreatT: 0 }
    : { x: x ?? rand(40, 920), y: y ?? rand(80, 560), r: 15, hp: 3, maxHp: 3, speed: (1.3 + s.day * 0.08) * FPS, dmg: s.day <= 2 ? 4 : 6, boss: false, slowUntil: 0, ai: 'chase', aiT: 0, chargeCd: 0, chargeTx: 0, chargeTy: 0, wallCd: 0, walkPhase: 0, struck: false, retreatT: 0 };
}

export function spawnWolf(s: GameState, boss = false): Wolf {
  const edge = Math.floor(rand(0, 4));
  const x = edge === 0 ? 24 : edge === 1 ? 936 : rand(40, 920);
  const y = edge === 2 ? 64 : edge === 3 ? 576 : rand(80, 560);
  const w = makeWolf(s, boss, x, y);
  s.wolves.push(w); return w;
}

export function newState(scene: Scene = ''): GameState {
  const s: GameState = {
    sessionId: ++sessionCounter,
    running: false, over: false, won: false, paused: false, started: false,
    day: 1, time: 0, hp: 100, hunger: 100, wood: 0, stone: 0, food: 2,
    player: { x: 480, y: 300, r: 16, speed: 3.4 * FPS, face: 1, walkPhase: 0 },
    resources: [], wolves: [], fires: [], walls: [], benches: [], traps: [], huts: [],
    weapon: 0, axe: false, kills: 0, gathered: 0, built: 0,
    bossKilled: false, bossSpawned: false, achievements: {},
    lastHurt: 0, hurtFlash: 0, shake: 0, event: null, weather: 'clear',
    tutorialStep: 0, tutorialDone: false, eventDayDone: {}, goldSpawnedDay: 0, nightSpawnedDay: 0,
    respawnQueue: [], attackCd: 0, swingT: 0, moveTarget: null, lastMissMsg: 0,
  };
  (['tree', 'tree', 'tree', 'tree', 'tree', 'tree', 'rock', 'rock', 'rock', 'rock', 'berry', 'berry', 'berry', 'berry', 'berry'] as Kind[])
    .forEach(k => s.resources.push(makeResource(k)));
  s.resources.push(makeResource('tree', 580, 300)); // 新手引导：开局附近必有可采资源
  s.resources.push(makeResource('berry', 400, 390));
  if (scene === 'night') { s.time = 55; s.wood = 8; s.stone = 5; s.food = 3; spawnWolf(s); spawnWolf(s); }
  if (scene === 'build') {
    s.wood = 20; s.stone = 14; s.food = 6;
    s.fires.push({ x: 390, y: 360, r: 26, level: 1 }); s.walls.push({ x: 560, y: 260, hp: 3 });
    s.benches.push({ x: 520, y: 380 }); s.traps.push({ x: 440, y: 240 }); s.huts.push({ x: 620, y: 360 });
    s.weapon = 1; s.axe = true; s.built = 5;
  }
  if (scene === 'hunt') { s.time = 58; s.wood = 6; s.food = 4; const w = spawnWolf(s); w.x = s.player.x + 90; w.y = s.player.y + 30; }
  if (scene === 'boss') { s.day = 5; s.time = 52; s.wood = 10; s.stone = 8; s.food = 6; s.weapon = 2; s.axe = true; spawnWolf(s, true); s.bossSpawned = true; }
  return s;
}

export function setEvent(s: GameState, type: EventType, name: string, desc: string, dur: number): void {
  s.event = { type, name, desc, until: s.time + dur, day: s.day };
}
export function dayStartEvent(s: GameState): void {
  if (s.eventDayDone[s.day]) return;
  s.eventDayDone[s.day] = true;
  if (s.day === 2) setEvent(s, 'rain', '暴雨来了', '雨持续 30 秒，狼变慢了，浆果长得更快', 30);
  if (s.day === 3) setEvent(s, 'cold', '寒潮来了', '寒潮 40 秒，饥饿掉得更快，靠近篝火回血翻倍', 40);
  if (s.day === 4) setEvent(s, 'pack', '狼群袭击', '今晚会有更多狼，提前造好陷阱和木墙', 999);
  if (s.day >= 2 && s.day <= 4 && s.goldSpawnedDay !== s.day) {
    s.goldSpawnedDay = s.day;
    s.resources.push(makeResource('gold', rand(120, 840), rand(120, 480)));
  }
}

function pushOutOfWalls(s: GameState, e: { x: number; y: number; r: number }): void {
  s.walls.forEach(wl => {
    const dx = e.x - wl.x, dy = e.y - wl.y, d = Math.hypot(dx, dy), min = 22 + e.r * 0.4;
    if (d < min && d > 0.01) { e.x = wl.x + dx / d * min; e.y = wl.y + dy / d * min; }
  });
  e.x = clamp(e.x, 24, 936); e.y = clamp(e.y, 56, 576);
}

function wolfBlocked(s: GameState, x: number, y: number, w: Wolf): Wall | null {
  for (const wl of s.walls) if (Math.hypot(x - wl.x, y - wl.y) < 22 + w.r * 0.4) return wl;
  return null;
}

function tryMoveWolf(s: GameState, w: Wolf, dx: number, dy: number, stepLen: number): 'free' | 'steered' | 'blocked' {
  const base = Math.atan2(dy, dx);
  const angles = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, 3 * Math.PI / 4, -3 * Math.PI / 4, Math.PI];
  for (const a of angles) {
    const ang = base + a;
    let nx = clamp(w.x + Math.cos(ang) * stepLen, 24, 936);
    let ny = clamp(w.y + Math.sin(ang) * stepLen, 56, 576);
    if (!wolfBlocked(s, nx, ny, w)) {
      // 只能往回退（±135°/180°）也算被挡住：原地撞墙，而不是掉头走开
      if (Math.abs(a) >= 3 * Math.PI / 4) return 'blocked';
      w.x = nx; w.y = ny; return a === 0 ? 'free' : 'steered';
    }
  }
  return 'blocked';
}

function wolfBite(s: GameState, w: Wolf, now: number): boolean {
  const p = s.player;
  if (wallBetween(s, w.x, w.y, p.x, p.y)) return false;
  const nearHut = s.huts.some(h => Math.hypot(p.x - h.x, p.y - h.y) < 110);
  const real = w.dmg * (nearHut && isNight(s) ? 0.5 : 1);
  s.hp -= real; s.hurtFlash = 0.35; s.shake = 4; s.lastHurt = now;
  return true;
}

function wolfAttackWall(s: GameState, w: Wolf, now: number): void {
  if (now - (w.wallCd || 0) < 1000) return;
  w.wallCd = now;
  let wall = wallBetween(s, w.x, w.y, s.player.x, s.player.y);
  if (!wall) {
    let best: Wall | null = null, bd = 1e9;
    s.walls.forEach(wl => { const d = Math.hypot(w.x - wl.x, w.y - wl.y); if (d < bd) { bd = d; best = wl; } });
    if (!best || bd > 48) return;
    wall = best;
  }
  wall.hp -= 1;
  if (wall.hp <= 0) s.walls = s.walls.filter(x => x !== wall);
}

export function settleDeadWolves(s: GameState): boolean {
  let bossDown = false;
  s.wolves = s.wolves.filter(w => {
    if (w.hp <= 0) {
      s.kills += 1; unlock(s, 'first_kill');
      if (w.boss) { s.bossKilled = true; s.food += 8; unlock(s, 'boss'); bossDown = true; }
      else s.food += 2;
      return false;
    }
    return true;
  });
  return bossDown;
}

function updateWolf(s: GameState, w: Wolf, dt: number, now: number): void {
  const p = s.player, d = Math.hypot(w.x - p.x, w.y - p.y);
  let nearFire: Fire | null = null;
  s.fires.forEach(f => { if (Math.hypot(w.x - f.x, w.y - f.y) < (f.level >= 2 ? 120 : 90)) nearFire = f; });
  const spd = w.speed * (eventActive(s, 'rain') ? 0.8 : 1) * (now < w.slowUntil ? 0.5 : 1);
  w.walkPhase += dt * (w.ai === 'chase' ? 10 : 4);
  // 被打中后退开重整（普通狼 0.6 秒，狼王只退 0.25 秒）：站着不动连打三下磨死狼的打法不再成立
  if (w.retreatT > 0) {
    w.retreatT -= dt;
    const rx = w.x - p.x, ry = w.y - p.y, rd = Math.hypot(rx, ry) || 1;
    w.x += rx / rd * spd * dt; w.y += ry / rd * spd * dt;
    pushOutOfWalls(s, w);
    return;
  }
  if (w.ai === 'windup') {
    // 前摇时向前扑（速度 60%）：被击退后仍能追上，站桩硬拼会被咬中，必须走位躲
    const lx = p.x - w.x, ly = p.y - w.y, ld = Math.hypot(lx, ly) || 1;
    w.x += lx / ld * spd * 0.6 * dt; w.y += ly / ld * spd * 0.6 * dt;
    pushOutOfWalls(s, w);
    w.aiT -= dt;
    if (w.aiT <= 0) {
      if (d < (w.boss ? 52 : 38)) wolfBite(s, w, now);
      w.ai = 'recover'; w.aiT = w.boss ? 1.0 : 0.7;
    }
    return;
  }
  if (w.ai === 'recover') { w.aiT -= dt; if (w.aiT <= 0) w.ai = 'chase'; return; }
  if (w.boss && w.ai === 'chargeTele') {
    w.aiT -= dt;
    if (w.aiT <= 0) { w.ai = 'charging'; w.aiT = 0.45; w.struck = false; }
    return;
  }
  if (w.boss && w.ai === 'charging') {
    const cdx = w.chargeTx - w.x, cdy = w.chargeTy - w.y, cd = Math.hypot(cdx, cdy) || 1;
    w.x += cdx / cd * 380 * dt; w.y += cdy / cd * 380 * dt;
    pushOutOfWalls(s, w);
    if (!w.struck && Math.hypot(w.x - p.x, w.y - p.y) < 44) {
      w.struck = true;
      if (!wallBetween(s, w.x, w.y, p.x, p.y)) { s.hp -= 12; s.hurtFlash = 0.4; s.shake = 6; }
    }
    w.aiT -= dt;
    if (w.aiT <= 0) { w.ai = 'recover'; w.aiT = 1.0; w.chargeCd = 4; }
    return;
  }
  if (nearFire) {
    const fx = w.x - nearFire.x, fy = w.y - nearFire.y, fd = Math.hypot(fx, fy) || 1;
    w.x += fx / fd * spd * 0.9 * dt; w.y += fy / fd * spd * 0.9 * dt;
    pushOutOfWalls(s, w);
    return;
  }
  if (w.boss) {
    w.chargeCd -= dt;
    if (w.chargeCd <= 0 && d > 120 && d < 320) {
      w.ai = 'chargeTele'; w.aiT = 0.8; w.chargeTx = p.x; w.chargeTy = p.y;
      return;
    }
  }
  if (d > 12) {
    const res = tryMoveWolf(s, w, p.x - w.x, p.y - w.y, spd * dt);
    if (res === 'blocked') wolfAttackWall(s, w, now);
  }
  s.traps.forEach(t => { if (!t.used && Math.hypot(w.x - t.x, w.y - t.y) < 22) { t.used = true; w.hp -= 3; w.slowUntil = now + 3000; } });
  const biteRange = w.boss ? 46 : 32;
  if (d < biteRange && !wallBetween(s, w.x, w.y, p.x, p.y)) {
    w.ai = 'windup'; w.aiT = w.boss ? 0.7 : 0.45;
  }
}

/** 每帧推进：移动、时间、事件、饥饿、篝火/木屋回血、夜晚刷狼（含 Boss）、狼 AI、胜负判定。 */
export function step(s: GameState, dt: number, keys: Record<string, boolean>, now = Date.now()): void {
  if (!s.running || s.over || s.paused) return;
  const p = s.player;
  if (s.attackCd > 0) s.attackCd -= dt;
  if (s.swingT > 0) s.swingT -= dt;
  let dx = (keys['arrowright'] || keys['d'] ? 1 : 0) - (keys['arrowleft'] || keys['a'] ? 1 : 0);
  let dy = (keys['arrowdown'] || keys['s'] ? 1 : 0) - (keys['arrowup'] || keys['w'] ? 1 : 0);
  let moving = false;
  if (dx || dy) {
    const n = Math.hypot(dx, dy); if (n > 1) { dx /= n; dy /= n; }
    p.x += dx * p.speed * dt; p.y += dy * p.speed * dt;
    p.face = dx < -0.1 ? -1 : dx > 0.1 ? 1 : p.face;
    moving = true; s.moveTarget = null;
  } else if (s.moveTarget) {
    const tx = s.moveTarget.x - p.x, ty = s.moveTarget.y - p.y, td = Math.hypot(tx, ty);
    if (td < 10) s.moveTarget = null;
    else { p.x += tx / td * p.speed * dt; p.y += ty / td * p.speed * dt; p.face = tx < -0.1 ? -1 : tx > 0.1 ? 1 : p.face; moving = true; }
  }
  if (moving) p.walkPhase += dt * 10;
  p.x = clamp(p.x, 24, 936); p.y = clamp(p.y, 56, 576);
  s.walls.forEach(wl => {
    if (Math.abs(p.x - wl.x) < 28 && Math.abs(p.y - wl.y) < 28) {
      if (Math.abs(p.x - wl.x) > Math.abs(p.y - wl.y)) p.x = wl.x + (p.x < wl.x ? -28 : 28);
      else p.y = wl.y + (p.y < wl.y ? -28 : 28);
    }
  });
  // 资源重生队列：本局的才补回，重启后旧队列随旧 state 丢弃
  const nowMs = Date.now();
  if (s.respawnQueue.length) {
    const due: Kind[] = [];
    s.respawnQueue = s.respawnQueue.filter(q => { if (nowMs >= q.at) { due.push(q.kind); return false; } return true; });
    due.forEach(k => s.resources.push(makeResource(k)));
  }
  s.time += dt;
  if (s.time >= DAY_LEN) {
    s.time = 0; s.day += 1;
    if (s.day >= WIN_DAY) { s.won = true; s.over = true; s.running = false; unlock(s, 'win'); return; }
    if (s.day >= 3) unlock(s, 'day3');
    dayStartEvent(s);
  }
  const cold = eventActive(s, 'cold');
  s.hunger -= dt * (cold ? 0.72 : 0.45);
  if (s.hunger <= 0) { s.hunger = 0; s.hp -= dt * 2; }
  const nearHut = s.huts.some(h => Math.hypot(p.x - h.x, p.y - h.y) < 110);
  s.fires.forEach(f => {
    const r = f.level >= 2 ? 120 : 90, heal = (f.level >= 2 ? 3 : 1.5) * (cold ? 2 : 1);
    if (Math.hypot(p.x - f.x, p.y - f.y) < r) s.hp = Math.min(100, s.hp + dt * heal);
  });
  if (nearHut && isNight(s)) s.hp = Math.min(100, s.hp + dt * 2);
  const cap = s.day === 1 ? 1 : s.day === 2 ? 2 : s.day === 3 ? 3 : s.day === 4 ? 3 : 4;
  if (isNight(s)) {
    if (s.nightSpawnedDay !== s.day) {
      s.nightSpawnedDay = s.day;
      spawnWolf(s);
      if (s.day === 4 && eventActive(s, 'pack')) spawnWolf(s);
    }
    const normals = s.wolves.filter(w => !w.boss).length;
    if (s.day === 4 && eventActive(s, 'pack') && s.wolves.length < cap + 2 && Math.random() < dt * 0.72) spawnWolf(s);
    else if (normals < cap && Math.random() < dt * 0.72) spawnWolf(s);
    if (s.day === 5 && !s.bossSpawned && s.time >= 50) { s.bossSpawned = true; spawnWolf(s, true); }
  } else if (s.wolves.length) s.wolves = s.wolves.filter(w => w.boss);
  s.wolves.forEach(w => updateWolf(s, w, dt, now));
  s.traps = s.traps.filter(t => !t.used);
  settleDeadWolves(s);
  if (s.hurtFlash > 0) s.hurtFlash -= dt;
  if (s.shake > 0) s.shake -= dt * 8;
  if (s.hp <= 0) { s.hp = 0; s.over = true; s.running = false; }
}

export function nearestResource(s: GameState): Resource | null {
  let best: Resource | null = null; let bd = 1e9;
  s.resources.forEach(r => { const d = Math.hypot(s.player.x - r.x, s.player.y - r.y); if (d < bd) { bd = d; best = r; } });
  return bd < 60 ? best : null;
}

export function gather(s: GameState): string {
  const r = nearestResource(s);
  if (!r) return '附近没有可采集的东西';
  const gain = 1 + WEAPONS[s.weapon].gather;
  r.amount -= 1; s.gathered += gain;
  if (r.kind === 'tree') s.wood += gain;
  if (r.kind === 'rock') s.stone += gain;
  if (r.kind === 'berry') s.food += gain;
  if (r.kind === 'gold') { s.food += 5; s.wood += 2; }
  unlock(s, 'first_gather');
  if (s.tutorialStep === 0) s.tutorialStep = 1;
  if (r.amount <= 0) {
    s.resources = s.resources.filter(x => x !== r);
    // 重生进本局队列，由 step() 按时间补回；重启会新建 state，旧队列随旧局丢弃
    s.respawnQueue.push({ kind: r.kind, at: Date.now() + (eventActive(s, 'rain') ? 6000 : 12000) });
  }
  return `采集 +${gain}`;
}

export function eat(s: GameState): boolean {
  if (s.food <= 0) return false;
  s.food -= 1; s.hunger = Math.min(100, s.hunger + 30); s.hp = Math.min(100, s.hp + 5);
  if (s.tutorialStep === 1) s.tutorialStep = 2;
  return true;
}

export function attack(s: GameState): number {
  if (s.attackCd > 0) return 0; // 冷却中不输出
  s.attackCd = ATTACK_CD; s.swingT = 0.18;
  const wp = WEAPONS[s.weapon];
  let hit = 0;
  s.wolves.forEach(w => {
    if (Math.hypot(s.player.x - w.x, s.player.y - w.y) < wp.range) {
      w.hp -= wp.dmg; hit += 1;
      w.retreatT = w.boss ? 0.25 : 0.6; // 被打中后退开重整，站桩连打不再成立
      const dx = w.x - s.player.x, dy = w.y - s.player.y, d = Math.hypot(dx, dy) || 1;
      const kb = w.boss ? 6 : 18; // 狼王很重，击退很小：不能靠击退把它推出攻击范围来无伤磨死
      w.x += dx / d * kb; w.y += dy / d * kb;
      pushOutOfWalls(s, w);
    }
  });
  settleDeadWolves(s);
  return hit;
}

export function build(s: GameState, kind: 'fire' | 'wall' | 'bench' | 'trap' | 'hut' | 'upgradeFire'): boolean {
  const p = s.player;
  if (kind === 'fire' && s.wood >= 5 && s.stone >= 3) {
    s.wood -= 5; s.stone -= 3; s.fires.push({ x: p.x + 40, y: p.y + 30, r: 26, level: 1 });
    s.built += 1; unlock(s, 'first_fire');
    if (s.tutorialStep === 2) s.tutorialStep = 3;
    return true;
  }
  if (kind === 'wall' && s.wood >= 4) { s.wood -= 4; s.walls.push({ x: p.x + 50, y: p.y, hp: 3 }); s.built += 1; return true; }
  if (kind === 'bench' && s.wood >= 6 && s.stone >= 2 && !s.benches.length) {
    s.wood -= 6; s.stone -= 2; s.benches.push({ x: p.x + 40, y: p.y + 40 }); s.weapon = 1; s.axe = true; s.built += 1; return true;
  }
  if (kind === 'trap' && s.wood >= 3 && s.stone >= 1) { s.wood -= 3; s.stone -= 1; s.traps.push({ x: p.x + 30, y: p.y - 30, used: false }); s.built += 1; return true; }
  if (kind === 'hut' && s.wood >= 12 && s.stone >= 6 && !s.huts.length) { s.wood -= 12; s.stone -= 6; s.huts.push({ x: p.x + 60, y: p.y + 50 }); s.built += 1; return true; }
  if (kind === 'upgradeFire') {
    const f = s.fires[0];
    if (f && f.level < 2 && s.wood >= 4 && s.stone >= 2) { s.wood -= 4; s.stone -= 2; f.level = 2; s.built += 1; return true; }
  }
  return false;
}

export function craft(s: GameState, weaponIdx: 2 | 3): boolean {
  if (!s.benches.length || weaponIdx <= s.weapon) return false;
  if (weaponIdx === 2 && s.wood >= 8 && s.stone >= 4) { s.wood -= 8; s.stone -= 4; s.weapon = 2; s.built += 1; return true; }
  if (weaponIdx === 3 && s.wood >= 10 && s.stone >= 8 && s.food >= 2) { s.wood -= 10; s.stone -= 8; s.food -= 2; s.weapon = 3; s.built += 1; return true; }
  return false;
}
