/**
 * Module 4: CET-6 Writing, Translation & Contemporary China Translation Sight-Drill ("眼熟训练")
 * Features:
 * 1. Six-level Writing Studio (given opening, template/golden-sentence/pitfall drawer, 30-min countdown, side-by-side comparison)
 * 2. Paragraph Translation Studio (keywords, high-score vs fallback reference comparison, grammar traps)
 * 3. Translation Vocabulary Sight-Recognition Trainer ("眼熟训练"):
 *    - 140+ contemporary China development & CET-6 high-frequency phrases (低空经济, 银发经济, 消除贫困, 伟大复兴, 新质生产力...)
 *    - 3 training modes: 极速眼熟闪刷 (Flash Drill) / 看中选英速测 (4-Choice Speed Quiz w/ Combo Streak) / 分类词表速览 (Cheat Sheet w/ EN Mask)
 */

import { store } from '../store.js';
import {
  copyToClipboard,
  countEnglishWords,
  escapeHtml,
  formatClock,
  showToast,
  speakText
} from '../utils.js';
import { playExamEntryRitual } from '../effects.js?v=20261225studio8';

const viewState = {
  lastTrack: null,
  mode: 'writing', // 'writing' | 'translation' | 'drill'
  writingId: null,
  translationId: null,
  drawerTab: 'outline', // 'outline' | 'templates' | 'golden' | 'upgrades'
  drafts: {},
  showCompare: false,
  showBasicRef: false,
  timerRemaining: 30 * 60,
  timerRunning: false,

  // Sight-Recognition Trainer ("眼熟训练") state
  drillSubMode: 'flash', // 'flash' | 'quiz' | 'sheet'
  drillCategory: '全部',
  drillOnlyUnmastered: false,
  drillSearch: '',
  drillIndex: 0,
  drillFlipped: false,
  drillShuffledIds: null,
  drillRevealAll: false,
  drillRevealedIds: new Set(),
  drillUndoStack: [],
  drillRewindDir: null,
  drillPromote: false,
  drillAnimating: false,

  // Speed Quiz state
  quizCombo: 0,
  quizAnswered: 0,
  quizCorrect: 0,
  quizCurrentId: null,
  quizOptions: [],
  quizPicked: null
};

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function drillLevelBadge(level) {
  if (level === 'fluent') return { text: '脱口而出', cls: 'badge--success' };
  if (level === 'familiar') return { text: '已眼熟', cls: 'badge--accent' };
  if (level === 'unfamiliar') return { text: '待强化', cls: 'badge--danger' };
  return { text: '未刷过', cls: '' };
}

function getDrillCategories(phrases) {
  const cats = ['全部'];
  for (const p of phrases) {
    if (p.category && !cats.includes(p.category)) cats.push(p.category);
  }
  return cats;
}

function getFilteredPhrases(phrases) {
  const q = viewState.drillSearch.trim().toLowerCase();
  let list = phrases.filter((p) => {
    if (viewState.drillCategory !== '全部' && p.category !== viewState.drillCategory) return false;
    if (viewState.drillOnlyUnmastered && store.getTranslationPhraseStatus(p.id) === 'fluent') return false;
    if (!q) return true;
    return (
      p.cn.toLowerCase().includes(q) ||
      p.en.toLowerCase().includes(q) ||
      (p.alt || []).some((a) => a.toLowerCase().includes(q)) ||
      (p.category || '').toLowerCase().includes(q)
    );
  });

  if (Array.isArray(viewState.drillShuffledIds) && viewState.drillShuffledIds.length) {
    const rank = new Map(viewState.drillShuffledIds.map((id, i) => [id, i]));
    list = [...list].sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999));
  }
  return list;
}

function prepareNextQuizQuestion(pool, allPhrases) {
  if (!pool.length) {
    viewState.quizCurrentId = null;
    viewState.quizOptions = [];
    viewState.quizPicked = null;
    return;
  }
  const candidates = pool.length > 1 ? pool.filter((p) => p.id !== viewState.quizCurrentId) : pool;
  const target = candidates[Math.floor(Math.random() * candidates.length)];
  const distractors = [];

  for (const d of shuffleArray(target.distractors || [])) {
    if (d && d.toLowerCase() !== target.en.toLowerCase() && !distractors.includes(d)) {
      distractors.push(d);
    }
    if (distractors.length >= 3) break;
  }
  if (distractors.length < 3) {
    const others = shuffleArray(allPhrases.filter((p) => p.id !== target.id));
    for (const o of others) {
      if (!distractors.includes(o.en) && o.en !== target.en) distractors.push(o.en);
      if (distractors.length >= 3) break;
    }
  }

  viewState.quizCurrentId = target.id;
  viewState.quizOptions = shuffleArray([target.en, ...distractors.slice(0, 3)]);
  viewState.quizPicked = null;
}

export function renderWriting(container, ctx, params = {}) {
  const meta = store.trackMeta;
  if (viewState.lastTrack !== store.track) {
    viewState.lastTrack = store.track;
    viewState.writingId = null;
    viewState.translationId = null;
    viewState.showCompare = false;
    viewState.drillCategory = '全部';
    viewState.drillSearch = '';
    viewState.drillIndex = 0;
    viewState.drillFlipped = false;
    viewState.drillShuffledIds = null;
    viewState.drillRevealedIds.clear();
    viewState.drillUndoStack = [];
    viewState.drillRewindDir = null;
    viewState.drillPromote = false;
    viewState.quizCurrentId = null;
    viewState.quizPicked = null;
    viewState.quizCombo = 0;
  }

  if (params.mode && ['writing', 'translation', 'drill'].includes(params.mode)) {
    viewState.mode = params.mode;
  }

  const wt = ctx.datasets.writingTranslation || {};
  const writingTasks = wt.writing_tasks || [];
  const translationTasks = wt.translation_tasks || [];
  const phrases = ctx.datasets.translationPhrases || [];

  const isWriting = viewState.mode === 'writing';
  const isTranslation = viewState.mode === 'translation';
  const isDrill = viewState.mode === 'drill';

  const headerHtml = `
    <div class="section-header">
      <div>
        <h2 class="section-title">${escapeHtml(meta.short)} 写作与翻译实战中心</h2>
        <p class="section-desc">覆盖${escapeHtml(meta.cn)}历年真题写作、段落翻译与 <strong>${phrases.length} 个</strong> 高频翻译词组「眼熟训练」</p>
      </div>

      <div class="segmented" role="group" aria-label="写作、翻译或眼熟训练切换">
        <button type="button" class="segmented-btn" data-wt-mode="writing" aria-pressed="${isWriting}">${escapeHtml(meta.cn)}写作 (${writingTasks.length})</button>
        <button type="button" class="segmented-btn" data-wt-mode="translation" aria-pressed="${isTranslation}">段落翻译 (${translationTasks.length})</button>
        <button type="button" class="segmented-btn" data-wt-mode="drill" aria-pressed="${isDrill}">翻译眼熟训练 (${phrases.length})</button>
      </div>
    </div>
  `;

  if (isDrill) {
    renderSightDrillView(container, ctx, headerHtml, phrases);
  } else {
    renderEditorView(container, ctx, headerHtml, wt);
  }
}

