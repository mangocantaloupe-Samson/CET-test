/**
 * Dual-Track Persistent localStorage Store for CET-4 & CET-6 Study Platform.
 * Independently tracks CET-4 and CET-6 Ebbinghaus SRS, personal notebooks,
 * reading scores & mistakes, writing/translation history, listening attempts,
 * and translation sight-drill mastery, while sharing global UI preferences,
 * exam countdown, Pomodoro settings, and combined daily heatmap / streaks.
 * Automatically migrates legacy cet6_studio_state_v2 data into tracks.cet6.
 */

import { getTodayKey, wordKey } from './utils.js';

const STORAGE_KEY = 'cet_studio_state_v3';
const LEGACY_V2_KEY = 'cet6_studio_state_v2';
const LEGACY_V1_KEY = 'cet_study_progress_v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const EBBINGHAUS_DAYS = [1, 2, 4, 7, 15, 30];

export const TRACK_META = {
  cet4: {
    id: 'cet4',
    code: 'C4',
    short: 'CET-4',
    cn: '四级',
    full: '大学英语四级（CET-4）',
    badge: 'CET-4 四级专区',
    dataBase: './data/cet4'
  },
  cet6: {
    id: 'cet6',
    code: 'C6',
    short: 'CET-6',
    cn: '六级',
    full: '大学英语六级（CET-6）',
    badge: 'CET-6 六级专区',
    dataBase: './data'
  }
};

function computeDefaultExamDate() {
  const now = new Date();
  const year = now.getFullYear();
  const june = new Date(year, 5, 13);
  const dec = new Date(year, 11, 12);
  if (now < june) return `${year}-06-13`;
  if (now < dec) return `${year}-12-12`;
  return `${year + 1}-06-12`;
}

function createEmptyTrackState() {
  return {
    srs: {},
    notebook: {},
    dailyActivity: {},
    readingProgress: {},
    readingMistakes: [],
    writingHistory: [],
    listeningProgress: {},
    translationDrill: {},
    translationQuizBestCombo: 0
  };
}

function normalizeTrackState(raw) {
  const base = createEmptyTrackState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    srs: raw.srs && typeof raw.srs === 'object' ? raw.srs : {},
    notebook: raw.notebook && typeof raw.notebook === 'object' ? raw.notebook : {},
    dailyActivity: raw.dailyActivity && typeof raw.dailyActivity === 'object' ? raw.dailyActivity : {},
    readingProgress: raw.readingProgress && typeof raw.readingProgress === 'object' ? raw.readingProgress : {},
    readingMistakes: Array.isArray(raw.readingMistakes) ? raw.readingMistakes : [],
    writingHistory: Array.isArray(raw.writingHistory) ? raw.writingHistory : [],
    listeningProgress: raw.listeningProgress && typeof raw.listeningProgress === 'object' ? raw.listeningProgress : {},
    translationDrill: raw.translationDrill && typeof raw.translationDrill === 'object' ? raw.translationDrill : {},
    translationQuizBestCombo: Number(raw.translationQuizBestCombo) || 0
  };
}

function detectInitialTrack() {
  try {
    const q = new URLSearchParams(window.location.search).get('track');
    if (q === 'cet4' || q === 'cet6') return q;
  } catch {
    // Ignore
  }
  const attr = document.documentElement.getAttribute('data-track');
  if (attr === 'cet4' || attr === 'cet6') return attr;
  return 'cet4';
}

function createDefaultState() {
  return {
    version: 3,
    activeTrack: detectInitialTrack(),
    theme: document.documentElement.getAttribute('data-theme') || 'light',
    accent: 'en-US',
    examDate: computeDefaultExamDate(),
    pomodoro: { focusMin: 25, breakMin: 5 },
    readingPrefs: { fontSize: 17, lineHeight: 1.82 },
    tracks: {
      cet4: createEmptyTrackState(),
      cet6: createEmptyTrackState()
    }
  };
}

class StudyStore {
  constructor() {
    this.state = this._load();
    this.listeners = new Set();
    document.documentElement.setAttribute('data-track', this.state.activeTrack);
  }

