/**
 * Shared utility helpers: HTML escaping, speech synthesis (en-US / en-GB),
 * date formatting, toast notifications, and file downloads.
 */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function wordKey(word) {
  return String(word || '').trim().toLowerCase();
}

export function getTodayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysUntil(isoDateStr) {
  if (!isoDateStr) return 0;
  const parts = isoDateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0;
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.ceil((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
}

export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = String(Math.floor(safe / 60)).padStart(2, '0');
  const secs = String(safe % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function formatDateTime(ts) {
  try {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${day} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

export function countEnglishWords(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) return 0;
  const matches = cleaned.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g);
  return matches ? matches.length : 0;
}

export function showToast(message, durationMs = 2400) {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  stack.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    window.setTimeout(() => el.remove(), 200);
  }, durationMs);
}

export function downloadTextFile(filename, content, mimeType = 'application/json;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  } catch {
    return false;
  }
}

export const SUPPORTS_SPEECH =
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  typeof SpeechSynthesisUtterance !== 'undefined';

let cachedVoices = [];
if (SUPPORTS_SPEECH) {
  const loadVoices = () => {
    try {
      cachedVoices = window.speechSynthesis.getVoices() || [];
    } catch {
      cachedVoices = [];
    }
  };
  loadVoices();
  if ('onvoiceschanged' in window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = loadVoices;
  }
}

const PREFERRED_VOICE_PATTERNS = [
  /samantha/i,
  /daniel/i,
  /alex/i,
  /ava/i,
  /allison/i,
  /karen/i,
  /moira/i,
  /serena/i,
  /natural/i,
  /enhanced/i,
  /premium/i,
  /microsoft\s+(aria|jenny|guy|sonia|libby|zira|david|hazel|george)/i
];

function scoreVoice(voice, accent) {
  const vLang = String(voice.lang || '').toLowerCase().replace('_', '-');
  const target = String(accent || 'en-US').toLowerCase().replace('_', '-');
  const targetBase = target.slice(0, 2);
  if (!vLang.startsWith(targetBase)) return -1;

  let score = 0;
  // Strongly prefer local on-device voices so Chrome never hangs on unreachable cloud TTS
  if (voice.localService) score += 100;
  if (vLang === target) score += 50;
  else if (vLang.startsWith(target)) score += 40;
  else score += 15;

  if (PREFERRED_VOICE_PATTERNS.some((re) => re.test(voice.name || ''))) {
    score += 20;
  }
  // Penalize Chrome remote Google voices that hang silently when Google TTS is blocked
  if (!voice.localService && /google/i.test(voice.name || '')) {
    score -= 40;
  }
  return score;
}

function pickVoice(accent = 'en-US') {
  if (SUPPORTS_SPEECH) {
    const fresh = window.speechSynthesis.getVoices() || [];
    if (fresh.length) cachedVoices = fresh;
  }
  let best = null;
  let bestScore = -1;
  for (const v of cachedVoices) {
    const sc = scoreVoice(v, accent);
    if (sc > bestScore) {
      bestScore = sc;
      best = v;
    }
  }
  return best;
}

function sanitizeForSpeech(raw) {
  return String(raw || '')
    .replace(/\s*\/\s*/g, ', ')
    .replace(/\bsth\.?/gi, 'something')
    .replace(/\bsb\.?/gi, 'somebody')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildAudioSources(cleanText, accent) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return [];
  if (!cleanText || cleanText.length > 220) return [];

  const isUk = String(accent || 'en-US').toLowerCase().startsWith('en-gb');
  const enc = encodeURIComponent(cleanText);
  const youdaoUrl = `https://dict.youdao.com/dictvoice?audio=${enc}&type=${isUk ? 1 : 2}`;
  const baiduUrl = `https://fanyi.baidu.com/gettts?lan=${isUk ? 'uk' : 'en'}&text=${enc}&spd=3&source=web`;

  const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
  const isWordOrShortPhrase = wordCount <= 4 && cleanText.length <= 45 && !/[.?!;]/.test(cleanText);

  return isWordOrShortPhrase ? [youdaoUrl, baiduUrl] : [baiduUrl];
}

let speechSeq = 0;
let activeAudio = null;
let activeUtterance = null;
let activeTriggerEl = null;
let activeTimer = null;

function clearActiveVisual() {
  if (activeTriggerEl) {
    activeTriggerEl.classList.remove('is-speaking');
    activeTriggerEl = null;
  }
}

function clearPendingTimer() {
  if (activeTimer) {
    window.clearTimeout(activeTimer);
    activeTimer = null;
  }
}

function getSharedAudio() {
  if (!activeAudio && typeof Audio !== 'undefined') {
    activeAudio = new Audio();
    activeAudio.preload = 'auto';
  }
  return activeAudio;
}

export function stopSpeech() {
  speechSeq += 1;
  clearPendingTimer();
  clearActiveVisual();
  activeUtterance = null;

  if (activeAudio) {
    try {
      activeAudio.onplaying = null;
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause();
    } catch {
      // Ignore
    }
  }

  if (SUPPORTS_SPEECH) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore
    }
  }
}

