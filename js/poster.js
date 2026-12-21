/**
 * Shareable Study Check-in Poster Generator (1080x1440 Xiaohongshu / WeChat Moments 3:4 card).
 * Pure client-side HTML5 Canvas renderer with 3 minimalist editorial styles (Light / Paper / Dark),
 * live preview modal, 1-click PNG download, and 1-click study summary text copy.
 */

import { store } from './store.js';
import { copyToClipboard, daysUntil, getTodayKey, showToast } from './utils.js';

const QUOTES = [
  { en: 'Small daily improvements over time lead to stunning results.', cn: '每日微小的积累，终将汇聚成惊艳的结果。' },
  { en: 'Success is the sum of small efforts, repeated day in and day out.', cn: '成功是日复一日点滴努力的总和。' },
  { en: 'Fluency is built one word, one paragraph, and one listening clip at a time.', cn: '流利并非一蹴而就，而是由每一个词、每一段精读与每一篇精听砌成。' },
  { en: 'Discipline is choosing between what you want now and what you want most.', cn: '自律，是在此刻安逸与长远目标之间的坚定选择。' },
  { en: 'The secret of getting ahead is getting started — and showing up again tomorrow.', cn: '领先的秘诀是立刻开始，并在明天继续出现。' }
];

const POSTER_THEMES = {
  light: {
    label: '极简白纸',
    bg: '#FAFAFB',
    card: '#FFFFFF',
    subtle: '#F4F4F6',
    border: '#E4E4E7',
    ink: '#111113',
    sub: '#52525B',
    muted: '#8E8E98',
    accent4: '#059669',
    accent6: '#2563EB',
    heat: ['#EFEFF2', '#D1FAE5', '#6EE7B7', '#10B981', '#047857'],
    heat6: ['#EFEFF2', '#DBEAFE', '#93C5FD', '#3B82F6', '#1D4ED8']
  },
  paper: {
    label: '护眼纸张',
    bg: '#F4EFE4',
    card: '#FAF6ED',
    subtle: '#ECE5D5',
    border: '#DFD6C2',
    ink: '#29241D',
    sub: '#625849',
    muted: '#8D8270',
    accent4: '#047857',
    accent6: '#1D4ED8',
    heat: ['#E8E0CE', '#CBE8D8', '#7AD1AA', '#109468', '#046C4E'],
    heat6: ['#E8E0CE', '#D4E1F5', '#8EB4EE', '#2F6BD6', '#1E46A8']
  },
  dark: {
    label: '暗夜质感',
    bg: '#0E0E11',
    card: '#16161B',
    subtle: '#1F1F26',
    border: '#2A2A34',
    ink: '#F4F4F6',
    sub: '#A1A1AE',
    muted: '#71717E',
    accent4: '#34D399',
    accent6: '#60A5FA',
    heat: ['#22222A', '#0D3B2E', '#0F6248', '#10B981', '#34D399'],
    heat6: ['#22222A', '#17284A', '#1E40AF', '#3B82F6', '#60A5FA']
  }
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCheckinPoster(canvas, styleKey, datasets) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = 1080;
  const H = 1440;
  canvas.width = W;
  canvas.height = H;

  const t = POSTER_THEMES[styleKey] || POSTER_THEMES.light;
  const isCet4 = store.track === 'cet4';
  const meta = store.trackMeta;
  const accent = isCet4 ? t.accent4 : t.accent6;
  const heatPalette = isCet4 ? t.heat : t.heat6;

  const summary = store.computeTrackSummary(store.track, datasets);
  const today = store.getTodayStats();
  const todayTotal = (today.words || 0) + (today.phrases || 0) + (today.readings || 0) + (today.listenings || 0) + (today.writings || 0);
  const streak = Math.max(1, store.getStreakDays(true));
  const remain = Math.max(0, daysUntil(store.state.examDate));
  const dateStr = getTodayKey();
  const quoteIdx = new Date().getDate() % QUOTES.length;
  const quote = QUOTES[quoteIdx];

  // Background
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);

  // Outer editorial frame card
  roundRect(ctx, 56, 56, W - 112, H - 112, 36);
  ctx.fillStyle = t.card;
  ctx.fill();
  ctx.strokeStyle = t.border;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Top bar: Brand mark + date
  roundRect(ctx, 112, 116, 72, 72, 18);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = styleKey === 'dark' ? '#0B0B0D' : '#FFFFFF';
  ctx.font = '700 32px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(meta.code, 148, 154);

  ctx.textAlign = 'left';
  ctx.fillStyle = t.ink;
  ctx.font = '700 32px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`${meta.short} ${meta.cn}沉浸备考站`, 206, 138);

  ctx.fillStyle = t.muted;
  ctx.font = '500 22px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`DAILY STUDY CHECK-IN  ·  ${dateStr}`, 206, 174);

  // Accent pill on top right
  roundRect(ctx, W - 306, 126, 194, 48, 24);
  ctx.fillStyle = t.subtle;
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.font = '600 22px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`连续打卡 ${streak} 天`, W - 209, 151);

  // Hairline divider
  ctx.beginPath();
  ctx.moveTo(112, 226);
  ctx.lineTo(W - 112, 226);
  ctx.strokeStyle = t.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Hero Countdown & Readiness
  ctx.textAlign = 'left';
  ctx.fillStyle = t.sub;
  ctx.font = '500 26px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`距离目标 ${meta.short} 考试还有`, 112, 290);

  ctx.fillStyle = t.ink;
  ctx.font = '700 132px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(String(remain), 108, 398);
  const numW = ctx.measureText(String(remain)).width;
  ctx.fillStyle = t.muted;
  ctx.font = '600 36px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('DAYS', 124 + numW, 418);

  // Readiness progress ring on right
  const cx = W - 216;
  const cy = 365;
  const r = 82;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = t.subtle;
  ctx.lineWidth = 14;
  ctx.stroke();

  const pctAngle = (Math.max(2, summary.overallPct) / 100) * Math.PI * 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + pctAngle);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = t.ink;
  ctx.font = '700 40px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(`${summary.overallPct}%`, cx, cy - 6);
  ctx.fillStyle = t.muted;
  ctx.font = '500 20px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('综合备考度', cx, cy + 30);

  // 2x2 Metrics Grid
  const metrics = [
    { label: '今日学习推进', val: `${todayTotal}`, unit: '项', sub: `词汇 ${today.words || 0} · 翻译热词 ${today.phrases || 0}` },
    { label: '核心高频词掌握', val: `${summary.masteredWords}`, unit: `/ ${summary.totalWords}`, sub: `翻译热词眼熟 ${summary.familiarPhrases}/${summary.totalPhrases}` },
    { label: '历年真题精读', val: `${summary.completedReadings}`, unit: `/ ${summary.totalReadings} 篇`, sub: '含双语译文与长难句拆解' },
    { label: '原版真题听力', val: `${summary.completedListenings}`, unit: `/ ${summary.totalListenings} 篇`, sub: '整套连刷 + A/B/C 专项' }
  ];

  const cardW = (W - 224 - 24) / 2;
  const cardH = 176;
  metrics.forEach((m, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 112 + col * (cardW + 24);
    const y = 504 + row * (cardH + 24);

    roundRect(ctx, x, y, cardW, cardH, 24);
    ctx.fillStyle = t.subtle;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = t.sub;
    ctx.font = '500 23px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(m.label, x + 32, y + 46);

    ctx.fillStyle = t.ink;
    ctx.font = '700 54px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(m.val, x + 32, y + 102);
    const vw = ctx.measureText(m.val).width;

    ctx.fillStyle = t.muted;
    ctx.font = '500 24px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(m.unit, x + 44 + vw, y + 109);

    ctx.fillStyle = t.muted;
    ctx.font = '400 20px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(m.sub, x + 32, y + 146);
  });

  // 12-week mini heatmap strip (84 days -> 21 cols x 4 rows)
  const hmY = 918;
  ctx.textAlign = 'left';
  ctx.fillStyle = t.sub;
  ctx.font = '600 22px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('近 12 周学习足迹', 112, hmY);

  const heatDays = store.getHeatmapDays(84);
  const activeDays = heatDays.filter((d) => d.level > 0).length;
  ctx.textAlign = 'right';
  ctx.fillStyle = t.muted;
  ctx.font = '500 20px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`累计活跃 ${activeDays} 天`, W - 112, hmY);

  const cols = 21;
  const rows = 4;
  const gap = 10;
  const totalHmW = W - 224;
  const cell = Math.floor((totalHmW - gap * (cols - 1)) / cols);
  heatDays.forEach((d, idx) => {
    const c = Math.floor(idx / rows);
    const rr = idx % rows;
    const x = 112 + c * (cell + gap);
    const y = hmY + 26 + rr * (cell + gap);
    roundRect(ctx, x, y, cell, cell, 8);
    ctx.fillStyle = heatPalette[d.level] || heatPalette[0];
    ctx.fill();
  });

  // Daily Editorial Quote Card
  const qY = 1144;
  roundRect(ctx, 112, qY, W - 224, 152, 22);
  ctx.fillStyle = t.subtle;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.fillStyle = t.ink;
  ctx.font = 'italic 500 27px Georgia, "Newsreader", serif';
  const qLines = wrapText(ctx, `“${quote.en}”`, W - 292);
  qLines.slice(0, 2).forEach((ln, i) => {
    ctx.fillText(ln, 146, qY + 52 + i * 36);
  });

  ctx.fillStyle = t.sub;
  ctx.font = '400 21px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(quote.cn, 146, qY + 124);

  // Footer stamp
  ctx.textAlign = 'left';
  ctx.fillStyle = t.muted;
  ctx.font = '500 20px Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`目标考期 ${store.state.examDate}  ·  CET-4 / CET-6 一站式沉浸学习`, 112, H - 96);

  ctx.textAlign = 'right';
  ctx.fillStyle = accent;
  ctx.font = '600 20px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('KEEP GOING ↗', W - 112, H - 96);
}

