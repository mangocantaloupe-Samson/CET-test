/**
 * Embossed Wax Seal Achievement Collection & Check-in Poster Stamp Renderer (#10).
 * - Evaluates 10 milestone seals across combined CET-4 & CET-6 progress + Pomodoro sessions
 * - Persists unlocks & selected poster seal in localStorage (`cet_wax_seals_v1`)
 * - Renders sculpted matte-wax SVG emblems for Dashboard, Collection Modal, and Unlock Banner
 * - Notifies Tomato-chan floating badge (`cet:tomato-cheer`) on newly earned seals
 * - Provides high-DPI HTML5 Canvas wax-seal stamping for poster.js
 */

import { store } from './store.js';
import { escapeHtml, formatDateTime, showToast } from './utils.js';

const STORAGE_KEY = 'cet_wax_seals_v1';

export const SEALS_CATALOG = [
  {
    id: 'winter_tryst',
    name: '冬日赴约',
    en: 'WINTER TRYST',
    monogram: '冬',
    desc: '在冬日备考季推开书房之门，于微雪暖灯中启程',
    hint: '十二月或冬日季进入备考站即可获赠',
    wax: '#9e3e36',
    waxDeep: '#6c241e',
    rim: '#e2c27f',
    icon: 'snowflake'
  },
  {
    id: 'first_step',
    name: '破冰启程',
    en: 'FIRST SPARK',
    monogram: '启',
    desc: '完成首次词汇、阅读、写译或听力推进，留下一笔墨迹',
    hint: '完成任意 1 次学习记录',
    wax: '#b86248',
    waxDeep: '#843f2a',
    rim: '#f4dcc7',
    icon: 'spark'
  },
  {
    id: 'vocab_20',
    name: '词海初航',
    en: 'LEXICON PILOT',
    monogram: '词',
    desc: '累计掌握 20 个以上四六级高频核心词',
    hint: '累计标记「已掌握」≥ 20 词',
    wax: '#a87d39',
    waxDeep: '#72511e',
    rim: '#f2e0b6',
    icon: 'book'
  },
  {
    id: 'vocab_100',
    name: '百词斩将',
    en: 'CENTURION',
    monogram: '百',
    desc: '累计掌握 100 个以上核心高频词，底座初成',
    hint: '累计标记「已掌握」≥ 100 词',
    wax: '#2f6859',
    waxDeep: '#1d443a',
    rim: '#d5ebe2',
    icon: 'crown'
  },
  {
    id: 'reading_ace',
    name: '精读寻踪',
    en: 'TEXT SLEUTH',
    monogram: '寻',
    desc: '完成任意一篇真题阅读并取得 80% 以上正确率',
    hint: '单篇真题阅读正确率 ≥ 80%',
    wax: '#9b5740',
    waxDeep: '#6a3524',
    rim: '#f3d8c6',
    icon: 'compass'
  },
  {
    id: 'reading_5',
    name: '卷帙浩繁',
    en: 'SCHOLAR FOLIO',
    monogram: '卷',
    desc: '累计精读完成 5 篇及以上历年真题文章',
    hint: '累计完成 ≥ 5 篇真题阅读',
    wax: '#356f63',
    waxDeep: '#204940',
    rim: '#d7ece5',
    icon: 'folio'
  },
  {
    id: 'listening_set',
    name: '耳聪目明',
    en: 'CLEAR EAR',
    monogram: '听',
    desc: '攻克 3 篇及以上原版考场人声听力精听训练',
    hint: '累计完成 ≥ 3 篇原版听力',
    wax: '#b07b32',
    waxDeep: '#7a5118',
    rim: '#f5e2ba',
    icon: 'wave'
  },
  {
    id: 'writing_craft',
    name: '妙笔生花',
    en: 'FINE QUILL',
    monogram: '笔',
    desc: '在写译工作台完成并存档至少 1 篇实战作品',
    hint: '保存或对比复盘 ≥ 1 篇写译作答',
    wax: '#a94f47',
    waxDeep: '#742f29',
    rim: '#f5d4ce',
    icon: 'quill'
  },
  {
    id: 'streak_7',
    name: '七日长明',
    en: 'SEVEN LAMPS',
    monogram: '明',
    desc: '连续学习打卡满 7 天，节奏如灯火长明',
    hint: '四六级累计连续打卡 ≥ 7 天',
    wax: '#996d2f',
    waxDeep: '#644417',
    rim: '#f6e4bc',
    icon: 'flame'
  },
  {
    id: 'night_owl',
    name: '夜读守灯人',
    en: 'NIGHT LAMP',
    monogram: '灯',
    desc: '在深夜（22:00 – 05:00）静心完成一次完整专注番茄钟',
    hint: '22:00 后完成 1 次番茄钟专注',
    wax: '#3f485e',
    waxDeep: '#232938',
    rim: '#e6cf98',
    icon: 'moon'
  }
];

