/**
 * game.js — Room Sort 核心玩法 + 糖果风渲染 v2
 * 原则：开场即玩、万物会动、反馈炸裂、一眼想点
 */
(function (global) {
  'use strict';

  var CFG = global.GameConfig;
  var PF = global.Platform;
  var DESIGN = CFG.DESIGN;

  var STATE = { PLAY: 0, WIN: 1, LOSE: 2 };
  var state = STATE.PLAY;

  var level = null;
  var sceneItems = [];
  var slots = [];
  var boxes = [];
  var score = 0, coins = 0, combo = 0, maxCombo = 0;
  var levelNum = 1;
  var anims = [], particles = [], floatTexts = [], confetti = [];
  var time = 0, shake = 0, pulse = 0;
  var levelStartTime = 0, winTime = 0;
  var Progress = null;
  var titleT = 9;      // 大标题计时（>2.6 即不显示）
  var handT = 9;       // 引导手指计时
  var goal = null;
  var stars = 0;
  var tools = { left: 3 };

  function loadProgress() {
    Progress = PF.getStorage('room_sort_progress', {
      maxLevel: 1, coins: 0, bestScore: 0, totalStars: 0
    });
    coins = Progress.coins || 0;
  }
  function saveProgress() {
    Progress.coins = coins;
    Progress.maxLevel = Math.max(Progress.maxLevel || 1, levelNum);
    Progress.bestScore = Math.max(Progress.bestScore || 0, score);
    PF.setStorage('room_sort_progress', Progress);
  }

  var LAYOUT = {
    sceneTop: 150, sceneBottom: 790,
    goalY: 815,
    boxTop: 945, boxH: 96,
    slotTop: 1110, slotSize: 104, slotGap: 8
  };

  function slotX(i) {
    var n = level ? level.slots : 7;
    var totalW = n * LAYOUT.slotSize + (n - 1) * LAYOUT.slotGap;
    return (DESIGN.W - totalW) / 2 + i * (LAYOUT.slotSize + LAYOUT.slotGap);
  }
  function boxX(i) {
    var n = level ? level.catCount : 4;
    var w = (DESIGN.W - 48 - 10 * (n - 1)) / n;
    return 24 + i * (w + 10);
  }
  function boxW() {
    var n = level ? level.catCount : 4;
    return (DESIGN.W - 48 - 10 * (n - 1)) / n;
  }

  // ---------- 关卡 ----------
  var GOALS = [
    { id: 'combo3', text: '达成 3 次连击' },
    { id: 'fast',   text: '60 秒内完成' },
    { id: 'nolose', text: '不用道具通关' }
  ];

  function startLevel(num) {
    levelNum = num;
    level = CFG.makeLevel(num);
    buildScene();
    slots = new Array(level.slots).fill(null);
    boxes = [];
    for (var i = 0; i < level.catCount; i++) boxes.push({ catIndex: i, count: 0, done: false, pop: 0, jelly: 0 });
    combo = 0; maxCombo = 0;
    score = 0;
    state = STATE.PLAY;
    anims = []; particles = []; floatTexts = []; confetti = [];
    levelStartTime = time;
    titleT = 0;
    handT = (num <= 2) ? 0 : 9;
    goal = (num <= 2) ? null : GOALS[(num - 1) % GOALS.length];
    tools.left = 3;
  }

  function buildScene() {
    sceneItems = [];
    var n = level.items.length;
    var cols = Math.ceil(Math.sqrt(n * 1.5));
    var rows = Math.ceil(n / cols);
    var areaW = DESIGN.W - 90;
    var areaH = LAYOUT.sceneBottom - LAYOUT.sceneTop - 30;
    var cellW = areaW / cols;
    var cellH = areaH / rows;
    var r = Math.min(cellW, cellH) * 0.55;
    r = Math.max(44, Math.min(r, 68));

    for (var i = 0; i < n; i++) {
      var it = level.items[i];
      var col = i % cols, row = Math.floor(i / cols);
      sceneItems.push({
        catId: it.catId, catIndex: it.catIndex, emoji: it.emoji,
        x: 45 + cellW * (col + 0.5) + (Math.random() - 0.5) * cellW * level.overlap,
        y: LAYOUT.sceneTop + 15 + cellH * (row + 0.5) + (Math.random() - 0.5) * cellH * level.overlap,
        r: r, layer: i, alive: true,
        scale: 0, appear: i * 0.03,
        rot: (Math.random() - 0.5) * 0.22,
        phase: Math.random() * Math.PI * 2,
        squish: 0
      });
    }
  }

  function isCovered(idx) {
    var a = sceneItems[idx];
    if (!a.alive) return true;
    for (var j = 0; j < sceneItems.length; j++) {
      if (j === idx) continue;
      var b = sceneItems[j];
      if (!b.alive || b.layer <= a.layer) continue;
      var dx = b.x - a.x, dy = b.y - a.y;
      if (dx * dx + dy * dy < (b.r * 0.82) * (b.r * 0.82)) return true;
    }
    return false;
  }

  // ---------- 交互 ----------
  function handleInput(p) {
    if (state === STATE.WIN || state === STATE.LOSE) { resultClick(p); return; }

    for (var s = 0; s < slots.length; s++) {
      if (hit(p, slotX(s), LAYOUT.slotTop, LAYOUT.slotSize, LAYOUT.slotSize) && slots[s]) {
        returnSlot(s); return;
      }
    }
    toolBarClick(p);

    for (var i = sceneItems.length - 1; i >= 0; i--) {
      var it = sceneItems[i];
      if (!it.alive) continue;
      var dx = p.x - it.x, dy = p.y - it.y;
      if (dx * dx + dy * dy <= (it.r + 12) * (it.r + 12)) {
        if (isCovered(i)) {
          PF.sounds.error(); shake = 7;
          it.squish = 1;
          floatTexts.push({ x: it.x, y: it.y - it.r - 8, text: '被压住啦', color: '#FF6B6B', life: 0.7, max: 0.7, size: 26 });
        } else {
          pickItem(i);
        }
        return;
      }
    }
  }

  function pickItem(idx) {
    var empty = -1;
    for (var s = 0; s < slots.length; s++) if (!slots[s]) { empty = s; break; }
    if (empty < 0) { PF.sounds.error(); shake = 8; return; }

    var it = sceneItems[idx];
    it.alive = false;
    slots[empty] = { catId: it.catId, catIndex: it.catIndex, emoji: it.emoji, color: colorOf(it) };
    anims.push({ type: 'fly', t: 0, dur: 0.3, x0: it.x, y0: it.y, x1: slotX(empty) + LAYOUT.slotSize/2, y1: LAYOUT.slotTop + LAYOUT.slotSize/2, emoji: it.emoji, color: colorOf(it) });
    PF.sounds.pick();
    checkMatches();
  }

  function colorOf(it) {
    for (var i = 0; i < CFG.CATEGORIES.length; i++) {
      if (CFG.CATEGORIES[i].id === it.catId) return CFG.CATEGORIES[i].color;
    }
    return '#FF6B6B';
  }

  function returnSlot(s) {
    var it = slots[s];
    if (!it) return;
    slots[s] = null;
    sceneItems.push({
      catId: it.catId, catIndex: it.catIndex, emoji: it.emoji,
      x: 80 + Math.random() * (DESIGN.W - 160),
      y: LAYOUT.sceneTop + 50 + Math.random() * 140,
      r: 50, layer: sceneItems.length + 1, alive: true,
      scale: 0.4, appear: 0, rot: 0, phase: Math.random() * 6.28, squish: 0.6
    });
    PF.sounds.pick();
  }

  function checkMatches() {
    var groups = {};
    for (var s = 0; s < slots.length; s++) {
      if (!slots[s]) continue;
      var c = slots[s].catId;
      (groups[c] = groups[c] || []).push(s);
    }
    for (var c in groups) {
      if (groups[c].length >= 3) {
        var box = null;
        for (var b = 0; b < boxes.length; b++) {
          if (CFG.CATEGORIES[boxes[b].catIndex].id === c) { box = boxes[b]; break; }
        }
        clearGroup(groups[c].slice(0, 3), box);
        return;
      }
    }
    var full = true;
    for (var k = 0; k < slots.length; k++) if (!slots[k]) { full = false; break; }
    if (full) setTimeout(function () { if (state === STATE.PLAY) loseGame(); }, 350);
  }

  function clearGroup(idxs, box) {
    var col = '#FF6B6B';
    idxs.forEach(function (s) {
      col = slots[s].color;
      anims.push({ type: 'vanish', t: 0, dur: 0.32, x: slotX(s) + LAYOUT.slotSize/2, y: LAYOUT.slotTop + LAYOUT.slotSize/2, emoji: slots[s].emoji, color: slots[s].color });
      slots[s] = null;
    });
    combo++; maxCombo = Math.max(maxCombo, combo);
    var gain = 30 * combo;
    score += gain; coins += 2;

    if (box) {
      box.count += 3; box.pop = 1; box.jelly = 1;
      if (box.count >= 6) box.done = true;
      anims.push({ type: 'tobox', t: 0, dur: 0.42, x0: DESIGN.W/2, y0: LAYOUT.slotTop, x1: boxX(box.catIndex) + boxW()/2, y1: LAYOUT.boxTop + LAYOUT.boxH/2, color: col, emoji: CFG.CATEGORIES[box.catIndex].emoji });
    }

    floatTexts.push({ x: DESIGN.W/2, y: LAYOUT.slotTop - 46, text: '+' + gain, color: '#3D3A4B', life: 0.9, max: 0.9, size: 40 });
    if (combo >= 2) {
      pulse = 1;
      var ctext = ['', '', '连击 x2', '连击 x3', '超神 x4', '爆炸 x5'];
      floatTexts.push({ x: DESIGN.W/2, y: DESIGN.H * 0.42, text: ctext[Math.min(combo, 5)], color: comboColor(combo), life: 1.0, max: 1.0, size: 76, bounce: true });
    }
    spawnBurst(DESIGN.W/2, LAYOUT.slotTop, col, 18);
    PF.sounds[combo > 1 ? 'combo' : 'match']();
    PF.vibrate(false);
    saveProgress();

    setTimeout(function () {
      checkMatches();
      var remain = 0, inSlots = 0;
      sceneItems.forEach(function (i) { if (i.alive) remain++; });
      slots.forEach(function (s) { if (s) inSlots++; });
      if (remain === 0 && inSlots === 0) winGame();
    }, 320);
  }

  function comboColor(c) {
    return ['#FF6B6B', '#4ECDC4', '#FFD93D', '#FF8E53', '#A78BFA', '#FF6B9D'][Math.min(c, 5)];
  }

  function winGame() {
    state = STATE.WIN;
    winTime = time;
    var secs = Math.floor(time - levelStartTime);
    stars = 1;
    if (maxCombo >= 2 || secs < 75) stars = 2;
    if (maxCombo >= 3 || secs < 50) stars = 3;
    var bonus = 100 + levelNum * 20 + stars * 50;
    score += bonus; coins += 10 + stars * 5;
    Progress.totalStars = (Progress.totalStars || 0) + stars;
    saveProgress();
    PF.sounds.win();
    for (var i = 0; i < 60; i++) {
      confetti.push({
        x: Math.random() * DESIGN.W, y: -20 - Math.random() * 200,
        vx: (Math.random() - 0.5) * 60, vy: 120 + Math.random() * 160,
        color: ['#FF6B6B', '#4ECDC4', '#FFD93D', '#A78BFA', '#FF8E53'][i % 5],
        size: 8 + Math.random() * 8, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 8,
        life: 3.5
      });
    }
  }

  function loseGame() { state = STATE.LOSE; PF.sounds.lose(); PF.vibrate(true); }

  // ---------- 道具 ----------
  function toolBarClick(p) {
    if (hit(p, 30, LAYOUT.goalY + 64, 120, 52)) {
      if (tools.left <= 0) { PF.sounds.error(); return; }
      var last = -1;
      for (var s = slots.length - 1; s >= 0; s--) if (slots[s]) { last = s; break; }
      if (last >= 0) { returnSlot(last); tools.left--; }
      return;
    }
    if (hit(p, 176, LAYOUT.goalY + 64, 120, 52)) {
      showAd(function () {
        sceneItems.forEach(function (it) {
          if (it.alive) {
            it.x = 70 + Math.random() * (DESIGN.W - 140);
            it.y = LAYOUT.sceneTop + 40 + Math.random() * (LAYOUT.sceneBottom - LAYOUT.sceneTop - 90);
          }
        });
      });
    }
  }

  function showAd(onReward) {
    if (PF.IS_WX && global.wx.createRewardedVideoAd) {
      var ad = wx.createRewardedVideoAd({ adUnitId: 'adunit-REPLACE-ME' });
      ad.show().catch(function () { return ad.load().then(function () { return ad.show(); }); });
      var cb = function (res) { if (res && res.isEnded) onReward(); ad.offClose(cb); };
      ad.onClose(cb);
    } else { onReward(); }
  }

  function revive() {
    showAd(function () {
      var cnt = 0;
      for (var s = 0; s < slots.length && cnt < 3; s++) if (slots[s]) { slots[s] = null; cnt++; }
      state = STATE.PLAY;
      PF.sounds.pick();
    });
  }

  function resultClick(p) {
    if (state === STATE.WIN) {
      if (hit(p, DESIGN.W/2 - 200, 850, 400, 92)) { startLevel(levelNum + 1); return; }
      if (hit(p, DESIGN.W/2 - 200, 960, 400, 78)) { PF.share('我在《疯狂收纳大师》拿了' + score + '分，来挑战我！'); return; }
    } else {
      if (hit(p, DESIGN.W/2 - 200, 850, 400, 92)) { revive(); return; }
      if (hit(p, DESIGN.W/2 - 200, 960, 400, 78)) { startLevel(levelNum); return; }
    }
    if (hit(p, DESIGN.W/2 - 200, 1060, 400, 66)) { startLevel(1); }
  }

  function hit(p, x, y, w, h) { return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h; }

  // ---------- 特效 ----------
  function spawnBurst(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 90 + Math.random() * 220;
      particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
        life: 0.55 + Math.random() * 0.5, max: 1, color: i % 3 === 0 ? '#FFD93D' : color,
        size: 5 + Math.random() * 8
      });
    }
    particles.push({ ring: true, x: x, y: y, life: 0.4, max: 0.4, color: color, size: 10 });
  }

  // ---------- 更新 ----------
  function update(dt) {
    time += dt;
    if (titleT < 3) titleT += dt;
    if (handT < 8) handT += dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 34);
    if (pulse > 0) pulse = Math.max(0, pulse - dt * 2.6);

    var i;
    for (i = anims.length - 1; i >= 0; i--) {
      var a = anims[i]; a.t += dt;
      if (a.t >= a.dur) {
        if (a.type === 'tobox') spawnBurst(a.x1, a.y1, a.color, 12);
        anims.splice(i, 1);
      }
    }
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      if (p.ring) { p.life -= dt; p.size += 260 * dt; }
      else { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; p.life -= dt; }
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (i = floatTexts.length - 1; i >= 0; i--) {
      var f = floatTexts[i]; f.life -= dt;
      if (!f.bounce) f.y -= 34 * dt;
      if (f.life <= 0) floatTexts.splice(i, 1);
    }
    for (i = confetti.length - 1; i >= 0; i--) {
      var c = confetti[i];
      c.x += c.vx * dt; c.y += c.vy * dt; c.rot += c.vr * dt; c.life -= dt;
      if (c.y > DESIGN.H + 30 || c.life <= 0) confetti.splice(i, 1);
    }
    sceneItems.forEach(function (it) {
      if (it.appear > 0) { it.appear -= dt; return; }
      if (it.scale < 1) it.scale = Math.min(1, it.scale + dt * 4.5);
      if (it.squish > 0) it.squish = Math.max(0, it.squish - dt * 4);
    });
    boxes.forEach(function (b) {
      if (b.pop > 0) b.pop = Math.max(0, b.pop - dt * 2.6);
      if (b.jelly > 0) b.jelly = Math.max(0, b.jelly - dt * 3.2);
    });
  }

  // ---------- 渲染 ----------
  var CANDY = {
    bg1: '#FFF6E9', bg2: '#FFEFD9',
    ink: '#3D3A4B', sub: '#8A8598',
    red: '#FF6B6B', teal: '#4ECDC4', yellow: '#FFD93D', purple: '#A78BFA', orange: '#FF8E53'
  };

  function render() {
    var ctx = PF.ctx;
    PF.beginFrame();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    if (pulse > 0) {
      var s = 1 + pulse * 0.012;
      ctx.translate(DESIGN.W/2, DESIGN.H/2); ctx.scale(s, s); ctx.translate(-DESIGN.W/2, -DESIGN.H/2);
    }

    drawBg(ctx);
    drawHeader(ctx);
    drawScene(ctx);
    drawGoalBar(ctx);
    drawBoxes(ctx);
    drawSlots(ctx);

    if (state === STATE.PLAY) {
      drawAnims(ctx); drawParticles(ctx); drawFloatTexts(ctx);
    }
    if (state === STATE.WIN) { drawFloatTexts(ctx); drawWin(ctx); drawConfetti(ctx); }
    if (state === STATE.LOSE) drawLose(ctx);

    if (titleT < 2.6 && state === STATE.PLAY) drawTitle(ctx);
    if (state === STATE.PLAY && handT < 6) drawHand(ctx);
    PF.endFrame();
  }

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function text(ctx, str, x, y, size, color, align, weight) {
    ctx.font = (weight ? weight + ' ' : '') + size + 'px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = color || CANDY.ink;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  function jellyBtn(ctx, x, y, w, h, color, label, labelColor) {
    ctx.fillStyle = shade(color, -36);
    rr(ctx, x, y + 9, w, h, h/2); ctx.fill();
    ctx.fillStyle = color;
    rr(ctx, x, y, w, h, h/2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    rr(ctx, x + 12, y + 7, w - 24, h * 0.4, h * 0.22); ctx.fill();
    text(ctx, label, x + w/2, y + h/2 + 3, Math.min(34, h * 0.5), labelColor || '#fff', 'center', 'bold');
  }

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.max(0, Math.min(255, (n >> 16) + amt));
    var g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    var b = Math.max(0, Math.min(255, (n & 255) + amt));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  function drawBg(ctx) {
    var g = ctx.createLinearGradient(0, 0, 0, DESIGN.H);
    g.addColorStop(0, CANDY.bg1);
    g.addColorStop(1, CANDY.bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    for (var i = 0; i < 7; i++) {
      var px = (i * 173 + 60) % DESIGN.W;
      var py = (i * 231 + time * 14 * (0.5 + i * 0.12)) % (DESIGN.H + 120) - 60;
      ctx.globalAlpha = 0.10 + (i % 3) * 0.04;
      ctx.fillStyle = [CANDY.red, CANDY.teal, CANDY.yellow, CANDY.purple, CANDY.orange][i % 5];
      ctx.beginPath();
      ctx.arc(px, py, 34 + (i % 3) * 22, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawHeader(ctx) {
    ctx.fillStyle = '#fff';
    rr(ctx, 24, 34, 170, 58, 29); ctx.fill();
    text(ctx, '第 ' + levelNum + ' 关', 44, 64, 30, CANDY.ink, 'left', 'bold');
    text(ctx, String(score), DESIGN.W/2, 64, 44, CANDY.ink, 'center', 'bold');
    ctx.fillStyle = '#fff';
    rr(ctx, DESIGN.W - 208, 34, 130, 58, 29); ctx.fill();
    ctx.font = '26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🪙', DESIGN.W - 186, 64);
    text(ctx, String(coins), DESIGN.W - 100, 64, 28, CANDY.ink, 'center', 'bold');
    ctx.fillStyle = '#fff';
    rr(ctx, DESIGN.W - 66, 34, 46, 46, 16); ctx.fill();
    ctx.fillStyle = CANDY.ink;
    ctx.fillRect(DESIGN.W - 54, 46, 7, 22);
    ctx.fillRect(DESIGN.W - 40, 46, 7, 22);
  }

  function drawScene(ctx) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    rr(ctx, 20, LAYOUT.sceneTop, DESIGN.W - 40, LAYOUT.sceneBottom - LAYOUT.sceneTop, 30); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.stroke();

    var sorted = sceneItems.slice().sort(function (a, b) { return a.layer - b.layer; });
    for (var i = 0; i < sorted.length; i++) {
      var it = sorted[i];
      if (!it.alive || it.appear > 0) continue;
      var cov = isCovered(sceneItems.indexOf(it));
      var bobY = Math.sin(time * 2.2 + it.phase) * 3.5;
      ctx.save();
      ctx.translate(it.x, it.y + bobY);
      ctx.rotate(it.rot + Math.sin(time * 1.4 + it.phase) * 0.03);
      var sq = it.squish;
      ctx.scale(it.scale * (1 + sq * 0.12), it.scale * (1 - sq * 0.12));

      ctx.fillStyle = 'rgba(61,58,75,0.10)';
      ctx.beginPath(); ctx.ellipse(0, it.r * 0.55, it.r * 0.85, it.r * 0.28, 0, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = cov ? '#E8E4F0' : '#FFFFFF';
      ctx.beginPath(); ctx.arc(0, 0, it.r, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = cov ? '#C9C4D8' : colorOf(it);
      ctx.beginPath(); ctx.arc(0, 0, it.r - 4, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = cov ? 0.45 : 1;
      ctx.font = (it.r * 1.02) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(it.emoji, 0, 2);
      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  function drawGoalBar(ctx) {
    if (goal) {
      ctx.fillStyle = '#fff';
      rr(ctx, 24, LAYOUT.goalY, DESIGN.W - 48, 52, 26); ctx.fill();
      ctx.font = '26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🎯', 56, LAYOUT.goalY + 26);
      text(ctx, '本关目标：' + goal.text, 92, LAYOUT.goalY + 26, 24, CANDY.ink);
    }
    jellyBtn(ctx, 30, LAYOUT.goalY + 64, 120, 52, CANDY.teal, '↩ 撤回');
    text(ctx, String(tools.left), 158, LAYOUT.goalY + 64, 20, CANDY.ink, 'left', 'bold');
    jellyBtn(ctx, 176, LAYOUT.goalY + 64, 120, 52, CANDY.purple, '🔀 洗牌');
    ctx.font = '20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('📺', 310, LAYOUT.goalY + 90);
    text(ctx, '点物品→入槽→同类3个收纳', DESIGN.W - 30, LAYOUT.goalY + 92, 16, CANDY.sub, 'right');
  }

  function drawBoxes(ctx) {
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      var cat = CFG.CATEGORIES[b.catIndex];
      var x = boxX(i), y = LAYOUT.boxTop - b.jelly * 6, w = boxW(), h = LAYOUT.boxH;
      var pop = 1 + b.pop * 0.1;
      ctx.save();
      ctx.translate(x + w/2, y + h/2); ctx.scale(pop, pop); ctx.translate(-(x + w/2), -(y + h/2));
      ctx.fillStyle = b.done ? cat.color : '#fff';
      rr(ctx, x, y, w, h, 20); ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = cat.color;
      rr(ctx, x, y, w, h, 20); ctx.stroke();
      var tcol = b.done ? '#fff' : CANDY.ink;
      text(ctx, cat.emoji, x + w/2, y + 28, 30, '#000', 'center');
      text(ctx, cat.name, x + w/2, y + 64, 19, tcol, 'center', 'bold');
      text(ctx, b.done ? '✓' : b.count + '/6', x + w - 26, y + 22, 17, b.done ? '#fff' : CANDY.sub, 'center', 'bold');
      ctx.restore();
    }
  }

  function drawSlots(ctx) {
    for (var s = 0; s < slots.length; s++) {
      var x = slotX(s), y = LAYOUT.slotTop, z = LAYOUT.slotSize;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      rr(ctx, x, y, z, z, 18); ctx.fill();
      ctx.strokeStyle = 'rgba(61,58,75,0.15)'; ctx.lineWidth = 2; ctx.stroke();
      var it = slots[s];
      if (it) {
        ctx.font = z * 0.56 + 'px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(it.emoji, x + z/2, y + z/2);
        ctx.fillStyle = it.color;
        ctx.beginPath(); ctx.arc(x + z - 15, y + 15, 7, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawAnims(ctx) {
    anims.forEach(function (a) {
      var p = a.t / a.dur;
      if (a.type === 'fly') {
        var e = 1 - Math.pow(1 - p, 3);
        var x = a.x0 + (a.x1 - a.x0) * e;
        var y = a.y0 + (a.y1 - a.y0) * e - Math.sin(p * Math.PI) * 90;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(p * 6);
        ctx.font = '50px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(a.emoji, 0, 0);
        ctx.restore();
      } else if (a.type === 'vanish') {
        ctx.globalAlpha = 1 - p;
        ctx.save();
        ctx.translate(a.x, a.y - p * 46);
        ctx.scale(1 + p * 0.7, 1 + p * 0.7);
        ctx.font = '50px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(a.emoji, 0, 0);
        ctx.restore();
        ctx.globalAlpha = 1;
      } else if (a.type === 'tobox') {
        var e2 = 1 - Math.pow(1 - p, 2);
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = a.color;
        ctx.beginPath();
        ctx.arc(a.x0 + (a.x1 - a.x0) * e2, a.y0 + (a.y1 - a.y0) * e2, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    });
  }

  function drawParticles(ctx) {
    particles.forEach(function (p) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      if (p.ring) {
        ctx.strokeStyle = p.color; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
  }

  function drawFloatTexts(ctx) {
    floatTexts.forEach(function (f) {
      ctx.globalAlpha = Math.min(1, f.life / (f.max * 0.4));
      var sz = f.size || 30;
      if (f.bounce) {
        var t = 1 - f.life / f.max;
        var sc = t < 0.2 ? 0.5 + t * 2.5 : 1;
        ctx.save();
        ctx.translate(f.x, f.y); ctx.scale(sc, sc); ctx.translate(-f.x, -f.y);
      }
      ctx.font = 'bold ' + sz + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 8; ctx.strokeStyle = '#fff';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      if (f.bounce) ctx.restore();
      ctx.globalAlpha = 1;
    });
  }

  function drawTitle(ctx) {
    var t = titleT;
    var alpha = t < 1.8 ? 1 : Math.max(0, 1 - (t - 1.8) / 0.8);
    var sc = t < 0.35 ? 0.4 + (t / 0.35) * 0.85 : 1 + Math.sin(t * 3) * 0.02;
    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(DESIGN.W/2, 300);
    ctx.scale(sc, sc);
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 12; ctx.strokeStyle = '#fff';
    ctx.strokeText('疯狂收纳大师', 0, 0);
    ctx.fillStyle = CANDY.red;
    ctx.fillText('疯狂收纳大师', 0, 0);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawHand(ctx) {
    var t = handT % 1.2;
    var bob = Math.sin(t / 1.2 * Math.PI * 2) * 14;
    var target = null;
    for (var i = sceneItems.length - 1; i >= 0; i--) {
      if (sceneItems[i].alive && !isCovered(i)) { target = sceneItems[i]; break; }
    }
    if (!target) return;
    ctx.globalAlpha = 0.9;
    ctx.font = '54px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('👆', target.x, target.y - target.r - 26 - bob);
    ctx.globalAlpha = 1;
  }

  function drawConfetti(ctx) {
    confetti.forEach(function (c) {
      ctx.save();
      ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.size/2, -c.size/2, c.size, c.size * 0.6);
      ctx.restore();
    });
  }

  function panel(ctx, y, h) {
    ctx.fillStyle = '#fff';
    rr(ctx, 55, y, DESIGN.W - 110, h, 36); ctx.fill();
  }

  function drawWin(ctx) {
    ctx.fillStyle = 'rgba(61,58,75,0.45)';
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    panel(ctx, 330, 830);
    text(ctx, '过关啦！', DESIGN.W/2, 410, 56, CANDY.orange, 'center', 'bold');
    text(ctx, '第 ' + levelNum + ' 关 · ' + score + ' 分', DESIGN.W/2, 480, 30, CANDY.sub, 'center');
    for (var i = 0; i < 3; i++) {
      var dt2 = time - winTime - (0.25 + i * 0.35);
      var sc = dt2 < 0 ? 0 : (dt2 < 0.25 ? Math.sin((dt2 / 0.25) * Math.PI) * 1.2 : 1);
      if (i < stars) {
        ctx.save();
        ctx.translate(DESIGN.W/2 + (i - 1) * 100, 560);
        ctx.scale(Math.max(sc, 0.01), Math.max(sc, 0.01));
        ctx.font = '64px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('⭐', 0, 0);
        ctx.restore();
      } else {
        ctx.globalAlpha = 0.25;
        ctx.font = '64px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('⭐', DESIGN.W/2 + (i - 1) * 100, 560);
        ctx.globalAlpha = 1;
      }
    }
    text(ctx, '最高连击 ' + maxCombo + ' · 🪙 ' + coins, DESIGN.W/2, 640, 26, CANDY.sub, 'center');
    jellyBtn(ctx, DESIGN.W/2 - 200, 850, 400, 92, CANDY.red, '下一关 →');
    jellyBtn(ctx, DESIGN.W/2 - 200, 960, 400, 78, CANDY.teal, '📤 分享战绩');
    text(ctx, '重新开始', DESIGN.W/2, 1093, 26, CANDY.sub, 'center');
  }

  function drawLose(ctx) {
    ctx.fillStyle = 'rgba(61,58,75,0.45)';
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    panel(ctx, 380, 730);
    text(ctx, '格子满啦！', DESIGN.W/2, 470, 54, CANDY.red, 'center', 'bold');
    text(ctx, '看广告清空 3 格，马上翻盘', DESIGN.W/2, 540, 28, CANDY.sub, 'center');
    jellyBtn(ctx, DESIGN.W/2 - 200, 850, 400, 92, CANDY.orange, '📺 免费复活');
    jellyBtn(ctx, DESIGN.W/2 - 200, 960, 400, 78, CANDY.teal, '重新挑战');
    text(ctx, '回到第 1 关', DESIGN.W/2, 1093, 26, CANDY.sub, 'center');
  }

  function start() {
    loadProgress();
    PF.init();
    PF.onTouch(handleInput);
    startLevel(Progress.maxLevel || 1);
    PF.loop(function (dt) { update(dt); render(); });
  }

  global.Game = { start: start, STATE: STATE, get state() { return state; } };
})(typeof wx !== 'undefined' ? globalThis : window);
