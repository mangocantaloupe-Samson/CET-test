/**
 * Main Entrypoint for CET-4 / CET-6 One-Stop Immersive Study Platform.
 * Dynamically loads & caches both CET-4 (./data/cet4/) and CET-6 (./data/) datasets,
 * orchestrates instant dual-track switching, global Pomodoro timer, 3-way theme switcher,
 * US/UK accent selector, Cmd/Ctrl+K Command Palette, Check-in Poster modal, and live badges.
 */

import { store, TRACK_META } from './store.js';
import { daysUntil, formatClock, playSoftChime, showToast, stopSpeech } from './utils.js';
import { createCommandPalette } from './palette.js';
import { openCheckinPosterModal } from './poster.js?v=20261225studio8';
import { initChristmasTheme } from './christmas.js';
import {
  initCircadianLighting,
  initSpecularSheen,
  runViewTransition,
  triggerTrackRipple
} from './effects.js?v=20261225studio8';
import { ambience } from './ambience.js?v=20261225studio8';
import { evaluateSeals, openSealsModal, recordPomodoroCompletion } from './seals.js?v=20261225studio8';
import { renderDashboard } from './modules/dashboard.js?v=20261225studio8';
import { renderVocabulary } from './modules/vocabulary.js?v=20261225studio8';
import { renderReading } from './modules/reading.js?v=20261225studio8';
import { renderWriting } from './modules/writing.js?v=20261225studio8';
import { renderListening } from './modules/listening.js?v=20261225studio8';
import { renderNotebook } from './modules/notebook.js?v=20261225studio8';

const ROUTES = {
  dashboard: { title: '总览看板', render: renderDashboard },
  vocabulary: { title: '核心词汇', render: renderVocabulary },
  reading: { title: '真题阅读', render: renderReading },
  writing: { title: '写作与翻译', render: renderWriting },
  listening: { title: '听力精听', render: renderListening },
  notebook: { title: '生词与设置', render: renderNotebook }
};

function createEmptyDatasets() {
  return {
    words: [],
    readings: [],
    writingTranslation: { writing_tasks: [], translation_tasks: [], templates: [], golden_sentences: [], upgrades: [] },
    translationPhrases: [],
    listening: []
  };
}

const appState = {
  route: 'dashboard',
  account: null,
  trackDatasets: {
    cet4: null,
    cet6: null
  },
  cleanupFns: [],
  activeKeyHandler: null
};

// =========================================================================
// Global Pomodoro Timer (never interrupted across module or track switches)
// =========================================================================

const POMO_FAB_POS_KEY = 'cet_pomo_fab_pos_v1';
const POMO_FAB_HIDDEN_KEY = 'cet_pomo_fab_hidden_v1';
const POMO_RING_R = 29;
const POMO_RING_CIRC = 2 * Math.PI * POMO_RING_R;
const POMO_IDLE_GIF = './assets/tomato-idle.gif';
const POMO_STUDY_GIF = './assets/tomato-study.gif';

const pomo = {
  phase: 'focus',
  remaining: (store.state.pomodoro?.focusMin || 25) * 60,
  running: false,
  minimized: false,
  fabHidden: loadFabHidden(),
  intervalId: null,
  tuckTimerId: null,
  bubbleTimerId: null,
  breathTick: 0
};

function getBreathStepCopy(tick) {
  const sec = ((tick % 14) + 14) % 14;
  if (sec < 4) return `吸气 ${4 - sec}s · 跟着光环眨眼放松`;
  if (sec < 8) return `屏息 ${8 - sec}s · 轻舒肩颈`;
  return `缓呼 ${14 - sec}s · 远眺片刻`;
}

