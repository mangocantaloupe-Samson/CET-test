/**
 * Module 6: Personal Notebook, Reading Mistakes, Writing History & Settings Center
 * Includes Markdown notes export, full JSON backup export & import restore (PC <-> iPad sync),
 * exam date / theme / accent / Pomodoro customization, and granular data reset.
 */

import { store } from '../store.js';
import {
  downloadTextFile,
  escapeHtml,
  formatDateTime,
  getTodayKey,
  showToast,
  speakText,
  wordKey
} from '../utils.js';

const viewState = {
  tab: 'vocab' // 'vocab' | 'mistakes' | 'writing' | 'settings'
};

export function renderNotebook(container, ctx, params = {}) {
  if (params.tab) viewState.tab = params.tab;

  const wordsLookup = new Map((ctx.datasets.words || []).map((w) => [wordKey(w.word), w]));
  const nbList = store.getNotebookList();
  const mistakes = store.state.readingMistakes || [];
  const history = store.state.writingHistory || [];

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2 class="section-title">生词本、错题本与设置中心</h2>
        <p class="section-desc">集中复盘个人沉淀，支持导出 Markdown 笔记与 JSON 全量同步备份（电脑 / iPad 跨端迁移）</p>
      </div>

      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm" id="btn-export-md">导出 Markdown 笔记</button>
        <button type="button" class="btn btn-sm btn-primary" id="btn-export-json-top">导出 JSON 备份</button>
      </div>
    </div>

    <div class="selector-strip" role="group" aria-label="生词本与设置子导航">
      <button type="button" class="pill" data-nb-tab="vocab" aria-pressed="${viewState.tab === 'vocab'}">
        <span>个人生词本</span><span class="pill-count">${nbList.length}</span>
      </button>
      <button type="button" class="pill" data-nb-tab="mistakes" aria-pressed="${viewState.tab === 'mistakes'}">
        <span>阅读错题本</span><span class="pill-count">${mistakes.length}</span>
      </button>
      <button type="button" class="pill" data-nb-tab="writing" aria-pressed="${viewState.tab === 'writing'}">
        <span>写译历史记录</span><span class="pill-count">${history.length}</span>
      </button>
      <button type="button" class="pill" data-nb-tab="settings" aria-pressed="${viewState.tab === 'settings'}">
        <span>偏好与数据同步</span>
      </button>
    </div>

    <div id="nb-tab-stage"></div>
  `;

  const stage = container.querySelector('#nb-tab-stage');

  if (viewState.tab === 'vocab') {
    renderVocabTab(stage, nbList, wordsLookup, container, ctx);
  } else if (viewState.tab === 'mistakes') {
    renderMistakesTab(stage, mistakes, container, ctx);
  } else if (viewState.tab === 'writing') {
    renderWritingHistoryTab(stage, history, container, ctx);
  } else {
    renderSettingsTab(stage, container, ctx);
  }

  container.querySelectorAll('[data-nb-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.tab = btn.getAttribute('data-nb-tab');
      renderNotebook(container, ctx);
    });
  });

  container.querySelector('#btn-export-md')?.addEventListener('click', () => {
    const md = store.exportMarkdownNotes(wordsLookup);
    downloadTextFile(`cet6-study-notes-${getTodayKey()}.md`, md, 'text/markdown;charset=utf-8');
    showToast('已导出 Markdown 复习笔记');
  });

  container.querySelector('#btn-export-json-top')?.addEventListener('click', () => {
    const json = store.exportBackupJson();
    downloadTextFile(`cet6-backup-${getTodayKey()}.json`, json, 'application/json;charset=utf-8');
    showToast('已导出 JSON 全量学习数据备份');
  });
}

function renderVocabTab(stage, nbList, wordsLookup, container, ctx) {
  if (!nbList.length) {
    stage.innerHTML = `
      <div class="empty-state">
        <h3>个人生词本还是空的</h3>
        <p>在「核心词汇」点击生词本，或在「真题阅读」中划词选中任意单词，即可一键收录到这里集中复习。</p>
        <button type="button" class="btn btn-primary" id="btn-nb-go-vocab">前往核心词汇</button>
      </div>
    `;
    stage.querySelector('#btn-nb-go-vocab')?.addEventListener('click', () => ctx.navigate('vocabulary'));
    return;
  }

  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <span style="font-size:13px;color:var(--text-secondary);">共收录 ${nbList.length} 个生词</span>
      <button type="button" class="btn btn-sm btn-danger-soft" id="btn-clear-nb-vocab">清空生词本</button>
    </div>
    <div class="notebook-list">
      ${nbList
        .map((item) => {
          const ref = wordsLookup.get(wordKey(item.word));
          const phonetic = item.phonetic || ref?.phonetic || '';
          const meaning = item.meaning || ref?.meaning || '（阅读划词收录，可结合语境记忆）';
          return `
            <article class="card nb-item">
              <div style="min-width:0;flex:1;">
                <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;">
                  <strong style="font-size:17px;letter-spacing:-0.02em;">${escapeHtml(item.word)}</strong>
                  ${phonetic ? `<span style="font-family:var(--font-phonetic);font-size:13px;color:var(--text-tertiary);">${escapeHtml(phonetic)}</span>` : ''}
                  <span class="badge">${escapeHtml(item.source || item.tag || '生词本')}</span>
                </div>
                <div style="margin-top:5px;font-size:14px;color:var(--text-secondary);">${escapeHtml(meaning)}</div>
                ${
                  ref?.example_en
                    ? `<div style="margin-top:6px;font-family:var(--font-serif);font-size:13.5px;color:var(--text-tertiary);">${escapeHtml(ref.example_en)}</div>`
                    : ''
                }
              </div>

              <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                <button type="button" class="btn btn-sm" data-nb-speak="${escapeHtml(item.word)}">朗读</button>
                <button type="button" class="btn btn-sm btn-subtle" data-nb-remove="${escapeHtml(item.word)}">移除</button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  stage.querySelector('#btn-clear-nb-vocab')?.addEventListener('click', () => {
    if (!window.confirm('确定清空个人生词本中的全部单词吗？')) return;
    store.clearSection('notebook');
    showToast('已清空生词本');
    renderNotebook(container, ctx);
  });

  stage.querySelectorAll('[data-nb-speak]').forEach((btn) => {
    btn.addEventListener('click', () => {
      speakText(btn.getAttribute('data-nb-speak'), { accent: store.state.accent });
    });
  });

  stage.querySelectorAll('[data-nb-remove]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const w = btn.getAttribute('data-nb-remove');
      store.removeFromNotebook(w);
      showToast(`已移除「${w}」`);
      renderNotebook(container, ctx);
    });
  });
}

