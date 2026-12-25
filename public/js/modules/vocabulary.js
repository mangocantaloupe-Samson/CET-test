/**
 * Module 2: CET-6 Core Vocabulary & Ebbinghaus SRS
 * Supports Today's Review Queue (SRS) + Full Lexicon,
 * Immersive Flashcard Mode (Space / 1-2-3 / Left-Right / R / swipe)
 * and Efficient List Mode (hover/click reveal mask, tag & status filters, live search),
 * plus Web Speech API en-US / en-GB pronunciation for words and examples.
 */

import { store } from '../store.js';
import { escapeHtml, showToast, speakText, stopSpeech, wordKey } from '../utils.js';

const viewState = {
  lastTrack: null,
  queue: 'review', // 'review' | 'all'
  mode: 'flashcard', // 'flashcard' | 'list'
  tag: '全部',
  status: 'all', // 'all' | 'due' | 'new' | 'unknown' | 'fuzzy' | 'mastered' | 'notebook'
  search: '',
  revealAll: false,
  revealedKeys: new Set(),
  expandedDetailKeys: new Set(),
  fcIndex: 0,
  fcFlipped: false,
  sessionDeckKeys: [],
  undoStack: [],
  pendingRewindDir: null,
  pendingPromote: false,
  isAnimatingCard: false
};

function levelLabel(rec) {
  if (!rec) return { text: '未学习', cls: '' };
  if (rec.level === 'unknown') return { text: '不认识', cls: 'badge--danger' };
  if (rec.level === 'fuzzy') return { text: '模糊', cls: 'badge--warning' };
  return { text: `已掌握 · ${rec.intervalDays || 1}天周期`, cls: 'badge--success' };
}

function getFilteredWords(words) {
  const q = viewState.search.trim().toLowerCase();
  const now = Date.now();

  if (viewState.queue === 'review') {
    const { dueWords, newWords } = store.getDueReviewQueue(words, now);
    const combined = [...dueWords, ...newWords.slice(0, 20)];
    return combined.filter((item) => {
      if (viewState.tag !== '全部' && item.tag !== viewState.tag) return false;
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        (item.phonetic || '').toLowerCase().includes(q) ||
        (item.meaning || '').toLowerCase().includes(q)
      );
    });
  }

  return words.filter((item) => {
    if (viewState.tag !== '全部' && item.tag !== viewState.tag) return false;
    const rec = store.getWordSrs(item.word);
    if (viewState.status === 'due' && !store.isWordDue(item.word, now)) return false;
    if (viewState.status === 'new' && rec) return false;
    if (viewState.status === 'unknown' && (!rec || rec.level !== 'unknown')) return false;
    if (viewState.status === 'fuzzy' && (!rec || rec.level !== 'fuzzy')) return false;
    if (viewState.status === 'mastered' && (!rec || rec.level !== 'mastered')) return false;
    if (viewState.status === 'notebook' && !store.isInNotebook(item.word)) return false;

    if (!q) return true;
    return (
      item.word.toLowerCase().includes(q) ||
      (item.phonetic || '').toLowerCase().includes(q) ||
      (item.meaning || '').toLowerCase().includes(q) ||
      (item.tag || '').toLowerCase().includes(q)
    );
  });
}

function getAllTags(words) {
  const tags = ['全部'];
  for (const w of words) {
    if (w.tag && !tags.includes(w.tag)) tags.push(w.tag);
  }
  return tags;
}