function loadSealState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        unlocked: parsed?.unlocked && typeof parsed.unlocked === 'object' ? parsed.unlocked : {},
        selectedPosterSeal: typeof parsed?.selectedPosterSeal === 'string' ? parsed.selectedPosterSeal : null,
        pomoCompleted: Number(parsed?.pomoCompleted) || 0,
        nightPomoCompleted: Boolean(parsed?.nightPomoCompleted)
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    unlocked: {},
    selectedPosterSeal: null,
    pomoCompleted: 0,
    nightPomoCompleted: false
  };
}

function saveSealState(st) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
  } catch {
    // ignore storage errors
  }
}

let sealState = loadSealState();
const sealListeners = new Set();

function notifySealListeners() {
  sealListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
}

export function subscribeSeals(fn) {
  sealListeners.add(fn);
  return () => sealListeners.delete(fn);
}

function collectCombinedMetrics() {
  const t4 = store.state.tracks?.cet4 || {};
  const t6 = store.state.tracks?.cet6 || {};
  const tracks = [t4, t6];

  let masteredWords = 0;
  let totalReadingsDone = 0;
  let hasReadingAce = false;
  let totalListeningsDone = 0;
  let totalWritings = 0;
  let totalActivity = 0;

  for (const t of tracks) {
    for (const rec of Object.values(t.srs || {})) {
      if (rec?.level === 'mastered') masteredWords += 1;
    }
    for (const r of Object.values(t.readingProgress || {})) {
      if (r?.completed) {
        totalReadingsDone += 1;
        if (r.total > 0 && r.bestScore / r.total >= 0.8) hasReadingAce = true;
      }
    }
    for (const l of Object.values(t.listeningProgress || {})) {
      if (l?.completed) totalListeningsDone += 1;
    }
    totalWritings += (t.writingHistory || []).length;
    for (const day of Object.values(t.dailyActivity || {})) {
      totalActivity +=
        (day.words || 0) + (day.phrases || 0) + (day.readings || 0) + (day.listenings || 0) + (day.writings || 0);
    }
  }

  const streak = store.getStreakDays(true);
  const month = new Date().getMonth(); // 11 = Dec, 0 = Jan

  return {
    masteredWords,
    totalReadingsDone,
    hasReadingAce,
    totalListeningsDone,
    totalWritings,
    totalActivity,
    streak,
    isWinterSeason: month === 11 || month === 0,
    nightPomoCompleted: sealState.nightPomoCompleted,
    pomoCompleted: sealState.pomoCompleted
  };
}

function checkSealEligibility(id, m) {
  switch (id) {
    case 'winter_tryst':
      return m.isWinterSeason;
    case 'first_step':
      return m.totalActivity >= 1 || m.pomoCompleted >= 1;
    case 'vocab_20':
      return m.masteredWords >= 20;
    case 'vocab_100':
      return m.masteredWords >= 100;
    case 'reading_ace':
      return m.hasReadingAce;
    case 'reading_5':
      return m.totalReadingsDone >= 5;
    case 'listening_set':
      return m.totalListeningsDone >= 3;
    case 'writing_craft':
      return m.totalWritings >= 1;
    case 'streak_7':
      return m.streak >= 7;
    case 'night_owl':
      return m.nightPomoCompleted;
    default:
      return false;
  }
}

export function evaluateSeals({ silent = false } = {}) {
  const m = collectCombinedMetrics();
  const newlyUnlocked = [];
  const now = Date.now();

  for (const seal of SEALS_CATALOG) {
    if (sealState.unlocked[seal.id]) continue;
    if (checkSealEligibility(seal.id, m)) {
      sealState.unlocked[seal.id] = { unlockedAt: now };
      newlyUnlocked.push(seal);
    }
  }

  if (newlyUnlocked.length > 0) {
    if (!sealState.selectedPosterSeal) {
      sealState.selectedPosterSeal = newlyUnlocked[newlyUnlocked.length - 1].id;
    }
    saveSealState(sealState);
    notifySealListeners();

    if (!silent) {
      const topSeal = newlyUnlocked[newlyUnlocked.length - 1];
      showSealUnlockBanner(topSeal);
      window.dispatchEvent(
        new CustomEvent('cet:tomato-cheer', {
          detail: { text: `盖章！拿下「${topSeal.name}」火漆印～` }
        })
      );
    }
  }
  return newlyUnlocked;
}

