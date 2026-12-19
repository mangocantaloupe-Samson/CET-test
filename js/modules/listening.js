/**
 * Module 5: CET-6 Listening Intensive & Blind Training
 * Supports real audio URLs via HTML5 <audio> OR automatic seamless fallback to
 * Web Speech API multi-segment TTS synthesis with speed control (0.75x-1.5x),
 * single-sentence repeat loop, 3 subtitle modes (Blind / EN only / Bilingual),
 * signal-word highlighting, and interactive quiz with jump-to-segment replay.
 */

import { store } from '../store.js';
import { escapeHtml, showToast, speakText, stopSpeech, SUPPORTS_SPEECH } from '../utils.js';

const viewState = {
  setId: null,
  subtitleMode: 'blind', // 'blind' | 'en' | 'bilingual'
  speed: 1.0,
  loopSingle: false,
  playing: false,
  activeSeg: 0,
  answers: {}, // { [setId]: { [qNum]: 'A' } }
  submitted: {} // { [setId]: { correctCount, total } }
};

function highlightSignals(text, signals) {
  let html = escapeHtml(text);
  if (!Array.isArray(signals) || !signals.length) return html;
  for (const sig of signals) {
    const escaped = sig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    html = html.replace(regex, '<span class="signal-word">$1</span>');
  }
  return html;
}

