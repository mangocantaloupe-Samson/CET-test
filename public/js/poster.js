/**
 * Shareable Study Check-in Poster Generator (1080x1440 Xiaohongshu / WeChat Moments 3:4 card).
 * Pure client-side HTML5 Canvas renderer with 3 minimalist editorial styles (Light / Paper / Dark),
 * live preview modal, 1-click PNG download, and 1-click study summary text copy.
 */

import { store } from './store.js';
import { copyToClipboard, daysUntil, escapeHtml, getTodayKey, showToast } from './utils.js';
import { drawWaxSealOnCanvas, getSelectedPosterSeal, getUnlockedSeals, setSelectedPosterSeal } from './seals.js?v=20261225studio8';

const QUOTES = [
  { en: 'Small daily improvements over time lead to stunning results.', cn: '每日微小的积累，终将汇聚成惊艳的结果。' },
  { en: 'Success is the sum of small efforts, repeated day in and day out.', cn: '成功是日复一日点滴努力的总和。' },
  { en: 'Fluency is built one word, one paragraph, and one listening clip at a time.', cn: '流利并非一蹴而就，而是由每一个词、每一段精读与每一篇精听砌成。' },
  { en: 'Discipline is choosing between what you want now and what you want most.', cn: '自律，是在此刻安逸与长远目标之间的坚定选择。' },
  { en: 'The secret of getting ahead is getting started — and showing up again tomorrow.', cn: '领先的秘诀是立刻开始，并在明天继续出现。' }
];

