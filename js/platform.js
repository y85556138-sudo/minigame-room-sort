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

  // 音效（WebAudio 程序化生成，无需素材）
  var audioCtx = null;
  function beep(freq, dur, type, vol) {
    try {
      if (IS_WX) {
        // 微信环境用 InnerAudioContext 较繁琐，简化：静默（可后续接音频文件）
        return;
      }
      if (!audioCtx) {
        var AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return;
        audioCtx = new AC();
      }
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(vol || 0.08, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + (dur || 0.1));
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(); osc.stop(audioCtx.currentTime + (dur || 0.1));
    } catch (e) {}
  }

  var SOUNDS = {
    pick:   function () { beep(520, 0.08, 'sine', 0.06); },
    match:  function () { beep(660, 0.12, 'triangle', 0.09); setTimeout(function(){ beep(880, 0.14, 'triangle', 0.08); }, 70); },
    combo:  function () { beep(784, 0.1, 'square', 0.05); setTimeout(function(){ beep(1047, 0.12, 'square', 0.05); }, 60); setTimeout(function(){ beep(1319, 0.16, 'square', 0.05); }, 120); },
    error:  function () { beep(180, 0.2, 'sawtooth', 0.07); },
    win:    function () { [523,659,784,1047].forEach(function(f,i){ setTimeout(function(){ beep(f,0.18,'triangle',0.08); }, i*100); }); },
    lose:   function () { [400,330,262].forEach(function(f,i){ setTimeout(function(){ beep(f,0.22,'sine',0.08); }, i*130); }); }
  };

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
    loop: loop,
    share: share,
    get canvas() { return canvas; },
    get ctx() { return ctx; },
    get scale() { return scale; },
    get offsetX() { return offsetX; },
    get offsetY() { return offsetY; }
  };
})(typeof wx !== 'undefined' ? globalThis : window);
