/**
 * config.js — 品类、食材、关卡生成、主题、玩法变体
 * 纯数据 + 纯函数，无 wx 依赖
 */
(function (global) {
  'use strict';

  // 设计基准坐标系（竖屏）
  var DESIGN = { W: 750, H: 1334 };

  // 品类定义：颜色 + 图标 + 名称
  var CATEGORIES = [
    { id: 'veg',    name: '蔬菜', color: '#4CAF50', light: '#E8F5E9', emoji: '🥬' },
    { id: 'fruit',  name: '水果', color: '#FF7043', light: '#FFECD9', emoji: '🍎' },
    { id: 'meat',   name: '肉类', color: '#E53935', light: '#FFEBEE', emoji: '🥩' },
    { id: 'drink',  name: '饮品', color: '#1E88E5', light: '#E3F2FD', emoji: '🥤' },
    { id: 'sea',    name: '海鲜', color: '#00ACC1', light: '#E0F7FA', emoji: '🦐' },
    { id: 'snack',  name: '零食', color: '#8E24AA', light: '#F3E5F5', emoji: '🍪' },
    { id: 'daily',  name: '日用', color: '#F57C00', light: '#FFF3E0', emoji: '🧻' },
    { id: 'fruit2', name: '甜品', color: '#D81B60', light: '#FCE4EC', emoji: '🍰' }
  ];

  // 每个品类的食材（emoji + 名称）
  var ITEMS = {
    veg:    [['🥕','胡萝卜'],['🍅','番茄'],['🥦','西兰花'],['🌽','玉米'],['🍆','茄子'],['🥒','黄瓜'],['🌶️','辣椒'],['🧄','大蒜'],['🍄','蘑菇'],['🥬','白菜']],
    fruit:  [['🍎','苹果'],['🍌','香蕉'],['🍇','葡萄'],['🍉','西瓜'],['🍊','橘子'],['🍓','草莓'],['🍑','桃子'],['🥝','猕猴桃'],['🍍','菠萝'],['🍐','梨']],
    meat:   [['🥩','牛肉'],['🍗','鸡腿'],['🥓','培根'],['🍖','排骨'],['🌭','热狗'],['🍔','汉堡'],['🍕','披萨'],['🥪','三明治'],['🌮','塔可'],['🍟','薯条']],
    drink:  [['🥤','汽水'],['🧃','果汁'],['☕','咖啡'],['🍵','茶'],['🍺','啤酒'],['🍷','红酒'],['🥛','牛奶'],['🧋','奶茶'],['💧','矿泉水'],['🍼','奶瓶']],
    sea:    [['🦐','虾'],['🐟','鱼'],['🦀','蟹'],['🦑','鱿鱼'],['🐙','章鱼'],['🦪','生蚝'],['🐠','热带鱼'],['🦞','龙虾'],['🐡','河豚'],['🦈','鲨鱼']],
    snack:  [['🍪','饼干'],['🍫','巧克力'],['🍬','糖果'],['🍿','爆米花'],['🥜','花生'],['🍩','甜甜圈'],['🧁','纸杯蛋糕'],['🍦','冰淇淋'],['🍮','布丁'],['🥨','椒盐卷饼']],
    daily:  [['🧻','纸巾'],['🧼','肥皂'],['🪥','牙刷'],['🧴','洗发水'],['🧹','扫把'],['🧺','篮子'],['🕯️','蜡烛'],['🔦','手电'],['📱','手机'],['🧦','袜子']],
    fruit2: [['🍰','蛋糕'],['🎂','生日蛋糕'],['🧁','奶油'],['🍮','布丁'],['🍯','蜂蜜'],['🍫','巧克力'],['🍦','冰淇淋'],['🍡','团子'],['🥧','派'],['🍥','鱼糕']]
  };

  // ---------- 主题系统：每 10 关换一种美术风格，避免视觉疲劳 ----------
  // decor: 背景漂浮装饰类型
  var THEMES = [
    {
      id: 'candy',  name: '糖果厨房', decor: 'dots',
      bg1: '#FFF6E9', bg2: '#FFEFD9', ink: '#3D3A4B', sub: '#8A8598',
      accents: ['#FF6B6B', '#4ECDC4', '#FFD93D', '#A78BFA', '#FF8E53']
    },
    {
      id: 'forest', name: '森林集市', decor: 'leaf',
      bg1: '#EFF7E4', bg2: '#DCF0D2', ink: '#2E3B2F', sub: '#7A8B76',
      accents: ['#43A047', '#F9A825', '#EF6C00', '#26A69A', '#7CB342']
    },
    {
      id: 'ocean',  name: '海底秘境', decor: 'bubble',
      bg1: '#E3F4FD', bg2: '#CFEBFA', ink: '#163A52', sub: '#6E93A8',
      accents: ['#0288D1', '#00BCD4', '#5C6BC0', '#26C6DA', '#FF7043']
    },
    {
      id: 'space',  name: '星际驿站', decor: 'star',
      bg1: '#1C2340', bg2: '#2A3358', ink: '#F0F2FF', sub: '#9AA6D0',
      accents: ['#7C4DFF', '#FF4081', '#FFD740', '#18FFFF', '#69F0AE']
    },
    {
      id: 'sunset', name: '落日小镇', decor: 'cloud',
      bg1: '#FFF3E0', bg2: '#FFE0D1', ink: '#4A2C2A', sub: '#A5756C',
      accents: ['#FF7043', '#FFB300', '#EC407A', '#8D6E63', '#66BB6A']
    },
    {
      id: 'snow',   name: '雪夜暖灯', decor: 'snow',
      bg1: '#EAF3FA', bg2: '#D9E9F4', ink: '#2B3E50', sub: '#7C93A8',
      accents: ['#4FC3F7', '#EF5350', '#FFCA28', '#81D4FA', '#A5D6A7']
    }
  ];

  // ---------- 玩法变体：每章（10关）一种变化 ----------
  var VARIANTS = [
    { id: 'classic', name: '经典收纳' },
    { id: 'ice',     name: '冰冻挑战' },   // 部分物品被冰封，点两下解冻
    { id: 'timer',   name: '限时风暴' },   // 倒计时，超时失败
    { id: 'ghost',   name: '幽灵搬家' },   // 场上物品周期性换位
    { id: 'mega',    name: '疯狂仓库', scoreMul: 2 }  // 更多品类+更挤+双倍分
  ];

  function chapterOf(level) { return Math.floor((level - 1) / 10); }
  function themeOf(level)   { return THEMES[chapterOf(level) % THEMES.length]; }
  function variantOf(level) { return VARIANTS[chapterOf(level) % VARIANTS.length]; }

  // 关卡配置：根据关卡号生成难度
  function makeLevel(level) {
    var chapter = chapterOf(level);
    var theme = THEMES[chapter % THEMES.length];
    var variant = VARIANTS[chapter % VARIANTS.length];

    // 品类数量 2→4，每 5 关 +1，最多 6
    var catCount = Math.min(2 + Math.floor((level - 1) / 5), 6);
    if (catCount > CATEGORIES.length) catCount = CATEGORIES.length;

    // 每品类组数：早期 2 组起，逐渐 3、4 组
    var groupsPerCat = 2 + Math.floor((level - 1) / 6);
    if (groupsPerCat > 4) groupsPerCat = 4;

    // 暂存槽容量
    var slots = 7;

    // 遮挡强度（物品重叠程度）0→1
    var overlap = Math.min(0.3 + (level - 1) * 0.035, 0.75);

    if (variant.id === 'mega') {
      catCount = Math.min(catCount + 1, CATEGORIES.length);
      overlap = Math.min(overlap + 0.12, 0.85);
    }

    // 生成物品列表：每品类 3 * groupsPerCat 个
    var items = [];
    for (var c = 0; c < catCount; c++) {
      var cat = CATEGORIES[c];
      var pool = ITEMS[cat.id];
      var count = 3 * groupsPerCat;
      for (var g = 0; g < groupsPerCat; g++) {
        for (var k = 0; k < 3; k++) {
          var idx = (g * 3 + k + c) % pool.length;
          items.push({
            catId: cat.id,
            catIndex: c,
            emoji: pool[idx][0],
            name: pool[idx][1],
            color: cat.color
          });
        }
      }
    }

    shuffle(items);

    var lv = {
      level: level,
      chapter: chapter,
      theme: theme,
      variant: variant,
      catCount: catCount,
      groupsPerCat: groupsPerCat,
      slots: slots,
      overlap: overlap,
      items: items,
      totalItems: items.length
    };

    // 变体专属参数
    if (variant.id === 'ice')   lv.iceCount  = Math.min(2 + Math.floor(chapter / 5), 4);   // 冰封物品数
    if (variant.id === 'timer') lv.timeLimit = Math.round(30 + lv.totalItems * 2.2);       // 秒
    if (variant.id === 'ghost') lv.ghostEvery = Math.max(5, 8 - Math.floor(chapter / 5));  // 换位间隔秒

    return lv;
  }

  // 每日挑战：用日期做种子
  function makeDailyLevel(dateStr) {
    var seed = hashStr(dateStr);
    var rng = mulberry32(seed);
    var level = makeLevel(6 + (seed % 5));
    level.variant = VARIANTS[0]; // 每日挑战固定经典规则，公平
    level.theme = THEMES[seed % THEMES.length];
    for (var i = level.items.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = level.items[i]; level.items[i] = level.items[j]; level.items[j] = t;
    }
    level.isDaily = true;
    level.seed = seed;
    return level;
  }

  function shuffle(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  global.GameConfig = {
    DESIGN: DESIGN,
    CATEGORIES: CATEGORIES,
    ITEMS: ITEMS,
    THEMES: THEMES,
    VARIANTS: VARIANTS,
    chapterOf: chapterOf,
    themeOf: themeOf,
    variantOf: variantOf,
    makeLevel: makeLevel,
    makeDailyLevel: makeDailyLevel,
    shuffle: shuffle,
    hashStr: hashStr,
    mulberry32: mulberry32
  };
})(typeof wx !== 'undefined' ? globalThis : window);