// =========================================================================
// Sub-Module A: Translation Vocabulary Sight-Recognition Trainer ("眼熟训练")
// =========================================================================

function renderSightDrillView(container, ctx, headerHtml, phrases) {
  const meta = store.trackMeta;
  if (!phrases.length) {
    container.innerHTML = `${headerHtml}<div class="empty-state"><h3>暂无 ${escapeHtml(meta.short)} 翻译高频词组数据</h3><p>请在 ${escapeHtml(meta.dataBase)}/translation_phrases.json 中配置词库。</p></div>`;
    bindTopModeSwitch(container, ctx);
    return;
  }

  const categories = getDrillCategories(phrases);
  const filtered = getFilteredPhrases(phrases);
  const phraseMap = new Map(phrases.map((p) => [p.id, p]));

  const fluentCount = phrases.filter((p) => store.getTranslationPhraseStatus(p.id) === 'fluent').length;
  const familiarCount = phrases.filter((p) => store.getTranslationPhraseStatus(p.id) === 'familiar').length;
  const masteredTotal = fluentCount + familiarCount;
  const pct = Math.round((masteredTotal / phrases.length) * 100);

  if (filtered.length === 0) {
    viewState.drillIndex = 0;
    viewState.drillFlipped = false;
  } else if (viewState.drillIndex >= filtered.length) {
    viewState.drillIndex = filtered.length - 1;
    viewState.drillFlipped = false;
  }

  container.innerHTML = `
    ${headerHtml}

    <section class="card sight-summary-bar" aria-label="翻译眼熟训练进度与模式">
      <div class="sight-progress-block">
        <div class="sight-progress-head">
          <span>眼熟掌握进度：<strong>${masteredTotal} / ${phrases.length}</strong>（脱口而出 ${fluentCount} · 已眼熟 ${familiarCount}）</span>
          <span class="tabular" style="font-weight:650;">${pct}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill progress-fill--success" style="width:${pct}%"></div>
        </div>
      </div>

      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <span class="badge">速测最高连对 ×${store.current.translationQuizBestCombo || 0}</span>
        <div class="segmented" role="group" aria-label="眼熟训练子模式">
          <button type="button" class="segmented-btn" data-drill-sub="flash" aria-pressed="${viewState.drillSubMode === 'flash'}">极速闪刷</button>
          <button type="button" class="segmented-btn" data-drill-sub="quiz" aria-pressed="${viewState.drillSubMode === 'quiz'}">看中选英速测</button>
          <button type="button" class="segmented-btn" data-drill-sub="sheet" aria-pressed="${viewState.drillSubMode === 'sheet'}">分类词表速览</button>
        </div>
      </div>
    </section>

    <div class="vocab-toolbar">
      <div class="filter-row">
        ${categories
          .map((cat) => {
            const cnt = cat === '全部' ? phrases.length : phrases.filter((p) => p.category === cat).length;
            return `<button type="button" class="pill" data-drill-cat="${escapeHtml(cat)}" aria-pressed="${viewState.drillCategory === cat}">${escapeHtml(cat)} <span class="pill-count">${cnt}</span></button>`;
          })
          .join('')}
      </div>

      <div class="vocab-toolbar-row">
        <div class="search-wrap">
          <svg class="icon icon-sm search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
          </svg>
          <input id="drill-search" class="input" type="search" placeholder="搜索中文热词或英文译法（如 低空经济、银发经济、消除贫困）…" value="${escapeHtml(viewState.drillSearch)}" autocomplete="off">
        </div>

        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${viewState.drillOnlyUnmastered ? 'btn-primary' : ''}" id="btn-drill-unmastered">
            ${viewState.drillOnlyUnmastered ? '仅看未脱口而出：开' : '仅看未脱口而出'}
          </button>
          ${
            viewState.drillSubMode === 'flash'
              ? `<button type="button" class="btn btn-sm btn-subtle" id="btn-drill-shuffle">随机打乱</button>`
              : ''
          }
          ${
            viewState.drillSubMode === 'sheet'
              ? `<button type="button" class="btn btn-sm btn-subtle" id="btn-drill-reveal-all">${viewState.drillRevealAll ? '全部遮罩英文' : '全部显示英文'}</button>`
              : ''
          }
        </div>
      </div>
    </div>

    <div id="sight-drill-stage"></div>
  `;

  bindTopModeSwitch(container, ctx);

  const stage = container.querySelector('#sight-drill-stage');

  if (!filtered.length) {
    stage.innerHTML = `
      <div class="empty-state">
        <h3>当前筛选下已全部「脱口而出」或无匹配词条</h3>
        <p>你可以关闭筛选条件查看全部 ${phrases.length} 个当代中国与六级高频翻译词组。</p>
        <button type="button" class="btn btn-primary" id="btn-drill-reset">显示全部词组</button>
      </div>
    `;
    stage.querySelector('#btn-drill-reset')?.addEventListener('click', () => {
      viewState.drillCategory = '全部';
      viewState.drillOnlyUnmastered = false;
      viewState.drillSearch = '';
      renderWriting(container, ctx);
    });
  } else if (viewState.drillSubMode === 'flash') {
    renderDrillFlash(stage, filtered, container, ctx);
  } else if (viewState.drillSubMode === 'quiz') {
    renderDrillQuiz(stage, filtered, phrases, phraseMap, container, ctx);
  } else {
    renderDrillSheet(stage, filtered, phraseMap, container, ctx);
  }

  // Bind filter & sub-mode controls
  container.querySelectorAll('[data-drill-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.drillSubMode = btn.getAttribute('data-drill-sub');
      viewState.drillFlipped = false;
      if (viewState.drillSubMode === 'quiz') {
        prepareNextQuizQuestion(filtered, phrases);
      }
      renderWriting(container, ctx);
    });
  });

  container.querySelectorAll('[data-drill-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.drillCategory = btn.getAttribute('data-drill-cat');
      viewState.drillIndex = 0;
      viewState.drillFlipped = false;
      if (viewState.drillSubMode === 'quiz') {
        prepareNextQuizQuestion(getFilteredPhrases(phrases), phrases);
      }
      renderWriting(container, ctx);
    });
  });

  container.querySelector('#btn-drill-unmastered')?.addEventListener('click', () => {
    viewState.drillOnlyUnmastered = !viewState.drillOnlyUnmastered;
    viewState.drillIndex = 0;
    viewState.drillFlipped = false;
    renderWriting(container, ctx);
  });

  container.querySelector('#btn-drill-shuffle')?.addEventListener('click', () => {
    viewState.drillShuffledIds = shuffleArray(phrases.map((p) => p.id));
    viewState.drillIndex = 0;
    viewState.drillFlipped = false;
    showToast('已随机打乱翻译热词顺序');
    renderWriting(container, ctx);
  });

  container.querySelector('#btn-drill-reveal-all')?.addEventListener('click', () => {
    viewState.drillRevealAll = !viewState.drillRevealAll;
    if (!viewState.drillRevealAll) viewState.drillRevealedIds.clear();
    renderWriting(container, ctx);
  });

  container.querySelector('#drill-search')?.addEventListener('input', (e) => {
    viewState.drillSearch = e.target.value;
    viewState.drillIndex = 0;
    viewState.drillFlipped = false;
    renderWriting(container, ctx);
    const restored = container.querySelector('#drill-search');
    if (restored) {
      restored.focus();
      restored.setSelectionRange(restored.value.length, restored.value.length);
    }
  });
}