function loadFabHidden() {
  try {
    return localStorage.getItem(POMO_FAB_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function saveFabHidden(hidden) {
  try {
    localStorage.setItem(POMO_FAB_HIDDEN_KEY, hidden ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function preloadTomatoGifs() {
  try {
    [POMO_IDLE_GIF, POMO_STUDY_GIF].forEach((src) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  } catch {
    // ignore
  }
}

function getPomoTotalSeconds() {
  const mins = pomo.phase === 'focus' ? store.state.pomodoro?.focusMin || 25 : store.state.pomodoro?.breakMin || 5;
  return Math.max(60, mins * 60);
}

function triggerPuling(el) {
  if (!el) return;
  el.classList.remove('is-puling', 'is-cheering');
  void el.offsetWidth;
  el.classList.add('is-puling');
}

function cancelTuckTimer() {
  if (pomo.tuckTimerId) {
    window.clearTimeout(pomo.tuckTimerId);
    pomo.tuckTimerId = null;
  }
}

function clearTuckState() {
  cancelTuckTimer();
  document.getElementById('pomo-fab-wrap')?.classList.remove('is-tucked');
}

function scheduleFocusAutoTuck() {
  cancelTuckTimer();
  const wrap = document.getElementById('pomo-fab-wrap');
  if (!wrap || wrap.hidden || pomo.fabHidden) return;
  if (!pomo.running || pomo.phase !== 'focus') {
    wrap.classList.remove('is-tucked');
    return;
  }
  pomo.tuckTimerId = window.setTimeout(() => {
    const curWrap = document.getElementById('pomo-fab-wrap');
    if (
      curWrap &&
      !curWrap.hidden &&
      !curWrap.classList.contains('is-dragging') &&
      pomo.running &&
      pomo.phase === 'focus'
    ) {
      curWrap.classList.add('is-tucked');
    }
  }, 5000);
}

function showCheerBubble(text) {
  const wrap = document.getElementById('pomo-fab-wrap');
  const fab = document.getElementById('pomo-fab');
  const bubble = document.getElementById('pomo-fab-bubble');
  if (!wrap || !fab || !bubble) return;

  clearTuckState();
  if (pomo.bubbleTimerId) {
    window.clearTimeout(pomo.bubbleTimerId);
    pomo.bubbleTimerId = null;
  }

  bubble.textContent = text;
  bubble.hidden = false;
  fab.classList.remove('is-puling', 'is-cheering');
  void fab.offsetWidth;
  fab.classList.add('is-cheering');

  pomo.bubbleTimerId = window.setTimeout(() => {
    bubble.hidden = true;
    fab.classList.remove('is-cheering');
    pomo.bubbleTimerId = null;
  }, 3000);
}

function updatePomodoroUi() {
  const pill = document.getElementById('btn-pomo-pill');
  const display = document.getElementById('pomo-display');
  const big = document.getElementById('pomo-big-time');
  const modeLabel = document.getElementById('pomo-mode-label');
  const popStatus = document.getElementById('pomo-pop-status');
  const toggleBtn = document.getElementById('btn-pomo-toggle');
  const phaseBtn = document.getElementById('btn-pomo-switch-phase');
  const stage = document.getElementById('pomo-stage');
  const stageBadge = document.getElementById('pomo-stage-badge');
  const breathHint = document.getElementById('pomo-breath-hint');
  const breathText = document.getElementById('pomo-breath-text');
  const fab = document.getElementById('pomo-fab');
  const fabTime = document.getElementById('pomo-fab-time');
  const fabRing = document.getElementById('pomo-fab-ring');
  const hideChk = document.getElementById('chk-pomo-hide-fab');

  const formatted = formatClock(pomo.remaining);
  const isStudying = pomo.running && pomo.phase === 'focus';
  const isBreathing = pomo.running && pomo.phase === 'break';
  const gifMode = isStudying ? 'study' : 'idle';

  if (display) display.textContent = formatted;
  if (big) big.textContent = formatted;
  if (modeLabel) modeLabel.textContent = pomo.phase === 'focus' ? '专注' : '休息';
  if (popStatus) popStatus.textContent = pomo.phase === 'focus' ? '专注番茄钟' : '短暂休息中';
  if (toggleBtn) toggleBtn.textContent = pomo.running ? '暂停' : pomo.phase === 'focus' ? '开始专注' : '开始休息';
  if (phaseBtn) phaseBtn.textContent = pomo.phase === 'focus' ? '切至休息' : '切至专注';
  if (hideChk) hideChk.checked = pomo.fabHidden;

  if (stage) {
    stage.setAttribute('data-mode', gifMode);
    stage.classList.toggle('is-breathing', isBreathing);
  }
  if (breathHint) {
    breathHint.hidden = !isBreathing;
    if (isBreathing && breathText) {
      breathText.textContent = getBreathStepCopy(pomo.breathTick);
    }
  }
  if (stageBadge) {
    stageBadge.textContent = isStudying
      ? '专注学习中'
      : pomo.phase === 'break'
        ? pomo.running
          ? '呼吸放松中'
          : '准备休息'
        : pomo.remaining < getPomoTotalSeconds()
          ? '已暂停'
          : '待机中';
  }

  if (pill) {
    pill.classList.toggle('is-running', isStudying);
    pill.classList.toggle('is-break', isBreathing);
  }

  if (fabTime) fabTime.textContent = formatted;
  if (fabRing) {
    const total = getPomoTotalSeconds();
    const ratio = Math.min(1, Math.max(0, pomo.remaining / total));
    fabRing.style.strokeDasharray = POMO_RING_CIRC.toFixed(2);
    fabRing.style.strokeDashoffset = (POMO_RING_CIRC * (1 - ratio)).toFixed(2);
  }
  if (fab) {
    fab.setAttribute('data-mode', gifMode);
    fab.classList.toggle('is-running', isStudying);
    fab.classList.toggle('is-break', isBreathing);
    fab.classList.toggle('is-breathing', isBreathing);
    fab.setAttribute(
      'aria-label',
      `${pomo.phase === 'focus' ? '专注番茄钟' : '休息倒计时'} ${formatted}${pomo.running ? '（运行中）' : ''}，点击展开或拖动停靠`
    );
  }
}

function stopPomo() {
  if (pomo.intervalId) {
    window.clearInterval(pomo.intervalId);
    pomo.intervalId = null;
  }
  pomo.running = false;
  clearTuckState();
  ambience.syncWithPomodoro({ running: false, phase: pomo.phase });
  updatePomodoroUi();
}

function startPomo() {
  if (pomo.intervalId) return;
  pomo.running = true;
  if (pomo.phase === 'break') pomo.breathTick = 0;
  ambience.syncWithPomodoro({ running: true, phase: pomo.phase });
  updatePomodoroUi();
  scheduleFocusAutoTuck();
  pomo.intervalId = window.setInterval(() => {
    if (pomo.remaining <= 1) {
      playSoftChime();
      const finishedPhase = pomo.phase;
      pomo.phase = finishedPhase === 'focus' ? 'break' : 'focus';
      pomo.remaining = (pomo.phase === 'focus' ? store.state.pomodoro.focusMin : store.state.pomodoro.breakMin) * 60;
      stopPomo();
      if (finishedPhase === 'focus') {
        recordPomodoroCompletion();
      }
      const msg =
        finishedPhase === 'focus' ? '番茄拿下！休息一下吧～' : '休息充好电啦，继续出发！';
      const wrap = document.getElementById('pomo-fab-wrap');
      if (wrap && !wrap.hidden && !pomo.fabHidden) {
        showCheerBubble(msg);
      } else {
        showToast(msg, 3500);
      }
    } else {
      pomo.remaining -= 1;
      if (pomo.phase === 'break') pomo.breathTick += 1;
      updatePomodoroUi();
    }
  }, 1000);
}

function applyPomodoroPreset(focusMin, breakMin) {
  stopPomo();
  pomo.phase = 'focus';
  pomo.remaining = focusMin * 60;
  updatePomodoroUi();
}

function loadFabPos() {
  try {
    const raw = localStorage.getItem(POMO_FAB_POS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && (parsed.side === 'left' || parsed.side === 'right') && Number.isFinite(parsed.yPct)) {
      return { side: parsed.side, yPct: Math.min(0.95, Math.max(0.08, parsed.yPct)) };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveFabPos(pos) {
  try {
    localStorage.setItem(POMO_FAB_POS_KEY, JSON.stringify(pos));
  } catch {
    // ignore storage errors
  }
}

function initPomodoro() {
  preloadTomatoGifs();

  const pill = document.getElementById('btn-pomo-pill');
  const popover = document.getElementById('pomo-popover');
  const minBtn = document.getElementById('btn-pomo-minimize');
  const wrap = document.getElementById('pomo-fab-wrap');
  const fab = document.getElementById('pomo-fab');
  const hideChk = document.getElementById('chk-pomo-hide-fab');
  const toggleBtn = document.getElementById('btn-pomo-toggle');
  const resetBtn = document.getElementById('btn-pomo-reset');
  const switchPhaseBtn = document.getElementById('btn-pomo-switch-phase');

  const EDGE_GAP = 12;
  let fabPos = loadFabPos();

  function getFabSize() {
    return window.innerWidth <= 640 ? 54 : 64;
  }

  function getSafeBottomPx() {
    if (document.body.classList.contains('is-reading-fs')) return 20;
    return window.innerWidth <= 920 ? 82 : 24;
  }

  function applyFabDockPosition(animate = false) {
    if (!wrap) return;
    const size = getFabSize();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minTop = document.body.classList.contains('is-reading-fs') ? 68 : 72;
    const maxTop = Math.max(minTop, vh - size - getSafeBottomPx());
    const side = fabPos ? fabPos.side : 'right';
    const top = fabPos ? Math.min(maxTop, Math.max(minTop, Math.round(vh * fabPos.yPct))) : maxTop;
    const left = side === 'left' ? EDGE_GAP : Math.max(EDGE_GAP, vw - size - EDGE_GAP);

    wrap.setAttribute('data-side', side);
    wrap.classList.toggle('is-snapping', animate);
    wrap.style.left = `${left}px`;
    wrap.style.top = `${top}px`;
    wrap.style.right = 'auto';
    wrap.style.bottom = 'auto';
  }

  function showFab(withBounce = true) {
    if (!wrap || pomo.fabHidden) return;
    pomo.minimized = true;
    wrap.hidden = false;
    applyFabDockPosition(false);
    clearTuckState();
    if (withBounce) triggerPuling(fab);
    scheduleFocusAutoTuck();
  }

  function hideFab() {
    if (!wrap) return;
    clearTuckState();
    const bubble = document.getElementById('pomo-fab-bubble');
    if (bubble) bubble.hidden = true;
    wrap.hidden = true;
  }

  function positionPopover() {
    if (!popover || !pill || window.innerWidth <= 640) {
      if (popover) {
        popover.style.top = '';
        popover.style.right = '';
        popover.style.left = '';
      }
      return;
    }
    const rect = pill.getBoundingClientRect();
    popover.style.top = `${Math.round(rect.bottom + 9)}px`;
    popover.style.right = `${Math.max(12, Math.round(window.innerWidth - rect.right))}px`;
    popover.style.left = 'auto';
  }

  function openPopover() {
    if (!popover) return;
    const fromFab = Boolean(wrap && !wrap.hidden);
    const stageEl = document.getElementById('pomo-stage');
    const avatarEl = fab?.querySelector('.pomo-fab-avatar');

    const applyOpen = () => {
      pomo.minimized = false;
      hideFab();
      popover.classList.remove('is-closing');
      positionPopover();
      popover.hidden = false;
      pill?.setAttribute('aria-expanded', 'true');
    };

    if (fromFab && stageEl && avatarEl && typeof document.startViewTransition === 'function') {
      avatarEl.style.viewTransitionName = 'pomo-mascot';
      runViewTransition(
        () => {
          avatarEl.style.viewTransitionName = '';
          applyOpen();
          stageEl.style.viewTransitionName = 'pomo-mascot';
        },
        { kind: 'morph' }
      ).finally(() => {
        stageEl.style.viewTransitionName = '';
        avatarEl.style.viewTransitionName = '';
      });
    } else {
      applyOpen();
    }
  }

  function closePopover(minimizeToFab = false) {
    if (!popover || popover.hidden) {
      if (minimizeToFab && !pomo.fabHidden) showFab(true);
      return;
    }
    pill?.setAttribute('aria-expanded', 'false');
    if (minimizeToFab && !pomo.fabHidden) {
      const stageEl = document.getElementById('pomo-stage');
      const avatarEl = fab?.querySelector('.pomo-fab-avatar');
      if (stageEl && avatarEl && typeof document.startViewTransition === 'function') {
        stageEl.style.viewTransitionName = 'pomo-mascot';
        runViewTransition(
          () => {
            stageEl.style.viewTransitionName = '';
            popover.hidden = true;
            popover.classList.remove('is-closing');
            showFab(false);
            avatarEl.style.viewTransitionName = 'pomo-mascot';
          },
          { kind: 'morph' }
        ).finally(() => {
          stageEl.style.viewTransitionName = '';
          avatarEl.style.viewTransitionName = '';
          triggerPuling(fab);
        });
      } else {
        popover.classList.add('is-closing');
        window.setTimeout(() => {
          popover.hidden = true;
          popover.classList.remove('is-closing');
          showFab(true);
        }, 140);
      }
    } else {
      popover.hidden = true;
      popover.classList.remove('is-closing');
    }
  }

  // Zero-KB Study Ambience Mixer UI sync
  function syncAmbienceUi() {
    const st = ambience.getState();
    const stateBadge = document.getElementById('pomo-ambience-state');
    for (const ch of ['rain', 'fire', 'brown']) {
      const slider = document.getElementById(`amb-${ch}`);
      const valEl = document.getElementById(`amb-val-${ch}`);
      if (slider) slider.value = String(st[ch]);
      if (valEl) valEl.textContent = `${st[ch]}%`;
    }
    if (stateBadge) {
      if (st.isAudible) {
        stateBadge.textContent = pomo.running && pomo.phase === 'break' ? '休息柔化中' : '轻播中';
        stateBadge.classList.add('is-live');
      } else if (st.hasActiveLevel && !st.muted) {
        stateBadge.textContent = '就绪';
        stateBadge.classList.remove('is-live');
      } else {
        stateBadge.textContent = '静音';
        stateBadge.classList.remove('is-live');
      }
    }
  }

  syncAmbienceUi();
  ambience.subscribe(syncAmbienceUi);

  document.querySelectorAll('[data-amb-channel]').forEach((slider) => {
    slider.addEventListener('input', (e) => {
      const ch = slider.getAttribute('data-amb-channel');
      ambience.setChannel(ch, Number(e.target.value));
    });
  });

  document.querySelectorAll('[data-amb-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = btn.getAttribute('data-amb-preset');
      ambience.applyPreset(preset);
      const label = preset === 'rain-study' ? '雨夜书房' : preset === 'winter-hearth' ? '冬日壁炉' : '已静音';
      showToast(`书房白噪音：${label}`);
    });
  });

  // Tomato-chan cameo cheer when a new Wax Seal achievement is unlocked
  window.addEventListener('cet:tomato-cheer', (e) => {
    const text = e?.detail?.text;
    if (!text) return;
    if (wrap && !wrap.hidden && !pomo.fabHidden) {
      showCheerBubble(text);
    }
  });

  updatePomodoroUi();

  pill?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (popover.hidden) openPopover();
    else closePopover(false);
  });

  minBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    closePopover(true);
  });

  hideChk?.addEventListener('change', () => {
    pomo.fabHidden = Boolean(hideChk.checked);
    saveFabHidden(pomo.fabHidden);
    if (pomo.fabHidden) {
      hideFab();
      showToast('已隐藏悬浮番茄娘，仅保留顶部栏计时');
    } else {
      showToast('已开启悬浮番茄娘，最小化后将在边缘陪伴学习');
    }
  });

  document.addEventListener('click', (e) => {
    if (
      popover &&
      !popover.hidden &&
      !popover.contains(e.target) &&
      !pill?.contains(e.target) &&
      !wrap?.contains(e.target)
    ) {
      closePopover(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && popover && !popover.hidden) {
      closePopover(false);
    }
  });

  window.addEventListener('resize', () => {
    if (popover && !popover.hidden) positionPopover();
    if (wrap && !wrap.hidden) applyFabDockPosition(false);
  });

  // Auto-snap tightly to edge whenever entering fullscreen reading mode
  if (window.MutationObserver) {
    const fsObserver = new MutationObserver(() => {
      if (wrap && !wrap.hidden) {
        applyFabDockPosition(true);
      }
    });
    fsObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  // Floating Tomato-chan Drag + Magnetic Left/Right Edge Snap + Wake & Expand on Tap
  if (wrap && fab) {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let originLeft = 0;
    let originTop = 0;

    wrap.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      clearTuckState(); // Wake immediately on touch/press
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      const rect = wrap.getBoundingClientRect();
      originLeft = rect.left;
      originTop = rect.top;
      wrap.classList.remove('is-snapping');
      wrap.classList.add('is-dragging');
      if (typeof wrap.setPointerCapture === 'function') {
        try {
          wrap.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
    });

    wrap.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) >= 6) {
        moved = true;
      }
      if (!moved) return;
      e.preventDefault();
      const size = getFabSize();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextLeft = Math.min(vw - size - 4, Math.max(4, originLeft + dx));
      const nextTop = Math.min(vh - size - 12, Math.max(12, originTop + dy));
      wrap.style.left = `${nextLeft}px`;
      wrap.style.top = `${nextTop}px`;
    });

    const finishFabDrag = (cancelled = false) => {
      if (!dragging) return;
      dragging = false;
      wrap.classList.remove('is-dragging');

      if (!moved && !cancelled) {
        triggerPuling(fab);
        window.setTimeout(() => {
          openPopover();
        }, 90);
        return;
      }

      const rect = wrap.getBoundingClientRect();
      const size = getFabSize();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const side = rect.left + rect.width / 2 < vw / 2 ? 'left' : 'right';
      const minTop = document.body.classList.contains('is-reading-fs') ? 68 : 72;
      const maxTop = Math.max(minTop, vh - size - getSafeBottomPx());
      const clampedTop = Math.min(maxTop, Math.max(minTop, rect.top));
      fabPos = { side, yPct: clampedTop / vh };
      saveFabPos(fabPos);
      applyFabDockPosition(true);
      triggerPuling(fab);
      scheduleFocusAutoTuck();
    };

    wrap.addEventListener('pointerup', () => finishFabDrag(false));
    wrap.addEventListener('pointercancel', () => finishFabDrag(true));

    // Prevent native image drag or duplicate click events
    wrap.addEventListener('dragstart', (e) => e.preventDefault());
    fab.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    // Keyboard activation support
    fab.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPopover();
      }
    });
  }

  toggleBtn?.addEventListener('click', () => {
    if (pomo.running) stopPomo();
    else startPomo();
  });

  resetBtn?.addEventListener('click', () => {
    stopPomo();
    const mins = pomo.phase === 'focus' ? store.state.pomodoro.focusMin : store.state.pomodoro.breakMin;
    pomo.remaining = mins * 60;
    updatePomodoroUi();
  });

  switchPhaseBtn?.addEventListener('click', () => {
    stopPomo();
    pomo.phase = pomo.phase === 'focus' ? 'break' : 'focus';
    pomo.breathTick = 0;
    const mins = pomo.phase === 'focus' ? store.state.pomodoro.focusMin : store.state.pomodoro.breakMin;
    pomo.remaining = mins * 60;
    updatePomodoroUi();
  });

  document.querySelectorAll('[data-pomo-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [f, b] = btn.getAttribute('data-pomo-preset').split(',').map(Number);
      store.setPomodoroPreset(f, b);
      applyPomodoroPreset(f, b);
      showToast(`番茄钟已切换为 ${f}/${b} 分钟`);
    });
  });
}

