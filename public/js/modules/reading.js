/**
 * Module 3: CET-6 Reading Comprehension & Dual-Column Intensive Study (20 Real Passages)
 * Features:
 * - Sleek 20-Passage Explorer Bar + Collapsible Filterable Library Directory (Year / Status / Search)
 * - Editorial Serif Typography with Font-Size & Line-Height controls
 * - Bilingual Paragraph Mode, Long-Sentence Grammar Breakdown, and Exam Strategy Takeaway Card
 * - Highlighted Key Words Popover + Arbitrary Text-Selection Word Collector -> Personal Notebook
 * - Quiz Timer, Auto-Grading, Mistake Logging, and Evidence Paragraph Locator
 */

import { store } from '../store.js';
import { escapeHtml, formatClock, showToast, speakText, wordKey } from '../utils.js';

const viewState = {
  lastTrack: null,
  passageId: null,
  libraryOpen: false,
  filterYear: '全部',
  filterStatus: 'all', // 'all' | 'todo' | 'done' | 'mistake'
  filterQuery: '',
  showBilingual: false,
  showSentences: false,
  showStrategy: false,
  answers: {}, // { [passageId]: { [qNum]: 'A' } }
  submitted: {}, // { [passageId]: { correctCount, total } }
  evidencePara: null,
  timerSeconds: 0,
  timerRunning: false
};