export function openCheckinPosterModal(datasets) {
  const modal = document.getElementById('poster-modal');
  if (!modal) return;

  let styleKey = store.state.theme || 'light';
  const meta = store.trackMeta;

  modal.innerHTML = `
    <div class="modal-dialog poster-dialog" role="dialog" aria-modal="true" aria-label="生成今日备考打卡海报">
      <div class="modal-head">
        <div>
          <h3 style="margin:0;font-size:16px;font-weight:660;">生成今日备考打卡海报</h3>
          <div style="font-size:12px;color:var(--text-tertiary);">3:4 极简排版 · 适合发小红书 / 朋友圈留存进度</div>
        </div>
        <button type="button" class="btn btn-sm btn-subtle" id="btn-poster-close">关闭</button>
      </div>

      <div class="poster-style-row" role="group" aria-label="海报配色风格">
        ${Object.entries(POSTER_THEMES)
          .map(
            ([k, v]) =>
              `<button type="button" class="pill" data-poster-style="${k}" aria-pressed="${k === styleKey}">${v.label}</button>`
          )
          .join('')}
      </div>

      <div class="poster-preview-wrap">
        <canvas id="checkin-poster-canvas" class="poster-canvas"></canvas>
      </div>

      <div class="poster-actions">
        <button type="button" class="btn" id="btn-poster-copy-text">复制文字战报</button>
        <button type="button" class="btn btn-primary" id="btn-poster-download">下载高清 PNG 海报</button>
      </div>
    </div>
  `;

  modal.hidden = false;
  const canvas = modal.querySelector('#checkin-poster-canvas');
  drawCheckinPoster(canvas, styleKey, datasets);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  const close = () => {
    document.removeEventListener('keydown', onKeyDown);
    modal.onclick = null;
    modal.hidden = true;
    modal.innerHTML = '';
  };

  document.addEventListener('keydown', onKeyDown);
  modal.onclick = (e) => {
    if (e.target === modal) close();
  };
  modal.querySelector('#btn-poster-close')?.addEventListener('click', close);

  modal.querySelectorAll('[data-poster-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      styleKey = btn.getAttribute('data-poster-style');
      modal.querySelectorAll('[data-poster-style]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-poster-style') === styleKey));
      });
      drawCheckinPoster(canvas, styleKey, datasets);
    });
  });

  modal.querySelector('#btn-poster-download')?.addEventListener('click', () => {
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${meta.id}-checkin-${getTodayKey()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('已下载高清打卡海报 PNG');
    } catch {
      showToast('导出失败，请重试');
    }
  });

  modal.querySelector('#btn-poster-copy-text')?.addEventListener('click', async () => {
    const s = store.computeTrackSummary(store.track, datasets);
    const today = store.getTodayStats();
    const remain = Math.max(0, daysUntil(store.state.examDate));
    const streak = Math.max(1, store.getStreakDays(true));
    const txt = [
      `📚 ${meta.short} ${meta.cn}备考打卡 · ${getTodayKey()}`,
      `⏳ 距目标考试 ${remain} 天 ｜ 连续打卡第 ${streak} 天`,
      `✅ 今日学习：核心词 ${today.words || 0} · 翻译眼熟 ${today.phrases || 0} · 阅读 ${today.readings || 0} · 听力 ${today.listenings || 0}`,
      `📊 累计进度：核心词 ${s.masteredWords}/${s.totalWords} · 真题阅读 ${s.completedReadings}/${s.totalReadings} 篇 · 原版听力 ${s.completedListenings}/${s.totalListenings} 篇（综合 ${s.overallPct}%）`,
      `#${meta.short}备考 #大学英语${meta.cn} #学习打卡`
    ].join('\n');
    const ok = await copyToClipboard(txt);
    showToast(ok ? '已复制打卡战报，去分享吧！' : '复制失败');
  });
}