const POSTER_THEMES = {
  light: {
    label: '暖奶油纸',
    bg: '#F5F0E8',
    card: '#FAF9F5',
    subtle: '#EFE9DE',
    border: '#E6DFD8',
    ink: '#141413',
    sub: '#3D3D3A',
    muted: '#6C6A64',
    quoteBg: '#181715',
    quoteInk: '#FAF9F5',
    quoteSub: '#A09D96',
    accent4: '#398476',
    accent6: '#CC785C',
    heat: ['#E8E0D2', '#CBE5DE', '#92CEC1', '#5DB8A6', '#398476'],
    heat6: ['#E8E0D2', '#ECC7B8', '#DF9F87', '#CC785C', '#A9583E']
  },
  paper: {
    label: '古籍羊皮',
    bg: '#EAE1CF',
    card: '#F2EBDE',
    subtle: '#E6DCC9',
    border: '#DAD0BE',
    ink: '#1F1D19',
    sub: '#423C33',
    muted: '#685F52',
    quoteBg: '#201D19',
    quoteInk: '#F8F3E9',
    quoteSub: '#ADA496',
    accent4: '#327568',
    accent6: '#BE6B4F',
    heat: ['#DFD5C2', '#C2DDD5', '#87C2B6', '#4E9E8F', '#327568'],
    heat6: ['#DFD5C2', '#E4BDAE', '#D5937A', '#BE6B4F', '#9D5137']
  },
  dark: {
    label: '暖炭暗夜',
    bg: '#131210',
    card: '#181715',
    subtle: '#252320',
    border: '#2E2C28',
    ink: '#FAF9F5',
    sub: '#DAD6CE',
    muted: '#A09D96',
    quoteBg: '#11100E',
    quoteInk: '#FAF9F5',
    quoteSub: '#A09D96',
    accent4: '#5DB8A6',
    accent6: '#D48266',
    heat: ['#2B2925', '#233C37', '#2F6057', '#458E80', '#5DB8A6'],
    heat6: ['#2B2925', '#4C3329', '#7C4938', '#B06249', '#D48266']
  },
  xmas: {
    label: '圣诞暖冬',
    bg: '#10241D',
    card: '#163128',
    subtle: '#214438',
    border: '#C9A45C',
    ink: '#FAF6EE',
    sub: '#E2DCCF',
    muted: '#B5AEA0',
    quoteBg: '#0E1F19',
    quoteInk: '#FAF6EE',
    quoteSub: '#B8B1A2',
    accent4: '#DFBE78',
    accent6: '#DFBE78',
    heat: ['#214438', '#336150', '#578772', '#A6894C', '#DFBE78'],
    heat6: ['#214438', '#4F3530', '#8A3F36', '#B95446', '#DFBE78']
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

function drawCheckinPoster(canvas, styleKey, datasets, sealOverride = null) {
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

  const SERIF = 'Newsreader, "Cormorant Garamond", Georgia, "Songti SC", serif';
  const SANS = 'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';

  // Background
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);

  // Outer editorial folio frame
  roundRect(ctx, 56, 56, W - 112, H - 112, 24);
  ctx.fillStyle = t.card;
  ctx.fill();
  ctx.strokeStyle = t.border;
  ctx.lineWidth = styleKey === 'xmas' ? 1.8 : 2;
  ctx.stroke();

  // Optional delicate champagne-gold snowflake & holly accents on Christmas theme
  if (styleKey === 'xmas') {
    ctx.save();
    ctx.strokeStyle = 'rgba(223, 190, 120, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    const drawFlake = (cx, cy, r) => {
      for (let i = 0; i < 6; i += 1) {
        const a = (i * Math.PI) / 3;
        const dx = Math.cos(a) * r;
        const dy = Math.sin(a) * r;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + dx, cy + dy);
        ctx.stroke();
        const bx = cx + dx * 0.6;
        const by = cy + dy * 0.6;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(a + 0.85) * r * 0.28, by + Math.sin(a + 0.85) * r * 0.28);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(a - 0.85) * r * 0.28, by + Math.sin(a - 0.85) * r * 0.28);
        ctx.stroke();
      }
    };
    drawFlake(W - 142, 310, 44);
    drawFlake(136, 1272, 22);
    // Tiny warm holly berries in top-right corner
    ctx.fillStyle = 'rgba(216, 108, 96, 0.85)';
    [[W - 102, 92, 6], [W - 91, 101, 5], [W - 108, 104, 5]].forEach(([bx, by, br]) => {
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  // Top bar: Warm monogram mark + editorial serif brand
  roundRect(ctx, 112, 118, 68, 68, 14);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = styleKey === 'dark' || styleKey === 'xmas' ? '#141413' : '#FAF9F5';
  ctx.font = `500 30px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(meta.code, 146, 154);

  ctx.textAlign = 'left';
  ctx.fillStyle = t.ink;
  ctx.font = `500 33px ${SERIF}`;
  ctx.fillText(`${meta.short} ${meta.cn}沉浸备考站`, 202, 138);

  ctx.fillStyle = t.muted;
  ctx.font = `500 20px ${SANS}`;
  ctx.fillText(`DAILY STUDY FOLIO  ·  ${dateStr}`, 202, 174);

  // Accent pill on top right
  roundRect(ctx, W - 308, 128, 196, 46, 23);
  ctx.fillStyle = t.subtle;
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.font = `500 22px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText(`连续打卡 ${streak} 天`, W - 210, 152);

  // Hairline divider
  ctx.beginPath();
  ctx.moveTo(112, 228);
  ctx.lineTo(W - 112, 228);
  ctx.strokeStyle = t.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Hero Countdown & Readiness (Weight-400 Literary Serif Numerals)
  ctx.textAlign = 'left';
  ctx.fillStyle = t.muted;
  ctx.font = `500 24px ${SANS}`;
  ctx.fillText(`距离目标 ${meta.short} ${meta.cn}考试还有`, 112, 288);

  ctx.fillStyle = t.ink;
  ctx.font = `400 144px ${SERIF}`;
  ctx.fillText(String(remain), 108, 400);
  const numW = ctx.measureText(String(remain)).width;
  ctx.fillStyle = t.muted;
  ctx.font = `400 38px ${SERIF}`;
  ctx.fillText('days', 128 + numW, 422);

  // Readiness progress ring on right
  const cx = W - 216;
  const cy = 368;
  const r = 82;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = t.subtle;
  ctx.lineWidth = 12;
  ctx.stroke();

  const pctAngle = (Math.max(2, summary.overallPct) / 100) * Math.PI * 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + pctAngle);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = t.ink;
  ctx.font = `400 44px ${SERIF}`;
  ctx.fillText(`${summary.overallPct}%`, cx, cy - 6);
  ctx.fillStyle = t.muted;
  ctx.font = `500 19px ${SANS}`;
  ctx.fillText('综合备考度', cx, cy + 32);

  // 2x2 Warm Cream Metrics Grid
  const metrics = [
    { label: '今日学习推进', val: `${todayTotal}`, unit: '项', sub: `词汇 ${today.words || 0} · 翻译热词 ${today.phrases || 0}` },
    { label: '核心高频词掌握', val: `${summary.masteredWords}`, unit: `/ ${summary.totalWords}`, sub: `翻译热词眼熟 ${summary.familiarPhrases}/${summary.totalPhrases}` },
    { label: '历年真题精读', val: `${summary.completedReadings}`, unit: `/ ${summary.totalReadings} 篇`, sub: '含逐段双语译文与长难句拆解' },
    { label: '原版真题听力', val: `${summary.completedListenings}`, unit: `/ ${summary.totalListenings} 篇`, sub: '整套 A→B→C 连刷 + 专项精听' }
  ];

  const cardW = (W - 224 - 24) / 2;
  const cardH = 176;
  metrics.forEach((m, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 112 + col * (cardW + 24);
    const y = 504 + row * (cardH + 24);

    roundRect(ctx, x, y, cardW, cardH, 18);
    ctx.fillStyle = t.subtle;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = t.muted;
    ctx.font = `500 22px ${SANS}`;
    ctx.fillText(m.label, x + 32, y + 46);

    ctx.fillStyle = t.ink;
    ctx.font = `400 58px ${SERIF}`;
    ctx.fillText(m.val, x + 32, y + 104);
    const vw = ctx.measureText(m.val).width;

    ctx.fillStyle = t.muted;
    ctx.font = `400 24px ${SANS}`;
    ctx.fillText(m.unit, x + 44 + vw, y + 112);

    ctx.fillStyle = t.sub;
    ctx.font = `400 19px ${SANS}`;
    ctx.fillText(m.sub, x + 32, y + 148);
  });

  // 12-week mini heatmap strip (84 days -> 21 cols x 4 rows)
  const hmY = 918;
  ctx.textAlign = 'left';
  ctx.fillStyle = t.sub;
  ctx.font = `500 22px ${SANS}`;
  ctx.fillText('近 12 周学习足迹', 112, hmY);

  const heatDays = store.getHeatmapDays(84);
  const activeDays = heatDays.filter((d) => d.level > 0).length;
  ctx.textAlign = 'right';
  ctx.fillStyle = t.muted;
  ctx.font = `500 20px ${SANS}`;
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
    roundRect(ctx, x, y, cell, cell, 6);
    ctx.fillStyle = heatPalette[d.level] || heatPalette[0];
    ctx.fill();
  });

  // Signature Claude Warm-Dark Editorial Quote Block
  const qY = 1140;
  roundRect(ctx, 112, qY, W - 224, 156, 18);
  ctx.fillStyle = t.quoteBg;
  ctx.fill();

  const sealToStamp = sealOverride === false ? null : sealOverride || getSelectedPosterSeal();
  const quoteMaxW = sealToStamp ? W - 404 : W - 296;

  ctx.textAlign = 'left';
  ctx.fillStyle = t.quoteInk;
  ctx.font = `italic 400 28px ${SERIF}`;
  const qLines = wrapText(ctx, `“${quote.en}”`, quoteMaxW);
  qLines.slice(0, 2).forEach((ln, i) => {
    ctx.fillText(ln, 148, qY + 54 + i * 36);
  });

  ctx.fillStyle = t.quoteSub;
  ctx.font = `400 20px ${SANS}`;
  ctx.fillText(quote.cn, 148, qY + 126);

  // Embossed Wax Seal Stamp on bottom-right corner of quote block (#10)
  if (sealToStamp) {
    drawWaxSealOnCanvas(ctx, W - 188, qY + 96, 62, sealToStamp);
  }

  // Footer stamp
  ctx.textAlign = 'left';
  ctx.fillStyle = t.muted;
  ctx.font = `500 20px ${SANS}`;
  ctx.fillText(`目标考期 ${store.state.examDate}  ·  CET-4 / CET-6 一站式沉浸学习`, 112, H - 96);

  ctx.textAlign = 'right';
  ctx.fillStyle = accent;
  ctx.font = `500 20px ${SANS}`;
  ctx.fillText(styleKey === 'xmas' ? 'MERRY CHRISTMAS ✦' : 'KEEP GOING ↗', W - 112, H - 96);
}

