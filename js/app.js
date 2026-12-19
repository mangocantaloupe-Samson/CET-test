(() => {
  'use strict';

  const DATA_URL = './data/words.json';
  const STORAGE_KEYS = {
    PROGRESS: 'cet_study_progress_v1',
    THEME: 'cet_theme',
    VIEW_MODE: 'cet_view_mode'
  };
  const DEFAULT_TAGS = ['全部', '四级高频', '六级高频'];
  const SUPPORTS_SPEECH = typeof window !== 'undefined' && 'speechSynthesis' in window;

  // =========================================================================
  // Application State
  // =========================================================================

  const state = {
    realWords: [],
    allWords: [],
    isSampleMode: false,
    loadError: null,
    isLoading: true,

    activeTag: '全部',
    activeStatus: 'all', // 'all' | 'unmastered' | 'mastered' | 'notebook'
    searchQuery: '',
    viewMode: loadStoredViewMode(), // 'list' | 'flashcard'

    revealedKeys: new Set(),
    progress: loadProgress(), // { [wordKey]: { mastered: boolean, notebook: boolean } }

    // Flashcard deck state
    flashcardOrder: [], // array of wordKeys representing current filtered/shuffled deck
    flashcardIndex: 0,
    flashcardRevealed: false,
    isShuffled: false
  };

  // =========================================================================
  // DOM References
  // =========================================================================

  const dom = {
    btnSampleToggle: document.getElementById('btn-sample-toggle'),
    sampleToggleLabel: document.getElementById('sample-toggle-label'),
    btnThemeToggle: document.getElementById('btn-theme-toggle'),
    iconSun: document.getElementById('icon-sun'),
    iconMoon: document.getElementById('icon-moon'),

    statMastered: document.getElementById('stat-mastered'),
    statTotal: document.getElementById('stat-total'),
    statNotebook: document.getElementById('stat-notebook'),
    statPercent: document.getElementById('stat-percent'),
    progressBarTrack: document.getElementById('progress-bar-track'),
    progressBarFill: document.getElementById('progress-bar-fill'),

    noticeBanner: document.getElementById('notice-banner'),
    noticeText: document.getElementById('notice-text'),
    btnNoticeAction: document.getElementById('btn-notice-action'),

    searchInput: document.getElementById('search-input'),
    searchKbd: document.getElementById('search-kbd'),
    btnSearchClear: document.getElementById('btn-search-clear'),

    btnModeList: document.getElementById('btn-mode-list'),
    btnModeFlashcard: document.getElementById('btn-mode-flashcard'),

    tagFilters: document.getElementById('tag-filters'),
    statusFilters: document.getElementById('status-filters'),
    filteredCount: document.getElementById('filtered-count'),
    btnToggleAllMeanings: document.getElementById('btn-toggle-all-meanings'),

    statePanel: document.getElementById('state-panel'),
    stateTitle: document.getElementById('state-title'),
    stateDesc: document.getElementById('state-desc'),
    stateActions: document.getElementById('state-actions'),

    wordList: document.getElementById('word-list'),

    flashcardStage: document.getElementById('flashcard-stage'),
    flashcardCounter: document.getElementById('flashcard-counter'),
    btnFlashcardShuffle: document.getElementById('btn-flashcard-shuffle'),
    flashcardCard: document.getElementById('flashcard-card'),
    flashcardTag: document.getElementById('flashcard-tag'),
    flashcardBadges: document.getElementById('flashcard-badges'),
    flashcardWord: document.getElementById('flashcard-word'),
    flashcardPhonetic: document.getElementById('flashcard-phonetic'),
    btnFlashcardSpeak: document.getElementById('btn-flashcard-speak'),
    flashcardMeaningWrap: document.getElementById('flashcard-meaning-wrap'),
    flashcardMeaning: document.getElementById('flashcard-meaning'),
    flashcardHint: document.getElementById('flashcard-hint'),
    flashcardFooterHint: document.getElementById('flashcard-footer-hint'),
    btnFlashcardPrev: document.getElementById('btn-flashcard-prev'),
    btnFlashcardNext: document.getElementById('btn-flashcard-next'),
    btnFlashcardMastered: document.getElementById('btn-flashcard-mastered'),
    flashcardMasteredText: document.getElementById('flashcard-mastered-text'),
    btnFlashcardNotebook: document.getElementById('btn-flashcard-notebook'),
    flashcardNotebookText: document.getElementById('flashcard-notebook-text'),

    footerSourceInfo: document.getElementById('footer-source-info'),
    btnResetProgress: document.getElementById('btn-reset-progress')
  };

  // =========================================================================
  // Storage & Utility Helpers
  // =========================================================================

  function wordKey(word) {
    return String(word || '').trim().toLowerCase();
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeWordItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const word = String(raw.word ?? '').trim();
    if (!word) return null;
    return {
      word,
      phonetic: String(raw.phonetic ?? '').trim(),
      meaning: String(raw.meaning ?? '').trim(),
      tag: String(raw.tag ?? '').trim()
    };
  }

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PROGRESS);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEYS.PROGRESS, JSON.stringify(state.progress));
    } catch {
      // Ignore storage quota or private mode errors gracefully
    }
  }

  function loadStoredViewMode() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.VIEW_MODE);
      return saved === 'flashcard' ? 'flashcard' : 'list';
    } catch {
      return 'list';
    }
  }

  function saveViewMode(mode) {
    try {
      localStorage.setItem(STORAGE_KEYS.VIEW_MODE, mode);
    } catch {
      // Ignore storage errors
    }
  }

  function getWordProgress(word) {
    const entry = state.progress[wordKey(word)];
    return {
      mastered: Boolean(entry && entry.mastered),
      notebook: Boolean(entry && entry.notebook)
    };
  }

  function toggleWordFlag(word, flag) {
    const key = wordKey(word);
    const current = getWordProgress(word);
    const next = {
      mastered: flag === 'mastered' ? !current.mastered : current.mastered,
      notebook: flag === 'notebook' ? !current.notebook : current.notebook
    };

    if (!next.mastered && !next.notebook) {
      delete state.progress[key];
    } else {
      state.progress[key] = next;
    }

    saveProgress();
    return next;
  }

  function getTagModifierClass(tag) {
    if (tag.includes('四级')) return 'word-tag--cet4';
    if (tag.includes('六级')) return 'word-tag--cet6';
    return '';
  }

  function speakWord(word) {
    if (!SUPPORTS_SPEECH || !word) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.lang = 'en-US';
      utterance.rate = 0.92;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore speech synthesis errors on unsupported environments
    }
  }

  // =========================================================================
  // Theme Management
  // =========================================================================

  function getCurrentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme, persist = false) {
    document.documentElement.setAttribute('data-theme', theme);
    const isDark = theme === 'dark';
    dom.iconSun.toggleAttribute('hidden', !isDark);
    dom.iconMoon.toggleAttribute('hidden', isDark);
    dom.btnThemeToggle.setAttribute(
      'aria-label',
      isDark ? '切换至浅色模式' : '切换至深色模式'
    );
    dom.btnThemeToggle.title = isDark ? '切换至浅色模式' : '切换至深色模式';

    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEYS.THEME, theme);
      } catch {
        // Ignore storage errors
      }
    }
  }

  // =========================================================================
  // Data Fetching & Dataset Switching
  // =========================================================================

  async function fetchRealWords() {
    state.isLoading = true;
    state.loadError = null;
    renderAll();

    try {
      const response = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (!Array.isArray(data)) {
        throw new Error('JSON 数据格式应为数组');
      }

      state.realWords = data.map(normalizeWordItem).filter(Boolean);
      state.isLoading = false;

      if (!state.isSampleMode) {
        state.allWords = state.realWords;
        syncFlashcardDeck({ resetIndex: true });
      }
    } catch (err) {
      state.isLoading = false;
      state.loadError = err instanceof Error ? err.message : '加载失败';
      if (!state.isSampleMode) {
        state.allWords = [];
      }
    }

    renderAll();
  }

  function setSampleMode(enabled) {
    state.isSampleMode = Boolean(enabled);
    state.revealedKeys.clear();
    state.isShuffled = false;
    state.flashcardRevealed = false;

    if (state.isSampleMode) {
      const samples = Array.isArray(window.CET_SAMPLE_WORDS) ? window.CET_SAMPLE_WORDS : [];
      state.allWords = samples.map(normalizeWordItem).filter(Boolean);
    } else {
      state.allWords = state.realWords;
    }

    // Reset tag if active tag does not exist in newly switched dataset
    const availableTags = getAvailableTags();
    if (!availableTags.includes(state.activeTag)) {
      state.activeTag = '全部';
    }

    syncFlashcardDeck({ resetIndex: true });
    renderAll();
  }

  // =========================================================================
  // Filtering & Flashcard Deck Sync
  // =========================================================================

  function getAvailableTags() {
    const extraTags = [];
    for (const item of state.allWords) {
      if (item.tag && !DEFAULT_TAGS.includes(item.tag) && !extraTags.includes(item.tag)) {
        extraTags.push(item.tag);
      }
    }
    return [...DEFAULT_TAGS, ...extraTags];
  }

  function matchesSearch(item, query) {
    if (!query) return true;
    const q = query.toLowerCase();
    return (
      item.word.toLowerCase().includes(q) ||
      item.phonetic.toLowerCase().includes(q) ||
      item.meaning.toLowerCase().includes(q) ||
      item.tag.toLowerCase().includes(q)
    );
  }

  function getWordsByTagAndSearch() {
    const q = state.searchQuery.trim();
    return state.allWords.filter((item) => {
      if (state.activeTag !== '全部' && item.tag !== state.activeTag) {
        return false;
      }
      return matchesSearch(item, q);
    });
  }

  function getFilteredWords() {
    const base = getWordsByTagAndSearch();
    if (state.activeStatus === 'all') return base;

    return base.filter((item) => {
      const prog = getWordProgress(item.word);
      if (state.activeStatus === 'mastered') return prog.mastered;
      if (state.activeStatus === 'unmastered') return !prog.mastered;
      if (state.activeStatus === 'notebook') return prog.notebook;
      return true;
    });
  }

  function buildWordMap() {
    const map = new Map();
    for (const item of state.allWords) {
      map.set(wordKey(item.word), item);
    }
    return map;
  }

  function syncFlashcardDeck({ resetIndex = false } = {}) {
    const filtered = getFilteredWords();
    const filteredKeys = filtered.map((item) => wordKey(item.word));
    const filteredSet = new Set(filteredKeys);

    if (resetIndex || !state.isShuffled) {
      state.flashcardOrder = filteredKeys;
    } else {
      // Preserve shuffled order for still-matching keys and append newly included ones
      const kept = state.flashcardOrder.filter((k) => filteredSet.has(k));
      const keptSet = new Set(kept);
      const added = filteredKeys.filter((k) => !keptSet.has(k));
      state.flashcardOrder = [...kept, ...added];
    }

    if (resetIndex) {
      state.flashcardIndex = 0;
      state.flashcardRevealed = false;
    } else if (state.flashcardOrder.length === 0) {
      state.flashcardIndex = 0;
      state.flashcardRevealed = false;
    } else if (state.flashcardIndex >= state.flashcardOrder.length) {
      state.flashcardIndex = state.flashcardOrder.length - 1;
      state.flashcardRevealed = false;
    }
  }

  function shuffleFlashcardDeck() {
    const order = [...state.flashcardOrder];
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    state.flashcardOrder = order;
    state.flashcardIndex = 0;
    state.flashcardRevealed = false;
    state.isShuffled = true;
    renderFlashcard();
  }

  // =========================================================================
  // Rendering
  // =========================================================================

  function renderProgress() {
    const total = state.allWords.length;
    let mastered = 0;
    let notebook = 0;

    for (const item of state.allWords) {
      const prog = getWordProgress(item.word);
      if (prog.mastered) mastered += 1;
      if (prog.notebook) notebook += 1;
    }

    const percent = total > 0 ? Math.round((mastered / total) * 100) : 0;

    dom.statMastered.textContent = String(mastered);
    dom.statTotal.textContent = String(total);
    dom.statNotebook.textContent = String(notebook);
    dom.statPercent.textContent = `${percent}%`;
    dom.progressBarFill.style.width = `${percent}%`;
    dom.progressBarTrack.setAttribute('aria-valuenow', String(percent));
  }

  function renderSampleControlsAndNotice() {
    dom.btnSampleToggle.setAttribute('aria-pressed', String(state.isSampleMode));
    dom.sampleToggleLabel.textContent = state.isSampleMode ? '退出示例' : '示例预览';

    if (state.isSampleMode) {
      dom.noticeBanner.hidden = false;
      dom.noticeText.innerHTML = `当前为<strong>示例预览数据</strong>（共 ${state.allWords.length} 词），不会改动 ./data/words.json。`;
      dom.btnNoticeAction.textContent = '返回真实词库';
      dom.footerSourceInfo.textContent = '数据源：内置示例预览 · 进度保存在本地浏览器';
    } else if (!state.isLoading && !state.loadError && state.realWords.length > 0 && state.realWords.length <= 3) {
      dom.noticeBanner.hidden = false;
      dom.noticeText.innerHTML = `当前读取自 <strong>./data/words.json</strong>（共 ${state.realWords.length} 条测试数据），可加载示例词库预览完整效果。`;
      dom.btnNoticeAction.textContent = '加载示例预览';
      dom.footerSourceInfo.textContent = '数据源：./data/words.json · 进度保存在本地浏览器';
    } else {
      dom.noticeBanner.hidden = true;
      dom.footerSourceInfo.textContent = '数据源：./data/words.json · 进度保存在本地浏览器';
    }
  }

  function renderTagFilters() {
    const tags = getAvailableTags();
    const counts = new Map();
    counts.set('全部', state.allWords.length);
    for (const item of state.allWords) {
      if (item.tag) {
        counts.set(item.tag, (counts.get(item.tag) || 0) + 1);
      }
    }

    dom.tagFilters.innerHTML = tags
      .map((tag) => {
        const count = counts.get(tag) || 0;
        const active = state.activeTag === tag;
        return `
          <button
            type="button"
            class="pill"
            data-tag="${escapeHtml(tag)}"
            aria-pressed="${active ? 'true' : 'false'}"
          >
            <span>${escapeHtml(tag)}</span>
            <span class="pill-count">${count}</span>
          </button>
        `;
      })
      .join('');
  }

  function renderStatusFilters() {
    const base = getWordsByTagAndSearch();
    let mastered = 0;
    let notebook = 0;
    for (const item of base) {
      const prog = getWordProgress(item.word);
      if (prog.mastered) mastered += 1;
      if (prog.notebook) notebook += 1;
    }

    const counts = {
      all: base.length,
      unmastered: base.length - mastered,
      mastered,
      notebook
    };

    const labels = {
      all: '全部状态',
      unmastered: '未掌握',
      mastered: '已掌握',
      notebook: '生词本'
    };

    const buttons = dom.statusFilters.querySelectorAll('.status-tab');
    buttons.forEach((btn) => {
      const status = btn.getAttribute('data-status');
      const active = state.activeStatus === status;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.innerHTML = `${labels[status]} <span class="pill-count">${counts[status]}</span>`;
    });
  }

  function renderModeSwitch() {
    const isList = state.viewMode === 'list';
    dom.btnModeList.setAttribute('aria-pressed', String(isList));
    dom.btnModeFlashcard.setAttribute('aria-pressed', String(!isList));
  }

  function updateRevealAllButton(filteredWords) {
    if (state.viewMode !== 'list' || filteredWords.length === 0) {
      dom.btnToggleAllMeanings.hidden = true;
      return;
    }
    dom.btnToggleAllMeanings.hidden = false;
    const allRevealed = filteredWords.every((item) => state.revealedKeys.has(wordKey(item.word)));
    dom.btnToggleAllMeanings.textContent = allRevealed ? '全部隐藏释义' : '全部展开释义';
  }

  function renderStatePanel({ title, desc, actions = [] }) {
    dom.statePanel.hidden = false;
    dom.wordList.hidden = true;
    dom.flashcardStage.hidden = true;

    dom.stateTitle.textContent = title;
    dom.stateDesc.textContent = desc;

    if (actions.length > 0) {
      dom.stateActions.hidden = false;
      dom.stateActions.innerHTML = actions
        .map(
          (a) =>
            `<button type="button" class="${a.primary ? 'btn-primary' : 'btn-ghost'}" data-state-action="${escapeHtml(a.id)}">${escapeHtml(a.label)}</button>`
        )
        .join('');
    } else {
      dom.stateActions.hidden = true;
      dom.stateActions.innerHTML = '';
    }
  }

  function renderWordList(filteredWords) {
    dom.statePanel.hidden = true;
    dom.flashcardStage.hidden = true;
    dom.wordList.hidden = false;

    const speakBtnHtml = (word) => {
      if (!SUPPORTS_SPEECH) return '';
      return `
        <button
          type="button"
          class="btn-speak"
          data-action="speak"
          data-word="${escapeHtml(word)}"
          aria-label="朗读 ${escapeHtml(word)}"
          title="朗读发音"
        >
          <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
          </svg>
        </button>
      `;
    };

    dom.wordList.innerHTML = filteredWords
      .map((item) => {
        const key = wordKey(item.word);
        const prog = getWordProgress(item.word);
        const revealed = state.revealedKeys.has(key);
        const tagClass = getTagModifierClass(item.tag);

        return `
          <article
            class="word-card${revealed ? ' is-revealed' : ''}${prog.mastered ? ' is-mastered' : ''}"
            data-key="${escapeHtml(key)}"
            data-word="${escapeHtml(item.word)}"
          >
            <div class="word-card-body" data-action="toggle-reveal" tabindex="0" role="button" aria-expanded="${revealed ? 'true' : 'false'}">
              <div class="word-card-top">
                <div class="word-head">
                  <h2 class="word-term">${escapeHtml(item.word)}</h2>
                </div>
                ${item.tag ? `<span class="word-tag ${tagClass}">${escapeHtml(item.tag)}</span>` : ''}
              </div>

              ${
                item.phonetic || SUPPORTS_SPEECH
                  ? `<div class="phonetic-row">
                      ${item.phonetic ? `<span class="word-phonetic">${escapeHtml(item.phonetic)}</span>` : ''}
                      ${speakBtnHtml(item.word)}
                    </div>`
                  : ''
              }

              <div class="meaning-section">
                <div class="meaning-placeholder">
                  <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/>
                    <circle cx="12" cy="12" r="3"/>
                  </svg>
                  <span>点击查看中文释义</span>
                </div>
                <div class="meaning-content">${escapeHtml(item.meaning || '暂无释义')}</div>
              </div>
            </div>

            <div class="word-card-footer">
              <div class="card-action-group">
                <button
                  type="button"
                  class="btn-status btn-status--mastered"
                  data-action="toggle-mastered"
                  aria-pressed="${prog.mastered ? 'true' : 'false'}"
                >
                  <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5"/>
                  </svg>
                  <span>${prog.mastered ? '已掌握' : '标记掌握'}</span>
                </button>

                <button
                  type="button"
                  class="btn-status btn-status--notebook"
                  data-action="toggle-notebook"
                  aria-pressed="${prog.notebook ? 'true' : 'false'}"
                >
                  <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>
                  </svg>
                  <span>${prog.notebook ? '已在生词本' : '生词本'}</span>
                </button>
              </div>

              <button
                type="button"
                class="btn-reveal-toggle"
                data-action="toggle-reveal"
              >${revealed ? '收起' : '释义'}</button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function renderFlashcard() {
    const wordMap = buildWordMap();
    const total = state.flashcardOrder.length;

    if (total === 0) {
      dom.flashcardStage.hidden = true;
      return;
    }

    const currentKey = state.flashcardOrder[state.flashcardIndex];
    const item = wordMap.get(currentKey);
    if (!item) {
      syncFlashcardDeck({ resetIndex: true });
      return renderAll();
    }

    dom.statePanel.hidden = true;
    dom.wordList.hidden = true;
    dom.flashcardStage.hidden = false;

    const prog = getWordProgress(item.word);
    const revealed = state.flashcardRevealed;

    dom.flashcardCounter.textContent = `${state.flashcardIndex + 1} / ${total}`;
    dom.btnFlashcardShuffle.textContent = state.isShuffled ? '已打乱 · 重新随机' : '随机打乱顺序';

    dom.flashcardTag.textContent = item.tag || '词库';
    dom.flashcardTag.className = `word-tag ${getTagModifierClass(item.tag)}`.trim();

    const badges = [];
    if (prog.mastered) {
      badges.push('<span class="status-pill status-pill--mastered">已掌握</span>');
    }
    if (prog.notebook) {
      badges.push('<span class="status-pill status-pill--notebook">生词本</span>');
    }
    dom.flashcardBadges.innerHTML = badges.join('');

    dom.flashcardWord.textContent = item.word;
    dom.flashcardPhonetic.textContent = item.phonetic;
    dom.btnFlashcardSpeak.hidden = !SUPPORTS_SPEECH;

    dom.flashcardMeaning.textContent = item.meaning || '暂无释义';
    dom.flashcardMeaningWrap.hidden = !revealed;
    dom.flashcardHint.hidden = revealed;
    dom.flashcardFooterHint.textContent = revealed ? '点击卡片收起释义' : '点击卡片或按空格展开释义';
    dom.flashcardCard.setAttribute('aria-expanded', String(revealed));

    dom.btnFlashcardPrev.disabled = state.flashcardIndex <= 0;
    dom.btnFlashcardNext.disabled = state.flashcardIndex >= total - 1;

    dom.btnFlashcardMastered.setAttribute('aria-pressed', String(prog.mastered));
    dom.flashcardMasteredText.textContent = prog.mastered ? '已掌握' : '标记掌握';

    dom.btnFlashcardNotebook.setAttribute('aria-pressed', String(prog.notebook));
    dom.flashcardNotebookText.textContent = prog.notebook ? '已在生词本' : '加入生词本';
  }

  function renderAll() {
    renderSampleControlsAndNotice();
    renderProgress();
    renderModeSwitch();
    renderTagFilters();
    renderStatusFilters();

    const filteredWords = getFilteredWords();
    dom.filteredCount.textContent = `显示 ${filteredWords.length} 词`;
    updateRevealAllButton(filteredWords);

    if (state.isLoading && !state.isSampleMode) {
      renderStatePanel({
        title: '正在加载词库…',
        desc: '正在从 ./data/words.json 读取单词数据'
      });
      return;
    }

    if (state.loadError && !state.isSampleMode) {
      renderStatePanel({
        title: '无法读取 ./data/words.json',
        desc: `读取失败（${state.loadError}）。如果直接双击打开本地 HTML 文件，请通过本地服务器或 GitHub Pages 访问，或先加载示例数据预览。`,
        actions: [
          { id: 'load-sample', label: '加载示例预览', primary: true },
          { id: 'retry-fetch', label: '重试加载', primary: false }
        ]
      });
      return;
    }

    if (state.allWords.length === 0) {
      renderStatePanel({
        title: '当前词库为空',
        desc: '可以在 data/words.json 中添加词条，或先切换至示例预览体验功能。',
        actions: [{ id: 'load-sample', label: '加载示例预览', primary: true }]
      });
      return;
    }

    if (filteredWords.length === 0) {
      const hasQuery = state.searchQuery.trim().length > 0;
      const isNotebookEmpty = state.activeStatus === 'notebook' && !hasQuery;
      renderStatePanel({
        title: isNotebookEmpty ? '生词本还是空的' : '没有找到匹配的单词',
        desc: isNotebookEmpty
          ? '复习时遇到容易混淆的词汇，点击「生词本」即可收录到这里集中巩固。'
          : '试试更换搜索关键词，或重置当前的标签与状态筛选条件。',
        actions: [{ id: 'clear-filters', label: '查看全部单词', primary: true }]
      });
      return;
    }

    if (state.viewMode === 'flashcard') {
      syncFlashcardDeck({ resetIndex: false });
      renderFlashcard();
    } else {
      renderWordList(filteredWords);
    }
  }

  // =========================================================================
  // In-Place Card Update (avoids unnecessary list reflow on simple toggles)
  // =========================================================================

  function updateCardElement(cardEl, key, word) {
    const prog = getWordProgress(word);
    const revealed = state.revealedKeys.has(key);

    cardEl.classList.toggle('is-revealed', revealed);
    cardEl.classList.toggle('is-mastered', prog.mastered);

    const bodyEl = cardEl.querySelector('.word-card-body');
    if (bodyEl) bodyEl.setAttribute('aria-expanded', String(revealed));

    const revealToggle = cardEl.querySelector('.btn-reveal-toggle');
    if (revealToggle) revealToggle.textContent = revealed ? '收起' : '释义';

    const masteredBtn = cardEl.querySelector('[data-action="toggle-mastered"]');
    if (masteredBtn) {
      masteredBtn.setAttribute('aria-pressed', String(prog.mastered));
      const label = masteredBtn.querySelector('span');
      if (label) label.textContent = prog.mastered ? '已掌握' : '标记掌握';
    }

    const notebookBtn = cardEl.querySelector('[data-action="toggle-notebook"]');
    if (notebookBtn) {
      notebookBtn.setAttribute('aria-pressed', String(prog.notebook));
      const label = notebookBtn.querySelector('span');
      if (label) label.textContent = prog.notebook ? '已在生词本' : '生词本';
    }
  }

  // =========================================================================
  // Event Binding
  // =========================================================================

  function bindEvents() {
    // Theme toggle
    dom.btnThemeToggle.addEventListener('click', () => {
      const next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
      applyTheme(next, true);
    });

    // Sample preview toggle (header & banner)
    dom.btnSampleToggle.addEventListener('click', () => {
      setSampleMode(!state.isSampleMode);
    });

    dom.btnNoticeAction.addEventListener('click', () => {
      setSampleMode(!state.isSampleMode);
    });

    // Search input
    dom.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      const hasText = state.searchQuery.length > 0;
      dom.btnSearchClear.hidden = !hasText;
      dom.searchKbd.hidden = hasText;
      syncFlashcardDeck({ resetIndex: true });
      renderAll();
    });

    dom.btnSearchClear.addEventListener('click', () => {
      state.searchQuery = '';
      dom.searchInput.value = '';
      dom.btnSearchClear.hidden = true;
      dom.searchKbd.hidden = false;
      dom.searchInput.focus();
      syncFlashcardDeck({ resetIndex: true });
      renderAll();
    });

    // View mode switch
    [dom.btnModeList, dom.btnModeFlashcard].forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-mode');
        if (mode === state.viewMode) return;
        state.viewMode = mode;
        saveViewMode(mode);
        if (mode === 'flashcard') {
          syncFlashcardDeck({ resetIndex: true });
        }
        renderAll();
      });
    });

    // Tag filters (event delegation)
    dom.tagFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tag]');
      if (!btn) return;
      const tag = btn.getAttribute('data-tag');
      if (tag === state.activeTag) return;
      state.activeTag = tag;
      syncFlashcardDeck({ resetIndex: true });
      renderAll();
    });

    // Status filters
    dom.statusFilters.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-status]');
      if (!btn) return;
      const status = btn.getAttribute('data-status');
      if (status === state.activeStatus) return;
      state.activeStatus = status;
      syncFlashcardDeck({ resetIndex: true });
      renderAll();
    });

    // Toggle all meanings in list mode
    dom.btnToggleAllMeanings.addEventListener('click', () => {
      const filtered = getFilteredWords();
      const allRevealed = filtered.every((item) => state.revealedKeys.has(wordKey(item.word)));
      if (allRevealed) {
        filtered.forEach((item) => state.revealedKeys.delete(wordKey(item.word)));
      } else {
        filtered.forEach((item) => state.revealedKeys.add(wordKey(item.word)));
      }
      renderAll();
    });

    // Word list card interactions (event delegation)
    dom.wordList.addEventListener('click', (e) => {
      const speakBtn = e.target.closest('[data-action="speak"]');
      if (speakBtn) {
        e.stopPropagation();
        speakWord(speakBtn.getAttribute('data-word'));
        return;
      }

      const card = e.target.closest('.word-card');
      if (!card) return;
      const key = card.getAttribute('data-key');
      const word = card.getAttribute('data-word');

      const actionEl = e.target.closest('[data-action]');
      if (!actionEl) return;
      const action = actionEl.getAttribute('data-action');

      if (action === 'toggle-reveal') {
        if (state.revealedKeys.has(key)) {
          state.revealedKeys.delete(key);
        } else {
          state.revealedKeys.add(key);
        }
        updateCardElement(card, key, word);
        updateRevealAllButton(getFilteredWords());
        return;
      }

      if (action === 'toggle-mastered' || action === 'toggle-notebook') {
        const flag = action === 'toggle-mastered' ? 'mastered' : 'notebook';
        toggleWordFlag(word, flag);
        renderProgress();
        renderStatusFilters();

        if (state.activeStatus === 'all') {
          updateCardElement(card, key, word);
        } else {
          syncFlashcardDeck({ resetIndex: false });
          renderAll();
        }
      }
    });

    // Keyboard activation for card body reveal
    dom.wordList.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const body = e.target.closest('.word-card-body');
      if (!body || e.target !== body) return;
      e.preventDefault();
      const card = body.closest('.word-card');
      if (!card) return;
      const key = card.getAttribute('data-key');
      const word = card.getAttribute('data-word');
      if (state.revealedKeys.has(key)) {
        state.revealedKeys.delete(key);
      } else {
        state.revealedKeys.add(key);
      }
      updateCardElement(card, key, word);
      updateRevealAllButton(getFilteredWords());
    });

    // Flashcard interactions
    dom.flashcardCard.addEventListener('click', (e) => {
      if (e.target.closest('#btn-flashcard-speak')) return;
      state.flashcardRevealed = !state.flashcardRevealed;
      renderFlashcard();
    });

    dom.btnFlashcardSpeak.addEventListener('click', (e) => {
      e.stopPropagation();
      speakWord(dom.flashcardWord.textContent);
    });

    dom.btnFlashcardPrev.addEventListener('click', () => {
      if (state.flashcardIndex > 0) {
        state.flashcardIndex -= 1;
        state.flashcardRevealed = false;
        renderFlashcard();
      }
    });

    dom.btnFlashcardNext.addEventListener('click', () => {
      if (state.flashcardIndex < state.flashcardOrder.length - 1) {
        state.flashcardIndex += 1;
        state.flashcardRevealed = false;
        renderFlashcard();
      }
    });

    dom.btnFlashcardShuffle.addEventListener('click', () => {
      shuffleFlashcardDeck();
    });

    dom.btnFlashcardMastered.addEventListener('click', () => {
      handleFlashcardToggleFlag('mastered');
    });

    dom.btnFlashcardNotebook.addEventListener('click', () => {
      handleFlashcardToggleFlag('notebook');
    });

    // State panel dynamic actions
    dom.stateActions.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-state-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-state-action');
      if (action === 'load-sample') {
        setSampleMode(true);
      } else if (action === 'retry-fetch') {
        fetchRealWords();
      } else if (action === 'clear-filters') {
        state.activeTag = '全部';
        state.activeStatus = 'all';
        state.searchQuery = '';
        dom.searchInput.value = '';
        dom.btnSearchClear.hidden = true;
        dom.searchKbd.hidden = false;
        syncFlashcardDeck({ resetIndex: true });
        renderAll();
      }
    });

    // Reset progress
    dom.btnResetProgress.addEventListener('click', () => {
      const hasAny = Object.keys(state.progress).length > 0;
      if (!hasAny) return;
      const confirmed = window.confirm('确定要清空本地保存的所有掌握进度与生词本记录吗？此操作无法撤销。');
      if (!confirmed) return;
      state.progress = {};
      saveProgress();
      syncFlashcardDeck({ resetIndex: false });
      renderAll();
    });

    // Global keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const target = e.target;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if (e.key === '/' && !isTyping && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        dom.searchInput.focus();
        dom.searchInput.select();
        return;
      }

      if (e.key === 'Escape' && target === dom.searchInput) {
        if (state.searchQuery) {
          state.searchQuery = '';
          dom.searchInput.value = '';
          dom.btnSearchClear.hidden = true;
          dom.searchKbd.hidden = false;
          syncFlashcardDeck({ resetIndex: true });
          renderAll();
        } else {
          dom.searchInput.blur();
        }
        return;
      }

      if (isTyping || state.viewMode !== 'flashcard' || state.flashcardOrder.length === 0) {
        return;
      }

      if (e.key === ' ') {
        // Avoid double-trigger when focused on a regular button
        if (target && target.tagName === 'BUTTON') return;
        e.preventDefault();
        state.flashcardRevealed = !state.flashcardRevealed;
        renderFlashcard();
      } else if (e.key === 'Enter' && target === dom.flashcardCard) {
        e.preventDefault();
        state.flashcardRevealed = !state.flashcardRevealed;
        renderFlashcard();
      } else if (e.key === 'ArrowLeft') {
        if (state.flashcardIndex > 0) {
          e.preventDefault();
          state.flashcardIndex -= 1;
          state.flashcardRevealed = false;
          renderFlashcard();
        }
      } else if (e.key === 'ArrowRight') {
        if (state.flashcardIndex < state.flashcardOrder.length - 1) {
          e.preventDefault();
          state.flashcardIndex += 1;
          state.flashcardRevealed = false;
          renderFlashcard();
        }
      } else if (e.key === 'm' || e.key === 'M') {
        handleFlashcardToggleFlag('mastered');
      } else if (e.key === 'b' || e.key === 'B') {
        handleFlashcardToggleFlag('notebook');
      }
    });
  }

  function handleFlashcardToggleFlag(flag) {
    const wordMap = buildWordMap();
    const currentKey = state.flashcardOrder[state.flashcardIndex];
    const item = wordMap.get(currentKey);
    if (!item) return;

    toggleWordFlag(item.word, flag);
    renderProgress();
    renderStatusFilters();

    if (state.activeStatus === 'all') {
      renderFlashcard();
    } else {
      syncFlashcardDeck({ resetIndex: false });
      renderAll();
    }
  }

  // =========================================================================
  // Init
  // =========================================================================

  function init() {
    applyTheme(getCurrentTheme(), false);
    bindEvents();
    fetchRealWords();
  }

  init();
})();