function renderDrillFlash(stage, filtered, container, ctx) {
  const item = filtered[viewState.drillIndex];
  const st = store.getTranslationPhraseStatus(item.id);
  const badge = drillLevelBadge(st);
  const inNb = store.isInNotebook(item.en);
  const hotStars = '★'.repeat(item.hot_level || 2);
  const remainingAhead = Math.max(0, filtered.length - 1 - viewState.drillIndex);
  const canUndo = viewState.drillUndoStack.length > 0;

  const rewindCls = viewState.drillRewindDir ? `is-rewinding-${viewState.drillRewindDir}` : '';
  const promoteCls = !rewindCls && viewState.drillPromote ? 'is-promoting' : '';
  viewState.drillRewindDir = null;
  viewState.drillPromote = false;

  stage.innerHTML = `
    <div class="sight-stage">
      <div class="flashcard-topbar">
        <span class="tabular" style="font-weight:620;color:var(--text-primary);">${viewState.drillIndex + 1} / ${filtered.length}</span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="btn btn-sm btn-subtle" id="btn-sight-undo" ${canUndo ? '' : 'disabled'} title="撤销上一张打分，卡片倒流飞回 (快捷键 Z)">
            ↶ 时光倒流
          </button>
          <button type="button" class="btn btn-sm ${inNb ? 'btn-warning-soft' : ''}" id="btn-sight-notebook">
            ${inNb ? '已在生词本' : '+ 加入生词本'}
          </button>
        </div>
      </div>

      <div class="fc-deck-scene sight-deck-scene">
        ${remainingAhead >= 2 ? '<div class="fc-stack-back fc-stack-back--2" aria-hidden="true"></div>' : ''}
        ${remainingAhead >= 1 ? '<div class="fc-stack-back fc-stack-back--1" aria-hidden="true"></div>' : ''}
        <article class="sight-card has-sheen ${rewindCls} ${promoteCls}" id="sight-flash-card" tabindex="0" role="button" aria-expanded="${viewState.drillFlipped}">
          <div class="fc-top">
            <div class="fc-badges">
              <span class="badge badge--accent">${escapeHtml(item.category)}</span>
              <span class="badge badge--warning" title="六级命题热度">${hotStars} ${item.hot_level >= 3 ? '必考热词' : '高频词组'}</span>
            </div>
            <span class="badge ${badge.cls}">${escapeHtml(badge.text)}</span>
          </div>

          <div class="fc-center">
            <div style="font-size:12px;color:var(--text-tertiary);margin-bottom:8px;">看到中文词组，能否 2 秒内反应出地道英文？</div>
            <h3 class="sight-cn-main">${escapeHtml(item.cn)}</h3>

            ${
              viewState.drillFlipped
                ? `<div class="fc-back">
                    <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:10px;">
                      <div class="sight-en-main">${escapeHtml(item.en)}</div>
                      <button type="button" class="btn btn-sm btn-icon btn-subtle" id="btn-sight-speak" title="朗读译法 (快捷键 R)" aria-label="朗读英文词组">
                        <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                      </button>
                    </div>

                    ${
                      item.alt?.length
                        ? `<div class="fc-chip-row" style="justify-content:center;margin-bottom:14px;">
                            <span style="font-size:12px;color:var(--text-tertiary);">高分替代表达：</span>
                            ${item.alt.map((a) => `<span class="fc-chip">${escapeHtml(a)}</span>`).join('')}
                          </div>`
                        : ''
                    }

                    ${
                      item.example_en
                        ? `<div class="fc-example">
                            <div class="fc-example-en">
                              <span>${escapeHtml(item.example_en)}</span>
                              <button type="button" class="btn btn-sm btn-icon btn-subtle" id="btn-sight-speak-ex" title="朗读例句" aria-label="朗读例句">
                                <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                              </button>
                            </div>
                            ${item.example_cn ? `<div class="fc-example-cn">${escapeHtml(item.example_cn)}</div>` : ''}
                          </div>`
                        : ''
                    }

                    ${item.pitfall ? `<div class="fc-tip fc-tip--warning"><strong>避坑提醒：</strong>${escapeHtml(item.pitfall)}</div>` : ''}
                  </div>`
                : `<div class="fc-hint">点击卡片或按空格键核对官方高分英文与避坑提示</div>`
            }
          </div>

          <div style="text-align:center;font-size:12px;color:var(--text-tertiary);">
            ${viewState.drillFlipped ? '标记熟练度后自动进入下一词，反复眼熟直至脱口而出' : '先在脑中默译一遍，再翻面校准措辞与介词'}
          </div>
        </article>
      </div>

      <div class="srs-bar" role="group" aria-label="翻译眼熟熟练度打分">
        <button type="button" class="srs-btn srs-btn--unknown ${st === 'unfamiliar' ? 'is-selected' : ''}" data-sight-rate="unfamiliar">
          <span class="srs-btn-title">1 · 陌生</span>
          <span class="srs-btn-sub">容易写成中式英语</span>
        </button>
        <button type="button" class="srs-btn srs-btn--fuzzy ${st === 'familiar' ? 'is-selected' : ''}" data-sight-rate="familiar">
          <span class="srs-btn-title">2 · 眼熟</span>
          <span class="srs-btn-sub">有印象但略卡顿</span>
        </button>
        <button type="button" class="srs-btn srs-btn--mastered ${st === 'fluent' ? 'is-selected' : ''}" data-sight-rate="fluent">
          <span class="srs-btn-title">3 · 脱口而出</span>
          <span class="srs-btn-sub">考场直接准确拼写</span>
        </button>
      </div>

      <div class="fc-nav-row">
        <button type="button" class="btn" id="btn-sight-prev" ${viewState.drillIndex <= 0 ? 'disabled' : ''}>← 上一词</button>
        <button type="button" class="btn btn-subtle" id="btn-sight-flip">${viewState.drillFlipped ? '收起英文' : '查看官方译法'}</button>
        <button type="button" class="btn" id="btn-sight-next" ${viewState.drillIndex >= filtered.length - 1 ? 'disabled' : ''}>下一词 →</button>
      </div>

      <div class="kbd-bar" aria-hidden="true">
        <span><kbd class="kbd">Space</kbd>查看译法</span>
        <span><kbd class="kbd">1</kbd><kbd class="kbd">2</kbd><kbd class="kbd">3</kbd>标记熟练度</span>
        <span><kbd class="kbd">Z</kbd>时光倒流</span>
        <span><kbd class="kbd">←</kbd><kbd class="kbd">→</kbd>切换</span>
        <span><kbd class="kbd">R</kbd>朗读</span>
      </div>
    </div>
  `;

  function undoLastSightRating() {
    if (viewState.drillAnimating || !viewState.drillUndoStack.length) return;
    const last = viewState.drillUndoStack.pop();
    store.restoreTranslationPhraseStatus(last.id, last.prevRec);
    const nextFiltered = getFilteredPhrases(ctx.datasets.translationPhrases || []);
    const idx = nextFiltered.findIndex((p) => p.id === last.id);
    viewState.drillIndex = idx !== -1 ? idx : Math.min(last.prevIndex, Math.max(0, nextFiltered.length - 1));
    viewState.drillFlipped = false;
    viewState.drillRewindDir = last.dir || 'right';
    viewState.drillPromote = false;
    showToast(`时光倒流：已恢复「${last.cn}」标记`);
    renderWriting(container, ctx);
  }

  function rateAndAdvance(level) {
    if (viewState.drillAnimating) return;
    const dir = level === 'unfamiliar' ? 'left' : level === 'familiar' ? 'up' : 'right';
    const prevRaw = store.current.translationDrill?.[item.id] || null;
    viewState.drillUndoStack.push({
      id: item.id,
      cn: item.cn,
      prevRec: prevRaw ? { ...prevRaw } : null,
      prevIndex: viewState.drillIndex,
      dir
    });
    if (viewState.drillUndoStack.length > 20) viewState.drillUndoStack.shift();

    const commit = () => {
      viewState.drillAnimating = false;
      store.rateTranslationPhrase(item.id, level);
      const labelMap = { unfamiliar: '待强化', familiar: '已眼熟', fluent: '脱口而出' };
      showToast(`「${item.cn}」已标记为${labelMap[level]}`);
      if (viewState.drillOnlyUnmastered && level === 'fluent') {
        viewState.drillFlipped = false;
      } else if (viewState.drillIndex < filtered.length - 1) {
        viewState.drillIndex += 1;
        viewState.drillFlipped = false;
      } else {
        viewState.drillFlipped = false;
      }
      viewState.drillPromote = true;
      renderWriting(container, ctx);
    };

    const card = stage.querySelector('#sight-flash-card');
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (card && !reduced) {
      viewState.drillAnimating = true;
      card.classList.add(`is-leaving-${dir}`);
      stage.querySelector('.fc-stack-back--1')?.classList.add('is-rising');
      window.setTimeout(commit, 215);
    } else {
      commit();
    }
  }

  const cardEl = stage.querySelector('#sight-flash-card');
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
    if (Math.abs(touch.clientY - touchStartY) > 8 || Math.abs(touch.clientX - touchStartX) > 8) {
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
      viewState.drillFlipped = !viewState.drillFlipped;
      renderWriting(container, ctx);
    }, 90);
  });

  stage.querySelector('#btn-sight-undo')?.addEventListener('click', undoLastSightRating);

  stage.querySelector('#btn-sight-speak')?.addEventListener('click', (e) => {
    e.stopPropagation();
    speakText(item.en, { accent: store.state.accent, triggerEl: e.currentTarget });
  });

  stage.querySelector('#btn-sight-speak-ex')?.addEventListener('click', (e) => {
    e.stopPropagation();
    speakText(item.example_en, { accent: store.state.accent, rate: 0.92, triggerEl: e.currentTarget });
  });

  stage.querySelector('#btn-sight-notebook')?.addEventListener('click', () => {
    const added = store.toggleNotebook({
      word: item.en,
      phonetic: '',
      meaning: `${item.cn}${item.pitfall ? `（${item.pitfall}）` : ''}`,
      tag: '翻译热词',
      source: item.category
    });
    showToast(added ? `已将「${item.en}」加入生词本` : `已从生词本移除「${item.en}」`);
    renderWriting(container, ctx);
  });

  stage.querySelectorAll('[data-sight-rate]').forEach((btn) => {
    btn.addEventListener('click', () => rateAndAdvance(btn.getAttribute('data-sight-rate')));
  });

  stage.querySelector('#btn-sight-prev')?.addEventListener('click', () => {
    if (viewState.drillIndex > 0) {
      viewState.drillIndex -= 1;
      viewState.drillFlipped = false;
      renderWriting(container, ctx);
    }
  });

  stage.querySelector('#btn-sight-next')?.addEventListener('click', () => {
    if (viewState.drillIndex < filtered.length - 1) {
      viewState.drillIndex += 1;
      viewState.drillFlipped = false;
      renderWriting(container, ctx);
    }
  });

  stage.querySelector('#btn-sight-flip')?.addEventListener('click', () => {
    viewState.drillFlipped = !viewState.drillFlipped;
    renderWriting(container, ctx);
  });

  ctx.setKeyHandler((e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ') {
      if (e.target?.tagName === 'BUTTON') return;
      e.preventDefault();
      viewState.drillFlipped = !viewState.drillFlipped;
      renderWriting(container, ctx);
    } else if (e.key === 'ArrowRight' && viewState.drillIndex < filtered.length - 1) {
      e.preventDefault();
      viewState.drillIndex += 1;
      viewState.drillFlipped = false;
      renderWriting(container, ctx);
    } else if (e.key === 'ArrowLeft' && viewState.drillIndex > 0) {
      e.preventDefault();
      viewState.drillIndex -= 1;
      viewState.drillFlipped = false;
      renderWriting(container, ctx);
    } else if (e.key === 'r' || e.key === 'R' || e.code === 'KeyR') {
      e.preventDefault();
      speakText(item.en, {
        accent: store.state.accent,
        triggerEl: stage.querySelector('#btn-sight-speak')
      });
    } else if (e.key === '1') {
      e.preventDefault();
      rateAndAdvance('unfamiliar');
    } else if (e.key === '2') {
      e.preventDefault();
      rateAndAdvance('familiar');
    } else if (e.key === '3') {
      e.preventDefault();
      rateAndAdvance('fluent');
    } else if (e.key === 'z' || e.key === 'Z' || e.code === 'KeyZ') {
      if (viewState.drillUndoStack.length > 0) {
        e.preventDefault();
        undoLastSightRating();
      }
    }
  });
}