export function openCheckinPosterModal(datasets) {
  const modal = document.getElementById('poster-modal');
  if (!modal) return;

  const now = new Date();
  const isXmasWeek = now.getMonth() === 11 && now.getDate() >= 20 && now.getDate() <= 26;
  let styleKey = isXmasWeek ? 'xmas' : store.state.theme || 'light';
  const meta = store.trackMeta;
  const unlockedSeals = getUnlockedSeals();
  let activeSeal = getSelectedPosterSeal();

  const sealRowHtml = unlockedSeals.length
    ? `<div class="poster-seal-row" role="group" aria-label="选择海报火漆印章">
         <span class="poster-seal-label">火漆印章</span>
         ${unlockedSeals
           .map(
             (s) =>
               `<button type="button" class="pill" data-poster-seal="${escapeHtml(s.id)}" aria-pressed="${Boolean(activeSeal && activeSeal.id === s.id)}">${escapeHtml(s.name)}</button>`
           )
           .join('')}
         <button type="button" class="pill" data-poster-seal="none" aria-pressed="${!activeSeal}">不盖章</button>
       </div>`
    : '';

  modal.innerHTML = `
    <div class="modal-dialog poster-dialog" role="dialog" aria-modal="true" aria-label="生成今日备考打卡海报">
      <div class="modal-head">
        <div>
          <h3 style="margin:0;font-size:16px;font-weight:660;">生成今日备考打卡海报</h3>
          <div style="font-size:12px;color:var(--text-tertiary);">3:4 极简排版 · 含压花火漆印章 · 适合发小红书 / 朋友圈</div>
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

      ${sealRowHtml}

      <div class="poster-preview-wrap has-sheen">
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
  drawCheckinPoster(canvas, styleKey, datasets, activeSeal || false);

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
      drawCheckinPoster(canvas, styleKey, datasets, activeSeal || false);
    });
  });

  modal.querySelectorAll('[data-poster-seal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.getAttribute('data-poster-seal');
      if (sid === 'none') {
        activeSeal = null;
      } else {
        activeSeal = unlockedSeals.find((s) => s.id === sid) || null;
        if (activeSeal) setSelectedPosterSeal(activeSeal.id);
      }
      modal.querySelectorAll('[data-poster-seal]').forEach((b) => {
        const cur = b.getAttribute('data-poster-seal');
        b.setAttribute('aria-pressed', String(activeSeal ? cur === activeSeal.id : cur === 'none'));
      });
      drawCheckinPoster(canvas, styleKey, datasets, activeSeal || false);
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
      activeSeal ? `🕯️ 压花火漆印章：「${activeSeal.name}」` : '',
      `#${meta.short}备考 #大学英语${meta.cn} #学习打卡`
    ]
      .filter(Boolean)
      .join('\n');
    const ok = await copyToClipboard(txt);
    showToast(ok ? '已复制打卡战报，去分享吧！' : '复制失败');
  });
}