// =========================================================================
// Header, Dual-Track Brand, Theme, Accent & Sidebar Badges Sync
// =========================================================================

function getActiveDatasets() {
  return appState.trackDatasets[store.track] || createEmptyDatasets();
}

function syncHeaderControls() {
  const theme = store.state.theme || 'light';
  const track = store.track;
  const meta = store.trackMeta;

  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-track', track);
  document.title = `${meta.short} ${meta.cn}沉浸式备考站 · 四六级一站式学习平台`;

  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.getAttribute('data-theme-set') === theme));
  });

  document.querySelectorAll('[data-track-set]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.getAttribute('data-track-set') === track));
  });

  const markEl = document.getElementById('sidebar-brand-mark');
  const nameEl = document.getElementById('sidebar-brand-name');
  const cdLabelEl = document.getElementById('sidebar-countdown-label');
  const mobileTrackLabel = document.getElementById('mobile-track-label');
  const mobileTrackDot = document.getElementById('mobile-track-dot');

  if (markEl) markEl.textContent = meta.code;
  if (nameEl) nameEl.textContent = `${meta.short} 备考站`;
  if (cdLabelEl) cdLabelEl.textContent = `距${meta.cn}考试`;
  if (mobileTrackLabel) mobileTrackLabel.textContent = meta.short;
  if (mobileTrackDot) {
    mobileTrackDot.className = `track-dot track-dot--${track}`;
  }

  const isUk = store.state.accent === 'en-GB';
  const codeEl = document.getElementById('global-accent-code');
  const labelEl = document.getElementById('global-accent-label');
  if (codeEl) codeEl.textContent = isUk ? 'UK' : 'US';
  if (labelEl) labelEl.textContent = isUk ? '英音' : '美音';
}