export function recordPomodoroCompletion() {
  sealState.pomoCompleted = (sealState.pomoCompleted || 0) + 1;
  const hour = new Date().getHours();
  if (hour >= 22 || hour < 5) {
    sealState.nightPomoCompleted = true;
  }
  saveSealState(sealState);
  return evaluateSeals({ silent: false });
}

export function getUnlockedSeals() {
  return SEALS_CATALOG.filter((s) => Boolean(sealState.unlocked[s.id])).map((s) => ({
    ...s,
    unlockedAt: sealState.unlocked[s.id].unlockedAt
  }));
}

export function getSealRecord(id) {
  return sealState.unlocked[id] || null;
}

export function getSelectedPosterSeal() {
  const unlocked = getUnlockedSeals();
  if (!unlocked.length) return null;
  if (sealState.selectedPosterSeal) {
    const found = unlocked.find((s) => s.id === sealState.selectedPosterSeal);
    if (found) return found;
  }
  // Prefer highest earned non-seasonal seal, fallback to latest unlocked
  const nonSeasonal = unlocked.filter((s) => s.id !== 'winter_tryst');
  return nonSeasonal.length ? nonSeasonal[nonSeasonal.length - 1] : unlocked[unlocked.length - 1];
}

export function setSelectedPosterSeal(sealId) {
  if (sealId && !sealState.unlocked[sealId]) return false;
  sealState.selectedPosterSeal = sealId || null;
  saveSealState(sealState);
  notifySealListeners();
  return true;
}

// =========================================================================
// Sculpted Embossed Wax Seal SVG Renderer
// =========================================================================

