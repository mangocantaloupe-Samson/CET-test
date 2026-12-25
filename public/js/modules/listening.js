/**
 * Module 5: CET-4 / CET-6 Original-Voice Listening Studio
 * Dynamically adapts to both exam formats:
 * - CET-4: 8 units per set (Section A News Reports x3, Section B Conversations x2, Section C Passages x3 = 25 qs)
 * - CET-6: 7 units per set (Section A Conversations x2, Section B Passages x2, Section C Recordings x3 = 25 qs)
 * Supports Full-Exam sequential flow (A->B->C) + Dedicated Section Drills (All A / All B / All C),
 * real HTML5 <audio> playback with millisecond-synced transcript highlighting, true original-voice
 * single-sentence looping, blind-stem simulation, and seamless in-place answering without audio drops.
 */

import { store } from '../store.js';
import { escapeHtml, formatClock, showToast, speakText, stopSpeech, SUPPORTS_SPEECH } from '../utils.js';

const viewState = {
  lastTrack: null,
  studyMode: 'exam', // 'exam' | 'section'
  activeExamId: null,
  activeSection: 'A', // 'A' | 'B' | 'C'
  activeUnitId: null,
  subtitleMode: 'blind', // 'blind' | 'en' | 'bilingual'
  hideStems: false,
  speed: 1.0,
  loopSingle: false,
  playing: false,
  activeSeg: 0,
  answers: {}, // { [unitId]: { [qNum]: 'A' } }
  submitted: {} // { [unitId]: { correctCount, total } }
};