function syncSidebarBadges() {
  const ds = getActiveDatasets();
  const words = ds.words || [];
  const readings = ds.readings || [];
  const listenings = ds.listening || [];
  const cur = store.current;

  const { dueWords } = store.getDueReviewQueue(words);
  const dueEl = document.getElementById('badge-due-words');
  if (dueEl) dueEl.textContent = String(dueWords.length > 0 ? dueWords.length : words.length);

  const completedReadings = readings.filter((r) => cur.readingProgress[r.id]?.completed).length;
  const readEl = document.getElementById('badge-readings');
  if (readEl) readEl.textContent = `${completedReadings}/${readings.length}`;

  const completedListenings = listenings.filter((l) => cur.listeningProgress[l.id]?.completed).length;
  const listenEl = document.getElementById('badge-listening');
  if (listenEl) listenEl.textContent = `${completedListenings}/${listenings.length}`;

  const nbCount = store.getNotebookList().length + cur.readingMistakes.length;
  const nbEl = document.getElementById('badge-notebook');
  if (nbEl) nbEl.textContent = String(nbCount);

  const remain = daysUntil(store.state.examDate);
  const cdEl = document.getElementById('sidebar-countdown-days');
  if (cdEl) cdEl.textContent = remain >= 0 ? `${remain} 天` : '重设';
}

