/**
 * Editorial Motion, Materiality, Circadian Desk Lighting & Exam Ritual Engine.
 * - #1 Native View Transitions API wrapper + CET-4/CET-6 circular accent ripple
 * - #6 Pointer & gentle tilt warm specular sheen (--mx / --my)
 * - #8a Circadian desk ambient lighting tint (morning / day / dusk / night)
 * - #9a Skippable 1.8s minimal aperture ritual when entering timed exams
 */

const CIRCADIAN_STORAGE_KEY = 'cet_circadian_lighting_v1';

export function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// =========================================================================
// #1 Native View Transitions & Dual-Track Radial Sweep
// =========================================================================

export async function runViewTransition(updateDomFn, { originEvent = null, kind = 'fade' } = {}) {
  if (typeof updateDomFn !== 'function') return;
  const reduced = prefersReducedMotion();
  const root = document.documentElement;

  if (reduced || typeof document.startViewTransition !== 'function') {
    await updateDomFn();
    return;
  }

  let x = window.innerWidth * 0.5;
  let y = 32;
  if (originEvent && typeof originEvent.clientX === 'number' && typeof originEvent.clientY === 'number') {
    x = originEvent.clientX;
    y = originEvent.clientY;
  } else if (originEvent && originEvent.currentTarget && typeof originEvent.currentTarget.getBoundingClientRect === 'function') {
    const r = originEvent.currentTarget.getBoundingClientRect();
    x = r.left + r.width / 2;
    y = r.top + r.height / 2;
  }
  const maxR = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  root.style.setProperty('--vt-x', `${Math.round(x)}px`);
  root.style.setProperty('--vt-y', `${Math.round(y)}px`);
  root.style.setProperty('--vt-r', `${Math.ceil(maxR)}px`);
  root.setAttribute('data-vt-kind', kind);

  try {
    const transition = document.startViewTransition(async () => {
      await updateDomFn();
    });
    await transition.finished;
  } catch {
    // Fallback if transition is aborted by another rapid click
  } finally {
    root.removeAttribute('data-vt-kind');
  }
}

export function triggerTrackRipple(nextTrack, originEl = null) {
  if (prefersReducedMotion()) return;
  const existing = document.getElementById('track-ripple-overlay');
  if (existing) existing.remove();

  let cx = 120;
  let cy = 92;
  if (originEl && typeof originEl.getBoundingClientRect === 'function') {
    const r = originEl.getBoundingClientRect();
    cx = r.left + r.width / 2;
    cy = r.top + r.height / 2;
  }

  const el = document.createElement('div');
  el.id = 'track-ripple-overlay';
  el.className = `track-ripple-overlay track-ripple-overlay--${nextTrack === 'cet4' ? 'cet4' : 'cet6'}`;
  el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('--ripple-x', `${Math.round(cx)}px`);
  el.style.setProperty('--ripple-y', `${Math.round(cy)}px`);
  document.body.appendChild(el);

  window.setTimeout(() => el.remove(), 580);
}

// =========================================================================
// #6 Warm Editorial Specular Sheen (--mx / --my)
// =========================================================================

const SHEEN_SELECTOR =
  '.has-sheen, .flashcard-card, .sight-card, .countdown-card, .stat-card, .zone-card, .poster-preview-wrap, .seal-card';

let sheenInitialized = false;

export function initSpecularSheen() {
  if (sheenInitialized) return;
  sheenInitialized = true;
  if (prefersReducedMotion()) return;

  let activeCard = null;
  let pendingX = 0;
  let pendingY = 0;
  let rafId = 0;

  const commit = () => {
    rafId = 0;
    if (!activeCard || !activeCard.isConnected) return;
    const rect = activeCard.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xPct = Math.min(100, Math.max(0, ((pendingX - rect.left) / rect.width) * 100));
    const yPct = Math.min(100, Math.max(0, ((pendingY - rect.top) / rect.height) * 100));
    activeCard.style.setProperty('--mx', `${xPct.toFixed(1)}%`);
    activeCard.style.setProperty('--my', `${yPct.toFixed(1)}%`);
  };

  document.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      const target = e.target instanceof Element ? e.target.closest(SHEEN_SELECTOR) : null;
      if (target !== activeCard) {
        if (activeCard) activeCard.classList.remove('is-sheen-active');
        activeCard = target;
        if (activeCard) activeCard.classList.add('is-sheen-active');
      }
      if (!activeCard) return;
      pendingX = e.clientX;
      pendingY = e.clientY;
      if (!rafId) {
        rafId = window.requestAnimationFrame(commit);
      }
    },
    { passive: true }
  );

  document.addEventListener(
    'pointerleave',
    () => {
      if (activeCard) {
        activeCard.classList.remove('is-sheen-active');
        activeCard = null;
      }
    },
    { passive: true }
  );

  // Passive gentle tilt sheen for mobile devices that expose orientation without prompts
  if (typeof window.DeviceOrientationEvent !== 'undefined' && typeof window.DeviceOrientationEvent.requestPermission !== 'function') {
    let tiltRaf = 0;
    let lastGamma = 0;
    let lastBeta = 45;
    window.addEventListener(
      'deviceorientation',
      (e) => {
        if (typeof e.gamma !== 'number' || typeof e.beta !== 'number') return;
        lastGamma = Math.max(-35, Math.min(35, e.gamma));
        lastBeta = Math.max(10, Math.min(80, e.beta));
        if (tiltRaf) return;
        tiltRaf = window.requestAnimationFrame(() => {
          tiltRaf = 0;
          const x = (50 + (lastGamma / 35) * 26).toFixed(1);
          const y = (38 + ((lastBeta - 45) / 35) * 24).toFixed(1);
          document.documentElement.style.setProperty('--tilt-mx', `${x}%`);
          document.documentElement.style.setProperty('--tilt-my', `${y}%`);
        });
      },
      { passive: true }
    );
  }
}

