// 荒野求生 · 五日生存 — 原创生存游戏（main.ts 的编译后纯 JS 构建）
// 玩法：移动 / 采集 / 饥饿 / 生命 / 日夜循环 / 夜晚狼群 / 建造 / 胜负
(function () {
  'use strict';
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height;

  var DAY_LEN = 75; // 一天 75 秒：白天 50 秒，夜晚 25 秒
  var state = null;
  var keys = {};
  var raf = null;
  var msgTimer = null;

  function $(id) { return document.getElementById(id); }
  function msg(t) { $('msg').textContent = t; clearTimeout(msgTimer); msgTimer = setTimeout(function () { if (state && state.running) $('msg').textContent = '活下去！白天采集，夜晚小心狼。'; }, 4000); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  function makeResource(kind) {
    return { kind: kind, x: rand(50, W - 50), y: rand(70, H - 40), amount: kind === 'tree' ? 3 : kind === 'rock' ? 3 : 2, max: kind === 'tree' ? 3 : kind === 'rock' ? 3 : 2 };
  }

  function newState(scene) {
    var s = {
      running: false, over: false, won: false, paused: false,
      day: 1, time: 0, // time: 0..DAY_LEN，<50 白天，>=50 夜晚
      hp: 100, hunger: 100,
      wood: 0, stone: 0, food: 2,
      player: { x: W / 2, y: H / 2, r: 16, speed: 3.2, face: 1 },
      resources: [], wolves: [], fires: [], walls: [], benches: [],
      axe: false, kills: 0, gathered: 0, lastHurt: 0
    };
    var kinds = ['tree', 'tree', 'tree', 'tree', 'tree', 'tree', 'rock', 'rock', 'rock', 'rock', 'berry', 'berry', 'berry', 'berry', 'berry'];
    kinds.forEach(function (k) { s.resources.push(makeResource(k)); });
    if (scene === 'night') { s.time = 55; s.wood = 8; s.stone = 5; s.food = 3; spawnWolf(s); spawnWolf(s); }
    if (scene === 'build') { s.wood = 12; s.stone = 8; s.food = 5; s.fires.push({ x: W / 2 - 90, y: H / 2 + 60, r: 26 }); s.walls.push({ x: W / 2 + 80, y: H / 2 - 40 }); s.benches.push({ x: W / 2 + 40, y: H / 2 + 80 }); s.axe = true; }
    if (scene === 'hunt') { s.time = 58; s.wood = 6; s.food = 4; var w = spawnWolf(s); w.x = s.player.x + 90; w.y = s.player.y + 30; }
    return s;
  }

  function spawnWolf(s) {
    var edge = Math.floor(rand(0, 4));
    var x = edge === 0 ? 20 : edge === 1 ? W - 20 : rand(40, W - 40);
    var y = edge === 2 ? 60 : edge === 3 ? H - 20 : rand(80, H - 40);
    var w = { x: x, y: y, r: 15, hp: 3, speed: rand(1.4, 1.9) };
    s.wolves.push(w); return w;
  }

  function isNight(s) { return s.time >= 50; }
  function nearestResource(s) {
    var best = null, bd = 1e9;
    s.resources.forEach(function (r) { var d = dist(s.player, r); if (d < bd) { bd = d; best = r; } });
    return bd < 55 ? best : null;
  }

  function gather() {
    if (!state || !state.running || state.over) return;
    var r = nearestResource(state);
    if (!r) { msg('附近没有可采集的东西，走到树、石头或浆果丛旁边再按 E。'); return; }
    var gain = 1 + (state.axe ? 1 : 0);
    r.amount -= 1; state.gathered += gain;
    if (r.kind === 'tree') { state.wood += gain; msg('砍了木头 +' + gain + ' 🪵'); }
    if (r.kind === 'rock') { state.stone += gain; msg('捡了石头 +' + gain + ' 🪨'); }
    if (r.kind === 'berry') { state.food += gain; msg('摘了浆果 +' + gain + ' 🫐，按 Q 可以吃'); }
    if (r.amount <= 0) {
      state.resources = state.resources.filter(function (x) { return x !== r; });
      setTimeout(function () { if (state && state.running) state.resources.push(makeResource(r.kind)); }, 12000);
    }
    updateHUD();
  }

  function eat() {
    if (!state || !state.running || state.over) return;
    if (state.food <= 0) { msg('没有食物了，去摘浆果，或者打狼掉肉。'); return; }
    state.food -= 1; state.hunger = Math.min(100, state.hunger + 30); state.hp = Math.min(100, state.hp + 5);
    msg('吃了一个浆果，饥饿 +30，生命 +5 🍖'); updateHUD();
  }

  function attack() {
    if (!state || !state.running || state.over) return;
    var hit = false;
    state.wolves.forEach(function (w) {
      if (dist(state.player, w) < 70) { w.hp -= 1; hit = true; w.x += (w.x - state.player.x) * 0.3; w.y += (w.y - state.player.y) * 0.3; }
    });
    if (hit) { msg('打中了狼！⚔️'); } else { msg('附近没有狼，白天多采集，夜晚再战斗。'); }
    state.wolves = state.wolves.filter(function (w) {
      if (w.hp <= 0) { state.kills += 1; state.food += 2; msg('打跑了一只狼，掉了 2 份肉！🐺🍖'); return false; }
      return true;
    });
    updateHUD();
  }

  function build(kind) {
    if (!state || !state.running || state.over) return;
    var p = state.player;
    if (kind === 'fire') {
      if (state.wood < 5 || state.stone < 3) { msg('篝火要 5 木头 + 3 石头，你现在不够。'); return; }
      state.wood -= 5; state.stone -= 3; state.fires.push({ x: p.x + 40, y: p.y + 30, r: 26 }); msg('篝火点起来了！🔥 靠近篝火回血，狼不敢靠近。');
    }
    if (kind === 'wall') {
      if (state.wood < 4) { msg('木墙要 4 木头，你现在不够。'); return; }
      state.wood -= 4; state.walls.push({ x: p.x + 50, y: p.y }); msg('造了一堵木墙，狼撞不过来。🧱');
    }
    if (kind === 'bench') {
      if (state.wood < 6 || state.stone < 2) { msg('工作台要 6 木头 + 2 石头，你现在不够。'); return; }
      state.wood -= 6; state.stone -= 2; state.benches.push({ x: p.x + 40, y: p.y + 40 }); state.axe = true; msg('工作台造好了！🔨 做了把斧头，采集一次多得 1 个。');
    }
    updateHUD();
  }

  function updateHUD() {
    $('hp').textContent = Math.max(0, Math.round(state.hp));
    $('hunger').textContent = Math.max(0, Math.round(state.hunger));
    $('day').textContent = state.day;
    $('clock').textContent = isNight(state) ? '🌙 夜晚' : '☀️ 白天';
    $('timebar').textContent = '(' + Math.round(state.time) + 's / ' + DAY_LEN + 's)';
    $('wood').textContent = state.wood;
    $('stone').textContent = state.stone;
    $('food').textContent = state.food;
    $('wolves').textContent = state.wolves.length;
  }

  function step(dt) {
    if (!state.running || state.over || state.paused) return;
    var p = state.player;
    var dx = (keys['arrowright'] || keys['d'] ? 1 : 0) - (keys['arrowleft'] || keys['a'] ? 1 : 0);
    var dy = (keys['arrowdown'] || keys['s'] ? 1 : 0) - (keys['arrowup'] || keys['w'] ? 1 : 0);
    if (dx || dy) { var n = Math.hypot(dx, dy); p.x += dx / n * p.speed; p.y += dy / n * p.speed; p.face = dx < 0 ? -1 : dx > 0 ? 1 : p.face; }
    p.x = Math.max(24, Math.min(W - 24, p.x)); p.y = Math.max(56, Math.min(H - 24, p.y));
    // 撞墙
    state.walls.forEach(function (wl) { if (Math.abs(p.x - wl.x) < 26 && Math.abs(p.y - wl.y) < 26) p.x = wl.x - 26 * (p.x < wl.x ? 1 : -1); });

    state.time += dt;
    if (state.time >= DAY_LEN) {
      state.time = 0; state.day += 1;
      if (state.day >= 6) { state.won = true; state.over = true; state.running = false; msg('🎉 胜利！你活过了 5 天！'); return; }
      msg('☀️ 第 ' + state.day + ' 天了，继续采集！');
    }
    // 饥饿下降，饥饿为 0 掉血
    state.hunger -= dt * 0.55;
    if (state.hunger <= 0) { state.hunger = 0; state.hp -= dt * 2; if (Math.random() < 0.02) msg('太饿了，生命在下降，快吃东西！'); }
    // 篝火回血
    state.fires.forEach(function (f) { if (dist(p, f) < 90) state.hp = Math.min(100, state.hp + dt * 1.5); });
    // 夜晚刷狼
    if (isNight(state) && state.wolves.length < 2 + Math.floor(state.day / 2) && Math.random() < 0.008) spawnWolf(state);
    if (!isNight(state) && state.wolves.length) state.wolves = [];
    // 狼追人
    state.wolves.forEach(function (w) {
      var d = dist(w, p);
      var nearFire = state.fires.some(function (f) { return dist(w, f) < 90; });
      var blocked = state.walls.some(function (wl) { return dist(w, wl) < 30; });
      if (nearFire) { w.x += (w.x - p.x) * 0.02; w.y += (w.y - p.y) * 0.02; return; }
      if (d > 10 && !blocked) { w.x += (p.x - w.x) / d * w.speed; w.y += (p.y - w.y) / d * w.speed; }
      if (d < 30) {
        state.hp -= dt * 6;
        if (Date.now() - state.lastHurt > 1500) { state.lastHurt = Date.now(); msg('🐺 狼在咬你！跑向篝火，或者按空格打它！'); }
      }
    });
    if (state.hp <= 0) { state.hp = 0; state.over = true; state.running = false; msg('💀 你倒下了……第 ' + state.day + ' 天失败，点“开始游戏”重开。'); }
    updateHUD();
  }

  function draw() {
    var night = state ? isNight(state) : false;
    // 地面
    ctx.fillStyle = night ? '#1d3a2a' : '#2d6a4f'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = night ? '#24452f' : '#35855c';
    for (var i = 0; i < 40; i++) { ctx.beginPath(); ctx.arc((i * 173) % W, (i * 97) % H + 40, 3, 0, 7); ctx.fill(); }
    // 资源
    (state ? state.resources : []).forEach(function (r) {
      if (r.kind === 'tree') { ctx.fillStyle = '#6b4423'; ctx.fillRect(r.x - 4, r.y, 8, 18); ctx.fillStyle = '#1b7a3d'; ctx.beginPath(); ctx.arc(r.x, r.y - 6, 18, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('🌲', r.x - 8, r.y - 22); }
      if (r.kind === 'rock') { ctx.fillStyle = '#888'; ctx.beginPath(); ctx.arc(r.x, r.y, 16, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('🪨', r.x - 8, r.y - 20); }
      if (r.kind === 'berry') { ctx.fillStyle = '#2f7a3d'; ctx.beginPath(); ctx.arc(r.x, r.y, 14, 0, 7); ctx.fill(); ctx.fillStyle = '#e0407a'; ctx.beginPath(); ctx.arc(r.x - 4, r.y - 3, 4, 0, 7); ctx.arc(r.x + 5, r.y + 2, 4, 0, 7); ctx.fill(); }
    });
    // 建筑
    (state ? state.fires : []).forEach(function (f) { ctx.fillStyle = '#ff7b2f'; ctx.beginPath(); ctx.arc(f.x, f.y, 20 + Math.sin(Date.now() / 200) * 3, 0, 7); ctx.fill(); ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(f.x, f.y, 10, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('🔥 篝火', f.x - 20, f.y - 26); });
    (state ? state.walls : []).forEach(function (wl) { ctx.fillStyle = '#8b5a2b'; ctx.fillRect(wl.x - 16, wl.y - 16, 32, 32); ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('🧱', wl.x - 8, wl.y - 20); });
    (state ? state.benches : []).forEach(function (b) { ctx.fillStyle = '#a67c52'; ctx.fillRect(b.x - 18, b.y - 10, 36, 20); ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('🔨 工作台', b.x - 26, b.y - 14); });
    // 狼
    (state ? state.wolves : []).forEach(function (w) { ctx.fillStyle = '#5a5a6a'; ctx.beginPath(); ctx.arc(w.x, w.y, 15, 0, 7); ctx.fill(); ctx.fillStyle = '#ff4444'; ctx.beginPath(); ctx.arc(w.x - 5, w.y - 4, 3, 0, 7); ctx.arc(w.x + 5, w.y - 4, 3, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('🐺', w.x - 8, w.y - 18); });
    // 玩家
    if (state) {
      var p = state.player;
      ctx.fillStyle = '#e07a3f'; ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif'; ctx.fillText('🧑', p.x - 9, p.y + 6);
      ctx.fillStyle = '#ffd166'; ctx.font = '12px sans-serif'; ctx.fillText('你', p.x - 6, p.y - 22);
      var r = nearestResource(state);
      if (r && state.running) { ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(r.x, r.y, 24, 0, 7); ctx.stroke(); ctx.fillStyle = '#ffd166'; ctx.font = '13px sans-serif'; ctx.fillText('按 E 采集', r.x - 26, r.y - 28); }
    }
    // 夜幕
    if (night) { ctx.fillStyle = 'rgba(10,10,40,0.45)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.font = '20px sans-serif'; ctx.fillText('🌙 夜晚 · 狼出没了！', 20, 40); }
    else { ctx.fillStyle = '#fff'; ctx.font = '20px sans-serif'; ctx.fillText('☀️ 白天 · 快采集', 20, 40); }
    // 结束画面
    if (state && state.over) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = state.won ? '#ffd166' : '#ff6b6b'; ctx.font = 'bold 36px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(state.won ? '🎉 胜利！活过了 5 天！' : '💀 游戏结束', W / 2, H / 2 - 10);
      ctx.fillStyle = '#fff'; ctx.font = '18px sans-serif';
      ctx.fillText('采集 ' + state.gathered + ' 次 · 打跑狼 ' + state.kills + ' 只 · 点“开始游戏”重开', W / 2, H / 2 + 30);
      ctx.textAlign = 'left';
    }
    if (state && state.paused) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.font = 'bold 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('⏸ 已暂停，按 P 继续', W / 2, H / 2); ctx.textAlign = 'left'; }
  }

  var last = Date.now();
  function loop() {
    var now = Date.now(); var dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (state) { step(dt); draw(); }
    raf = requestAnimationFrame(loop);
  }

  function startGame() {
    var q = new URLSearchParams(location.search);
    var scene = q.get('scene') || '';
    state = newState(scene);
    state.running = true; state.over = false; state.won = false;
    $('startBtn').textContent = '↻ 重新开始';
    msg(scene === 'night' ? '夜晚测试：狼已经来了，跑向篝火或按空格攻击！' : scene === 'build' ? '建造测试：篝火、木墙、工作台都已建好。' : scene === 'hunt' ? '战斗测试：狼就在你身边，按空格攻击！' : '游戏开始！白天采集，夜晚小心狼，活过 5 天！');
    updateHUD(); draw();
    // 暴露给测试
    window.__game = { state: state, gather: gather, eat: eat, attack: attack, build: build };
  }

  // 输入
  window.addEventListener('keydown', function (e) {
    var k = e.key.toLowerCase();
    keys[k] = true;
    if (k === ' ') { e.preventDefault(); attack(); }
    if (k === 'e') gather();
    if (k === 'q') eat();
    if (k === 'b') build('fire');
    if (k === 'n') build('wall');
    if (k === 'm') build('bench');
    if (k === 'p' && state) { state.paused = !state.paused; msg(state.paused ? '已暂停' : '继续游戏'); }
  });
  window.addEventListener('keyup', function (e) { keys[e.key.toLowerCase()] = false; });
  $('startBtn').addEventListener('click', startGame);
  $('gatherBtn').addEventListener('click', gather);
  $('eatBtn').addEventListener('click', eat);
  $('attackBtn').addEventListener('click', attack);
  $('fireBtn').addEventListener('click', function () { build('fire'); });
  $('wallBtn').addEventListener('click', function () { build('wall'); });
  $('benchBtn').addEventListener('click', function () { build('bench'); });

  // 启动：按 ?autostart=1 自动开始（供截图测试），否则等玩家点开始
  var q0 = new URLSearchParams(location.search);
  state = newState(q0.get('scene') || '');
  updateHUD(); draw(); loop();
  if (q0.get('autostart') === '1') startGame();
  window.__game = { state: state, gather: gather, eat: eat, attack: attack, build: build, startGame: startGame };
  window.__gameReady = true;
})();