// =========================================================================
// Dual-Track Data Loader (Strict ./data/ Relative Paths for GitHub Pages)
// =========================================================================

function handleUnauthorized(code) {
  const reason = code === 'SESSION_INVALIDATED' ? '?reason=kicked' : '';
  window.location.replace(`/login${reason}`);
}

function syncAccountUi() {
  const acc = appState.account;
  const sideRow = document.getElementById('sidebar-account-row');
  const sideName = document.getElementById('sidebar-account-name');
  const topChip = document.getElementById('topbar-account-chip');
  const topName = document.getElementById('topbar-account-name');
  if (!acc) {
    if (sideRow) sideRow.hidden = true;
    if (topChip) topChip.hidden = true;
    return;
  }
  if (sideName) sideName.textContent = acc.username;
  if (sideRow) sideRow.hidden = false;
  if (topName) topName.textContent = acc.username;
  if (topChip) topChip.hidden = false;
}

async function loadAccountInfo() {
  try {
    const res = await fetch('/api/auth/me', { cache: 'no-store' });
    if (res.status === 401) {
      const errData = await res.json().catch(() => ({}));
      handleUnauthorized(errData.code);
      return false;
    }
    if (!res.ok) return true;
    appState.account = await res.json();
    syncAccountUi();
    return true;
  } catch {
    return true;
  }
}