// =========================================================================
// #8a Circadian Desk Ambient Lighting
// =========================================================================

const DAYPHASE_META = {
  morning: { id: 'morning', label: '晨雾微青 · 清晨书桌', range: '05:00 – 10:59' },
  day: { id: 'day', label: '午后暖白 · 明澈日光', range: '11:00 – 16:59' },
  dusk: { id: 'dusk', label: '傍晚琥珀 · 落日余晖', range: '17:00 – 20:59' },
  night: { id: 'night', label: '深夜台灯 · 暖光护眼', range: '21:00 – 04:59' }
};

export function getDayPhase(date = new Date()) {
  const h = date.getHours();
  if (h >= 5 && h < 11) return DAYPHASE_META.morning;
  if (h >= 11 && h < 17) return DAYPHASE_META.day;
  if (h >= 17 && h < 21) return DAYPHASE_META.dusk;
  return DAYPHASE_META.night;
}

export function isCircadianEnabled() {
  try {
    return localStorage.getItem(CIRCADIAN_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setCircadianEnabled(enabled) {
  try {
    localStorage.setItem(CIRCADIAN_STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // ignore storage errors
  }
  applyCircadianLighting();
}

export function applyCircadianLighting() {
  const root = document.documentElement;
  if (!isCircadianEnabled()) {
    root.removeAttribute('data-dayphase');
    return null;
  }
  const phase = getDayPhase();
  root.setAttribute('data-dayphase', phase.id);
  return phase;
}

let circadianIntervalId = null;

export function initCircadianLighting() {
  applyCircadianLighting();
  if (!circadianIntervalId) {
    circadianIntervalId = window.setInterval(applyCircadianLighting, 10 * 60 * 1000);
  }
}

// =========================================================================
// #9a Exam Entry Aperture Ritual (Skippable 1.8s Visual Ceremony)
// =========================================================================

let activeRitualCleanup = null;

export function playExamEntryRitual({ title = '静心入座 · 模考开始', subtitle = '专注当下，稳步作答', durationMs = 1750, onComplete = null } = {}) {
  if (typeof activeRitualCleanup === 'function') {
    activeRitualCleanup(false);
  }

  if (prefersReducedMotion()) {
    if (typeof onComplete === 'function') onComplete();
    return;
  }

  const overlay = document.createElement('div');
  overlay.id = 'exam-ritual-overlay';
  overlay.className = 'exam-ritual-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', title);

  overlay.innerHTML = `
    <div class="exam-ritual-aperture" aria-hidden="true">
      <svg class="exam-ritual-ring" viewBox="0 0 180 180" fill="none">
        <circle class="exam-ritual-ring-outer" cx="90" cy="90" r="82"/>
        <circle class="exam-ritual-ring-inner" cx="90" cy="90" r="64"/>
      </svg>
    </div>
    <div class="exam-ritual-copy">
      <div class="exam-ritual-kicker">FOCUS RITUAL</div>
      <div class="exam-ritual-title"></div>
      <div class="exam-ritual-sub"></div>
      <button type="button" class="exam-ritual-skip" id="btn-exam-ritual-skip">点击跳过</button>
    </div>
  `;

  const titleEl = overlay.querySelector('.exam-ritual-title');
  const subEl = overlay.querySelector('.exam-ritual-sub');
  if (titleEl) titleEl.textContent = title;
  if (subEl) subEl.textContent = subtitle;

  document.body.appendChild(overlay);

  let finished = false;
  let exitTimer = null;
  let endTimer = null;

  const finish = (runCb = true) => {
    if (finished) return;
    finished = true;
    if (exitTimer) window.clearTimeout(exitTimer);
    if (endTimer) window.clearTimeout(endTimer);
    document.removeEventListener('keydown', onKey);
    activeRitualCleanup = null;
    overlay.classList.add('is-leaving');
    window.setTimeout(() => overlay.remove(), 240);
    if (runCb && typeof onComplete === 'function') {
      onComplete();
    }
  };

  const onKey = (e) => {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      finish(true);
    }
  };

  activeRitualCleanup = finish;
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', () => finish(true));

  exitTimer = window.setTimeout(() => {
    overlay.classList.add('is-settling');
  }, Math.max(400, durationMs - 320));

  endTimer = window.setTimeout(() => {
    finish(true);
  }, durationMs);
}
