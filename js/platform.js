/**
 * platform.js — 微信小游戏 / 浏览器 双环境适配层
 * 屏蔽 wx.* 与 DOM 差异，向游戏层提供统一接口
 */
(function (global) {
  'use strict';

  var IS_WX = (typeof wx !== 'undefined' && typeof wx.createCanvas === 'function');
  var DESIGN = global.GameConfig.DESIGN;

  var canvas, ctx, screenW, screenH, dpr, scale, offsetX, offsetY;

  function init() {
    if (IS_WX) {
      canvas = wx.createCanvas();
      var info = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync());
      screenW = info.windowWidth;
      screenH = info.windowHeight;
      dpr = info.pixelRatio || 1;
      canvas.width = screenW * dpr;
      canvas.height = screenH * dpr;
    } else {
      canvas = document.getElementById('gameCanvas') || document.createElement('canvas');
      if (!canvas.parentNode) document.body.appendChild(canvas);
      screenW = window.innerWidth;
      screenH = window.innerHeight;
      dpr = window.devicePixelRatio || 1;
      canvas.width = screenW * dpr;
      canvas.height = screenH * dpr;
      canvas.style.width = screenW + 'px';
      canvas.style.height = screenH + 'px';
      canvas.style.display = 'block';
      canvas.style.touchAction = 'none';
    }
    ctx = canvas.getContext('2d');
    calcScale();
    return { canvas: canvas, ctx: ctx };
  }

  function calcScale() {
    // 等比缩放铺满，居中（contain：完整显示设计区域）
    scale = Math.min(screenW / DESIGN.W, screenH / DESIGN.H);
    offsetX = (screenW - DESIGN.W * scale) / 2;
    offsetY = (screenH - DESIGN.H * scale) / 2;
  }

  function beginFrame() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, screenW, screenH);
    ctx.fillStyle = '#111318';
    ctx.fillRect(0, 0, screenW, screenH);
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
  }

  function endFrame() { ctx.restore(); }

  // 触摸/点击事件 → 设计坐标
  function onTouch(handler) {
    if (IS_WX) {
      wx.onTouchStart(function (e) {
        var t = e.touches[0];
        handler(toDesign(t.clientX, t.clientY), 'start');
      });
      wx.onTouchEnd(function (e) {
        var t = e.changedTouches[0];
        handler(toDesign(t.clientX, t.clientY), 'end');
      });
      wx.onTouchMove(function (e) {
        var t = e.touches[0];
        handler(toDesign(t.clientX, t.clientY), 'move');
      });
    } else {
      function pos(e) {
        var r = canvas.getBoundingClientRect();
        var cx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
        var cy = (e.touches ? e.touches[0].clientY : e.clientY) - r.top;
        return toDesign(cx, cy);
      }
      canvas.addEventListener('pointerdown', function (e) { e.preventDefault(); handler(pos(e), 'start'); });
      canvas.addEventListener('pointerup', function (e) { e.preventDefault(); handler(pos(e), 'end'); });
      canvas.addEventListener('pointermove', function (e) { e.preventDefault(); handler(pos(e), 'move'); });
    }
  }

  function toDesign(x, y) {
    return { x: (x - offsetX) / scale, y: (y - offsetY) / scale };
  }

  // 存储
  function getStorage(key, def) {
    try {
      var v = IS_WX ? wx.getStorageSync(key) : localStorage.getItem(key);
      if (v === '' || v === null || v === undefined) return def;
      return typeof v === 'string' ? JSON.parse(v) : v;
    } catch (e) { return def; }
  }
  function setStorage(key, val) {
    try {
      var s = typeof val === 'string' ? val : JSON.stringify(val);
      if (IS_WX) wx.setStorageSync(key, s); else localStorage.setItem(key, s);
    } catch (e) {}
  }

  // 震动反馈
  function vibrate(heavy) {
    if (IS_WX) {
      if (heavy) wx.vibrateLong && wx.vibrateLong(); else wx.vibrateShort && wx.vibrateShort({ type: 'light' });
    } else if (navigator.vibrate) {
      navigator.vibrate(heavy ? 40 : 15);
    }
  }

  // 音效：优先播放 audio/ 下真实音频文件（CC0/自产，见 README），失败回落到程序化合成
  var audioCtx = null;
  var muted = false;

  function ensureAudio() {
    if (audioCtx) return true;
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return false;
    try { audioCtx = new AC(); } catch (e) { return false; }
    return true;
  }

  function tone(freq, dur, type, vol, delay, endFreq) {
    if (muted || IS_WX) return;
    if (!ensureAudio()) return;
    try {
      var t0 = audioCtx.currentTime + (delay || 0);
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(vol || 0.08, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(t0); osc.stop(t0 + dur + 0.02);
    } catch (e) {}
  }

  // 文件音效层
  var SFX_NAMES = ['pick', 'match', 'combo', 'error', 'win', 'lose', 'ice', 'tick', 'ghost', 'coin', 'flip', 'unlock'];
  var fileSounds = {};   // name -> { audio | wxCtx, ok }
  var filesReady = false;

  function initSounds() {
    if (filesReady) return;
    filesReady = true;
    SFX_NAMES.forEach(function (name) {
      try {
        if (IS_WX) {
          var c = wx.createInnerAudioContext({ useWebAudioImplement: true });
          c.src = 'audio/' + name + '.wav';
          c.volume = 0.85;
          fileSounds[name] = { wxCtx: c, ok: true };
        } else {
          var a = new global.Audio('audio/' + name + '.wav');
          a.preload = 'auto';
          fileSounds[name] = { audio: a, ok: true };
        }
      } catch (e) { fileSounds[name] = { ok: false }; }
    });
  }

  // 合成回落（文件缺失/播放失败时）
  var FALLBACK = {
    pick:  function () { tone(620, 0.07, 'sine', 0.07, 0, 880); },
    match: function () { [523, 659, 784].forEach(function (f, i) { tone(f, 0.16, 'triangle', 0.07, i * 0.05); }); },
    combo: function (n) {
      var base = 440 * Math.pow(1.06, Math.min(n || 1, 10));
      [1, 1.25, 1.5].forEach(function (m, i) { tone(base * m, 0.14, 'square', 0.05, i * 0.06); });
    },
    error: function () { tone(200, 0.22, 'sawtooth', 0.07, 0, 90); },
    win:   function () { [523, 659, 784, 1047, 784, 1319].forEach(function (f, i) { tone(f, 0.2, 'triangle', 0.08, i * 0.11); }); },
    lose:  function () { [392, 330, 262, 196].forEach(function (f, i) { tone(f, 0.25, 'sine', 0.08, i * 0.14); }); },
    ice:   function () { tone(1400, 0.06, 'square', 0.05); tone(900, 0.09, 'square', 0.04, 0.05, 300); },
    tick:  function () { tone(1200, 0.05, 'square', 0.05); },
    ghost: function () { tone(400, 0.3, 'sine', 0.06, 0, 180); tone(500, 0.25, 'sine', 0.05, 0.12, 220); },
    coin:  function () { tone(1319, 0.09, 'triangle', 0.07); tone(1568, 0.14, 'triangle', 0.06, 0.08); },
    flip:  function () { tone(900, 0.05, 'square', 0.05, 0, 500); },
    unlock:function () { tone(700, 0.06, 'square', 0.05); tone(1050, 0.08, 'triangle', 0.05, 0.07); }
  };

  function playSound(name, arg) {
    if (muted) return;
    var f = fileSounds[name];
    if (f && f.ok) {
      try {
        if (f.wxCtx) { f.wxCtx.stop(); f.wxCtx.play(); }
        else { f.audio.currentTime = 0; f.audio.play().catch(function () { FALLBACK[name] && FALLBACK[name](arg); }); }
        return;
      } catch (e) { /* 落到回落 */ }
    }
    FALLBACK[name] && FALLBACK[name](arg);
  }

  function loadMuted() {
    muted = getStorage('room_sort_muted', false) === true;
  }
  function toggleMuted() {
    muted = !muted;
    setStorage('room_sort_muted', muted);
    return muted;
  }

  var SOUNDS = {};
  SFX_NAMES.forEach(function (name) {
    SOUNDS[name] = function (arg) { playSound(name, arg); };
  });

  // 帧循环
  function loop(fn) {
    if (IS_WX) {
      var last = Date.now();
      function step() {
        var now = Date.now();
        var dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        fn(dt);
        // 微信小游戏用 requestAnimationFrame  polyfill
        (global.requestAnimationFrame || function(cb){ setTimeout(cb, 16); })(step);
      }
      step();
    } else {
      var last2 = performance.now();
      function step2(t) {
        if (global.__frozen) return; // 调试定格：彻底停止 rAF 链，页面空闲（可截图）
        var dt = Math.min((t - last2) / 1000, 0.05);
        last2 = t;
        fn(dt);
        requestAnimationFrame(step2);
      }
      requestAnimationFrame(step2);
    }
  }

  // 分享（微信）
  function share(title, imageUrl) {
    if (IS_WX) {
      try {
        wx.shareAppMessage && wx.shareAppMessage({ title: title, imageUrl: imageUrl || '' });
      } catch (e) {}
    }
  }

  global.Platform = {
    IS_WX: IS_WX,
    init: init,
    beginFrame: beginFrame,
    endFrame: endFrame,
    onTouch: onTouch,
    getStorage: getStorage,
    setStorage: setStorage,
    vibrate: vibrate,
    sounds: SOUNDS,
    initSounds: initSounds,
    loadMuted: loadMuted,
    toggleMuted: toggleMuted,
    loop: loop,
    share: share,
    get canvas() { return canvas; },
    get ctx() { return ctx; },
    get scale() { return scale; },
    get offsetX() { return offsetX; },
    get offsetY() { return offsetY; },
    get muted() { return muted; }
  };
})(typeof wx !== 'undefined' ? globalThis : window);