function highlightSignals(text, signals) {
  let html = escapeHtml(text);
  if (!Array.isArray(signals) || !signals.length) return html;
  for (const sig of signals) {
    if (!sig) continue;
    const escaped = sig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b(${escaped})\\b`, 'gi');
    html = html.replace(regex, '<span class="signal-word">$1</span>');
  }
  return html;
}

function getExamsList(units) {
  const map = new Map();
  for (const u of units) {
    const eid = u.exam_id || 'default';
    if (!map.has(eid)) {
      map.set(eid, {
        id: eid,
        label: u.exam_label || u.source || eid,
        units: []
      });
    }
    map.get(eid).units.push(u);
  }
  for (const ex of map.values()) {
    ex.units.sort((a, b) => (a.unit_order || 0) - (b.unit_order || 0));
  }
  return Array.from(map.values());
}

function normalizeSection(sec) {
  const s = String(sec || '').toUpperCase();
  if (s.startsWith('A') || s.includes('SECTION A')) return 'A';
  if (s.startsWith('B') || s.includes('SECTION B')) return 'B';
  return 'C';
}

function getShortUnitCode(u) {
  const sec = normalizeSection(u.section);
  const m = String(u.unit_code || '').match(/(\d+)/);
  return m ? `${sec}${m[1]}` : `${sec}${u.unit_order || ''}`;
}

export function renderListening(container, ctx, params = {}) {
  const meta = store.trackMeta;
  const units = ctx.datasets.listening || [];

  // Reset active exam/unit cleanly when switching between CET-4 and CET-6
  if (viewState.lastTrack !== store.track) {
    viewState.lastTrack = store.track;
    viewState.activeExamId = null;
    viewState.activeUnitId = null;
    viewState.activeSection = 'A';
    viewState.activeSeg = 0;
    viewState.playing = false;
  }

  if (!units.length) {
    container.innerHTML = `<div class="empty-state"><h3>暂无 ${escapeHtml(meta.short)} 听力训练数据</h3><p>请在 ${escapeHtml(meta.dataBase)}/listening.json 中配置听力材料。</p></div>`;
    return;
  }

  const exams = getExamsList(units);

  // Support direct jump from Command Palette ({ unitId })
  if (params.unitId) {
    const targetUnit = units.find((u) => u.id === params.unitId);
    if (targetUnit) {
      viewState.studyMode = 'exam';
      viewState.activeExamId = targetUnit.exam_id || exams[0].id;
      viewState.activeUnitId = targetUnit.id;
      viewState.activeSeg = 0;
    }
  }

  if (!viewState.activeExamId || !exams.some((e) => e.id === viewState.activeExamId)) {
    viewState.activeExamId = exams[0].id;
  }

  const sectionGroups = {
    A: units.filter((u) => normalizeSection(u.section) === 'A'),
    B: units.filter((u) => normalizeSection(u.section) === 'B'),
    C: units.filter((u) => normalizeSection(u.section) === 'C')
  };

  const sectionLabels = {
    A: sectionGroups.A[0]?.section_name || (store.track === 'cet4' ? 'Section A 新闻报道' : 'Section A 长对话'),
    B: sectionGroups.B[0]?.section_name || (store.track === 'cet4' ? 'Section B 长对话' : 'Section B 听力短文'),
    C: sectionGroups.C[0]?.section_name || (store.track === 'cet4' ? 'Section C 听力短文' : 'Section C 讲座报告')
  };

  const activePlaylist =
    viewState.studyMode === 'exam'
      ? (exams.find((e) => e.id === viewState.activeExamId)?.units || exams[0].units)
      : (sectionGroups[viewState.activeSection] || units);

  if (!viewState.activeUnitId || !activePlaylist.some((u) => u.id === viewState.activeUnitId)) {
    viewState.activeUnitId = activePlaylist[0]?.id || units[0].id;
    viewState.activeSeg = 0;
  }

  const activeIdx = activePlaylist.findIndex((u) => u.id === viewState.activeUnitId);
  const current = activePlaylist[activeIdx] || activePlaylist[0];
  const segments = current.segments || [];
  const hasRealAudio = Boolean(current.audio_url && current.audio_url.trim());
  const ansMap = viewState.answers[current.id] || {};
  const subResult = viewState.submitted[current.id] || null;
  const nextUnit = activeIdx >= 0 && activeIdx + 1 < activePlaylist.length ? activePlaylist[activeIdx + 1] : null;
  const prevUnit = activeIdx > 0 ? activePlaylist[activeIdx - 1] : null;

  const listenProg = store.current.listeningProgress || {};
  const activeExamObj = exams.find((e) => e.id === viewState.activeExamId) || exams[0];
  const examTotalQs = activeExamObj.units.reduce((acc, u) => acc + (u.questions?.length || 0), 0);
  const examCompletedUnits = activeExamObj.units.filter((u) => listenProg[u.id]?.completed).length;
  const examBestScore = activeExamObj.units.reduce((acc, u) => acc + (listenProg[u.id]?.bestScore || 0), 0);

  let ttsToken = 0;

  function getAudioEl() {
    return container.querySelector('#listening-audio-el');
  }

  function stopPlayback(updateUi = true) {
    ttsToken += 1;
    viewState.playing = false;
    stopSpeech();
    const audioEl = getAudioEl();
    if (audioEl && !audioEl.paused) {
      audioEl.pause();
    }
    if (updateUi) syncUi();
  }

  function syncUi() {
    const playBtn = container.querySelector('#btn-listen-play');
    if (playBtn) playBtn.textContent = viewState.playing ? '暂停播放' : '开始播放';
    const segCounter = container.querySelector('#listen-seg-counter');
    if (segCounter) segCounter.textContent = `第 ${Math.min(viewState.activeSeg + 1, Math.max(1, segments.length))} / ${segments.length} 句`;
    const blindLive = container.querySelector('#blind-live-status');
    if (blindLive) {
      blindLive.textContent = viewState.playing
        ? `原版人声播放中 · 当前第 ${viewState.activeSeg + 1} / ${segments.length} 句`
        : `点击「开始播放」收听原版${meta.cn}考试人声录音`;
    }
    container.querySelectorAll('.transcript-seg').forEach((el) => {
      const idx = Number(el.getAttribute('data-seg-idx'));
      el.classList.toggle('is-playing', idx === viewState.activeSeg && viewState.playing);
    });
  }

  function playRealAudioAt(seconds) {
    const audioEl = getAudioEl();
    if (!audioEl) return;
    audioEl.playbackRate = viewState.speed;
    if (typeof seconds === 'number' && !Number.isNaN(seconds)) {
      const targetTime = Math.max(0, seconds);
      if (audioEl.readyState >= 1) {
        audioEl.currentTime = targetTime;
      } else {
        audioEl.addEventListener(
          'loadedmetadata',
          () => {
            audioEl.currentTime = Math.min(targetTime, audioEl.duration || targetTime);
          },
          { once: true }
        );
      }
    }
    audioEl
      .play()
      .then(() => {
        viewState.playing = true;
        syncUi();
      })
      .catch(() => {
        showToast('音频加载中，请稍候再次点击播放');
      });
  }

  function playSegment(index) {
    if (!segments.length) return;
    const safeIdx = Math.max(0, Math.min(segments.length - 1, index));
    viewState.activeSeg = safeIdx;
    const seg = segments[safeIdx];

    if (hasRealAudio) {
      playRealAudioAt(typeof seg.start === 'number' ? seg.start : 0);
      const activeEl = container.querySelector(`.transcript-seg[data-seg-idx="${safeIdx}"]`);
      if (activeEl && viewState.subtitleMode !== 'blind') {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }

    if (!SUPPORTS_SPEECH) {
      showToast('当前浏览器不支持语音合成');
      return;
    }

    const token = ++ttsToken;
    viewState.playing = true;
    syncUi();

    speakText(seg.en, {
      accent: seg.accent || store.state.accent || 'en-US',
      rate: viewState.speed,
      onEnd: () => {
        if (token !== ttsToken || !viewState.playing) return;
        if (viewState.loopSingle) {
          window.setTimeout(() => {
            if (token === ttsToken && viewState.playing) playSegment(safeIdx);
          }, 400);
        } else if (safeIdx + 1 < segments.length) {
          window.setTimeout(() => {
            if (token === ttsToken && viewState.playing) playSegment(safeIdx + 1);
          }, 340);
        } else {
          viewState.playing = false;
          syncUi();
          showToast('本篇听力播放完毕');
        }
      },
      onError: () => {
        if (token !== ttsToken) return;
        viewState.playing = false;
        syncUi();
      }
    });
  }

  ctx.registerCleanup(() => stopPlayback(false));

  const sectionSummaryText = `共 ${units.length} 篇${meta.cn}原版真题录音（${sectionLabels.A} ${sectionGroups.A.length} 篇 · ${sectionLabels.B} ${sectionGroups.B.length} 篇 · ${sectionLabels.C} ${sectionGroups.C.length} 篇）`;

  container.innerHTML = `
    <div class="section-header">
      <div>
        <h2 class="section-title">${escapeHtml(meta.short)} 原版人声听力精听训练</h2>
        <p class="section-desc">${escapeHtml(sectionSummaryText)} · 支持整套 A→B→C 连刷或单刷任意专项</p>
      </div>

      <div class="segmented" role="group" aria-label="听力刷题模式切换">
        <button type="button" class="segmented-btn" data-listen-mode="exam" aria-pressed="${viewState.studyMode === 'exam'}">整套连刷 (A→B→C)</button>
        <button type="button" class="segmented-btn" data-listen-mode="section" aria-pressed="${viewState.studyMode === 'section'}">专项刷题 (A / B / C)</button>
      </div>
    </div>

    <section class="card listening-nav-card" aria-label="听力选卷与分节导航">
      ${
        viewState.studyMode === 'exam'
          ? `
            <div class="listening-nav-top">
              <div class="filter-row" role="group" aria-label="选择真题套卷">
                ${exams
                  .map((ex) => {
                    const done = ex.units.filter((u) => listenProg[u.id]?.completed).length;
                    return `<button type="button" class="pill" data-select-exam="${escapeHtml(ex.id)}" aria-pressed="${ex.id === viewState.activeExamId}">
                      <span>${escapeHtml(ex.label)}</span>
                      <span class="pill-count">${done}/${ex.units.length}</span>
                    </button>`;
                  })
                  .join('')}
              </div>
              <span class="badge badge--accent">整套进度：已完成 ${examCompletedUnits}/${activeExamObj.units.length} 篇 · 累计最高分 ${examBestScore}/${examTotalQs}</span>
            </div>

            <div class="exam-stepper" style="--stepper-cols:${activeExamObj.units.length};" role="group" aria-label="套卷单元进度条">
              ${activeExamObj.units
                .map((u) => {
                  const prog = listenProg[u.id];
                  const active = u.id === current.id;
                  const shortCode = getShortUnitCode(u);
                  return `
                    <button type="button" class="stepper-unit ${active ? 'is-active' : ''}" data-select-unit="${escapeHtml(u.id)}">
                      <div class="stepper-unit-top">
                        <span>${escapeHtml(shortCode)} · ${escapeHtml(u.q_range || '')}</span>
                        ${
                          prog?.completed
                            ? `<span style="color:var(--success);">${prog.bestScore}/${prog.total}</span>`
                            : `<span>未做</span>`
                        }
                      </div>
                      <div class="stepper-unit-title" title="${escapeHtml(u.topic || u.title)}">${escapeHtml(u.topic || u.title)}</div>
                    </button>
                  `;
                })
                .join('')}
            </div>
          `
          : `
            <div class="listening-nav-top">
              <div class="segmented" role="group" aria-label="选择听力专项">
                <button type="button" class="segmented-btn" data-select-section="A" aria-pressed="${viewState.activeSection === 'A'}">
                  ${escapeHtml(sectionLabels.A)} (${sectionGroups.A.length} 篇)
                </button>
                <button type="button" class="segmented-btn" data-select-section="B" aria-pressed="${viewState.activeSection === 'B'}">
                  ${escapeHtml(sectionLabels.B)} (${sectionGroups.B.length} 篇)
                </button>
                <button type="button" class="segmented-btn" data-select-section="C" aria-pressed="${viewState.activeSection === 'C'}">
                  ${escapeHtml(sectionLabels.C)} (${sectionGroups.C.length} 篇)
                </button>
              </div>
              <span class="badge">专项共 ${activePlaylist.length} 篇 · ${activePlaylist.reduce((a, u) => a + (u.questions?.length || 0), 0)} 题</span>
            </div>

            <div class="section-unit-grid" role="group" aria-label="专项篇目列表">
              ${activePlaylist
                .map((u, i) => {
                  const prog = listenProg[u.id];
                  const active = u.id === current.id;
                  return `
                    <button type="button" class="stepper-unit ${active ? 'is-active' : ''}" data-select-unit="${escapeHtml(u.id)}">
                      <div class="stepper-unit-top">
                        <span>#${i + 1} · ${escapeHtml(u.exam_label || '')} · ${escapeHtml(u.q_range || '')}</span>
                        ${
                          prog?.completed
                            ? `<span style="color:var(--success);">${prog.bestScore}/${prog.total}</span>`
                            : `<span>未做</span>`
                        }
                      </div>
                      <div class="stepper-unit-title">${escapeHtml(u.topic || u.title)}</div>
                    </button>
                  `;
                })
                .join('')}
            </div>
          `
      }
    </section>

    <div class="listening-split">
      <!-- Left: Original Human Voice Player & Synced Transcript -->
      <section class="card player-card" aria-label="原版人声播放器与精听字幕">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;flex-wrap:wrap;">
              <span class="badge badge--accent">${escapeHtml(current.exam_label || '')}</span>
              <span class="badge">${escapeHtml(current.section_name || `Section ${normalizeSection(current.section)}`)} · ${escapeHtml(current.unit_code || '')}</span>
              <span class="badge ${hasRealAudio ? 'badge--success' : ''}">${hasRealAudio ? '原版考场人声 MP3' : '智能语音合成'}</span>
            </div>
            <h3 style="margin:0;font-size:17.5px;font-weight:660;">${escapeHtml(current.title)}</h3>
          </div>
          <span class="tabular" id="listen-seg-counter" style="font-size:12.5px;color:var(--text-tertiary);">第 ${Math.min(viewState.activeSeg + 1, Math.max(1, segments.length))} / ${segments.length} 句</span>
        </div>

        ${
          hasRealAudio
            ? `
              <audio id="listening-audio-el" preload="auto" src="${escapeHtml(current.audio_url)}"></audio>
              <div class="audio-scrub-wrap" id="audio-scrub-wrap">
                <div class="audio-wave-stage">
                  <canvas id="listening-wave-canvas" class="audio-wave-canvas" height="36" aria-hidden="true"></canvas>
                </div>
                <div class="audio-scrub-row">
                  <span class="audio-time-label" id="audio-cur-time">00:00</span>
                  <div class="audio-range-box" id="audio-range-box">
                    <div class="audio-anchor-tip" id="audio-anchor-tip" hidden></div>
                    <input type="range" id="audio-scrub-range" class="audio-range" min="0" max="${Math.max(1, Math.round(current.duration_sec || 100))}" step="0.1" value="0" aria-label="音频播放进度">
                    <div class="audio-anchors-layer" id="audio-anchors-layer" aria-label="题干记忆锚点"></div>
                  </div>
                  <span class="audio-time-label" id="audio-dur-time">${escapeHtml(current.duration_hint || formatClock(current.duration_sec || 0))}</span>
                </div>
              </div>
            `
            : ''
        }

        <div class="player-controls-row">
          <div class="player-btn-group">
            <button type="button" class="btn btn-primary" id="btn-listen-play">开始播放</button>
            ${
              hasRealAudio
                ? `<button type="button" class="btn btn-sm" id="btn-listen-back5" title="后退 5 秒">-5s</button>
                   <button type="button" class="btn btn-sm" id="btn-listen-fwd5" title="快进 5 秒">+5s</button>`
                : ''
            }
            <button type="button" class="btn btn-sm" id="btn-listen-prev" title="跳至上一句">上一句</button>
            <button type="button" class="btn btn-sm" id="btn-listen-next" title="跳至下一句">下一句</button>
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
          <span style="font-size:12px;color:var(--text-tertiary);">点击任意句子即可跳转原声精听</span>
        </div>

        <div id="listen-transcript-panel">
        ${
          viewState.subtitleMode === 'blind'
            ? `<div class="blind-placeholder">
                <div style="font-weight:620;color:var(--text-primary);margin-bottom:6px;" id="blind-live-status">点击「开始播放」收听原版${escapeHtml(meta.cn)}考试人声录音</div>
                <div>仿真考场先盲听做右侧 ${escapeHtml(current.q_range || '')} 题，交卷后自动展开双语原文并支持点击原声复听证据句。</div>
              </div>`
            : `<div class="transcript-list">
                ${segments
                  .map(
                    (seg, idx) => `
                      <div class="transcript-seg ${idx === viewState.activeSeg && viewState.playing ? 'is-playing' : ''}" data-seg-idx="${idx}" role="button" tabindex="0">
                        <div class="seg-head">
                          <span>#${idx + 1} · ${escapeHtml(seg.speaker || 'Audio')}</span>
                          <span class="tabular">${typeof seg.start === 'number' ? formatClock(seg.start) : ''}</span>
                        </div>
                        <div class="seg-en">${highlightSignals(seg.en, seg.signals)}</div>
                        ${viewState.subtitleMode === 'bilingual' && seg.cn ? `<div class="seg-cn">${escapeHtml(seg.cn)}</div>` : ''}
                      </div>
                    `
                  )
                  .join('')}
              </div>`
        }
        </div>
      </section>

      <!-- Right: Listening Quiz -->
      <section class="card" aria-label="听力题目作答区">
        <div class="quiz-header">
          <div>
            <div style="font-size:14.5px;font-weight:650;">真题作答 (${escapeHtml(current.q_range || `${current.questions.length} 题`)})</div>
            <div style="font-size:12px;color:var(--text-tertiary);">${escapeHtml(current.topic || '')}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            ${
              !subResult
                ? `<button type="button" class="btn btn-sm ${viewState.hideStems ? 'btn-primary' : 'btn-subtle'}" id="btn-toggle-stems" title="真实${escapeHtml(meta.cn)}试卷不印题干，只印选项，开启后高度仿真考场">
                    ${viewState.hideStems ? '仿真仅看选项：开' : '隐藏题干'}
                  </button>`
                : `<button type="button" class="btn btn-sm" id="btn-listen-retake">重做本篇</button>`
            }
          </div>
        </div>

        ${
          subResult
            ? `<div class="score-banner">
                <strong>本篇得分：${subResult.correctCount} / ${subResult.total}</strong>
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
              const showStem = isGraded || !viewState.hideStems;
              return `
                <div class="quiz-item">
                  <p class="quiz-stem">
                    <span class="tabular" style="color:var(--text-tertiary);margin-right:4px;">Q${q.number}.</span>
                    <span data-stem-q="${q.number}">
                    ${
                      showStem
                        ? escapeHtml(q.question || `Question ${q.number}`)
                        : '<span style="color:var(--text-tertiary);font-weight:400;">（仿真模式：请结合原声末尾提问作答）</span>'
                    }
                    </span>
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
                          ${q.paraphrase_note ? `<div style="margin-top:5px;color:var(--accent);"><strong>信号与改写：</strong>${escapeHtml(q.paraphrase_note)}</div>` : ''}
                          ${
                            typeof q.segment_index === 'number' && segments[q.segment_index]
                              ? `<div style="margin-top:7px;">
                                  <button type="button" class="btn btn-sm btn-subtle" data-replay-seg="${q.segment_index}">
                                    原声复听第 ${q.segment_index + 1} 句 (${formatClock(segments[q.segment_index].start || 0)})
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
            ? `<button type="button" class="btn btn-primary" id="btn-listen-submit" style="width:100%;margin-top:10px;">提交本篇答案并展开精听解析</button>`
            : ''
        }

        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border-hairline);">
          <button type="button" class="btn btn-sm" id="btn-unit-prev" ${!prevUnit ? 'disabled' : ''}>← 上一篇</button>
          <button type="button" class="btn btn-sm ${nextUnit ? 'btn-primary' : ''}" id="btn-unit-next" ${!nextUnit ? 'disabled' : ''}>
            ${nextUnit ? `下一篇：${escapeHtml(nextUnit.unit_code || nextUnit.topic)} →` : '已是本组最后一篇'}
          </button>
        </div>
      </section>
    </div>
  `;

  const audioEl = getAudioEl();
  const scrubEl = container.querySelector('#audio-scrub-range');
  const curTimeEl = container.querySelector('#audio-cur-time');
  const durTimeEl = container.querySelector('#audio-dur-time');
  const waveCanvas = container.querySelector('#listening-wave-canvas');
  const anchorsLayer = container.querySelector('#audio-anchors-layer');
  const anchorTip = container.querySelector('#audio-anchor-tip');

  // Build exact cue-point anchors mapped from each question's evidence segment
  const cueAnchors = (current.questions || [])
    .map((q) => {
      if (typeof q.segment_index !== 'number' || !segments[q.segment_index]) return null;
      const seg = segments[q.segment_index];
      if (typeof seg.start !== 'number') return null;
      return {
        qNum: q.number,
        segIndex: q.segment_index,
        time: Math.max(0, seg.start)
      };
    })
    .filter(Boolean);

  let effectiveDuration = Math.max(1, Number(current.duration_sec) || 100);
  let waveCtx = null;
  let waveAnalyser = null;
  let waveData = null;
  let waveAudioCtx = null;
  let waveRafId = 0;
  let tipHideTimer = null;

  function showAnchorTip(text, pct) {
    if (!anchorTip) return;
    anchorTip.textContent = text;
    anchorTip.style.left = `${Math.min(92, Math.max(8, pct))}%`;
    anchorTip.hidden = false;
    if (tipHideTimer) window.clearTimeout(tipHideTimer);
    tipHideTimer = window.setTimeout(() => {
      if (anchorTip) anchorTip.hidden = true;
    }, 1700);
  }

  function renderAnchors() {
    if (!anchorsLayer || !cueAnchors.length) return;
    anchorsLayer.innerHTML = cueAnchors
      .map((a) => {
        const pct = Math.min(98, Math.max(2, (a.time / effectiveDuration) * 100));
        return `<button type="button" class="audio-anchor-pin" data-anchor-q="${a.qNum}" data-anchor-seg="${a.segIndex}" data-anchor-time="${a.time.toFixed(2)}" style="left:${pct.toFixed(2)}%;" title="Q${a.qNum} 线索锚点 (${formatClock(a.time)})" aria-label="跳转至 Q${a.qNum} 线索句 ${formatClock(a.time)}"><span>Q${a.qNum}</span></button>`;
      })
      .join('');

    anchorsLayer.querySelectorAll('.audio-anchor-pin').forEach((pin) => {
      pin.addEventListener('mouseenter', () => {
        const qn = pin.getAttribute('data-anchor-q');
        const t = Number(pin.getAttribute('data-anchor-time'));
        const pct = (t / effectiveDuration) * 100;
        showAnchorTip(`Q${qn} 记忆锚点 · ${formatClock(t)}`, pct);
      });
      pin.addEventListener('click', (e) => {
        e.stopPropagation();
        const segIdx = Number(pin.getAttribute('data-anchor-seg'));
        const qn = pin.getAttribute('data-anchor-q');
        const t = Number(pin.getAttribute('data-anchor-time'));
        showAnchorTip(`已跳至 Q${qn} · ${formatClock(t)}`, (t / effectiveDuration) * 100);
        playSegment(segIdx);
      });
    });
  }

  function initWaveAnalyser() {
    if (!audioEl || waveAudioCtx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ac = new AudioCtx();
      const src = ac.createMediaElementSource(audioEl);
      const analyser = ac.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      src.connect(analyser);
      analyser.connect(ac.destination);
      waveAudioCtx = ac;
      waveAnalyser = analyser;
      waveData = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      // Fallback to smooth procedural envelope animation without blocking audio
      waveAnalyser = null;
    }
  }

  function updateKaraokeProgress(curTime) {
    const seg = segments[viewState.activeSeg];
    const activeEl = container.querySelector(`.transcript-seg[data-seg-idx="${viewState.activeSeg}"]`);
    if (!seg || !activeEl) return;
    const start = typeof seg.start === 'number' ? seg.start : 0;
    const nextSeg = segments[viewState.activeSeg + 1];
    const end =
      typeof seg.end === 'number' && seg.end > start
        ? seg.end
        : nextSeg && typeof nextSeg.start === 'number' && nextSeg.start > start
          ? nextSeg.start
          : start + 5;
    const pct = Math.min(100, Math.max(0, ((curTime - start) / Math.max(0.4, end - start)) * 100));
    activeEl.style.setProperty('--seg-progress', `${pct.toFixed(1)}%`);
  }

  function drawWaveformFrame(ts = 0) {
    if (!waveCanvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = waveCanvas.clientWidth || 320;
    const cssH = 36;
    if (waveCanvas.width !== Math.round(cssW * dpr) || waveCanvas.height !== Math.round(cssH * dpr)) {
      waveCanvas.width = Math.round(cssW * dpr);
      waveCanvas.height = Math.round(cssH * dpr);
    }
    if (!waveCtx) waveCtx = waveCanvas.getContext('2d');
    if (!waveCtx) return;

    const c = waveCtx;
    c.save();
    c.scale(dpr, dpr);
    c.clearRect(0, 0, cssW, cssH);

    const isCet4 = store.track === 'cet4';
    const activeColor = isCet4 ? '#63c4b2' : '#df8f73';
    const goldColor = '#e6c57a';
    const idleColor = 'rgba(250, 249, 245, 0.2)';

    const curT = audioEl ? audioEl.currentTime || 0 : 0;
    const progress = Math.min(1, Math.max(0, curT / Math.max(1, effectiveDuration)));
    const barCount = Math.max(36, Math.min(68, Math.floor(cssW / 7)));
    const step = cssW / barCount;
    const barW = Math.max(2, step * 0.48);
    const midY = cssH / 2;

    if (waveAnalyser && waveData && viewState.playing) {
      waveAnalyser.getByteFrequencyData(waveData);
    }

    // Subtle baseline track on dark studio slab
    c.fillStyle = 'rgba(250, 249, 245, 0.09)';
    c.fillRect(0, midY - 0.5, cssW, 1);

    for (let i = 0; i < barCount; i += 1) {
      const ratio = i / (barCount - 1);
      // Deterministic organic editorial waveform contour
      const baseShape =
        0.22 +
        0.24 * Math.abs(Math.sin(i * 0.52 + 0.8)) +
        0.18 * Math.abs(Math.cos(i * 1.13 - 0.4));

      let energy = 0;
      if (viewState.playing) {
        if (waveAnalyser && waveData) {
          const bin = Math.min(waveData.length - 1, Math.floor((i / barCount) * (waveData.length * 0.72)));
          energy = (waveData[bin] || 0) / 255;
        } else {
          energy = 0.25 + 0.5 * Math.abs(Math.sin(ts * 0.0045 + i * 0.45));
        }
      }

      const amp = viewState.playing ? Math.max(0.16, baseShape * 0.55 + energy * 0.75) : baseShape * 0.52;
      const h = Math.max(3, Math.min(cssH - 6, amp * (cssH - 6)));
      const x = i * step + (step - barW) / 2;
      const y = midY - h / 2;

      const isPlayed = ratio <= progress;
      const nearHead = Math.abs(ratio - progress) < 0.03;
      c.fillStyle = nearHead && viewState.playing ? goldColor : isPlayed ? activeColor : idleColor;
      c.beginPath();
      c.roundRect ? c.roundRect(x, y, barW, h, barW / 2) : c.rect(x, y, barW, h);
      c.fill();
    }

    // Glowing Sheikah-style cue ticks on waveform
    for (const a of cueAnchors) {
      const ax = Math.min(cssW - 3, Math.max(3, (a.time / effectiveDuration) * cssW));
      c.fillStyle = goldColor;
      c.beginPath();
      c.arc(ax, midY, 2.2, 0, Math.PI * 2);
      c.fill();
    }

    c.restore();

    if (viewState.playing && audioEl && !audioEl.paused) {
      updateKaraokeProgress(audioEl.currentTime || 0);
      waveRafId = window.requestAnimationFrame(drawWaveformFrame);
    } else {
      waveRafId = 0;
    }
  }

  function startWaveLoop() {
    if (!waveCanvas) return;
    if (!waveRafId) {
      waveRafId = window.requestAnimationFrame(drawWaveformFrame);
    }
  }

  function stopWaveLoop() {
    if (waveRafId) {
      window.cancelAnimationFrame(waveRafId);
      waveRafId = 0;
    }
    drawWaveformFrame();
  }

  ctx.registerCleanup(() => {
    stopWaveLoop();
    if (tipHideTimer) window.clearTimeout(tipHideTimer);
    if (waveAudioCtx && typeof waveAudioCtx.close === 'function') {
      waveAudioCtx.close().catch(() => {});
      waveAudioCtx = null;
    }
  });

  if (hasRealAudio) {
    renderAnchors();
    window.requestAnimationFrame(() => drawWaveformFrame());
  }

  if (audioEl) {
    audioEl.playbackRate = viewState.speed;

    audioEl.addEventListener('loadedmetadata', () => {
      if (audioEl.duration && !Number.isNaN(audioEl.duration)) {
        effectiveDuration = audioEl.duration;
        if (scrubEl) scrubEl.max = String(audioEl.duration);
        if (durTimeEl) durTimeEl.textContent = formatClock(audioEl.duration);
        renderAnchors();
        drawWaveformFrame();
      }
    });

    audioEl.addEventListener('timeupdate', () => {
      const t = audioEl.currentTime || 0;
      if (scrubEl) scrubEl.value = String(t);
      if (curTimeEl) curTimeEl.textContent = formatClock(t);
      updateKaraokeProgress(t);
      if (!waveRafId) drawWaveformFrame();

      if (viewState.loopSingle && segments[viewState.activeSeg]) {
        const curSeg = segments[viewState.activeSeg];
        if (typeof curSeg.end === 'number' && t >= curSeg.end) {
          audioEl.currentTime = curSeg.start || 0;
          return;
        }
      }

      if (!viewState.loopSingle) {
        const matchedIdx = segments.findIndex(
          (s, idx) =>
            typeof s.start === 'number' &&
            t >= s.start - 0.15 &&
            (idx === segments.length - 1 || t < (segments[idx + 1].start ?? s.end ?? Infinity))
        );
        if (matchedIdx !== -1 && matchedIdx !== viewState.activeSeg) {
          viewState.activeSeg = matchedIdx;
          syncUi();
          if (viewState.subtitleMode !== 'blind') {
            const el = container.querySelector(`.transcript-seg[data-seg-idx="${matchedIdx}"]`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }
      }
    });

    audioEl.addEventListener('ended', () => {
      if (viewState.loopSingle && segments[viewState.activeSeg]) {
        audioEl.currentTime = segments[viewState.activeSeg].start || 0;
        audioEl.play().catch(() => {});
        return;
      }
      viewState.playing = false;
      syncUi();
      stopWaveLoop();
      showToast('本篇原版录音播放完毕');
    });

    audioEl.addEventListener('pause', () => {
      viewState.playing = false;
      syncUi();
      stopWaveLoop();
    });

    audioEl.addEventListener('play', () => {
      initWaveAnalyser();
      if (waveAudioCtx && waveAudioCtx.state === 'suspended') {
        waveAudioCtx.resume().catch(() => {});
      }
      viewState.playing = true;
      syncUi();
      startWaveLoop();
    });
  }

  scrubEl?.addEventListener('input', (e) => {
    let val = Number(e.target.value);
    const snapWindow = Math.max(1.8, effectiveDuration * 0.024);
    let snapped = null;
    for (const a of cueAnchors) {
      if (Math.abs(val - a.time) <= snapWindow) {
        snapped = a;
        break;
      }
    }
    if (snapped) {
      val = snapped.time;
      scrubEl.value = String(val);
      showAnchorTip(`已磁吸 · Q${snapped.qNum} 线索 (${formatClock(snapped.time)})`, (snapped.time / effectiveDuration) * 100);
    }
    anchorsLayer?.querySelectorAll('.audio-anchor-pin').forEach((pin) => {
      pin.classList.toggle('is-snapped', Boolean(snapped && Number(pin.getAttribute('data-anchor-q')) === snapped.qNum));
    });

    if (audioEl) audioEl.currentTime = val;
    if (curTimeEl) curTimeEl.textContent = formatClock(val);
    drawWaveformFrame();
  });

  container.querySelectorAll('[data-listen-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopPlayback(false);
      viewState.studyMode = btn.getAttribute('data-listen-mode');
      viewState.activeSeg = 0;
      renderListening(container, ctx);
    });
  });

  container.querySelectorAll('[data-select-exam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopPlayback(false);
      viewState.activeExamId = btn.getAttribute('data-select-exam');
      const targetExam = exams.find((e) => e.id === viewState.activeExamId);
      viewState.activeUnitId = targetExam?.units[0]?.id || null;
      viewState.activeSeg = 0;
      renderListening(container, ctx);
    });
  });

  container.querySelectorAll('[data-select-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopPlayback(false);
      viewState.activeSection = btn.getAttribute('data-select-section');
      const list = sectionGroups[viewState.activeSection] || [];
      viewState.activeUnitId = list[0]?.id || null;
      viewState.activeSeg = 0;
      renderListening(container, ctx);
    });
  });

  container.querySelectorAll('[data-select-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopPlayback(false);
      viewState.activeUnitId = btn.getAttribute('data-select-unit');
      viewState.activeSeg = 0;
      renderListening(container, ctx);
    });
  });

  container.querySelector('#btn-unit-prev')?.addEventListener('click', () => {
    if (!prevUnit) return;
    stopPlayback(false);
    viewState.activeUnitId = prevUnit.id;
    viewState.activeSeg = 0;
    renderListening(container, ctx);
  });

  container.querySelector('#btn-unit-next')?.addEventListener('click', () => {
    if (!nextUnit) return;
    stopPlayback(false);
    viewState.activeUnitId = nextUnit.id;
    viewState.activeSeg = 0;
    renderListening(container, ctx);
  });

  container.querySelector('#btn-listen-play')?.addEventListener('click', () => {
    if (viewState.playing) {
      stopPlayback();
    } else if (hasRealAudio && audioEl) {
      playRealAudioAt(audioEl.currentTime);
    } else {
      playSegment(viewState.activeSeg);
    }
  });

  container.querySelector('#btn-listen-back5')?.addEventListener('click', () => {
    if (audioEl) audioEl.currentTime = Math.max(0, (audioEl.currentTime || 0) - 5);
  });

  container.querySelector('#btn-listen-fwd5')?.addEventListener('click', () => {
    if (audioEl) audioEl.currentTime = Math.min(audioEl.duration || 999, (audioEl.currentTime || 0) + 5);
  });

  container.querySelector('#btn-listen-prev')?.addEventListener('click', () => {
    playSegment(Math.max(0, viewState.activeSeg - 1));
  });

  container.querySelector('#btn-listen-next')?.addEventListener('click', () => {
    playSegment(Math.min(segments.length - 1, viewState.activeSeg + 1));
  });

  container.querySelector('#btn-listen-loop')?.addEventListener('click', () => {
    viewState.loopSingle = !viewState.loopSingle;
    showToast(viewState.loopSingle ? `已开启单句复读（第 ${viewState.activeSeg + 1} 句）` : '已关闭单句复读');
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
      if (audioEl) audioEl.playbackRate = viewState.speed;
      showToast(`倍速已切换为 ${viewState.speed}x`);
      container.querySelectorAll('[data-listen-speed]').forEach((b) => {
        const active = Number(b.getAttribute('data-listen-speed')) === viewState.speed;
        b.classList.toggle('btn-primary', active);
        b.classList.toggle('btn-subtle', !active);
      });
    });
  });

  function renderTranscriptPanel() {
    const panel = container.querySelector('#listen-transcript-panel');
    if (!panel) return;
    if (viewState.subtitleMode === 'blind') {
      panel.innerHTML = `<div class="blind-placeholder">
        <div style="font-weight:620;color:var(--text-primary);margin-bottom:6px;" id="blind-live-status">${
          viewState.playing
            ? `原版人声播放中 · 当前第 ${viewState.activeSeg + 1} / ${segments.length} 句`
            : `点击「开始播放」收听原版${escapeHtml(meta.cn)}考试人声录音`
        }</div>
        <div>仿真考场先盲听做右侧 ${escapeHtml(current.q_range || '')} 题，交卷后自动展开双语原文并支持点击原声复听证据句。</div>
      </div>`;
    } else {
      panel.innerHTML = `<div class="transcript-list">
        ${segments
          .map(
            (seg, idx) => `
              <div class="transcript-seg ${idx === viewState.activeSeg && viewState.playing ? 'is-playing' : ''}" data-seg-idx="${idx}" role="button" tabindex="0">
                <div class="seg-head">
                  <span>#${idx + 1} · ${escapeHtml(seg.speaker || 'Audio')}</span>
                  <span class="tabular">${typeof seg.start === 'number' ? formatClock(seg.start) : ''}</span>
                </div>
                <div class="seg-en">${highlightSignals(seg.en, seg.signals)}</div>
                ${viewState.subtitleMode === 'bilingual' && seg.cn ? `<div class="seg-cn">${escapeHtml(seg.cn)}</div>` : ''}
              </div>
            `
          )
          .join('')}
      </div>`;
      panel.querySelectorAll('.transcript-seg').forEach((el) => {
        el.addEventListener('click', () => {
          playSegment(Number(el.getAttribute('data-seg-idx')));
        });
      });
    }
    container.querySelectorAll('[data-sub-mode]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-sub-mode') === viewState.subtitleMode));
    });
  }

  container.querySelectorAll('[data-sub-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.subtitleMode = btn.getAttribute('data-sub-mode');
      renderTranscriptPanel();
    });
  });

  container.querySelectorAll('.transcript-seg').forEach((el) => {
    el.addEventListener('click', () => {
      playSegment(Number(el.getAttribute('data-seg-idx')));
    });
  });

  container.querySelector('#btn-toggle-stems')?.addEventListener('click', () => {
    viewState.hideStems = !viewState.hideStems;
    const toggleBtn = container.querySelector('#btn-toggle-stems');
    if (toggleBtn) {
      toggleBtn.classList.toggle('btn-primary', viewState.hideStems);
      toggleBtn.classList.toggle('btn-subtle', !viewState.hideStems);
      toggleBtn.textContent = viewState.hideStems ? '仿真仅看选项：开' : '隐藏题干';
    }
    for (const q of current.questions) {
      const span = container.querySelector(`[data-stem-q="${q.number}"]`);
      if (span) {
        span.innerHTML = !viewState.hideStems
          ? escapeHtml(q.question || `Question ${q.number}`)
          : '<span style="color:var(--text-tertiary);font-weight:400;">（仿真模式：请结合原声末尾提问作答）</span>';
      }
    }
  });

  container.querySelectorAll('[data-lq-num]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const num = Number(btn.getAttribute('data-lq-num'));
      const opt = btn.getAttribute('data-lq-opt');
      if (!viewState.answers[current.id]) viewState.answers[current.id] = {};
      viewState.answers[current.id][num] = opt;
      container.querySelectorAll(`.quiz-opt[data-lq-num="${num}"]`).forEach((b) => {
        b.classList.toggle('is-selected', b.getAttribute('data-lq-opt') === opt);
      });
    });
  });

  container.querySelector('#btn-listen-submit')?.addEventListener('click', () => {
    stopPlayback(false);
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
    showToast(`交卷完成：${correct} / ${current.questions.length}，已展开双语字幕复盘`);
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
        renderTranscriptPanel();
      }
      playSegment(idx);
    });
  });

  ctx.setKeyHandler((e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === ' ') {
      if (e.target?.tagName === 'BUTTON' || e.target?.tagName === 'INPUT') return;
      e.preventDefault();
      if (viewState.playing) stopPlayback();
      else if (hasRealAudio && audioEl) playRealAudioAt(audioEl.currentTime);
      else playSegment(viewState.activeSeg);
    }
  });
}