function renderMistakesTab(stage, mistakes, container, ctx) {
  if (!mistakes.length) {
    stage.innerHTML = `
      <div class="empty-state">
        <h3>阅读错题本暂无记录</h3>
        <p>在「真题阅读」提交作答后，答错的题目会自动整理到这里；再次重做答对时会自动移出。</p>
        <button type="button" class="btn btn-primary" id="btn-nb-go-reading">前往真题阅读</button>
      </div>
    `;
    stage.querySelector('#btn-nb-go-reading')?.addEventListener('click', () => ctx.navigate('reading'));
    return;
  }

  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <span style="font-size:13px;color:var(--text-secondary);">共收录 ${mistakes.length} 道阅读错题</span>
      <button type="button" class="btn btn-sm btn-danger-soft" id="btn-clear-mistakes">清空错题本</button>
    </div>
    <div class="notebook-list">
      ${mistakes
        .map(
          (m) => `
            <article class="card nb-item">
              <div style="min-width:0;flex:1;">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
                  <span class="badge badge--danger">Q${m.number} · 错选 ${escapeHtml(m.yourAnswer)} / 正解 ${escapeHtml(m.correctAnswer)}</span>
                  <span class="badge">${escapeHtml(m.passageTitle)}</span>
                </div>
                <div style="font-weight:600;font-size:14px;margin-bottom:6px;">${escapeHtml(m.stem)}</div>
                ${m.explanation ? `<div style="font-size:13px;color:var(--text-secondary);line-height:1.6;">${escapeHtml(m.explanation)}</div>` : ''}
              </div>
              <div style="display:flex;flex-direction:column;gap:6px;flex-shrink:0;">
                <button type="button" class="btn btn-sm" data-goto-passage="${escapeHtml(m.passageId)}">重做此篇</button>
                <button type="button" class="btn btn-sm btn-subtle" data-remove-mistake="${escapeHtml(m.key)}">已掌握移除</button>
              </div>
            </article>
          `
        )
        .join('')}
    </div>
  `;

  stage.querySelector('#btn-clear-mistakes')?.addEventListener('click', () => {
    if (!window.confirm('确定清空全部阅读错题记录吗？')) return;
    store.clearSection('mistakes');
    showToast('已清空阅读错题本');
    renderNotebook(container, ctx);
  });

  stage.querySelectorAll('[data-goto-passage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.navigate('reading', { passageId: btn.getAttribute('data-goto-passage') });
    });
  });

  stage.querySelectorAll('[data-remove-mistake]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.removeReadingMistake(btn.getAttribute('data-remove-mistake'));
      showToast('已将该错题标记为已消化');
      renderNotebook(container, ctx);
    });
  });
}

function renderWritingHistoryTab(stage, history, container, ctx) {
  if (!history.length) {
    stage.innerHTML = `
      <div class="empty-state">
        <h3>暂无写作与翻译作答历史</h3>
        <p>在「写作与翻译」工作台保存或点击「完成并对比」后，你的作答与参考范文会自动存档于此。</p>
        <button type="button" class="btn btn-primary" id="btn-nb-go-writing">前往写译工作台</button>
      </div>
    `;
    stage.querySelector('#btn-nb-go-writing')?.addEventListener('click', () => ctx.navigate('writing'));
    return;
  }

  stage.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
      <span style="font-size:13px;color:var(--text-secondary);">共存档 ${history.length} 篇作答记录</span>
      <button type="button" class="btn btn-sm btn-danger-soft" id="btn-clear-writing-hist">清空写译历史</button>
    </div>
    <div class="notebook-list">
      ${history
        .map(
          (h) => `
            <article class="card" style="padding:16px 18px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span class="badge badge--accent">${h.type === 'writing' ? '六级写作' : '段落翻译'}</span>
                  <strong>${escapeHtml(h.title)}</strong>
                  <span class="badge">${h.wordCount || 0} 词</span>
                </div>
                <div style="display:flex;align-items:center;gap:8px;">
                  <span style="font-size:12px;color:var(--text-tertiary);">${escapeHtml(formatDateTime(h.savedAt))}</span>
                  <button type="button" class="btn btn-sm btn-subtle" data-del-writing="${escapeHtml(h.id)}">删除</button>
                </div>
              </div>
              <div style="font-family:var(--font-serif);font-size:14.5px;line-height:1.7;white-space:pre-wrap;color:var(--text-primary);">${escapeHtml(h.content)}</div>
              ${
                h.reference
                  ? `<details style="margin-top:10px;font-size:13px;color:var(--text-secondary);">
                      <summary style="cursor:pointer;font-weight:550;color:var(--text-primary);">展开参考范文 / 译文对照</summary>
                      <div style="margin-top:8px;font-family:var(--font-serif);white-space:pre-wrap;line-height:1.68;">${escapeHtml(h.reference)}</div>
                    </details>`
                  : ''
              }
            </article>
          `
        )
        .join('')}
    </div>
  `;

  stage.querySelector('#btn-clear-writing-hist')?.addEventListener('click', () => {
    if (!window.confirm('确定清空全部写作与翻译历史记录吗？')) return;
    store.clearSection('writing');
    showToast('已清空写译历史记录');
    renderNotebook(container, ctx);
  });

  stage.querySelectorAll('[data-del-writing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteWritingSubmission(btn.getAttribute('data-del-writing'));
      showToast('已删除该条作答记录');
      renderNotebook(container, ctx);
    });
  });
}