  _load() {
    const base = createDefaultState();
    let urlTrack = null;
    try {
      const q = new URLSearchParams(window.location.search).get('track');
      if (q === 'cet4' || q === 'cet6') urlTrack = q;
    } catch {
      // Ignore
    }

    try {
      const rawV3 = localStorage.getItem(STORAGE_KEY);
      if (rawV3) {
        const parsed = JSON.parse(rawV3);
        if (parsed && typeof parsed === 'object') {
          const activeTrack =
            urlTrack || (parsed.activeTrack === 'cet4' || parsed.activeTrack === 'cet6' ? parsed.activeTrack : base.activeTrack);
          return {
            ...base,
            ...parsed,
            version: 3,
            activeTrack,
            pomodoro: { ...base.pomodoro, ...(parsed.pomodoro || {}) },
            readingPrefs: { ...base.readingPrefs, ...(parsed.readingPrefs || {}) },
            tracks: {
              cet4: normalizeTrackState(parsed.tracks?.cet4),
              cet6: normalizeTrackState(parsed.tracks?.cet6)
            }
          };
        }
      }

      // Migrate v2 (CET-6 single-track) into tracks.cet6 seamlessly
      const rawV2 = localStorage.getItem(LEGACY_V2_KEY);
      if (rawV2) {
        const p2 = JSON.parse(rawV2);
        if (p2 && typeof p2 === 'object') {
          return {
            ...base,
            version: 3,
            activeTrack: urlTrack || 'cet6',
            theme: ['light', 'dark', 'paper'].includes(p2.theme) ? p2.theme : base.theme,
            accent: p2.accent === 'en-GB' ? 'en-GB' : 'en-US',
            examDate: /^\d{4}-\d{2}-\d{2}$/.test(p2.examDate || '') ? p2.examDate : base.examDate,
            pomodoro: { ...base.pomodoro, ...(p2.pomodoro || {}) },
            readingPrefs: { ...base.readingPrefs, ...(p2.readingPrefs || {}) },
            tracks: {
              cet4: createEmptyTrackState(),
              cet6: normalizeTrackState(p2)
            }
          };
        }
      }

      // Migrate v1 vocabulary progress into tracks.cet6 if present
      const legacyRaw = localStorage.getItem(LEGACY_V1_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        const now = Date.now();
        if (legacy && typeof legacy === 'object') {
          for (const [k, v] of Object.entries(legacy)) {
            if (v && v.mastered) {
              base.tracks.cet6.srs[k] = {
                level: 'mastered',
                reps: 1,
                intervalDays: 1,
                nextReviewAt: now + DAY_MS,
                lastReviewedAt: now
              };
            }
            if (v && v.notebook) {
              base.tracks.cet6.notebook[k] = {
                word: k,
                phonetic: '',
                meaning: '',
                tag: '生词本',
                source: '词汇复习',
                addedAt: now
              };
            }
          }
        }
      }
    } catch {
      // Fall back cleanly
    }
    return base;
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore quota / private browsing errors
    }
    this.listeners.forEach((fn) => fn(this.state));
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ---- Active Track Accessors ----

  get track() {
    return this.state.activeTrack === 'cet4' ? 'cet4' : 'cet6';
  }

  get trackMeta() {
    return TRACK_META[this.track];
  }

  get current() {
    return this.state.tracks[this.track];
  }

  getTrackState(trackId = this.track) {
    return this.state.tracks[trackId === 'cet4' ? 'cet4' : 'cet6'];
  }

  setTrack(trackId) {
    if (trackId !== 'cet4' && trackId !== 'cet6') return false;
    if (this.state.activeTrack === trackId) return false;
    this.state.activeTrack = trackId;
    document.documentElement.setAttribute('data-track', trackId);
    this._save();
    return true;
  }

  // ---- Global Preferences ----

  setTheme(theme) {
    if (!['light', 'dark', 'paper'].includes(theme)) return;
    this.state.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    this._save();
  }

  setAccent(accent) {
    if (accent !== 'en-US' && accent !== 'en-GB') return;
    this.state.accent = accent;
    this._save();
  }

  setExamDate(isoDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return;
    this.state.examDate = isoDate;
    this._save();
  }

  setPomodoroPreset(focusMin, breakMin) {
    this.state.pomodoro = {
      focusMin: Math.max(1, Math.min(120, Number(focusMin) || 25)),
      breakMin: Math.max(1, Math.min(60, Number(breakMin) || 5))
    };
    this._save();
  }

  setReadingPrefs(patch) {
    this.state.readingPrefs = { ...this.state.readingPrefs, ...patch };
    this._save();
  }

  // ---- Daily Activity, Heatmap & Streak ----

