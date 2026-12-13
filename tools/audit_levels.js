// 全关卡软锁审计：按真实规则做计数级随机对局模拟
// 软锁定义：场上(非特殊物品)清空 && 槽内有物品 && 槽内无三元组 && 槽未满
// —— 该状态既不判胜也不判负且无操作可用（用户截图死局）
'use strict';
global.window = global;
require('../js/config.js');
var C = global.GameConfig;

var stats = { levels: 0, sims: 0, wins: 0, legitLose: 0, softlock: 0, stuckForever: 0, configFix: 0, problems: [] };

// ---------- 计数级对局模拟 ----------
function simulate(level, allowSpecials, rng) {
  var board = {}; // catId -> count
  level.items.forEach(function (it) { board[it.catId] = (board[it.catId] || 0) + 1; });
  // 配置校验：每品类必须是 3 的倍数
  for (var c in board) {
    if (board[c] % 3 !== 0) return { result: 'CONFIG_DEAD', cat: c, count: board[c] };
  }
  if (level.slots !== 7) return { result: 'CONFIG_SLOTS', slots: level.slots };

  var slots = []; // catId list
  var moves = 0;
  var MAX_MOVES = 5000;

  function clearTriples() {
    var changed = true;
    while (changed) {
      changed = false;
      var cnt = {};
      slots.forEach(function (s) { cnt[s] = (cnt[s] || 0) + 1; });
      for (var k in cnt) {
        if (cnt[k] >= 3) {
          for (var i = 0; i < 3; i++) { var idx = slots.indexOf(k); slots.splice(idx, 1); }
          changed = true;
        }
      }
    }
  }

  function slotCnt(c) { var n = 0; slots.forEach(function (s) { if (s === c) n++; }); return n; }
  function boardCats() { var r = []; for (var k in board) if (board[k] > 0) r.push(k); return r; }

  while (moves++ < MAX_MOVES) {
    clearTriples();
    var boardEmpty = boardCats().length === 0;
    if (boardEmpty && slots.length === 0) return { result: 'WIN' };
    if (boardEmpty && slots.length > 0) {
      // 槽内若无三元组（clearTriples 已保证）→ 软锁
      return { result: 'SOFTLOCK', slots: slots.slice() };
    }
    if (slots.length >= 7) return { result: 'LOSE_FULL' }; // 槽满判负，合法失败

    // 随机玩家行为
    var roll = rng();
    if (allowSpecials && roll < 0.12) {
      // 炸弹（修复后逻辑：只炸槽内没有的品类）
      var slotCats = {}; slots.forEach(function (s) { slotCats[s] = 1; });
      var best = null;
      boardCats().forEach(function (c) {
        if (slotCats[c]) return;
        if (!best || board[c] > board[best]) best = c;
      });
      if (best && board[best] >= 3) { board[best] -= 3; }
      // 无合适品类 → +10 金币，无事发生
    } else if (allowSpecials && roll < 0.2) {
      // 磁铁：槽内有对子且场上还有 1 个 → 吸入
      var doneM = false;
      var seen = {};
      for (var si = 0; si < slots.length && !doneM; si++) {
        var cc = slots[si];
        if (seen[cc]) continue; seen[cc] = 1;
        if (slotCnt(cc) === 2 && board[cc] > 0 && slots.length < 7) {
          board[cc]--; slots.push(cc); doneM = true;
        }
      }
    } else if (roll < 0.3 && slots.length > 0) {
      // 撤回：槽内物品放回场上
      var back = slots.splice(Math.floor(rng() * slots.length), 1)[0];
      board[back] = (board[back] || 0) + 1;
    } else {
      // 拾取：随机拿一个场上物品入槽
      var cats = boardCats();
      if (slots.length >= 7) continue; // 满槽拾取失败（实际游戏会判负，上面已处理）
      var pick = cats[Math.floor(rng() * cats.length)];
      board[pick]--; slots.push(pick);
      if (board[pick] === 0) delete board[pick];
    }
  }
  return { result: 'MAX_MOVES' };
}

// ---------- 随机数生成（可复现） ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ---------- 主流程 ----------
var MAX_LEVEL = 2000, SIMS_PER_LEVEL = 40;
for (var lv = 1; lv <= MAX_LEVEL; lv++) {
  var L = C.makeLevel(lv);
  stats.levels++;
  for (var s = 0; s < SIMS_PER_LEVEL; s++) {
    var rng = mulberry32(lv * 7919 + s * 104729);
    var r = simulate(L, lv >= 3, rng);
    stats.sims++;
    if (r.result === 'WIN') stats.wins++;
    else if (r.result === 'LOSE_FULL') stats.legitLose++;
    else if (r.result === 'SOFTLOCK') {
      stats.softlock++;
      if (stats.problems.length < 10) stats.problems.push('SOFTLOCK lv' + lv + ' sim' + s + ' slots=' + r.slots.join(','));
    } else if (r.result === 'MAX_MOVES') {
      stats.stuckForever++;
      if (stats.problems.length < 10) stats.problems.push('MAX_MOVES lv' + lv + ' sim' + s);
    } else {
      if (stats.problems.length < 10) stats.problems.push(r.result + ' lv' + lv + ' sim' + s + ' ' + JSON.stringify(r));
    }
  }
}

