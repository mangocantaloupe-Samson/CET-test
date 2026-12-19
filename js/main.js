/**
 * Main Entrypoint for CET-6 One-Stop Immersive Study Platform.
 * Loads all JSON datasets via relative ./data/ URLs (GitHub Pages compatible),
 * orchestrates navigation, global Pomodoro timer, 3-way theme switcher,
 * US/UK accent selector, live sidebar badges, and keyboard shortcut delegation.
 */

import { store } from './store.js';
import { daysUntil, formatClock, playSoftChime, showToast } from './utils.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderVocabulary } from './modules/vocabulary.js';
import { renderReading } from './modules/reading.js';
import { renderWriting } from './modules/writing.js';
import { renderListening } from './modules/listening.js';
import { renderNotebook } from './modules/notebook.js';

const ROUTES = {
  dashboard: { title: '总览看板', render: renderDashboard },
  vocabulary: { title: '核心词汇', render: renderVocabulary },
  reading: { title: '真题阅读', render: renderReading },
  writing: { title: '写作与翻译', render: renderWriting },
  listening: { title: '听力精听', render: renderListening },
  notebook: { title: '生词与设置', render: renderNotebook }
};

const appState = {
  route: 'dashboard',
  datasets: {
    words: [],
    readings: [],
    writingTranslation: { writing_tasks: [], translation_tasks: [], templates: [], golden_sentences: [], upgrades: [] },
    translationPhrases: [],
    listening: []
  },
  cleanupFns: [],
  activeKeyHandler: null
};

// =========================================================================
// Global Pomodoro Timer (never interrupted across module switches)
// =========================================================================

const pomo = {
  phase: 'focus', // 'focus' | 'break'
  remaining: (store.state.pomodoro?.focusMin || 25) * 60,
  running: false,
  intervalId: null
};

function updatePomodoroUi() {
  const pill = document.getElementById('btn-pomo-pill');
  const display = document.getElementById('pomo-display');
  const big = document.getElementById('pomo-big-time');
  const modeLabel = document.getElementById('pomo-mode-label');
  const popStatus = document.getElementById('pomo-pop-status');
  const toggleBtn = document.getElementById('btn-pomo-toggle');
  const phaseBtn = document.getElementById('btn-pomo-switch-phase');

  const formatted = formatClock(pomo.remaining);
  if (display) display.textContent = formatted;
  if (big) big.textContent = formatted;
  if (modeLabel) modeLabel.textContent = pomo.phase === 'focus' ? '专注' : '休息';
  if (popStatus) popStatus.textContent = pomo.phase === 'focus' ? '专注番茄钟' : '短暂休息中';
  if (toggleBtn) toggleBtn.textContent = pomo.running ? '暂停' : pomo.phase === 'focus' ? '开始专注' : '开始休息';
  if (phaseBtn) phaseBtn.textContent = pomo.phase === 'focus' ? '切至休息' : '切至专注';

  if (pill) {
    pill.classList.toggle('is-running', pomo.running && pomo.phase === 'focus');
    pill.classList.toggle('is-break', pomo.running && pomo.phase === 'break');
  }
}

function stopPomo() {
  if (pomo.intervalId) {
    window.clearInterval(pomo.intervalId);
    pomo.intervalId = null;
  }
  pomo.running = false;
  updatePomodoroUi();
}

function startPomo() {
  if (pomo.intervalId) return;
  pomo.running = true;
  updatePomodoroUi();
  pomo.intervalId = window.setInterval(() => {
    if (pomo.remaining <= 1) {
      playSoftChime();
      const finishedPhase = pomo.phase;
      pomo.phase = finishedPhase === 'focus' ? 'break' : 'focus';
      pomo.remaining = (pomo.phase === 'focus' ? store.state.pomodoro.focusMin : store.state.pomodoro.breakMin) * 60;
      stopPomo();
      showToast(finishedPhase === 'focus' ? '本轮专注完成！建议短暂休息 5 分钟。' : '休息结束，继续下一轮专注吧！', 4000);
    } else {
      pomo.remaining -= 1;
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

function initPomodoro() {
  const pill = document.getElementById('btn-pomo-pill');
  const popover = document.getElementById('pomo-popover');
  const toggleBtn = document.getElementById('btn-pomo-toggle');
  const resetBtn = document.getElementById('btn-pomo-reset');
  const switchPhaseBtn = document.getElementById('btn-pomo-switch-phase');

  updatePomodoroUi();

  pill?.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = popover.hidden;
    popover.hidden = !opening;
    pill.setAttribute('aria-expanded', String(opening));
  });

  document.addEventListener('click', (e) => {
    if (popover && !popover.hidden && !popover.contains(e.target) && !pill?.contains(e.target)) {
      popover.hidden = true;
      pill?.setAttribute('aria-expanded', 'false');
    }
  });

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
// Header, Theme, Accent & Sidebar Badges Sync
// =========================================================================

function syncHeaderControls() {
  const theme = store.state.theme || 'light';
  document.documentElement.setAttribute('data-theme', theme);
  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.getAttribute('data-theme-set') === theme));
  });

  const isUk = store.state.accent === 'en-GB';
  const codeEl = document.getElementById('global-accent-code');
  const labelEl = document.getElementById('global-accent-label');
  if (codeEl) codeEl.textContent = isUk ? 'UK' : 'US';
  if (labelEl) labelEl.textContent = isUk ? '英音' : '美音';
}

