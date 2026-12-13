/**
 * game.js — Room Sort 核心玩法 + 渲染
 * 玩法：堆叠遮挡 → 点顶层物品 → 暂存槽 → 同类3个自动消除 → 箱满失败
 * 爆款要素：连击、关卡递进、每日挑战、道具、复活广告位、分享战绩
 */
(function (global) {
  'use strict';

  var CFG = global.GameConfig;
  var PF = global.Platform;
  var DESIGN = CFG.DESIGN;

  // 游戏状态
  var STATE = { MENU: 0, PLAYING: 1, WIN: 2, LOSE: 3, PAUSE: 4, DAILY: 5 };
  var state = STATE.MENU;

  var level = null;          // 当前关卡数据
  var sceneItems = [];       // 场景物品 [{...item,x,y,r,state,scale,alpha,rot}]
  var slots = [];            // 暂存槽 [item|null]
  var boxes = [];            // 收纳箱 [{catIndex,done,count}]
  var selected = -1;         // 选中暂存槽索引（点击二次可撤回）
  var score = 0, coins = 0, combo = 0, maxCombo = 0;
  var levelNum = 1;
  var anims = [];            // 动画队列
  var particles = [];
  var floatTexts = [];
  var time = 0;
  var shake = 0;
  var Progress = null;

  // 持久化进度
  function loadProgress() {
    Progress = PF.getStorage('room_sort_progress', {
      maxLevel: 1, coins: 0, bestScore: 0,
      dailyDate: '', dailyDone: false,
      sound: true
    });
    coins = Progress.coins || 0;
  }
  function saveProgress() {
    Progress.coins = coins;
    Progress.maxLevel = Math.max(Progress.maxLevel, levelNum);
    Progress.bestScore = Math.max(Progress.bestScore || 0, score);
    PF.setStorage('room_sort_progress', Progress);
  }

  // ---------- 布局 ----------
  var LAYOUT = {
    headerH: 150,
    sceneTop: 165, sceneBottom: 800,
    boxTop: 930, boxH: 110,
    slotTop: 1120, slotSize: 108, slotGap: 10
  };

  function slotX(i) {
    var n = level ? level.slots : 7;
    var totalW = n * LAYOUT.slotSize + (n - 1) * LAYOUT.slotGap;
    return (DESIGN.W - totalW) / 2 + i * (LAYOUT.slotSize + LAYOUT.slotGap);
  }

  function boxX(i) {
    var n = level ? level.catCount : 4;
    var gap = 12;
    var w = (DESIGN.W - 60 - gap * (n - 1)) / n;
    return 30 + i * (w + gap);
  }
  function boxW() {
    var n = level ? level.catCount : 4;
    return (DESIGN.W - 60 - gapN(n) * (n - 1)) / n;
  }
  function gapN() { return 12; }

  // ---------- 关卡初始化 ----------
  function startLevel(num) {
    levelNum = num;
    level = CFG.makeLevel(num);
    buildScene();
    slots = new Array(level.slots).fill(null);
    boxes = [];
    for (var i = 0; i < level.catCount; i++) {
      boxes.push({ catIndex: i, count: 0, done: false, pop: 0 });
    }
    selected = -1;
    combo = 0;
    state = STATE.PLAYING;
    anims = []; particles = []; floatTexts = [];
  }

  function startDaily() {
    var d = new Date();
    var ds = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    level = CFG.makeDailyLevel(ds);
    levelNum = level.level;
    buildScene();
    slots = new Array(level.slots).fill(null);
    boxes = [];
    for (var i = 0; i < level.catCount; i++) {
      boxes.push({ catIndex: i, count: 0, done: false, pop: 0 });
    }
    selected = -1; combo = 0;
    state = STATE.DAILY;
    anims = []; particles = []; floatTexts = [];
  }

  function buildScene() {
    sceneItems = [];
    var n = level.items.length;
    var cols = Math.ceil(Math.sqrt(n * 1.6));
    var rows = Math.ceil(n / cols);
    var areaW = DESIGN.W - 100;
    var areaH = LAYOUT.sceneBottom - LAYOUT.sceneTop - 20;
    var cellW = areaW / cols;
    var cellH = areaH / rows;
    var r = Math.min(cellW, cellH) * 0.52;
    r = Math.max(r, 42); r = Math.min(r, 66);

    for (var i = 0; i < n; i++) {
      var it = level.items[i];
      var col = i % cols, row = Math.floor(i / cols);
      var jx = (Math.random() - 0.5) * cellW * level.overlap;
      var jy = (Math.random() - 0.5) * cellH * level.overlap;
      sceneItems.push({
        catId: it.catId, catIndex: it.catIndex, emoji: it.emoji,
        name: it.name, color: it.color,
        x: 50 + cellW * (col + 0.5) + jx,
        y: LAYOUT.sceneTop + 10 + cellH * (row + 0.5) + jy,
        r: r, layer: i, alive: true,
        scale: 0, alpha: 1, rot: (Math.random() - 0.5) * 0.3,
        appear: i * 0.012
      });
    }
  }

  // 判断场景物品是否被上层遮挡（中心点被更高 layer 覆盖）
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
    if (state === STATE.MENU) { menuClick(p); return; }
    if (state === STATE.PAUSE) { pauseClick(p); return; }
    if (state === STATE.WIN || state === STATE.LOSE) { resultClick(p); return; }

    // PLAYING / DAILY
    // 顶部暂停按钮
    if (hit(p, DESIGN.W - 70, 40, 46, 46)) { state = STATE.PAUSE; return; }

    // 暂存槽点击（撤回）
    for (var s = 0; s < slots.length; s++) {
      if (hit(p, slotX(s), LAYOUT.slotTop, LAYOUT.slotSize, LAYOUT.slotSize) && slots[s]) {
        if (selected === s) { returnSlot(s); }
        else { selected = s; PF.sounds.pick(); }
        return;
      }
    }

    // 道具栏
    toolBarClick(p);

    // 场景物品：从顶层往下找可点的
    for (var i = sceneItems.length - 1; i >= 0; i--) {
      var it = sceneItems[i];
      if (!it.alive) continue;
      var dx = p.x - it.x, dy = p.y - it.y;
      if (dx * dx + dy * dy <= it.r * it.r) {
        if (isCovered(i)) {
          PF.sounds.error(); shake = 6;
          floatTexts.push({ x: it.x, y: it.y - it.r, text: '被压住了', color: '#ff8a80', life: 0.8, max: 0.8 });
        } else {
          pickItem(i);
        }
        return;
      }
    }
  }

  function pickItem(idx) {
    // 找空槽
    var empty = -1;
    for (var s = 0; s < slots.length; s++) if (!slots[s]) { empty = s; break; }
    if (empty < 0) { PF.sounds.error(); shake = 8; return; }

    var it = sceneItems[idx];
    it.alive = false;
    slots[empty] = { catId: it.catId, catIndex: it.catIndex, emoji: it.emoji, color: it.color };
    // 飞入动画
    anims.push({
      type: 'fly', t: 0, dur: 0.28,
      x0: it.x, y0: it.y,
      x1: slotX(empty) + LAYOUT.slotSize / 2,
      y1: LAYOUT.slotTop + LAYOUT.slotSize / 2,
      emoji: it.emoji, color: it.color
    });
    selected = -1;
    PF.sounds.pick();
    checkMatches();
  }

  function returnSlot(s) {
    var it = slots[s];
    if (!it) return;
    slots[s] = null;
    // 放回场景：找一个不再被覆盖的空位（顶层）
    sceneItems.push({
      catId: it.catId, catIndex: it.catIndex, emoji: it.emoji,
      name: it.name || '', color: it.color,
      x: DESIGN.W / 2 + (Math.random() - 0.5) * 200,
      y: LAYOUT.sceneTop + 60 + Math.random() * 120,
      r: 52, layer: sceneItems.length + 1, alive: true,
      scale: 0.3, alpha: 1, rot: 0, appear: 0
    });
    selected = -1;
    PF.sounds.pick();
  }

  function checkMatches() {
    // 按品类统计暂存槽
    var groups = {};
    for (var s = 0; s < slots.length; s++) {
      if (!slots[s]) continue;
      var c = slots[s].catId;
      (groups[c] = groups[c] || []).push(s);
    }
    for (var c in groups) {
      if (groups[c].length >= 3) {
        var idxs = groups[c].slice(0, 3);
        // 找到对应箱体
        var box = null;
        for (var b = 0; b < boxes.length; b++) {
          if (CFG.CATEGORIES[boxes[b].catIndex].id === c) { box = boxes[b]; break; }
        }
        clearGroup(idxs, box);
        return; // 一次只消一组，连锁由动画后递归
      }
    }
    // 检查失败：槽满且无三连（上面没匹配说明确实无三连）
    var full = true;
    for (var k = 0; k < slots.length; k++) if (!slots[k]) { full = false; break; }
    if (full) {
      setTimeout(function () { if (state === STATE.PLAYING || state === STATE.DAILY) loseGame(); }, 320);
    }
  }

  function clearGroup(idxs, box) {
    var cat = null;
    idxs.forEach(function (s) {
      cat = slots[s];
      anims.push({
        type: 'vanish', t: 0, dur: 0.3,
        x: slotX(s) + LAYOUT.slotSize / 2,
        y: LAYOUT.slotTop + LAYOUT.slotSize / 2,
        emoji: slots[s].emoji, color: slots[s].color
      });
      slots[s] = null;
      spawnParticles(slotX(s) + LAYOUT.slotSize / 2, LAYOUT.slotTop + LAYOUT.slotSize / 2, cat.color, 8);
    });

    combo++;
    maxCombo = Math.max(maxCombo, combo);
    var gain = 30 * combo;
    score += gain;
    coins += 2;

    if (box) {
      box.count += 3;
      box.pop = 1;
      if (box.count >= 6) box.done = true;
      // 飞入箱子的动画
      var bx = boxX(box.catIndex) + boxW() / 2;
      anims.push({ type: 'tobox', t: 0, dur: 0.4, x0: DESIGN.W/2, y0: LAYOUT.slotTop, x1: bx, y1: LAYOUT.boxTop, color: cat.color, emoji: cat.emoji });
    }

    floatTexts.push({ x: DESIGN.W / 2, y: LAYOUT.slotTop - 30, text: '+' + gain + (combo > 1 ? '  x' + combo + ' 连击!' : ''), color: combo > 1 ? '#ffd54f' : '#fff', life: 1.0, max: 1.0, big: combo > 1 });
    PF.sounds[combo > 1 ? 'combo' : 'match']();
    PF.vibrate(false);

    saveProgress();

    // 延迟后检查连锁与胜利
    setTimeout(function () {
      checkMatches();
      var remain = sceneItems.filter(function (i) { return i.alive; }).length;
      var inSlots = slots.filter(function (s) { return s; }).length;
      if (remain === 0 && inSlots === 0) winGame();
    }, 300);
  }

  function winGame() {
    state = STATE.WIN;
    var bonus = 100 + levelNum * 20;
    score += bonus; coins += 10;
    saveProgress();
    PF.sounds.win();
    if (state === STATE.DAILY || level.isDaily) {
      Progress.dailyDate = new Date().toDateString();
      Progress.dailyDone = true;
      PF.setStorage('room_sort_progress', Progress);
    }
  }

  function loseGame() {
    state = STATE.LOSE;
    PF.sounds.lose();
    PF.vibrate(true);
  }

  // ---------- 道具 / 广告位 ----------
  var tools = [
    { id: 'undo',  label: '撤回', icon: '↩️', y: 880 },
    { id: 'shuffle',label: '洗牌', icon: '🔀', y: 880 },
    { id: 'clear', label: '清空', icon: '💥', y: 880 }
  ];

  function toolBarClick(p) {
    for (var i = 0; i < tools.length; i++) {
      var tx = 60 + i * 110;
      if (hit(p, tx, tools[i].y, 96, 60)) {
        useTool(tools[i].id);
        return;
      }
    }
  }

  function useTool(id) {
    if (id === 'undo') {
      // 撤回：把暂存槽最后一个放回场景（免费，每关3次）
      tools[0].left = tools[0].left == null ? 3 : tools[0].left;
      if (tools[0].left <= 0) { PF.sounds.error(); return; }
      var last = -1;
      for (var s = slots.length - 1; s >= 0; s--) if (slots[s]) { last = s; break; }
      if (last >= 0) { returnSlot(last); tools[0].left--; }
    } else if (id === 'shuffle') {
      // 洗牌：重排场景物品位置（看广告）
      showAd('洗牌场景', function () {
        sceneItems.forEach(function (it) {
          if (it.alive) {
            it.x = 60 + Math.random() * (DESIGN.W - 120);
            it.y = LAYOUT.sceneTop + 40 + Math.random() * (LAYOUT.sceneBottom - LAYOUT.sceneTop - 80);
          }
        });
        PF.sounds.pick();
      });
    } else if (id === 'clear') {
      // 清空暂存槽（看广告）
      showAd('清空暂存槽', function () {
        slots = new Array(level.slots).fill(null);
        combo = 0;
        PF.sounds.pick();
      });
    }
  }

  // 广告位：微信环境接激励视频，浏览器预览模拟
  function showAd(reason, onReward) {
    if (PF.IS_WX && global.wx.createRewardedVideoAd) {
      // 生产环境应替换为真实广告位 ID
      var ad = wx.createRewardedVideoAd({ adUnitId: 'adunit-REPLACE-ME' });
      ad.show().catch(function () { return ad.load().then(function () { return ad.show(); }); });
      var cb = function (res) {
        if (res && res.isEnded) onReward();
        ad.offClose(cb);
      };
      ad.onClose(cb);
    } else {
      // 预览：直接给奖励（模拟看完广告）
      onReward();
    }
  }

  function revive() {
    showAd('复活', function () {
      // 清空3个最早放入的，恢复游戏
      var cnt = 0;
      for (var s = 0; s < slots.length && cnt < 3; s++) {
        if (slots[s]) { slots[s] = null; cnt++; }
      }
      combo = 0;
      state = STATE.PLAYING;
      PF.sounds.pick();
    });
  }

  // ---------- 菜单 / 弹窗点击 ----------
  function menuClick(p) {
    // 开始游戏
    if (hit(p, DESIGN.W/2 - 210, 720, 420, 100)) { startLevel(Progress.maxLevel || 1); return; }
    // 每日挑战
    if (hit(p, DESIGN.W/2 - 210, 850, 420, 90)) { startDaily(); return; }
    // 音效开关
    if (hit(p, DESIGN.W - 100, 40, 70, 70)) { Progress.sound = !Progress.sound; PF.setStorage('room_sort_progress', Progress); }
  }

  function pauseClick(p) {
    if (hit(p, DESIGN.W/2 - 180, 700, 360, 90)) { state = STATE.PLAYING; return; }      // 继续
    if (hit(p, DESIGN.W/2 - 180, 810, 360, 90)) { state = STATE.MENU; return; }         // 主菜单
  }

  function resultClick(p) {
    if (state === STATE.WIN) {
      if (hit(p, DESIGN.W/2 - 210, 940, 420, 96)) { startLevel(levelNum + 1); return; }  // 下一关
      if (hit(p, DESIGN.W/2 - 210, 1060, 420, 80)) { doShare(); return; }                  // 分享
    } else {
      if (hit(p, DESIGN.W/2 - 210, 940, 420, 96)) { revive(); return; }                    // 看广告复活
      if (hit(p, DESIGN.W/2 - 210, 1060, 420, 80)) { startLevel(levelNum); return; }       // 重开
    }
    if (hit(p, DESIGN.W/2 - 210, 1170, 420, 70)) { state = STATE.MENU; }
  }

  function doShare() {
    PF.share('我在《疯狂收纳大师》第' + levelNum + '关拿了' + score + '分，来挑战我！');
  }

  function hit(p, x, y, w, h) {
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
  }

  // ---------- 粒子 / 浮字 ----------
  function spawnParticles(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 80 + Math.random() * 160;
      particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.6 + Math.random() * 0.4, max: 1, color: color,
        size: 4 + Math.random() * 6
      });
    }
  }

  // ---------- 更新 ----------
  function update(dt) {
    time += dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 30);

    // 动画
    for (var i = anims.length - 1; i >= 0; i--) {
      var a = anims[i]; a.t += dt;
      if (a.t >= a.dur) {
        if (a.type === 'tobox') spawnParticles(a.x1, a.y1, a.color, 12);
        anims.splice(i, 1);
      }
    }
    // 粒子
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 420 * dt; p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    // 浮字
    for (var i = floatTexts.length - 1; i >= 0; i--) {
      var f = floatTexts[i]; f.life -= dt; f.y -= 32 * dt;
      if (f.life <= 0) floatTexts.splice(i, 1);
    }
    // 物品出场动画
    sceneItems.forEach(function (it) {
      if (it.appear > 0) { it.appear -= dt; }
      else if (it.scale < 1) { it.scale = Math.min(1, it.scale + dt * 4); }
    });
    // 箱体弹跳
    boxes.forEach(function (b) { if (b.pop > 0) b.pop = Math.max(0, b.pop - dt * 3); });
  }

  // ---------- 渲染 ----------
  function render() {
    var ctx = PF.ctx;
    PF.beginFrame();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    drawBackground(ctx);
    if (state === STATE.MENU) drawMenu(ctx);
    else {
      drawHeader(ctx);
      drawScene(ctx);
      drawBoxes(ctx);
      drawTools(ctx);
      drawSlots(ctx);
      if (state === STATE.PAUSE) drawPause(ctx);
      if (state === STATE.WIN || state === STATE.LOSE) drawResult(ctx);
    }

    // 动画层（仅游戏中绘制，避免弹窗被残影遮挡）
    if (state === STATE.PLAYING || state === STATE.DAILY) {
      drawAnims(ctx);
      drawParticles(ctx);
      drawFloatTexts(ctx);
    } else {
      anims = []; particles = []; floatTexts = [];
    }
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
    ctx.font = (weight || '') + ' ' + size + 'px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = color || '#fff';
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  function drawBackground(ctx) {
    var g = ctx.createLinearGradient(0, 0, 0, DESIGN.H);
    g.addColorStop(0, '#2b2350');
    g.addColorStop(0.5, '#1b1740');
    g.addColorStop(1, '#0f0d24');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    // 装饰光斑
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#7c6cff';
    ctx.beginPath(); ctx.arc(120, 200, 160, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff6ba9';
    ctx.beginPath(); ctx.arc(650, 500, 140, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawHeader(ctx) {
    // 关卡
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    rr(ctx, 24, 30, 200, 66, 20); ctx.fill();
    text(ctx, '第 ' + levelNum + ' 关', 44, 63, 34, '#fff', 'left', 'bold');

    // 分数
    text(ctx, '分数', DESIGN.W/2, 42, 22, 'rgba(255,255,255,0.6)', 'center');
    text(ctx, String(score), DESIGN.W/2, 76, 40, '#ffd54f', 'center', 'bold');

    // 金币
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    rr(ctx, DESIGN.W - 240, 30, 160, 66, 20); ctx.fill();
    text(ctx, '🪙', DESIGN.W - 220, 63, 30, '#fff', 'left');
    text(ctx, String(coins), DESIGN.W - 90, 63, 30, '#ffd54f', 'center', 'bold');

    // 暂停
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    rr(ctx, DESIGN.W - 70, 40, 46, 46, 14); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(DESIGN.W - 57, 52, 6, 22);
    ctx.fillRect(DESIGN.W - 43, 52, 6, 22);

    // 连击提示
    if (combo > 1) {
      ctx.save();
      ctx.shadowColor = '#ff9800'; ctx.shadowBlur = 20;
      text(ctx, combo + ' 连击!', DESIGN.W/2, 128, 26, '#ffb300', 'center', 'bold');
      ctx.restore();
    }
  }

  function drawTools(ctx) {
    for (var i = 0; i < tools.length; i++) {
      var t = tools[i];
      var tx = 60 + i * 110;
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      rr(ctx, tx, tools[i].y, 96, 60, 16); ctx.fill();
      text(ctx, tools[i].icon, tx + 26, tools[i].y + 30, 30, '#fff', 'center');
      text(ctx, tools[i].label, tx + 62, tools[i].y + 30, 22, '#fff', 'center');
      if (tools[i].id === 'undo' && tools[i].left != null) {
        text(ctx, String(tools[i].left), tx + 88, tools[i].y + 12, 16, '#ffd54f', 'center', 'bold');
      }
    }
    // 提示
    text(ctx, '点物品→进暂存槽→同类3个自动收纳', DESIGN.W - 40, 900, 16, 'rgba(255,255,255,0.45)', 'right');
  }

  function drawSlots(ctx) {
    for (var s = 0; s < slots.length; s++) {
      var x = slotX(s), y = LAYOUT.slotTop, z = LAYOUT.slotSize;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      rr(ctx, x, y, z, z, 16); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2; ctx.stroke();
      var it = slots[s];
      if (it) {
        ctx.save();
        if (selected === s) { ctx.shadowColor = '#ffd54f'; ctx.shadowBlur = 20; }
        ctx.font = z * 0.58 + 'px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(it.emoji, x + z/2, y + z/2);
        ctx.restore();
        // 品类色点
        ctx.fillStyle = it.color;
        ctx.beginPath(); ctx.arc(x + z - 16, y + 16, 7, 0, Math.PI*2); ctx.fill();
      }
    }
  }

  function drawScene(ctx) {
    // 场景底板
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    rr(ctx, 24, LAYOUT.sceneTop, DESIGN.W - 48, LAYOUT.sceneBottom - LAYOUT.sceneTop, 24); ctx.fill();
    // 物品（按 layer 顺序）
    var sorted = sceneItems.slice().sort(function (a, b) { return a.layer - b.layer; });
    sorted.forEach(function (it) {
      if (!it.alive || it.appear > 0) return;
      var cov = isCovered(sceneItems.indexOf(it));
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.rotate(it.rot);
      ctx.scale(it.scale, it.scale);
      // 阴影
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
      // 圆形底
      ctx.fillStyle = cov ? 'rgba(90,90,110,0.9)' : it.color;
      ctx.beginPath(); ctx.arc(0, 0, it.r, 0, Math.PI*2); ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      // 高光
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(-it.r*0.3, -it.r*0.3, it.r*0.3, 0, Math.PI*2); ctx.fill();
      // emoji
      ctx.globalAlpha = cov ? 0.5 : 1;
      ctx.font = (it.r * 1.05) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(it.emoji, 0, 2);
      ctx.restore();
    });
  }

  function drawBoxes(ctx) {
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      var cat = CFG.CATEGORIES[b.catIndex];
      var x = boxX(i), y = LAYOUT.boxTop, w = boxW(), h = LAYOUT.boxH;
      var pop = 1 + b.pop * 0.12;
      ctx.save();
      ctx.translate(x + w/2, y + h/2); ctx.scale(pop, pop); ctx.translate(-(x+w/2), -(y+h/2));
      ctx.fillStyle = b.done ? cat.color : 'rgba(255,255,255,0.08)';
      rr(ctx, x, y, w, h, 16); ctx.fill();
      ctx.strokeStyle = cat.color; ctx.lineWidth = b.done ? 4 : 2; ctx.stroke();
      text(ctx, cat.emoji, x + w/2, y + 34, 34, '#fff', 'center');
      text(ctx, cat.name, x + w/2, y + 74, 20, b.done ? '#fff' : 'rgba(255,255,255,0.75)', 'center');
      text(ctx, b.done ? '✓' : b.count + '/6', x + w - 30, y + 22, 18, '#ffd54f', 'center', 'bold');
      ctx.restore();
    }
  }

  function drawAnims(ctx) {
    anims.forEach(function (a) {
      var p = a.t / a.dur;
      if (a.type === 'fly') {
        var e = 1 - Math.pow(1 - p, 3);
        var x = a.x0 + (a.x1 - a.x0) * e;
        var y = a.y0 + (a.y1 - a.y0) * e - Math.sin(p * Math.PI) * 80;
        ctx.font = '52px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(a.emoji, x, y);
      } else if (a.type === 'vanish') {
        ctx.globalAlpha = 1 - p;
        ctx.font = (52 + p * 30) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(a.emoji, a.x, a.y - p * 40);
        ctx.globalAlpha = 1;
      } else if (a.type === 'tobox') {
        var e2 = 1 - Math.pow(1 - p, 2);
        var xx = a.x0 + (a.x1 - a.x0) * e2;
        var yy = a.y0 + (a.y1 - a.y0) * e2;
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = a.color;
        ctx.beginPath(); ctx.arc(xx, yy, 22, 0, Math.PI*2); ctx.fill();
        ctx.globalAlpha = 1;
      }
    });
  }

  function drawParticles(ctx) {
    particles.forEach(function (p) {
      ctx.globalAlpha = p.life / p.max;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI*2); ctx.fill();
      ctx.globalAlpha = 1;
    });
  }

  function drawFloatTexts(ctx) {
    floatTexts.forEach(function (f) {
      ctx.globalAlpha = Math.min(1, f.life / (f.max * 0.5));
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 8;
      text(ctx, f.text, f.x, f.y, f.big ? 44 : 30, f.color, 'center', 'bold');
      ctx.restore();
      ctx.globalAlpha = 1;
    });
  }

  function panel(ctx, y, h) {
    ctx.fillStyle = 'rgba(20,18,40,0.92)';
    rr(ctx, 60, y, DESIGN.W - 120, h, 28); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 2; ctx.stroke();
  }

  function drawMenu(ctx) {
    // 标题
    ctx.save();
    ctx.shadowColor = '#ff6ba9'; ctx.shadowBlur = 30;
    text(ctx, '疯狂收纳大师', DESIGN.W/2, 230, 72, '#fff', 'center', 'bold');
    ctx.restore();
    text(ctx, '分类整理 · 烧脑解压 · 停不下来', DESIGN.W/2, 300, 26, 'rgba(255,255,255,0.7)', 'center');

    // 装饰 emoji
    var deco = ['🥕','🍎','🥩','🥤','🦐','🍪'];
    deco.forEach(function (e, i) {
      ctx.font = '56px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(e, 110 + (i % 3) * 265, 400 + Math.floor(i / 3) * 90 + Math.sin(time * 2 + i) * 8);
    });

    // 开始按钮
    ctx.fillStyle = '#ff5252';
    rr(ctx, DESIGN.W/2 - 210, 720, 420, 100, 50); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    rr(ctx, DESIGN.W/2 - 210, 720, 420, 50, 50); ctx.fill();
    text(ctx, Progress.maxLevel > 1 ? '继续挑战 · 第' + Progress.maxLevel + '关' : '开始游戏', DESIGN.W/2, 770, 40, '#fff', 'center', 'bold');

    // 每日挑战
    ctx.fillStyle = '#7c6cff';
    rr(ctx, DESIGN.W/2 - 210, 850, 420, 90, 45); ctx.fill();
    text(ctx, '📅 每日挑战', DESIGN.W/2, 895, 34, '#fff', 'center', 'bold');

    // 信息
    text(ctx, '最高分 ' + (Progress.bestScore || 0) + '   ·   最高关卡 ' + (Progress.maxLevel || 1), DESIGN.W/2, 990, 24, 'rgba(255,255,255,0.6)', 'center');
    text(ctx, '点顶层物品 → 放入暂存槽 → 同类 3 个自动收纳', DESIGN.W/2, 1050, 22, 'rgba(255,255,255,0.5)', 'center');
    text(ctx, '暂存槽满了就失败哦！', DESIGN.W/2, 1090, 22, '#ffab91', 'center');
  }

  function drawPause(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    panel(ctx, 580, 380);
    text(ctx, '暂停', DESIGN.W/2, 660, 48, '#fff', 'center', 'bold');
    ctx.fillStyle = '#4CAF50'; rr(ctx, DESIGN.W/2 - 180, 700, 360, 90, 24); ctx.fill();
    text(ctx, '继续游戏', DESIGN.W/2, 745, 34, '#fff', 'center', 'bold');
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; rr(ctx, DESIGN.W/2 - 180, 810, 360, 90, 24); ctx.fill();
    text(ctx, '返回主菜单', DESIGN.W/2, 855, 32, '#fff', 'center');
  }

  function drawResult(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    panel(ctx, 420, 800);
    var win = state === STATE.WIN;
    text(ctx, win ? '🎉 过关啦！' : '😵 暂存槽满了', DESIGN.W/2, 510, 52, win ? '#ffd54f' : '#ff8a80', 'center', 'bold');
    text(ctx, '第 ' + levelNum + ' 关', DESIGN.W/2, 580, 30, '#fff', 'center');
    text(ctx, '本局得分  ' + score, DESIGN.W/2, 650, 40, '#fff', 'center', 'bold');
    text(ctx, '最高连击  ' + maxCombo + '  🪙 金币 ' + coins, DESIGN.W/2, 710, 26, 'rgba(255,255,255,0.7)', 'center');

    if (win) {
      ctx.fillStyle = '#ff5252'; rr(ctx, DESIGN.W/2 - 210, 940, 420, 96, 48); ctx.fill();
      text(ctx, '下一关 →', DESIGN.W/2, 988, 40, '#fff', 'center', 'bold');
      ctx.fillStyle = '#7c6cff'; rr(ctx, DESIGN.W/2 - 210, 1060, 420, 80, 40); ctx.fill();
      text(ctx, '📤 分享战绩', DESIGN.W/2, 1100, 32, '#fff', 'center', 'bold');
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; rr(ctx, DESIGN.W/2 - 210, 1170, 420, 70, 35); ctx.fill();
      text(ctx, '返回主菜单', DESIGN.W/2, 1205, 28, '#fff', 'center');
    } else {
      ctx.fillStyle = '#ff9800'; rr(ctx, DESIGN.W/2 - 210, 940, 420, 96, 48); ctx.fill();
      text(ctx, '📺 看广告复活', DESIGN.W/2, 988, 36, '#fff', 'center', 'bold');
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; rr(ctx, DESIGN.W/2 - 210, 1060, 420, 80, 40); ctx.fill();
      text(ctx, '重新挑战', DESIGN.W/2, 1100, 32, '#fff', 'center');
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; rr(ctx, DESIGN.W/2 - 210, 1170, 420, 70, 35); ctx.fill();
      text(ctx, '返回主菜单', DESIGN.W/2, 1205, 28, '#fff', 'center');
    }
  }

  // ---------- 启动 ----------
  function start() {
    loadProgress();
    PF.init();
    PF.onTouch(handleInput);
    PF.loop(function (dt) { update(dt); render(); });
  }

  global.Game = { start: start, STATE: STATE, get state() { return state; } };
})(typeof wx !== 'undefined' ? globalThis : window);
