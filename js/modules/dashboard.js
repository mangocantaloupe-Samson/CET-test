/**
 * Module 1: Learning Overview Dashboard
 * Exam countdown, daily & cumulative statistics, streak tracking,
 * module completion bars, and quick review entries.
 */

import { store } from '../store.js';
import { daysUntil, escapeHtml, showToast } from '../utils.js';

export function renderDashboard(container, ctx) {
  const { datasets, navigate } = ctx;
  const words = datasets.words || [];
  const readings = datasets.readings || [];
  const wt = datasets.writingTranslation || { writing_tasks: [], translation_tasks: [] };
  const listenings = datasets.listening || [];

  const today = store.getTodayStats();
  const streak = store.getStreakDays();
  const remainingDays = daysUntil(store.state.examDate);

  const masteredCount = words.filter((w) => {
    const rec = store.getWordSrs(w.word);
    return rec && rec.level === 'mastered';
  }).length;

  const { dueWords, newWords } = store.getDueReviewQueue(words);
  const dueCount = dueWords.length;
  const notebookCount = store.getNotebookList().length;
  const mistakeCount = store.state.readingMistakes.length;

  const vocabPct = words.length ? Math.round((masteredCount / words.length) * 100) : 0;

  const completedReadings = readings.filter((r) => store.state.readingProgress[r.id]?.completed).length;
  const readingPct = readings.length ? Math.round((completedReadings / readings.length) * 100) : 0;

  const allWtIds = [
    ...(wt.writing_tasks || []).map((t) => t.id),
    ...(wt.translation_tasks || []).map((t) => t.id)
  ];
  const practicedWtIds = new Set(store.state.writingHistory.map((h) => h.taskId));
  const completedWt = allWtIds.filter((id) => practicedWtIds.has(id)).length;
  const wtPct = allWtIds.length ? Math.round((completedWt / allWtIds.length) * 100) : 0;

  const completedListenings = listenings.filter((l) => store.state.listeningProgress[l.id]?.completed).length;
  const listeningPct = listenings.length ? Math.round((completedListenings / listenings.length) * 100) : 0;

  const countdownHeadline =
    remainingDays > 0
      ? `<span class="countdown-days">${remainingDays}</span><span class="countdown-unit">天</span>`
      : remainingDays === 0
        ? `<span class="countdown-days">就在今天</span>`
        : `<span class="countdown-days">已结束</span><span class="countdown-unit">可重设下次考期</span>`;

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2 class="section-title">CET-6 学习总览</h2>
        <p class="section-desc">聚焦六级真题高频词、双栏精读、首句续写与听力精听，持续打卡稳步提分。</p>
      </div>
    </div>

    <div class="dash-hero">
      <section class="card countdown-card" aria-label="六级考试倒计时">
        <div class="countdown-top">
          <div>
            <div class="countdown-label">距目标六级考试</div>
            <div class="countdown-number-row">${countdownHeadline}</div>
          </div>
          <span class="badge badge--accent">CET-6 备考期</span>
        </div>

        <div class="countdown-meta">
          <span>目标日期：<strong>${escapeHtml(store.state.examDate)}</strong></span>
          <label style="display:inline-flex;align-items:center;gap:6px;">
            <span>自定义日期</span>
            <input type="date" id="dash-exam-date" class="date-inline-input" value="${escapeHtml(store.state.examDate)}">
          </label>
        </div>
      </section>

      <section class="card quick-actions-card" aria-label="快捷复习入口">
        <div class="countdown-label">快捷复习入口</div>

        <button type="button" class="quick-entry" id="quick-go-srs">
          <div>
            <div class="quick-entry-title">今日待复习词汇（艾宾浩斯队列）</div>
            <div class="quick-entry-sub">${
              dueCount > 0
                ? `${dueCount} 个到期词汇待巩固 · 另有 ${newWords.length} 个新词可学`
                : `今日到期词汇已清空 · ${newWords.length} 个核心新词待开启`
            }</div>
          </div>
          <span class="badge ${dueCount > 0 ? 'badge--warning' : 'badge--success'}">${dueCount > 0 ? `${dueCount} 待复习` : '开始新词'}</span>
        </button>

        <button type="button" class="quick-entry" id="quick-go-notebook">
          <div>
            <div class="quick-entry-title">生词本与阅读错题本</div>
            <div class="quick-entry-sub">生词本 ${notebookCount} 词 · 阅读错题 ${mistakeCount} 题 · 支持导出 Markdown</div>
          </div>
          <span class="badge">${notebookCount + mistakeCount}</span>
        </button>

        <button type="button" class="quick-entry" id="quick-go-reading">
          <div>
            <div class="quick-entry-title">真题阅读双栏精读</div>
            <div class="quick-entry-sub">内置 2023.12 实考原篇 · 支持划词收藏与长难句拆解</div>
          </div>
          <span class="badge badge--accent">${completedReadings} / ${readings.length}</span>
        </button>
      </section>
    </div>

    <section class="stat-grid" aria-label="核心学习指标">
      <article class="card stat-card">
        <div class="stat-card-label">今日已学词汇</div>
        <div class="stat-card-value">${today.words || 0}</div>
        <div class="stat-card-foot">今日阅读 ${today.readings || 0} · 写译 ${today.writings || 0} · 听力 ${today.listenings || 0}</div>
      </article>

      <article class="card stat-card">
        <div class="stat-card-label">累计掌握词汇</div>
        <div class="stat-card-value">${masteredCount} <span style="font-size:15px;font-weight:500;color:var(--text-tertiary)">/ ${words.length}</span></div>
        <div class="stat-card-foot">覆盖选词、阅读、听力与翻译高频词</div>
      </article>

      <article class="card stat-card">
        <div class="stat-card-label">连续打卡天数</div>
        <div class="stat-card-value">${streak} <span style="font-size:15px;font-weight:500;color:var(--text-tertiary)">天</span></div>
        <div class="stat-card-foot">${streak > 0 ? '保持节奏，每天 15 分钟即可维持记忆曲线' : '完成任意一项练习即开启今日打卡'}</div>
      </article>

      <article class="card stat-card">
        <div class="stat-card-label">生词与错题沉淀</div>
        <div class="stat-card-value">${notebookCount} <span style="font-size:15px;font-weight:500;color:var(--text-tertiary)">生词</span></div>
        <div class="stat-card-foot">阅读错题 ${mistakeCount} 题 · 写作记录 ${store.state.writingHistory.length} 篇</div>
      </article>
    </section>

    <div class="section-header" style="margin-top:8px;margin-bottom:12px;">
      <h3 style="margin:0;font-size:15.5px;font-weight:650;">各题型完成率</h3>
    </div>

    <section class="module-progress-grid" aria-label="各题型进度">
      <article class="card module-prog-item" data-jump="vocabulary">
        <div class="module-prog-head">
          <span class="module-prog-title">核心词汇（艾宾浩斯掌握率）</span>
          <span class="module-prog-meta">${masteredCount} / ${words.length} · ${vocabPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--success" style="width:${vocabPct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="reading">
        <div class="module-prog-head">
          <span class="module-prog-title">真题阅读精读</span>
          <span class="module-prog-meta">${completedReadings} / ${readings.length} 篇 · ${readingPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--accent" style="width:${readingPct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="writing">
        <div class="module-prog-head">
          <span class="module-prog-title">写作与段落翻译实战</span>
          <span class="module-prog-meta">${completedWt} / ${allWtIds.length} 题 · ${wtPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${wtPct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="listening">
        <div class="module-prog-head">
          <span class="module-prog-title">听力精听与盲听训练</span>
          <span class="module-prog-meta">${completedListenings} / ${listenings.length} 套 · ${listeningPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--accent" style="width:${listeningPct}%"></div></div>
      </article>
    </section>
  `;

  const dateInput = container.querySelector('#dash-exam-date');
  dateInput?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val) {
      store.setExamDate(val);
      showToast(`已更新目标考试日期：${val}`);
      renderDashboard(container, ctx);
    }
  });

  container.querySelector('#quick-go-srs')?.addEventListener('click', () => {
    navigate('vocabulary', { queue: 'review', mode: 'flashcard' });
  });

  container.querySelector('#quick-go-notebook')?.addEventListener('click', () => {
    navigate('notebook', { tab: 'vocab' });
  });

  container.querySelector('#quick-go-reading')?.addEventListener('click', () => {
    navigate('reading');
  });

  container.querySelectorAll('[data-jump]').forEach((el) => {
    el.addEventListener('click', () => {
      navigate(el.getAttribute('data-jump'));
    });
  });
}