function syncSidebarBadges() {
  const words = appState.datasets.words || [];
  const readings = appState.datasets.readings || [];

  const { dueWords } = store.getDueReviewQueue(words);
  const dueEl = document.getElementById('badge-due-words');
  if (dueEl) dueEl.textContent = String(dueWords.length > 0 ? dueWords.length : words.length);

  const completedReadings = readings.filter((r) => store.state.readingProgress[r.id]?.completed).length;
  const readEl = document.getElementById('badge-readings');
  if (readEl) readEl.textContent = `${completedReadings}/${readings.length}`;

  const nbCount = store.getNotebookList().length + store.state.readingMistakes.length;
  const nbEl = document.getElementById('badge-notebook');
  if (nbEl) nbEl.textContent = String(nbCount);

  const remain = daysUntil(store.state.examDate);
  const cdEl = document.getElementById('sidebar-countdown-days');
  if (cdEl) cdEl.textContent = remain >= 0 ? `${remain} 天` : '重设';
}

// =========================================================================
// Router & View Lifecycle
// =========================================================================

function runCleanups() {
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
    datasets: appState.datasets,
    navigate: (r, p) => navigate(r, p, true),
    registerCleanup: (fn) => appState.cleanupFns.push(fn),
    setKeyHandler: (fn) => {
      appState.activeKeyHandler = fn;
    },
    syncHeaderControls,
    applyPomodoroPreset
  };

  root.classList.remove('is-entering');
  void root.offsetWidth;
  root.classList.add('is-entering');

  ROUTES[target].render(root, ctx, params);
  syncSidebarBadges();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// =========================================================================
// Data Loading (Strict ./data/ Relative Paths for GitHub Pages)
// =========================================================================

async function safeFetchJson(url, fallback) {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn(`[CET-6] Failed to load ${url}:`, err);
    return fallback;
  }
}

async function loadAllDatasets() {
  const [words, readings, writingTranslation, translationPhrases, listening] = await Promise.all([
    safeFetchJson('./data/words.json', []),
    safeFetchJson('./data/readings.json', []),
    safeFetchJson('./data/writing_translation.json', {
      writing_tasks: [],
      translation_tasks: [],
      templates: [],
      golden_sentences: [],
      upgrades: []
    }),
    safeFetchJson('./data/translation_phrases.json', []),
    safeFetchJson('./data/listening.json', [])
  ]);

  appState.datasets = {
    words: Array.isArray(words) ? words : [],
    readings: Array.isArray(readings) ? readings : [],
    writingTranslation: writingTranslation && typeof writingTranslation === 'object' ? writingTranslation : {},
    translationPhrases: Array.isArray(translationPhrases) ? translationPhrases : [],
    listening: Array.isArray(listening) ? listening : []
  };
}

// =========================================================================
// Bootstrap
// =========================================================================

async function bootstrap() {
  syncHeaderControls();
  initPomodoro();

  // Global navigation clicks (desktop sidebar + mobile bottom nav)
  document.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigate(btn.getAttribute('data-route'));
    });
  });

  document.getElementById('sidebar-countdown-btn')?.addEventListener('click', () => {
    navigate('dashboard');
  });

  // 3-way Theme switcher
  document.querySelectorAll('[data-theme-set]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-theme-set');
      store.setTheme(next);
      syncHeaderControls();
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

  // Global keyboard handler delegation
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    const isTyping = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (isTyping) return;
    if (typeof appState.activeKeyHandler === 'function') {
      appState.activeKeyHandler(e);
    }
  });

  // Hash navigation support
  window.addEventListener('hashchange', () => {
    const hashRoute = window.location.hash.replace(/^#/, '');
    if (ROUTES[hashRoute] && hashRoute !== appState.route) {
      navigate(hashRoute, {}, false);
    }
  });

  // Keep sidebar badges synced on every store mutation
  store.subscribe(() => {
    syncSidebarBadges();
  });

  await loadAllDatasets();

  const initialHash = window.location.hash.replace(/^#/, '');
  navigate(ROUTES[initialHash] ? initialHash : 'dashboard', {}, false);
}

bootstrap();