function highlightKeywordsInParagraph(text, keyWords) {
  let html = escapeHtml(text);
  if (!Array.isArray(keyWords) || !keyWords.length) return html;

  const sorted = [...keyWords].sort((a, b) => b.word.length - a.word.length);
  for (const kw of sorted) {
    const escaped = kw.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b(${escaped}[a-z]*)\\b`, 'i');
    html = html.replace(
      regex,
      `<span class="kw-highlight" data-kw="${escapeHtml(kw.word)}">$1</span>`
    );
  }
  return html;
}

function hideSelectionPopover() {
  const pop = document.getElementById('selection-popover');
  if (pop) {
    pop.hidden = true;
    pop.innerHTML = '';
  }
}

function showWordPopover(x, y, wordInfo, sourceTitle, onSaved) {
  const pop = document.getElementById('selection-popover');
  if (!pop) return;
  const inNb = store.isInNotebook(wordInfo.word);

  pop.innerHTML = `
    <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:4px;">
      <strong style="font-size:15px;">${escapeHtml(wordInfo.word)}</strong>
      <span style="font-family:var(--font-phonetic);font-size:12px;color:var(--text-tertiary);">${escapeHtml(wordInfo.phonetic || '')}</span>
    </div>
    ${
      wordInfo.meaning
        ? `<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:10px;line-height:1.5;">${escapeHtml(wordInfo.meaning)}</div>`
        : `<div style="font-size:12px;color:var(--text-tertiary);margin-bottom:10px;">划词选中生词 · 可直接收录至个人生词本</div>`
    }
    <div style="display:flex;gap:6px;">
      <button type="button" class="btn btn-sm btn-primary" id="pop-btn-save" style="flex:1;">${inNb ? '已在生词本' : '+ 加入生词本'}</button>
      <button type="button" class="btn btn-sm" id="pop-btn-speak" title="朗读">朗读</button>
    </div>
  `;

  pop.hidden = false;
  const rect = pop.getBoundingClientRect();
  const left = Math.max(12, Math.min(window.innerWidth - rect.width - 12, x - rect.width / 2));
  const top = y - rect.height - 12 > 64 ? y - rect.height - 12 : Math.min(window.innerHeight - rect.height - 12, y + 18);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;

  pop.querySelector('#pop-btn-save')?.addEventListener('click', () => {
    store.addToNotebook({
      word: wordInfo.word,
      phonetic: wordInfo.phonetic || '',
      meaning: wordInfo.meaning || '',
      tag: '阅读划词',
      source: sourceTitle
    });
    showToast(`已将「${wordInfo.word}」加入生词本`);
    hideSelectionPopover();
    if (onSaved) onSaved();
  });

  pop.querySelector('#pop-btn-speak')?.addEventListener('click', () => {
    speakText(wordInfo.word, { accent: store.state.accent });
  });
}

function getReadingYears(readings) {
  const years = ['全部'];
  for (const r of readings) {
    if (r.year && !years.includes(r.year)) years.push(r.year);
  }
  return years;
}

function filterReadings(readings) {
  const q = viewState.filterQuery.trim().toLowerCase();
  const cur = store.current;
  const mistakePassageIds = new Set((cur.readingMistakes || []).map((m) => m.passageId));

  return readings.filter((r) => {
    if (viewState.filterYear !== '全部' && r.year !== viewState.filterYear) return false;
    const prog = cur.readingProgress[r.id];
    if (viewState.filterStatus === 'todo' && prog?.completed) return false;
    if (viewState.filterStatus === 'done' && !prog?.completed) return false;
    if (viewState.filterStatus === 'mistake' && !mistakePassageIds.has(r.id)) return false;

    if (!q) return true;
    return (
      (r.title || '').toLowerCase().includes(q) ||
      (r.topic || '').toLowerCase().includes(q) ||
      (r.subtitle || '').toLowerCase().includes(q) ||
      (r.year || '').toLowerCase().includes(q)
    );
  });
}

export function renderReading(container, ctx, params = {}) {
  const meta = store.trackMeta;
  const cur = store.current;
  if (viewState.lastTrack !== store.track) {
    viewState.lastTrack = store.track;
    viewState.passageId = null;
    viewState.filterYear = '全部';
    viewState.filterStatus = 'all';
    viewState.filterQuery = '';
    viewState.libraryOpen = false;
    viewState.evidencePara = null;
  }

  const readings = ctx.datasets.readings || [];
  if (!readings.length) {
    container.innerHTML = `<div class="empty-state"><h3>暂无 ${escapeHtml(meta.short)} 阅读真题数据</h3><p>请在 ${escapeHtml(meta.dataBase)}/readings.json 中添加阅读篇章。</p></div>`;
    return;
  }

  if (params.passageId && readings.some((r) => r.id === params.passageId)) {
    viewState.passageId = params.passageId;
    viewState.libraryOpen = false;
  }
  if (!viewState.passageId || !readings.some((r) => r.id === viewState.passageId)) {
    viewState.passageId = readings[0].id;
  }

  const activeIdx = readings.findIndex((r) => r.id === viewState.passageId);
  const passage = readings[activeIdx] || readings[0];
  const ansMap = viewState.answers[passage.id] || {};
  const subResult = viewState.submitted[passage.id] || null;
  const { fontSize, lineHeight } = store.state.readingPrefs;

  const wordsLookup = new Map((ctx.datasets.words || []).map((w) => [wordKey(w.word), w]));
  const kwLookup = new Map((passage.key_words || []).map((w) => [wordKey(w.word), w]));
  const mistakePassageIds = new Set((cur.readingMistakes || []).map((m) => m.passageId));

  const completedCount = readings.filter((r) => cur.readingProgress[r.id]?.completed).length;
  const years = getReadingYears(readings);
  const filteredLibrary = filterReadings(readings);
  const lineHeightMode = lineHeight <= 1.65 ? 'compact' : lineHeight >= 2.0 ? 'relaxed' : 'comfortable';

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
      viewState.timerSeconds += 1;
      const el = container.querySelector('#reading-timer-val');
      if (el) el.textContent = formatClock(viewState.timerSeconds);
    }, 1000);
  }

  const onDocMouseDown = (e) => {
    const pop = document.getElementById('selection-popover');
    if (pop && !pop.hidden && !pop.contains(e.target) && !e.target.closest('.kw-highlight')) {
      hideSelectionPopover();
    }
  };
  document.addEventListener('mousedown', onDocMouseDown);

  ctx.registerCleanup(() => {
    stopTimer();
    hideSelectionPopover();
    document.removeEventListener('mousedown', onDocMouseDown);
  });

  const showStrategyNow = Boolean(passage.strategy_tip && (viewState.showStrategy || subResult));

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2 class="section-title">${escapeHtml(meta.short)} 真题阅读与双栏精读</h2>
        <p class="section-desc">精选 <strong>${readings.length} 篇</strong> 历年${escapeHtml(meta.cn)} Section C 实考真题（共 ${readings.reduce((a, r) => a + (r.questions?.length || 0), 0)} 题）· 已完成 ${completedCount} / ${readings.length} 篇</p>
      </div>
    </div>

    <!-- Sleek 20-Passage Explorer Bar -->
    <div class="reading-explorer-bar">
      <div class="reading-explorer-current">
        <span class="reading-index-pill">${activeIdx + 1} / ${readings.length}</span>
        <div class="reading-explorer-meta">
          <div class="reading-explorer-title">${escapeHtml(passage.topic || passage.title)} · ${escapeHtml(passage.title)}</div>
          <div class="reading-explorer-sub">${escapeHtml(passage.subtitle || '')}</div>
        </div>
      </div>

      <div class="reading-explorer-controls">
        <button type="button" class="btn btn-sm" id="btn-passage-prev" ${activeIdx <= 0 ? 'disabled' : ''}>← 上一篇</button>
        <button type="button" class="btn btn-sm ${viewState.libraryOpen ? 'btn-primary' : ''}" id="btn-toggle-library" aria-expanded="${viewState.libraryOpen}">
          ${viewState.libraryOpen ? '收起真题目录 ▲' : `全部 ${readings.length} 篇目录 ▾`}
        </button>
        <button type="button" class="btn btn-sm" id="btn-passage-next" ${activeIdx >= readings.length - 1 ? 'disabled' : ''}>下一篇 →</button>
      </div>
    </div>

    <!-- Collapsible 20-Passage Library Panel -->
    <section class="card passage-library-panel" id="passage-library-panel" ${viewState.libraryOpen ? '' : 'hidden'}>
      <div class="passage-library-filters">
        <div class="filter-row">
          ${years
            .map((y) => {
              const cnt = y === '全部' ? readings.length : readings.filter((r) => r.year === y).length;
              return `<button type="button" class="pill" data-lib-year="${escapeHtml(y)}" aria-pressed="${viewState.filterYear === y}">${escapeHtml(y)} <span class="pill-count">${cnt}</span></button>`;
            })
            .join('')}
        </div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <div class="filter-row">
            ${[
              ['all', '全部'],
              ['todo', '未做'],
              ['done', '已完成'],
              ['mistake', '有错题']
            ]
              .map(
                ([k, lbl]) =>
                  `<button type="button" class="btn btn-sm ${viewState.filterStatus === k ? 'btn-primary' : 'btn-subtle'}" data-lib-status="${k}">${lbl}</button>`
              )
              .join('')}
          </div>
          <input id="reading-lib-search" class="input" style="width:190px;height:30px;padding:4px 10px;font-size:12.5px;" type="search" placeholder="搜索话题或标题…" value="${escapeHtml(viewState.filterQuery)}">
        </div>
      </div>

      ${
        filteredLibrary.length
          ? `<div class="passage-grid">
              ${filteredLibrary
                .map((r) => {
                  const globalNum = readings.findIndex((x) => x.id === r.id) + 1;
                  const prog = cur.readingProgress[r.id];
                  const hasMistake = mistakePassageIds.has(r.id);
                  const active = r.id === passage.id;
                  const badgeHtml = hasMistake
                    ? `<span class="badge badge--warning">有错题</span>`
                    : prog?.completed
                      ? `<span class="badge badge--success">${prog.bestScore}/${prog.total}</span>`
                      : `<span class="badge">未做</span>`;
                  return `
                    <button type="button" class="passage-tile ${active ? 'is-active' : ''}" data-select-passage="${escapeHtml(r.id)}">
                      <div class="passage-tile-top">
                        <span class="tabular">#${String(globalNum).padStart(2, '0')} · ${escapeHtml(r.year || '')}</span>
                        ${badgeHtml}
                      </div>
                      <div class="passage-tile-topic">${escapeHtml(r.topic || `${meta.cn}阅读`)}</div>
                      <div class="passage-tile-title">${escapeHtml(r.title)}</div>
                    </button>
                  `;
                })
                .join('')}
            </div>`
          : `<div style="text-align:center;padding:24px;font-size:13px;color:var(--text-tertiary);">当前筛选条件下没有匹配的真题篇章</div>`
      }
    </section>

    <div class="reading-toolbar">
      <div class="reading-toolbar-group">
        <span style="font-size:12.5px;color:var(--text-tertiary);">排版</span>
        <button type="button" class="btn btn-sm" id="btn-font-dec" title="缩小字号">A-</button>
        <span class="tabular" style="font-size:12.5px;color:var(--text-secondary);min-width:34px;text-align:center;">${fontSize}px</span>
        <button type="button" class="btn btn-sm" id="btn-font-inc" title="放大字号">A+</button>

        <div class="segmented" style="margin-left:4px;" role="group" aria-label="行距调节">
          <button type="button" class="segmented-btn" style="height:24px;font-size:12px;padding:0 8px;" data-lh="1.6" aria-pressed="${lineHeightMode === 'compact'}">紧凑</button>
          <button type="button" class="segmented-btn" style="height:24px;font-size:12px;padding:0 8px;" data-lh="1.82" aria-pressed="${lineHeightMode === 'comfortable'}">舒适</button>
          <button type="button" class="segmented-btn" style="height:24px;font-size:12px;padding:0 8px;" data-lh="2.05" aria-pressed="${lineHeightMode === 'relaxed'}">宽松</button>
        </div>
      </div>

      <div class="reading-toolbar-group">
        ${
          passage.strategy_tip
            ? `<button type="button" class="btn btn-sm ${showStrategyNow ? 'btn-primary' : ''}" id="btn-toggle-strategy">精读破题导引</button>`
            : ''
        }
        <button type="button" class="btn btn-sm ${viewState.showBilingual ? 'btn-primary' : ''}" id="btn-toggle-bilingual">逐段双语对照</button>
        <button type="button" class="btn btn-sm ${viewState.showSentences ? 'btn-primary' : ''}" id="btn-toggle-sentences">长难句拆解 (${(passage.sentences || []).length})</button>
      </div>
    </div>

    <div class="reading-split">
      <!-- Left: Editorial Serif Article -->
      <article class="card reading-article-pane" id="reading-article-pane" style="--reading-font-size:${fontSize}px;--reading-line-height:${lineHeight};">
        <h3 class="reading-article-title">${escapeHtml(passage.title)}</h3>
        <div class="reading-article-meta">
          ${escapeHtml(passage.subtitle || '')} · 建议用时 ${passage.recommended_minutes || 10} 分钟 · 点击虚线高亮词或划词选中任意单词可收藏
        </div>

        ${
          showStrategyNow
            ? `<div class="strategy-card"><strong>精读主旨与破题导引：</strong>${escapeHtml(passage.strategy_tip)}</div>`
            : ''
        }

        <div id="reading-paragraphs">
          ${passage.paragraphs
            .map((p) => {
              const isEvidence = viewState.evidencePara === p.id;
              return `
                <div class="reading-para ${isEvidence ? 'is-evidence' : ''}" data-para-id="${p.id}">
                  <p class="reading-para-en">
                    <span class="reading-para-num">P${p.id}</span>${highlightKeywordsInParagraph(p.en, passage.key_words)}
                  </p>
                  ${viewState.showBilingual && p.cn ? `<p class="reading-para-cn">${escapeHtml(p.cn)}</p>` : ''}
                </div>
              `;
            })
            .join('')}
        </div>

        ${
          viewState.showSentences && passage.sentences?.length
            ? `<section class="sentence-analysis-box" aria-label="长难句语法拆解">
                <h4 style="margin:0 0 12px;font-size:14.5px;font-weight:650;">长难句语法拆解</h4>
                ${passage.sentences
                  .map(
                    (s) => `
                      <div class="sentence-item">
                        <div style="margin-bottom:6px;"><span class="badge badge--accent">第 ${s.paragraph} 段</span></div>
                        <div class="sentence-en">${escapeHtml(s.en)}</div>
                        <div class="sentence-cn">${escapeHtml(s.cn)}</div>
                        <div class="sentence-struct"><strong>结构拆解：</strong>${escapeHtml(s.structure)}</div>
                        ${
                          s.key_points?.length
                            ? `<div class="fc-chip-row" style="margin-top:8px;">${s.key_points
                                .map((kp) => `<span class="fc-chip">${escapeHtml(kp)}</span>`)
                                .join('')}</div>`
                            : ''
                        }
                      </div>
                    `
                  )
                  .join('')}
              </section>`
            : ''
        }
      </article>

      <!-- Right: Questions, Timer & Grading -->
      <section class="card reading-quiz-pane" aria-label="题目作答区">
        <div class="quiz-header">
          <div>
            <div style="font-size:14px;font-weight:650;">真题作答 (${passage.questions.length} 题)</div>
            <div style="font-size:12px;color:var(--text-tertiary);">已选 ${Object.keys(ansMap).length} / ${passage.questions.length}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="wt-timer" id="reading-timer-val">${formatClock(viewState.timerSeconds)}</span>
            <button type="button" class="btn btn-sm" id="btn-reading-timer">${viewState.timerRunning ? '暂停' : '计时'}</button>
            <button type="button" class="btn btn-sm btn-subtle" id="btn-reading-timer-reset">清零</button>
          </div>
        </div>

        ${
          subResult
            ? `<div class="score-banner">
                <div>
                  <strong>本次得分：${subResult.correctCount} / ${subResult.total}</strong>
                  <span style="color:var(--text-secondary);margin-left:8px;">正确率 ${Math.round((subResult.correctCount / subResult.total) * 100)}%</span>
                </div>
                <button type="button" class="btn btn-sm" id="btn-reading-retake">重新作答</button>
              </div>`
            : ''
        }

        <div id="reading-questions-list">
          ${passage.questions
            .map((q) => {
              const chosen = ansMap[q.number] || '';
              const isGraded = Boolean(subResult);
              const isCorrect = isGraded && chosen === q.answer;
              return `
                <div class="quiz-item">
                  <p class="quiz-stem">
                    <span class="tabular" style="color:var(--text-tertiary);margin-right:4px;">${q.number}.</span>
                    ${escapeHtml(q.stem)}
                    ${
                      isGraded
                        ? `<span class="badge ${isCorrect ? 'badge--success' : 'badge--danger'}" style="margin-left:6px;">${
                            isCorrect ? '正确' : `错选 ${chosen || '未选'} · 正解 ${q.answer}`
                          }</span>`
                        : ''
                    }
                  </p>
                  <div class="quiz-options">
                    ${q.options
                      .map((opt) => {
                        let cls = '';
                        if (isGraded) {
                          if (opt.label === q.answer) cls = 'is-correct';
                          else if (opt.label === chosen && chosen !== q.answer) cls = 'is-wrong';
                        } else if (chosen === opt.label) {
                          cls = 'is-selected';
                        }
                        return `
                          <button
                            type="button"
                            class="quiz-opt ${cls}"
                            data-q-num="${q.number}"
                            data-q-opt="${escapeHtml(opt.label)}"
                            ${isGraded ? 'disabled' : ''}
                          >
                            <span class="quiz-opt-letter">${escapeHtml(opt.label)}.</span>
                            <span>${escapeHtml(opt.text)}</span>
                          </button>
                        `;
                      })
                      .join('')}
                  </div>

                  ${
                    isGraded
                      ? `<div class="quiz-explain">
                          <div><strong>解析：</strong>${escapeHtml(q.explanation || '暂无解析')}</div>
                          ${
                            q.evidence_paragraph
                              ? `<div style="margin-top:7px;">
                                  <button type="button" class="btn btn-sm btn-subtle" data-locate-para="${q.evidence_paragraph}">
                                    定位原文第 ${q.evidence_paragraph} 段
                                  </button>
                                </div>`
                              : ''
                          }
                        </div>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>

        ${
          !subResult
            ? `<div style="margin-top:12px;display:flex;justify-content:flex-end;">
                <button type="button" class="btn btn-primary" id="btn-reading-submit" style="width:100%;">提交答案并查看精读解析</button>
              </div>`
            : ''
        }
      </section>
    </div>
  `;

  if (viewState.timerRunning) startTimer();

  function switchPassageById(id) {
    stopTimer();
    viewState.passageId = id;
    viewState.libraryOpen = false;
    viewState.evidencePara = null;
    viewState.showStrategy = false;
    viewState.timerSeconds = 0;
    renderReading(container, ctx);
  }

  container.querySelector('#btn-toggle-library')?.addEventListener('click', () => {
    viewState.libraryOpen = !viewState.libraryOpen;
    renderReading(container, ctx);
  });

  container.querySelector('#btn-passage-prev')?.addEventListener('click', () => {
    if (activeIdx > 0) switchPassageById(readings[activeIdx - 1].id);
  });

  container.querySelector('#btn-passage-next')?.addEventListener('click', () => {
    if (activeIdx < readings.length - 1) switchPassageById(readings[activeIdx + 1].id);
  });

  container.querySelectorAll('[data-select-passage]').forEach((btn) => {
    btn.addEventListener('click', () => switchPassageById(btn.getAttribute('data-select-passage')));
  });

  container.querySelectorAll('[data-lib-year]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.filterYear = btn.getAttribute('data-lib-year');
      renderReading(container, ctx);
    });
  });

  container.querySelectorAll('[data-lib-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.filterStatus = btn.getAttribute('data-lib-status');
      renderReading(container, ctx);
    });
  });

  container.querySelector('#reading-lib-search')?.addEventListener('input', (e) => {
    viewState.filterQuery = e.target.value;
    renderReading(container, ctx);
    const restored = container.querySelector('#reading-lib-search');
    if (restored) {
      restored.focus();
      restored.setSelectionRange(restored.value.length, restored.value.length);
    }
  });

  container.querySelector('#btn-font-dec')?.addEventListener('click', () => {
    store.setReadingPrefs({ fontSize: Math.max(14, fontSize - 1) });
    renderReading(container, ctx);
  });

  container.querySelector('#btn-font-inc')?.addEventListener('click', () => {
    store.setReadingPrefs({ fontSize: Math.min(22, fontSize + 1) });
    renderReading(container, ctx);
  });

  container.querySelectorAll('[data-lh]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setReadingPrefs({ lineHeight: Number(btn.getAttribute('data-lh')) });
      renderReading(container, ctx);
    });
  });

  container.querySelector('#btn-toggle-strategy')?.addEventListener('click', () => {
    viewState.showStrategy = !showStrategyNow;
    renderReading(container, ctx);
  });

  container.querySelector('#btn-toggle-bilingual')?.addEventListener('click', () => {
    viewState.showBilingual = !viewState.showBilingual;
    renderReading(container, ctx);
  });

  container.querySelector('#btn-toggle-sentences')?.addEventListener('click', () => {
    viewState.showSentences = !viewState.showSentences;
    renderReading(container, ctx);
  });

  // Highlighted keyword click
  const articlePane = container.querySelector('#reading-article-pane');
  articlePane?.addEventListener('click', (e) => {
    const kwEl = e.target.closest('.kw-highlight');
    if (!kwEl) return;
    const rawWord = kwEl.getAttribute('data-kw');
    const info = kwLookup.get(wordKey(rawWord)) || wordsLookup.get(wordKey(rawWord)) || { word: rawWord };
    const rect = kwEl.getBoundingClientRect();
    showWordPopover(rect.left + rect.width / 2, rect.top, info, passage.subtitle || passage.title);
  });

  // Arbitrary English word text selection -> floating "加入生词本" popover
  const handleSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const raw = sel.toString().trim();
    if (!/^[A-Za-z][A-Za-z'-]{1,28}$/.test(raw)) return;
    const range = sel.getRangeAt(0);
    if (!articlePane || !articlePane.contains(range.commonAncestorContainer)) return;
    const rect = range.getBoundingClientRect();
    const matched = kwLookup.get(wordKey(raw)) || wordsLookup.get(wordKey(raw));
    const info = matched ? { ...matched, word: raw } : { word: raw, phonetic: '', meaning: '' };
    showWordPopover(rect.left + rect.width / 2, rect.top, info, passage.subtitle || passage.title);
  };
  articlePane?.addEventListener('mouseup', () => window.setTimeout(handleSelection, 10));
  articlePane?.addEventListener('touchend', () => window.setTimeout(handleSelection, 40));

  // Timer controls
  container.querySelector('#btn-reading-timer')?.addEventListener('click', () => {
    if (viewState.timerRunning) stopTimer();
    else startTimer();
    const btn = container.querySelector('#btn-reading-timer');
    if (btn) btn.textContent = viewState.timerRunning ? '暂停' : '计时';
  });

  container.querySelector('#btn-reading-timer-reset')?.addEventListener('click', () => {
    stopTimer();
    viewState.timerSeconds = 0;
    const el = container.querySelector('#reading-timer-val');
    if (el) el.textContent = '00:00';
    const btn = container.querySelector('#btn-reading-timer');
    if (btn) btn.textContent = '计时';
  });

  container.querySelectorAll('[data-q-num]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qNum = Number(btn.getAttribute('data-q-num'));
      const opt = btn.getAttribute('data-q-opt');
      if (!viewState.answers[passage.id]) viewState.answers[passage.id] = {};
      viewState.answers[passage.id][qNum] = opt;
      renderReading(container, ctx);
    });
  });

  container.querySelector('#btn-reading-submit')?.addEventListener('click', () => {
    stopTimer();
    const res = store.recordReadingAttempt(passage, viewState.answers[passage.id] || {});
    viewState.submitted[passage.id] = { correctCount: res.correctCount, total: res.total };
    const wrongNote = res.wrongList.length ? `，${res.wrongList.length} 道错题已自动收录至错题本` : '，全部答对！';
    showToast(`交卷完成：${res.correctCount}/${res.total}${wrongNote}`);
    renderReading(container, ctx);
  });

  container.querySelector('#btn-reading-retake')?.addEventListener('click', () => {
    delete viewState.submitted[passage.id];
    viewState.answers[passage.id] = {};
    viewState.evidencePara = null;
    viewState.timerSeconds = 0;
    renderReading(container, ctx);
  });

  container.querySelectorAll('[data-locate-para]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const paraNum = Number(btn.getAttribute('data-locate-para'));
      viewState.evidencePara = paraNum;
      container.querySelectorAll('.reading-para').forEach((el) => {
        el.classList.toggle('is-evidence', Number(el.getAttribute('data-para-id')) === paraNum);
      });
      const target = container.querySelector(`.reading-para[data-para-id="${paraNum}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}
