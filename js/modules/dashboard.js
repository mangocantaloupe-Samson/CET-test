/**
 * Module 1: Learning Overview Dashboard
 * Exam countdown with SVG readiness ring, daily & cumulative statistics, streak tracking,
 * module completion bars (including 20 Readings & 140 Translation Sight-Drill phrases),
 * and quick review entries.
 */

import { store } from '../store.js';
import { daysUntil, escapeHtml, showToast } from '../utils.js';

export function renderDashboard(container, ctx) {
  const { datasets, navigate } = ctx;
  const words = datasets.words || [];
  const readings = datasets.readings || [];
  const wt = datasets.writingTranslation || { writing_tasks: [], translation_tasks: [] };
  const phrases = datasets.translationPhrases || [];
  const listenings = datasets.listening || [];

  const today = store.getTodayStats();
  const streak = store.getStreakDays();
  const remainingDays = daysUntil(store.state.examDate);

  const masteredCount = words.filter((w) => store.getWordSrs(w.word)?.level === 'mastered').length;
  const { dueWords, newWords } = store.getDueReviewQueue(words);
  const dueCount = dueWords.length;
  const notebookCount = store.getNotebookList().length;
  const mistakeCount = store.state.readingMistakes.length;

  const vocabPct = words.length ? Math.round((masteredCount / words.length) * 100) : 0;

  const completedReadings = readings.filter((r) => store.state.readingProgress[r.id]?.completed).length;
  const readingPct = readings.length ? Math.round((completedReadings / readings.length) * 100) : 0;

  const familiarPhrases = phrases.filter((p) => {
    const st = store.getTranslationPhraseStatus(p.id);
    return st === 'familiar' || st === 'fluent';
  }).length;
  const phrasePct = phrases.length ? Math.round((familiarPhrases / phrases.length) * 100) : 0;

  const allWtIds = [
    ...(wt.writing_tasks || []).map((t) => t.id),
    ...(wt.translation_tasks || []).map((t) => t.id)
  ];
  const practicedWtIds = new Set(store.state.writingHistory.map((h) => h.taskId));
  const completedWt = allWtIds.filter((id) => practicedWtIds.has(id)).length;
  const wtPct = allWtIds.length ? Math.round((completedWt / allWtIds.length) * 100) : 0;

  const completedListenings = listenings.filter((l) => store.state.listeningProgress[l.id]?.completed).length;
  const listeningPct = listenings.length ? Math.round((completedListenings / listenings.length) * 100) : 0;

  const overallPct = Math.round((vocabPct + readingPct + phrasePct + wtPct + listeningPct) / 5);
  const ringR = 34;
  const ringCircumference = 2 * Math.PI * ringR;
  const ringOffset = ringCircumference * (1 - overallPct / 100);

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
        <p class="section-desc">收录 ${words.length} 个实证高频词 · ${readings.length} 篇历年真题精读 · ${phrases.length} 个当代中国翻译热词 · ${listenings.length} 篇原版听力精听。</p>
      </div>
    </div>

    <div class="dash-hero">
      <section class="card countdown-card" aria-label="六级考试倒计时与综合进度">
        <div class="countdown-top">
          <div>
            <div class="countdown-label">距目标六级考试</div>
            <div class="countdown-number-row">${countdownHeadline}</div>
          </div>

          <div class="readiness-ring-wrap" title="五大模块综合完成度">
            <svg class="readiness-ring-svg" viewBox="0 0 82 82" aria-hidden="true">
              <circle class="readiness-ring-bg" cx="41" cy="41" r="${ringR}"></circle>
              <circle class="readiness-ring-fg" cx="41" cy="41" r="${ringR}"
                stroke-dasharray="${ringCircumference.toFixed(1)}"
                stroke-dashoffset="${ringOffset.toFixed(1)}"></circle>
            </svg>
            <div class="readiness-ring-label">
              <span class="readiness-ring-pct">${overallPct}%</span>
              <span class="readiness-ring-sub">备考进度</span>
            </div>
          </div>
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

        <button type="button" class="quick-entry" id="quick-go-sight-drill">
          <div>
            <div class="quick-entry-title">翻译热词「眼熟训练」</div>
            <div class="quick-entry-sub">低空经济 / 银发经济 / 消除贫困 / 伟大复兴等 ${phrases.length} 词速刷</div>
          </div>
          <span class="badge badge--accent">${familiarPhrases}/${phrases.length}</span>
        </button>

        <button type="button" class="quick-entry" id="quick-go-reading">
          <div>
            <div class="quick-entry-title">20 篇历年真题双栏精读</div>
            <div class="quick-entry-sub">覆盖 2022.12–2024.06 全套真题 · 含逐段译文与长难句拆解</div>
          </div>
          <span class="badge">${completedReadings}/${readings.length}</span>
        </button>
      </section>
    </div>

    <section class="stat-grid" aria-label="核心学习指标">
      <article class="card stat-card">
        <div class="stat-card-label">今日刷词与眼熟</div>
        <div class="stat-card-value">${(today.words || 0) + (today.phrases || 0)}</div>
        <div class="stat-card-foot">核心词 ${today.words || 0} · 翻译眼熟 ${today.phrases || 0} · 阅读 ${today.readings || 0}</div>
      </article>

      <article class="card stat-card">
        <div class="stat-card-label">累计掌握核心词</div>
        <div class="stat-card-value">${masteredCount} <span style="font-size:15px;font-weight:500;color:var(--text-tertiary)">/ ${words.length}</span></div>
        <div class="stat-card-foot">另有 ${familiarPhrases} 个翻译热词已眼熟</div>
      </article>

      <article class="card stat-card">
        <div class="stat-card-label">连续打卡天数</div>
        <div class="stat-card-value">${streak} <span style="font-size:15px;font-weight:500;color:var(--text-tertiary)">天</span></div>
        <div class="stat-card-foot">${streak > 0 ? '保持节奏，每天 15 分钟即可稳固记忆曲线' : '完成任意一项练习即开启今日打卡'}</div>
      </article>

      <article class="card stat-card" style="cursor:pointer;" id="stat-go-notebook">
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
          <span class="module-prog-title">真题阅读精读（20 篇全真题）</span>
          <span class="module-prog-meta">${completedReadings} / ${readings.length} 篇 · ${readingPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--accent" style="width:${readingPct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="writing-drill">
        <div class="module-prog-head">
          <span class="module-prog-title">翻译热词「眼熟训练」</span>
          <span class="module-prog-meta">${familiarPhrases} / ${phrases.length} 词 · ${phrasePct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--warning" style="width:${phrasePct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="writing">
        <div class="module-prog-head">
          <span class="module-prog-title">写作与段落翻译实战</span>
          <span class="module-prog-meta">${completedWt} / ${allWtIds.length} 题 · ${wtPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${wtPct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="listening" style="grid-column: 1 / -1;">
        <div class="module-prog-head">
          <span class="module-prog-title">原版人声听力精听（整套连刷 + A/B/C 专项）</span>
          <span class="module-prog-meta">${completedListenings} / ${listenings.length} 篇 · ${listeningPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--accent" style="width:${listeningPct}%"></div></div>
      </article>
    </section>
  `;

  container.querySelector('#dash-exam-date')?.addEventListener('change', (e) => {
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

  container.querySelector('#quick-go-sight-drill')?.addEventListener('click', () => {
    navigate('writing', { mode: 'drill' });
  });

  container.querySelector('#quick-go-reading')?.addEventListener('click', () => {
    navigate('reading');
  });

  container.querySelector('#stat-go-notebook')?.addEventListener('click', () => {
    navigate('notebook', { tab: 'vocab' });
  });

  container.querySelectorAll('[data-jump]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = el.getAttribute('data-jump');
      if (target === 'writing-drill') navigate('writing', { mode: 'drill' });
      else navigate(target);
    });
  });
}
