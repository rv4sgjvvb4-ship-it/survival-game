// 荒野求生 · 五日生存 — 竞赛优化版（原创，零外部依赖，离线可玩）
// 核心保留：5 天生存 / 日夜 75 秒 / 饥饿 / 狼群 / 采集建造 / 胜负 / 随机事件 / 狼王 Boss。
// 本版修复：全实体 dt 帧率无关移动；狼绕墙转向 + 撞墙攻击；墙体 HP 与防线；
// 攻击冷却；重生队列取代 setTimeout（重启无旧资源）；胜利成就先解锁再结算；
// 狼/狼王攻击前摇 + 狼王冲撞；走路动画、漂浮文字、点击移动、Boss 血条。
// 本文件是浏览器可玩构建；同逻辑的 TypeScript 源码见 game/src/survival-game.ts。
(function () {
  'use strict';
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height;
  var DAY_LEN = 75, DAY_PART = 50, WIN_DAY = 6;
  var FPS = 60; // 速度以“每秒像素”计，移动时乘 dt；60fps 时与旧版每帧速度一致
  var ATTACK_CD = 0.4; // 攻击冷却（秒），按住空格也不能无限输出

  var state = null, keys = {}, joy = { x: 0, y: 0 }, msgTimer = null, last = Date.now();
  var audio = null, muted = false, sessionCounter = 0;

  function $(id) { return document.getElementById(id); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function isNight(s) { return s.time >= DAY_PART; }
  // 线段 ab 与圆心 c、半径 r 是否相交（用于“墙是否挡在狼与玩家之间”）
  function segHitsCircle(ax, ay, bx, by, cx, cy, r) {
    var dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    var t = len2 ? clamp(((cx - ax) * dx + (cy - ay) * dy) / len2, 0, 1) : 0;
    var px = ax + dx * t, py = ay + dy * t;
    return Math.hypot(px - cx, py - cy) < r;
  }
  function wallBetween(s, ax, ay, bx, by) {
    for (var i = 0; i < s.walls.length; i++) {
      if (segHitsCircle(ax, ay, bx, by, s.walls[i].x, s.walls[i].y, 26)) return s.walls[i];
    }
    return null;
  }

  // ---------- 音效（WebAudio 合成，无外部音频） ----------
  function beep(freq, dur, type, vol, slideTo) {
    if (muted || !audio) return;
    try {
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, audio.currentTime);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, audio.currentTime + dur);
      g.gain.setValueAtTime(vol || 0.12, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
      o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
    } catch (e) {}
  }
  function sfx(name) {
    if (name === 'gather') beep(660, 0.12, 'triangle', 0.12, 880);
    if (name === 'eat') beep(440, 0.15, 'sine', 0.12, 550);
    if (name === 'hit') beep(180, 0.12, 'square', 0.12, 90);
    if (name === 'hurt') beep(140, 0.25, 'sawtooth', 0.14, 70);
    if (name === 'build') { beep(330, 0.1, 'triangle', 0.12); setTimeout(function () { beep(520, 0.12, 'triangle', 0.12); }, 90); }
    if (name === 'howl') beep(420, 0.7, 'sine', 0.08, 820);
    if (name === 'event') { beep(520, 0.15, 'triangle', 0.12); setTimeout(function () { beep(390, 0.2, 'triangle', 0.12); }, 130); }
    if (name === 'win') [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { beep(f, 0.25, 'triangle', 0.14); }, i * 140); });
    if (name === 'lose') [400, 320, 240, 160].forEach(function (f, i) { setTimeout(function () { beep(f, 0.3, 'sawtooth', 0.1); }, i * 160); });
    if (name === 'boss') beep(90, 0.8, 'sawtooth', 0.16, 60);
    if (name === 'warn') { beep(220, 0.15, 'square', 0.12, 440); setTimeout(function () { beep(220, 0.15, 'square', 0.12, 440); }, 180); }
  }
  function ensureAudio() {
    if (!audio) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; } }
    if (audio && audio.state === 'suspended') audio.resume();
  }

  // ---------- 状态 ----------
  var WEAPONS = [
    { name: '徒手', dmg: 1, range: 70, gather: 0 },
    { name: '石斧', dmg: 2, range: 75, gather: 1 },
    { name: '长矛', dmg: 3, range: 95, gather: 1 },
    { name: '猎狼斧', dmg: 4, range: 85, gather: 2 }
  ];
  var ACH = {
    first_gather: '🌱 第一次采集', first_fire: '🔥 点起篝火', first_kill: '🐺 首杀饿狼',
    day3: '🌄 活过 3 天', boss: '👑 击败狼王', win: '🏆 五日求生者'
  };
  function unlock(s, id) {
    if (!s.achievements[id]) { s.achievements[id] = true; msg('🏅 成就解锁：' + ACH[id]); }
  }
  function score(s) { return (s.day - 1) * 100 + s.kills * 50 + s.gathered * 5 + s.built * 20 + (s.bossKilled ? 300 : 0); }
  function addFloat(s, x, y, text, color) {
    s.particles.push({ x: x, y: y, vx: 0, vy: -34, kind: 'float', text: text, color: color || '#fff', life: 0.9, maxLife: 0.9 });
  }
  function burst(s, x, y, color, n) {
    for (var i = 0; i < (n || 6); i++) {
      var a = Math.random() * Math.PI * 2, sp = rand(40, 130);
      s.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 30, kind: 'chip', color: color, life: rand(0.3, 0.6), maxLife: 0.6 });
    }
  }

  function makeResource(kind, x, y) {
    return { kind: kind, x: x !== undefined ? x : rand(50, W - 50), y: y !== undefined ? y : rand(70, H - 40),
      amount: kind === 'berry' ? 2 : kind === 'gold' ? 1 : 3, max: kind === 'berry' ? 2 : kind === 'gold' ? 1 : 3 };
  }
  function makeWolf(s, boss, x, y) {
    var w = boss
      ? { x: x, y: y, r: 26, hp: 18, maxHp: 18, speed: 132, dmg: 14, boss: true, slowUntil: 0,
          ai: 'chase', aiT: 0, chargeCd: 3, chargeTx: 0, chargeTy: 0, wallCd: 0, walkPhase: 0, struck: false, retreatT: 0 }
      : { x: x, y: y, r: 15, hp: 3, maxHp: 3, speed: (1.3 + s.day * 0.08) * FPS, dmg: s.day <= 2 ? 4 : 6, boss: false, slowUntil: 0,
          ai: 'chase', aiT: 0, chargeCd: 0, chargeTx: 0, chargeTy: 0, wallCd: 0, walkPhase: 0, struck: false, retreatT: 0 };
    return w;
  }
  function spawnWolf(s, boss) {
    var edge = Math.floor(rand(0, 4));
    var x = edge === 0 ? 24 : edge === 1 ? W - 24 : rand(40, W - 40);
    var y = edge === 2 ? 64 : edge === 3 ? H - 24 : rand(80, H - 40);
    var w = makeWolf(s, boss, x, y);
    s.wolves.push(w); return w;
  }
  function newState(scene) {
    var s = {
      sessionId: ++sessionCounter,
      running: false, over: false, won: false, paused: false, started: false,
      day: 1, time: 0, hp: 100, hunger: 100, wood: 0, stone: 0, food: 2,
      player: { x: W / 2, y: H / 2, r: 16, speed: 3.4 * FPS, face: 1, walkPhase: 0 },
      resources: [], wolves: [], fires: [], walls: [], benches: [], traps: [], huts: [],
      weapon: 0, axe: false, kills: 0, gathered: 0, built: 0, bossKilled: false, bossSpawned: false,
      achievements: {}, lastHurt: 0, hurtFlash: 0, shake: 0,
      event: null, weather: 'clear', particles: [], tutorialStep: 0, tutorialDone: false,
      eventDayDone: {}, goldSpawnedDay: 0, nightSpawnedDay: 0, _howled: false,
      respawnQueue: [], attackCd: 0, swingT: 0, moveTarget: null, lastMissMsg: 0
    };
    ['tree', 'tree', 'tree', 'tree', 'tree', 'tree', 'rock', 'rock', 'rock', 'rock', 'berry', 'berry', 'berry', 'berry', 'berry']
      .forEach(function (k) { s.resources.push(makeResource(k)); });
    // 新手引导：开局附近必有一棵树和一丛浆果，30 秒内一定能采到
    s.resources.push(makeResource('tree', 580, 300));
    s.resources.push(makeResource('berry', 400, 390));
    if (scene === 'night') { s.time = 55; s.wood = 8; s.stone = 5; s.food = 3; spawnWolf(s); spawnWolf(s); }
    if (scene === 'build') { s.wood = 20; s.stone = 14; s.food = 6; s.fires.push({ x: W / 2 - 90, y: H / 2 + 60, r: 26, level: 1 }); s.walls.push({ x: W / 2 + 80, y: H / 2 - 40, hp: 3 }); s.benches.push({ x: W / 2 + 40, y: H / 2 + 80 }); s.traps.push({ x: W / 2 - 40, y: H / 2 - 60 }); s.huts.push({ x: W / 2 + 140, y: H / 2 + 60 }); s.weapon = 1; s.axe = true; s.built = 5; }
    if (scene === 'hunt') { s.time = 58; s.wood = 6; s.food = 4; var w = spawnWolf(s); w.x = s.player.x + 90; w.y = s.player.y + 30; }
    if (scene === 'boss') { s.day = 5; s.time = 52; s.wood = 10; s.stone = 8; s.food = 6; s.weapon = 2; s.axe = true; spawnWolf(s, true); s.bossSpawned = true; }
    return s;
  }

  // ---------- 随机事件 ----------
  function setEvent(s, type, name, desc, dur) {
    s.event = { type: type, name: name, desc: desc, until: s.time + dur, day: s.day };
    sfx('event'); msg('⚠️ ' + name + '：' + desc);
    var b = $('eventBanner'); if (b) { b.textContent = '⚠️ ' + name + ' — ' + desc; b.style.display = 'block'; }
  }
  function clearEvent(s) { s.event = null; var b = $('eventBanner'); if (b) b.style.display = 'none'; }
  function dayStartEvent(s) {
    if (s.eventDayDone[s.day]) return;
    s.eventDayDone[s.day] = true;
    if (s.day === 2) setEvent(s, 'rain', '暴雨来了', '雨持续 30 秒，狼变慢了，浆果长得更快', 30);
    if (s.day === 3) setEvent(s, 'cold', '寒潮来了', '寒潮 40 秒，饥饿掉得更快，靠近篝火回血翻倍', 40);
    if (s.day === 4) setEvent(s, 'pack', '狼群袭击', '今晚会有更多狼，提前造好陷阱和木墙', 999);
    if (s.day >= 2 && s.day <= 4 && s.goldSpawnedDay !== s.day) {
      s.goldSpawnedDay = s.day;
      s.resources.push(makeResource('gold', rand(120, W - 120), rand(120, H - 120)));
      msg('✨ 荒野里出现了一丛神秘金浆果！采到它能得 5 份食物。');
    }
    if (s.day === 5) msg('👑 今晚第五天夜里，狼王会出来！活到明天早上就胜利。');
  }
  function eventActive(s, type) { return !!(s.event && s.event.type === type && (type === 'pack' || s.time < s.event.until)); }
  function updateWeather(s, dt) {
    s.weather = eventActive(s, 'rain') ? 'rain' : eventActive(s, 'cold') ? 'snow' : 'clear';
    if (s.weather !== 'clear' && s.particles.length < 70 && Math.random() < dt * 30) {
      s.particles.push({ x: rand(0, W), y: -10, vy: s.weather === 'rain' ? rand(260, 380) : rand(30, 70), vx: s.weather === 'rain' ? -30 : rand(-15, 15), kind: s.weather, life: 5, maxLife: 5 });
    }
  }
  function updateParticles(s, dt) {
    s.particles.forEach(function (p) {
      p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt;
      if (p.life !== undefined) p.life -= dt;
    });
    s.particles = s.particles.filter(function (p) { return p.y < H + 10 && (p.life === undefined || p.life > 0); });
  }

  // ---------- 操作 ----------
  function nearestResource(s) {
    var best = null, bd = 1e9;
    s.resources.forEach(function (r) { var d = dist(s.player, r); if (d < bd) { bd = d; best = r; } });
    return bd < 60 ? best : null;
  }
  function gather() {
    if (!state || !state.running || state.over || state.paused) return;
    var r = nearestResource(state);
    if (!r) { msg('附近没有可采集的东西，走到树、石头或浆果丛旁边再按 E。'); return; }
    var gain = 1 + WEAPONS[state.weapon].gather;
    r.amount -= 1; state.gathered += gain;
    var col = r.kind === 'tree' ? '#7ddb8a' : r.kind === 'rock' ? '#c9c9d6' : r.kind === 'gold' ? '#ffd700' : '#ff8fb0';
    burst(state, r.x, r.y - 10, col, 6); addFloat(state, r.x, r.y - 34, '+' + gain, col);
    if (r.kind === 'tree') { state.wood += gain; msg('砍了木头 +' + gain + ' 🪵'); }
    if (r.kind === 'rock') { state.stone += gain; msg('捡了石头 +' + gain + ' 🪨'); }
    if (r.kind === 'berry') { state.food += gain; msg('摘了浆果 +' + gain + ' 🫐，按 Q 可以吃'); }
    if (r.kind === 'gold') { state.food += 5; state.wood += 2; msg('✨ 金浆果！食物 +5，木头 +2'); }
    sfx('gather'); unlock(state, 'first_gather');
    if (state.tutorialStep === 0) { state.tutorialStep = 1; updateTutorial(); }
    if (r.amount <= 0) {
      state.resources = state.resources.filter(function (x) { return x !== r; });
      // 重生进本局队列，由 step() 按时间补回；重启会新建 state，旧队列随旧局丢弃
      var delay = eventActive(state, 'rain') ? 6000 : 12000;
      state.respawnQueue.push({ kind: r.kind, at: Date.now() + delay });
    }
    updateHUD();
  }
  function eat() {
    if (!state || !state.running || state.over || state.paused) return;
    if (state.food <= 0) { msg('没有食物了，去摘浆果，或者打狼掉肉。'); return; }
    state.food -= 1; state.hunger = Math.min(100, state.hunger + 30); state.hp = Math.min(100, state.hp + 5);
    sfx('eat'); msg('吃了一份食物，饥饿 +30，生命 +5 🍖');
    addFloat(state, state.player.x, state.player.y - 30, '+30', '#ffb347');
    if (state.tutorialStep === 1) { state.tutorialStep = 2; updateTutorial(); }
    updateHUD();
  }
  // 结算死亡的狼（攻击 / 陷阱共用）：返回是否结算了 Boss
  function settleDeadWolves(s) {
    var bossDown = false;
    s.wolves = s.wolves.filter(function (w) {
      if (w.hp <= 0) {
        s.kills += 1; unlock(s, 'first_kill');
        if (w.boss) { s.bossKilled = true; s.food += 8; unlock(s, 'boss'); msg('👑 狼王被击败了！掉了 8 份肉！'); sfx('win'); bossDown = true; }
        else { s.food += 2; msg('打跑了一只狼，掉了 2 份肉！🐺🍖'); }
        return false;
      }
      return true;
    });
    return bossDown;
  }
  function pushOutOfWalls(s, e) {
    s.walls.forEach(function (wl) {
      var dx = e.x - wl.x, dy = e.y - wl.y, d = Math.hypot(dx, dy), min = 22 + (e.r || 15) * 0.4;
      if (d < min && d > 0.01) { e.x = wl.x + dx / d * min; e.y = wl.y + dy / d * min; }
    });
    e.x = clamp(e.x, 24, W - 24); e.y = clamp(e.y, 56, H - 24);
  }
  function attack() {
    if (!state || !state.running || state.over || state.paused) return;
    if (state.attackCd > 0) return; // 冷却中：按住空格也不会无限输出
    state.attackCd = ATTACK_CD; state.swingT = 0.18;
    var wp = WEAPONS[state.weapon], hit = false;
    state.wolves.forEach(function (w) {
      if (dist(state.player, w) < wp.range) {
        w.hp -= wp.dmg; hit = true;
        w.retreatT = w.boss ? 0.25 : 0.6; // 被打中后退开重整，站桩连打不再成立
        var dx = w.x - state.player.x, dy = w.y - state.player.y, d = Math.hypot(dx, dy) || 1;
        var kb = w.boss ? 6 : 18; // 狼王很重，击退很小：不能靠击退把它推出攻击范围来无伤磨死
        w.x += dx / d * kb; w.y += dy / d * kb; // 击退，之后推离墙体、 clamp 到场地内
        pushOutOfWalls(state, w);
        burst(state, w.x, w.y - 6, '#ffd166', 5); addFloat(state, w.x, w.y - 26, '-' + wp.dmg, '#ff6b6b');
      }
    });
    if (hit) { sfx('hit'); msg('打中了狼！⚔️（' + wp.name + ' 伤害 ' + wp.dmg + '）'); }
    else if (Date.now() - state.lastMissMsg > 1500) { state.lastMissMsg = Date.now(); msg('附近没有狼，白天多采集，夜晚再战斗。'); }
    settleDeadWolves(state);
    updateHUD();
  }
  function build(kind) {
    if (!state || !state.running || state.over || state.paused) return;
    var p = state.player;
    if (kind === 'fire') {
      if (state.wood < 5 || state.stone < 3) { msg('篝火要 5 木头 + 3 石头，你现在不够。'); return; }
      state.wood -= 5; state.stone -= 3; state.fires.push({ x: p.x + 40, y: p.y + 30, r: 26, level: 1 });
      state.built += 1; unlock(state, 'first_fire'); sfx('build'); msg('篝火点起来了！🔥 靠近篝火回血，狼不敢靠近。');
      burst(state, p.x + 40, p.y + 30, '#ffb347', 8);
      if (state.tutorialStep === 2) { state.tutorialStep = 3; updateTutorial(); }
    }
    if (kind === 'wall') {
      if (state.wood < 4) { msg('木墙要 4 木头，你现在不够。'); return; }
      state.wood -= 4; state.walls.push({ x: p.x + 50, y: p.y, hp: 3 }); state.built += 1; sfx('build'); msg('造了一堵木墙（3 点耐久），狼撞不过来，撞坏之前能挡住它。🧱');
      burst(state, p.x + 50, p.y, '#a67c52', 6);
    }
    if (kind === 'bench') {
      if (state.wood < 6 || state.stone < 2) { msg('工作台要 6 木头 + 2 石头，你现在不够。'); return; }
      if (state.benches.length) { msg('工作台已经有了，去造长矛和猎狼斧吧！'); return; }
      state.wood -= 6; state.stone -= 2; state.benches.push({ x: p.x + 40, y: p.y + 40 });
      state.weapon = 1; state.axe = true; state.built += 1; sfx('build');
      msg('工作台造好了！🔨 得到了石斧：攻击 2、采集 +1，还能造更强的武器。');
    }
    if (kind === 'trap') {
      if (state.wood < 3 || state.stone < 1) { msg('陷阱要 3 木头 + 1 石头，你现在不够。'); return; }
      state.wood -= 3; state.stone -= 1; state.traps.push({ x: p.x + 30, y: p.y - 30 }); state.built += 1; sfx('build'); msg('陷阱布好了！🪤 狼踩到会受重伤、变慢。');
    }
    if (kind === 'hut') {
      if (state.wood < 12 || state.stone < 6) { msg('简易木屋要 12 木头 + 6 石头，你现在不够。'); return; }
      if (state.huts.length) { msg('木屋已经有了，夜晚待在木屋附近更安全。'); return; }
      state.wood -= 12; state.stone -= 6; state.huts.push({ x: p.x + 60, y: p.y + 50 }); state.built += 1; sfx('build'); msg('木屋搭好了！🏠 夜晚在木屋附近回血，受伤减半。');
    }
    if (kind === 'upgradeFire') {
      var f = state.fires[0];
      if (!f) { msg('先造一个篝火，再升级它。'); return; }
      if (f.level >= 2) { msg('篝火已经是 2 级了。'); return; }
      if (state.wood < 4 || state.stone < 2) { msg('升级篝火要 4 木头 + 2 石头，你现在不够。'); return; }
      state.wood -= 4; state.stone -= 2; f.level = 2; state.built += 1; sfx('build'); msg('篝火升到 2 级了！🔥🔥 回血更快，吓狼范围更大。');
    }
    updateHUD();
  }
  function craft(weaponIdx) {
    if (!state || !state.running || state.over || state.paused) return;
    if (!state.benches.length) { msg('先造工作台（M），才能制作武器。'); return; }
    if (weaponIdx <= state.weapon) { msg('你已经有这件或更强的武器了。'); return; }
    if (weaponIdx === 2) {
      if (state.wood < 8 || state.stone < 4) { msg('长矛要 8 木头 + 4 石头，你现在不够。'); return; }
      state.wood -= 8; state.stone -= 4;
    }
    if (weaponIdx === 3) {
      if (state.wood < 10 || state.stone < 8 || state.food < 2) { msg('猎狼斧要 10 木头 + 8 石头 + 2 份食物，你现在不够。'); return; }
      state.wood -= 10; state.stone -= 8; state.food -= 2;
    }
    state.weapon = weaponIdx; state.built += 1; sfx('build');
    msg('⚔️ 制作了' + WEAPONS[weaponIdx].name + '！攻击 ' + WEAPONS[weaponIdx].dmg + '，采集 +' + WEAPONS[weaponIdx].gather + '。');
    updateHUD();
  }

  // ---------- HUD / 提示 ----------
  function msg(t) {
    var el = $('msg'); if (!el) return;
    el.textContent = t; clearTimeout(msgTimer);
    msgTimer = setTimeout(function () { if (state && state.running && !state.over) el.textContent = '活下去！白天采集，夜晚小心狼。'; }, 5000);
  }
  function updateTutorial() {
    var el = $('tutorial'); if (!el || !state) return;
    if (state.tutorialDone || state.day >= 2) { state.tutorialDone = true; el.style.display = 'none'; return; }
    var steps = [
      '① 目标：活过 5 天！走到发光的树旁，按 E（或点采集）采木头',
      '② 很好！再采一点，或按 Q 吃浆果回饥饿',
      '③ 天黑前造篝火：攒 5 木 + 3 石，按 B',
      '④ 夜晚狼来了！靠近篝火，或按空格攻击'
    ];
    el.style.display = 'block';
    el.innerHTML = '<b>📖 新手引导 ' + (state.tutorialStep + 1) + '/4：</b>' + steps[Math.min(state.tutorialStep, 3)] + '　<span style="opacity:.7">（点这里跳过引导）</span>';
  }
  function updateHUD() {
    if (!state) return;
    $('hp').textContent = Math.max(0, Math.round(state.hp));
    $('hunger').textContent = Math.max(0, Math.round(state.hunger));
    $('hpBar').style.width = clamp(state.hp, 0, 100) + '%';
    $('hungerBar').style.width = clamp(state.hunger, 0, 100) + '%';
    $('day').textContent = state.day;
    $('clock').textContent = isNight(state) ? '🌙 夜晚' : '☀️ 白天';
    $('timebar').textContent = '(' + Math.round(state.time) + 's / ' + DAY_LEN + 's)';
    $('wood').textContent = state.wood;
    $('stone').textContent = state.stone;
    $('food').textContent = state.food;
    $('wolves').textContent = state.wolves.length;
    $('weapon').textContent = WEAPONS[state.weapon].name + '（攻' + WEAPONS[state.weapon].dmg + '）';
    $('score').textContent = score(state);
    var boss = null;
    state.wolves.forEach(function (w) { if (w.boss) boss = w; });
    var bb = $('bossBar');
    if (bb) {
      if (boss) { bb.style.display = 'block'; $('bossHpBar').style.width = clamp(boss.hp / boss.maxHp * 100, 0, 100) + '%'; $('bossHp').textContent = boss.hp + ' / ' + boss.maxHp; }
      else bb.style.display = 'none';
    }
    var dis = function (id, ok) { var b = $(id); if (b) b.disabled = !ok; };
    dis('fireBtn', state.wood >= 5 && state.stone >= 3);
    dis('wallBtn', state.wood >= 4);
    dis('benchBtn', state.wood >= 6 && state.stone >= 2 && !state.benches.length);
    dis('trapBtn', state.wood >= 3 && state.stone >= 1);
    dis('hutBtn', state.wood >= 12 && state.stone >= 6 && !state.huts.length);
    dis('upgradeBtn', state.fires.length > 0 && state.fires[0].level < 2 && state.wood >= 4 && state.stone >= 2);
    dis('spearBtn', state.benches.length > 0 && state.weapon < 2 && state.wood >= 8 && state.stone >= 4);
    dis('axeBtn', state.benches.length > 0 && state.weapon < 3 && state.wood >= 10 && state.stone >= 8 && state.food >= 2);
    dis('eatBtn', state.food > 0);
  }
  function showEnd() {
    var ov = $('endOverlay'), t = $('endTitle'), b = $('endBody');
    var achList = Object.keys(state.achievements).map(function (k) { return ACH[k]; }).join('　') || '无';
    t.textContent = state.won ? '🎉 胜利！你活过了 5 天！' : '💀 游戏结束';
    t.style.color = state.won ? '#ffd166' : '#ff6b6b';
    b.innerHTML = '存活 <b>' + (state.won ? 5 : state.day - 1) + '</b> 天 · 打跑狼 <b>' + state.kills + '</b> 只' +
      (state.bossKilled ? '（含狼王 👑）' : '') + ' · 采集 <b>' + state.gathered + '</b> 次 · 建造 <b>' + state.built + '</b> 次<br>' +
      '评分：<b>' + score(state) + '</b> 分<br>成就：' + achList;
    ov.style.display = 'flex';
    if (state.won) sfx('win'); else sfx('lose');
  }

  // ---------- 狼 AI ----------
  // 狼每帧先算“想走的方向”，再用 tryMoveWolf 沿该方向走；
  // 被墙挡住时依次试 ±45°、±90°、±135°、180°，绕墙走而不是原地发抖。
  function wolfBlocked(s, x, y, w) {
    for (var i = 0; i < s.walls.length; i++) {
      if (Math.hypot(x - s.walls[i].x, y - s.walls[i].y) < 22 + w.r * 0.4) return s.walls[i];
    }
    return null;
  }
  function tryMoveWolf(s, w, dx, dy, stepLen) {
    var base = Math.atan2(dy, dx);
    var angles = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, 3 * Math.PI / 4, -3 * Math.PI / 4, Math.PI];
    for (var i = 0; i < angles.length; i++) {
      var a = base + angles[i];
      var nx = w.x + Math.cos(a) * stepLen, ny = w.y + Math.sin(a) * stepLen;
      nx = clamp(nx, 24, W - 24); ny = clamp(ny, 56, H - 24);
      if (!wolfBlocked(s, nx, ny, w)) {
        // 只能往回退（±135°/180°）也算被挡住：原地撞墙，而不是掉头走开
        if (Math.abs(angles[i]) >= 3 * Math.PI / 4) return 'blocked';
        w.x = nx; w.y = ny; return angles[i] === 0 ? 'free' : 'steered';
      }
    }
    return 'blocked';
  }
  function wolfBite(s, w, dmg, now) {
    var p = s.player;
    if (wallBetween(s, w.x, w.y, p.x, p.y)) return false; // 隔着墙咬不到
    var nearHut = s.huts.some(function (h) { return dist(p, h) < 110; });
    var real = dmg * (nearHut && isNight(s) ? 0.5 : 1);
    s.hp -= real; s.hurtFlash = 0.35; s.shake = 4; s.lastHurt = now;
    addFloat(s, p.x, p.y - 30, '-' + Math.round(real), '#ff6b6b');
    sfx('hurt');
    msg(w.boss ? '👑 狼王重重咬了你一下！它抬头前摇时快躲开！' : '🐺 狼咬了你！跑向篝火，或者按空格打它！');
    return true;
  }
  function wolfAttackWall(s, w, now) {
    if (now - (w.wallCd || 0) < 1000) return;
    w.wallCd = now;
    var wall = wallBetween(s, w.x, w.y, s.player.x, s.player.y);
    if (!wall) {
      // 没有墙挡在正中间，就撞最近的一堵墙
      var best = null, bd = 1e9;
      s.walls.forEach(function (wl) { var d = dist(w, wl); if (d < bd) { bd = d; best = wl; } });
      if (!best || bd > 48) return;
      wall = best;
    }
    wall.hp -= 1;
    burst(s, wall.x, wall.y, '#a67c52', 5); sfx('hit');
    if (wall.hp <= 0) {
      s.walls = s.walls.filter(function (x) { return x !== wall; });
      msg('🧱 一堵木墙被狼撞塌了！');
    } else {
      msg('🧱 狼在撞木墙！木墙耐久还剩 ' + wall.hp + '。');
    }
  }
  function updateWolf(s, w, dt, now) {
    var p = s.player, d = dist(w, p);
    var nearFire = null;
    s.fires.forEach(function (f) { if (dist(w, f) < (f.level >= 2 ? 120 : 90)) nearFire = f; });
    var spd = w.speed * (eventActive(s, 'rain') ? 0.8 : 1) * (now < w.slowUntil ? 0.5 : 1);
    w.walkPhase += dt * (w.ai === 'chase' ? 10 : 4);
    // 被打中后退开重整（普通狼 0.6 秒，狼王只退 0.25 秒）：站着不动连打三下磨死狼的打法不再成立
    if (w.retreatT > 0) {
      w.retreatT -= dt;
      var rx = w.x - p.x, ry = w.y - p.y, rd = Math.hypot(rx, ry) || 1;
      w.x += rx / rd * spd * dt; w.y += ry / rd * spd * dt;
      pushOutOfWalls(s, w);
      return;
    }
    if (w.ai === 'windup') {
      // 前摇时向前扑（速度 60%）：被击退后仍能追上，站桩硬拼会被咬中，必须走位躲
      var lx = p.x - w.x, ly = p.y - w.y, ld = Math.hypot(lx, ly) || 1;
      w.x += lx / ld * spd * 0.6 * dt; w.y += ly / ld * spd * 0.6 * dt;
      pushOutOfWalls(s, w);
      w.aiT -= dt;
      if (w.aiT <= 0) {
        if (d < (w.boss ? 52 : 38)) wolfBite(s, w, w.dmg, now);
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
      var cdx = w.chargeTx - w.x, cdy = w.chargeTy - w.y, cd = Math.hypot(cdx, cdy) || 1;
      w.x += cdx / cd * 380 * dt; w.y += cdy / cd * 380 * dt;
      pushOutOfWalls(s, w);
      if (!w.struck && dist(w, p) < 44) {
        w.struck = true;
        if (!wallBetween(s, w.x, w.y, p.x, p.y)) {
          s.hp -= 12; s.hurtFlash = 0.4; s.shake = 6; addFloat(s, p.x, p.y - 30, '-12', '#ff6b6b'); sfx('hurt');
          msg('👑 狼王冲撞命中了你！');
        }
      }
      w.aiT -= dt;
      if (w.aiT <= 0) { w.ai = 'recover'; w.aiT = 1.0; w.chargeCd = 4; }
      return;
    }
    // chase
    if (nearFire) {
      var fx = w.x - nearFire.x, fy = w.y - nearFire.y, fd = Math.hypot(fx, fy) || 1;
      w.x += fx / fd * spd * 0.9 * dt; w.y += fy / fd * spd * 0.9 * dt;
      pushOutOfWalls(s, w);
      return;
    }
    if (w.boss) {
      w.chargeCd -= dt;
      if (w.chargeCd <= 0 && d > 120 && d < 320) {
        w.ai = 'chargeTele'; w.aiT = 0.8; w.chargeTx = p.x; w.chargeTy = p.y;
        sfx('warn'); msg('⚠️ 狼王要冲撞了！快横向躲开！');
        return;
      }
    }
    if (d > 12) {
      var res = tryMoveWolf(s, w, p.x - w.x, p.y - w.y, spd * dt);
      if (res === 'blocked') wolfAttackWall(s, w, now);
    }
    // 陷阱
    s.traps.forEach(function (t) {
      if (!t.used && dist(w, t) < 22) { t.used = true; w.hp -= 3; w.slowUntil = now + 3000; burst(s, t.x, t.y, '#c9c9c9', 6); msg('🪤 狼踩中了陷阱！'); sfx('hit'); }
    });
    // 进入攻击前摇（有明显抬头停顿，不再每帧连续咬）
    var biteRange = w.boss ? 46 : 32;
    if (d < biteRange && !wallBetween(s, w.x, w.y, p.x, p.y)) {
      w.ai = 'windup'; w.aiT = w.boss ? 0.7 : 0.45;
      if (w.boss) sfx('warn');
    }
  }

  // ---------- 主循环 ----------
  function step(dt, now) {
    if (!state || !state.running || state.over || state.paused) return;
    now = now || Date.now();
    var s = state, p = s.player;
    if (s.attackCd > 0) s.attackCd -= dt;
    if (s.swingT > 0) s.swingT -= dt;
    // 移动：键盘 / 摇杆 / 点击移动，全部按 dt 缩放（帧率无关）
    var dx = (keys['arrowright'] || keys['d'] ? 1 : 0) - (keys['arrowleft'] || keys['a'] ? 1 : 0);
    var dy = (keys['arrowdown'] || keys['s'] ? 1 : 0) - (keys['arrowup'] || keys['w'] ? 1 : 0);
    dx += isFinite(joy.x) ? joy.x : 0; dy += isFinite(joy.y) ? joy.y : 0;
    var moving = false;
    if (dx || dy) {
      var n = Math.hypot(dx, dy); if (n > 1) { dx /= n; dy /= n; }
      p.x += dx * p.speed * dt; p.y += dy * p.speed * dt;
      p.face = dx < -0.1 ? -1 : dx > 0.1 ? 1 : p.face;
      moving = true; s.moveTarget = null;
    } else if (s.moveTarget) {
      var tx = s.moveTarget.x - p.x, ty = s.moveTarget.y - p.y, td = Math.hypot(tx, ty);
      if (td < 10) { s.moveTarget = null; }
      else { p.x += tx / td * p.speed * dt; p.y += ty / td * p.speed * dt; p.face = tx < -0.1 ? -1 : tx > 0.1 ? 1 : p.face; moving = true; }
    }
    if (moving) p.walkPhase += dt * 10;
    p.x = clamp(p.x, 24, W - 24); p.y = clamp(p.y, 56, H - 24);
    if (!isFinite(p.x) || !isFinite(p.y)) { p.x = W / 2; p.y = H / 2; }
    s.walls.forEach(function (wl) {
      if (Math.abs(p.x - wl.x) < 28 && Math.abs(p.y - wl.y) < 28) {
        if (Math.abs(p.x - wl.x) > Math.abs(p.y - wl.y)) p.x = wl.x + (p.x < wl.x ? -28 : 28);
        else p.y = wl.y + (p.y < wl.y ? -28 : 28);
      }
    });
    // 资源重生队列：本局的才补回，重启后旧队列随旧 state 丢弃
    var nowMs = Date.now();
    if (s.respawnQueue.length) {
      var due = [];
      s.respawnQueue = s.respawnQueue.filter(function (q) { if (nowMs >= q.at) { due.push(q.kind); return false; } return true; });
      due.forEach(function (k) { s.resources.push(makeResource(k)); });
    }
    s.time += dt;
    if (s.time >= DAY_LEN) {
      s.time = 0; s.day += 1;
      if (s.day >= WIN_DAY) {
        s.won = true; s.over = true; s.running = false;
        unlock(s, 'win'); // 先解锁，再渲染结算，成就才会出现在结果里
        updateHUD(); showEnd(); return;
      }
      if (s.day >= 3) unlock(s, 'day3');
      msg('☀️ 第 ' + s.day + ' 天了，继续采集！');
      dayStartEvent(s);
    }
    if (s.day === 1 && s.time < 0.1) dayStartEvent(s);
    updateWeather(s, dt);
    updateParticles(s, dt);
    var cold = eventActive(s, 'cold');
    s.hunger -= dt * (cold ? 0.72 : 0.45);
    if (s.hunger <= 0) { s.hunger = 0; s.hp -= dt * 2; if (Math.random() < 0.02) msg('太饿了，生命在下降，快吃东西！'); }
    var nearHut = s.huts.some(function (h) { return dist(p, h) < 110; });
    s.fires.forEach(function (f) {
      var r = f.level >= 2 ? 120 : 90, heal = (f.level >= 2 ? 3 : 1.5) * (cold ? 2 : 1);
      if (dist(p, f) < r) s.hp = Math.min(100, s.hp + dt * heal);
    });
    if (nearHut && isNight(s)) s.hp = Math.min(100, s.hp + dt * 2);
    // 夜晚刷狼（难度递进：第 1 天 1 只起，之后慢慢加；入夜立刻来 1 只，保证夜晚有威胁）
    var cap = s.day === 1 ? 1 : s.day === 2 ? 2 : s.day === 3 ? 3 : s.day === 4 ? 3 : 4;
    if (isNight(s)) {
      if (s.nightSpawnedDay !== s.day) {
        s.nightSpawnedDay = s.day;
        spawnWolf(s);
        if (s.day === 4 && eventActive(s, 'pack')) spawnWolf(s);
        sfx('howl');
      }
      if (s.day === 4 && eventActive(s, 'pack') && s.wolves.length < cap + 2 && Math.random() < dt * 0.72) spawnWolf(s);
      else if (s.wolves.filter(function (w) { return !w.boss; }).length < cap && Math.random() < dt * 0.72) spawnWolf(s);
      if (s.day === 5 && !s.bossSpawned && s.time >= 50) {
        s.bossSpawned = true; spawnWolf(s, true);
        msg('👑 狼王出现了！它血很厚、咬人很疼，打赢掉 8 份肉，躲开也能活到天亮！'); sfx('boss');
      }
      if (s.time >= 50 && !s._howled) { s._howled = true; sfx('howl'); }
    } else { s._howled = false; if (s.wolves.length) s.wolves = s.wolves.filter(function (w) { return w.boss; }); }
    // 狼 AI
    s.wolves.forEach(function (w) { updateWolf(s, w, dt, now); });
    s.traps = s.traps.filter(function (t) { return !t.used; });
    settleDeadWolves(s);
    if (s.hurtFlash > 0) s.hurtFlash -= dt;
    if (s.shake > 0) s.shake -= dt * 8;
    if (s.hp <= 0) { s.hp = 0; s.over = true; s.running = false; updateHUD(); showEnd(); }
    updateHUD();
  }

  // ---------- 绘制（精致 2D 像素风） ----------
  function px(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  function draw() {
    var night = state ? isNight(state) : false;
    ctx.save();
    if (state && state.shake > 0) ctx.translate(rand(-state.shake, state.shake), rand(-state.shake, state.shake));
    ctx.fillStyle = night ? '#16281c' : '#2d6a4f'; ctx.fillRect(-10, -10, W + 20, H + 20);
    // 白天：太阳；夜晚：月亮 + 星星
    if (!night) {
      ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(W - 70, 55, 20, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = '#ffeebb'; ctx.beginPath(); ctx.arc(W - 70, 60, 22, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff';
      for (var si = 0; si < 40; si++) {
        var sx = (si * 211 + 37) % W, sy = 50 + (si * 131 + 11) % 220;
        ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(si * 1.7 + Date.now() / 900));
        ctx.fillRect(sx, sy, 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    // 环境细节：草丛、花、树桩、石子（位置固定，不杂乱）
    for (var i = 0; i < 90; i++) {
      var gx = (i * 173) % W, gy = (i * 97) % H + 40;
      ctx.fillStyle = night ? '#1e3d29' : '#35855c';
      ctx.fillRect(gx, gy, 4, 4); ctx.fillRect(gx + 5, gy + 2, 3, 3);
    }
    for (var fi = 0; fi < 14; fi++) {
      var fx = (fi * 337 + 60) % W, fy = 80 + (fi * 173 + 40) % (H - 140);
      if (fi % 3 === 0) { ctx.fillStyle = night ? '#5a3a4a' : '#ff8fb0'; ctx.fillRect(fx, fy, 4, 4); ctx.fillStyle = night ? '#3a3a2a' : '#ffd700'; ctx.fillRect(fx + 1, fy + 1, 2, 2); }
      else if (fi % 3 === 1) { ctx.fillStyle = '#6b4423'; ctx.fillRect(fx - 5, fy - 4, 10, 8); ctx.fillStyle = '#8b5a2b'; ctx.fillRect(fx - 5, fy - 4, 10, 3); }
      else { ctx.fillStyle = night ? '#4a4a55' : '#8a8a9a'; ctx.fillRect(fx, fy, 6, 4); }
    }
    // 资源（带小标签，方便辨认）
    var resLabel = { tree: '木头', rock: '石头', berry: '浆果', gold: '✨金浆果' };
    var resColor = { tree: '#7ddb8a', rock: '#c9c9d6', berry: '#ff8fb0', gold: '#ffd700' };
    (state ? state.resources : []).forEach(function (r) {
      if (r.kind === 'tree') {
        px(r.x - 5, r.y, 10, 20, '#6b4423'); px(r.x - 5, r.y, 10, 4, '#8b5a2b');
        px(r.x - 18, r.y - 26, 36, 14, '#14532d'); px(r.x - 12, r.y - 38, 24, 14, '#1b7a3d'); px(r.x - 6, r.y - 48, 12, 12, '#22a04a');
        px(r.x - 18, r.y - 26, 4, 14, '#2f9e57');
      }
      if (r.kind === 'rock') {
        px(r.x - 16, r.y - 10, 32, 20, '#7d7d8a'); px(r.x - 12, r.y - 14, 20, 8, '#9a9aa8'); px(r.x - 10, r.y - 6, 8, 6, '#b9b9c6');
      }
      if (r.kind === 'berry') {
        px(r.x - 16, r.y - 12, 32, 22, '#1f5c2e'); px(r.x - 14, r.y - 16, 28, 8, '#2f7a3d');
        ctx.fillStyle = '#ff5c8a'; [[-8, -4], [4, -6], [0, 4]].forEach(function (o) { ctx.beginPath(); ctx.arc(r.x + o[0], r.y + o[1], 4, 0, 7); ctx.fill(); });
      }
      if (r.kind === 'gold') {
        var gl = 0.6 + Math.sin(Date.now() / 300) * 0.4;
        ctx.fillStyle = 'rgba(255,215,0,' + (0.25 * gl) + ')'; ctx.beginPath(); ctx.arc(r.x, r.y, 30, 0, 7); ctx.fill();
        px(r.x - 16, r.y - 12, 32, 22, '#8a6d00'); ctx.fillStyle = '#ffd700';
        [[-8, -4], [4, -6], [0, 4]].forEach(function (o) { ctx.beginPath(); ctx.arc(r.x + o[0], r.y + o[1], 5, 0, 7); ctx.fill(); });
      }
      ctx.fillStyle = resColor[r.kind]; ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(resLabel[r.kind] + (r.amount < r.max ? ' ×' + r.amount : ''), r.x, r.y + 34);
      ctx.textAlign = 'left';
    });
    // 建筑
    (state ? state.traps : []).forEach(function (t) { px(t.x - 12, t.y - 2, 24, 4, '#8b5a2b'); px(t.x - 6, t.y - 10, 4, 14, '#c9c9c9'); px(t.x + 2, t.y - 10, 4, 14, '#c9c9c9'); });
    (state ? state.huts : []).forEach(function (h) {
      px(h.x - 28, h.y - 10, 56, 34, '#8b5a2b'); px(h.x - 32, h.y - 26, 64, 18, '#5c3a1a'); px(h.x - 8, h.y + 6, 16, 18, '#3a2410');
      px(h.x - 28, h.y - 10, 56, 4, '#a67c52');
    });
    (state ? state.walls : []).forEach(function (wl) {
      px(wl.x - 16, wl.y - 16, 32, 32, '#8b5a2b'); px(wl.x - 16, wl.y - 16, 32, 6, '#a67c52'); px(wl.x - 16, wl.y + 2, 32, 4, '#6b4423'); px(wl.x - 16, wl.y + 10, 32, 6, '#a67c52');
      if (wl.hp < 3) { ctx.strokeStyle = '#3a2410'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(wl.x - 10, wl.y - 12); ctx.lineTo(wl.x + 2, wl.y + 4); ctx.lineTo(wl.x - 6, wl.y + 14); ctx.stroke(); }
      if (wl.hp < 2) { ctx.beginPath(); ctx.moveTo(wl.x + 10, wl.y - 12); ctx.lineTo(wl.x - 2, wl.y + 2); ctx.stroke(); }
    });
    (state ? state.benches : []).forEach(function (b) { px(b.x - 20, b.y - 12, 40, 8, '#a67c52'); px(b.x - 18, b.y - 4, 6, 16, '#6b4423'); px(b.x + 12, b.y - 4, 6, 16, '#6b4423'); px(b.x - 4, b.y - 20, 8, 8, '#c9c9c9'); });
    (state ? state.fires : []).forEach(function (f) {
      var fl = Math.sin(Date.now() / 180) * 4, r = f.level >= 2 ? 26 : 20;
      ctx.fillStyle = 'rgba(255,150,50,0.18)'; ctx.beginPath(); ctx.arc(f.x, f.y, r + 26, 0, 7); ctx.fill();
      px(f.x - 14, f.y + 8, 28, 8, '#5c4a2a');
      ctx.fillStyle = '#ff7b2f'; ctx.beginPath(); ctx.moveTo(f.x - 14, f.y + 8); ctx.lineTo(f.x, f.y - r - fl); ctx.lineTo(f.x + 14, f.y + 8); ctx.fill();
      ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.moveTo(f.x - 8, f.y + 8); ctx.lineTo(f.x, f.y - 12 - fl); ctx.lineTo(f.x + 8, f.y + 8); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText(f.level >= 2 ? '🔥🔥 2级篝火' : '🔥 篝火', f.x - 22, f.y - r - 8);
      if (Math.random() < 0.3) state.particles.push({ x: f.x + rand(-8, 8), y: f.y - 10, vy: -40, vx: rand(-8, 8), kind: 'ember', life: 0.7, maxLife: 0.7 });
    });
    // 点击移动目标标记
    if (state && state.moveTarget) {
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(state.moveTarget.x, state.moveTarget.y, 10, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(state.moveTarget.x - 5, state.moveTarget.y); ctx.lineTo(state.moveTarget.x + 5, state.moveTarget.y); ctx.moveTo(state.moveTarget.x, state.moveTarget.y - 5); ctx.lineTo(state.moveTarget.x, state.moveTarget.y + 5); ctx.stroke();
    }
    // 狼（含前摇/冲撞警告、走路动画）
    (state ? state.wolves : []).forEach(function (w) {
      var s = w.boss ? 1.7 : 1;
      var leg = Math.sin(w.walkPhase) * 3 * s;
      px(w.x - 18 * s, w.y - 6 * s, 36 * s, 14 * s, w.boss ? '#3a2a3a' : '#5a5a6a');
      px(w.x - 16 * s, w.y - 16 * s, 8 * s, 10 * s, w.boss ? '#3a2a3a' : '#5a5a6a'); px(w.x + 8 * s, w.y - 16 * s, 8 * s, 10 * s, w.boss ? '#3a2a3a' : '#5a5a6a');
      px(w.x + 16 * s, w.y - 2 * s, 12 * s, 5 * s, w.boss ? '#3a2a3a' : '#5a5a6a');
      px(w.x - 14 * s, w.y + 8 * s + leg, 5 * s, 6, w.boss ? '#2a1a2a' : '#444455'); px(w.x + 8 * s, w.y + 8 * s - leg, 5 * s, 6, w.boss ? '#2a1a2a' : '#444455');
      ctx.fillStyle = '#ff2222'; ctx.fillRect(w.x - 8 * s, w.y - 6 * s, 4, 4); ctx.fillRect(w.x + 4 * s, w.y - 6 * s, 4, 4);
      if (w.ai === 'windup' || w.ai === 'chargeTele') {
        var blink = Math.sin(Date.now() / 90) > 0;
        ctx.strokeStyle = blink ? '#ff2222' : '#ffd166'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(w.x, w.y, 34 * s, 0, 7); ctx.stroke();
        ctx.fillStyle = '#ff2222'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(w.ai === 'chargeTele' ? '⚠ 冲撞！' : '!', w.x, w.y - 30 * s);
        ctx.textAlign = 'left';
      }
      if (w.boss) {
        ctx.fillStyle = 'rgba(150,40,220,0.20)'; ctx.beginPath(); ctx.arc(w.x, w.y, 40, 0, 7); ctx.fill();
        px(w.x - 10, w.y - 26, 20, 6, '#ffd700');
        ctx.fillStyle = '#ff2222'; ctx.fillRect(w.x - 20, w.y - 34, 40, 5); ctx.fillStyle = '#7a1010'; ctx.fillRect(w.x - 20 + 40 * (w.hp / w.maxHp), w.y - 34, 40 * (1 - w.hp / w.maxHp), 5);
        ctx.fillStyle = '#ffd700'; ctx.font = 'bold 13px sans-serif'; ctx.fillText('👑 狼王', w.x - 18, w.y - 40);
      }
    });
    // 玩家（像素小人，走路摆动）
    if (state) {
      var p = state.player, bob = Math.sin(p.walkPhase) * 2;
      px(p.x - 9, p.y + 2 + bob, 18, 16, '#e07a3f'); px(p.x - 9, p.y + 2 + bob, 18, 4, '#f08c4f');
      px(p.x - 8, p.y - 14 + bob, 16, 16, '#f2c89b'); px(p.x - 8, p.y - 14 + bob, 16, 5, '#2f7a3d');
      ctx.fillStyle = '#222'; ctx.fillRect(p.x - 5 + (p.face > 0 ? 2 : 0), p.y - 8 + bob, 3, 3); ctx.fillRect(p.x + 3 + (p.face > 0 ? 2 : 0), p.y - 8 + bob, 3, 3);
      // 攻击挥舞弧线
      if (state.swingT > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(p.x, p.y, 46, p.face > 0 ? -1.1 : Math.PI - 1.1, p.face > 0 ? 1.1 : Math.PI + 1.1); ctx.stroke();
      }
      if (state.weapon >= 2) { px(p.x + (p.face > 0 ? 10 : -16), p.y - 18, 4, 26, '#8b5a2b'); px(p.x + (p.face > 0 ? 8 : -18), p.y - 24, 8, 8, '#c9c9c9'); }
      else if (state.weapon === 1) { px(p.x + (p.face > 0 ? 10 : -14), p.y - 8, 4, 16, '#8b5a2b'); px(p.x + (p.face > 0 ? 8 : -16), p.y - 12, 8, 6, '#9a9aa8'); }
      var r = nearestResource(state);
      if (r && state.running && !state.over) {
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.arc(r.x, r.y, 26, 0, 7); ctx.stroke(); ctx.setLineDash([]);
        // 采集提示固定在画面顶部中央（半透明深色 pill），不再跟随资源，避免遮挡玩家或狼王
        ctx.font = 'bold 13px sans-serif';
        var promptW = ctx.measureText('按 E 采集').width + 24;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.beginPath(); ctx.roundRect(W / 2 - promptW / 2, 64 - 11, promptW, 22, 11); ctx.fill();
        ctx.fillStyle = '#ffd166'; ctx.textAlign = 'center';
        ctx.fillText('按 E 采集', W / 2, 64 + 5); ctx.textAlign = 'left';
      }
    }
    // 粒子与漂浮文字
    if (state) state.particles.forEach(function (pt) {
      if (pt.kind === 'rain') { ctx.strokeStyle = 'rgba(150,200,255,0.7)'; ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(pt.x - 3, pt.y + 14); ctx.stroke(); }
      else if (pt.kind === 'snow') { ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(pt.x, pt.y, 3, 3); }
      else if (pt.kind === 'ember') { ctx.fillStyle = 'rgba(255,180,60,0.9)'; ctx.fillRect(pt.x, pt.y, 3, 3); }
      else if (pt.kind === 'chip') { ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1); ctx.fillStyle = pt.color; ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4); ctx.globalAlpha = 1; }
      else if (pt.kind === 'float') {
        ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
        ctx.fillStyle = pt.color; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(pt.text, pt.x, pt.y); ctx.textAlign = 'left';
        ctx.globalAlpha = 1;
      }
    });
    // 夜幕 + 月亮；黄昏暖色
    if (night) {
      ctx.fillStyle = 'rgba(8,8,38,0.45)'; ctx.fillRect(-10, -10, W + 20, H + 20);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 18px sans-serif'; ctx.fillText('🌙 夜晚 · 狼出没了！', 20, 40);
    } else {
      if (state && state.time > 40) {
        ctx.fillStyle = 'rgba(255,120,40,' + ((state.time - 40) / 10 * 0.12) + ')'; ctx.fillRect(-10, -10, W + 20, H + 20);
      }
      ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = 'bold 18px sans-serif'; ctx.fillText('☀️ 白天 · 快采集', 20, 40);
    }
    if (state && state.event && state.event.type !== 'pack') {
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(20, 48, 340, 24);
      ctx.fillStyle = '#ffd166'; ctx.font = '13px sans-serif'; ctx.fillText('⚠️ ' + state.event.name + '：' + state.event.desc, 28, 65);
    }
    // 受击红闪
    if (state && state.hurtFlash > 0) {
      ctx.strokeStyle = 'rgba(255,40,40,' + Math.min(0.8, state.hurtFlash * 2) + ')'; ctx.lineWidth = 10; ctx.strokeRect(0, 0, W, H);
    }
    if (state && state.paused && state.started) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(-10, -10, W + 20, H + 20);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('⏸ 已暂停，按 P 继续', W / 2, H / 2); ctx.textAlign = 'left';
    }
    ctx.restore();
  }

  function loop() {
    var now = Date.now(); var dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (state) { step(dt); draw(); }
    requestAnimationFrame(loop);
  }

  function startGame() {
    ensureAudio();
    keys = {}; joy.x = 0; joy.y = 0;
    clearTimeout(msgTimer);
    var q = new URLSearchParams(location.search);
    var scene = q.get('scene') || '';
    state = newState(scene);
    state.running = true; state.started = true; state.over = false; state.won = false;
    $('startOverlay').style.display = 'none';
    $('endOverlay').style.display = 'none';
    $('bossBar').style.display = 'none';
    $('startBtn').textContent = '↻ 重新开始';
    dayStartEvent(state);
    msg(scene === 'night' ? '夜晚测试：狼已经来了，跑向篝火或按空格攻击！' : scene === 'build' ? '建造测试：篝火、木墙、工作台、陷阱、木屋都已建好。' : scene === 'boss' ? 'Boss 测试：狼王来了！用长矛攻击它，或者躲到天亮。' : scene === 'hunt' ? '战斗测试：狼就在你身边，按空格攻击！' : '游戏开始！先去采发光的树，活过 5 天！');
    updateTutorial(); updateHUD(); draw();
    window.__game = { state: state, gather: gather, eat: eat, attack: attack, build: build, craft: craft, startGame: startGame, debug: debug };
  }

  // ---------- 输入 ----------
  window.addEventListener('keydown', function (e) {
    var k = e.key.toLowerCase(); keys[k] = true;
    if (e.repeat) return; // 按住不放不重复触发动作，攻击另有 0.4 秒冷却
    if (k === ' ') { e.preventDefault(); attack(); }
    if (k === 'e') gather();
    if (k === 'q') eat();
    if (k === 'b') build('fire');
    if (k === 'n') build('wall');
    if (k === 'm') build('bench');
    if (k === 't') build('trap');
    if (k === 'h') build('hut');
    if (k === 'u') build('upgradeFire');
    if (k === 'v') craft(2);
    if (k === 'c') craft(3);
    if (k === 'p' && state && state.started) { state.paused = !state.paused; msg(state.paused ? '已暂停' : '继续游戏'); }
  });
  window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('click', function (e) {
    if (!state || !state.running || state.over || state.paused) return;
    var rect = canvas.getBoundingClientRect();
    state.moveTarget = { x: (e.clientX - rect.left) * (canvas.width / rect.width), y: (e.clientY - rect.top) * (canvas.height / rect.height) };
  });
  function bind(id, fn) { var b = $(id); if (b) b.addEventListener('click', fn); }
  bind('startBtn', startGame);
  bind('restartBtn', startGame);
  bind('overlayStartBtn', startGame);
  bind('gatherBtn', gather); bind('eatBtn', eat); bind('attackBtn', attack);
  bind('fireBtn', function () { build('fire'); }); bind('wallBtn', function () { build('wall'); });
  bind('benchBtn', function () { build('bench'); }); bind('trapBtn', function () { build('trap'); });
  bind('hutBtn', function () { build('hut'); }); bind('upgradeBtn', function () { build('upgradeFire'); });
  bind('spearBtn', function () { craft(2); }); bind('axeBtn', function () { craft(3); });
  bind('pauseBtn', function () { if (state && state.started) { state.paused = !state.paused; msg(state.paused ? '已暂停' : '继续游戏'); } });
  bind('muteBtn', function () { muted = !muted; ensureAudio(); $('muteBtn').textContent = muted ? '🔇 已静音' : '🔊 音效开'; });
  bind('touchGather', gather); bind('touchAttack', attack); bind('touchEat', eat);
  bind('tutorial', function () { if (state) { state.tutorialDone = true; updateTutorial(); } });
  // 虚拟摇杆
  var joyEl = $('joy'), knob = $('joyKnob');
  function joyMove(t) {
    var r = joyEl.getBoundingClientRect();
    if (!r.width || r.width < 10) return;
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var dx = (t.clientX - cx) / (r.width / 2), dy = (t.clientY - cy) / (r.height / 2);
    var n = Math.hypot(dx, dy); if (n > 1) { dx /= n; dy /= n; }
    if (!isFinite(dx) || !isFinite(dy)) return;
    joy.x = dx; joy.y = dy;
    knob.style.transform = 'translate(' + (dx * 32) + 'px,' + (dy * 32) + 'px)';
  }
  function joyEnd() { joy.x = 0; joy.y = 0; knob.style.transform = 'translate(0,0)'; }
  if (joyEl) {
    joyEl.addEventListener('touchstart', function (e) { e.preventDefault(); joyMove(e.touches[0]); }, { passive: false });
    joyEl.addEventListener('touchmove', function (e) { e.preventDefault(); joyMove(e.touches[0]); }, { passive: false });
    joyEl.addEventListener('touchend', joyEnd);
    joyEl.addEventListener('mousedown', function (e) { joyMove(e); });
    joyEl.addEventListener('mousemove', function (e) { if (e.buttons) joyMove(e); });
    joyEl.addEventListener('mouseup', joyEnd);
  }
  if ('ontouchstart' in window || (window.matchMedia && matchMedia('(pointer: coarse)').matches) || window.innerWidth < 700) {
    var tj = $('touchUI'); if (tj) tj.style.display = 'block';
  }

  // 调试接口（仅供测试用：加速到 Boss / 胜利 / 失败，不影响正常玩法）
  function debug() {
    return {
      warpToNearest: function () {
        var best = null, bd = 1e9;
        state.resources.forEach(function (r) { var d = dist(state.player, r); if (d < bd) { bd = d; best = r; } });
        if (best) { state.player.x = best.x; state.player.y = best.y + 30; }
      },
      warpToWolf: function () {
        if (state.wolves.length) { state.player.x = state.wolves[0].x - 60; state.player.y = state.wolves[0].y; }
      },
      setTime: function (t) { state.time = t; },
      setDay: function (d, t) { state.day = d; state.time = t === undefined ? 0 : t; dayStartEvent(state); },
      spawnBoss: function () { if (!state.bossSpawned) { state.bossSpawned = true; spawnWolf(state, true); } },
      spawnWolfAt: function (x, y) { var w = makeWolf(state, false, x, y); state.wolves.push(w); return w; },
      give: function (w, s, f) { state.wood += w || 0; state.stone += s || 0; state.food += f || 0; updateHUD(); },
      hurt: function (n) { state.hp -= n; },
      stepDt: function (dt) { step(dt); },
      state: state
    };
  }

  // 启动
  var q0 = new URLSearchParams(location.search);
  state = newState(q0.get('scene') || '');
  updateHUD(); draw(); loop();
  if (q0.get('autostart') === '1') startGame();
  window.__game = { state: state, gather: gather, eat: eat, attack: attack, build: build, craft: craft, startGame: startGame, debug: debug };
  window.__gameReady = true;
})();