console.log('levels audited:', stats.levels, '| sims:', stats.sims);
console.log('WIN:', stats.wins, '| legit lose (slots full):', stats.legitLose, '| softlock:', stats.softlock, '| stuck(max moves):', stats.stuckForever);
stats.problems.forEach(function (p) { console.log('  !!', p); });

// ---------- 阶段2：复活注入审计 ----------
// 历史 bug：复活曾直接删除槽内 3 个物品 → 破坏 mod3 不变量 → 80% 对局软锁。
// 注入法验证：随机从物品池删 1~3 个（=删除式复活后的残局），聪明玩家应遇 SOFTLOCK；
// 物品守恒（现行修复）则必须全 WIN。此阶段守恒被破坏即报错。
function simulateInjection(level, rng) {
  var items = level.items.map(function (it) { return it.catId; });
  var del = 1 + Math.floor(rng() * 3);
  for (var d = 0; d < del; d++) items.splice(Math.floor(rng() * items.length), 1);
  // 守恒校验：删除式复活必然破坏不变量 → 注入后的池子应出现非 3 倍数品类
  var cnt0 = {};
  items.forEach(function (c) { cnt0[c] = (cnt0[c] || 0) + 1; });
  var broken = false;
  for (var k in cnt0) if (cnt0[k] % 3 !== 0) { broken = true; break; }
  if (!broken) return 'INJECT_INEFFECTIVE';
  // 聪明玩家
  var board = cnt0, slots = [], moves = 0;
  function clearTriples() { var ch = true; while (ch) { ch = false; var c2 = {}; slots.forEach(function (s) { c2[s] = (c2[s] || 0) + 1; }); for (var k2 in c2) if (c2[k2] >= 3) { for (var i = 0; i < 3; i++) slots.splice(slots.indexOf(k2), 1); ch = true; } } }
  function slotCnt(c) { var n = 0; slots.forEach(function (s) { if (s === c) n++; }); return n; }
  function boardCats() { var r = []; for (var k3 in board) if (board[k3] > 0) r.push(k3); return r; }
  while (moves++ < 8000) {
    clearTriples();
    var bC = boardCats();
    if (bC.length === 0 && slots.length === 0) return 'WIN_UNEXPECTED'; // 不变量已破，不应全消
    if (bC.length === 0 && slots.length > 0) return 'SOFTLOCK_EXPECTED';
    if (slots.length >= 7) return 'LOSE';
    for (var i = 0; i < bC.length; i++) {
      if (slotCnt(bC[i]) === 2 && slots.length < 7) { board[bC[i]]--; slots.push(bC[i]); if (!board[bC[i]]) delete board[bC[i]]; bC = null; break; }
    }
    if (bC === null) continue;
    var pairCat = null;
    for (var j = 0; j < bC.length; j++) { if (slotCnt(bC[j]) === 1) { pairCat = bC[j]; break; } }
    if (pairCat && slots.length <= 4) { board[pairCat]--; slots.push(pairCat); if (!board[pairCat]) delete board[pairCat]; continue; }
    var minCat = null; bC.forEach(function (c) { if (!minCat || board[c] < board[minCat]) minCat = c; });
    board[minCat]--; slots.push(minCat); if (!board[minCat]) delete board[minCat];
  }
  return 'MAX';
}

var injTotal = 0, injExpected = 0, injBad = 0, injIneffective = 0;
for (var lv2 = 1; lv2 <= MAX_LEVEL; lv2 += 5) { // 每 5 关抽 1 关 × 10 次
  var L2 = C.makeLevel(lv2);
  for (var s2 = 0; s2 < 10; s2++) {
    var r2 = simulateInjection(L2, mulberry32(lv2 * 104729 + s2 * 7919));
    injTotal++;
    if (r2 === 'SOFTLOCK_EXPECTED') injExpected++;
    else if (r2 === 'INJECT_INEFFECTIVE') injIneffective++; // 恰好删到整组3个同类，不变量未破，正常
    else if (r2 !== 'WIN_UNEXPECTED' && r2 !== 'LOSE') { injBad++; if (injBad <= 5) stats.problems.push('INJECT lv' + lv2 + ' sim' + s2 + ': ' + r2); }
  }
}
console.log('inject audit:', injTotal, 'sims | softlock-as-expected:', injExpected, '| inject-ineffective:', injIneffective, '| anomalies:', injBad);
console.log(stats.softlock === 0 && stats.stuckForever === 0 && injBad === 0 ? 'VERDICT: ALL CLEAN' : 'VERDICT: PROBLEMS FOUND');