function renderDrillQuiz(stage, filtered, allPhrases, phraseMap, container, ctx) {
  if (!viewState.quizCurrentId || !filtered.some((p) => p.id === viewState.quizCurrentId)) {
    prepareNextQuizQuestion(filtered, allPhrases);
  }
  const item = phraseMap.get(viewState.quizCurrentId) || filtered[0];
  const answered = viewState.quizPicked !== null;
  const isRight = answered && viewState.quizPicked === item.en;
  const acc = viewState.quizAnswered ? Math.round((viewState.quizCorrect / viewState.quizAnswered) * 100) : 100;

  stage.innerHTML = `
    <div class="sight-stage">
      <div class="flashcard-topbar">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="combo-pill">连对 ×${viewState.quizCombo}</span>
          <span class="badge">本轮已测 ${viewState.quizAnswered} 题 · 正确率 ${acc}%</span>
        </div>
        <span class="badge badge--accent">${escapeHtml(item.category)}</span>
      </div>

      <section class="card" style="padding:28px 30px;">
        <div style="text-align:center;">
          <div style="font-size:12px;color:var(--text-tertiary);margin-bottom:8px;">看中选英速测 · 辨别官方地道译法与中式英语陷阱</div>
          <h3 class="sight-cn-main">${escapeHtml(item.cn)}</h3>
        </div>

        <div class="sight-quiz-grid">
          ${viewState.quizOptions
            .map((opt, idx) => {
              const letter = ['A', 'B', 'C', 'D'][idx];
              let cls = '';
              if (answered) {
                if (opt === item.en) cls = 'is-correct';
                else if (opt === viewState.quizPicked) cls = 'is-wrong';
              }
              return `
                <button type="button" class="sight-quiz-opt ${cls}" data-quiz-pick="${escapeHtml(opt)}" ${answered ? 'disabled' : ''}>
                  <span style="font-family:var(--font-sans);font-weight:700;color:var(--text-tertiary);">${letter}.</span>
                  <span>${escapeHtml(opt)}</span>
                </button>
              `;
            })
            .join('')}
        </div>

        ${
          answered
            ? `<div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border-hairline);animation:fadeUp 180ms var(--ease-spring);">
                <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
                  <span class="badge ${isRight ? 'badge--success' : 'badge--danger'}">${isRight ? '回答正确！+1 连对' : `选错了 · 官方译法：${item.en}`}</span>
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="btn btn-sm" id="btn-quiz-speak">朗读正确译法</button>
                    <button type="button" class="btn btn-sm btn-primary" id="btn-quiz-next">下一题 (Enter) →</button>
                  </div>
                </div>
                ${item.pitfall ? `<div class="fc-tip fc-tip--warning" style="margin-bottom:8px;"><strong>避坑解析：</strong>${escapeHtml(item.pitfall)}</div>` : ''}
                ${
                  item.example_en
                    ? `<div class="fc-example" style="margin-bottom:0;">
                        <div class="fc-example-en"><span>${escapeHtml(item.example_en)}</span></div>
                        ${item.example_cn ? `<div class="fc-example-cn">${escapeHtml(item.example_cn)}</div>` : ''}
                      </div>`
                    : ''
                }
              </div>`
            : ''
        }
      </section>
    </div>
  `;

  function pickOption(opt) {
    if (viewState.quizPicked !== null) return;
    viewState.quizPicked = opt;
    viewState.quizAnswered += 1;
    if (opt === item.en) {
      viewState.quizCorrect += 1;
      viewState.quizCombo += 1;
      store.recordTranslationQuizCombo(viewState.quizCombo);
      const curSt = store.getTranslationPhraseStatus(item.id);
      if (curSt !== 'fluent') store.rateTranslationPhrase(item.id, 'familiar');
    } else {
      viewState.quizCombo = 0;
      store.rateTranslationPhrase(item.id, 'unfamiliar');
    }
    renderWriting(container, ctx);
  }

  stage.querySelectorAll('[data-quiz-pick]').forEach((btn) => {
    btn.addEventListener('click', () => pickOption(btn.getAttribute('data-quiz-pick')));
  });

  stage.querySelector('#btn-quiz-speak')?.addEventListener('click', () => {
    speakText(item.en, { accent: store.state.accent });
  });

  stage.querySelector('#btn-quiz-next')?.addEventListener('click', () => {
    prepareNextQuizQuestion(filtered, allPhrases);
    renderWriting(container, ctx);
  });

  ctx.setKeyHandler((e) => {
    if (!answered && ['1', '2', '3', '4'].includes(e.key)) {
      const idx = Number(e.key) - 1;
      if (viewState.quizOptions[idx]) {
        e.preventDefault();
        pickOption(viewState.quizOptions[idx]);
      }
    } else if (answered && (e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ')) {
      e.preventDefault();
      prepareNextQuizQuestion(filtered, allPhrases);
      renderWriting(container, ctx);
    }
  });
}

