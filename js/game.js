/**
 * game.js — Room Sort 核心玩法 v3
 * v3 新增：每10关换主题美术（6种风格）、章节玩法变体（冰冻/限时/幽灵/疯狂仓库）、
 *         每日签到、连胜、图鉴成就、菜单与每日挑战、提示道具、音效升级
 * 原则：开场即玩、万物会动、反馈炸裂、一眼想点
 */
(function (global) {
  'use strict';

  var CFG = global.GameConfig;
  var PF = global.Platform;
  var DESIGN = CFG.DESIGN;

  var STATE = { PLAY: 0, WIN: 1, LOSE: 2, MENU: 3, SIGN: 4, NOTICE: 5, PRIVACY: 6 };
  // NOTICE：首次启动合规告知（健康游戏忠告 + 适龄提示 + 隐私摘要）
  // PRIVACY：菜单内可再次查看的完整隐私政策
  var state = STATE.PLAY;
  var menuPage = 0; // 菜单：0 主菜单 1 图鉴成就
  var mode = 'level'; // 'level' | 'daily'

  var level = null;
  var theme = CFG.THEMES[0];
  var sceneItems = [];
  var slots = [];
  var boxes = [];
  var score = 0, coins = 0, combo = 0, maxCombo = 0;
  var levelNum = 1;
  var anims = [], particles = [], floatTexts = [], confetti = [];
  var time = 0, shake = 0, pulse = 0;
  var levelStartTime = 0, winTime = 0;
  var Progress = null;
  var titleT = 9;
  var handT = 9;
  var goal = null;
  var stars = 0;
  var tools = { undo: 3 };
  var streak = 0;
  var timeLeft = 0, lastTickSec = -1;
  var ghostT = 0, swapT = 0;
  var loseReason = '';
  var pendingSign = null; // { reward, day }
  var prevStateBeforePrivacy = STATE.MENU; // 打开隐私页前的状态，用于返回

  // ---------- 合规文案（提审要求：健康游戏忠告 / 适龄提示 / 隐私政策）----------
  var HEALTH_ADMONITION = '健康游戏忠告：抵制不良游戏，拒绝盗版游戏。注意自我保护，谨防受骗上当。适度游戏益脑，沉迷游戏伤身。合理安排时间，享受健康生活。';
  var AGE_RATING = '适龄提示：8+（本游戏为休闲益智类，适合 8 岁及以上玩家）';
  var PRIVACY_LINES = [
    '《疯狂收纳大师》隐私政策摘要',
    '1. 本游戏为单机休闲游戏，不收集、不上传任何个人信息。',
    '2. 游戏进度、金币、签到等数据仅保存在您的设备本地，不会上传服务器。',
    '3. 我们不申请任何系统权限（不含位置、通讯录、相册、麦克风等）。',
    '4. 游戏中可能出现激励视频广告，由微信广告平台提供；观看与否完全由您自主选择。',
    '5. 本游戏不含内购、充值与虚拟支付功能。',
    '6. 如您清除微信数据，本地进度将一并清除且无法恢复。',
    '如需完整政策或联系我们，请通过小游戏官方渠道反馈。'
  ];

  // v5：狂热时刻 / 整洁连击 / 特殊物品 / 前后对比 / 皮肤
  var fever = 0, feverT = 0, tidyChain = 0;
  var FEVER_DUR = 8;
  var beforeSnap = null, afterSnap = null;
  var skin = null;

  var LAYOUT = {
    sceneTop: 150, sceneBottom: 790,
    goalY: 815,
    boxTop: 945, boxH: 96,
    slotTop: 1110, slotSize: 104, slotGap: 8
  };

  // ---------- 日期工具 ----------
  function dateStr(d) { return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function todayStr() { return dateStr(new Date()); }
  function yesterdayStr() { var d = new Date(); d.setDate(d.getDate() - 1); return dateStr(d); }

  // ---------- 存档 ----------
  function loadProgress() {
    Progress = PF.getStorage('room_sort_progress', {
      maxLevel: 1, coins: 0, bestScore: 0, totalStars: 0,
      streak: 0, bestStreak: 0,
      lastSignDate: '', signStreak: 0, totalSignDays: 0,
      collectedCats: [],
      hints: 1, revives: 0,
      skinId: 'cream', skinsOwned: ['cream'],
      tasks: null, activity: {}
    });
    if (!Progress.collectedCats) Progress.collectedCats = [];
    if (!Progress.skinsOwned) Progress.skinsOwned = ['cream'];
    if (!Progress.skinId) Progress.skinId = 'cream';
    if (!Progress.activity) Progress.activity = {};
    if (typeof Progress.hints !== 'number') Progress.hints = 1;
    if (typeof Progress.revives !== 'number') Progress.revives = 0;
    coins = Progress.coins || 0;
    streak = Progress.streak || 0;
    applySkin();
    ensureTasks();
  }
  function saveProgress() {
    Progress.coins = coins;
    Progress.maxLevel = Math.max(Progress.maxLevel || 1, levelNum);
    Progress.bestScore = Math.max(Progress.bestScore || 0, score);
    PF.setStorage('room_sort_progress', Progress);
  }

  // ---------- 皮肤 ----------
  function applySkin() {
    skin = CFG.SKINS[0];
    for (var i = 0; i < CFG.SKINS.length; i++) {
      if (CFG.SKINS[i].id === Progress.skinId) skin = CFG.SKINS[i];
    }
  }

  // ---------- 每日任务 ----------
  function ensureTasks() {
    if (Progress.tasks && Progress.tasks.date === todayStr()) return;
    var seed = CFG.hashStr('tasks-' + todayStr());
    var pool = CFG.TASK_POOL;
    var start = seed % pool.length;
    var list = [];
    for (var i = 0; i < 3; i++) {
      var t = pool[(start + i) % pool.length];
      list.push({ id: t.id, text: t.text, target: t.target, reward: t.reward, prog: 0, claimed: false, notified: false });
    }
    Progress.tasks = { date: todayStr(), list: list };
    saveProgress();
  }

  function taskProg(id, n) {
    if (!Progress.tasks || n <= 0) return;
    ensureTasks();
    var list = Progress.tasks.list;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id !== id || list[i].claimed) continue;
      list[i].prog = Math.min(list[i].target, list[i].prog + n);
      if (list[i].prog >= list[i].target && !list[i].notified) {
        list[i].notified = true;
        floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.62, text: '📋 任务完成！去福利中心领奖', color: '#FB8C00', life: 1.4, max: 1.4, size: 34, bounce: true });
        PF.sounds.coin();
      }
    }
    saveProgress();
  }

  // ---------- 前后对比快照（爆款核心爽点：前乱后整） ----------
  function makeMiniCanvas(w, h) {
    if (PF.IS_WX) return wx.createCanvas();
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function captureBefore() {
    try {
      var c = makeMiniCanvas(280, 170);
      drawMiniRoom(c.getContext('2d'), 280, 170, sceneItems);
      beforeSnap = c;
    } catch (e) { beforeSnap = null; }
  }

  function captureAfter() {
    try {
      var c = makeMiniCanvas(280, 170);
      drawMiniRoom(c.getContext('2d'), 280, 170, null);
      afterSnap = c;
    } catch (e) { afterSnap = null; }
  }

  function drawMiniRoom(g, w, h, items) {
    var sx = w / DESIGN.W, sy = h / DESIGN.H;
    var grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, theme.bg1); grd.addColorStop(1, theme.bg2);
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    var px = 20 * sx, py = LAYOUT.sceneTop * sy, pw = (DESIGN.W - 40) * sx, ph = (LAYOUT.sceneBottom - LAYOUT.sceneTop) * sy;
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(px, py, pw, ph);
    if (items) {
      var sorted = items.slice().sort(function (a, b) { return a.layer - b.layer; });
      sorted.forEach(function (it) {
        if (!it.alive) return;
        var x = it.x * sx, y = it.y * sy, r = it.r * sx;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
        g.fillStyle = '#fff'; g.fill();
        g.lineWidth = Math.max(2, 7 * sx);
        g.strokeStyle = it.special ? it.color : colorOf(it);
        g.beginPath(); g.arc(x, y, Math.max(2, r - 2), 0, Math.PI * 2); g.stroke();
        g.font = (r * 1.05) + 'px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(it.emoji, x, y + 1);
      });
    } else {
      var cats = CFG.CATEGORIES;
      for (var i = 0; i < 3; i++) {
        var bx = px + pw * 0.10 + i * pw * 0.29, by = py + ph * 0.28, bw = pw * 0.24, bh = ph * 0.42;
        g.fillStyle = cats[i].color;
        g.fillRect(bx, by, bw, bh);
        g.font = (bh * 0.52) + 'px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(cats[i].emoji, bx + bw / 2, by + bh / 2);
      }
      g.font = (ph * 0.16) + 'px sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = theme.ink;
      g.fillText('✨ 整洁如新 ✨', px + pw / 2, py + ph * 0.84);
    }
  }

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

  // ---------- 每关随机目标 ----------
  var GOALS = [
    { id: 'combo3', text: '达成 3 次连击' },
    { id: 'fast',   text: '60 秒内完成' },
    { id: 'nolose', text: '不用道具通关' }
  ];

  // ---------- 关卡 ----------
  function startLevel(num) {
    mode = 'level';
    levelNum = num;
    level = CFG.makeLevel(num);
    theme = level.theme;
    buildScene();
    applyVariant();
    slots = new Array(level.slots).fill(null);
    boxes = [];
    for (var i = 0; i < level.catCount; i++) boxes.push({ catIndex: i, count: 0, done: false, pop: 0, jelly: 0 });
    combo = 0; maxCombo = 0;
    score = 0;
    state = STATE.PLAY;
    menuPage = 0;
    anims = []; particles = []; floatTexts = []; confetti = [];
    levelStartTime = time;
    titleT = 0;
    handT = (num <= 2) ? 0 : 9;
    goal = (num <= 2) ? null : GOALS[(num - 1) % GOALS.length];
    tools.undo = 3;
    timeLeft = level.timeLimit || 0;
    lastTickSec = -1;
    ghostT = 0; swapT = 0;
    loseReason = '';
    fever = 0; feverT = 0; tidyChain = 0;
    afterSnap = null;
    addSpecials();
    captureBefore();
    recordActivity();
  }

  function startDaily() {
    mode = 'daily';
    level = CFG.makeDailyLevel(todayStr());
    theme = level.theme;
    buildScene();
    slots = new Array(level.slots).fill(null);
    boxes = [];
    for (var i = 0; i < level.catCount; i++) boxes.push({ catIndex: i, count: 0, done: false, pop: 0, jelly: 0 });
    combo = 0; maxCombo = 0;
    score = 0;
    state = STATE.PLAY;
    anims = []; particles = []; floatTexts = []; confetti = [];
    levelStartTime = time;
    titleT = 0; handT = 9;
    goal = { id: 'daily', text: '完成每日挑战赢金币' };
    tools.undo = 3;
    timeLeft = 0; ghostT = 0; swapT = 0; loseReason = '';
    fever = 0; feverT = 0; tidyChain = 0;
    afterSnap = null;
    captureBefore();
    recordActivity();
  }

  // 每日活跃统计（图鉴页 7 天条形图）
  function recordActivity() {
    var td = todayStr();
    Progress.activity[td] = (Progress.activity[td] || 0) + 1;
    saveProgress();
  }

  // 特殊物品：🎁 炸弹 / 🧲 磁铁（惊喜爽点，不参与品类计数，不影响可解性）
  function addSpecials() {
    if (mode !== 'level' || levelNum < 3) return;
    var pool = sceneItems.filter(function (it) { return it.alive && it.ice === 0 && !it.flipBack && !it.locked; });
    if (!pool.length) return;
    if (levelNum >= 3) {
      var b = pool[Math.floor(Math.random() * pool.length)];
      b.special = 'bomb'; b.catId = 'special'; b.emoji = '🎁'; b.color = '#FFB300';
    }
    if (levelNum >= 6 && pool.length > 1) {
      var m = pool[Math.floor(Math.random() * pool.length)];
      if (m.special) m = pool[(pool.indexOf(m) + 1) % pool.length];
      if (!m.special) { m.special = 'magnet'; m.catId = 'special'; m.emoji = '🧲'; m.color = '#7C4DFF'; }
    }
  }

  // 变体初始化：冰封/背面/上锁物品
  function applyVariant() {
    var pickable = sceneItems.slice();
    CFG.shuffle(pickable);
    var k = 0;
    if (level.variant.id === 'ice' && level.iceCount > 0) {
      for (var i = 0; i < Math.min(level.iceCount, pickable.length); i++) {
        pickable[k++].ice = 2;
      }
    }
    if (level.variant.id === 'flip' && level.flipCount > 0) {
      for (var j = 0; j < Math.min(level.flipCount, pickable.length - k); j++) {
        pickable[k++].flipBack = 1;
      }
    }
    if (level.variant.id === 'lock' && level.lockCount > 0) {
      for (var m = 0; m < Math.min(level.lockCount, pickable.length - k); m++) {
        pickable[k++].locked = 1;
      }
    }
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
        squish: 0, ice: 0, glow: 0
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

  // ---------- 签到 ----------
  function checkSignin() {
    if (Progress.lastSignDate !== todayStr()) {
      var prev = Progress.lastSignDate;
      var newStreak = (prev === yesterdayStr()) ? (Progress.signStreak || 0) + 1 : 1;
      var rewards = [20, 30, 40, 50, 60, 80, 100];
      var reward = rewards[Math.min(newStreak - 1, 6)];
      if (newStreak >= 7) reward += 60;
      pendingSign = { reward: reward, day: newStreak };
      state = STATE.SIGN;
      return;
    }
    startLevel(Progress.maxLevel || 1);
  }

  function claimSign() {
    coins += pendingSign.reward;
    Progress.lastSignDate = todayStr();
    Progress.signStreak = pendingSign.day;
    Progress.totalSignDays = (Progress.totalSignDays || 0) + 1;
    saveProgress();
    PF.sounds.coin();
    spawnBurst(DESIGN.W / 2, 620, theme.accents[0], 24);
    floatTexts.push({ x: DESIGN.W / 2, y: 560, text: '+' + pendingSign.reward + ' 🪙', color: '#3D3A4B', life: 1.0, max: 1.0, size: 44, bounce: true });
    pendingSign = null;
    startLevel(Progress.maxLevel || 1);
  }

  // ---------- 交互 ----------
  // phase: 'start' 点击按下 / 'end' 抬起 / 'move' 移动。
  // 只响应按下，避免 pointerup 重复触发（点击菜单按钮后同位置误触下一层）。
  function handleInput(p, phase) {
    if (phase === 'end' || phase === 'move') return;
    if (state === STATE.NOTICE) {
      // 首次合规告知：点任意处确认（按钮区域高亮引导）
      if (hit(p, DESIGN.W / 2 - 220, 1010, 440, 96)) {
        PF.setStorage('room_sort_notice_ok', true);
        PF.sounds.pick();
        checkSignin(); // 同意后再走签到流程（签到会设置 state）
        if (state === STATE.NOTICE || state === undefined) state = STATE.PLAY;
      }
      return;
    }
    if (state === STATE.PRIVACY) {
      // 隐私政策页：点返回按钮回到上一状态
      if (hit(p, DESIGN.W / 2 - 200, 1150, 400, 72)) {
        state = prevStateBeforePrivacy;
        PF.sounds.pick();
      }
      return;
    }
    if (state === STATE.SIGN) {
      if (hit(p, DESIGN.W / 2 - 200, 850, 400, 92)) claimSign();
      return;
    }
    if (state === STATE.MENU) { menuClick(p); return; }
    if (state === STATE.WIN || state === STATE.LOSE) { resultClick(p); return; }

    // 暂停按钮
    if (hit(p, DESIGN.W - 66, 34, 46, 46)) { state = STATE.MENU; menuPage = 0; PF.sounds.pick(); return; }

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
          floatTexts.push({ x: it.x, y: it.y - it.r - 8, text: '被压住啦', color: theme.accents[0], life: 0.7, max: 0.7, size: 26 });
        } else if (it.locked) {
          it.locked = 0; it.squish = 1;
          PF.sounds.unlock(); PF.vibrate(false);
          spawnBurst(it.x, it.y, theme.accents[2], 10);
          floatTexts.push({ x: it.x, y: it.y - it.r - 8, text: '🔓 已解锁！', color: theme.accents[2], life: 0.7, max: 0.7, size: 26 });
        } else if (it.flipBack) {
          it.flipBack = 0; it.squish = 1;
          PF.sounds.flip(); PF.vibrate(false);
          floatTexts.push({ x: it.x, y: it.y - it.r - 8, text: '翻开了！', color: theme.sub, life: 0.6, max: 0.6, size: 24 });
        } else if (it.ice > 0) {
          it.ice--; it.squish = 1;
          PF.sounds.ice(); PF.vibrate(false);
          spawnBurst(it.x, it.y, '#BDE3FF', 10);
          if (it.ice > 0) floatTexts.push({ x: it.x, y: it.y - it.r - 8, text: '再点一下！', color: '#4FC3F7', life: 0.7, max: 0.7, size: 24 });
        } else if (it.special === 'bomb') {
          triggerBomb(it);
        } else if (it.special === 'magnet') {
          triggerMagnet(it);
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
    if (it.color) return it.color;
    for (var i = 0; i < CFG.CATEGORIES.length; i++) {
      if (CFG.CATEGORIES[i].id === it.catId) return CFG.CATEGORIES[i].color;
    }
    return theme.accents[0];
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
      scale: 0.4, appear: 0, rot: 0, phase: Math.random() * 6.28, squish: 0.6, ice: 0, glow: 0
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
    if (full) setTimeout(function () { if (state === STATE.PLAY) loseGame('full'); }, 350);
    maybeRescue();
  }

  // 软锁兜底：场上已清空、槽里剩的物品凑不齐任何三元组 → 自动判胜（特殊道具收尾补偿）
  var rescueArmed = false;
  function maybeRescue() {
    if (state !== STATE.PLAY) { rescueArmed = false; return; }
    if (!boardEmpty() || !slotsStuck()) { rescueArmed = false; return; }
    if (rescueArmed) return;
    rescueArmed = true;
    setTimeout(function () {
      if (state !== STATE.PLAY || !boardEmpty() || !slotsStuck()) { rescueArmed = false; return; }
      floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.38, text: '✨ 特殊道具帮你收尾！', color: '#FFB300', life: 1.2, max: 1.2, size: 44, bounce: true });
      slots.forEach(function (s, i) { if (s) { anims.push({ type: 'tobox', t: i * 0.05, dur: 0.42, x0: slotX(i) + LAYOUT.slotSize / 2, y0: LAYOUT.slotTop + LAYOUT.slotSize / 2, x1: DESIGN.W / 2, y1: LAYOUT.boxTop + LAYOUT.boxH / 2, color: s.color, emoji: s.emoji }); slots[i] = null; } });
      setTimeout(function () { if (state === STATE.PLAY) winGame(); rescueArmed = false; }, 520);
    }, 400);
  }

  // 场上是否已无非特殊物品
  function boardEmpty() {
    for (var i = 0; i < sceneItems.length; i++) {
      if (sceneItems[i].alive && !sceneItems[i].special) return false;
    }
    return true;
  }

  // 槽内物品是否已凑不齐任何三元组（每类 < 3 且至少有 1 个）
  function slotsStuck() {
    var cnt = {}, any = false;
    slots.forEach(function (s) { if (s) { cnt[s.catId] = (cnt[s.catId] || 0) + 1; any = true; } });
    if (!any) return false;
    for (var c in cnt) if (cnt[c] >= 3) return false;
    return true;
  }

  function clearGroup(idxs, box) {
    var col = theme.accents[0];
    idxs.forEach(function (s) {
      col = slots[s].color;
      anims.push({ type: 'vanish', t: 0, dur: 0.32, x: slotX(s) + LAYOUT.slotSize/2, y: LAYOUT.slotTop + LAYOUT.slotSize/2, emoji: slots[s].emoji, color: slots[s].color });
      slots[s] = null;
    });
    combo++; maxCombo = Math.max(maxCombo, combo);
    if (combo >= 4) taskProg('combo4', 1);

    // 狂热能量：消除积攒，满槽触发 8 秒双倍分
    fever = Math.min(1, fever + 0.13 + Math.min(combo, 5) * 0.02);
    if (fever >= 1 && feverT <= 0) {
      feverT = FEVER_DUR;
      floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.3, text: '🔥 狂热时刻 x2！', color: '#FF5722', life: 1.2, max: 1.2, size: 60, bounce: true });
      PF.sounds.win(); PF.vibrate(true);
      taskProg('fever1', 1);
    }

    var mul = (level.variant.scoreMul || 1) * (feverT > 0 ? 2 : 1);
    var gain = 30 * combo * mul;
    score += gain; coins += 2;

    // 整洁连击：清完后槽内 ≤3 个 → 倍率成长（借鉴 Tile Trio tidy combo）
    var occ = 0;
    slots.forEach(function (s) { if (s) occ++; });
    if (occ <= 3) {
      tidyChain++;
      var tb = 15 * tidyChain;
      score += tb;
      floatTexts.push({ x: DESIGN.W / 2, y: LAYOUT.slotTop - 94, text: '✨ 整洁连击 x' + tidyChain + '  +' + tb, color: '#26C6DA', life: 0.9, max: 0.9, size: 28 });
    } else {
      tidyChain = 0;
    }

    if (box) {
      box.count += 3; box.pop = 1; box.jelly = 1;
      if (box.count >= 6) {
        box.done = true;
        collectCat(CFG.CATEGORIES[box.catIndex].id);
      }
      anims.push({ type: 'tobox', t: 0, dur: 0.42, x0: DESIGN.W/2, y0: LAYOUT.slotTop, x1: boxX(box.catIndex) + boxW()/2, y1: LAYOUT.boxTop + LAYOUT.boxH/2, color: col, emoji: CFG.CATEGORIES[box.catIndex].emoji });
    }

    floatTexts.push({ x: DESIGN.W/2, y: LAYOUT.slotTop - 46, text: '+' + gain, color: theme.ink, life: 0.9, max: 0.9, size: 40 });
    if (combo >= 2) {
      pulse = 1;
      var ctext = ['', '', '连击 x2', '连击 x3', '超神 x4', '爆炸 x5'];
      floatTexts.push({ x: DESIGN.W/2, y: DESIGN.H * 0.42, text: ctext[Math.min(combo, 5)], color: comboColor(combo), life: 1.0, max: 1.0, size: 76, bounce: true });
    }
    spawnBurst(DESIGN.W/2, LAYOUT.slotTop, col, 18);
    PF.sounds[combo > 1 ? 'combo' : 'match'](combo);
    PF.vibrate(false);
    saveProgress();

    setTimeout(function () {
      checkMatches();
      var remain = 0, inSlots = 0;
      sceneItems.forEach(function (i) { if (i.alive && !i.special) remain++; });
      slots.forEach(function (s) { if (s) inSlots++; });
      if (remain === 0 && inSlots === 0) winGame();
    }, 320);
  }

  function collectCat(catId) {
    if (Progress.collectedCats.indexOf(catId) < 0) {
      Progress.collectedCats.push(catId);
      saveProgress();
      floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.34, text: '🎉 新收藏！', color: theme.accents[3] || '#A78BFA', life: 1.0, max: 1.0, size: 40, bounce: true });
      PF.sounds.coin();
    }
  }

  function comboColor(c) {
    return ['#FF6B6B', '#4ECDC4', '#FFD93D', '#FF8E53', '#A78BFA', '#FF6B9D'][Math.min(c, 5)];
  }

  function winGame() {
    state = STATE.WIN;
    winTime = time;
    feverT = 0; fever = 0;
    captureAfter();
    taskProg('win2', 1);
    if (mode === 'daily') taskProg('daily1', 1);
    var secs = Math.floor(time - levelStartTime);
    stars = 1;
    if (maxCombo >= 2 || secs < 75) stars = 2;
    if (maxCombo >= 3 || secs < 50) stars = 3;

    // 连胜：通关即 +1，奖励金币
    streak++;
    Progress.streak = streak;
    Progress.bestStreak = Math.max(Progress.bestStreak || 0, streak);
    var streakBonus = streak >= 3 ? Math.min(streak * 5, 40) : 0;
    coins += streakBonus;

    var bonus = 100 + levelNum * 20 + stars * 50;
    score += bonus;
    var coinGain = (10 + stars * 5) * (level.isBoss ? 3 : 1);
    coins += coinGain;
    if (level.isBoss) {
      floatTexts.push({ x: DESIGN.W / 2, y: 730, text: '👑 BOSS 通关 · 金币x3！', color: '#FFB300', life: 1.2, max: 1.2, size: 34, bounce: true });
    }
    Progress.totalStars = (Progress.totalStars || 0) + stars;
    Progress.streak = streak;
    saveProgress();
    PF.sounds.win();
    winStreakBonus = streakBonus;
    for (var i = 0; i < 60; i++) {
      confetti.push({
        x: Math.random() * DESIGN.W, y: -20 - Math.random() * 200,
        vx: (Math.random() - 0.5) * 60, vy: 120 + Math.random() * 160,
        color: theme.accents[i % 5],
        size: 8 + Math.random() * 8, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 8,
        life: 3.5
      });
    }
  }
  var winStreakBonus = 0;

  function loseGame(reason) {
    state = STATE.LOSE;
    loseReason = reason || 'full';
    streak = 0;
    Progress.streak = 0;
    saveProgress();
    PF.sounds.lose(); PF.vibrate(true);
  }

  // ---------- 幽灵搬家 ----------
  function ghostSwap() {
    var alive = [];
    sceneItems.forEach(function (it) { if (it.alive && it.appear <= 0) alive.push(it); });
    if (alive.length < 2) return;
    var a = alive[Math.floor(Math.random() * alive.length)];
    var b = alive[Math.floor(Math.random() * alive.length)];
    if (a === b) return;
    var tx = a.x, ty = a.y, tl = a.layer;
    a.x = b.x; a.y = b.y; a.layer = b.layer;
    b.x = tx; b.y = ty; b.layer = tl;
    a.squish = 1; b.squish = 1;
    floatTexts.push({ x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 60, text: '👻 搬家！', color: '#9AA6D0', life: 0.9, max: 0.9, size: 30 });
    PF.sounds.ghost();
  }

  // ---------- 洗牌风暴：全场大洗牌 ----------
  function bigSwap() {
    var alive = [];
    sceneItems.forEach(function (it) { if (it.alive && it.appear <= 0) alive.push(it); });
    if (alive.length < 2) return;
    CFG.shuffle(alive);
    var cols = Math.ceil(Math.sqrt(alive.length * 1.5));
    var areaW = DESIGN.W - 90;
    var areaH = LAYOUT.sceneBottom - LAYOUT.sceneTop - 30;
    alive.forEach(function (it, i) {
      it.x = 45 + (areaW / cols) * (i % cols + 0.5) + (Math.random() - 0.5) * 30;
      it.y = LAYOUT.sceneTop + 15 + (areaH / Math.ceil(alive.length / cols)) * (Math.floor(i / cols) + 0.5) + (Math.random() - 0.5) * 30;
      it.layer = i;
      it.squish = 0.8;
    });
    floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.38, text: '🌪 大洗牌！', color: theme.accents[3], life: 1.0, max: 1.0, size: 56, bounce: true });
    PF.sounds.ghost();
    PF.vibrate(false);
  }

  // ---------- 特殊物品触发 ----------
  function triggerBomb(bomb) {
    bomb.alive = false; bomb.special = null;
    shake = 10; PF.vibrate(true);
    spawnBurst(bomb.x, bomb.y, '#FFB300', 30);
    PF.sounds.combo(3);
    var byCat = {};
    sceneItems.forEach(function (it) { if (it.alive && !it.special) (byCat[it.catId] = byCat[it.catId] || []).push(it); });
    // 关键：槽里已有的品类不能炸（否则槽内残留凑不齐 3 → 死局），保护"每品类 3 的倍数"不变量
    var slotCats = {};
    slots.forEach(function (s) { if (s) slotCats[s.catId] = 1; });
    var best = null;
    for (var c in byCat) {
      if (slotCats[c]) continue;
      if (!best || byCat[c].length > best.length) best = byCat[c];
    }
    if (best && best.length >= 3) {
      var three = best.slice(0, 3);
      var box = null;
      for (var b2 = 0; b2 < boxes.length; b2++) {
        if (CFG.CATEGORIES[boxes[b2].catIndex].id === three[0].catId) box = boxes[b2];
      }
      floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.4, text: '💥 炸飞一组！', color: '#FFB300', life: 1.0, max: 1.0, size: 56, bounce: true });
      three.forEach(function (it, k) {
        it.alive = false;
        anims.push({ type: 'vanish', t: k * 0.06, dur: 0.35, x: it.x, y: it.y, emoji: it.emoji, color: colorOf(it) });
        spawnBurst(it.x, it.y, colorOf(it), 10);
      });
      if (box) {
        box.count += 3; box.pop = 1; box.jelly = 1;
        if (box.count >= 6) { box.done = true; collectCat(CFG.CATEGORIES[box.catIndex].id); }
        anims.push({ type: 'tobox', t: 0, dur: 0.42, x0: bomb.x, y0: bomb.y, x1: boxX(box.catIndex) + boxW() / 2, y1: LAYOUT.boxTop + LAYOUT.boxH / 2, color: '#FFB300', emoji: '💥' });
      }
      score += 90;
      setTimeout(function () {
        checkMatches(); // 兜底软锁检测（含自动判胜）
        var remain = 0, inSlots = 0;
        sceneItems.forEach(function (i) { if (i.alive && !i.special) remain++; });
        slots.forEach(function (s) { if (s) inSlots++; });
        if (remain === 0 && inSlots === 0) winGame();
      }, 500);
    } else {
      coins += 10;
      floatTexts.push({ x: bomb.x, y: bomb.y - 40, text: '+10 🪙', color: '#FFB300', life: 0.9, max: 0.9, size: 30 });
      setTimeout(function () { checkMatches(); }, 450);
    }
  }

  function triggerMagnet(mag) {
    mag.alive = false; mag.special = null;
    PF.sounds.coin();
    spawnBurst(mag.x, mag.y, '#7C4DFF', 20);
    var slotCnt = {};
    slots.forEach(function (s) { if (s) slotCnt[s.catId] = (slotCnt[s.catId] || 0) + 1; });
    var done = false;
    for (var c in slotCnt) {
      if (slotCnt[c] !== 2) continue;
      for (var i = 0; i < sceneItems.length; i++) {
        var it = sceneItems[i];
        if (!it.alive || it.special || it.catId !== c) continue;
        var empty = -1;
        for (var s2 = 0; s2 < slots.length; s2++) if (!slots[s2]) { empty = s2; break; }
        if (empty < 0) break;
        it.alive = false;
        slots[empty] = { catId: it.catId, catIndex: it.catIndex, emoji: it.emoji, color: colorOf(it) };
        anims.push({ type: 'fly', t: 0, dur: 0.3, x0: it.x, y0: it.y, x1: slotX(empty) + LAYOUT.slotSize / 2, y1: LAYOUT.slotTop + LAYOUT.slotSize / 2, emoji: it.emoji, color: colorOf(it) });
        done = true;
        break;
      }
    }
    if (done) {
      score += 50;
      floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.4, text: '🧲 磁力收齐！+50', color: '#7C4DFF', life: 1.0, max: 1.0, size: 48, bounce: true });
      setTimeout(function () { checkMatches(); }, 350);
    } else {
      coins += 15;
      floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.4, text: '🧲 没有对子可吸 +15🪙', color: '#7C4DFF', life: 1.0, max: 1.0, size: 36, bounce: true });
    }
  }

  // ---------- 提示 ----------
  function findHint() {
    // 优先：槽里已有 2 个同类，场上还有 1 个
    var slotCnt = {};
    slots.forEach(function (s) { if (s) slotCnt[s.catId] = (slotCnt[s.catId] || 0) + 1; });
    for (var i = 0; i < sceneItems.length; i++) {
      var it = sceneItems[i];
      if (it.alive && it.appear <= 0 && it.ice === 0 && !it.flipBack && !it.locked && !it.special && !isCovered(i) && slotCnt[it.catId] >= 2) {
        return [it];
      }
    }
    // 次选：场上同品类 3 个都能点到
    var byCat = {};
    for (var j = 0; j < sceneItems.length; j++) {
      var t = sceneItems[j];
      if (t.alive && t.appear <= 0 && t.ice === 0 && !t.flipBack && !t.locked && !t.special && !isCovered(j)) {
        (byCat[t.catId] = byCat[t.catId] || []).push(t);
      }
    }
    for (var c in byCat) {
      if (byCat[c].length >= 3) return byCat[c].slice(0, 3);
    }
    return null;
  }

  // ---------- 道具栏 ----------
  var TOOL = { w: 108, h: 52, gap: 10 };
  function toolRect(i) {
    return { x: 24 + i * (TOOL.w + TOOL.gap), y: LAYOUT.goalY + 64, w: TOOL.w, h: TOOL.h };
  }

  function toolBarClick(p) {
    // 撤回（免费 3 次）
    var r0 = toolRect(0);
    if (hit(p, r0.x, r0.y, r0.w, r0.h)) {
      if (tools.undo <= 0) { PF.sounds.error(); return; }
      var last = -1;
      for (var s = slots.length - 1; s >= 0; s--) if (slots[s]) { last = s; break; }
      if (last >= 0) { returnSlot(last); tools.undo--; taskProg('usetool', 1); }
      return;
    }
    // 洗牌（广告）
    var r1 = toolRect(1);
    if (hit(p, r1.x, r1.y, r1.w, r1.h)) {
      showAd(function () {
        sceneItems.forEach(function (it) {
          if (it.alive) {
            it.x = 70 + Math.random() * (DESIGN.W - 140);
            it.y = LAYOUT.sceneTop + 40 + Math.random() * (LAYOUT.sceneBottom - LAYOUT.sceneTop - 90);
            it.squish = 0.6;
          }
        });
        taskProg('usetool', 1);
      }, 'shuffle');
      return;
    }
    // 提示：优先消耗提示券，没有再看广告
    var r2 = toolRect(2);
    if (hit(p, r2.x, r2.y, r2.w, r2.h)) {
      function doHint() {
        var t = findHint();
        if (t) {
          t.forEach(function (it) { it.glow = 3.0; });
          PF.sounds.coin();
        } else {
          floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.4, text: '暂无可提示的组合', color: theme.sub, life: 0.9, max: 0.9, size: 28 });
        }
      }
      if (Progress.hints > 0) {
        Progress.hints--; saveProgress();
        doHint(); taskProg('usetool', 1);
      } else {
        showAd(function () { doHint(); taskProg('usetool', 1); }, 'hint');
      }
      return;
    }
  }

  // ---------- 激励视频广告（合规：玩家主动触发 + 失败降级 + 频次保护）----------
  var rewardAd = null;         // 微信激励视频实例全局复用（官方建议单例）
  var adCloseHandler = null;   // 当前关闭回调，避免重复绑定
  var adSceneCount = {};       // 本会话各场景已播放计数

  function adConfigured() {
    var A = CFG.ADS || {};
    var id = A.rewardUnitId || '';
    return A.enabled !== false && PF.IS_WX && global.wx.createRewardedVideoAd &&
           id && id.indexOf('REPLACE') < 0;
  }

  function showAd(onReward, scene) {
    scene = scene || 'shuffle';
    var A = CFG.ADS || {};
    // 场景开关 / 频次保护 / 未配置真实广告位 → 直接发奖励，保证不卡关
    if (A.scenes && A.scenes[scene] === false) { onReward(); return; }
    var used = adSceneCount[scene] || 0;
    var cap = A.maxPerScenePerSession || 8;
    if (!adConfigured() || used >= cap) { onReward(); return; }

    try {
      if (!rewardAd) {
        rewardAd = wx.createRewardedVideoAd({ adUnitId: A.rewardUnitId });
      }
      // 每次重新绑定关闭回调（先解绑旧的，防止多次触发奖励）
      if (adCloseHandler) { rewardAd.offClose(adCloseHandler); adCloseHandler = null; }
      adCloseHandler = function (res) {
        // 合规：只有完整看完（isEnded）才发奖励；中途关闭不发
        if (res && res.isEnded) {
          adSceneCount[scene] = (adSceneCount[scene] || 0) + 1;
          onReward();
        } else {
          floatTexts.push({ x: DESIGN.W/2, y: DESIGN.H*0.42, text: '看完视频才能拿到奖励哦', color: theme.sub, life: 1.2, max: 1.2, size: 24 });
        }
        rewardAd.offClose(adCloseHandler); adCloseHandler = null;
      };
      rewardAd.onClose(adCloseHandler);
      // 先尝试展示，失败则加载后再展示；仍失败则降级发奖励，绝不卡住玩家
      rewardAd.show().catch(function () {
        return rewardAd.load().then(function () { return rewardAd.show(); });
      }).catch(function () {
        if (adCloseHandler) { rewardAd.offClose(adCloseHandler); adCloseHandler = null; }
        onReward();
      });
    } catch (e) {
      onReward();
    }
  }

  function revive() {
    function doRevive() {
      // 关键修复：复活不能删除槽内物品（会破坏"每品类总数≡0 mod3"不变量 → 后续必然死局）
      // 改为把 3 个物品退回场上（与撤回同路径），物品守恒，局面必然可解
      var cnt = 0;
      for (var s = 0; s < slots.length && cnt < 3; s++) {
        if (slots[s]) { returnSlot(s); cnt++; }
      }
      state = STATE.PLAY;
      PF.sounds.pick();
      floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.35, text: '复活成功！退回 ' + cnt + ' 个物品', color: theme.accents[4] || '#FF8E53', life: 1.0, max: 1.0, size: 44, bounce: true });
    }
    if (Progress.revives > 0) {
      Progress.revives--; saveProgress();
      doRevive();
    } else {
      showAd(doRevive, 'revive');
    }
  }

  function resultClick(p) {
    if (state === STATE.WIN) {
      if (hit(p, DESIGN.W/2 - 200, 850, 400, 92)) {
        if (mode === 'daily') startDaily(); else startLevel(levelNum + 1);
        return;
      }
      if (hit(p, DESIGN.W/2 - 200, 960, 400, 78)) { PF.share('我在《疯狂收纳大师》拿了' + score + '分，来挑战我！'); return; }
    } else {
      if (hit(p, DESIGN.W/2 - 200, 850, 400, 92)) { revive(); return; }
      if (hit(p, DESIGN.W/2 - 200, 960, 400, 78)) {
        if (mode === 'daily') startDaily(); else startLevel(levelNum);
        return;
      }
    }
    // 底部文字按钮
    if (mode === 'daily') {
      if (hit(p, DESIGN.W/2 - 200, 1040, 400, 70)) { startLevel(Progress.maxLevel || 1); }
    } else {
      if (hit(p, DESIGN.W/2 - 200, 1060, 400, 66)) { streak = 0; Progress.streak = 0; saveProgress(); startLevel(1); }
    }
  }

  // ---------- 菜单 ----------
  function menuClick(p) {
    if (menuPage === 0) {
      if (hit(p, DESIGN.W/2 - 200, 790, 400, 92)) { state = STATE.PLAY; PF.sounds.pick(); return; }
      if (hit(p, DESIGN.W/2 - 200, 900, 400, 78)) { startDaily(); return; }
      if (hit(p, DESIGN.W/2 - 210, 996, 190, 64)) { PF.toggleMuted(); PF.sounds.pick(); return; }
      if (hit(p, DESIGN.W/2 + 20, 996, 190, 64)) { menuPage = 1; PF.sounds.pick(); return; }
      if (hit(p, DESIGN.W/2 - 200, 1078, 400, 60)) { menuPage = 2; PF.sounds.pick(); return; }
      if (hit(p, DESIGN.W/2 - 200, 1140, 400, 60)) { startLevel(levelNum); return; }
    } else if (menuPage === 2) {
      shopClick(p);
    } else {
      if (hit(p, 30, 40, 100, 60)) { menuPage = 0; PF.sounds.pick(); return; }
      if (hit(p, DESIGN.W/2 - 200, 1210, 400, 60)) { prevStateBeforePrivacy = STATE.MENU; state = STATE.PRIVACY; PF.sounds.pick(); return; }
      if (hit(p, DESIGN.W/2 - 200, 1150, 400, 60)) { menuPage = 0; PF.sounds.pick(); return; }
    }
  }

  // ---------- 福利中心（任务 + 道具商店 + 皮肤） ----------
  function drawShop(ctx) {
    panel(ctx, 330, 900);
    text(ctx, '🎁 福利中心', DESIGN.W/2, 405, 44, theme.ink, 'center', 'bold');
    text(ctx, '🪙 ' + coins, DESIGN.W - 110, 405, 30, '#E6A700', 'right', 'bold');

    // 每日任务
    text(ctx, '📋 每日任务（每天 0 点刷新）', 85, 460, 26, theme.ink, 'left', 'bold');
    var list = (Progress.tasks && Progress.tasks.list) || [];
    list.forEach(function (t, i) {
      var ty = 500 + i * 88;
      ctx.fillStyle = '#F6F4FA';
      rr(ctx, 70, ty, 610, 74, 18); ctx.fill();
      text(ctx, t.text, 92, ty + 24, 24, theme.ink, 'left', 'bold');
      // 进度条
      var pw2 = 200, px2 = 92, py2 = ty + 44;
      ctx.fillStyle = '#E2DFEC';
      rr(ctx, px2, py2, pw2, 14, 7); ctx.fill();
      ctx.fillStyle = '#FB8C00';
      rr(ctx, px2, py2, Math.max(8, pw2 * t.prog / t.target), 14, 7); ctx.fill();
      text(ctx, t.prog + '/' + t.target, px2 + pw2 + 16, py2 + 8, 18, theme.sub, 'left', 'bold');
      if (t.claimed) {
        text(ctx, '✓ 已领取 +' + t.reward, 640, ty + 34, 22, '#43A047', 'right', 'bold');
      } else if (t.prog >= t.target) {
        jellyBtn(ctx, 520, ty + 12, 130, 50, '#FB8C00', '领 ' + t.reward + '🪙');
      } else {
        text(ctx, '奖 ' + t.reward + '🪙', 640, ty + 34, 22, theme.sub, 'right');
      }
    });

    // 道具商店
    text(ctx, '🛒 道具商店', 85, 790, 26, theme.ink, 'left', 'bold');
    ctx.fillStyle = '#F6F4FA';
    rr(ctx, 70, 814, 295, 62, 16); ctx.fill();
    ctx.font = '30px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('💡', 90, 845);
    text(ctx, '提示券 x' + (Progress.hints || 0), 132, 845, 22, theme.ink, 'left', 'bold');
    jellyBtn(ctx, 245, 820, 105, 50, theme.accents[2], '30🪙');
    rr(ctx, 385, 814, 295, 62, 16); ctx.fill();
    ctx.font = '30px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('💖', 405, 845);
    text(ctx, '复活券 x' + (Progress.revives || 0), 447, 845, 22, theme.ink, 'left', 'bold');
    jellyBtn(ctx, 560, 820, 105, 50, theme.accents[2], '60🪙');

    // 皮肤
    text(ctx, '🎨 收纳间皮肤（金币解锁）', 85, 920, 26, theme.ink, 'left', 'bold');
    CFG.SKINS.forEach(function (sk, s) {
      var sx = 80 + s * 152, sy = 948, sw = 138, sh = 118;
      var owned = (Progress.skinsOwned || []).indexOf(sk.id) >= 0;
      var equipped = Progress.skinId === sk.id;
      ctx.fillStyle = sk.tint || '#FFF';
      rr(ctx, sx, sy, sw, sh, 16); ctx.fill();
      ctx.fillStyle = sk.slot;
      rr(ctx, sx + 14, sy + 14, sw - 28, 52, 12); ctx.fill();
      ctx.strokeStyle = equipped ? '#43A047' : 'rgba(61,58,75,0.2)';
      ctx.lineWidth = equipped ? 5 : 3;
      rr(ctx, sx, sy, sw, sh, 16); ctx.stroke();
      text(ctx, sk.name, sx + sw / 2, sy + 86, 20, theme.ink, 'center', 'bold');
      if (equipped) text(ctx, '使用中 ✓', sx + sw / 2, sy + 106, 16, '#43A047', 'center', 'bold');
      else if (owned) text(ctx, '点击使用', sx + sw / 2, sy + 106, 16, theme.sub, 'center');
      else text(ctx, sk.cost + ' 🪙', sx + sw / 2, sy + 106, 16, '#E6A700', 'center', 'bold');
    });
    text(ctx, '返回', DESIGN.W/2, 1170, 26, theme.sub, 'center');
  }

  function buyWith(cost, onOk) {
    if (coins >= cost) {
      coins -= cost;
      onOk();
      saveProgress();
      PF.sounds.coin();
      spawnBurst(DESIGN.W / 2, 900, '#FFB300', 16);
    } else {
      PF.sounds.error();
      floatTexts.push({ x: DESIGN.W / 2, y: 900, text: '金币不足，去完成任务吧！', color: theme.accents[0], life: 1.0, max: 1.0, size: 28 });
    }
  }

  function shopClick(p) {
    if (hit(p, 30, 40, 100, 60) || hit(p, DESIGN.W/2 - 200, 1140, 400, 60)) { menuPage = 0; PF.sounds.pick(); return; }
    var list = (Progress.tasks && Progress.tasks.list) || [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (t.prog >= t.target && !t.claimed && hit(p, 520, 500 + i * 88 + 12, 130, 50)) {
        t.claimed = true;
        coins += t.reward;
        saveProgress();
        PF.sounds.coin();
        spawnBurst(585, 500 + i * 88 + 37, '#FFB300', 20);
        return;
      }
    }
    if (hit(p, 245, 820, 105, 50)) { buyWith(30, function () { Progress.hints++; }); return; }
    if (hit(p, 560, 820, 105, 50)) { buyWith(60, function () { Progress.revives++; }); return; }
    CFG.SKINS.forEach(function (sk, s) {
      var sx = 80 + s * 152, sy = 948;
      if (hit(p, sx, sy, 138, 118)) {
        var owned = (Progress.skinsOwned || []).indexOf(sk.id) >= 0;
        if (owned) {
          Progress.skinId = sk.id; applySkin(); saveProgress(); PF.sounds.pick();
        } else {
          buyWith(sk.cost, function () {
            Progress.skinsOwned.push(sk.id);
            Progress.skinId = sk.id;
            applySkin();
          });
        }
      }
    });
  }

  function hit(p, x, y, w, h) { return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h; }

  // ---------- 特效 ----------
  function spawnBurst(x, y, color, n) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = 90 + Math.random() * 220;
      particles.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120,
        life: 0.55 + Math.random() * 0.5, max: 1, color: i % 3 === 0 ? theme.accents[2] : color,
        size: 5 + Math.random() * 8
      });
    }
    particles.push({ ring: true, x: x, y: y, life: 0.4, max: 0.4, color: color, size: 10 });
  }

  // ---------- 更新 ----------
  function update(dt) {
    time += dt;
    maybeRescue(); // 死局兜底：无需点击也能自动触发
    if (titleT < 4) titleT += dt;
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
      if (it.glow > 0) it.glow = Math.max(0, it.glow - dt);
    });
    boxes.forEach(function (b) {
      if (b.pop > 0) b.pop = Math.max(0, b.pop - dt * 2.6);
      if (b.jelly > 0) b.jelly = Math.max(0, b.jelly - dt * 3.2);
    });

    if (state !== STATE.PLAY) return;

    // 狂热时刻：能量条衰减 / 倒计时 / 火花雨
    if (feverT > 0) {
      feverT -= dt;
      fever = Math.max(0, feverT / FEVER_DUR);
      if (feverT <= 0) {
        fever = 0;
        floatTexts.push({ x: DESIGN.W / 2, y: DESIGN.H * 0.3, text: '狂热结束', color: theme.sub, life: 0.8, max: 0.8, size: 30 });
      } else if (Math.random() < dt * 14) {
        particles.push({
          x: Math.random() * DESIGN.W, y: LAYOUT.sceneTop + Math.random() * 320,
          vx: 0, vy: -70 - Math.random() * 40,
          life: 0.5, max: 0.5, color: '#FFB300', size: 4 + Math.random() * 4
        });
      }
    } else {
      fever = Math.max(0, fever - dt * 0.03);
    }

    // 限时变体
    if (timeLeft > 0) {
      timeLeft -= dt;
      var sec = Math.ceil(timeLeft);
      if (sec <= 10 && sec !== lastTickSec) { lastTickSec = sec; PF.sounds.tick(); }
      if (timeLeft <= 0) { timeLeft = 0; loseGame('timeout'); return; }
    }
    // 幽灵变体
    if (level && level.variant.id === 'ghost') {
      ghostT += dt;
      if (ghostT >= level.ghostEvery) { ghostT = 0; ghostSwap(); }
    }
    // 洗牌风暴变体
    if (level && level.variant.id === 'swap') {
      swapT += dt;
      if (swapT >= level.swapEvery) { swapT = 0; bigSwap(); }
    }
  }

  // ---------- 渲染 ----------
  function render() {
    var ctx = PF.ctx;
    PF.beginFrame();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    if (pulse > 0) {
      var s = 1 + pulse * 0.012;
      ctx.translate(DESIGN.W/2, DESIGN.H/2); ctx.scale(s, s); ctx.translate(-DESIGN.W/2, -DESIGN.H/2);
    }

    drawBg(ctx);
    // 狂热时刻：边缘暖光辉光（中心不遮物品；渐变缓存）
    if (state === STATE.PLAY && feverT > 0) {
      if (!feverGrad) {
        feverGrad = ctx.createRadialGradient(DESIGN.W/2, DESIGN.H/2, DESIGN.H * 0.22, DESIGN.W/2, DESIGN.H/2, DESIGN.H * 0.78);
        feverGrad.addColorStop(0, 'rgba(255,120,20,0)');
        feverGrad.addColorStop(1, 'rgba(255,100,10,1)');
      }
      ctx.globalAlpha = 0.16 + 0.07 * Math.sin(time * 7);
      ctx.fillStyle = feverGrad;
      ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
      ctx.globalAlpha = 1;
    }
    drawHeader(ctx);
    drawScene(ctx);
    drawGoalBar(ctx);
    drawBoxes(ctx);
    drawSlots(ctx);
    drawFeverBar(ctx);

    if (state === STATE.PLAY) {
      drawAnims(ctx); drawParticles(ctx); drawFloatTexts(ctx);
    }
    if (state === STATE.WIN) { drawFloatTexts(ctx); drawWin(ctx); drawConfetti(ctx); }
    if (state === STATE.LOSE) drawLose(ctx);
    if (state === STATE.MENU) { drawMenu(ctx); drawParticles(ctx); drawFloatTexts(ctx); }
    if (state === STATE.SIGN) drawSign(ctx);
    if (state === STATE.NOTICE) drawNotice(ctx);
    if (state === STATE.PRIVACY) drawPrivacy(ctx);

    if (titleT < 3.6 && (state === STATE.PLAY || state === STATE.MENU)) drawTitle(ctx);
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
    ctx.fillStyle = color || theme.ink;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }

  var btnShadowCache = {};
  function jellyBtn(ctx, x, y, w, h, color, label, labelColor) {
    // 底影按 (w,h,color) 烘焙缓存，避免每帧 shadowBlur
    var key = w + 'x' + h + 'x' + color;
    var bs = btnShadowCache[key];
    if (!bs) {
      bs = makeMiniCanvas(w + 40, h + 48);
      var bg = bs.getContext('2d');
      bg.shadowColor = 'rgba(61,58,75,0.40)';
      bg.shadowBlur = 11;
      bg.shadowOffsetY = 6;
      bg.fillStyle = shade(color, -36);
      rr(bg, 20, 20, w, h, h/2); bg.fill();
      bg.shadowColor = 'transparent';
      btnShadowCache[key] = bs;
    }
    ctx.drawImage(bs, x - 20, y - 20);
    ctx.fillStyle = color;
    rr(ctx, x, y, w, h, h/2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    rr(ctx, x + 12, y + 7, w - 24, h * 0.4, h * 0.22); ctx.fill();
    text(ctx, label, x + w/2, y + h/2 + 3, Math.min(34, h * 0.5), labelColor || '#fff', 'center', 'bold');
  }

  // 白色圆角面板 + 柔影（顶栏/目标条/弹窗通用）
  // 柔影按 (w,h,r) 烘焙成位图缓存——shadowBlur 每帧重绘在低端机/软件光栅下开销巨大
  var shadowCache = {};
  function softPanel(ctx, x, y, w, h, r) {
    var key = w + 'x' + h + 'x' + r;
    var sc = shadowCache[key];
    if (!sc) {
      sc = makeMiniCanvas(w + 48, h + 48);
      var sg = sc.getContext('2d');
      sg.shadowColor = 'rgba(61,58,75,0.30)';
      sg.shadowBlur = 12;
      sg.shadowOffsetY = 5;
      sg.fillStyle = '#fff';
      rr(sg, 24, 24, w, h, r); sg.fill();
      sg.shadowColor = 'transparent';
      shadowCache[key] = sc;
    }
    ctx.drawImage(sc, x - 24, y - 24);
    ctx.fillStyle = '#fff';
    rr(ctx, x, y, w, h, r); ctx.fill();
  }

  // 物品底座：径向渐变立体圆牌（按 品类色+半径+是否被压 缓存，避免每帧重建渐变）
  var plateCache = {};
  function itemPlate(color, r, covered) {
    var key = color + '|' + r + '|' + (covered ? 1 : 0);
    if (plateCache[key]) return plateCache[key];
    var pad = 10;
    var cv = makeMiniCanvas((r + pad) * 2, (r + pad) * 2);
    var g = cv.getContext('2d');
    g.translate(r + pad, r + pad);
    // 底座：左上亮右下暗的径向渐变
    var bg = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.15, 0, 0, r * 1.15);
    if (covered) {
      bg.addColorStop(0, '#F1EDF7'); bg.addColorStop(1, '#D9D3E6');
    } else {
      bg.addColorStop(0, '#FFFFFF'); bg.addColorStop(0.72, '#FDFCFE'); bg.addColorStop(1, '#ECE7F4');
    }
    g.fillStyle = bg;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    // 外圈柔光
    g.globalAlpha = 0.22;
    g.strokeStyle = covered ? '#A9A2C0' : color;
    g.lineWidth = 6;
    g.beginPath(); g.arc(0, 0, r + 4, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = 1;
    // 主描边
    g.strokeStyle = covered ? '#C9C4D8' : color;
    g.lineWidth = Math.max(6, r * 0.15);
    g.beginPath(); g.arc(0, 0, r - g.lineWidth / 2, 0, Math.PI * 2); g.stroke();
    // 左上高光弧
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = Math.max(4, r * 0.09);
    g.lineCap = 'round';
    g.beginPath(); g.arc(0, 0, r - g.lineWidth * 2.6, Math.PI * 1.12, Math.PI * 1.55); g.stroke();
    g.lineCap = 'butt';
    plateCache[key] = cv;
    return cv;
  }

  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.max(0, Math.min(255, (n >> 16) + amt));
    var g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
    var b = Math.max(0, Math.min(255, (n & 255) + amt));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  // ---------- 背景：主题渐变 + 主题装饰 + 皮肤叠加 + 暗角 ----------
  function drawBg(ctx) {
    var g = ctx.createLinearGradient(0, 0, 0, DESIGN.H);
    g.addColorStop(0, theme.bg1);
    g.addColorStop(1, theme.bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    if (skin && skin.tint) {
      ctx.fillStyle = skin.tint;
      ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    }
    drawDecor(ctx);
    // 四角暗角：聚焦中心（渐变对象缓存，避免每帧重建）
    if (!vignetteGrad) {
      vignetteGrad = ctx.createRadialGradient(DESIGN.W/2, DESIGN.H/2, DESIGN.H * 0.35, DESIGN.W/2, DESIGN.H/2, DESIGN.H * 0.9);
      vignetteGrad.addColorStop(0, 'rgba(0,0,0,0)');
      vignetteGrad.addColorStop(1, 'rgba(0,0,0,0.05)');
    }
    ctx.fillStyle = vignetteGrad;
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
  }
  var vignetteGrad = null;
  var feverGrad = null;

  // ---------- 狂热能量条 ----------
  function drawFeverBar(ctx) {
    if (state !== STATE.PLAY || fever <= 0.005) return;
    var bw = DESIGN.W - 110, by = 138;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    rr(ctx, 24, by, bw + 66, 24, 12); ctx.fill();
    var g = ctx.createLinearGradient(56, 0, 56 + bw, 0);
    g.addColorStop(0, '#FFB300'); g.addColorStop(1, '#FF5722');
    ctx.fillStyle = g;
    rr(ctx, 56, by + 3, Math.max(10, bw * fever), 18, 9); ctx.fill();
    ctx.font = '20px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('🔥', 32, by + 12);
    if (feverT > 0) text(ctx, 'x2 ' + Math.ceil(feverT) + 's', 56 + bw + 4, by + 12, 16, '#E65100', 'left', 'bold');
  }

  function drawDecor(ctx) {
    var accents = theme.accents;
    var type = theme.decor;
    for (var i = 0; i < 9; i++) {
      var px = (i * 167 + 55) % DESIGN.W;
      var drift = (i % 3 - 1) * 20;
      var py, col = accents[i % accents.length], alpha;
      ctx.save();

      if (type === 'dots') {
        py = (i * 231 + time * 14 * (0.5 + i * 0.12)) % (DESIGN.H + 120) - 60;
        ctx.globalAlpha = 0.10 + (i % 3) * 0.04;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(px, py, 34 + (i % 3) * 22, 0, Math.PI * 2); ctx.fill();
      } else if (type === 'leaf') {
        py = (i * 263 + time * 12 * (0.4 + i * 0.1)) % (DESIGN.H + 120) - 60;
        ctx.globalAlpha = 0.16;
        ctx.translate(px + Math.sin(time + i) * 14, py);
        ctx.rotate(Math.sin(time * 0.8 + i) * 0.5);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(0, 0, 26 + (i % 3) * 9, 12 + (i % 3) * 5, -0.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (type === 'bubble') {
        py = DESIGN.H + 60 - ((i * 271 + time * 26 * (0.4 + i * 0.14)) % (DESIGN.H + 140));
        ctx.globalAlpha = 0.18;
        var rr2 = 18 + (i % 3) * 14;
        ctx.strokeStyle = col; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(px, py, rr2, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(px - rr2 * 0.3, py - rr2 * 0.3, rr2 * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = col; ctx.fill();
      } else if (type === 'star') {
        ctx.globalAlpha = 0.35 + Math.sin(time * 2 + i * 1.7) * 0.25;
        var sz2 = 9 + (i % 3) * 7;
        ctx.fillStyle = col;
        starPath(ctx, px, (i * 197 + 80) % DESIGN.H, sz2);
        ctx.fill();
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath(); ctx.arc((i * 341 + 130) % DESIGN.W, (i * 127 + 200) % DESIGN.H, 2, 0, Math.PI * 2); ctx.fill();
      } else if (type === 'cloud') {
        py = (i * 211 + 60) % (DESIGN.H + 100) - 50;
        ctx.globalAlpha = 0.20;
        ctx.fillStyle = i % 2 ? '#FFFFFF' : col;
        var cx = px + Math.sin(time * 0.3 + i) * 30 + drift;
        ctx.beginPath();
        ctx.arc(cx, py, 26, 0, Math.PI * 2);
        ctx.arc(cx + 30, py - 8, 20, 0, Math.PI * 2);
        ctx.arc(cx + 58, py, 24, 0, Math.PI * 2);
        ctx.fill();
      } else if (type === 'snow') {
        py = (i * 251 + time * 22 * (0.4 + i * 0.12)) % (DESIGN.H + 120) - 60;
        ctx.globalAlpha = 0.30;
        ctx.translate(px + Math.sin(time + i) * 16, py);
        ctx.rotate(time * 0.4 + i);
        ctx.strokeStyle = i % 2 ? '#FFFFFF' : col;
        ctx.lineWidth = 4;
        snowPath(ctx, 12 + (i % 3) * 6);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function starPath(ctx, x, y, r) {
    ctx.beginPath();
    for (var k = 0; k < 8; k++) {
      var ang = k * Math.PI / 4;
      var rad = (k % 2 === 0) ? r : r * 0.42;
      var px = x + Math.cos(ang) * rad;
      var py = y + Math.sin(ang) * rad;
      if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function snowPath(ctx, r) {
    ctx.beginPath();
    for (var k = 0; k < 6; k++) {
      var ang = k * Math.PI / 3;
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
      var mx = Math.cos(ang) * r * 0.6, my = Math.sin(ang) * r * 0.6;
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(ang + 0.7) * r * 0.3, my + Math.sin(ang + 0.7) * r * 0.3);
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(ang - 0.7) * r * 0.3, my + Math.sin(ang - 0.7) * r * 0.3);
    }
    ctx.stroke();
  }

  // ---------- 顶栏 ----------
  function drawHeader(ctx) {
    softPanel(ctx, 24, 34, 170, 58, 29);
    text(ctx, mode === 'daily' ? '每日挑战' : (level && level.isBoss ? '👑 ' + levelNum : '第 ' + levelNum + ' 关'), 44, 64, 30, theme.ink, 'left', 'bold');
    // 分数：白底胶囊 + 描影
    var sTxt = String(score);
    ctx.font = 'bold 44px sans-serif';
    var sw = ctx.measureText(sTxt).width;
    softPanel(ctx, DESIGN.W/2 - sw/2 - 24, 38, sw + 48, 52, 26);
    text(ctx, sTxt, DESIGN.W/2, 64, 44, theme.ink, 'center', 'bold');
    if (streak >= 2) {
      ctx.fillStyle = '#fff';
      rr(ctx, DESIGN.W/2 - 44, 100, 88, 36, 18); ctx.fill();
      text(ctx, '🔥' + streak, DESIGN.W/2, 119, 22, '#E53935', 'center', 'bold');
    }
    softPanel(ctx, DESIGN.W - 208, 34, 130, 58, 29);
    ctx.font = '26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🪙', DESIGN.W - 186, 64);
    text(ctx, String(coins), DESIGN.W - 100, 64, 28, theme.ink, 'center', 'bold');
    // 暂停/菜单按钮
    softPanel(ctx, DESIGN.W - 66, 34, 46, 46, 16);
    ctx.fillStyle = theme.ink;
    ctx.fillRect(DESIGN.W - 54, 46, 7, 22);
    ctx.fillRect(DESIGN.W - 40, 46, 7, 22);

    // 限时条
    if (level && level.variant.id === 'timer' && timeLeft > 0) {
      var bw = DESIGN.W - 48;
      var frac = Math.max(0, Math.min(1, timeLeft / level.timeLimit));
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      rr(ctx, 24, 104, bw, 26, 13); ctx.fill();
      var danger = frac < 0.25;
      ctx.fillStyle = danger ? '#E53935' : (frac < 0.5 ? '#FB8C00' : '#43A047');
      rr(ctx, 26, 106, Math.max(10, (bw - 4) * frac), 22, 11); ctx.fill();
      text(ctx, '⏰ ' + Math.ceil(timeLeft) + 's', DESIGN.W / 2, 117, 20, '#fff', 'center', 'bold');
    }
  }

  // ---------- 场景 ----------
  function drawScene(ctx) {
    ctx.fillStyle = skin ? skin.panel : 'rgba(255,255,255,0.55)';
    rr(ctx, 20, LAYOUT.sceneTop, DESIGN.W - 40, LAYOUT.sceneBottom - LAYOUT.sceneTop, 30); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3; ctx.stroke();

    var sorted = sceneItems.slice().sort(function (a, b) { return a.layer - b.layer; });
    var idxMap = new Map();
    for (var ii = 0; ii < sceneItems.length; ii++) idxMap.set(sceneItems[ii], ii);
    for (var i = 0; i < sorted.length; i++) {
      var it = sorted[i];
      if (!it.alive || it.appear > 0) continue;
      var cov = isCovered(idxMap.get(it));
      var bobY = Math.sin(time * 2.2 + it.phase) * 3.5;
      ctx.save();
      ctx.translate(it.x, it.y + bobY);
      ctx.rotate(it.rot + Math.sin(time * 1.4 + it.phase) * 0.03);
      var sq = it.squish;
      ctx.scale(it.scale * (1 + sq * 0.12), it.scale * (1 - sq * 0.12));

      // 提示光圈
      if (it.glow > 0) {
        ctx.strokeStyle = theme.accents[2];
        ctx.lineWidth = 6 + Math.sin(time * 8) * 2;
        ctx.globalAlpha = 0.85;
        ctx.beginPath(); ctx.arc(0, 0, it.r + 10, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // 特殊物品：呼吸光环
      if (it.special) {
        ctx.globalAlpha = 0.45 + Math.sin(time * 4 + it.phase) * 0.3;
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(0, 0, it.r + 12, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 双层柔影（远浅近深）
      ctx.fillStyle = 'rgba(61,58,75,0.07)';
      ctx.beginPath(); ctx.ellipse(0, it.r * 0.62, it.r * 1.02, it.r * 0.34, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(61,58,75,0.09)';
      ctx.beginPath(); ctx.ellipse(0, it.r * 0.55, it.r * 0.82, it.r * 0.26, 0, 0, Math.PI * 2); ctx.fill();

      // 立体底牌（缓存位图：径向渐变 + 高光 + 双层描边）
      var plate = itemPlate(colorOf(it), Math.round(it.r), cov);
      ctx.drawImage(plate, -plate.width / 2, -plate.height / 2);
      ctx.globalAlpha = cov ? 0.45 : 1;
      // 关键：emoji 在部分 Chrome 以单色字形渲染，会继承此前柔影的极淡 fillStyle 而发白。
      // 显式设为深色，彩色 emoji 不受影响，单色 emoji 也能清晰显示。
      ctx.fillStyle = theme.ink;
      ctx.font = (it.r * 1.02) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (it.flipBack) {
        // 背面朝上：品类色圆 + 问号
        ctx.fillStyle = colorOf(it);
        ctx.beginPath(); ctx.arc(0, 0, it.r - 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold ' + (it.r * 0.9) + 'px sans-serif';
        ctx.fillText('❓', 0, 2);
      } else {
        ctx.fillText(it.emoji, 0, 2);
      }

      // 挂锁覆盖层
      if (it.locked && !it.flipBack) {
        ctx.globalAlpha = 0.9;
        ctx.font = (it.r * 0.62) + 'px sans-serif';
        ctx.fillText('🔒', it.r * 0.52, -it.r * 0.52);
        ctx.globalAlpha = cov ? 0.45 : 1;
      }

      // 冰封覆盖层
      if (it.ice > 0 && !cov) {
        ctx.globalAlpha = 0.62;
        ctx.fillStyle = '#CFE9FF';
        ctx.beginPath();
        var ir = it.r + 2;
        for (var k = 0; k < 6; k++) {
          var ang = k * Math.PI / 3 + time * 0.3;
          var vx = Math.cos(ang) * ir, vy = Math.sin(ang) * ir;
          if (k === 0) ctx.moveTo(vx, vy); else ctx.lineTo(vx, vy);
        }
        ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#8FCBFF'; ctx.lineWidth = 3;
        if (it.ice === 1) { // 裂纹
          ctx.beginPath();
          ctx.moveTo(-ir * 0.5, -ir * 0.3); ctx.lineTo(0, 0); ctx.lineTo(ir * 0.4, -ir * 0.4);
          ctx.moveTo(0, 0); ctx.lineTo(-ir * 0.2, ir * 0.5);
          ctx.stroke();
        }
        ctx.font = (it.r * 0.6) + 'px sans-serif';
        ctx.fillText('❄️', 0, -it.r * 0.02);
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }
  }

  function drawGoalBar(ctx) {
    if (goal) {
      softPanel(ctx, 24, LAYOUT.goalY, DESIGN.W - 48, 52, 26);
      ctx.font = '26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('🎯', 56, LAYOUT.goalY + 26);
      text(ctx, '本关目标：' + goal.text, 92, LAYOUT.goalY + 26, 24, theme.ink);
    }
    // 道具：撤回 / 洗牌 / 提示
    var labels = ['↩ 撤回', '🔀 洗牌', '💡 提示'];
    var colors = [theme.accents[1], theme.accents[3], theme.accents[2]];
    for (var i = 0; i < 3; i++) {
      var r = toolRect(i);
      jellyBtn(ctx, r.x, r.y, r.w, r.h, colors[i], labels[i]);
      if (i === 0) {
        text(ctx, String(tools.undo), r.x + r.w - 14, r.y + r.h - 14, 20, '#fff', 'center', 'bold');
      } else if (i === 2 && Progress.hints > 0) {
        text(ctx, 'x' + Progress.hints, r.x + r.w - 14, r.y + r.h - 14, 20, '#fff', 'center', 'bold');
      } else {
        ctx.font = '16px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('📺', r.x + r.w - 13, r.y + r.h - 12);
      }
    }
    text(ctx, mode === 'daily' ? '点物品→入槽→同类3个收纳' : '点物品→入槽→同类3个收纳', DESIGN.W - 30, LAYOUT.goalY + 96, 16, theme.sub, 'right');
  }

  function drawBoxes(ctx) {
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      var cat = CFG.CATEGORIES[b.catIndex];
      var x = boxX(i), y = LAYOUT.boxTop - b.jelly * 6, w = boxW(), h = LAYOUT.boxH;
      var pop = 1 + b.pop * 0.1;
      ctx.save();
      ctx.translate(x + w/2, y + h/2); ctx.scale(pop, pop); ctx.translate(-(x + w/2), -(y + h/2));
      // 底部柔影
      ctx.fillStyle = 'rgba(61,58,75,0.12)';
      rr(ctx, x + 5, y + 10, w, h, 20); ctx.fill();
      ctx.fillStyle = b.done ? cat.color : '#fff';
      rr(ctx, x, y, w, h, 20); ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = cat.color;
      rr(ctx, x, y, w, h, 20); ctx.stroke();
      var tcol = b.done ? '#fff' : theme.ink;
      text(ctx, cat.emoji, x + w/2, y + 26, 28, '#000', 'center');
      text(ctx, cat.name, x + w/2, y + 58, 19, tcol, 'center', 'bold');
      text(ctx, b.done ? '✓' : b.count + '/6', x + w - 26, y + 22, 17, b.done ? '#fff' : theme.sub, 'center', 'bold');
      // 进度条（未完成时）
      if (!b.done) {
        var frac = Math.min(1, b.count / 6);
        ctx.fillStyle = 'rgba(0,0,0,0.10)';
        rr(ctx, x + 16, y + h - 18, w - 32, 9, 4.5); ctx.fill();
        ctx.fillStyle = cat.color;
        rr(ctx, x + 16, y + h - 18, Math.max(9, (w - 32) * frac), 9, 4.5); ctx.fill();
      } else {
        // 完成闪光
        ctx.globalAlpha = 0.5 + Math.sin(time * 5 + i) * 0.5;
        ctx.font = '22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('✨', x + w - 30, y + h - 22);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }
  }

  function drawSlots(ctx) {
    // 接近消除提示：槽内同类 >= 2 的格子发光脉冲
    var scnt = {};
    slots.forEach(function (s) { if (s) scnt[s.catId] = (scnt[s.catId] || 0) + 1; });
    for (var s = 0; s < slots.length; s++) {
      var x = slotX(s), y = LAYOUT.slotTop, z = LAYOUT.slotSize;
      softPanel(ctx, x, y, z, z, 18);
      if (skin && skin.slot) { ctx.fillStyle = skin.slot; rr(ctx, x, y, z, z, 18); ctx.fill(); }
      var it = slots[s];
      if (it && scnt[it.catId] >= 2) {
        var pl = 0.5 + Math.sin(time * 6 + s * 0.7) * 0.5;
        ctx.globalAlpha = 0.16 + pl * 0.12;
        ctx.fillStyle = it.color;
        rr(ctx, x + 3, y + 3, z - 6, z - 6, 15); ctx.fill();
        ctx.globalAlpha = 0.65 + pl * 0.35;
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 3.5 + pl * 2;
        rr(ctx, x - 2, y - 2, z + 4, z + 4, 20); ctx.stroke();
        ctx.globalAlpha = 1;
      }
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
    var alpha = t < 2.6 ? 1 : Math.max(0, 1 - (t - 2.6) / 1.0);
    var sc = t < 0.35 ? 0.4 + (t / 0.35) * 0.85 : 1 + Math.sin(t * 3) * 0.02;
    ctx.globalAlpha = alpha;
    ctx.save();
    ctx.translate(DESIGN.W/2, 300);
    ctx.scale(sc, sc);
    // 章节名
    var chapterLabel = mode === 'daily'
      ? '每日挑战 · ' + theme.name
      : '第 ' + (level.chapter + 1) + ' 章 · ' + theme.name + ' · ' + level.variant.name;
    text(ctx, chapterLabel, 0, -92, 30, theme.sub, 'center', 'bold');
    ctx.font = 'bold 64px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 12; ctx.strokeStyle = '#fff';
    ctx.strokeText('疯狂收纳大师', 0, 0);
    ctx.fillStyle = theme.accents[0];
    ctx.fillText('疯狂收纳大师', 0, 0);
    // 变体说明胶囊
    var tag = mode === 'daily' ? '全网同一天 同一布局' : variantTag(level.variant.id);
    if (tag) {
      ctx.font = 'bold 24px sans-serif';
      var tw = ctx.measureText(tag).width;
      ctx.fillStyle = theme.accents[2];
      rr(ctx, -tw / 2 - 26, 48, tw + 52, 52, 26); ctx.fill();
      text(ctx, tag, 0, 75, 24, theme.ink, 'center', 'bold');
      if (level.isBoss) {
        var bt = '👑 BOSS 关 · 金币x3';
        var bw2 = ctx.measureText(bt).width;
        ctx.fillStyle = '#FFB300';
        rr(ctx, -bw2 / 2 - 26, 112, bw2 + 52, 52, 26); ctx.fill();
        text(ctx, bt, 0, 139, 24, '#fff', 'center', 'bold');
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function variantTag(id) {
    if (id === 'ice') return '❄️ 冰封物品要点两下';
    if (id === 'timer') return '⏰ 限时 ' + (level.timeLimit || 0) + ' 秒';
    if (id === 'ghost') return '👻 物品会偷偷搬家';
    if (id === 'flip') return '❓ 背面物品先翻开';
    if (id === 'lock') return '🔒 上锁物品先解锁';
    if (id === 'swap') return '🌪 周期性大洗牌';
    if (id === 'mega') return '🔥 疯狂仓库 · 双倍得分';
    if (id === 'frenzy') return '⚡ 连击狂热 · 得分翻倍';
    return '';
  }

  function drawHand(ctx) {
    var t = handT % 1.2;
    var bob = Math.sin(t / 1.2 * Math.PI * 2) * 14;
    var target = null;
    for (var i = sceneItems.length - 1; i >= 0; i--) {
      var si = sceneItems[i];
      if (si.alive && !isCovered(i) && si.ice === 0 && !si.flipBack && !si.locked && !si.special) { target = si; break; }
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
    softPanel(ctx, 55, y, DESIGN.W - 110, h, 36);
  }

  function drawWin(ctx) {
    ctx.fillStyle = 'rgba(61,58,75,0.45)';
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    panel(ctx, 330, 830);
    text(ctx, mode === 'daily' ? '每日挑战完成！' : '过关啦！', DESIGN.W/2, 410, 56, theme.accents[4] || '#FF8E53', 'center', 'bold');
    text(ctx, (mode === 'daily' ? '今日挑战 · ' : '第 ' + levelNum + ' 关 · ') + score + ' 分', DESIGN.W/2, 480, 30, theme.sub, 'center');
    if (mode !== 'daily') {
      for (var i = 0; i < 3; i++) {
        var dt2 = time - winTime - (0.25 + i * 0.35);
        var sc = dt2 < 0 ? 0 : (dt2 < 0.25 ? Math.sin((dt2 / 0.25) * Math.PI) * 1.2 : 1);
        if (i < stars) {
          ctx.save();
          ctx.translate(DESIGN.W/2 + (i - 1) * 100, 560);
          ctx.scale(Math.max(sc, 0.01), Math.max(sc, 0.01));
          if (dt2 < 0.3) { // 弹出瞬间金色辉光
            ctx.shadowColor = 'rgba(255,190,0,0.95)';
            ctx.shadowBlur = 26;
          }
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
    }
    // 前乱后整对比（回归秩序爽点）
    if (beforeSnap) {
      var iw = 205, ih = 125, igap = 44;
      var ix1 = DESIGN.W / 2 - iw - igap / 2, ix2 = DESIGN.W / 2 + igap / 2, iy = 595;
      ctx.drawImage(beforeSnap, ix1, iy, iw, ih);
      if (afterSnap) ctx.drawImage(afterSnap, ix2, iy, iw, ih);
      ctx.strokeStyle = 'rgba(61,58,75,0.18)'; ctx.lineWidth = 3;
      ctx.strokeRect(ix1, iy, iw, ih);
      if (afterSnap) ctx.strokeRect(ix2, iy, iw, ih);
      text(ctx, '收拾前', ix1 + iw / 2, iy + ih + 20, 20, theme.sub, 'center', 'bold');
      text(ctx, '收拾后 ✨', ix2 + iw / 2, iy + ih + 20, 20, '#43A047', 'center', 'bold');
      text(ctx, '最高连击 ' + maxCombo + ' · 🪙 ' + coins, DESIGN.W / 2, 762, 26, theme.sub, 'center');
      if (streak >= 2) text(ctx, '🔥 连胜 ' + streak + ' 天梯再上一层！', DESIGN.W / 2, 800, 24, '#E53935', 'center', 'bold');
    } else {
      text(ctx, '最高连击 ' + maxCombo + ' · 🪙 ' + coins, DESIGN.W / 2, 640, 26, theme.sub, 'center');
      if (streak >= 2) text(ctx, '🔥 连胜 ' + streak + ' 天梯再上一层！', DESIGN.W / 2, 690, 26, '#E53935', 'center', 'bold');
    }
    jellyBtn(ctx, DESIGN.W / 2 - 200, 850, 400, 92, theme.accents[0], mode === 'daily' ? '再来一次 →' : '下一关 →');
    jellyBtn(ctx, DESIGN.W/2 - 200, 960, 400, 78, theme.accents[1], '📤 分享战绩');
    text(ctx, mode === 'daily' ? '返回关卡模式' : '重新开始', DESIGN.W/2, 1093, 26, theme.sub, 'center');
  }

  function drawLose(ctx) {
    ctx.fillStyle = 'rgba(61,58,75,0.45)';
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    panel(ctx, 380, 730);
    text(ctx, loseReason === 'timeout' ? '时间到！' : '格子满啦！', DESIGN.W/2, 470, 54, theme.accents[0], 'center', 'bold');
    text(ctx, loseReason === 'timeout' ? '差一点点，看广告续命 20 秒' : '看广告清空 3 格，马上翻盘', DESIGN.W/2, 540, 28, theme.sub, 'center');
    jellyBtn(ctx, DESIGN.W/2 - 200, 850, 400, 92, theme.accents[4] || '#FF8E53', Progress.revives > 0 ? '💖 复活券复活（剩' + Progress.revives + '张）' : '📺 看视频免费复活');
    jellyBtn(ctx, DESIGN.W/2 - 200, 960, 400, 78, theme.accents[1], mode === 'daily' ? '重新挑战' : '重新挑战');
    text(ctx, mode === 'daily' ? '返回关卡模式' : '回到第 1 关', DESIGN.W/2, 1093, 26, theme.sub, 'center');
  }

  // ---------- 菜单 ----------
  function drawMenu(ctx) {
    ctx.fillStyle = 'rgba(30,28,40,0.55)';
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    if (menuPage === 0) {
      panel(ctx, 330, 900);
      text(ctx, '休息一下', DESIGN.W/2, 410, 50, theme.ink, 'center', 'bold');
      text(ctx, '第 ' + (level.chapter + 1) + ' 章 · ' + theme.name, DESIGN.W/2, 470, 26, theme.sub, 'center');
      jellyBtn(ctx, DESIGN.W/2 - 200, 790, 400, 92, theme.accents[0], '▶ 继续游戏');
      jellyBtn(ctx, DESIGN.W/2 - 200, 900, 400, 78, theme.accents[2], '📅 每日挑战', theme.ink);
      jellyBtn(ctx, DESIGN.W/2 - 210, 996, 190, 64, theme.accents[1], '🎵 音效：' + (PF.muted ? '关' : '开'));
      jellyBtn(ctx, DESIGN.W/2 + 20, 996, 190, 64, theme.accents[3], '🏆 图鉴成就');
      jellyBtn(ctx, DESIGN.W/2 - 200, 1078, 400, 60, '#FFB300', '🎁 福利中心 · 任务商店', theme.ink);
      text(ctx, '重新开始本关', DESIGN.W/2, 1170, 26, theme.sub, 'center');
    } else if (menuPage === 2) {
      drawShop(ctx);
    } else {
      panel(ctx, 330, 960);
      text(ctx, '🏆 图鉴与成就', DESIGN.W/2, 400, 44, theme.ink, 'center', 'bold');
      var rows = [
        ['最高关卡', (Progress.maxLevel || 1) + ' 关'],
        ['最高分数', String(Progress.bestScore || 0)],
        ['累计星数', String(Progress.totalStars || 0)],
        ['当前连胜', (Progress.streak || 0) + ' 连胜'],
        ['最高连胜', (Progress.bestStreak || 0) + ' 连胜'],
        ['累计签到', (Progress.totalSignDays || 0) + ' 天']
      ];
      rows.forEach(function (r, i) {
        var col = i % 2, row = Math.floor(i / 2);
        var x = 105 + col * 270, y = 470 + row * 64;
        text(ctx, r[0], x, y, 24, theme.sub, 'left');
        text(ctx, r[1], x + 235, y, 26, theme.ink, 'right', 'bold');
      });
      text(ctx, '收纳图鉴 ' + (Progress.collectedCats || []).length + '/' + CFG.CATEGORIES.length, DESIGN.W/2, 700, 28, theme.ink, 'center', 'bold');
      // 品类格子 4x2
      for (var i = 0; i < CFG.CATEGORIES.length; i++) {
        var cat = CFG.CATEGORIES[i];
        var got = (Progress.collectedCats || []).indexOf(cat.id) >= 0;
        var gx = 95 + (i % 4) * 145, gy = 750 + Math.floor(i / 4) * 130;
        ctx.fillStyle = got ? cat.light : '#F0F0F4';
        ctx.beginPath(); ctx.arc(gx, gy, 46, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = got ? 1 : 0.35;
        ctx.font = '36px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(got ? cat.emoji : '❓', gx, gy);
        ctx.globalAlpha = 1;
        text(ctx, got ? cat.name : '???', gx, gy + 62, 20, got ? theme.ink : '#B9B9C4', 'center', 'bold');
      }
      // 近 7 天活跃条形图
      text(ctx, '📅 近 7 天活跃', DESIGN.W / 2, 990, 24, theme.ink, 'center', 'bold');
      var days = [];
      for (var d = 6; d >= 0; d--) {
        var dd = new Date(); dd.setDate(dd.getDate() - d);
        var ds = dateStr(dd);
        days.push({ label: (dd.getMonth() + 1) + '/' + dd.getDate(), n: (Progress.activity && Progress.activity[ds]) || 0 });
      }
      var maxN = 1;
      days.forEach(function (x2) { if (x2.n > maxN) maxN = x2.n; });
      var by0 = 1105;
      days.forEach(function (d2, k) {
        var h2 = d2.n === 0 ? 5 : Math.max(10, 85 * d2.n / maxN);
        var x = 130 + k * 74;
        ctx.fillStyle = d2.n > 0 ? theme.accents[1] : '#E5E5EC';
        rr(ctx, x, by0 - h2, 48, h2, 8); ctx.fill();
        text(ctx, d2.label, x + 24, by0 + 20, 15, theme.sub, 'center');
        if (d2.n > 0) text(ctx, String(d2.n), x + 24, by0 - h2 - 12, 15, theme.ink, 'center', 'bold');
      });
      text(ctx, '返回', DESIGN.W/2, 1180, 26, theme.sub, 'center');
      text(ctx, '📄 隐私政策 / 用户协议', DESIGN.W/2, 1230, 24, theme.sub, 'center');
    }
  }

  // ---------- 签到 ----------
  function drawSign(ctx) {
    ctx.fillStyle = 'rgba(30,28,40,0.55)';
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    panel(ctx, 380, 700);
    text(ctx, '📅 每日签到', DESIGN.W/2, 460, 48, theme.ink, 'center', 'bold');
    ctx.font = '110px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🎁', DESIGN.W/2, 590);
    text(ctx, '连续签到 ' + pendingSign.day + ' 天', DESIGN.W/2, 690, 30, theme.sub, 'center');
    text(ctx, '今日奖励：+' + pendingSign.reward + ' 金币 🪙', DESIGN.W/2, 750, 34, theme.accents[0], 'center', 'bold');
    text(ctx, '连签 7 天额外 +60 金币！', DESIGN.W/2, 800, 22, theme.sub, 'center');
    jellyBtn(ctx, DESIGN.W/2 - 200, 850, 400, 92, theme.accents[0], '领取奖励');
  }

  // ---------- 合规告知首屏（健康游戏忠告 + 适龄提示 + 隐私摘要）----------
  function drawNotice(ctx) {
    ctx.fillStyle = '#F7F4FB';
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    // 顶部装饰
    var g = ctx.createLinearGradient(0, 0, 0, 300);
    g.addColorStop(0, theme.bg1); g.addColorStop(1, theme.bg2);
    ctx.fillStyle = g; ctx.fillRect(0, 0, DESIGN.W, 300);
    ctx.font = '110px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🧺', DESIGN.W/2, 170);
    text(ctx, '疯狂收纳大师', DESIGN.W/2, 285, 48, theme.ink, 'center', 'bold');

    softPanel(ctx, 40, 340, DESIGN.W - 80, 620, 28);
    // 适龄提示徽标
    ctx.fillStyle = '#4CAF50';
    rr(ctx, DESIGN.W/2 - 90, 380, 180, 62, 31); ctx.fill();
    text(ctx, '适龄提示  8+', DESIGN.W/2, 411, 30, '#fff', 'center', 'bold');

    text(ctx, '健康游戏忠告', DESIGN.W/2, 480, 30, theme.ink, 'center', 'bold');
    ctx.font = '24px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = theme.sub; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var lines = ['抵制不良游戏，拒绝盗版游戏。', '注意自我保护，谨防受骗上当。',
                 '适度游戏益脑，沉迷游戏伤身。', '合理安排时间，享受健康生活。'];
    lines.forEach(function (ln, i) { ctx.fillText(ln, DESIGN.W/2, 530 + i * 42); });

    text(ctx, '隐私说明', DESIGN.W/2, 720, 28, theme.ink, 'center', 'bold');
    ctx.font = '22px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = theme.sub;
    ctx.fillText('本游戏为单机游戏，不收集任何个人信息', DESIGN.W/2, 765);
    ctx.fillText('进度仅保存在本机，不含内购充值', DESIGN.W/2, 800);
    ctx.fillText('广告由您自主选择观看，可随时静音', DESIGN.W/2, 835);

    jellyBtn(ctx, DESIGN.W/2 - 220, 1010, 440, 96, theme.accents[0], '我已阅读并同意 · 开始游戏');
    text(ctx, '点击开始即表示同意《用户协议》与《隐私政策》', DESIGN.W/2, 1140, 20, theme.sub, 'center');
  }

  // ---------- 隐私政策全文（菜单内可再次查看）----------
  function drawPrivacy(ctx) {
    ctx.fillStyle = 'rgba(30,28,40,0.55)';
    ctx.fillRect(0, 0, DESIGN.W, DESIGN.H);
    softPanel(ctx, 30, 90, DESIGN.W - 60, 1090, 28);
    text(ctx, '隐私政策', DESIGN.W/2, 160, 42, theme.ink, 'center', 'bold');
    ctx.font = '23px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = theme.sub; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    var y = 240;
    PRIVACY_LINES.forEach(function (ln, i) {
      ctx.fillStyle = i === 0 ? theme.ink : theme.sub;
      ctx.font = (i === 0 ? 'bold ' : '') + '23px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      wrapText(ctx, ln, 70, y, DESIGN.W - 140, 34);
      y += (i === 0 ? 48 : 92);
    });
    jellyBtn(ctx, DESIGN.W/2 - 200, 1150, 400, 72, theme.accents[2], '返回', theme.ink);
  }

  // 简易中文换行（按字符宽度折行）
  function wrapText(ctx, str, x, y, maxW, lineH) {
    var line = '';
    for (var i = 0; i < str.length; i++) {
      var test = line + str[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y); line = str[i]; y += lineH;
      } else { line = test; }
    }
    if (line) ctx.fillText(line, x, y);
  }

  // ---------- 启动 ----------
  function start() {
    loadProgress();
    PF.init();
    PF.initSounds();
    PF.loadMuted();
    PF.onTouch(handleInput);
    // 合规：首次启动先展示健康游戏忠告/适龄提示/隐私摘要，确认后再进入（含签到）
    if (PF.getStorage('room_sort_notice_ok', false) === true) {
      checkSignin();
      if (state !== STATE.SIGN) state = STATE.PLAY;
    } else {
      state = STATE.NOTICE;
    }
    PF.loop(function (dt) { if (frozen) return; update(dt); render(); });
  }

  var frozen = false; // 调试：画面定格

  global.Game = {
    start: start,
    STATE: STATE,
    jump: function (n) { startLevel(n); }, // 调试/测试用
    forceWin: function () { if (state === STATE.PLAY) winGame(); }, // 调试/测试用
    freeze: function () { frozen = true; global.__frozen = true; }, // 调试：画面定格并停帧（供截图）
    forceStuck: function () { // 调试：模拟炸弹破坏不变量后的死局（场上清空+槽里2个不同类）
      if (state !== STATE.PLAY) return;
      sceneItems.forEach(function (it) { if (it.alive) it.alive = false; });
      slots[0] = { catId: 'fruit', catIndex: 0, emoji: '🍎', color: '#FF6B6B' };
      slots[1] = { catId: 'veg', catIndex: 1, emoji: '🥦', color: '#4ECDC4' };
      checkMatches();
    },
    showNotice: function () { state = STATE.NOTICE; }, // 调试/验收：强制显示合规告知页
    showPrivacy: function () { prevStateBeforePrivacy = state; state = STATE.PRIVACY; }, // 调试/验收：强制显示隐私政策
    testRevive: function () { // 调试：模拟满槽失败后复活（验证物品退回场上）
      if (state !== STATE.PLAY) return;
      slots[0] = { catId: 'veg', catIndex: 0, emoji: '🥦', color: '#4ECDC4' };
      slots[1] = { catId: 'fruit', catIndex: 1, emoji: '🍎', color: '#FF6B6B' };
      slots[2] = { catId: 'veg', catIndex: 0, emoji: '🥕', color: '#4ECDC4' };
      slots[3] = { catId: 'fruit', catIndex: 1, emoji: '🍉', color: '#FF6B6B' };
      revive();
    },
    get state() { return state; }
  };
})(typeof wx !== 'undefined' ? globalThis : window);
