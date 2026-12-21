/**
 * Winter Nordic Christmas Ambience — "冬日暖灯 · 圣诞特别版"
 * Ultra-lightweight, zero-dependency Canvas2D snowfall + seasonal greeting helper.
 * - Theme-aware palette (delicate pearl-slate & champagne gold on light/paper; warm ivory & brass on dark)
 * - Auto-pauses when tab is hidden; respects prefers-reduced-motion
 * - Persists user preference in localStorage (`cet_xmas_snow`)
 */

import { showToast } from './utils.js';

const STORAGE_KEY = 'cet_xmas_snow';

export function getChristmasGreeting(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const day = now.getDate();

  if (month === 12 && day === 25) {
    return {
      pill: '圣诞快乐 · Merry Christmas',
      sub: '岁末常安，灯下每一步都算数'
    };
  }
  if (month === 12 && day === 24) {
    return {
      pill: '平安夜快乐 · Silent Night',
      sub: '明日圣诞，愿你从容奔赴考场'
    };
  }
  if (month === 12 && day < 24) {
    const daysLeft = Math.max(1, 25 - day);
    return {
      pill: `冬日暖灯 · 距圣诞 ${daysLeft} 天`,
      sub: '愿你在书香与微雪中稳步上岸'
    };
  }
  if ((month === 12 && day > 25) || (month === 1 && day <= 6)) {
    return {
      pill: `冬日暖灯 · ${year} 圣诞跨年季`,
      sub: '新岁将启，保持安静而笃定的节奏'
    };
  }
  return {
    pill: '冬日暖灯 · 圣诞特别版',
    sub: 'Merry Christmas & Happy Studying'
  };
}

function getInitialSnowEnabled() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'on' || saved === 'off') return saved === 'on';
  } catch {
    // ignore storage errors
  }
  const prefersReduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return !prefersReduced;
}

function saveSnowEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // ignore storage errors
  }
}

function drawSixPointStarFlake(ctx, x, y, r, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.moveTo(0, 0);
    ctx.lineTo(cos * r, sin * r);
    // Tiny side barbs for crisp Nordic crystal geometry
    const bx = cos * r * 0.58;
    const by = sin * r * 0.58;
    const bLen = r * 0.3;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(angle + 0.85) * bLen, by + Math.sin(angle + 0.85) * bLen);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(angle - 0.85) * bLen, by + Math.sin(angle - 0.85) * bLen);
  }
  ctx.stroke();
  ctx.restore();
}

export function initChristmasTheme() {
  if (document.querySelector('.xmas-snow-canvas')) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'xmas-snow-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let enabled = getInitialSnowEnabled();
  let width = 0;
  let height = 0;
  let dpr = 1;
  let flakes = [];
  let rafId = null;
  let lastTime = 0;
  let t = 0;

  function makeFlake(randomY = true) {
    const isCrystal = Math.random() < 0.28;
    const isGold = Math.random() < 0.16;
    const r = isCrystal ? 3.4 + Math.random() * 3.2 : 1.1 + Math.random() * 2.5;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -12 - Math.random() * 30,
      r,
      speedY: isCrystal ? 11 + Math.random() * 14 : 15 + Math.random() * 24,
      swayAmp: 8 + Math.random() * 18,
      swaySpeed: 0.4 + Math.random() * 0.8,
      phase: Math.random() * Math.PI * 2,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.35,
      alpha: isGold ? 0.32 + Math.random() * 0.24 : 0.28 + Math.random() * 0.38,
      isCrystal,
      isGold
    };
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const targetCount = width < 640 ? 16 : 30;
    if (flakes.length === 0) {
      flakes = Array.from({ length: targetCount }, () => makeFlake(true));
    } else if (flakes.length < targetCount) {
      while (flakes.length < targetCount) flakes.push(makeFlake(true));
    } else if (flakes.length > targetCount) {
      flakes.length = targetCount;
    }
  }

  function frame(ts) {
    if (!enabled || document.hidden) {
      rafId = null;
      return;
    }
    if (!lastTime) lastTime = ts;
    const dt = Math.min(0.05, (ts - lastTime) / 1000);
    lastTime = ts;
    t += dt;

    ctx.clearRect(0, 0, width, height);

    const theme = document.documentElement.getAttribute('data-theme') || 'light';
    const isDark = theme === 'dark';

    for (let i = 0; i < flakes.length; i += 1) {
      const f = flakes[i];
      f.y += f.speedY * dt;
      f.rot += f.rotSpeed * dt;
      const drawX = f.x + Math.sin(t * f.swaySpeed + f.phase) * f.swayAmp;

      if (f.y > height + 16) {
        flakes[i] = makeFlake(false);
        continue;
      }

      const rgb = f.isGold
        ? isDark
          ? '232, 200, 128'
          : '184, 140, 58'
        : isDark
          ? '250, 249, 245'
          : '126, 148, 166';

      const alpha = isDark ? f.alpha : Math.min(0.72, f.alpha * (f.isGold ? 1.05 : 1.0));
      ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.strokeStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.lineWidth = f.isCrystal ? 0.9 : 0;

      if (f.isCrystal) {
        drawSixPointStarFlake(ctx, drawX, f.y, f.r, f.rot);
      } else {
        ctx.beginPath();
        ctx.arc(drawX, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    rafId = window.requestAnimationFrame(frame);
  }

  function syncToggleUi() {
    document.documentElement.setAttribute('data-xmas-snow', enabled ? 'on' : 'off');
    const btn = document.getElementById('btn-snow-toggle');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(enabled));
    btn.classList.toggle('is-active', enabled);
    btn.title = enabled ? '冬日飘雪：已开启（点击暂停）' : '冬日飘雪：已暂停（点击开启）';
  }

  function start() {
    if (!enabled || document.hidden || rafId !== null) return;
    lastTime = 0;
    rafId = window.requestAnimationFrame(frame);
  }

  function stop() {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    ctx.clearRect(0, 0, width, height);
  }

  resize();
  syncToggleUi();
  if (enabled) start();

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 160);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else if (enabled) start();
  });

  const btn = document.getElementById('btn-snow-toggle');
  if (btn) {
    btn.addEventListener('click', () => {
      enabled = !enabled;
      saveSnowEnabled(enabled);
      syncToggleUi();
      if (enabled) {
        start();
        showToast('已开启冬日飘雪 · 祝圣诞快乐');
      } else {
        stop();
        showToast('已暂停飘雪，切换为纯净专注模式');
      }
    });
  }
}