function renderDrillSheet(stage, filtered, phraseMap, container, ctx) {
  stage.innerHTML = `
    <div style="margin-bottom:10px;font-size:12.5px;color:var(--text-tertiary);" class="tabular">
      共 ${filtered.length} 个词组 · 鼠标划过或点击英文区可快速自查考前眼熟度
    </div>
    <div class="phrase-sheet-grid">
      ${filtered
        .map((item) => {
          const st = store.getTranslationPhraseStatus(item.id);
          const badge = drillLevelBadge(st);
          const revealed = viewState.drillRevealAll || viewState.drillRevealedIds.has(item.id);
          const inNb = store.isInNotebook(item.en);
          return `
            <article class="card phrase-row ${revealed ? 'is-revealed' : ''}" data-phrase-id="${escapeHtml(item.id)}">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                <div>
                  <strong style="font-size:16.5px;">${escapeHtml(item.cn)}</strong>
                  <div style="margin-top:3px;display:flex;gap:5px;flex-wrap:wrap;">
                    <span class="badge badge--accent">${escapeHtml(item.category)}</span>
                    ${st ? `<span class="badge ${badge.cls}">${escapeHtml(badge.text)}</span>` : ''}
                  </div>
                </div>
                <button type="button" class="btn btn-sm btn-icon btn-subtle" data-sheet-act="speak" title="朗读英文" aria-label="朗读">
                  <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                </button>
              </div>

              <div class="meaning-mask" data-sheet-act="reveal" role="button" tabindex="0">
                <div class="meaning-mask-text" style="font-family:var(--font-serif);font-size:15.5px;font-weight:600;">${escapeHtml(item.en)}</div>
                <div class="meaning-mask-label">划过或点击查看官方英文译法</div>
              </div>

              ${item.pitfall ? `<div style="font-size:12px;color:var(--text-secondary);line-height:1.5;">${escapeHtml(item.pitfall)}</div>` : ''}

              <div class="word-card-foot">
                <div class="word-card-btns">
                  <button type="button" class="btn btn-sm ${st === 'fluent' ? 'btn-success-soft' : ''}" data-sheet-act="fluent">脱口而出</button>
                  <button type="button" class="btn btn-sm ${st === 'familiar' ? 'btn-subtle' : ''}" data-sheet-act="familiar">眼熟</button>
                </div>
                <button type="button" class="btn btn-sm ${inNb ? 'btn-warning-soft' : 'btn-subtle'}" data-sheet-act="notebook">${inNb ? '已在生词本' : '+ 生词本'}</button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  stage.addEventListener('click', (e) => {
    const actEl = e.target.closest('[data-sheet-act]');
    const card = e.target.closest('[data-phrase-id]');
    if (!actEl || !card) return;
    const id = card.getAttribute('data-phrase-id');
    const item = phraseMap.get(id);
    if (!item) return;

    const act = actEl.getAttribute('data-sheet-act');
    if (act === 'speak') {
      speakText(item.en, { accent: store.state.accent });
    } else if (act === 'reveal') {
      if (viewState.drillRevealedIds.has(id)) viewState.drillRevealedIds.delete(id);
      else viewState.drillRevealedIds.add(id);
      card.classList.toggle('is-revealed', viewState.drillRevealAll || viewState.drillRevealedIds.has(id));
    } else if (act === 'fluent' || act === 'familiar') {
      store.rateTranslationPhrase(id, act);
      showToast(`「${item.cn}」已标记为${act === 'fluent' ? '脱口而出' : '已眼熟'}`);
      renderWriting(container, ctx);
    } else if (act === 'notebook') {
      const added = store.toggleNotebook({
        word: item.en,
        phonetic: '',
        meaning: `${item.cn}${item.pitfall ? `（${item.pitfall}）` : ''}`,
        tag: '翻译热词',
        source: item.category
      });
      showToast(added ? `已将「${item.en}」加入生词本` : `已从生词本移除「${item.en}」`);
      renderWriting(container, ctx);
    }
  });
}