async function logoutAccount() {
  const isAdmin = appState.account?.role === 'admin';
  const endpoint = isAdmin ? '/api/auth/admin/logout' : '/api/auth/logout';
  try {
    await fetch(endpoint, { method: 'POST' });
  } finally {
    window.location.replace(isAdmin ? '/admin/login' : '/login');
  }
}

async function safeFetchJson(url, fallback) {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (res.status === 401) {
      const errData = await res.json().catch(() => ({}));
      handleUnauthorized(errData.code);
      return fallback;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn(`[CET] Failed to load ${url}:`, err);
    return fallback;
  }
}

async function loadTrackDatasets(trackId) {
  const tid = trackId === 'cet4' ? 'cet4' : 'cet6';
  if (appState.trackDatasets[tid]) return appState.trackDatasets[tid];

  const base = TRACK_META[tid].dataBase;
  const [words, readings, writingTranslation, translationPhrases, listening] = await Promise.all([
    safeFetchJson(`${base}/words.json`, []),
    safeFetchJson(`${base}/readings.json`, []),
    safeFetchJson(`${base}/writing_translation.json`, {
      writing_tasks: [],
      translation_tasks: [],
      templates: [],
      golden_sentences: [],
      upgrades: []
    }),
    safeFetchJson(`${base}/translation_phrases.json`, []),
    safeFetchJson(`${base}/listening.json`, [])
  ]);

  const loaded = {
    words: Array.isArray(words) ? words : [],
    readings: Array.isArray(readings) ? readings : [],
    writingTranslation: writingTranslation && typeof writingTranslation === 'object' ? writingTranslation : {},
    translationPhrases: Array.isArray(translationPhrases) ? translationPhrases : [],
    listening: Array.isArray(listening) ? listening : []
  };
  appState.trackDatasets[tid] = loaded;
  return loaded;
}

