/**
 * Module 1: Dual-Track Learning Overview Dashboard (CET-4 & CET-6)
 * Features:
 * - Side-by-side CET-4 / CET-6 Dual-Zone Portal cards with live per-track readiness
 * - Exam countdown with SVG readiness ring & custom target date
 * - One-click Shareable Study Check-in Poster (3:4 Xiaohongshu / Moments Canvas PNG)
 * - 12-Week (84-Day) Study Activity Heatmap (GitHub/Anki-style)
 * - Quick Review Entries, Daily Stats, and 5-Module Progress Bars
 */

import { store, TRACK_META } from '../store.js';
import { daysUntil, escapeHtml, showToast } from '../utils.js';
import { getChristmasGreeting } from '../christmas.js';
import { getSealRecord, getUnlockedSeals, openSealsModal, renderWaxSealSvg, SEALS_CATALOG } from '../seals.js?v=20261225studio8';

export function renderDashboard(container, ctx) {
  const { datasets, allTrackDatasets, navigate, switchTrack, openPoster } = ctx;
  const unlockedSeals = getUnlockedSeals();
  const meta = store.trackMeta;
  const trackId = store.track;
  const curState = store.current;
  const xmas = getChristmasGreeting();

  const words = datasets.words || [];
  const readings = datasets.readings || [];
  const phrases = datasets.translationPhrases || [];
  const listenings = datasets.listening || [];

  const summary = store.computeTrackSummary(trackId, datasets);
  const today = store.getTodayStats(trackId);
  const streak = store.getStreakDays(true);
  const remainingDays = daysUntil(store.state.examDate);

  const { dueWords, newWords } = store.getDueReviewQueue(words);
  const dueCount = dueWords.length;
  const notebookCount = store.getNotebookList(trackId).length;
  const mistakeCount = (curState.readingMistakes || []).length;
  const writingHistCount = (curState.writingHistory || []).length;

  const ringR = 34;
  const ringCircumference = 2 * Math.PI * ringR;
  const ringOffset = ringCircumference * (1 - summary.overallPct / 100);

  const countdownHeadline =
    remainingDays > 0
      ? `<span class="countdown-days">${remainingDays}</span><span class="countdown-unit">天</span>`
      : remainingDays === 0
        ? `<span class="countdown-days">就在今天</span>`
        : `<span class="countdown-days">已结束</span><span class="countdown-unit">可重设下次考期</span>`;

  // Compute both CET-4 & CET-6 cards for the Dual-Zone Portal
  const zoneSpecs = [
    {
      id: 'cet4',
      title: 'CET-4 四级全真专区',
      tagline: '2023–2025 四级真题 · 新闻/对话/短文原声 · 传统文化与民生热词',
      fallbackStats: '180 核心词 · 20 篇真题精读 · 140 翻译热词 · 24 篇原声听力'
    },
    {
      id: 'cet6',
      title: 'CET-6 六级全真专区',
      tagline: '2022–2024 六级真题 · 长对话/短文/讲座原声 · 当代中国热词',
      fallbackStats: '177 核心词 · 20 篇真题精读 · 140 翻译热词 · 21 篇原声听力'
    }
  ];

  // 12-week heatmap (84 days -> 12 columns of 7 rows)
  const heatDays = store.getHeatmapDays(84);
  const activeHeatDays = heatDays.filter((d) => d.level > 0).length;
  const totalActions84 = heatDays.reduce(
    (sum, d) => sum + (d.rec.words || 0) + (d.rec.phrases || 0) + (d.rec.readings || 0) + (d.rec.listenings || 0) + (d.rec.writings || 0),
    0
  );

  const DAILY_EPIGRAPHS = [
    { en: 'Quiet winter nights make the brightest breakthroughs.', cn: '安静的冬夜里，灯下每一页都在为春天蓄力。' },
    { en: 'Small daily improvements over time lead to quiet mastery.', cn: '每日微小的推进，终将沉淀为从容的掌控感。' },
    { en: 'Read slowly, listen deeply, and trust the compound curve.', cn: '慢读精思、专注精听，时间会给你复利回报。' },
    { en: 'Fluency is built one word and one passage at a time.', cn: '真正的流利，由每一个词与每一段精读砌成。' },
    { en: 'Calm consistency outlasts last-minute intensity.', cn: '松弛而笃定的坚持，胜过考前焦虑的冲刺。' }
  ];
  const epigraph =
    new Date().getMonth() === 11 && new Date().getDate() >= 21 && new Date().getDate() <= 26
      ? DAILY_EPIGRAPHS[0]
      : DAILY_EPIGRAPHS[new Date().getDate() % DAILY_EPIGRAPHS.length];

  const sightSubExample =
    trackId === 'cet4'
      ? `城市漫步 / 杂交水稻 / 四合院 / 农历 / 冰雪经济等 ${phrases.length} 词速刷`
      : `低空经济 / 银发经济 / 消除贫困 / 伟大复兴等 ${phrases.length} 词速刷`;

  const readingSubRange =
    trackId === 'cet4'
      ? `覆盖 2023.06–2025.12 最新全套真题 · 含逐段译文与长难句拆解`
      : `覆盖 2022.12–2024.06 全套真题 · 含逐段译文与长难句拆解`;

  container.innerHTML = `
    <div class="section-header">
      <div>
        <div class="xmas-eyebrow-pill" aria-label="圣诞冬日限定问候">
          <svg class="xmas-holly-icon" viewBox="0 0 20 14" fill="none" aria-hidden="true">
            <path d="M9.5 7 C6.5 3.2, 2.2 3.8, 1 6.8 C3.6 7.4, 5.2 9.4, 9.5 7 Z" fill="#2d5a47"/>
            <path d="M10.5 7 C13.5 3.2, 17.8 3.8, 19 6.8 C16.4 7.4, 14.8 9.4, 10.5 7 Z" fill="#396d57"/>
            <circle cx="10" cy="7.5" r="2.1" fill="#a63a30"/>
            <circle cx="8" cy="9.8" r="1.7" fill="#b84a3f"/>
            <circle cx="12" cy="9.8" r="1.7" fill="#9c3228"/>
          </svg>
          <span>${escapeHtml(xmas.pill)}</span>
          <span class="xmas-eyebrow-sep">·</span>
          <span class="xmas-eyebrow-sub">${escapeHtml(xmas.sub)}</span>
        </div>
        <h2 class="section-title">${escapeHtml(meta.short)} ${escapeHtml(meta.cn)}学习总览</h2>
        <p class="section-desc">当前专区收录 ${words.length} 个实证高频词 · ${readings.length} 篇历年真题精读 · ${phrases.length} 个翻译热词 · ${listenings.length} 篇原版考场人声听力。</p>
      </div>

      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" id="btn-open-poster">
          <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
          </svg>
          <span>生成今日打卡海报</span>
        </button>
      </div>
    </div>

    <!-- Dual-Zone Partition Portal (Instant CET-4 / CET-6 Switching) -->
    <section class="dual-zone-grid" aria-label="四六级双轨专区切换">
      ${zoneSpecs
        .map((z) => {
          const isCurrent = z.id === trackId;
          const zDs = allTrackDatasets?.[z.id];
          const zSum = zDs ? store.computeTrackSummary(z.id, zDs) : null;
          const statText = zDs
            ? `${zDs.words.length} 核心词 · ${zDs.readings.length} 篇阅读 · ${zDs.translationPhrases.length} 翻译热词 · ${zDs.listening.length} 篇原声听力`
            : z.fallbackStats;
          return `
            <button type="button" class="zone-card zone-card--${z.id} ${isCurrent ? 'is-active' : ''}" data-portal-track="${z.id}">
              <div class="zone-card-top">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span class="zone-code zone-code--${z.id}">${TRACK_META[z.id].code}</span>
                  <span class="zone-title">${escapeHtml(z.title)}</span>
                </div>
                <span class="badge ${isCurrent ? 'badge--accent' : ''}">${isCurrent ? '当前学习专区' : '一键切换 →'}</span>
              </div>
              <div class="zone-tagline">${escapeHtml(z.tagline)}</div>
              <div class="zone-foot">
                <span class="zone-stats">${escapeHtml(statText)}</span>
                ${
                  zSum
                    ? `<span class="tabular zone-pct">${zSum.overallPct}%</span>`
                    : ''
                }
              </div>
            </button>
          `;
        })
        .join('')}
    </section>

    <div class="dash-hero">
      <section class="card countdown-card" aria-label="${escapeHtml(meta.cn)}考试倒计时与综合进度">
        <svg class="xmas-card-ornament" viewBox="0 0 180 140" fill="none" aria-hidden="true">
          <g stroke="#e2c27f" stroke-width="1" stroke-linecap="round">
            <path d="M142 18 v52 M116 44 h52 M123.6 25.6 l36.8 36.8 M160.4 25.6 l-36.8 36.8"/>
            <path d="M142 26 l-5 -4 M142 26 l5 -4 M142 62 l-5 4 M142 62 l5 4 M124 44 l-4 -5 M124 44 l-4 5 M160 44 l4 -5 M160 44 l4 5"/>
          </g>
          <g stroke="#e2c27f" stroke-width="0.9" stroke-linecap="round" stroke-opacity="0.72">
            <path d="M88 92 C112 96, 138 112, 168 128"/>
            <path d="M108 98 l-6 12 M118 102 l-3 14 M128 106 l2 14 M140 112 l6 13 M152 119 l8 10"/>
            <path d="M114 99 l10 -8 M126 105 l12 -7 M140 112 l12 -5"/>
          </g>
          <g fill="#d86c60" fill-opacity="0.78">
            <circle cx="117" cy="99" r="3"/><circle cx="122" cy="103" r="2.6"/><circle cx="113" cy="104" r="2.4"/>
          </g>
          <g fill="#e2c27f" fill-opacity="0.75">
            <path d="M62 24 l1.6 4.4 4.4 1.6 -4.4 1.6 -1.6 4.4 -1.6 -4.4 -4.4 -1.6 4.4 -1.6z"/>
            <circle cx="96" cy="36" r="1.6"/><circle cx="164" cy="84" r="1.5"/>
          </g>
        </svg>
        <div class="countdown-top">
          <div>
            <div class="countdown-label">距目标 ${escapeHtml(meta.short)} ${escapeHtml(meta.cn)}考试</div>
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
              <span class="readiness-ring-pct">${summary.overallPct}%</span>
              <span class="readiness-ring-sub">备考进度</span>
            </div>
          </div>
        </div>

        <blockquote class="countdown-epigraph">
          <div class="countdown-epigraph-en">“${escapeHtml(epigraph.en)}”</div>
          <div class="countdown-epigraph-cn">${escapeHtml(epigraph.cn)}</div>
        </blockquote>

        <div class="countdown-meta">
          <span>目标日期：<strong>${escapeHtml(store.state.examDate)}</strong></span>
          <label style="display:inline-flex;align-items:center;gap:6px;">
            <span>自定义日期</span>
            <input type="date" id="dash-exam-date" class="date-inline-input" value="${escapeHtml(store.state.examDate)}">
          </label>
        </div>
      </section>

      <section class="card quick-actions-card" aria-label="快捷复习入口">
        <div class="countdown-label">今日高效复习入口</div>

        <button type="button" class="quick-entry" id="quick-go-srs">
          <div>
            <div class="quick-entry-title">今日待复习${escapeHtml(meta.cn)}词汇（艾宾浩斯队列）</div>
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
            <div class="quick-entry-title">${escapeHtml(meta.cn)}翻译热词「眼熟训练」</div>
            <div class="quick-entry-sub">${escapeHtml(sightSubExample)}</div>
          </div>
          <span class="badge badge--accent">${summary.familiarPhrases}/${summary.totalPhrases}</span>
        </button>

        <button type="button" class="quick-entry" id="quick-go-listening">
          <div>
            <div class="quick-entry-title">${listenings.length} 篇原版考场人声听力</div>
            <div class="quick-entry-sub">支持整套 A→B→C 连刷与单刷任意专项 · 点击任意句子跳播复读</div>
          </div>
          <span class="badge">${summary.completedListenings}/${summary.totalListenings}</span>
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
        <div class="stat-card-label">累计掌握${escapeHtml(meta.cn)}核心词</div>
        <div class="stat-card-value">${summary.masteredWords} <span style="font-size:15px;font-weight:500;color:var(--text-tertiary)">/ ${summary.totalWords}</span></div>
        <div class="stat-card-foot">另有 ${summary.familiarPhrases} 个翻译热词已眼熟</div>
      </article>

      <article class="card stat-card">
        <div class="stat-card-label">四六级连续打卡</div>
        <div class="stat-card-value">${streak} <span style="font-size:15px;font-weight:500;color:var(--text-tertiary)">天</span></div>
        <div class="stat-card-foot">${streak > 0 ? '保持节奏，每天 15 分钟即可稳固记忆曲线' : '完成任意一项练习即开启今日打卡'}</div>
      </article>

      <article class="card stat-card" style="cursor:pointer;" id="stat-go-notebook">
        <div class="stat-card-label">${escapeHtml(meta.short)} 生词与错题本</div>
        <div class="stat-card-value">${notebookCount} <span style="font-size:15px;font-weight:500;color:var(--text-tertiary)">生词</span></div>
        <div class="stat-card-foot">错题 ${mistakeCount} 题 · 写译 ${writingHistCount} 篇</div>
      </article>
    </section>

    <!-- 12-Week Study Activity Heatmap -->
    <section class="card heatmap-card" aria-label="近 12 周学习热力图">
      <div class="heatmap-head">
        <div>
          <h3 style="margin:0;font-family:var(--font-display);font-size:19px;font-weight:400;letter-spacing:-0.015em;">近 12 周学习热力图</h3>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-top:3px;">四级与六级每日学习足迹合并记录 · 累计活跃 <strong style="color:var(--text-primary);font-weight:500;">${activeHeatDays}</strong> 天 · 推进 <strong style="color:var(--text-primary);font-weight:500;">${totalActions84}</strong> 次练习</div>
        </div>
        <div class="heatmap-legend" aria-hidden="true">
          <span>少</span>
          <span class="hm-cell hm-l0"></span>
          <span class="hm-cell hm-l1"></span>
          <span class="hm-cell hm-l2"></span>
          <span class="hm-cell hm-l3"></span>
          <span class="hm-cell hm-l4"></span>
          <span>多</span>
        </div>
      </div>

      <div class="heatmap-scroll">
        <div class="heatmap-grid" role="img" aria-label="过去 84 天每日学习活跃热力图">
          ${heatDays
            .map((d) => {
              const tip = `${d.date}：词汇 ${d.rec.words || 0} · 眼熟 ${d.rec.phrases || 0} · 阅读 ${d.rec.readings || 0} · 听力 ${d.rec.listenings || 0} · 写译 ${d.rec.writings || 0}`;
              return `<span class="hm-cell hm-l${d.level}" title="${escapeHtml(tip)}"></span>`;
            })
            .join('')}
        </div>
      </div>
    </section>

    <!-- Embossed Wax Seal Achievement Shelf (#10) -->
    <section class="card seals-shelf" aria-label="压花火漆印章图鉴">
      <div class="seals-shelf-head">
        <div>
          <h3 style="margin:0;font-family:var(--font-display);font-size:19px;font-weight:400;letter-spacing:-0.015em;">压花火漆印章图鉴</h3>
          <div style="font-size:12.5px;color:var(--text-secondary);margin-top:3px;">已点亮 <strong style="color:var(--text-primary);font-weight:500;">${unlockedSeals.length} / ${SEALS_CATALOG.length}</strong> 枚荣誉印章 · 可自由压印在今日打卡海报右下角</div>
        </div>
        <button type="button" class="btn btn-sm" id="btn-open-seals">查看全部图鉴 →</button>
      </div>
      <div class="seals-strip">
        ${SEALS_CATALOG.map((seal) => {
          const unlocked = Boolean(getSealRecord(seal.id));
          return `
            <button type="button" class="seal-mini-tile ${unlocked ? 'is-unlocked' : 'is-locked'}" data-open-seals="1" title="${escapeHtml(unlocked ? `${seal.name}：${seal.desc}` : `未解锁 · ${seal.hint}`)}">
              ${renderWaxSealSvg(seal, { unlocked, size: 42 })}
              <span class="seal-mini-name">${escapeHtml(seal.name)}</span>
            </button>
          `;
        }).join('')}
      </div>
    </section>

    <div class="section-header" style="margin-top:10px;margin-bottom:14px;">
      <h3 style="margin:0;font-family:var(--font-display);font-size:21px;font-weight:400;letter-spacing:-0.015em;">${escapeHtml(meta.short)} 各题型完成率</h3>
    </div>

    <section class="module-progress-grid" aria-label="各题型进度">
      <article class="card module-prog-item" data-jump="vocabulary">
        <div class="module-prog-head">
          <span class="module-prog-title">${escapeHtml(meta.cn)}核心词汇（艾宾浩斯掌握率）</span>
          <span class="module-prog-meta">${summary.masteredWords} / ${summary.totalWords} · ${summary.vocabPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--success" style="width:${summary.vocabPct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="reading">
        <div class="module-prog-head">
          <span class="module-prog-title">真题阅读精读（${escapeHtml(readingSubRange.split(' · ')[0])}）</span>
          <span class="module-prog-meta">${summary.completedReadings} / ${summary.totalReadings} 篇 · ${summary.readingPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--accent" style="width:${summary.readingPct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="writing-drill">
        <div class="module-prog-head">
          <span class="module-prog-title">${escapeHtml(meta.cn)}翻译热词「眼熟训练」</span>
          <span class="module-prog-meta">${summary.familiarPhrases} / ${summary.totalPhrases} 词 · ${summary.phrasePct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--warning" style="width:${summary.phrasePct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="writing">
        <div class="module-prog-head">
          <span class="module-prog-title">写作与段落翻译实战</span>
          <span class="module-prog-meta">${summary.completedWt} / ${summary.totalWt} 题 · ${summary.wtPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${summary.wtPct}%"></div></div>
      </article>

      <article class="card module-prog-item" data-jump="listening" style="grid-column: 1 / -1;">
        <div class="module-prog-head">
          <span class="module-prog-title">${escapeHtml(meta.cn)}原版人声听力精听（整套连刷 + A/B/C 专项）</span>
          <span class="module-prog-meta">${summary.completedListenings} / ${summary.totalListenings} 篇 · ${summary.listeningPct}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill progress-fill--accent" style="width:${summary.listeningPct}%"></div></div>
      </article>
    </section>
  `;

  container.querySelectorAll('[data-portal-track]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const target = btn.getAttribute('data-portal-track');
      if (target !== trackId) switchTrack(target, 'dashboard', e);
    });
  });

  container.querySelector('#btn-open-poster')?.addEventListener('click', () => {
    if (openPoster) openPoster();
  });

  container.querySelector('#btn-open-seals')?.addEventListener('click', () => {
    openSealsModal();
  });
  container.querySelectorAll('[data-open-seals]').forEach((btn) => {
    btn.addEventListener('click', () => openSealsModal());
  });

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

  container.querySelector('#quick-go-listening')?.addEventListener('click', () => {
    navigate('listening');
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
