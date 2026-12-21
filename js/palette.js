/**
 * Global Command Palette (Cmd/Ctrl + K) — Linear / Raycast-inspired quick search & navigation.
 * Searches across active track's Core Words, Translation Sight Phrases, Reading Passages,
 * Original-Voice Listening Units, Writing/Translation Tasks, and Quick Track/Theme Actions.
 */

import { store } from './store.js';
import { escapeHtml, showToast, speakText } from './utils.js';

export function createCommandPalette({ getDatasets, navigate, switchTrack, openPoster, toggleTheme }) {
  const modal = document.getElementById('palette-modal');
  let activeIndex = 0;
  let results = [];
  let isOpen = false;

  function buildResults(rawQuery) {
    const q = String(rawQuery || '').trim().toLowerCase();
    const ds = getDatasets();
    const meta = store.trackMeta;
    const otherTrack = store.track === 'cet4' ? 'cet6' : 'cet4';
    const otherLabel = otherTrack === 'cet4' ? 'CET-4 四级专区' : 'CET-6 六级专区';

    const quickActions = [
      {
        kind: '快捷指令',
        title: `切换至 ${otherLabel}`,
        sub: '四级与六级题库、进度独立分区管理',
        keywords: `switch cet4 cet6 四级 六级 切换 ${otherLabel}`,
        run: () => switchTrack(otherTrack)
      },
      {
        kind: '快捷指令',
        title: '生成今日备考打卡海报',
        sub: `导出 ${meta.short} 3:4 高清 PNG 打卡图与战报文案`,
        keywords: 'poster checkin 海报 打卡 分享 战报',
        run: () => openPoster()
      },
      {
        kind: '快捷指令',
        title: `进入「翻译热词眼熟训练」(${(ds.translationPhrases || []).length} 词)`,
        sub: '闪卡速刷 + 看中选英速测 + 专题词表',
        keywords: 'translation drill 翻译 眼熟 热词 词组',
        run: () => navigate('writing', { mode: 'drill' })
      },
      {
        kind: '快捷指令',
        title: `进入「原版人声听力精听」(${(ds.listening || []).length} 篇)`,
        sub: '整套 A→B→C 连刷或单刷专项',
        keywords: 'listening 听力 原声 音频 mp3',
        run: () => navigate('listening')
      },
      {
        kind: '快捷指令',
        title: '循环切换界面主题（浅色 / 护眼纸张 / 深色）',
        sub: '护眼米黄纸张模式适合长时间精读',
        keywords: 'theme light paper dark 主题 浅色 纸张 深色 护眼',
        run: () => toggleTheme()
      }
    ];

    if (!q) {
      const sampleReadings = (ds.readings || []).slice(0, 3).map((r) => ({
        kind: '真题阅读',
        title: r.title,
        sub: `${r.year || ''} · ${r.topic || r.subtitle || ''}`,
        run: () => navigate('reading', { passageId: r.id })
      }));
      return [...quickActions, ...sampleReadings];
    }

    const out = [];

    for (const act of quickActions) {
      if (act.title.toLowerCase().includes(q) || act.keywords.toLowerCase().includes(q)) {
        out.push(act);
      }
    }

    // Core words
    for (const w of ds.words || []) {
      if (out.length >= 16) break;
      if (w.word.toLowerCase().includes(q) || (w.meaning || '').toLowerCase().includes(q)) {
        out.push({
          kind: `${meta.short} 词汇`,
          title: `${w.word}  ${w.phonetic || ''}`,
          sub: w.meaning || '',
          speak: w.word,
          run: () => {
            speakText(w.word, { accent: store.state.accent });
            navigate('vocabulary', { queue: 'all', mode: 'list', search: w.word });
          }
        });
      }
    }

    // Translation sight phrases
    for (const p of ds.translationPhrases || []) {
      if (out.length >= 20) break;
      if ((p.cn || '').toLowerCase().includes(q) || (p.en || '').toLowerCase().includes(q)) {
        out.push({
          kind: '翻译热词',
          title: `${p.cn} → ${p.en}`,
          sub: p.category || '',
          speak: p.en,
          run: () => {
            speakText(p.en, { accent: store.state.accent });
            navigate('writing', { mode: 'drill' });
          }
        });
      }
    }

    // Readings
    for (const r of ds.readings || []) {
      if (out.length >= 24) break;
      if (
        (r.title || '').toLowerCase().includes(q) ||
        (r.topic || '').toLowerCase().includes(q) ||
        (r.subtitle || '').toLowerCase().includes(q) ||
        (r.year || '').toLowerCase().includes(q)
      ) {
        out.push({
          kind: '真题阅读',
          title: r.title,
          sub: `${r.year || ''} · ${r.topic || r.subtitle || ''}`,
          run: () => navigate('reading', { passageId: r.id })
        });
      }
    }

    // Listenings
    for (const l of ds.listening || []) {
      if (out.length >= 28) break;
      if (
        (l.title || '').toLowerCase().includes(q) ||
        (l.topic || '').toLowerCase().includes(q) ||
        (l.exam_label || '').toLowerCase().includes(q) ||
        (l.section_name || '').toLowerCase().includes(q)
      ) {
        out.push({
          kind: '原声听力',
          title: `${l.exam_label || ''} · ${l.topic || l.title}`,
          sub: `${l.section_name || ''} · ${l.q_range || ''}`,
          run: () => navigate('listening', { unitId: l.id })
        });
      }
    }

    return out.slice(0, 14);
  }

  function renderList() {
    const listEl = modal?.querySelector('#palette-results');
    if (!listEl) return;
    if (!results.length) {
      listEl.innerHTML = `<div class="palette-empty">未找到匹配内容，试试搜索单词、翻译热词、年份（如 2025）或“四级 / 六级”</div>`;
      return;
    }
    listEl.innerHTML = results
      .map(
        (item, idx) => `
          <button type="button" class="palette-item ${idx === activeIndex ? 'is-active' : ''}" data-pal-idx="${idx}">
            <div class="palette-item-main">
              <div class="palette-item-title">${escapeHtml(item.title)}</div>
              ${item.sub ? `<div class="palette-item-sub">${escapeHtml(item.sub)}</div>` : ''}
            </div>
            <span class="badge">${escapeHtml(item.kind)}</span>
          </button>
        `
      )
      .join('');

    listEl.querySelectorAll('[data-pal-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-pal-idx'));
        execute(idx);
      });
    });
  }

  function execute(idx) {
    const item = results[idx];
    if (!item) return;
    close();
    try {
      item.run();
    } catch {
      showToast('跳转失败');
    }
  }

  function close() {
    if (!modal) return;
    isOpen = false;
    modal.hidden = true;
    modal.innerHTML = '';
  }

  function open() {
    if (!modal) return;
    isOpen = true;
    activeIndex = 0;
    results = buildResults('');
    const meta = store.trackMeta;

    modal.innerHTML = `
      <div class="modal-dialog palette-dialog" role="dialog" aria-modal="true" aria-label="全局快速检索">
        <div class="palette-input-row">
          <svg class="icon icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
          </svg>
          <input id="palette-input" class="palette-input" type="search" placeholder="搜索 ${meta.short} 词汇、翻译热词、阅读真题、听力或快捷指令…" autocomplete="off">
          <kbd class="kbd">ESC</kbd>
        </div>
        <div class="palette-results" id="palette-results"></div>
        <div class="palette-foot">
          <span><kbd class="kbd">↑</kbd><kbd class="kbd">↓</kbd> 选择</span>
          <span><kbd class="kbd">↵</kbd> 打开</span>
          <span>当前专区：<strong>${escapeHtml(meta.badge)}</strong></span>
        </div>
      </div>
    `;
    modal.hidden = false;
    renderList();

    const input = modal.querySelector('#palette-input');
    input?.focus();

    modal.onclick = (e) => {
      if (e.target === modal) close();
    };

    input?.addEventListener('input', (e) => {
      results = buildResults(e.target.value);
      activeIndex = 0;
      renderList();
    });

    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (results.length) {
          activeIndex = (activeIndex + 1) % results.length;
          renderList();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (results.length) {
          activeIndex = (activeIndex - 1 + results.length) % results.length;
          renderList();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        execute(activeIndex);
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      if (isOpen) close();
      else open();
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      close();
    }
  });

  return { open, close, isOpen: () => isOpen };
}
