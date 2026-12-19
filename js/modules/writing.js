/**
 * Module 4: CET-6 Writing & Translation Practice Workbench
 * Features: Writing & Translation tabs, dual-column layout, 30-min mock exam countdown,
 * real-time English word & character counter, collapsible Template/Golden-Sentence/Upgrades drawer,
 * side-by-side comparison with model essay / official reference translation, and local history saving.
 */

import { store } from '../store.js';
import { copyToClipboard, countEnglishWords, escapeHtml, formatClock, showToast } from '../utils.js';

const viewState = {
  mode: 'writing', // 'writing' | 'translation'
  writingId: null,
  translationId: null,
  drawerTab: 'outline', // 'outline' | 'templates' | 'golden' | 'upgrades'
  drafts: {}, // { [taskId]: string }
  showCompare: false,
  showBasicRef: false,
  timerRemaining: 30 * 60,
  timerRunning: false
};

export function renderWriting(container, ctx) {
  const wt = ctx.datasets.writingTranslation || {};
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
    container.innerHTML = `<div class="empty-state"><h3>暂无写译真题数据</h3><p>请在 ./data/writing_translation.json 中配置题目。</p></div>`;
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

  const wordStatusBadge = isWriting
    ? wordsCount === 0
      ? '<span class="badge">建议 150–200 词</span>'
      : wordsCount < 150
        ? `<span class="badge badge--warning">还差 ${150 - wordsCount} 词达标</span>`
        : wordsCount <= 210
          ? '<span class="badge badge--success">字数达标</span>'
          : '<span class="badge badge--warning">字数偏长，注意精炼</span>'
    : '<span class="badge">六级段落翻译 · 建议 110–150 词</span>';

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2 class="section-title">翻译与写作实战工作台</h2>
        <p class="section-desc">直击 2022–2026 六级 100% 首句给定续写与时政科技段落翻译 · 内置去伪存真版高分模板抽屉</p>
      </div>

      <div class="segmented" role="group" aria-label="写作或翻译切换">
        <button type="button" class="segmented-btn" data-wt-mode="writing" aria-pressed="${isWriting}">六级写作 (${writingTasks.length})</button>
        <button type="button" class="segmented-btn" data-wt-mode="translation" aria-pressed="${!isWriting}">段落翻译 (${translationTasks.length})</button>
      </div>
    </div>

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
          <span class="badge badge--accent">${escapeHtml(task.source || '六级真题')}</span>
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

        <!-- Templates & High-Score Expressions Drawer -->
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
          placeholder="${isWriting ? '在此开始撰写你的六级作文（建议先点击左侧「一键插入首句」）…' : '在此输入你的英文译文，注意时态切换、无主句转被动与避免逗号流水句…'}"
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

    ${
      viewState.showCompare
        ? renderComparePanel(isWriting, task, draftText, wordsCount)
        : ''
    }
  `;

  if (viewState.timerRunning) startTimer();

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

  // Mode & Task switches
  container.querySelectorAll('[data-wt-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.mode = btn.getAttribute('data-wt-mode');
      viewState.showCompare = false;
      viewState.drawerTab = 'outline';
      renderWriting(container, ctx);
    });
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
      const text = btn.getAttribute('data-copy-snippet');
      await copyToClipboard(text);
      showToast('已复制到剪贴板');
    });
  });

  container.querySelectorAll('[data-insert-snippet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      insertIntoEditor(btn.getAttribute('data-insert-snippet'));
      showToast('已插入到写作区');
    });
  });

  // Timer
  container.querySelector('#btn-wt-timer-toggle')?.addEventListener('click', () => {
    if (viewState.timerRunning) stopTimer();
    else startTimer();
    const btn = container.querySelector('#btn-wt-timer-toggle');
    if (btn) btn.textContent = viewState.timerRunning ? '暂停' : '继续倒计时';
  });

  container.querySelector('#btn-wt-timer-reset')?.addEventListener('click', () => {
    stopTimer();
    viewState.timerRemaining = (task.time_minutes || 30) * 60;
    const el = container.querySelector('#wt-timer-val');
    if (el) el.textContent = formatClock(viewState.timerRemaining);
    const btn = container.querySelector('#btn-wt-timer-toggle');
    if (btn) btn.textContent = '开始 30m';
  });

  // Save to local history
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

  // Complete & Compare side-by-side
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
    return items
      .map((line) => `<div class="tpl-card" style="line-height:1.6;">${escapeHtml(line)}</div>`)
      .join('');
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
