/**
 * Module 3: CET-4 / CET-6 Reading Comprehension & Dual-Column Intensive Study
 * Features:
 * - Filterable Library Explorer (Year / Status / Search)
 * - Editorial Serif Typography with Font-Size & Line-Height controls
 * - Immersive CSS Fullscreen Exam Mode (position: fixed; inset: 0; z-index: 9999 — iOS Safari friendly)
 * - Switchable Left/Right (row) & Top/Bottom (col) Split Panes with Draggable Resizer (20%–80%, touch + pointer)
 * - Yellow / Red Text Highlighter & Eraser on Article + Question Stems (localStorage per passage, click to remove)
 * - Bilingual Paragraph Mode, Long-Sentence Grammar Breakdown, Strategy Card, Quiz Timer & Auto-Grading
 */

import { store } from '../store.js';
import { escapeHtml, formatClock, showToast, speakText, wordKey } from '../utils.js';
import { playExamEntryRitual, runViewTransition } from '../effects.js?v=20261225studio8';

const HL_STORAGE_KEY = 'cet_reading_highlights_v1';
const FS_PREFS_KEY = 'cet_reading_fs_prefs_v1';

function extractEvidenceQuote(explanation) {
  const txt = String(explanation || '');
  const matches = [...txt.matchAll(/[“"]([^”"]{10,160})[”"]/g)];
  for (const m of matches) {
    const candidate = (m[1] || '').trim();
    if (/[A-Za-z]{3,}\s+[A-Za-z]{2,}/.test(candidate)) {
      return candidate;
    }
  }
  return '';
}

function findEvidenceSpan(rawText, quote) {
  if (!rawText || !quote) return null;
  const hay = rawText.toLowerCase();
  const needle = quote.toLowerCase().replace(/\s+/g, ' ').trim();
  let idx = hay.indexOf(needle);
  let len = needle.length;
  if (idx === -1 && needle.length > 26) {
    // Try matching first 4–5 words if explanation slightly truncated or paraphrased punctuation
    const prefix = needle.split(' ').slice(0, 5).join(' ');
    if (prefix.length >= 12) {
      idx = hay.indexOf(prefix);
      if (idx !== -1) {
        // Extend to sentence boundary
        const endDot = rawText.indexOf('.', idx + prefix.length);
        len = endDot !== -1 && endDot - idx < 220 ? endDot - idx + 1 : Math.min(rawText.length - idx, needle.length);
      }
    }
  }
  if (idx === -1) return null;
  return { start: idx, end: Math.min(rawText.length, idx + len) };
}

function getDefaultFsLayout() {
  return window.innerWidth > window.innerHeight && window.innerWidth >= 768 ? 'row' : 'col';
}

function loadFsPrefs() {
  try {
    const raw = localStorage.getItem(FS_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      splitPctRow: clampPct(Number(parsed.splitPctRow) || 54),
      splitPctCol: clampPct(Number(parsed.splitPctCol) || 50)
    };
  } catch {
    return { splitPctRow: 54, splitPctCol: 50 };
  }
}

function saveFsPrefs(prefs) {
  try {
    localStorage.setItem(FS_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

function loadAllHighlights() {
  try {
    const raw = localStorage.getItem(HL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveAllHighlights(all) {
  try {
    localStorage.setItem(HL_STORAGE_KEY, JSON.stringify(all));
  } catch {
    showToast('本地存储空间不足，标记未能保存');
  }
}

function clampPct(n) {
  if (!Number.isFinite(n)) return 50;
  return Math.min(80, Math.max(20, Math.round(n * 10) / 10));
}

function getPassageStorageKey(passageId) {
  return `${store.track}:${passageId}`;
}

function getPassageHighlights(passageId) {
  const all = loadAllHighlights();
  const data = all[getPassageStorageKey(passageId)];
  return data && typeof data === 'object' ? data : {};
}

function countPassageHighlights(passageId) {
  const map = getPassageHighlights(passageId);
  let total = 0;
  for (const list of Object.values(map)) {
    if (Array.isArray(list)) total += list.length;
  }
  return total;
}

// Pure interval helpers for yellow/red highlight management
function normalizeMarks(marks, maxLen) {
  if (!Array.isArray(marks)) return [];
  const valid = marks
    .map((m) => ({
      start: Math.max(0, Math.min(maxLen, Math.floor(Number(m.start) || 0))),
      end: Math.max(0, Math.min(maxLen, Math.floor(Number(m.end) || 0))),
      color: m.color === 'red' ? 'red' : 'yellow'
    }))
    .filter((m) => m.end > m.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged = [];
  for (const m of valid) {
    const prev = merged[merged.length - 1];
    if (prev && prev.color === m.color && m.start <= prev.end) {
      prev.end = Math.max(prev.end, m.end);
    } else {
      merged.push(m);
    }
  }
  return merged;
}

function subtractRange(marks, start, end) {
  const out = [];
  for (const m of marks) {
    if (m.end <= start || m.start >= end) {
      out.push(m);
      continue;
    }
    if (m.start < start) out.push({ start: m.start, end: start, color: m.color });
    if (m.end > end) out.push({ start: end, end: m.end, color: m.color });
  }
  return out;
}

function applyMarkToZone(marks, start, end, color, maxLen) {
  const base = subtractRange(normalizeMarks(marks, maxLen), start, end);
  base.push({ start, end, color: color === 'red' ? 'red' : 'yellow' });
  return normalizeMarks(base, maxLen);
}

function eraseMarkFromZone(marks, start, end, maxLen) {
  return normalizeMarks(subtractRange(normalizeMarks(marks, maxLen), start, end), maxLen);
}

function findKeywordSpans(text, keyWords) {
  if (!Array.isArray(keyWords) || !keyWords.length) return [];
  const sorted = [...keyWords].filter((k) => k && k.word).sort((a, b) => b.word.length - a.word.length);
  const occupied = [];
  const spans = [];

  for (const kw of sorted) {
    const escaped = kw.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b(${escaped}[a-z]*)\\b`, 'i');
    const match = regex.exec(text);
    if (!match) continue;
    const start = match.index;
    const end = start + match[0].length;
    if (occupied.some((o) => start < o.end && end > o.start)) continue;
    occupied.push({ start, end });
    spans.push({ start, end, word: kw.word });
  }
  return spans;
}

/**
 * Renders plain text with both vocabulary dashed highlights (.kw-highlight)
 * and persisted user yellow/red marks (mark.user-hl) cleanly without broken nesting.
 */
function renderAnnotatedText(rawText, keyWords, userMarks, zoneKey, evidenceSpan = null) {
  const text = String(rawText || '');
  const len = text.length;
  if (!len) return '';

  const kwSpans = findKeywordSpans(text, keyWords);
  const marks = normalizeMarks(userMarks, len);
  const ev =
    evidenceSpan && evidenceSpan.end > evidenceSpan.start
      ? { start: Math.max(0, evidenceSpan.start), end: Math.min(len, evidenceSpan.end) }
      : null;

  if (!kwSpans.length && !marks.length && !ev) {
    return escapeHtml(text);
  }

  const pts = new Set([0, len]);
  for (const k of kwSpans) {
    pts.add(k.start);
    pts.add(k.end);
  }
  for (const m of marks) {
    pts.add(m.start);
    pts.add(m.end);
  }
  if (ev) {
    pts.add(ev.start);
    pts.add(ev.end);
  }
  const sortedPts = Array.from(pts).sort((a, b) => a - b);

  let html = '';
  for (let i = 0; i < sortedPts.length - 1; i += 1) {
    const a = sortedPts[i];
    const b = sortedPts[i + 1];
    if (b <= a) continue;
    const slice = escapeHtml(text.slice(a, b));
    const kw = kwSpans.find((k) => k.start <= a && k.end >= b);
    const mark = marks.find((m) => m.start <= a && m.end >= b);
    const inEv = Boolean(ev && ev.start <= a && ev.end >= b);

    let chunk = slice;
    if (kw) {
      chunk = `<span class="kw-highlight" data-kw="${escapeHtml(kw.word)}">${chunk}</span>`;
    }
    if (mark) {
      chunk = `<mark class="user-hl user-hl--${mark.color}" data-hl-zone="${escapeHtml(zoneKey)}" data-hl-start="${mark.start}" data-hl-end="${mark.end}" title="点击取消该处高亮">${chunk}</mark>`;
    }
    if (inEv) {
      chunk = `<span class="evidence-pin-span">${chunk}</span>`;
    }
    html += chunk;
  }
  return html;
}

function getOffsetInZone(zoneEl, node, nodeOffset) {
  try {
    const r = document.createRange();
    r.selectNodeContents(zoneEl);
    r.setEnd(node, nodeOffset);
    return r.toString().length;
  } catch {
    return null;
  }
}

function extractSelectionInZones(rootEl) {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!range || range.collapsed) return null;
  const rawText = sel.toString().trim();
  if (!rawText) return null;

  const zones = rootEl.querySelectorAll('[data-hl-zone-root]');
  const items = [];
  for (const zoneEl of zones) {
    if (typeof range.intersectsNode === 'function' && !range.intersectsNode(zoneEl)) continue;
    const zoneKey = zoneEl.getAttribute('data-hl-zone-root');
    const zoneLen = (zoneEl.textContent || '').length;
    if (!zoneKey || zoneLen <= 0) continue;

    let start = 0;
    let end = zoneLen;
    if (zoneEl.contains(range.startContainer)) {
      const off = getOffsetInZone(zoneEl, range.startContainer, range.startOffset);
      if (off !== null) start = off;
    }
    if (zoneEl.contains(range.endContainer)) {
      const off = getOffsetInZone(zoneEl, range.endContainer, range.endOffset);
      if (off !== null) end = off;
    }
    start = Math.max(0, Math.min(zoneLen, start));
    end = Math.max(0, Math.min(zoneLen, end));
    if (end > start) {
      items.push({ zoneKey, start, end, zoneLen });
    }
  }

  if (!items.length) return null;
  const rect = range.getBoundingClientRect();
  return { items, text: rawText, rect, ts: Date.now() };
}

const fsPrefs = loadFsPrefs();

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
  spotlightMode: false,
  spotlightPara: null,
  fullscreen: false,
  fsLayout: null, // 'row' | 'col' (auto-detected on entry)
  splitPctRow: fsPrefs.splitPctRow,
  splitPctCol: fsPrefs.splitPctCol,
  answers: {}, // { [passageId]: { [qNum]: 'A' } }
  submitted: {}, // { [passageId]: { correctCount, total } }
  evidencePara: null,
  evidenceLink: null, // { qNum, paraId, quote }
  timerSeconds: 0,
  timerRunning: false,
  savedScroll: { article: 0, quiz: 0 }
};

function hideSelectionPopover() {
  const pop = document.getElementById('selection-popover');
  if (pop) {
    pop.hidden = true;
    pop.innerHTML = '';
  }
}

function showSelectionPopover(x, y, options) {
  const { wordInfo, sourceTitle, canHighlight, onHighlight, onSaved } = options;
  const pop = document.getElementById('selection-popover');
  if (!pop) return;

  const isSingleWord = Boolean(wordInfo && /^[A-Za-z][A-Za-z'-]{1,28}$/.test(wordInfo.word));
  const inNb = isSingleWord ? store.isInNotebook(wordInfo.word) : false;

  const hlRow = canHighlight
    ? `<div class="pop-hl-row">
         <button type="button" class="pop-hl-btn pop-hl-btn--yellow" data-pop-hl="yellow"><span class="hl-dot hl-dot--yellow"></span>标黄</button>
         <button type="button" class="pop-hl-btn pop-hl-btn--red" data-pop-hl="red"><span class="hl-dot hl-dot--red"></span>标红</button>
         <button type="button" class="pop-hl-btn" data-pop-hl="clear">清除</button>
       </div>`
    : '';

  const wordRow = isSingleWord
    ? `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:4px;">
         <strong style="font-size:15px;">${escapeHtml(wordInfo.word)}</strong>
         <span style="font-family:var(--font-phonetic);font-size:12px;color:var(--text-tertiary);">${escapeHtml(wordInfo.phonetic || '')}</span>
       </div>
       ${
         wordInfo.meaning
           ? `<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:8px;line-height:1.5;">${escapeHtml(wordInfo.meaning)}</div>`
           : `<div style="font-size:12px;color:var(--text-tertiary);margin-bottom:8px;">划词选中生词 · 可直接收录或高亮标记</div>`
       }
       <div style="display:flex;gap:6px;">
         <button type="button" class="btn btn-sm btn-primary" id="pop-btn-save" style="flex:1;">${inNb ? '已在生词本' : '+ 加入生词本'}</button>
         <button type="button" class="btn btn-sm" id="pop-btn-speak" title="朗读">朗读</button>
       </div>`
    : '';

  pop.innerHTML = `${hlRow}${hlRow && wordRow ? '<div class="pop-divider"></div>' : ''}${wordRow}`;
  if (!pop.innerHTML) return;

  pop.hidden = false;
  const rect = pop.getBoundingClientRect();
  const left = Math.max(12, Math.min(window.innerWidth - rect.width - 12, x - rect.width / 2));
  const minTop = viewState.fullscreen ? 62 : 64;
  const top = y - rect.height - 12 > minTop ? y - rect.height - 12 : Math.min(window.innerHeight - rect.height - 12, y + 18);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;

  pop.querySelectorAll('[data-pop-hl]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      if (onHighlight) onHighlight(btn.getAttribute('data-pop-hl'));
      hideSelectionPopover();
    });
  });

  if (isSingleWord) {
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

function buildArticleInnerHtml(passage, highlightMap, showStrategyNow) {
  const activeSpotId =
    viewState.spotlightPara && passage.paragraphs.some((p) => p.id === viewState.spotlightPara)
      ? viewState.spotlightPara
      : passage.paragraphs[0]?.id ?? null;
  if (viewState.spotlightMode && viewState.spotlightPara == null) {
    viewState.spotlightPara = activeSpotId;
  }

  const paragraphsHtml = passage.paragraphs
    .map((p) => {
      const zoneKey = `p:${p.id}`;
      const isEvidence = viewState.evidencePara === p.id;
      const isSpot = viewState.spotlightMode && activeSpotId === p.id;
      const evSpan =
        viewState.evidenceLink && viewState.evidenceLink.paraId === p.id
          ? findEvidenceSpan(p.en, viewState.evidenceLink.quote)
          : null;
      return `
        <div class="reading-para ${isEvidence ? 'is-evidence' : ''} ${isSpot ? 'is-spotlight-active' : ''}" data-para-id="${p.id}">
          <p class="reading-para-en">
            <span class="reading-para-num">P${p.id}</span><span class="reading-para-en-text" data-hl-zone-root="${zoneKey}">${renderAnnotatedText(p.en, passage.key_words, highlightMap[zoneKey], zoneKey, evSpan)}</span>
          </p>
          ${viewState.showBilingual && p.cn ? `<p class="reading-para-cn">${escapeHtml(p.cn)}</p>` : ''}
        </div>
      `;
    })
    .join('');

  const sentencesHtml =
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
      : '';

  const spotBanner = viewState.spotlightMode
    ? `<div class="spotlight-hint-bar" id="reading-spotlight-bar">
         <span>聚光精读：当前聚焦第 <strong id="spotlight-para-label">P${activeSpotId}</strong> / ${passage.paragraphs.length} 段 · 点击任意段落或按 <kbd class="kbd">↑</kbd><kbd class="kbd">↓</kbd> 逐段推进</span>
       </div>`
    : '';

  return `
    <h3 class="reading-article-title">${escapeHtml(passage.title)}</h3>
    <div class="reading-article-meta">
      ${escapeHtml(passage.subtitle || '')} · 建议用时 ${passage.recommended_minutes || 10} 分钟 · ${
        viewState.fullscreen ? '选中文字后点顶部「标黄 / 标红」标记 · 点击已标色文字取消' : '点击虚线高亮词或划词选中任意单词可收藏'
      }
    </div>
    ${spotBanner}
    ${showStrategyNow ? `<div class="strategy-card"><strong>精读主旨与破题导引：</strong>${escapeHtml(passage.strategy_tip)}</div>` : ''}
    <div id="reading-paragraphs" class="${viewState.spotlightMode ? 'is-spotlight-mode' : ''}">${paragraphsHtml}</div>
    ${sentencesHtml}
  `;
}

function buildQuizInnerHtml(passage, ansMap, subResult, highlightMap) {
  return `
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
          const zoneKey = `q:${q.number}`;
          const chosen = ansMap[q.number] || '';
          const isGraded = Boolean(subResult);
          const isCorrect = isGraded && chosen === q.answer;
          const isLinked = Boolean(viewState.evidenceLink && viewState.evidenceLink.qNum === q.number);
          return `
            <div class="quiz-item ${isLinked ? 'is-evidence-linked' : ''}" data-q-card="${q.number}">
              <p class="quiz-stem">
                <span class="tabular" style="color:var(--text-tertiary);margin-right:4px;">${q.number}.</span>
                <span class="quiz-stem-text" data-hl-zone-root="${zoneKey}">${renderAnnotatedText(q.stem, [], highlightMap[zoneKey], zoneKey)}</span>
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
                  ? `<div class="quiz-explain ${isLinked ? 'is-linked' : ''}" data-explain-q="${q.number}" data-explain-para="${q.evidence_paragraph || ''}">
                      <div><strong>解析：</strong>${escapeHtml(q.explanation || '暂无解析')}</div>
                      ${
                        q.evidence_paragraph
                          ? `<div style="margin-top:8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                              <button type="button" class="btn btn-sm ${isLinked ? 'btn-primary' : 'btn-subtle'}" data-locate-para="${q.evidence_paragraph}" data-locate-q="${q.number}">
                                ${isLinked ? `收起线索连线 · 第 ${q.evidence_paragraph} 段` : `连线定位 · 原文第 ${q.evidence_paragraph} 段`}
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
  `;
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
    viewState.evidenceLink = null;
    viewState.spotlightPara = null;
    viewState.fullscreen = false;
  }

  const readings = ctx.datasets.readings || [];
  if (!readings.length) {
    document.body.classList.remove('is-reading-fs');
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
  const highlightMap = getPassageHighlights(passage.id);
  const markCount = countPassageHighlights(passage.id);

  // Build plain-text lookup per zone for lossless in-place re-renders
  const zoneTextMap = new Map();
  for (const p of passage.paragraphs) {
    zoneTextMap.set(`p:${p.id}`, { text: p.en, keyWords: passage.key_words });
  }
  for (const q of passage.questions) {
    zoneTextMap.set(`q:${q.number}`, { text: q.stem, keyWords: [] });
  }

  const wordsLookup = new Map((ctx.datasets.words || []).map((w) => [wordKey(w.word), w]));
  const kwLookup = new Map((passage.key_words || []).map((w) => [wordKey(w.word), w]));
  const mistakePassageIds = new Set((cur.readingMistakes || []).map((m) => m.passageId));

  const completedCount = readings.filter((r) => cur.readingProgress[r.id]?.completed).length;
  const years = getReadingYears(readings);
  const filteredLibrary = filterReadings(readings);
  const lineHeightMode = lineHeight <= 1.65 ? 'compact' : lineHeight >= 2.0 ? 'relaxed' : 'comfortable';
  const showStrategyNow = Boolean(passage.strategy_tip && (viewState.showStrategy || subResult));

  if (viewState.fullscreen && !viewState.fsLayout) {
    viewState.fsLayout = getDefaultFsLayout();
  }
  document.body.classList.toggle('is-reading-fs', viewState.fullscreen);

  let intervalId = null;
  let lastValidSelection = null;

  function captureScroll() {
    const ap = container.querySelector('#reading-article-pane');
    const qp = container.querySelector('#reading-quiz-pane');
    if (ap) viewState.savedScroll.article = ap.scrollTop;
    if (qp) viewState.savedScroll.quiz = qp.scrollTop;
  }

  function restoreScroll() {
    const ap = container.querySelector('#reading-article-pane');
    const qp = container.querySelector('#reading-quiz-pane');
    if (ap && viewState.savedScroll.article) ap.scrollTop = viewState.savedScroll.article;
    if (qp && viewState.savedScroll.quiz) qp.scrollTop = viewState.savedScroll.quiz;
  }

  function rerenderKeepScroll() {
    captureScroll();
    renderReading(container, ctx);
  }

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
      const val = formatClock(viewState.timerSeconds);
      container.querySelectorAll('#reading-timer-val, #fs-timer-val').forEach((el) => {
        el.textContent = val;
      });
    }, 1000);
  }

  function refreshZoneDom(zoneKey) {
    const zoneEl = container.querySelector(`[data-hl-zone-root="${zoneKey}"]`);
    const src = zoneTextMap.get(zoneKey);
    if (!zoneEl || !src) return;
    const latestMap = getPassageHighlights(passage.id);
    zoneEl.innerHTML = renderAnnotatedText(src.text, src.keyWords, latestMap[zoneKey], zoneKey);
    const countEl = container.querySelector('#fs-hl-count');
    if (countEl) {
      const c = countPassageHighlights(passage.id);
      countEl.textContent = c > 0 ? String(c) : '';
      countEl.hidden = c <= 0;
    }
  }

  function applyHighlightAction(action, explicitSel = null) {
    const liveSel = explicitSel || extractSelectionInZones(container);
    const selInfo = liveSel || (lastValidSelection && Date.now() - lastValidSelection.ts < 30000 ? lastValidSelection : null);

    if (!selInfo || !selInfo.items.length) {
      showToast('请先划选文章或题干中的英文文字');
      return;
    }

    const storageKey = getPassageStorageKey(passage.id);
    const all = loadAllHighlights();
    const pMap = all[storageKey] && typeof all[storageKey] === 'object' ? { ...all[storageKey] } : {};

    let changed = 0;
    for (const item of selInfo.items) {
      const prev = Array.isArray(pMap[item.zoneKey]) ? pMap[item.zoneKey] : [];
      const next =
        action === 'clear'
          ? eraseMarkFromZone(prev, item.start, item.end, item.zoneLen)
          : applyMarkToZone(prev, item.start, item.end, action, item.zoneLen);
      if (next.length) pMap[item.zoneKey] = next;
      else delete pMap[item.zoneKey];
      changed += 1;
    }

    if (Object.keys(pMap).length) all[storageKey] = pMap;
    else delete all[storageKey];
    saveAllHighlights(all);

    for (const item of selInfo.items) {
      refreshZoneDom(item.zoneKey);
    }

    lastValidSelection = null;
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }

    if (action === 'clear') {
      showToast(changed ? '已清除选中区域高亮' : '该区域暂无高亮标记');
    } else {
      showToast(action === 'red' ? '已添加标红记号' : '已添加标黄记号');
    }
  }

  function removeClickedMark(markEl) {
    const zoneKey = markEl.getAttribute('data-hl-zone');
    const start = Number(markEl.getAttribute('data-hl-start'));
    const end = Number(markEl.getAttribute('data-hl-end'));
    const src = zoneTextMap.get(zoneKey);
    if (!zoneKey || !src || !Number.isFinite(start) || !Number.isFinite(end)) return;

    const storageKey = getPassageStorageKey(passage.id);
    const all = loadAllHighlights();
    const pMap = all[storageKey] && typeof all[storageKey] === 'object' ? { ...all[storageKey] } : {};
    const prev = Array.isArray(pMap[zoneKey]) ? pMap[zoneKey] : [];
    const next = eraseMarkFromZone(prev, start, end, src.text.length);
    if (next.length) pMap[zoneKey] = next;
    else delete pMap[zoneKey];
    if (Object.keys(pMap).length) all[storageKey] = pMap;
    else delete all[storageKey];
    saveAllHighlights(all);

    refreshZoneDom(zoneKey);
    showToast('已取消该处高亮');
  }

  function clearAllPassageHighlights() {
    const total = countPassageHighlights(passage.id);
    if (total === 0) {
      showToast('本篇暂无标记');
      return;
    }
    if (!window.confirm(`确定清空本篇全部 ${total} 处标黄/标红记号吗？`)) return;
    const all = loadAllHighlights();
    delete all[getPassageStorageKey(passage.id)];
    saveAllHighlights(all);
    for (const zoneKey of zoneTextMap.keys()) {
      refreshZoneDom(zoneKey);
    }
    showToast('已清空本篇全部标记');
  }

  const onSelectionChange = () => {
    const info = extractSelectionInZones(container);
    if (info) {
      lastValidSelection = info;
    }
  };

  const onDocMouseDown = (e) => {
    const pop = document.getElementById('selection-popover');
    if (pop && !pop.hidden && !pop.contains(e.target) && !e.target.closest('.kw-highlight')) {
      hideSelectionPopover();
    }
  };

  const onFsKeyDown = (e) => {
    if (e.key === 'Escape' && viewState.fullscreen) {
      const pop = document.getElementById('selection-popover');
      if (pop && !pop.hidden) {
        hideSelectionPopover();
        return;
      }
      e.preventDefault();
      captureScroll();
      viewState.fullscreen = false;
      document.body.classList.remove('is-reading-fs');
      renderReading(container, ctx);
    }
  };

  document.addEventListener('selectionchange', onSelectionChange);
  document.addEventListener('mousedown', onDocMouseDown);
  document.addEventListener('keydown', onFsKeyDown);

  ctx.registerCleanup(() => {
    stopTimer();
    hideSelectionPopover();
    document.body.classList.remove('is-reading-fs');
    document.removeEventListener('selectionchange', onSelectionChange);
    document.removeEventListener('mousedown', onDocMouseDown);
    document.removeEventListener('keydown', onFsKeyDown);
  });

  if (viewState.fullscreen) {
    const layout = viewState.fsLayout === 'col' ? 'col' : 'row';
    const pct = layout === 'row' ? viewState.splitPctRow : viewState.splitPctCol;

    container.innerHTML = `
      <div class="reading-fs-overlay" id="reading-fs-overlay" data-layout="${layout}" role="dialog" aria-modal="true" aria-label="全屏阅读做题模式">
        <header class="reading-fs-bar">
          <div class="reading-fs-bar-left">
            <button type="button" class="btn btn-sm" id="btn-fs-exit" title="退出全屏 (Esc)">← 退出全屏</button>
            <span class="reading-fs-title" title="${escapeHtml(passage.title)}">#${activeIdx + 1} · ${escapeHtml(passage.topic || passage.title)}</span>
            <span class="reading-fs-timer" id="fs-timer-val">${formatClock(viewState.timerSeconds)}</span>
          </div>

          <div class="reading-fs-bar-right">
            <div class="segmented reading-fs-seg" role="group" aria-label="分栏方向切换">
              <button type="button" class="segmented-btn" data-fs-layout="row" aria-pressed="${layout === 'row'}" title="左右分栏">左右</button>
              <button type="button" class="segmented-btn" data-fs-layout="col" aria-pressed="${layout === 'col'}" title="上下分栏">上下</button>
            </div>

            <div class="reading-fs-hl-group" role="group" aria-label="文本高亮工具">
              <button type="button" class="fs-hl-btn fs-hl-btn--yellow" data-fs-hl="yellow" title="选中文字后标黄">
                <span class="hl-dot hl-dot--yellow" aria-hidden="true"></span><span>标黄</span>
              </button>
              <button type="button" class="fs-hl-btn fs-hl-btn--red" data-fs-hl="red" title="选中文字后标红">
                <span class="hl-dot hl-dot--red" aria-hidden="true"></span><span>标红</span>
              </button>
              <button type="button" class="fs-hl-btn" data-fs-hl="clear" title="清除选中文字的高亮">
                <span>清除</span>
              </button>
              <button type="button" class="fs-hl-btn fs-hl-btn--reset" id="btn-fs-hl-clear-all" title="清空本篇全部标记">
                <span>清空</span>
                <span class="fs-hl-count" id="fs-hl-count" ${markCount > 0 ? '' : 'hidden'}>${markCount > 0 ? markCount : ''}</span>
              </button>
            </div>
          </div>
        </header>

        <div class="reading-fs-body" id="reading-fs-body" data-layout="${layout}">
          <article
            class="reading-fs-pane reading-fs-article"
            id="reading-article-pane"
            style="flex:0 0 ${pct}%;--reading-font-size:${fontSize}px;--reading-line-height:${lineHeight};"
          >
            <div class="reading-fs-subtools">
              <button type="button" class="btn btn-sm btn-subtle" id="btn-font-dec" title="缩小字号">A-</button>
              <span class="tabular" style="font-size:12px;color:var(--text-tertiary);min-width:30px;text-align:center;">${fontSize}px</span>
              <button type="button" class="btn btn-sm btn-subtle" id="btn-font-inc" title="放大字号">A+</button>
              <button type="button" class="btn btn-sm ${viewState.spotlightMode ? 'btn-primary' : 'btn-subtle'}" id="btn-toggle-spotlight" title="逐段聚光聚焦（支持 ↑/↓ 推进）">聚光精读</button>
              <button type="button" class="btn btn-sm ${viewState.showBilingual ? 'btn-primary' : 'btn-subtle'}" id="btn-toggle-bilingual">双语</button>
              <button type="button" class="btn btn-sm ${viewState.showSentences ? 'btn-primary' : 'btn-subtle'}" id="btn-toggle-sentences">长难句</button>
              ${passage.strategy_tip ? `<button type="button" class="btn btn-sm ${showStrategyNow ? 'btn-primary' : 'btn-subtle'}" id="btn-toggle-strategy">导引</button>` : ''}
            </div>
            ${buildArticleInnerHtml(passage, highlightMap, showStrategyNow)}
          </article>

          <div
            class="reading-fs-resizer"
            id="reading-fs-resizer"
            role="separator"
            tabindex="0"
            aria-label="拖动调整文章与题目比例"
            aria-orientation="${layout === 'row' ? 'vertical' : 'horizontal'}"
            aria-valuemin="20"
            aria-valuemax="80"
            aria-valuenow="${Math.round(pct)}"
          >
            <span class="reading-fs-grip" aria-hidden="true"></span>
          </div>

          <section class="reading-fs-pane reading-fs-quiz" id="reading-quiz-pane" aria-label="题目作答区">
            ${buildQuizInnerHtml(passage, ansMap, subResult, highlightMap)}
          </section>
        </div>
      </div>

      <svg
        class="evidence-connector-svg is-fs"
        id="reading-evidence-svg"
        aria-hidden="true"
        ${viewState.evidenceLink ? '' : 'hidden'}
        style="position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:10000;"
      ></svg>
    `;
  } else {
    container.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">${escapeHtml(meta.short)} 真题阅读与双栏精读</h2>
          <p class="section-desc">精选 <strong>${readings.length} 篇</strong> 历年${escapeHtml(meta.cn)} Section C 实考真题（共 ${readings.reduce((a, r) => a + (r.questions?.length || 0), 0)} 题）· 已完成 ${completedCount} / ${readings.length} 篇</p>
        </div>
        <button type="button" class="btn btn-primary" id="btn-enter-fs">
          <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/>
            <path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>
          </svg>
          <span>全屏做题</span>
        </button>
      </div>

      <!-- Sleek Passage Explorer Bar -->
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

      <!-- Collapsible Library Panel -->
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
          <button type="button" class="btn btn-sm ${viewState.spotlightMode ? 'btn-primary' : ''}" id="btn-toggle-spotlight" title="当前阅读段落 100% 清晰，其余段落柔和退暗，支持 ↑/↓ 逐段推进">聚光精读</button>
          ${passage.strategy_tip ? `<button type="button" class="btn btn-sm ${showStrategyNow ? 'btn-primary' : ''}" id="btn-toggle-strategy">精读破题导引</button>` : ''}
          <button type="button" class="btn btn-sm ${viewState.showBilingual ? 'btn-primary' : ''}" id="btn-toggle-bilingual">逐段双语对照</button>
          <button type="button" class="btn btn-sm ${viewState.showSentences ? 'btn-primary' : ''}" id="btn-toggle-sentences">长难句拆解 (${(passage.sentences || []).length})</button>
        </div>
      </div>

      <div class="reading-split">
        <article class="card reading-article-pane" id="reading-article-pane" style="--reading-font-size:${fontSize}px;--reading-line-height:${lineHeight};">
          ${buildArticleInnerHtml(passage, highlightMap, showStrategyNow)}
        </article>

        <section class="card reading-quiz-pane" id="reading-quiz-pane" aria-label="题目作答区">
          ${buildQuizInnerHtml(passage, ansMap, subResult, highlightMap)}
        </section>
      </div>

      <svg
        class="evidence-connector-svg"
        id="reading-evidence-svg"
        aria-hidden="true"
        ${viewState.evidenceLink ? '' : 'hidden'}
        style="position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;z-index:42;"
      ></svg>
    `;
  }

  restoreScroll();
  if (viewState.timerRunning) startTimer();

  // =========================================================================
  // #2a Live SVG Terracotta Dashed Bezier Evidence Connector
  // =========================================================================
  const evidenceSvg = container.querySelector('#reading-evidence-svg');
  const articlePane = container.querySelector('#reading-article-pane');
  const quizPane = container.querySelector('#reading-quiz-pane');
  let evRaf = 0;

  function drawEvidenceConnector() {
    evRaf = 0;
    if (!evidenceSvg) return;
    const link = viewState.evidenceLink;
    if (!link || !articlePane || !quizPane) {
      evidenceSvg.innerHTML = '';
      evidenceSvg.hidden = true;
      return;
    }

    const qCard = quizPane.querySelector(`.quiz-item[data-q-card="${link.qNum}"] .quiz-explain`) ||
      quizPane.querySelector(`.quiz-item[data-q-card="${link.qNum}"]`);
    const targetPin =
      articlePane.querySelector(`.reading-para[data-para-id="${link.paraId}"] .evidence-pin-span`) ||
      articlePane.querySelector(`.reading-para[data-para-id="${link.paraId}"]`);

    if (!qCard || !targetPin) {
      evidenceSvg.innerHTML = '';
      evidenceSvg.hidden = true;
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    evidenceSvg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);

    const aRect = articlePane.getBoundingClientRect();
    const qRect = quizPane.getBoundingClientRect();
    const srcRect = qCard.getBoundingClientRect();
    const dstRect = targetPin.getBoundingClientRect();

    // Hide gracefully if either endpoint is completely scrolled out of viewport
    if (
      srcRect.bottom < 0 ||
      srcRect.top > vh ||
      dstRect.bottom < 0 ||
      dstRect.top > vh
    ) {
      evidenceSvg.innerHTML = '';
      evidenceSvg.hidden = true;
      return;
    }

    evidenceSvg.hidden = false;

    const clampY = (val, box) =>
      Math.max(Math.max(12, box.top + 10), Math.min(Math.min(vh - 12, box.bottom - 10), val));
    const clampX = (val, box) =>
      Math.max(Math.max(12, box.left + 10), Math.min(Math.min(vw - 12, box.right - 10), val));

    const sideBySide = aRect.right <= qRect.left + 24;
    let x1;
    let y1;
    let x2;
    let y2;
    let d;

    if (sideBySide) {
      x1 = Math.max(qRect.left, srcRect.left) + 2;
      y1 = clampY(srcRect.top + Math.min(34, srcRect.height * 0.45), qRect);
      x2 = Math.min(aRect.right - 6, dstRect.right + 6);
      y2 = clampY(dstRect.top + dstRect.height * 0.5, aRect);
      const dx = Math.max(48, Math.abs(x1 - x2) * 0.48);
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 - dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 + dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    } else {
      x1 = clampX(srcRect.left + Math.min(44, srcRect.width * 0.25), qRect);
      y1 = Math.max(qRect.top + 4, srcRect.top + 4);
      x2 = clampX(dstRect.left + dstRect.width * 0.5, aRect);
      y2 = Math.min(aRect.bottom - 4, dstRect.bottom);
      const dy = Math.max(36, Math.abs(y1 - y2) * 0.42);
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${(y1 - dy).toFixed(1)}, ${x2.toFixed(1)} ${(y2 + dy).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    }

    evidenceSvg.innerHTML = `
      <path class="evidence-curve-glow" d="${d}"/>
      <path class="evidence-curve" d="${d}"/>
      <circle class="evidence-pin-dot" cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="4"/>
      <circle class="evidence-pin-halo" cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="7.5"/>
      <circle class="evidence-pin-dot" cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="4"/>
    `;
  }

  function scheduleEvidenceDraw() {
    if (evRaf) return;
    evRaf = window.requestAnimationFrame(drawEvidenceConnector);
  }

  const onViewportShift = () => scheduleEvidenceDraw();
  articlePane?.addEventListener('scroll', onViewportShift, { passive: true });
  quizPane?.addEventListener('scroll', onViewportShift, { passive: true });
  window.addEventListener('scroll', onViewportShift, { passive: true });
  window.addEventListener('resize', onViewportShift, { passive: true });

  ctx.registerCleanup(() => {
    if (evRaf) window.cancelAnimationFrame(evRaf);
    window.removeEventListener('scroll', onViewportShift);
    window.removeEventListener('resize', onViewportShift);
  });

  if (viewState.evidenceLink) {
    scheduleEvidenceDraw();
  }

  // =========================================================================
  // #2b Spotlight Paragraph Focus Stepping (Click + ↑ / ↓)
  // =========================================================================
  function focusSpotlightPara(paraId, shouldScroll = true) {
    if (!passage.paragraphs.some((p) => p.id === paraId)) return;
    viewState.spotlightPara = paraId;
    container.querySelectorAll('.reading-para').forEach((el) => {
      el.classList.toggle('is-spotlight-active', Number(el.getAttribute('data-para-id')) === paraId);
    });
    const lbl = container.querySelector('#spotlight-para-label');
    if (lbl) lbl.textContent = `P${paraId}`;
    if (shouldScroll) {
      const target = container.querySelector(`.reading-para[data-para-id="${paraId}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    scheduleEvidenceDraw();
  }

  ctx.setKeyHandler((e) => {
    if (!viewState.spotlightMode) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (e.target && e.target.getAttribute('role') === 'separator') return;
    e.preventDefault();
    const ids = passage.paragraphs.map((p) => p.id);
    const curIdx = Math.max(0, ids.indexOf(viewState.spotlightPara));
    const nextIdx = e.key === 'ArrowDown' ? Math.min(ids.length - 1, curIdx + 1) : Math.max(0, curIdx - 1);
    focusSpotlightPara(ids[nextIdx], true);
  });

  function switchPassageById(id) {
    stopTimer();
    viewState.passageId = id;
    viewState.libraryOpen = false;
    viewState.evidencePara = null;
    viewState.evidenceLink = null;
    viewState.spotlightPara = null;
    viewState.showStrategy = false;
    viewState.timerSeconds = 0;
    viewState.savedScroll = { article: 0, quiz: 0 };
    runViewTransition(() => renderReading(container, ctx), { kind: 'fade' });
  }

  // Enter / Exit fullscreen with View Transition morph (#1)
  container.querySelector('#btn-enter-fs')?.addEventListener('click', (e) => {
    captureScroll();
    const art = container.querySelector('#reading-article-pane');
    if (art) art.style.viewTransitionName = 'reading-canvas';
    runViewTransition(
      () => {
        viewState.fullscreen = true;
        if (!viewState.fsLayout) viewState.fsLayout = getDefaultFsLayout();
        renderReading(container, ctx);
        const nextArt = container.querySelector('#reading-article-pane');
        if (nextArt) nextArt.style.viewTransitionName = 'reading-canvas';
      },
      { originEvent: e, kind: 'morph' }
    ).finally(() => {
      const nextArt = container.querySelector('#reading-article-pane');
      if (nextArt) nextArt.style.viewTransitionName = '';
    });
  });

  container.querySelector('#btn-fs-exit')?.addEventListener('click', (e) => {
    captureScroll();
    hideSelectionPopover();
    const art = container.querySelector('#reading-article-pane');
    if (art) art.style.viewTransitionName = 'reading-canvas';
    runViewTransition(
      () => {
        viewState.fullscreen = false;
        document.body.classList.remove('is-reading-fs');
        renderReading(container, ctx);
        const nextArt = container.querySelector('#reading-article-pane');
        if (nextArt) nextArt.style.viewTransitionName = 'reading-canvas';
      },
      { originEvent: e, kind: 'morph' }
    ).finally(() => {
      const nextArt = container.querySelector('#reading-article-pane');
      if (nextArt) nextArt.style.viewTransitionName = '';
    });
  });

  // Switch Row (Left/Right) vs Column (Top/Bottom)
  container.querySelectorAll('[data-fs-layout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-fs-layout');
      if (next === viewState.fsLayout) return;
      captureScroll();
      viewState.fsLayout = next === 'col' ? 'col' : 'row';
      renderReading(container, ctx);
    });
  });

  // Fullscreen Top-Bar Highlight Tools (preventDefault on pointerdown/mousedown preserves selection!)
  container.querySelectorAll('[data-fs-hl]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') e.preventDefault();
    });
    btn.addEventListener('click', () => {
      applyHighlightAction(btn.getAttribute('data-fs-hl'));
    });
  });

  container.querySelector('#btn-fs-hl-clear-all')?.addEventListener('click', clearAllPassageHighlights);

  // Draggable Resizer (Pointer + Mouse + Touch safe, clamped 20% ~ 80%)
  const resizerEl = container.querySelector('#reading-fs-resizer');
  const fsBodyEl = container.querySelector('#reading-fs-body');
  const fsArticleEl = container.querySelector('#reading-article-pane');

  if (resizerEl && fsBodyEl && fsArticleEl) {
    let dragging = false;

    const updateFromClientPos = (clientX, clientY) => {
      const rect = fsBodyEl.getBoundingClientRect();
      const isRow = viewState.fsLayout !== 'col';
      const total = isRow ? rect.width : rect.height;
      if (total <= 0) return;
      const offset = isRow ? clientX - rect.left : clientY - rect.top;
      const pct = clampPct((offset / total) * 100);
      if (isRow) viewState.splitPctRow = pct;
      else viewState.splitPctCol = pct;
      fsArticleEl.style.flex = `0 0 ${pct}%`;
      resizerEl.setAttribute('aria-valuenow', String(Math.round(pct)));
      scheduleEvidenceDraw();
    };

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      resizerEl.classList.remove('is-dragging');
      document.body.classList.remove('is-resizing-split');
      saveFsPrefs({ splitPctRow: viewState.splitPctRow, splitPctCol: viewState.splitPctCol });
      scheduleEvidenceDraw();
    };

    if (window.PointerEvent) {
      resizerEl.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        dragging = true;
        resizerEl.classList.add('is-dragging');
        document.body.classList.add('is-resizing-split');
        if (typeof resizerEl.setPointerCapture === 'function') {
          try {
            resizerEl.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }
      });

      resizerEl.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        e.preventDefault();
        updateFromClientPos(e.clientX, e.clientY);
      });

      resizerEl.addEventListener('pointerup', endDrag);
      resizerEl.addEventListener('pointercancel', endDrag);
    } else {
      // Legacy touch/mouse fallback
      const onMove = (e) => {
        if (!dragging) return;
        e.preventDefault();
        const pt = e.touches ? e.touches[0] : e;
        if (pt) updateFromClientPos(pt.clientX, pt.clientY);
      };
      const onEnd = () => {
        endDrag();
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onEnd);
        window.removeEventListener('touchmove', onMove);
        window.removeEventListener('touchend', onEnd);
      };
      const startFallback = (e) => {
        e.preventDefault();
        dragging = true;
        resizerEl.classList.add('is-dragging');
        document.body.classList.add('is-resizing-split');
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onEnd);
        window.addEventListener('touchmove', onMove, { passive: false });
        window.addEventListener('touchend', onEnd);
      };
      resizerEl.addEventListener('mousedown', startFallback);
      resizerEl.addEventListener('touchstart', startFallback, { passive: false });
    }

    // Keyboard support on separator
    resizerEl.addEventListener('keydown', (e) => {
      const isRow = viewState.fsLayout !== 'col';
      const decKey = isRow ? 'ArrowLeft' : 'ArrowUp';
      const incKey = isRow ? 'ArrowRight' : 'ArrowDown';
      if (e.key !== decKey && e.key !== incKey) return;
      e.preventDefault();
      const curPct = isRow ? viewState.splitPctRow : viewState.splitPctCol;
      const nextPct = clampPct(curPct + (e.key === incKey ? 4 : -4));
      if (isRow) viewState.splitPctRow = nextPct;
      else viewState.splitPctCol = nextPct;
      fsArticleEl.style.flex = `0 0 ${nextPct}%`;
      resizerEl.setAttribute('aria-valuenow', String(Math.round(nextPct)));
      saveFsPrefs({ splitPctRow: viewState.splitPctRow, splitPctCol: viewState.splitPctCol });
      scheduleEvidenceDraw();
    });
  }

  // Standard reading toolbar controls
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
    rerenderKeepScroll();
  });

  container.querySelector('#btn-font-inc')?.addEventListener('click', () => {
    store.setReadingPrefs({ fontSize: Math.min(22, fontSize + 1) });
    rerenderKeepScroll();
  });

  container.querySelectorAll('[data-lh]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setReadingPrefs({ lineHeight: Number(btn.getAttribute('data-lh')) });
      rerenderKeepScroll();
    });
  });

  container.querySelector('#btn-toggle-spotlight')?.addEventListener('click', () => {
    viewState.spotlightMode = !viewState.spotlightMode;
    if (viewState.spotlightMode && !viewState.spotlightPara) {
      viewState.spotlightPara = passage.paragraphs[0]?.id ?? null;
    }
    showToast(viewState.spotlightMode ? '已开启聚光精读 · 点击段落或按 ↑/↓ 逐段推进' : '已关闭聚光精读');
    rerenderKeepScroll();
  });

  container.querySelector('#btn-toggle-strategy')?.addEventListener('click', () => {
    viewState.showStrategy = !showStrategyNow;
    rerenderKeepScroll();
  });

  container.querySelector('#btn-toggle-bilingual')?.addEventListener('click', () => {
    viewState.showBilingual = !viewState.showBilingual;
    rerenderKeepScroll();
  });

  container.querySelector('#btn-toggle-sentences')?.addEventListener('click', () => {
    viewState.showSentences = !viewState.showSentences;
    rerenderKeepScroll();
  });

  // Click delegation on both article & quiz panes:
  // - Clicking an existing yellow/red <mark> (collapsed selection) removes that highlight
  // - Clicking a dashed .kw-highlight opens the word-collector popover
  // - In Spotlight mode, clicking any paragraph focuses it immediately
  const handleZoneClick = (e) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return; // Don't treat drag-selection release as a click

    const markEl = e.target.closest('mark.user-hl');
    if (markEl) {
      e.stopPropagation();
      removeClickedMark(markEl);
      return;
    }

    const kwEl = e.target.closest('.kw-highlight');
    if (kwEl) {
      const rawWord = kwEl.getAttribute('data-kw');
      const info = kwLookup.get(wordKey(rawWord)) || wordsLookup.get(wordKey(rawWord)) || { word: rawWord };
      const rect = kwEl.getBoundingClientRect();
      showSelectionPopover(rect.left + rect.width / 2, rect.top, {
        wordInfo: info,
        sourceTitle: passage.subtitle || passage.title,
        canHighlight: false
      });
      return;
    }

    if (viewState.spotlightMode) {
      const paraEl = e.target.closest('.reading-para[data-para-id]');
      if (paraEl) {
        const pid = Number(paraEl.getAttribute('data-para-id'));
        if (Number.isFinite(pid)) focusSpotlightPara(pid, false);
      }
    }
  };

  articlePane?.addEventListener('click', handleZoneClick);
  quizPane?.addEventListener('click', handleZoneClick);

  // Desktop mouseup floating mini-toolbar (highlighter + word collector)
  const handleMouseSelection = () => {
    const info = extractSelectionInZones(container);
    if (!info) return;
    lastValidSelection = info;
    const isSingleWord = /^[A-Za-z][A-Za-z'-]{1,28}$/.test(info.text);
    const matched = isSingleWord ? kwLookup.get(wordKey(info.text)) || wordsLookup.get(wordKey(info.text)) : null;
    const wordInfo = isSingleWord ? (matched ? { ...matched, word: info.text } : { word: info.text, phonetic: '', meaning: '' }) : null;
    showSelectionPopover(info.rect.left + info.rect.width / 2, info.rect.top, {
      wordInfo,
      sourceTitle: passage.subtitle || passage.title,
      canHighlight: true,
      onHighlight: (action) => applyHighlightAction(action, info)
    });
  };

  articlePane?.addEventListener('mouseup', () => window.setTimeout(handleMouseSelection, 12));
  quizPane?.addEventListener('mouseup', () => window.setTimeout(handleMouseSelection, 12));

  // On touch devices: in fullscreen mode, avoid popping a floating bar that fights iOS Copy/Look Up popup;
  // top toolbar buttons read `lastValidSelection` reliably via `selectionchange`.
  if (!viewState.fullscreen) {
    articlePane?.addEventListener('touchend', () => {
      window.setTimeout(() => {
        const info = extractSelectionInZones(container);
        if (!info) return;
        lastValidSelection = info;
        if (!/^[A-Za-z][A-Za-z'-]{1,28}$/.test(info.text)) return;
        const matched = kwLookup.get(wordKey(info.text)) || wordsLookup.get(wordKey(info.text));
        const wordInfo = matched ? { ...matched, word: info.text } : { word: info.text, phonetic: '', meaning: '' };
        showSelectionPopover(info.rect.left + info.rect.width / 2, info.rect.top, {
          wordInfo,
          sourceTitle: passage.subtitle || passage.title,
          canHighlight: false
        });
      }, 45);
    });
  }

  // Timer controls + #9a Exam Entry Ritual on fresh timed start
  container.querySelector('#btn-reading-timer')?.addEventListener('click', () => {
    const btn = container.querySelector('#btn-reading-timer');
    if (viewState.timerRunning) {
      stopTimer();
      if (btn) btn.textContent = '计时';
    } else if (viewState.timerSeconds === 0) {
      playExamEntryRitual({
        title: '静心入座 · 限时精读',
        subtitle: `${meta.short} 真题阅读 · 建议用时 ${passage.recommended_minutes || 10} 分钟`,
        onComplete: () => {
          startTimer();
          const curBtn = container.querySelector('#btn-reading-timer');
          if (curBtn) curBtn.textContent = '暂停';
        }
      });
    } else {
      startTimer();
      if (btn) btn.textContent = '暂停';
    }
  });

  container.querySelector('#btn-reading-timer-reset')?.addEventListener('click', () => {
    stopTimer();
    viewState.timerSeconds = 0;
    container.querySelectorAll('#reading-timer-val, #fs-timer-val').forEach((el) => {
      el.textContent = '00:00';
    });
    const btn = container.querySelector('#btn-reading-timer');
    if (btn) btn.textContent = '计时';
  });

  container.querySelectorAll('[data-q-num]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qNum = Number(btn.getAttribute('data-q-num'));
      const opt = btn.getAttribute('data-q-opt');
      if (!viewState.answers[passage.id]) viewState.answers[passage.id] = {};
      viewState.answers[passage.id][qNum] = opt;
      rerenderKeepScroll();
    });
  });

  container.querySelector('#btn-reading-submit')?.addEventListener('click', () => {
    stopTimer();
    const res = store.recordReadingAttempt(passage, viewState.answers[passage.id] || {});
    viewState.submitted[passage.id] = { correctCount: res.correctCount, total: res.total };
    const wrongNote = res.wrongList.length ? `，${res.wrongList.length} 道错题已自动收录至错题本` : '，全部答对！';
    showToast(`交卷完成：${res.correctCount}/${res.total}${wrongNote}`);
    rerenderKeepScroll();
  });

  container.querySelector('#btn-reading-retake')?.addEventListener('click', () => {
    delete viewState.submitted[passage.id];
    viewState.answers[passage.id] = {};
    viewState.evidencePara = null;
    viewState.evidenceLink = null;
    viewState.timerSeconds = 0;
    rerenderKeepScroll();
  });

  // Toggle terracotta Bezier evidence line from question explanation to exact evidence sentence/paragraph
  function toggleEvidenceLink(qNum, paraNum) {
    if (viewState.evidenceLink && viewState.evidenceLink.qNum === qNum) {
      viewState.evidenceLink = null;
      viewState.evidencePara = null;
      rerenderKeepScroll();
      return;
    }
    const qObj = passage.questions.find((x) => x.number === qNum);
    const quote = extractEvidenceQuote(qObj?.explanation || '');
    viewState.evidencePara = paraNum;
    viewState.evidenceLink = { qNum, paraId: paraNum, quote };
    if (viewState.spotlightMode) viewState.spotlightPara = paraNum;
    rerenderKeepScroll();

    window.requestAnimationFrame(() => {
      const target =
        container.querySelector(`.reading-para[data-para-id="${paraNum}"] .evidence-pin-span`) ||
        container.querySelector(`.reading-para[data-para-id="${paraNum}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // Redraw line continuously while smooth-scroll settles
      [60, 180, 320, 520].forEach((ms) => window.setTimeout(scheduleEvidenceDraw, ms));
    });
  }

  container.querySelectorAll('[data-locate-para]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const paraNum = Number(btn.getAttribute('data-locate-para'));
      const qNum = Number(btn.getAttribute('data-locate-q'));
      toggleEvidenceLink(qNum, paraNum);
    });
  });

  container.querySelectorAll('.quiz-explain[data-explain-para]').forEach((box) => {
    box.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      const paraNum = Number(box.getAttribute('data-explain-para'));
      const qNum = Number(box.getAttribute('data-explain-q'));
      if (paraNum && qNum) toggleEvidenceLink(qNum, paraNum);
    });
  });
}