export function renderVocabulary(container, ctx, params = {}) {
  const meta = store.trackMeta;
  if (viewState.lastTrack !== store.track) {
    viewState.lastTrack = store.track;
    viewState.tag = '全部';
    viewState.status = 'all';
    viewState.search = '';
    viewState.fcIndex = 0;
    viewState.fcFlipped = false;
    viewState.revealedKeys.clear();
    viewState.expandedDetailKeys.clear();
    viewState.undoStack = [];
    viewState.pendingRewindDir = null;
    viewState.pendingPromote = false;
  }
  if (params.queue) viewState.queue = params.queue;
  if (params.mode) viewState.mode = params.mode;
  if (typeof params.search === 'string') {
    viewState.search = params.search;
    viewState.tag = '全部';
    viewState.status = 'all';
    viewState.fcIndex = 0;
  }

  const words = ctx.datasets.words || [];
  const wordMap = new Map(words.map((w) => [wordKey(w.word), w]));
  const { dueWords, newWords } = store.getDueReviewQueue(words);
  const filtered = getFilteredWords(words);
  const tags = getAllTags(words);

  // Clamp flashcard index safely
  if (filtered.length === 0) {
    viewState.fcIndex = 0;
    viewState.fcFlipped = false;
  } else if (viewState.fcIndex >= filtered.length) {
    viewState.fcIndex = filtered.length - 1;
    viewState.fcFlipped = false;
  }

  const accent = store.state.accent || 'en-US';
  const accentName = accent === 'en-GB' ? '英音 UK' : '美音 US';

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2 class="section-title">${escapeHtml(meta.cn)}核心词汇与艾宾浩斯记忆</h2>
        <p class="section-desc">收录 ${words.length} 个实证高频词 · 今日到期复习 <strong>${dueWords.length}</strong> 词 · 尚余新词 ${newWords.length} 词</p>
      </div>

      <div class="segmented" role="group" aria-label="学习模式切换">
        <button type="button" class="segmented-btn" data-vocab-mode="flashcard" aria-pressed="${viewState.mode === 'flashcard'}">沉浸闪卡</button>
        <button type="button" class="segmented-btn" data-vocab-mode="list" aria-pressed="${viewState.mode === 'list'}">高效列表</button>
      </div>
    </div>

    <div class="vocab-toolbar">
      <div class="vocab-toolbar-row">
        <div class="segmented" role="group" aria-label="词库队列切换">
          <button type="button" class="segmented-btn" data-vocab-queue="review" aria-pressed="${viewState.queue === 'review'}">
            今日复习 <span class="pill-count">${dueWords.length > 0 ? dueWords.length : Math.min(20, newWords.length)}</span>
          </button>
          <button type="button" class="segmented-btn" data-vocab-queue="all" aria-pressed="${viewState.queue === 'all'}">
            全部词库 <span class="pill-count">${words.length}</span>
          </button>
        </div>

        <div class="search-wrap">
          <svg class="icon icon-sm search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
          </svg>
          <input id="vocab-search" class="input" type="search" placeholder="搜索英文、音标或中文释义…" value="${escapeHtml(viewState.search)}" autocomplete="off">
        </div>

        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="btn btn-sm" id="btn-vocab-accent" title="切换英音 / 美音朗读">朗读：${accentName}</button>
          ${
            viewState.mode === 'list'
              ? `<button type="button" class="btn btn-sm btn-subtle" id="btn-vocab-reveal-all">${viewState.revealAll ? '全部遮罩释义' : '全部显示释义'}</button>`
              : ''
          }
        </div>
      </div>

      <div class="filter-row" id="vocab-tag-row">
        ${tags
          .map((t) => {
            const cnt = t === '全部' ? words.length : words.filter((w) => w.tag === t).length;
            return `<button type="button" class="pill" data-vocab-tag="${escapeHtml(t)}" aria-pressed="${viewState.tag === t}">${escapeHtml(t)} <span class="pill-count">${cnt}</span></button>`;
          })
          .join('')}
      </div>

      ${
        viewState.queue === 'all'
          ? `<div class="filter-row" id="vocab-status-row">
              ${[
                ['all', '全部状态'],
                ['due', '待复习'],
                ['new', '未学习'],
                ['unknown', '不认识'],
                ['fuzzy', '模糊'],
                ['mastered', '已掌握'],
                ['notebook', '生词本']
              ]
                .map(
                  ([key, label]) =>
                    `<button type="button" class="btn btn-sm ${viewState.status === key ? 'btn-primary' : 'btn-subtle'}" data-vocab-status="${key}">${label}</button>`
                )
                .join('')}
            </div>`
          : ''
      }
    </div>

    <div id="vocab-stage"></div>
  `;

  const stage = container.querySelector('#vocab-stage');

  if (filtered.length === 0) {
    stage.innerHTML = `
      <div class="empty-state">
        <h3>${viewState.queue === 'review' ? '今日复习队列已完成' : '没有匹配的词汇'}</h3>
        <p>${
          viewState.queue === 'review'
            ? '所有到期词汇均已复习完毕，你可以切换至「全部词库」自由检索或前往阅读/听力模块。'
            : '请尝试清空搜索关键词或调整标签与状态筛选条件。'
        }</p>
        <button type="button" class="btn btn-primary" id="btn-vocab-reset-filter">查看全部词库</button>
      </div>
    `;
    stage.querySelector('#btn-vocab-reset-filter')?.addEventListener('click', () => {
      viewState.queue = 'all';
      viewState.tag = '全部';
      viewState.status = 'all';
      viewState.search = '';
      renderVocabulary(container, ctx);
    });
  } else if (viewState.mode === 'flashcard') {
    renderFlashcardStage(stage, filtered, ctx, container);
  } else {
    renderListStage(stage, filtered, ctx, container, wordMap);
  }

  // Bind toolbar events
  container.querySelectorAll('[data-vocab-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.mode = btn.getAttribute('data-vocab-mode');
      viewState.fcFlipped = false;
      renderVocabulary(container, ctx);
    });
  });

  container.querySelectorAll('[data-vocab-queue]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.queue = btn.getAttribute('data-vocab-queue');
      viewState.fcIndex = 0;
      viewState.fcFlipped = false;
      renderVocabulary(container, ctx);
    });
  });

  container.querySelectorAll('[data-vocab-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.tag = btn.getAttribute('data-vocab-tag');
      viewState.fcIndex = 0;
      viewState.fcFlipped = false;
      renderVocabulary(container, ctx);
    });
  });

  container.querySelectorAll('[data-vocab-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.status = btn.getAttribute('data-vocab-status');
      viewState.fcIndex = 0;
      viewState.fcFlipped = false;
      renderVocabulary(container, ctx);
    });
  });

  const searchInput = container.querySelector('#vocab-search');
  searchInput?.addEventListener('input', (e) => {
    viewState.search = e.target.value;
    viewState.fcIndex = 0;
    viewState.fcFlipped = false;
    renderVocabulary(container, ctx);
    const restored = container.querySelector('#vocab-search');
    if (restored) {
      restored.focus();
      restored.setSelectionRange(restored.value.length, restored.value.length);
    }
  });

  container.querySelector('#btn-vocab-accent')?.addEventListener('click', () => {
    const next = store.state.accent === 'en-GB' ? 'en-US' : 'en-GB';
    store.setAccent(next);
    ctx.syncHeaderControls();
    showToast(`已切换为${next === 'en-GB' ? '英音 (en-GB)' : '美音 (en-US)'}`);
    renderVocabulary(container, ctx);
  });

  container.querySelector('#btn-vocab-reveal-all')?.addEventListener('click', () => {
    viewState.revealAll = !viewState.revealAll;
    if (!viewState.revealAll) viewState.revealedKeys.clear();
    renderVocabulary(container, ctx);
  });

  ctx.registerCleanup(() => stopSpeech());

  // Register active keyboard handler for flashcard mode
  ctx.setKeyHandler((e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (viewState.mode !== 'flashcard' || filtered.length === 0) return;
    const item = filtered[viewState.fcIndex];
    if (!item) return;

    if (e.key === ' ') {
      if (e.target && e.target.tagName === 'BUTTON') return;
      e.preventDefault();
      viewState.fcFlipped = !viewState.fcFlipped;
      renderVocabulary(container, ctx);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (viewState.fcIndex < filtered.length - 1) {
        viewState.fcIndex += 1;
        viewState.fcFlipped = false;
        renderVocabulary(container, ctx);
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (viewState.fcIndex > 0) {
        viewState.fcIndex -= 1;
        viewState.fcFlipped = false;
        renderVocabulary(container, ctx);
      }
    } else if (e.key === 'r' || e.key === 'R' || e.code === 'KeyR') {
      e.preventDefault();
      speakText(item.word, {
        accent: store.state.accent,
        triggerEl: container.querySelector('#btn-fc-speak-word')
      });
    } else if (e.key === 'b' || e.key === 'B' || e.code === 'KeyB') {
      e.preventDefault();
      const added = store.toggleNotebook({ ...item, source: '核心词库' });
      showToast(added ? `已将「${item.word}」加入生词本` : `已从生词本移除「${item.word}」`);
      renderVocabulary(container, ctx);
    } else if (e.key === '1' || e.key === '2' || e.key === '3') {
      e.preventDefault();
      const rating = e.key === '1' ? 'unknown' : e.key === '2' ? 'fuzzy' : 'mastered';
      handleSrsRating(item, rating, filtered, container, ctx);
    } else if (e.key === 'z' || e.key === 'Z' || e.code === 'KeyZ') {
      if (viewState.undoStack.length > 0) {
        e.preventDefault();
        handleUndoLastRating(container, ctx);
      }
    }
  });
}

function handleUndoLastRating(container, ctx) {
  if (viewState.isAnimatingCard || !viewState.undoStack.length) return;
  const last = viewState.undoStack.pop();
  store.restoreWordSrs(last.word, last.prevSrs);

  const words = ctx.datasets.words || [];
  const nextFiltered = getFilteredWords(words);
  const restoredIdx = nextFiltered.findIndex((w) => wordKey(w.word) === wordKey(last.word));
  viewState.fcIndex = restoredIdx !== -1 ? restoredIdx : Math.min(last.prevIndex, Math.max(0, nextFiltered.length - 1));
  viewState.fcFlipped = false;
  viewState.pendingRewindDir = last.dir || 'right';
  viewState.pendingPromote = false;
  showToast(`时光倒流：已恢复「${last.word}」评分`);
  renderVocabulary(container, ctx);
}

function handleSrsRating(item, rating, filtered, container, ctx) {
  if (viewState.isAnimatingCard) return;
  const dir = rating === 'unknown' ? 'left' : rating === 'fuzzy' ? 'up' : 'right';
  const prevRaw = store.getWordSrs(item.word);
  const prevSrs = prevRaw ? { ...prevRaw } : null;

  viewState.undoStack.push({
    word: item.word,
    prevSrs,
    prevIndex: viewState.fcIndex,
    rating,
    dir
  });
  if (viewState.undoStack.length > 20) viewState.undoStack.shift();

  const commit = () => {
    viewState.isAnimatingCard = false;
    const nextRec = store.rateWord(item.word, rating);
    const msg =
      rating === 'unknown'
        ? `「${item.word}」已记为不认识，稍后优先复现`
        : rating === 'fuzzy'
          ? `「${item.word}」已记为模糊，${nextRec.intervalDays} 天后复习`
          : `「${item.word}」已掌握，${nextRec.intervalDays} 天后巩固`;
    showToast(msg);

    if (viewState.queue === 'review' && rating !== 'unknown') {
      viewState.fcFlipped = false;
    } else if (viewState.fcIndex < filtered.length - 1) {
      viewState.fcIndex += 1;
      viewState.fcFlipped = false;
    } else {
      viewState.fcFlipped = false;
    }
    viewState.pendingPromote = true;
    renderVocabulary(container, ctx);
  };

  const cardEl = container.querySelector('#fc-card');
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (cardEl && !reduced) {
    viewState.isAnimatingCard = true;
    cardEl.classList.add(`is-leaving-${dir}`);
    container.querySelector('.fc-stack-back--1')?.classList.add('is-rising');
    window.setTimeout(commit, 215);
  } else {
    commit();
  }
}

function renderFlashcardStage(stage, filtered, ctx, container) {
  const item = filtered[viewState.fcIndex];
  const rec = store.getWordSrs(item.word);
  const lvl = levelLabel(rec);
  const inNb = store.isInNotebook(item.word);
  const remainingAhead = Math.max(0, filtered.length - 1 - viewState.fcIndex);
  const canUndo = viewState.undoStack.length > 0;

  const rewindCls = viewState.pendingRewindDir ? `is-rewinding-${viewState.pendingRewindDir}` : '';
  const promoteCls = !rewindCls && viewState.pendingPromote ? 'is-promoting' : '';
  viewState.pendingRewindDir = null;
  viewState.pendingPromote = false;

  const collocationsHtml =
    Array.isArray(item.collocations) && item.collocations.length
      ? `<div class="fc-chip-row"><span style="color:var(--text-tertiary);font-size:12px;">高频搭配：</span>${item.collocations
          .map((c) => `<span class="fc-chip">${escapeHtml(c)}</span>`)
          .join('')}</div>`
      : '';

  const synonymsHtml =
    Array.isArray(item.synonyms) && item.synonyms.length
      ? `<div class="fc-chip-row"><span style="color:var(--text-tertiary);font-size:12px;">同义替换：</span>${item.synonyms
          .map((s) => `<span class="fc-chip">${escapeHtml(s)}</span>`)
          .join('')}</div>`
      : '';

  const exampleHtml = item.example_en
    ? `<div class="fc-example">
        <div class="fc-example-en">
          <span>${escapeHtml(item.example_en)}</span>
          <button type="button" class="btn btn-sm btn-icon btn-subtle" id="btn-fc-speak-ex" title="朗读例句" aria-label="朗读例句">
            <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
          </button>
        </div>
        ${item.example_cn ? `<div class="fc-example-cn">${escapeHtml(item.example_cn)}</div>` : ''}
      </div>`
    : '';

  const tipHtml = item.exam_tip
    ? `<div class="fc-tip"><strong>考点提示：</strong>${escapeHtml(item.exam_tip)}</div>`
    : '';

  stage.innerHTML = `
    <div class="flashcard-wrap">
      <div class="flashcard-topbar">
        <span class="tabular" style="font-weight:600;color:var(--text-primary);">${viewState.fcIndex + 1} / ${filtered.length}</span>
        <div style="display:flex;align-items:center;gap:8px;">
          <button type="button" class="btn btn-sm btn-subtle" id="btn-fc-undo" ${canUndo ? '' : 'disabled'} title="撤销上一张打分，卡片倒流飞回 (快捷键 Z)">
            ↶ 时光倒流
          </button>
          <button type="button" class="btn btn-sm ${inNb ? 'btn-warning-soft' : ''}" id="btn-fc-notebook">
            ${inNb ? '已在生词本' : '加入生词本'}
          </button>
        </div>
      </div>

      <div class="flashcard-scene fc-deck-scene">
        ${remainingAhead >= 2 ? '<div class="fc-stack-back fc-stack-back--2" aria-hidden="true"></div>' : ''}
        ${remainingAhead >= 1 ? '<div class="fc-stack-back fc-stack-back--1" aria-hidden="true"></div>' : ''}
        <article class="flashcard-card has-sheen ${rewindCls} ${promoteCls}" id="fc-card" tabindex="0" role="button" aria-expanded="${viewState.fcFlipped}">
          <div class="fc-top">
            <span class="badge badge--accent">${escapeHtml(item.tag || '六级词库')}</span>
            <div class="fc-badges">
              <span class="badge ${lvl.cls}">${escapeHtml(lvl.text)}</span>
              ${inNb ? '<span class="badge badge--warning">生词本</span>' : ''}
            </div>
          </div>

          <div class="fc-center">
            <h3 class="fc-word">${escapeHtml(item.word)}</h3>
            <div class="fc-phonetic-row">
              ${item.phonetic ? `<span class="fc-phonetic">${escapeHtml(item.phonetic)}</span>` : ''}
              <button type="button" class="btn btn-sm btn-icon btn-subtle" id="btn-fc-speak-word" title="朗读单词 (快捷键 R)" aria-label="朗读单词">
                <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
              </button>
            </div>
            ${item.frequency ? `<div class="fc-freq">${escapeHtml(item.frequency)}</div>` : ''}

            ${
              viewState.fcFlipped
                ? `<div class="fc-back">
                    <div class="fc-meaning">${escapeHtml(item.meaning || '暂无释义')}</div>
                    ${exampleHtml}
                    <div class="fc-meta-list">
                      ${collocationsHtml}
                      ${synonymsHtml}
                      ${tipHtml}
                    </div>
                  </div>`
                : `<div class="fc-hint">点击卡片或按空格键查看释义、例句与考点</div>`
            }
          </div>

          <div style="text-align:center;font-size:12px;color:var(--text-tertiary);">
            ${viewState.fcFlipped ? '根据记忆程度在下方打分，系统将按艾宾浩斯曲线安排下次复习' : '先尝试回忆词义与搭配，再翻面核对'}
          </div>
        </article>
      </div>

      <div class="srs-bar" role="group" aria-label="艾宾浩斯记忆反馈">
        <button type="button" class="srs-btn srs-btn--unknown ${rec?.level === 'unknown' ? 'is-selected' : ''}" data-srs-rate="unknown">
          <span class="srs-btn-title">1 · 不认识</span>
          <span class="srs-btn-sub">10 分钟后复现</span>
        </button>
        <button type="button" class="srs-btn srs-btn--fuzzy ${rec?.level === 'fuzzy' ? 'is-selected' : ''}" data-srs-rate="fuzzy">
          <span class="srs-btn-title">2 · 模糊</span>
          <span class="srs-btn-sub">1–4 天内巩固</span>
        </button>
        <button type="button" class="srs-btn srs-btn--mastered ${rec?.level === 'mastered' ? 'is-selected' : ''}" data-srs-rate="mastered">
          <span class="srs-btn-title">3 · 已掌握</span>
          <span class="srs-btn-sub">按遗忘曲线递增</span>
        </button>
      </div>

      <div class="fc-nav-row">
        <button type="button" class="btn" id="btn-fc-prev" ${viewState.fcIndex <= 0 ? 'disabled' : ''}>← 上一词</button>
        <button type="button" class="btn btn-subtle" id="btn-fc-flip">${viewState.fcFlipped ? '收起背面' : '翻面查看释义'}</button>
        <button type="button" class="btn" id="btn-fc-next" ${viewState.fcIndex >= filtered.length - 1 ? 'disabled' : ''}>下一词 →</button>
      </div>

      <div class="kbd-bar" aria-hidden="true">
        <span><kbd class="kbd">Space</kbd>翻面</span>
        <span><kbd class="kbd">1</kbd><kbd class="kbd">2</kbd><kbd class="kbd">3</kbd>标记熟练度</span>
        <span><kbd class="kbd">Z</kbd>时光倒流</span>
        <span><kbd class="kbd">←</kbd><kbd class="kbd">→</kbd>切换</span>
        <span><kbd class="kbd">R</kbd>朗读</span>
        <span><kbd class="kbd">B</kbd>生词本</span>
      </div>
    </div>
  `;

  const cardEl = stage.querySelector('#fc-card');
  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartScrollY = 0;
  let hasTouchStart = false;
  let touchMoved = false;

  cardEl?.addEventListener('touchstart', (e) => {
    const touch = e.touches[0] || e.changedTouches[0];
    touchStartX = touch?.clientX || 0;
    touchStartY = touch?.clientY || 0;
    touchStartScrollY = window.scrollY;
    hasTouchStart = true;
    touchMoved = false;
  }, { passive: true });

  cardEl?.addEventListener('touchmove', (e) => {
    if (!hasTouchStart || touchMoved) return;
    const touch = e.touches[0] || e.changedTouches[0];
    if (!touch) return;
    const dy = Math.abs(touch.clientY - touchStartY);
    const dx = Math.abs(touch.clientX - touchStartX);
    if (dy > 8 || dx > 8) {
      touchMoved = true;
    }
  }, { passive: true });

  cardEl?.addEventListener('touchcancel', () => {
    hasTouchStart = false;
    touchMoved = false;
  }, { passive: true });

  cardEl?.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    const scrolled = hasTouchStart && (touchMoved || Math.abs(window.scrollY - touchStartScrollY) > 8);
    hasTouchStart = false;
    touchMoved = false;
    if (scrolled) return;
    cardEl.classList.add('is-flipping');
    window.setTimeout(() => {
      viewState.fcFlipped = !viewState.fcFlipped;
      renderVocabulary(container, ctx);
    }, 90);
  });

  stage.querySelector('#btn-fc-undo')?.addEventListener('click', () => {
    handleUndoLastRating(container, ctx);
  });

  stage.querySelector('#btn-fc-speak-word')?.addEventListener('click', (e) => {
    e.stopPropagation();
    speakText(item.word, { accent: store.state.accent, triggerEl: e.currentTarget });
  });

  stage.querySelector('#btn-fc-speak-ex')?.addEventListener('click', (e) => {
    e.stopPropagation();
    speakText(item.example_en, { accent: store.state.accent, rate: 0.92, triggerEl: e.currentTarget });
  });

  stage.querySelector('#btn-fc-notebook')?.addEventListener('click', () => {
    const added = store.toggleNotebook({ ...item, source: '核心词库' });
    showToast(added ? `已将「${item.word}」加入生词本` : `已从生词本移除「${item.word}」`);
    renderVocabulary(container, ctx);
  });

  stage.querySelectorAll('[data-srs-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      handleSrsRating(item, btn.getAttribute('data-srs-rate'), filtered, container, ctx);
    });
  });

  stage.querySelector('#btn-fc-prev')?.addEventListener('click', () => {
    if (viewState.fcIndex > 0) {
      viewState.fcIndex -= 1;
      viewState.fcFlipped = false;
      renderVocabulary(container, ctx);
    }
  });

  stage.querySelector('#btn-fc-next')?.addEventListener('click', () => {
    if (viewState.fcIndex < filtered.length - 1) {
      viewState.fcIndex += 1;
      viewState.fcFlipped = false;
      renderVocabulary(container, ctx);
    }
  });

  stage.querySelector('#btn-fc-flip')?.addEventListener('click', () => {
    viewState.fcFlipped = !viewState.fcFlipped;
    renderVocabulary(container, ctx);
  });
}

function renderListStage(stage, filtered, ctx, container, wordMap) {
  stage.innerHTML = `
    <div style="margin-bottom:10px;font-size:12.5px;color:var(--text-tertiary);" class="tabular">
      共匹配 ${filtered.length} 个词汇 · 鼠标划过或点击释义条即可显示中文
    </div>
    <div class="word-list-grid">
      ${filtered
        .map((item) => {
          const k = wordKey(item.word);
          const rec = store.getWordSrs(item.word);
          const lvl = levelLabel(rec);
          const inNb = store.isInNotebook(item.word);
          const revealed = viewState.revealAll || viewState.revealedKeys.has(k);
          const expanded = viewState.expandedDetailKeys.has(k);
          const hasRichDetails = Boolean(item.example_en || (item.collocations && item.collocations.length) || item.exam_tip);

          return `
            <article class="card word-card ${revealed ? 'is-revealed' : ''}" data-list-key="${escapeHtml(k)}">
              <div class="word-card-head">
                <div>
                  <h3 class="word-term">${escapeHtml(item.word)}</h3>
                  <div class="word-phonetic-line">
                    <span>${escapeHtml(item.phonetic || '')}</span>
                    <button type="button" class="btn btn-sm btn-icon btn-subtle" data-list-action="speak" title="朗读" aria-label="朗读 ${escapeHtml(item.word)}">
                      <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                    </button>
                  </div>
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;">
                  ${item.tag ? `<span class="badge badge--accent">${escapeHtml(item.tag)}</span>` : ''}
                  ${rec ? `<span class="badge ${lvl.cls}">${escapeHtml(lvl.text.split(' · ')[0])}</span>` : ''}
                </div>
              </div>

              <div class="meaning-mask" data-list-action="toggle-reveal" role="button" tabindex="0">
                <div class="meaning-mask-text">${escapeHtml(item.meaning || '暂无释义')}</div>
                <div class="meaning-mask-label">划过或点击查看中文释义</div>
              </div>

              ${
                expanded && hasRichDetails
                  ? `<div class="word-detail-box">
                      ${
                        item.example_en
                          ? `<div>
                              <span style="font-family:var(--font-serif);color:var(--text-primary);">${escapeHtml(item.example_en)}</span>
                              <button type="button" class="btn btn-sm btn-subtle" style="height:22px;padding:0 6px;margin-left:6px;font-size:11px;" data-list-action="speak-example">读例句</button>
                              ${item.example_cn ? `<div style="margin-top:2px;">${escapeHtml(item.example_cn)}</div>` : ''}
                            </div>`
                          : ''
                      }
                      ${
                        item.collocations?.length
                          ? `<div class="fc-chip-row">${item.collocations.map((c) => `<span class="fc-chip">${escapeHtml(c)}</span>`).join('')}</div>`
                          : ''
                      }
                      ${item.exam_tip ? `<div class="fc-tip">${escapeHtml(item.exam_tip)}</div>` : ''}
                    </div>`
                  : ''
              }

              <div class="word-card-foot">
                <div class="word-card-btns">
                  <button type="button" class="btn btn-sm ${rec?.level === 'mastered' ? 'btn-success-soft' : ''}" data-list-action="rate-mastered">已掌握</button>
                  <button type="button" class="btn btn-sm ${rec?.level === 'fuzzy' ? 'btn-warning-soft' : ''}" data-list-action="rate-fuzzy">模糊</button>
                  <button type="button" class="btn btn-sm ${inNb ? 'btn-warning-soft' : ''}" data-list-action="toggle-notebook">${inNb ? '已在生词本' : '生词本'}</button>
                </div>
                ${
                  hasRichDetails
                    ? `<button type="button" class="btn btn-sm btn-subtle" data-list-action="toggle-detail">${expanded ? '收起例句' : '例句与考点'}</button>`
                    : ''
                }
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  stage.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-list-action]');
    const card = e.target.closest('[data-list-key]');
    if (!actionEl || !card) return;
    const key = card.getAttribute('data-list-key');
    const item = wordMap.get(key);
    if (!item) return;

    const act = actionEl.getAttribute('data-list-action');
    if (act === 'speak') {
      speakText(item.word, { accent: store.state.accent, triggerEl: actionEl });
    } else if (act === 'speak-example') {
      speakText(item.example_en, { accent: store.state.accent, rate: 0.92, triggerEl: actionEl });
    } else if (act === 'toggle-reveal') {
      if (viewState.revealedKeys.has(key)) viewState.revealedKeys.delete(key);
      else viewState.revealedKeys.add(key);
      card.classList.toggle('is-revealed', viewState.revealAll || viewState.revealedKeys.has(key));
    } else if (act === 'toggle-detail') {
      if (viewState.expandedDetailKeys.has(key)) viewState.expandedDetailKeys.delete(key);
      else viewState.expandedDetailKeys.add(key);
      renderVocabulary(container, ctx);
    } else if (act === 'rate-mastered') {
      store.rateWord(item.word, 'mastered');
      showToast(`已标记「${item.word}」为已掌握`);
      renderVocabulary(container, ctx);
    } else if (act === 'rate-fuzzy') {
      store.rateWord(item.word, 'fuzzy');
      showToast(`已标记「${item.word}」为模糊，已加入复习计划`);
      renderVocabulary(container, ctx);
    } else if (act === 'toggle-notebook') {
      const added = store.toggleNotebook({ ...item, source: '核心词库' });
      showToast(added ? `已将「${item.word}」加入生词本` : `已从生词本移除「${item.word}」`);
      renderVocabulary(container, ctx);
    }
  });
}