export function renderListening(container, ctx) {
  const sets = ctx.datasets.listening || [];
  if (!sets.length) {
    container.innerHTML = `<div class="empty-state"><h3>暂无听力训练数据</h3><p>请在 ./data/listening.json 中配置听力材料。</p></div>`;
    return;
  }

  if (!viewState.setId || !sets.some((s) => s.id === viewState.setId)) {
    viewState.setId = sets[0].id;
  }

  const current = sets.find((s) => s.id === viewState.setId) || sets[0];
  const segments = current.segments || [];
  const hasRealAudio = Boolean(current.audio_url && current.audio_url.trim());
  const ansMap = viewState.answers[current.id] || {};
  const subResult = viewState.submitted[current.id] || null;

  let playToken = 0;

  function stopPlayback(updateDom = true) {
    playToken += 1;
    viewState.playing = false;
    stopSpeech();
    const audioEl = container.querySelector('#listening-audio-el');
    if (audioEl && !audioEl.paused) {
      audioEl.pause();
    }
    if (updateDom) syncPlaybackUi();
  }

  function syncPlaybackUi() {
    const playBtn = container.querySelector('#btn-listen-play');
    if (playBtn) playBtn.textContent = viewState.playing ? '暂停播放' : '开始播放';
    const segCounter = container.querySelector('#listen-seg-counter');
    if (segCounter) segCounter.textContent = `第 ${viewState.activeSeg + 1} / ${segments.length} 句`;
    container.querySelectorAll('.transcript-seg').forEach((el) => {
      const idx = Number(el.getAttribute('data-seg-idx'));
      el.classList.toggle('is-playing', idx === viewState.activeSeg && viewState.playing);
    });
  }

  function playSegment(index) {
    if (!segments.length) return;
    const safeIdx = Math.max(0, Math.min(segments.length - 1, index));
    viewState.activeSeg = safeIdx;

    if (hasRealAudio) {
      const audioEl = container.querySelector('#listening-audio-el');
      if (audioEl) {
        audioEl.playbackRate = viewState.speed;
        audioEl.play().catch(() => {});
        viewState.playing = true;
        syncPlaybackUi();
      }
      return;
    }

    if (!SUPPORTS_SPEECH) {
      showToast('当前浏览器不支持语音合成，请挂载真实音频 URL');
      return;
    }

    const token = ++playToken;
    viewState.playing = true;
    syncPlaybackUi();

    const seg = segments[safeIdx];
    const activeEl = container.querySelector(`.transcript-seg[data-seg-idx="${safeIdx}"]`);
    if (activeEl && viewState.subtitleMode !== 'blind') {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    speakText(seg.en, {
      accent: seg.accent || store.state.accent || 'en-US',
      rate: viewState.speed,
      onEnd: () => {
        if (token !== playToken || !viewState.playing) return;
        if (viewState.loopSingle) {
          window.setTimeout(() => {
            if (token === playToken && viewState.playing) playSegment(safeIdx);
          }, 420);
        } else if (safeIdx + 1 < segments.length) {
          window.setTimeout(() => {
            if (token === playToken && viewState.playing) playSegment(safeIdx + 1);
          }, 360);
        } else {
          viewState.playing = false;
          syncPlaybackUi();
          showToast('本篇听力播放完毕');
        }
      },
      onError: () => {
        if (token !== playToken) return;
        viewState.playing = false;
        syncPlaybackUi();
      }
    });
  }

  ctx.registerCleanup(() => stopPlayback(false));

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2 class="section-title">听力精听与盲听训练</h2>
        <p class="section-desc">覆盖 Section A 长对话 / Section B 短文 / Section C 讲座 · 自动支持真实音频或浏览器语音合成降级</p>
      </div>
    </div>

    <div class="selector-strip" role="group" aria-label="选择听力单元">
      ${sets
        .map((s) => {
          const prog = store.state.listeningProgress[s.id];
          return `
            <button type="button" class="pill" data-listen-set="${escapeHtml(s.id)}" aria-pressed="${s.id === current.id}">
              <span>${escapeHtml(s.section || '听力')} · ${escapeHtml(s.topic || s.title)}</span>
              ${prog?.completed ? `<span class="pill-count">${prog.bestScore}/${prog.total}</span>` : ''}
            </button>
          `;
        })
        .join('')}
    </div>

    <div class="listening-split">
      <!-- Left: Audio / TTS Player & Transcript -->
      <section class="card player-card" aria-label="播放器与字幕区">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:5px;flex-wrap:wrap;">
              <span class="badge badge--accent">${escapeHtml(current.section || 'CET-6 Listening')}</span>
              <span class="badge">${hasRealAudio ? '真实音频' : 'Web Speech 智能合成朗读'}</span>
              ${current.duration_hint ? `<span class="badge">${escapeHtml(current.duration_hint)}</span>` : ''}
            </div>
            <h3 style="margin:0;font-size:17px;font-weight:650;">${escapeHtml(current.title)}</h3>
          </div>
          <span class="tabular" id="listen-seg-counter" style="font-size:12.5px;color:var(--text-tertiary);">第 ${viewState.activeSeg + 1} / ${segments.length} 句</span>
        </div>

        ${
          hasRealAudio
            ? `<audio id="listening-audio-el" controls src="${escapeHtml(current.audio_url)}" style="width:100%;"></audio>`
            : ''
        }

        <div class="player-controls-row">
          <div class="player-btn-group">
            <button type="button" class="btn btn-primary" id="btn-listen-play">${viewState.playing ? '暂停播放' : '开始播放'}</button>
            <button type="button" class="btn btn-sm" id="btn-listen-prev" title="上一句">上一句</button>
            <button type="button" class="btn btn-sm" id="btn-listen-next" title="下一句">下一句</button>
            <button type="button" class="btn btn-sm ${viewState.loopSingle ? 'btn-warning-soft' : ''}" id="btn-listen-loop" aria-pressed="${viewState.loopSingle}">
              ${viewState.loopSingle ? '单句复读：开' : '单句复读'}
            </button>
          </div>

          <div class="speed-group" role="group" aria-label="倍速调节">
            ${[0.75, 1.0, 1.25, 1.5]
              .map(
                (sp) =>
                  `<button type="button" class="btn btn-sm ${viewState.speed === sp ? 'btn-primary' : 'btn-subtle'}" data-listen-speed="${sp}">${sp}x</button>`
              )
              .join('')}
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <div class="segmented" role="group" aria-label="字幕显示模式">
            <button type="button" class="segmented-btn" data-sub-mode="blind" aria-pressed="${viewState.subtitleMode === 'blind'}">盲听模式</button>
            <button type="button" class="segmented-btn" data-sub-mode="en" aria-pressed="${viewState.subtitleMode === 'en'}">仅英文原文</button>
            <button type="button" class="segmented-btn" data-sub-mode="bilingual" aria-pressed="${viewState.subtitleMode === 'bilingual'}">中英双语字幕</button>
          </div>
          <span style="font-size:12px;color:var(--text-tertiary);">点击任意句子即可跳转复听</span>
        </div>

        ${
          viewState.subtitleMode === 'blind'
            ? `<div class="blind-placeholder">
                <div style="font-weight:600;color:var(--text-primary);margin-bottom:6px;">当前处于盲听训练模式</div>
                <div>建议先盲听完成右侧选择题，再切换「仅英文原文」或「中英双语字幕」核对蓝色高亮的听力信号词。</div>
              </div>`
            : `<div class="transcript-list">
                ${segments
                  .map(
                    (seg, idx) => `
                      <div class="transcript-seg ${idx === viewState.activeSeg && viewState.playing ? 'is-playing' : ''}" data-seg-idx="${idx}" role="button" tabindex="0">
                        <div class="seg-head">
                          <span>#${idx + 1} · ${escapeHtml(seg.speaker || 'Speaker')}</span>
                          <span>${seg.accent === 'en-GB' ? 'UK' : 'US'}</span>
                        </div>
                        <div class="seg-en">${highlightSignals(seg.en, seg.signals)}</div>
                        ${viewState.subtitleMode === 'bilingual' && seg.cn ? `<div class="seg-cn">${escapeHtml(seg.cn)}</div>` : ''}
                      </div>
                    `
                  )
                  .join('')}
              </div>`
        }
      </section>

      <!-- Right: Listening Quiz -->
      <section class="card" aria-label="听力题目区">
        <div class="quiz-header">
          <div>
            <div style="font-size:14px;font-weight:650;">听力理解测验 (${current.questions.length} 题)</div>
            <div style="font-size:12px;color:var(--text-tertiary);">${escapeHtml(current.source || '')}</div>
          </div>
          ${subResult ? `<button type="button" class="btn btn-sm" id="btn-listen-retake">重做本题</button>` : ''}
        </div>

        ${
          subResult
            ? `<div class="score-banner">
                <strong>得分：${subResult.correctCount} / ${subResult.total}</strong>
                <span style="color:var(--text-secondary);">正确率 ${Math.round((subResult.correctCount / subResult.total) * 100)}%</span>
              </div>`
            : ''
        }

        <div>
          ${current.questions
            .map((q) => {
              const chosen = ansMap[q.number] || '';
              const isGraded = Boolean(subResult);
              const isCorrect = isGraded && chosen === q.answer;
              return `
                <div class="quiz-item">
                  <p class="quiz-stem">
                    <span class="tabular" style="color:var(--text-tertiary);margin-right:4px;">Q${q.number}.</span>
                    ${escapeHtml(q.question)}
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
                          <button type="button" class="quiz-opt ${cls}" data-lq-num="${q.number}" data-lq-opt="${escapeHtml(opt.label)}" ${isGraded ? 'disabled' : ''}>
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
                          <div><strong>解析：</strong>${escapeHtml(q.explanation || '')}</div>
                          ${q.paraphrase_note ? `<div style="margin-top:5px;color:var(--accent);"><strong>改写规律：</strong>${escapeHtml(q.paraphrase_note)}</div>` : ''}
                          ${
                            typeof q.segment_index === 'number'
                              ? `<div style="margin-top:6px;">
                                  <button type="button" class="btn btn-sm btn-subtle" data-replay-seg="${q.segment_index}">
                                    复听对应第 ${q.segment_index + 1} 句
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
            ? `<button type="button" class="btn btn-primary" id="btn-listen-submit" style="width:100%;margin-top:10px;">提交听力答案并核对解析</button>`
            : ''
        }
      </section>
    </div>
  `;

  // Bind events
  container.querySelectorAll('[data-listen-set]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopPlayback(false);
      viewState.setId = btn.getAttribute('data-listen-set');
      viewState.activeSeg = 0;
      renderListening(container, ctx);
    });
  });

  container.querySelector('#btn-listen-play')?.addEventListener('click', () => {
    if (viewState.playing) stopPlayback();
    else playSegment(viewState.activeSeg);
  });

  container.querySelector('#btn-listen-prev')?.addEventListener('click', () => {
    const prev = Math.max(0, viewState.activeSeg - 1);
    playSegment(prev);
  });

  container.querySelector('#btn-listen-next')?.addEventListener('click', () => {
    const next = Math.min(segments.length - 1, viewState.activeSeg + 1);
    playSegment(next);
  });

  container.querySelector('#btn-listen-loop')?.addEventListener('click', () => {
    viewState.loopSingle = !viewState.loopSingle;
    showToast(viewState.loopSingle ? '已开启单句复读模式' : '已关闭单句复读模式');
    const btn = container.querySelector('#btn-listen-loop');
    if (btn) {
      btn.classList.toggle('btn-warning-soft', viewState.loopSingle);
      btn.setAttribute('aria-pressed', String(viewState.loopSingle));
      btn.textContent = viewState.loopSingle ? '单句复读：开' : '单句复读';
    }
  });

  container.querySelectorAll('[data-listen-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.speed = Number(btn.getAttribute('data-listen-speed'));
      const audioEl = container.querySelector('#listening-audio-el');
      if (audioEl) audioEl.playbackRate = viewState.speed;
      showToast(`播放倍速已切换为 ${viewState.speed}x`);
      if (viewState.playing && !hasRealAudio) {
        playSegment(viewState.activeSeg);
      }
      renderListening(container, ctx);
    });
  });

  container.querySelectorAll('[data-sub-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.subtitleMode = btn.getAttribute('data-sub-mode');
      renderListening(container, ctx);
    });
  });

  container.querySelectorAll('.transcript-seg').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.getAttribute('data-seg-idx'));
      playSegment(idx);
    });
  });

  container.querySelectorAll('[data-lq-num]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const num = Number(btn.getAttribute('data-lq-num'));
      const opt = btn.getAttribute('data-lq-opt');
      if (!viewState.answers[current.id]) viewState.answers[current.id] = {};
      viewState.answers[current.id][num] = opt;
      renderListening(container, ctx);
    });
  });

  container.querySelector('#btn-listen-submit')?.addEventListener('click', () => {
    let correct = 0;
    const chosen = viewState.answers[current.id] || {};
    for (const q of current.questions) {
      if (chosen[q.number] === q.answer) correct += 1;
    }
    store.recordListeningAttempt(current, correct);
    viewState.submitted[current.id] = { correctCount: correct, total: current.questions.length };
    if (viewState.subtitleMode === 'blind') {
      viewState.subtitleMode = 'bilingual';
    }
    showToast(`听力交卷完成：${correct} / ${current.questions.length}，已展开双语字幕复盘`);
    renderListening(container, ctx);
  });

  container.querySelector('#btn-listen-retake')?.addEventListener('click', () => {
    stopPlayback(false);
    delete viewState.submitted[current.id];
    viewState.answers[current.id] = {};
    viewState.subtitleMode = 'blind';
    renderListening(container, ctx);
  });

  container.querySelectorAll('[data-replay-seg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-replay-seg'));
      if (viewState.subtitleMode === 'blind') {
        viewState.subtitleMode = 'bilingual';
        renderListening(container, ctx);
      }
      playSegment(idx);
    });
  });
}