function speakWithWebSpeech(cleanText, { accent, rate, seq, allowDefaultRetry, onEnd, onError }) {
  if (!SUPPORTS_SPEECH) {
    if (seq === speechSeq) {
      clearActiveVisual();
      showToast('当前无法播放语音，请检查网络连接或系统音量');
      if (onError) onError();
    }
    return false;
  }

  const synth = window.speechSynthesis;
  const startUtterance = () => {
    if (seq !== speechSeq) return;
    try {
      if (synth.paused) synth.resume();
      const utter = new SpeechSynthesisUtterance(cleanText);
      utter.lang = accent;
      utter.rate = Math.min(1.8, Math.max(0.5, rate));
      utter.volume = 1.0;

      if (allowDefaultRetry) {
        const voice = pickVoice(accent);
        if (voice) utter.voice = voice;
      }

      // Pin utterance reference to prevent premature Chromium GC
      activeUtterance = utter;
      let started = false;
      let settled = false;

      const watchdog = window.setTimeout(() => {
        if (seq !== speechSeq || started || settled) return;
        settled = true;
        try {
          synth.cancel();
        } catch {
          // Ignore
        }
        if (allowDefaultRetry) {
          // Retry once without pinning a specific voice (lets OS default engine speak)
          speakWithWebSpeech(cleanText, {
            accent,
            rate,
            seq,
            allowDefaultRetry: false,
            onEnd,
            onError
          });
        } else {
          clearActiveVisual();
          showToast('当前浏览器暂无可用英文语音包，请检查网络或切换浏览器');
          if (onError) onError();
        }
      }, 1500);

      utter.onstart = () => {
        if (seq !== speechSeq) return;
        started = true;
        window.clearTimeout(watchdog);
      };

      utter.onend = () => {
        window.clearTimeout(watchdog);
        if (seq !== speechSeq || settled) return;
        settled = true;
        activeUtterance = null;
        clearActiveVisual();
        if (onEnd) onEnd();
      };

      utter.onerror = (evt) => {
        window.clearTimeout(watchdog);
        if (seq !== speechSeq || settled) return;
        if (evt && (evt.error === 'interrupted' || evt.error === 'canceled')) return;
        settled = true;
        activeUtterance = null;
        if (allowDefaultRetry) {
          speakWithWebSpeech(cleanText, {
            accent,
            rate,
            seq,
            allowDefaultRetry: false,
            onEnd,
            onError
          });
        } else {
          clearActiveVisual();
          showToast('语音播放失败，请检查网络连接或设备音量');
          if (onError) onError();
        }
      };

      synth.speak(utter);
    } catch {
      if (seq === speechSeq) {
        clearActiveVisual();
        if (onError) onError();
      }
    }
  };

  try {
    if (synth.speaking || synth.pending) {
      synth.cancel();
      // Avoid Chromium race where cancel() immediately followed by speak() drops the new utterance
      activeTimer = window.setTimeout(startUtterance, 45);
    } else {
      startUtterance();
    }
    return true;
  } catch {
    if (seq === speechSeq) {
      clearActiveVisual();
      if (onError) onError();
    }
    return false;
  }
}

export function speakText(
  text,
  { accent = 'en-US', rate = 0.95, onEnd = null, onError = null, triggerEl = null } = {}
) {
  const cleanText = sanitizeForSpeech(text);
  if (!cleanText) {
    if (onError) onError();
    return false;
  }

  stopSpeech();
  const seq = speechSeq;

  if (triggerEl && triggerEl.classList) {
    activeTriggerEl = triggerEl;
    triggerEl.classList.add('is-speaking');
  }

  const sources = buildAudioSources(cleanText, accent);
  const audio = getSharedAudio();

  if (!sources.length || !audio) {
    return speakWithWebSpeech(cleanText, {
      accent,
      rate,
      seq,
      allowDefaultRetry: true,
      onEnd,
      onError
    });
  }

  let srcIdx = 0;

  const tryNextAudio = () => {
    if (seq !== speechSeq) return;
    clearPendingTimer();

    if (srcIdx >= sources.length) {
      speakWithWebSpeech(cleanText, {
        accent,
        rate,
        seq,
        allowDefaultRetry: true,
        onEnd,
        onError
      });
      return;
    }

    const url = sources[srcIdx++];
    let started = false;

    const failAndFallback = () => {
      if (seq !== speechSeq || started) return;
      clearPendingTimer();
      audio.onplaying = null;
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
      } catch {
        // Ignore
      }
      tryNextAudio();
    };

    audio.onplaying = () => {
      if (seq !== speechSeq) return;
      started = true;
      clearPendingTimer();
    };

    audio.onended = () => {
      if (seq !== speechSeq) return;
      clearPendingTimer();
      clearActiveVisual();
      if (onEnd) onEnd();
    };

    audio.onerror = failAndFallback;

    // Timeout guard if a CDN stalls or is blocked by firewall
    activeTimer = window.setTimeout(failAndFallback, 2600);

    try {
      audio.src = url;
      audio.playbackRate = Math.min(1.5, Math.max(0.65, rate));
      if ('preservesPitch' in audio) audio.preservesPitch = true;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(failAndFallback);
      }
    } catch {
      failAndFallback();
    }
  };

  tryNextAudio();
  return true;
}

export function playSoftChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.48);
  } catch {
    // Ignore audio context block
  }
}