function iconGlyphSvg(icon, strokeColor) {
  switch (icon) {
    case 'snowflake':
      return `<g stroke="${strokeColor}" stroke-width="1.6" stroke-linecap="round">
        <path d="M32 19v26M19 32h26M22.8 22.8l18.4 18.4M41.2 22.8l-18.4 18.4"/>
        <path d="M32 23l-3-2.5M32 23l3-2.5M32 41l-3 2.5M32 41l3 2.5"/>
      </g>`;
    case 'spark':
      return `<path d="M32 18l3 10.2L45.2 32 35 35.8 32 46l-3-10.2L18.8 32 29 28.2z" fill="${strokeColor}" fill-opacity="0.9"/>`;
    case 'book':
      return `<g stroke="${strokeColor}" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 23h8a3 3 0 0 1 3 3v16a2 2 0 0 0-2-2h-9z"/>
        <path d="M43 23h-8a3 3 0 0 0-3 3v16a2 2 0 0 1 2-2h9z"/>
      </g>`;
    case 'crown':
      return `<path d="M20 39l2.4-13 6.2 5.4L32 22l3.4 9.4 6.2-5.4L44 39z" fill="none" stroke="${strokeColor}" stroke-width="1.7" stroke-linejoin="round"/>`;
    case 'compass':
      return `<g stroke="${strokeColor}" stroke-width="1.6" fill="none">
        <circle cx="32" cy="32" r="11"/>
        <polygon points="36.5,27.5 33.8,33.8 27.5,36.5 30.2,30.2" fill="${strokeColor}" fill-opacity="0.88" stroke="none"/>
      </g>`;
    case 'folio':
      return `<g stroke="${strokeColor}" stroke-width="1.6" fill="none" stroke-linecap="round">
        <rect x="22" y="20" width="20" height="24" rx="2.5"/>
        <path d="M26 27h12M26 32h12M26 37h8"/>
      </g>`;
    case 'wave':
      return `<g stroke="${strokeColor}" stroke-width="1.9" stroke-linecap="round">
        <path d="M22 30v4M27 25v14M32 21v22M37 25v14M42 30v4"/>
      </g>`;
    case 'quill':
      return `<path d="M42 20c-8 1-14 6-17 14l-3 9 9-3c8-3 13-9 11-20zM23 41l12-12" fill="none" stroke="${strokeColor}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'flame':
      return `<path d="M32 19c4 5.5 8 9.2 8 15a8 8 0 1 1-16 0c0-4 2.2-6.8 4.4-9.8.6 2.5 1.8 3.6 3.6 3.6-1-3.5-1-6 0-8.8z" fill="none" stroke="${strokeColor}" stroke-width="1.7" stroke-linejoin="round"/>`;
    case 'moon':
    default:
      return `<path d="M36 21a11 11 0 1 0 7.2 18.2A9.2 9.2 0 1 1 36 21z" fill="none" stroke="${strokeColor}" stroke-width="1.7" stroke-linejoin="round"/>`;
  }
}

export function renderWaxSealSvg(seal, { unlocked = true, size = 56 } = {}) {
  const fillMain = unlocked ? seal.wax : 'var(--bg-hover)';
  const fillDeep = unlocked ? seal.waxDeep : 'var(--border-strong)';
  const rim = unlocked ? seal.rim : 'var(--text-tertiary)';
  const uid = `wax-${seal.id}-${Math.random().toString(36).slice(2, 6)}`;

  // Organic scalloped wax stamp silhouette
  const waxPath =
    'M32 3.2 C36.4 3.0 39.2 5.4 43.2 6.8 C47.3 8.2 51.6 9.8 54.0 13.4 C56.5 17.0 56.8 21.4 58.2 25.4 C59.6 29.3 61.1 33.2 59.5 37.3 C58.0 41.3 55.2 44.3 53.0 47.9 C50.8 51.4 48.2 55.4 44.1 57.2 C40.1 59.0 35.8 59.6 31.5 60.4 C27.2 61.2 22.8 59.6 19.0 57.4 C15.2 55.2 12.6 51.6 10.2 48.0 C7.8 44.3 5.2 41.0 4.3 36.8 C3.4 32.5 4.8 28.2 6.0 24.0 C7.2 19.9 8.2 15.2 11.4 12.1 C14.6 8.9 19.2 7.8 23.3 6.0 C26.6 4.5 28.8 3.3 32 3.2 Z';

  return `
    <svg class="wax-seal-svg ${unlocked ? 'is-unlocked' : 'is-locked'}" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}" cx="35%" cy="28%" r="72%">
          <stop offset="0%" stop-color="${fillMain}" stop-opacity="${unlocked ? '1' : '0.65'}"/>
          <stop offset="100%" stop-color="${fillDeep}" stop-opacity="${unlocked ? '1' : '0.45'}"/>
        </radialGradient>
      </defs>
      <path d="${waxPath}" fill="url(#${uid})"/>
      <circle cx="32" cy="32" r="22.5" stroke="${rim}" stroke-opacity="${unlocked ? '0.48' : '0.28'}" stroke-width="1.2"/>
      <circle cx="32" cy="32" r="19.5" stroke="${rim}" stroke-opacity="${unlocked ? '0.28' : '0.18'}" stroke-width="0.9" stroke-dasharray="2.4 2.2"/>
      ${iconGlyphSvg(seal.icon, rim)}
    </svg>
  `;
}

// =========================================================================
// High-DPI Canvas Wax Seal Stamp for Check-in Poster (poster.js)
// =========================================================================

export function drawWaxSealOnCanvas(ctx, cx, cy, radius, seal) {
  if (!ctx || !seal) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.14); // authentic hand-stamped tilt

  // Soft wax drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(20, 14, 10, 0.28)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 6;

  // Organic uneven molten wax contour
  ctx.beginPath();
  const lobes = 14;
  for (let i = 0; i <= 96; i += 1) {
    const a = (i / 96) * Math.PI * 2;
    const wobble = 1 + 0.045 * Math.sin(a * lobes + 0.6) + 0.025 * Math.cos(a * 5 - 0.3);
    const r = radius * wobble;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const grad = ctx.createRadialGradient(-radius * 0.28, -radius * 0.28, radius * 0.1, 0, 0, radius * 1.12);
  grad.addColorStop(0, seal.wax);
  grad.addColorStop(1, seal.waxDeep);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();

  // Recessed inner bevel ring
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.77, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 245, 226, 0.36)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.67, 0, Math.PI * 2);
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(255, 245, 226, 0.28)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.setLineDash([]);

  // Center embossed monogram character
  ctx.fillStyle = seal.rim || '#f4e4c4';
  ctx.font = `500 ${Math.round(radius * 0.56)}px "Newsreader", "Songti SC", "STSong", Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(seal.monogram || '印', 0, -radius * 0.06);

  // Fine subtitle below monogram
  ctx.font = `600 ${Math.round(radius * 0.17)}px Inter, -apple-system, "PingFang SC", sans-serif`;
  ctx.fillStyle = 'rgba(255, 248, 234, 0.86)';
  ctx.fillText(seal.name, 0, radius * 0.38);

  ctx.restore();
}

// =========================================================================
// Matte-Brass Shimmer Unlock Banner (Non-blocking Top-Right)
// =========================================================================

let bannerTimer = null;