// =========================================================================
// Router & Dual-Track Switching Lifecycle
// =========================================================================

function runCleanups() {
  stopSpeech();
  while (appState.cleanupFns.length) {
    const fn = appState.cleanupFns.pop();
    try {
      fn();
    } catch {
      // Ignore cleanup errors
    }
  }
  appState.activeKeyHandler = null;
}

async function switchTrack(nextTrack, targetRoute = null, originEvent = null) {
  const tid = nextTrack === 'cet4' ? 'cet4' : 'cet6';
  const willChange = store.track !== tid;

  if (!appState.trackDatasets[tid]) {
    const root = document.getElementById('view-root');
    if (root) {
      root.innerHTML = `<div class="empty-state"><h3>正在切换至 ${TRACK_META[tid].badge}…</h3><p>加载 ${TRACK_META[tid].short} 真题与词库数据</p></div>`;
    }
    await loadTrackDatasets(tid);
  }

  const applySwitch = () => {
    store.setTrack(tid);
    syncHeaderControls();
    navigate(targetRoute || appState.route, {}, true);
  };

  if (willChange) {
    triggerTrackRipple(tid, originEvent?.currentTarget || null);
    await runViewTransition(applySwitch, { originEvent, kind: 'track-ripple' });
    showToast(`已切换至 ${TRACK_META[tid].badge}`);
  } else {
    applySwitch();
  }
}

function navigate(routeName, params = {}, updateHash = true) {
  const target = ROUTES[routeName] ? routeName : 'dashboard';
  runCleanups();
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
  appState.route = target;

  if (updateHash && window.location.hash !== `#${target}`) {
    window.history.replaceState(null, '', `#${target}`);
  }

  const titleEl = document.getElementById('topbar-title');
  if (titleEl) titleEl.textContent = ROUTES[target].title;

  document.querySelectorAll('[data-route]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.getAttribute('data-route') === target);
  });

  const root = document.getElementById('view-root');
  if (!root) return;

  const ctx = {
    track: store.track,
    trackMeta: store.trackMeta,
    datasets: getActiveDatasets(),
    allTrackDatasets: appState.trackDatasets,
    navigate: (r, p) => navigate(r, p, true),
    switchTrack,
    openPoster: () => openCheckinPosterModal(getActiveDatasets()),
    openSeals: () => openSealsModal(),
    registerCleanup: (fn) => appState.cleanupFns.push(fn),
    setKeyHandler: (fn) => {
      appState.activeKeyHandler = fn;
    },
    syncHeaderControls,
    applyPomodoroPreset,
    getAccount: () => appState.account,
    logoutAccount
  };

  root.classList.remove('is-entering');
  void root.offsetWidth;
  root.classList.add('is-entering');

  ROUTES[target].render(root, ctx, params);
  syncSidebarBadges();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// =========================================================================