function renderSettingsTab(stage, container, ctx) {
  const { theme, accent, examDate, pomodoro } = store.state;

  stage.innerHTML = `
    <div class="settings-grid">
      <section class="card">
        <h3 style="margin:0 0 10px;font-size:15.5px;font-weight:650;">学习偏好设置</h3>

        <div class="setting-row">
          <div>
            <div class="setting-label">目标六级考试日期</div>
            <div class="setting-sub">影响总览看板与侧边栏倒计时天数</div>
          </div>
          <input type="date" id="set-exam-date" class="date-inline-input" value="${escapeHtml(examDate)}">
        </div>

        <div class="setting-row">
          <div>
            <div class="setting-label">界面视觉主题</div>
            <div class="setting-sub">浅色 / 护眼米黄纸张 / 深色模式</div>
          </div>
          <div class="segmented">
            <button type="button" class="segmented-btn" style="height:26px;padding:0 10px;font-size:12px;" data-set-theme="light" aria-pressed="${theme === 'light'}">浅色</button>
            <button type="button" class="segmented-btn" style="height:26px;padding:0 10px;font-size:12px;" data-set-theme="paper" aria-pressed="${theme === 'paper'}">纸张</button>
            <button type="button" class="segmented-btn" style="height:26px;padding:0 10px;font-size:12px;" data-set-theme="dark" aria-pressed="${theme === 'dark'}">深色</button>
          </div>
        </div>

        <div class="setting-row">
          <div>
            <div class="setting-label">默认语音合成口音</div>
            <div class="setting-sub">用于词汇、例句及阅读划词发音</div>
          </div>
          <div class="segmented">
            <button type="button" class="segmented-btn" style="height:26px;padding:0 10px;font-size:12px;" data-set-accent="en-US" aria-pressed="${accent === 'en-US'}">美音 US</button>
            <button type="button" class="segmented-btn" style="height:26px;padding:0 10px;font-size:12px;" data-set-accent="en-GB" aria-pressed="${accent === 'en-GB'}">英音 UK</button>
          </div>
        </div>

        <div class="setting-row">
          <div>
            <div class="setting-label">番茄钟自定义时长（分钟）</div>
            <div class="setting-sub">专注 / 休息时长配置</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <input type="number" id="set-pomo-focus" class="input" style="width:64px;height:30px;padding:4px 8px;" min="5" max="120" value="${pomodoro.focusMin}" aria-label="专注分钟数">
            <span style="color:var(--text-tertiary);">/</span>
            <input type="number" id="set-pomo-break" class="input" style="width:58px;height:30px;padding:4px 8px;" min="1" max="60" value="${pomodoro.breakMin}" aria-label="休息分钟数">
            <button type="button" class="btn btn-sm" id="btn-save-pomo">应用</button>
          </div>
        </div>
      </section>

      <section class="card">
        <h3 style="margin:0 0 10px;font-size:15.5px;font-weight:650;">跨设备数据同步与备份</h3>

        <div class="setting-row">
          <div>
            <div class="setting-label">导出学习数据（JSON）</div>
            <div class="setting-sub">包含艾宾浩斯词汇进度、生词本、错题本、写译历史与打卡记录</div>
          </div>
          <button type="button" class="btn btn-sm btn-primary" id="btn-settings-export">导出 JSON</button>
        </div>

        <div class="setting-row">
          <div>
            <div class="setting-label">导入恢复学习数据</div>
            <div class="setting-sub">将电脑或 iPad 导出的 JSON 备份恢复到当前浏览器</div>
          </div>
          <div>
            <input type="file" id="input-import-json" accept="application/json,.json" hidden>
            <button type="button" class="btn btn-sm" id="btn-settings-import">选择 JSON 导入</button>
          </div>
        </div>

        <div class="setting-row">
          <div>
            <div class="setting-label">重置所有本地学习记录</div>
            <div class="setting-sub">清空词汇进度、生词本、错题本与写译历史（不影响词库 JSON 文件）</div>
          </div>
          <button type="button" class="btn btn-sm btn-danger-soft" id="btn-settings-reset-all">全部清空</button>
        </div>
      </section>
    </div>
  `;

  stage.querySelector('#set-exam-date')?.addEventListener('change', (e) => {
    if (e.target.value) {
      store.setExamDate(e.target.value);
      showToast(`目标考试日期已更新为 ${e.target.value}`);
    }
  });

  stage.querySelectorAll('[data-set-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-set-theme');
      store.setTheme(t);
      ctx.syncHeaderControls();
      renderNotebook(container, ctx);
    });
  });

  stage.querySelectorAll('[data-set-accent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = btn.getAttribute('data-set-accent');
      store.setAccent(a);
      ctx.syncHeaderControls();
      renderNotebook(container, ctx);
    });
  });

  stage.querySelector('#btn-save-pomo')?.addEventListener('click', () => {
    const f = Number(stage.querySelector('#set-pomo-focus')?.value) || 25;
    const b = Number(stage.querySelector('#set-pomo-break')?.value) || 5;
    store.setPomodoroPreset(f, b);
    ctx.applyPomodoroPreset(f, b);
    showToast(`番茄钟已更新为 ${f} 分钟专注 / ${b} 分钟休息`);
  });

  stage.querySelector('#btn-settings-export')?.addEventListener('click', () => {
    const json = store.exportBackupJson();
    downloadTextFile(`cet6-backup-${getTodayKey()}.json`, json, 'application/json;charset=utf-8');
    showToast('已下载 JSON 学习数据备份');
  });

  const fileInput = stage.querySelector('#input-import-json');
  stage.querySelector('#btn-settings-import')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      store.importBackupJson(text);
      ctx.syncHeaderControls();
      showToast('学习数据导入恢复成功！');
      renderNotebook(container, ctx);
    } catch (err) {
      showToast(`导入失败：${err instanceof Error ? err.message : 'JSON 格式有误'}`, 3500);
    } finally {
      fileInput.value = '';
    }
  });

  stage.querySelector('#btn-settings-reset-all')?.addEventListener('click', () => {
    if (!window.confirm('确定要清空所有本地学习进度、生词本、错题本与写作记录吗？此操作无法撤销。')) return;
    store.clearSection('all');
    showToast('已清空所有本地学习记录');
    renderNotebook(container, ctx);
  });
}