export function showSealUnlockBanner(seal) {
  if (!seal) return;
  const old = document.getElementById('seal-unlock-banner');
  if (old) old.remove();
  if (bannerTimer) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }

  const el = document.createElement('button');
  el.type = 'button';
  el.id = 'seal-unlock-banner';
  el.className = 'seal-unlock-banner';
  el.setAttribute('aria-label', `解锁新火漆印章：${seal.name}，点击查看图鉴`);
  el.innerHTML = `
    <span class="seal-unlock-shimmer" aria-hidden="true"></span>
    <span class="seal-unlock-emblem">${renderWaxSealSvg(seal, { unlocked: true, size: 42 })}</span>
    <span class="seal-unlock-copy">
      <span class="seal-unlock-kicker">解锁压花火漆印章</span>
      <strong class="seal-unlock-name">${escapeHtml(seal.name)} · ${escapeHtml(seal.en)}</strong>
      <span class="seal-unlock-desc">${escapeHtml(seal.desc)}</span>
    </span>
  `;

  el.addEventListener('click', () => {
    el.remove();
    openSealsModal();
  });

  document.body.appendChild(el);
  bannerTimer = window.setTimeout(() => {
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 260);
    bannerTimer = null;
  }, 4400);
}

// =========================================================================
// Wax Seal Collection Modal (Inspect & Pin Poster Seal)
// =========================================================================

export function openSealsModal() {
  let modal = document.getElementById('seals-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'seals-modal';
    modal.className = 'modal-backdrop';
    modal.hidden = true;
    document.body.appendChild(modal);
  }

  const renderInner = () => {
    const unlockedList = getUnlockedSeals();
    const selected = getSelectedPosterSeal();

    modal.innerHTML = `
      <div class="modal-dialog seals-dialog" role="dialog" aria-modal="true" aria-label="压花火漆印章图鉴">
        <div class="modal-head">
          <div>
            <h3 style="margin:0;font-family:var(--font-display);font-size:21px;font-weight:400;">压花火漆印章图鉴</h3>
            <div style="font-size:12.5px;color:var(--text-tertiary);margin-top:2px;">已收集 ${unlockedList.length} / ${SEALS_CATALOG.length} 枚 · 选定的印章将自动压印在今日打卡海报右下角</div>
          </div>
          <button type="button" class="btn btn-sm btn-subtle" id="btn-seals-close">关闭</button>
        </div>

        <div class="seals-modal-grid">
          ${SEALS_CATALOG.map((seal) => {
            const rec = getSealRecord(seal.id);
            const unlocked = Boolean(rec);
            const isSelected = Boolean(unlocked && selected && selected.id === seal.id);
            return `
              <article class="seal-card has-sheen ${unlocked ? 'is-unlocked' : 'is-locked'} ${isSelected ? 'is-selected' : ''}">
                <div class="seal-card-top">
                  ${renderWaxSealSvg(seal, { unlocked, size: 58 })}
                  ${
                    isSelected
                      ? '<span class="badge badge--accent">海报印章</span>'
                      : unlocked
                        ? '<span class="badge badge--success">已解锁</span>'
                        : '<span class="badge">未解锁</span>'
                  }
                </div>
                <div class="seal-card-title">${escapeHtml(seal.name)}</div>
                <div class="seal-card-en">${escapeHtml(seal.en)}</div>
                <p class="seal-card-desc">${escapeHtml(unlocked ? seal.desc : seal.hint)}</p>
                <div class="seal-card-foot">
                  ${
                    unlocked
                      ? `<span class="seal-card-date">${escapeHtml(formatDateTime(rec.unlockedAt).slice(0, 10))}</span>
                         <button type="button" class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-subtle'}" data-pin-seal="${escapeHtml(seal.id)}">${isSelected ? '已盖在海报' : '设为海报印章'}</button>`
                      : `<span class="seal-card-date">继续学习解锁</span>`
                  }
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    `;

    modal.querySelector('#btn-seals-close')?.addEventListener('click', close);
    modal.querySelectorAll('[data-pin-seal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.getAttribute('data-pin-seal');
        if (setSelectedPosterSeal(sid)) {
          const found = SEALS_CATALOG.find((s) => s.id === sid);
          showToast(`已将「${found?.name || ''}」设为打卡海报火漆印章`);
          renderInner();
        }
      });
    });
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  const close = () => {
    document.removeEventListener('keydown', onKeyDown);
    modal.onclick = null;
    modal.hidden = true;
    modal.innerHTML = '';
  };

  renderInner();
  modal.hidden = false;
  document.addEventListener('keydown', onKeyDown);
  modal.onclick = (e) => {
    if (e.target === modal) close();
  };
}