// Bootstrap
// =========================================================================

async function bootstrap() {
  syncHeaderControls();
  initCircadianLighting();
  initSpecularSheen();
  initPomodoro();
  // Quietly initialize baseline / seasonal Wax Seals without spamming banners on first load
  evaluateSeals({ silent: true });

  const palette = createCommandPalette({
    getDatasets: getActiveDatasets,
    navigate: (r, p) => navigate(r, p, true),
    switchTrack: (t) => switchTrack(t),
    openPoster: () => openCheckinPosterModal(getActiveDatasets()),
    toggleTheme: () => {
      const order = ['light', 'paper', 'dark'];
      const next = order[(order.indexOf(store.state.theme) + 1) % order.length];
      runViewTransition(() => {
        store.setTheme(next);
        syncHeaderControls();
      });
      const names = { light: '浅色模式', paper: '护眼米黄纸张模式', dark: '深色模式' };
      showToast(`已切换至${names[next]}`);
    }
  });

  document.getElementById('btn-open-palette')?.addEventListener('click', () => {
    palette.open();
  });

  // Track switchers (sidebar & mobile topbar)
  document.querySelectorAll('[data-track-set]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const targetTrack = btn.getAttribute('data-track-set');
      if (targetTrack !== store.track) {
        switchTrack(targetTrack, null, e);
      }
    });
  });

  document.getElementById('btn-mobile-track')?.addEventListener('click', (e) => {
    switchTrack(store.track === 'cet4' ? 'cet6' : 'cet4', null, e);
  });

  // Global navigation clicks (desktop sidebar + mobile bottom nav)
  document.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-route');
      if (target === appState.route) return;
      runViewTransition(() => navigate(target), { kind: 'fade' });
    });
  });

  document.getElementById('sidebar-countdown-btn')?.addEventListener('click', () => {
    runViewTransition(() => navigate('dashboard'), { kind: 'fade' });
  });

  document.getElementById('btn-sidebar-logout')?.addEventListener('click', logoutAccount);
  document.getElementById('btn-topbar-logout')?.addEventListener('click', logoutAccount);

  // 3-way Theme switcher
  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const next = btn.getAttribute('data-theme-set');
      runViewTransition(
        () => {
          store.setTheme(next);
          syncHeaderControls();
        },
        { originEvent: e, kind: 'track-ripple' }
      );
      const names = { light: '浅色模式', paper: '护眼米黄纸张模式', dark: '深色模式' };
      showToast(`已切换至${names[next] || next}`);
    });
  });

  // Global accent toggle
  document.getElementById('btn-global-accent')?.addEventListener('click', () => {
    const next = store.state.accent === 'en-GB' ? 'en-US' : 'en-GB';
    store.setAccent(next);
    syncHeaderControls();
    showToast(`默认发音已切换为${next === 'en-GB' ? '英音 (en-GB)' : '美音 (en-US)'}`);
  });

  // Global keyboard handler delegation (disabled while Command Palette is open)
  document.addEventListener('keydown', (e) => {
    if (palette.isOpen()) return;
    const t = e.target;
    const isTyping = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (isTyping) return;
    if (typeof appState.activeKeyHandler === 'function') {
      appState.activeKeyHandler(e);
    }
  });

  window.addEventListener('hashchange', () => {
    const hashRoute = window.location.hash.replace(/^#/, '');
    if (ROUTES[hashRoute] && hashRoute !== appState.route) {
      navigate(hashRoute, {}, false);
    }
  });

  store.subscribe(() => {
    syncSidebarBadges();
    evaluateSeals({ silent: false });
  });

  initChristmasTheme();

  // Verify authenticated session & populate account UI before fetching protected datasets
  const authed = await loadAccountInfo();
  if (!authed) return;

  // Load active track immediately, then preload the peer track in background for 0ms switching & dual-zone dashboard stats
  const activeTrack = store.track;
  const peerTrack = activeTrack === 'cet4' ? 'cet6' : 'cet4';
  await loadTrackDatasets(activeTrack);

  const initialHash = window.location.hash.replace(/^#/, '');
  navigate(ROUTES[initialHash] ? initialHash : 'dashboard', {}, false);

  loadTrackDatasets(peerTrack).then(() => {
    if (appState.route === 'dashboard') {
      navigate('dashboard', {}, false);
    }
  });
}

bootstrap();