// =========================================================================
// Sub-Module B: Writing & Translation Editor Workbench
// =========================================================================

function bindTopModeSwitch(container, ctx) {
  container.querySelectorAll('[data-wt-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-wt-mode');
      if (next === viewState.mode) return;
      viewState.mode = next;
      viewState.showCompare = false;
      viewState.drawerTab = 'outline';
      renderWriting(container, ctx);
    });
  });
}

function renderEditorView(container, ctx, headerHtml, wt) {
  const writingTasks = wt.writing_tasks || [];
  const translationTasks = wt.translation_tasks || [];
  const templates = wt.templates || [];
  const goldenSentences = wt.golden_sentences || [];
  const upgrades = wt.upgrades || [];

  if (!viewState.writingId && writingTasks.length) viewState.writingId = writingTasks[0].id;
  if (!viewState.translationId && translationTasks.length) viewState.translationId = translationTasks[0].id;

  const isWriting = viewState.mode === 'writing';
  const taskList = isWriting ? writingTasks : translationTasks;
  const activeId = isWriting ? viewState.writingId : viewState.translationId;
  const task = taskList.find((t) => t.id === activeId) || taskList[0];

  if (!task) {
    container.innerHTML = `${headerHtml}<div class="empty-state"><h3>暂无写译真题数据</h3><p>请在 ./data/writing_translation.json 中配置题目。</p></div>`;
    bindTopModeSwitch(container, ctx);
    return;
  }

  const draftText = viewState.drafts[task.id] ?? '';
  const wordsCount = countEnglishWords(draftText);
  const charsCount = draftText.length;

  let intervalId = null;

  function stopTimer() {
    if (intervalId) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    viewState.timerRunning = false;
  }

  function startTimer() {
    if (intervalId) return;
    viewState.timerRunning = true;
    intervalId = window.setInterval(() => {
      if (viewState.timerRemaining <= 1) {
        viewState.timerRemaining = 0;
        stopTimer();
        showToast('30 分钟模拟考倒计时结束！可以点击「完成并对比」复盘。', 4000);
      } else {
        viewState.timerRemaining -= 1;
      }
      const el = container.querySelector('#wt-timer-val');
      if (el) el.textContent = formatClock(viewState.timerRemaining);
    }, 1000);
  }

  ctx.registerCleanup(() => stopTimer());

  const isCet4 = store.track === 'cet4';
  const minW = isCet4 ? 120 : 150;
  const maxW = isCet4 ? 190 : 210;
  const meta = store.trackMeta;

  const wordStatusBadge = isWriting
    ? wordsCount === 0
      ? `<span class="badge">建议 ${isCet4 ? '120–180' : '150–200'} 词</span>`
      : wordsCount < minW
        ? `<span class="badge badge--warning">还差 ${minW - wordsCount} 词达标</span>`
        : wordsCount <= maxW
          ? '<span class="badge badge--success">字数达标</span>'
          : '<span class="badge badge--warning">字数偏长，注意精炼</span>'
    : `<span class="badge">${escapeHtml(meta.cn)}段落翻译 · 建议 ${isCet4 ? '100–140' : '110–150'} 词</span>`;

  container.innerHTML = `
    ${headerHtml}

    <div class="selector-strip" role="group" aria-label="选择真题题目">
      ${taskList
        .map(
          (t) => `
            <button type="button" class="pill" data-wt-task="${escapeHtml(t.id)}" aria-pressed="${t.id === task.id}">
              <span>${escapeHtml(t.title)}</span>
              <span class="pill-count">${escapeHtml((t.source || '').slice(0, 7))}</span>
            </button>
          `
        )
        .join('')}
    </div>

    <div class="wt-split">
      <!-- Left: Prompt, Keywords & Template Drawer -->
      <section class="card wt-prompt-card" aria-label="题目要求与语料抽屉">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span class="badge badge--accent">${escapeHtml(task.source || `${meta.cn}真题`)}</span>
          ${task.category ? `<span class="badge">${escapeHtml(task.category)}</span>` : ''}
        </div>

        <h3 style="margin:0;font-size:17px;font-weight:650;">${escapeHtml(task.title)}</h3>

        ${
          isWriting
            ? `
              ${task.directions ? `<div style="font-size:13px;color:var(--text-secondary);line-height:1.6;">${escapeHtml(task.directions)}</div>` : ''}
              ${
                task.given_opening
                  ? `<div>
                      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                        <span style="font-size:12px;font-weight:600;color:var(--text-tertiary);">给定首句（考场须原封不动抄写）</span>
                        <button type="button" class="btn btn-sm btn-subtle" id="btn-insert-opening">一键插入首句</button>
                      </div>
                      <div class="wt-opening-box">${escapeHtml(task.given_opening)}</div>
                    </div>`
                  : ''
              }
            `
            : `<div class="wt-source-cn">${escapeHtml(task.source_cn || '')}</div>`
        }

        ${
          task.keywords?.length
            ? `<div>
                <div style="font-size:12px;font-weight:600;color:var(--text-tertiary);margin-bottom:7px;">关键词提示（点击直接插入写作区）</div>
                <div class="keyword-chips">
                  ${task.keywords
                    .map(
                      (kw) => `
                        <button type="button" class="kw-chip" data-insert-text="${escapeHtml(kw.en)}" title="${escapeHtml(kw.tip || '点击插入到写作区')}">
                          <span>${escapeHtml(kw.en)}</span>
                          <span class="kw-chip-sub">${escapeHtml(kw.cn)}</span>
                        </button>
                      `
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }

        <div class="drawer-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span style="font-size:12.5px;font-weight:650;">高分句型与模板抽屉</span>
            <div class="filter-row">
              <button type="button" class="btn btn-sm ${viewState.drawerTab === 'outline' ? 'btn-primary' : 'btn-subtle'}" data-drawer-tab="outline">${isWriting ? '提纲' : '语法陷阱'}</button>
              <button type="button" class="btn btn-sm ${viewState.drawerTab === 'templates' ? 'btn-primary' : 'btn-subtle'}" data-drawer-tab="templates">写作模板</button>
              <button type="button" class="btn btn-sm ${viewState.drawerTab === 'golden' ? 'btn-primary' : 'btn-subtle'}" data-drawer-tab="golden">万能金句</button>
              <button type="button" class="btn btn-sm ${viewState.drawerTab === 'upgrades' ? 'btn-primary' : 'btn-subtle'}" data-drawer-tab="upgrades">升档避坑</button>
            </div>
          </div>

          <div class="drawer-content" id="wt-drawer-content">
            ${renderDrawerTab(viewState.drawerTab, isWriting, task, templates, goldenSentences, upgrades)}
          </div>
        </div>
      </section>

      <!-- Right: Distraction-Free Editor + 30-Min Countdown -->
      <section class="card wt-editor-card" aria-label="纯享写作区">
        <div class="wt-editor-top">
          <div class="wt-timer">
            <span style="font-size:12.5px;font-family:var(--font-sans);color:var(--text-tertiary);font-weight:500;">模拟考倒计时</span>
            <span id="wt-timer-val">${formatClock(viewState.timerRemaining)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="btn btn-sm" id="btn-wt-timer-toggle">${viewState.timerRunning ? '暂停' : '开始 30m'}</button>
            <button type="button" class="btn btn-sm btn-subtle" id="btn-wt-timer-reset">重置</button>
          </div>
        </div>

        <label for="wt-textarea" class="sr-only">${isWriting ? '英语作文输入区' : '段落翻译输入区'}</label>
        <textarea
          id="wt-textarea"
          class="textarea wt-textarea"
          placeholder="${isWriting ? `在此开始撰写你的${escapeHtml(meta.cn)}作文（可参考左侧提纲与模板抽屉）…` : '在此输入你的英文译文，注意时态切换、无主句转被动与避免逗号流水句…'}"
          spellcheck="true"
        >${escapeHtml(draftText)}</textarea>

        <div class="wt-editor-foot">
          <div class="wt-counters">
            <span>词数：<strong id="wt-word-count">${wordsCount}</strong></span>
            <span>字符：<strong id="wt-char-count">${charsCount}</strong></span>
            <span id="wt-word-status">${wordStatusBadge}</span>
          </div>

          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm" id="btn-wt-save">保存至历史</button>
            <button type="button" class="btn btn-primary" id="btn-wt-compare">${viewState.showCompare ? '收起对比复盘' : '完成并对比'}</button>
          </div>
        </div>
      </section>
    </div>

    ${viewState.showCompare ? renderComparePanel(isWriting, task, draftText, wordsCount) : ''}
  `;

  if (viewState.timerRunning) startTimer();
  bindTopModeSwitch(container, ctx);

  const textarea = container.querySelector('#wt-textarea');

  function insertIntoEditor(snippet) {
    if (!textarea) return;
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const before = textarea.value.slice(0, start);
    const after = textarea.value.slice(end);
    const spacer = before && !before.endsWith(' ') && !before.endsWith('\n') ? ' ' : '';
    textarea.value = before + spacer + snippet + after;
    viewState.drafts[task.id] = textarea.value;
    updateCounters();
    textarea.focus();
  }

  function updateCounters() {
    const val = textarea?.value || '';
    const wc = countEnglishWords(val);
    const cc = val.length;
    const wcEl = container.querySelector('#wt-word-count');
    const ccEl = container.querySelector('#wt-char-count');
    if (wcEl) wcEl.textContent = String(wc);
    if (ccEl) ccEl.textContent = String(cc);
  }

  textarea?.addEventListener('input', () => {
    viewState.drafts[task.id] = textarea.value;
    updateCounters();
  });

  container.querySelectorAll('[data-wt-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-wt-task');
      if (isWriting) viewState.writingId = id;
      else viewState.translationId = id;
      viewState.showCompare = false;
      renderWriting(container, ctx);
    });
  });

  container.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.drawerTab = btn.getAttribute('data-drawer-tab');
      renderWriting(container, ctx);
    });
  });

  container.querySelector('#btn-insert-opening')?.addEventListener('click', () => {
    if (!task.given_opening || !textarea) return;
    if (!textarea.value.trim()) {
      textarea.value = `${task.given_opening} `;
    } else if (!textarea.value.startsWith(task.given_opening)) {
      textarea.value = `${task.given_opening} ${textarea.value}`;
    }
    viewState.drafts[task.id] = textarea.value;
    updateCounters();
    textarea.focus();
    showToast('已插入题目给定首句');
  });

  container.querySelectorAll('[data-insert-text]').forEach((btn) => {
    btn.addEventListener('click', () => {
      insertIntoEditor(btn.getAttribute('data-insert-text'));
      showToast('已插入关键词到写作区');
    });
  });

  container.querySelectorAll('[data-copy-snippet]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await copyToClipboard(btn.getAttribute('data-copy-snippet'));
      showToast('已复制到剪贴板');
    });
  });

  container.querySelectorAll('[data-insert-snippet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      insertIntoEditor(btn.getAttribute('data-insert-snippet'));
      showToast('已插入到写作区');
    });
  });

  container.querySelector('#btn-wt-timer-toggle')?.addEventListener('click', () => {
    const btn = container.querySelector('#btn-wt-timer-toggle');
    const fullSec = (task.time_minutes || 30) * 60;
    if (viewState.timerRunning) {
      stopTimer();
      if (btn) btn.textContent = '继续倒计时';
    } else if (viewState.timerRemaining >= fullSec) {
      playExamEntryRitual({
        title: '静心入座 · 模考开始',
        subtitle: `${meta.short} ${isWriting ? `${task.time_minutes || 30} 分钟写作` : '段落翻译'}实战模拟`,
        onComplete: () => {
          startTimer();
          const curBtn = container.querySelector('#btn-wt-timer-toggle');
          if (curBtn) curBtn.textContent = '暂停';
          textarea?.focus();
        }
      });
    } else {
      startTimer();
      if (btn) btn.textContent = '暂停';
    }
  });

  container.querySelector('#btn-wt-timer-reset')?.addEventListener('click', () => {
    stopTimer();
    viewState.timerRemaining = (task.time_minutes || 30) * 60;
    const el = container.querySelector('#wt-timer-val');
    if (el) el.textContent = formatClock(viewState.timerRemaining);
    const btn = container.querySelector('#btn-wt-timer-toggle');
    if (btn) btn.textContent = '开始 30m';
  });

  container.querySelector('#btn-wt-save')?.addEventListener('click', () => {
    const content = (textarea?.value || '').trim();
    if (!content) {
      showToast('请先输入作答内容再保存');
      return;
    }
    store.saveWritingSubmission({
      taskId: task.id,
      type: viewState.mode,
      title: task.title,
      content,
      reference: isWriting ? task.model_essay : task.reference_en,
      wordCount: countEnglishWords(content)
    });
    showToast('已保存至本地写译历史记录');
  });

  container.querySelector('#btn-wt-compare')?.addEventListener('click', () => {
    stopTimer();
    const content = (textarea?.value || '').trim();
    viewState.drafts[task.id] = textarea?.value || '';
    if (!viewState.showCompare && content) {
      store.saveWritingSubmission({
        taskId: task.id,
        type: viewState.mode,
        title: task.title,
        content,
        reference: isWriting ? task.model_essay : task.reference_en,
        wordCount: countEnglishWords(content)
      });
      showToast('已进入对比复盘并自动存档至历史记录');
    }
    viewState.showCompare = !viewState.showCompare;
    renderWriting(container, ctx);
    if (viewState.showCompare) {
      container.querySelector('#wt-compare-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  container.querySelector('#btn-toggle-ref-level')?.addEventListener('click', () => {
    viewState.showBasicRef = !viewState.showBasicRef;
    renderWriting(container, ctx);
  });
}

function renderDrawerTab(tab, isWriting, task, templates, goldenSentences, upgrades) {
  if (tab === 'outline') {
    const items = isWriting ? task.outline || [] : task.grammar_notes || [];
    if (!items.length) return '<div style="font-size:12.5px;color:var(--text-tertiary);">暂无本篇提示</div>';
    return items.map((line) => `<div class="tpl-card" style="line-height:1.6;">${escapeHtml(line)}</div>`).join('');
  }

  if (tab === 'templates') {
    return templates
      .map(
        (t) => `
          <div class="tpl-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong>${escapeHtml(t.name)}</strong>
              <button type="button" class="btn btn-sm btn-subtle" data-copy-snippet="${escapeHtml(t.body)}">复制</button>
            </div>
            <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:3px;">${escapeHtml(t.scope)}</div>
            <div class="tpl-body">${escapeHtml(t.body)}</div>
          </div>
        `
      )
      .join('');
  }

  if (tab === 'golden') {
    return goldenSentences
      .map(
        (g) => `
          <div class="tpl-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <span class="badge badge--accent">${escapeHtml(g.label)}</span>
              <button type="button" class="btn btn-sm btn-subtle" data-insert-snippet="${escapeHtml(g.en)}">插入</button>
            </div>
            <div style="font-family:var(--font-serif);font-size:14px;line-height:1.55;">${escapeHtml(g.en)}</div>
            <div style="font-size:12px;color:var(--text-secondary);margin-top:3px;">${escapeHtml(g.cn)}</div>
          </div>
        `
      )
      .join('');
  }

  return upgrades
    .map(
      (u) => `
        <div class="tpl-card">
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:4px;">
            <span style="color:var(--danger);font-size:12.5px;">${escapeHtml(u.basic)}</span>
            <span style="color:var(--text-tertiary);">→</span>
            <strong style="color:var(--success);font-size:12.5px;">${escapeHtml(u.upgraded)}</strong>
          </div>
          <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(u.note)}</div>
        </div>
      `
    )
    .join('');
}

function renderComparePanel(isWriting, task, draftText, wordsCount) {
  const refText = isWriting
    ? task.model_essay
    : viewState.showBasicRef && task.basic_en
      ? task.basic_en
      : task.reference_en;

  return `
    <section class="compare-panel" id="wt-compare-panel" aria-label="作答与参考范文左右对比">
      <article class="card compare-col">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong>我的作答</strong>
          <span class="badge">${wordsCount} 词</span>
        </div>
        <div class="compare-text">${escapeHtml(draftText.trim() || '（暂未输入内容，可先在上方写作区撰写后再对比）')}</div>
      </article>

      <article class="card compare-col">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <strong>${isWriting ? '高分参考范文' : viewState.showBasicRef ? '保底及格参考译文' : '高分进阶参考译文'}</strong>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="badge badge--success">${countEnglishWords(refText)} 词</span>
            ${
              !isWriting && task.basic_en
                ? `<button type="button" class="btn btn-sm btn-subtle" id="btn-toggle-ref-level">${viewState.showBasicRef ? '切至高分版' : '对比保底版'}</button>`
                : ''
            }
          </div>
        </div>

        <div class="compare-text">${escapeHtml(refText)}</div>

        ${
          isWriting && task.highlights?.length
            ? `<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border-hairline);">
                <div style="font-size:12px;font-weight:600;color:var(--text-tertiary);margin-bottom:6px;">范文亮点句式</div>
                <div class="fc-meta-list">${task.highlights.map((h) => `<div class="fc-tip">${escapeHtml(h)}</div>`).join('')}</div>
              </div>`
            : ''
        }

        ${
          isWriting && task.model_cn
            ? `<details style="margin-top:12px;font-size:13px;color:var(--text-secondary);">
                <summary style="cursor:pointer;font-weight:550;color:var(--text-primary);">展开范文中文参考译文</summary>
                <div style="margin-top:8px;white-space:pre-wrap;line-height:1.7;">${escapeHtml(task.model_cn)}</div>
              </details>`
            : ''
        }
      </article>
    </section>
  `;
}