  _bumpToday(kind, amount = 1) {
    const today = getTodayKey();
    const t = this.current;
    const cur = t.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0, phrases: 0 };
    cur[kind] = (cur[kind] || 0) + amount;
    t.dailyActivity[today] = cur;
  }

  recordActivity(kind, amount = 1) {
    this._bumpToday(kind, amount);
    this._save();
  }

  getTodayStats(trackId = this.track) {
    const today = getTodayKey();
    const t = this.getTrackState(trackId);
    return t.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0, phrases: 0 };
  }

  getCombinedDailyActivity() {
    const merged = {};
    for (const tid of ['cet4', 'cet6']) {
      const map = this.state.tracks[tid]?.dailyActivity || {};
      for (const [dateKey, rec] of Object.entries(map)) {
        if (!merged[dateKey]) {
          merged[dateKey] = { words: 0, readings: 0, writings: 0, listenings: 0, phrases: 0 };
        }
        merged[dateKey].words += rec.words || 0;
        merged[dateKey].readings += rec.readings || 0;
        merged[dateKey].writings += rec.writings || 0;
        merged[dateKey].listenings += rec.listenings || 0;
        merged[dateKey].phrases += rec.phrases || 0;
      }
    }
    return merged;
  }

  getStreakDays(combined = true) {
    const map = combined ? this.getCombinedDailyActivity() : this.current.dailyActivity || {};
    const hasActivity = (key) => {
      const a = map[key];
      return Boolean(a && (a.words || a.readings || a.writings || a.listenings || a.phrases));
    };

    let streak = 0;
    const cursor = new Date();
    const todayKey = getTodayKey(cursor);
    if (!hasActivity(todayKey)) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (hasActivity(getTodayKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  getHeatmapDays(numDays = 84) {
    const map = this.getCombinedDailyActivity();
    const days = [];
    const now = new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    for (let i = numDays - 1; i >= 0; i -= 1) {
      const d = new Date(base.getTime() - i * DAY_MS);
      const key = getTodayKey(d);
      const rec = map[key] || { words: 0, readings: 0, writings: 0, listenings: 0, phrases: 0 };
      const score =
        (rec.words || 0) +
        (rec.phrases || 0) +
        (rec.readings || 0) * 5 +
        (rec.listenings || 0) * 4 +
        (rec.writings || 0) * 6;
      let level = 0;
      if (score >= 25) level = 4;
      else if (score >= 12) level = 3;
      else if (score >= 5) level = 2;
      else if (score >= 1) level = 1;
      days.push({ date: key, score, level, rec });
    }
    return days;
  }

  // ---- Ebbinghaus SRS Vocabulary (Per Track) ----

  getWordSrs(word, trackId = this.track) {
    return this.getTrackState(trackId).srs[wordKey(word)] || null;
  }

  isWordDue(word, now = Date.now(), trackId = this.track) {
    const rec = this.getWordSrs(word, trackId);
    if (!rec) return false;
    return rec.level === 'unknown' || rec.nextReviewAt <= now;
  }

  rateWord(word, rating) {
    const key = wordKey(word);
    if (!key) return null;
    const now = Date.now();
    const prev = this.current.srs[key] || { level: 'new', reps: 0, intervalDays: 0 };

    let next;
    if (rating === 'unknown') {
      next = {
        level: 'unknown',
        reps: 0,
        intervalDays: 0,
        nextReviewAt: now + 10 * 60 * 1000,
        lastReviewedAt: now
      };
    } else if (rating === 'fuzzy') {
      const intervalDays = prev.intervalDays >= 1 ? Math.min(4, Math.round(prev.intervalDays * 1.5)) : 1;
      next = {
        level: 'fuzzy',
        reps: Math.max(1, prev.reps || 0),
        intervalDays,
        nextReviewAt: now + intervalDays * DAY_MS,
        lastReviewedAt: now
      };
    } else {
      const nextReps = prev.level === 'mastered' ? (prev.reps || 0) + 1 : 1;
      const intervalDays = EBBINGHAUS_DAYS[Math.min(nextReps - 1, EBBINGHAUS_DAYS.length - 1)];
      next = {
        level: 'mastered',
        reps: nextReps,
        intervalDays,
        nextReviewAt: now + intervalDays * DAY_MS,
        lastReviewedAt: now
      };
    }

    this.current.srs[key] = next;
    this._bumpToday('words', 1);
    this._save();
    return next;
  }

  restoreWordSrs(word, prevSnapshot) {
    const key = wordKey(word);
    if (!key) return;
    if (prevSnapshot && typeof prevSnapshot === 'object') {
      this.current.srs[key] = { ...prevSnapshot };
    } else {
      delete this.current.srs[key];
    }
    this._save();
  }

  getDueReviewQueue(wordsList, now = Date.now(), trackId = this.track) {
    const due = [];
    const fresh = [];
    for (const item of wordsList) {
      const rec = this.getWordSrs(item.word, trackId);
      if (!rec) {
        fresh.push(item);
      } else if (rec.level === 'unknown' || rec.nextReviewAt <= now) {
        due.push({ item, priority: rec.level === 'unknown' ? 0 : 1, nextReviewAt: rec.nextReviewAt || 0 });
      }
    }
    due.sort((a, b) => a.priority - b.priority || a.nextReviewAt - b.nextReviewAt);
    return {
      dueWords: due.map((d) => d.item),
      newWords: fresh
    };
  }

  // ---- Personal Vocabulary Notebook (Per Track) ----

  isInNotebook(word) {
    return Boolean(this.current.notebook[wordKey(word)]);
  }

  addToNotebook({ word, phonetic = '', meaning = '', tag = '生词本', source = '核心词库' }) {
    const key = wordKey(word);
    if (!key) return false;
    const existing = this.current.notebook[key];
    this.current.notebook[key] = {
      word: String(word).trim(),
      phonetic: phonetic || (existing && existing.phonetic) || '',
      meaning: meaning || (existing && existing.meaning) || '',
      tag: tag || (existing && existing.tag) || '生词本',
      source: source || (existing && existing.source) || '核心词库',
      addedAt: (existing && existing.addedAt) || Date.now()
    };
    this._save();
    return true;
  }

  removeFromNotebook(word) {
    const key = wordKey(word);
    if (this.current.notebook[key]) {
      delete this.current.notebook[key];
      this._save();
    }
  }

  toggleNotebook(wordObj) {
    if (this.isInNotebook(wordObj.word)) {
      this.removeFromNotebook(wordObj.word);
      return false;
    }
    this.addToNotebook(wordObj);
    return true;
  }

  getNotebookList(trackId = this.track) {
    return Object.values(this.getTrackState(trackId).notebook).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }

  // ---- Reading Progress & Mistakes (Per Track) ----

  recordReadingAttempt(passage, answersMap) {
    let correctCount = 0;
    const wrongList = [];

    for (const q of passage.questions) {
      const chosen = answersMap[q.number] || '';
      if (chosen === q.answer) {
        correctCount += 1;
      } else {
        wrongList.push({
          key: `${passage.id}#${q.number}`,
          passageId: passage.id,
          passageTitle: passage.title,
          subtitle: passage.subtitle || '',
          number: q.number,
          stem: q.stem,
          yourAnswer: chosen || '未作答',
          correctAnswer: q.answer,
          explanation: q.explanation || '',
          savedAt: Date.now()
        });
      }
    }

    const prev = this.current.readingProgress[passage.id];
    this.current.readingProgress[passage.id] = {
      completed: true,
      bestScore: Math.max(prev ? prev.bestScore : 0, correctCount),
      lastScore: correctCount,
      total: passage.questions.length,
      lastAttemptAt: Date.now()
    };

    const correctKeys = new Set(
      passage.questions
        .filter((q) => answersMap[q.number] === q.answer)
        .map((q) => `${passage.id}#${q.number}`)
    );
    const filtered = this.current.readingMistakes.filter(
      (m) => !correctKeys.has(m.key) && !wrongList.some((w) => w.key === m.key)
    );
    this.current.readingMistakes = [...wrongList, ...filtered];

    this._bumpToday('readings', 1);
    this._save();

    return { correctCount, total: passage.questions.length, wrongList };
  }

  removeReadingMistake(mistakeKey) {
    this.current.readingMistakes = this.current.readingMistakes.filter((m) => m.key !== mistakeKey);
    this._save();
  }

  // ---- Writing & Translation History (Per Track) ----

  saveWritingSubmission({ taskId, type, title, content, reference, wordCount }) {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      taskId,
      type,
      title,
      content,
      reference,
      wordCount,
      savedAt: Date.now()
    };
    this.current.writingHistory = [entry, ...this.current.writingHistory].slice(0, 60);
    this._bumpToday('writings', 1);
    this._save();
    return entry;
  }

  deleteWritingSubmission(id) {
    this.current.writingHistory = this.current.writingHistory.filter((item) => item.id !== id);
    this._save();
  }

  // ---- Listening Progress (Per Track) ----

  recordListeningAttempt(setItem, correctCount) {
    const prev = this.current.listeningProgress[setItem.id];
    this.current.listeningProgress[setItem.id] = {
      completed: true,
      bestScore: Math.max(prev ? prev.bestScore : 0, correctCount),
      lastScore: correctCount,
      total: setItem.questions.length,
      lastAttemptAt: Date.now()
    };
    this._bumpToday('listenings', 1);
    this._save();
  }

  // ---- Translation Sight-Recognition Drill (Per Track) ----

  getTranslationPhraseStatus(phraseId, trackId = this.track) {
    return this.getTrackState(trackId).translationDrill?.[phraseId]?.level || null;
  }

  rateTranslationPhrase(phraseId, level) {
    if (!phraseId || !['unfamiliar', 'familiar', 'fluent'].includes(level)) return;
    if (!this.current.translationDrill) this.current.translationDrill = {};
    this.current.translationDrill[phraseId] = {
      level,
      updatedAt: Date.now()
    };
    this._bumpToday('phrases', 1);
    this._save();
  }

  restoreTranslationPhraseStatus(phraseId, prevSnapshot) {
    if (!phraseId || !this.current.translationDrill) return;
    if (prevSnapshot && typeof prevSnapshot === 'object') {
      this.current.translationDrill[phraseId] = { ...prevSnapshot };
    } else {
      delete this.current.translationDrill[phraseId];
    }
    this._save();
  }

  recordTranslationQuizCombo(combo) {
    if (combo > (this.current.translationQuizBestCombo || 0)) {
      this.current.translationQuizBestCombo = combo;
      this._save();
    }
  }

  // ---- Readiness Calculator (For Either Track) ----

  computeTrackSummary(trackId, datasets) {
    const ts = this.getTrackState(trackId);
    const words = datasets?.words || [];
    const readings = datasets?.readings || [];
    const phrases = datasets?.translationPhrases || [];
    const listenings = datasets?.listening || [];
    const wt = datasets?.writingTranslation || { writing_tasks: [], translation_tasks: [] };

    const masteredWords = words.filter((w) => ts.srs[wordKey(w.word)]?.level === 'mastered').length;
    const completedReadings = readings.filter((r) => ts.readingProgress[r.id]?.completed).length;
    const familiarPhrases = phrases.filter((p) => {
      const lv = ts.translationDrill?.[p.id]?.level;
      return lv === 'familiar' || lv === 'fluent';
    }).length;
    const allWtIds = [
      ...(wt.writing_tasks || []).map((t) => t.id),
      ...(wt.translation_tasks || []).map((t) => t.id)
    ];
    const practicedWtIds = new Set((ts.writingHistory || []).map((h) => h.taskId));
    const completedWt = allWtIds.filter((id) => practicedWtIds.has(id)).length;
    const completedListenings = listenings.filter((l) => ts.listeningProgress[l.id]?.completed).length;

    const vocabPct = words.length ? Math.round((masteredWords / words.length) * 100) : 0;
    const readingPct = readings.length ? Math.round((completedReadings / readings.length) * 100) : 0;
    const phrasePct = phrases.length ? Math.round((familiarPhrases / phrases.length) * 100) : 0;
    const wtPct = allWtIds.length ? Math.round((completedWt / allWtIds.length) * 100) : 0;
    const listeningPct = listenings.length ? Math.round((completedListenings / listenings.length) * 100) : 0;
    const overallPct = Math.round((vocabPct + readingPct + phrasePct + wtPct + listeningPct) / 5);

    return {
      masteredWords,
      totalWords: words.length,
      vocabPct,
      completedReadings,
      totalReadings: readings.length,
      readingPct,
      familiarPhrases,
      totalPhrases: phrases.length,
      phrasePct,
      completedWt,
      totalWt: allWtIds.length,
      wtPct,
      completedListenings,
      totalListenings: listenings.length,
      listeningPct,
      overallPct
    };
  }

  // ---- Backup Export / Import & Markdown Export ----

  exportBackupJson() {
    return JSON.stringify(
      {
        app: 'CET46-Study-Studio',
        version: 3,
        exportedAt: new Date().toISOString(),
        data: this.state
      },
      null,
      2
    );
  }

  importBackupJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    const payload = parsed && parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (!payload || typeof payload !== 'object') {
      throw new Error('备份文件格式不正确');
    }
    const base = createDefaultState();
    // Accept both v3 dual-track backups and legacy v2 CET-6 backups seamlessly
    if (payload.tracks && typeof payload.tracks === 'object') {
      this.state = {
        ...base,
        ...payload,
        version: 3,
        activeTrack: payload.activeTrack === 'cet4' ? 'cet4' : 'cet6',
        pomodoro: { ...base.pomodoro, ...(payload.pomodoro || {}) },
        readingPrefs: { ...base.readingPrefs, ...(payload.readingPrefs || {}) },
        tracks: {
          cet4: normalizeTrackState(payload.tracks.cet4),
          cet6: normalizeTrackState(payload.tracks.cet6)
        }
      };
    } else {
      this.state = {
        ...base,
        version: 3,
        activeTrack: 'cet6',
        theme: ['light', 'dark', 'paper'].includes(payload.theme) ? payload.theme : base.theme,
        accent: payload.accent === 'en-GB' ? 'en-GB' : 'en-US',
        examDate: /^\d{4}-\d{2}-\d{2}$/.test(payload.examDate || '') ? payload.examDate : base.examDate,
        pomodoro: { ...base.pomodoro, ...(payload.pomodoro || {}) },
        readingPrefs: { ...base.readingPrefs, ...(payload.readingPrefs || {}) },
        tracks: {
          cet4: this.state.tracks.cet4,
          cet6: normalizeTrackState(payload)
        }
      };
    }
    document.documentElement.setAttribute('data-theme', this.state.theme);
    document.documentElement.setAttribute('data-track', this.state.activeTrack);
    this._save();
  }

  exportMarkdownNotes(wordsLookup = new Map()) {
    const meta = this.trackMeta;
    const lines = [
      `# ${meta.short} ${meta.cn}个人复习笔记`,
      `> 导出时间：${new Date().toLocaleString()}`,
      '',
      '## 一、个人生词本',
      ''
    ];
    const nb = this.getNotebookList();
    if (!nb.length) {
      lines.push('_暂无生词记录_', '');
    } else {
      for (const item of nb) {
        const ref = wordsLookup.get(wordKey(item.word));
        const phonetic = item.phonetic || (ref && ref.phonetic) || '';
        const meaning = item.meaning || (ref && ref.meaning) || '（来自阅读划词收藏）';
        lines.push(`- **${item.word}** ${phonetic} — ${meaning} \`[${item.source || item.tag || '生词本'}]\``);
      }
      lines.push('');
    }

    lines.push('## 二、阅读错题本', '');
    if (!this.current.readingMistakes.length) {
      lines.push('_暂无阅读错题_', '');
    } else {
      for (const m of this.current.readingMistakes) {
        lines.push(`### Q${m.number} · ${m.passageTitle}`);
        lines.push(`- 题干：${m.stem}`);
        lines.push(`- 我的作答：**${m.yourAnswer}** ｜ 正确答案：**${m.correctAnswer}**`);
        if (m.explanation) lines.push(`- 解析：${m.explanation}`);
        lines.push('');
      }
    }

    lines.push('## 三、写作与翻译作答记录', '');
    if (!this.current.writingHistory.length) {
      lines.push('_暂无写作与翻译记录_', '');
    } else {
      for (const h of this.current.writingHistory) {
        lines.push(`### [${h.type === 'writing' ? `${meta.cn}写作` : '段落翻译'}] ${h.title}（${h.wordCount} 词）`);
        lines.push('', h.content, '');
      }
    }

    return lines.join('\n');
  }

  clearSection(section) {
    if (section === 'notebook') this.current.notebook = {};
    else if (section === 'mistakes') this.current.readingMistakes = [];
    else if (section === 'writing') this.current.writingHistory = [];
    else if (section === 'track') {
      this.state.tracks[this.track] = createEmptyTrackState();
    } else if (section === 'all') {
      const keepTheme = this.state.theme;
      const keepDate = this.state.examDate;
      const keepTrack = this.state.activeTrack;
      this.state = createDefaultState();
      this.state.theme = keepTheme;
      this.state.examDate = keepDate;
      this.state.activeTrack = keepTrack;
    }
    this._save();
  }
}

export const store = new StudyStore();
