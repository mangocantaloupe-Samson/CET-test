/**
 * Persistent localStorage state store for CET-6 Study Platform.
 * Manages Ebbinghaus SRS scheduling, personal vocabulary notebook,
 * reading scores & mistakes, writing/translation history, listening attempts,
 * exam countdown, daily streaks, and full JSON backup / Markdown note export.
 */

import { getTodayKey, wordKey } from './utils.js';

const STORAGE_KEY = 'cet6_studio_state_v2';
const LEGACY_PROGRESS_KEY = 'cet_study_progress_v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const EBBINGHAUS_DAYS = [1, 2, 4, 7, 15, 30];

function computeDefaultExamDate() {
  const now = new Date();
  const year = now.getFullYear();
  const june = new Date(year, 5, 13);
  const dec = new Date(year, 11, 12);
  if (now < june) return `${year}-06-13`;
  if (now < dec) return `${year}-12-12`;
  return `${year + 1}-06-12`;
}

function createDefaultState() {
  return {
    version: 2,
    theme: document.documentElement.getAttribute('data-theme') || 'light',
    accent: 'en-US',
    examDate: computeDefaultExamDate(),
    pomodoro: { focusMin: 25, breakMin: 5 },
    readingPrefs: { fontSize: 17, lineHeight: 1.82 },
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

class StudyStore {
  constructor() {
    this.state = this._load();
    this.listeners = new Set();
  }

  _load() {
    const base = createDefaultState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            ...base,
            ...parsed,
            pomodoro: { ...base.pomodoro, ...(parsed.pomodoro || {}) },
            readingPrefs: { ...base.readingPrefs, ...(parsed.readingPrefs || {}) },
            srs: parsed.srs && typeof parsed.srs === 'object' ? parsed.srs : {},
            notebook: parsed.notebook && typeof parsed.notebook === 'object' ? parsed.notebook : {},
            dailyActivity: parsed.dailyActivity && typeof parsed.dailyActivity === 'object' ? parsed.dailyActivity : {},
            readingProgress: parsed.readingProgress && typeof parsed.readingProgress === 'object' ? parsed.readingProgress : {},
            readingMistakes: Array.isArray(parsed.readingMistakes) ? parsed.readingMistakes : [],
            writingHistory: Array.isArray(parsed.writingHistory) ? parsed.writingHistory : [],
            listeningProgress: parsed.listeningProgress && typeof parsed.listeningProgress === 'object' ? parsed.listeningProgress : {},
            translationDrill: parsed.translationDrill && typeof parsed.translationDrill === 'object' ? parsed.translationDrill : {},
            translationQuizBestCombo: Number(parsed.translationQuizBestCombo) || 0
          };
        }
      }

      // One-time migration from v1 vocabulary progress if present
      const legacyRaw = localStorage.getItem(LEGACY_PROGRESS_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        const now = Date.now();
        if (legacy && typeof legacy === 'object') {
          for (const [k, v] of Object.entries(legacy)) {
            if (v && v.mastered) {
              base.srs[k] = {
                level: 'mastered',
                reps: 1,
                intervalDays: 1,
                nextReviewAt: now + DAY_MS,
                lastReviewedAt: now
              };
            }
            if (v && v.notebook) {
              base.notebook[k] = {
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

  // ---- Preferences ----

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

  // ---- Daily Activity & Streak ----

  recordActivity(kind, amount = 1) {
    const today = getTodayKey();
    const cur = this.state.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0 };
    cur[kind] = (cur[kind] || 0) + amount;
    this.state.dailyActivity[today] = cur;
    this._save();
  }

  getTodayStats() {
    const today = getTodayKey();
    return this.state.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0 };
  }

  getStreakDays() {
    const map = this.state.dailyActivity || {};
    const hasActivity = (key) => {
      const a = map[key];
      return Boolean(a && (a.words || a.readings || a.writings || a.listenings || a.phrases));
    };

    let streak = 0;
    const cursor = new Date();
    const todayKey = getTodayKey(cursor);

    // If not yet studied today, check streak up to yesterday
    if (!hasActivity(todayKey)) {
      cursor.setDate(cursor.getDate() - 1);
    }

    while (hasActivity(getTodayKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  // ---- Ebbinghaus SRS Vocabulary ----

  getWordSrs(word) {
    return this.state.srs[wordKey(word)] || null;
  }

  isWordDue(word, now = Date.now()) {
    const rec = this.getWordSrs(word);
    if (!rec) return false;
    return rec.level === 'unknown' || rec.nextReviewAt <= now;
  }

  rateWord(word, rating) {
    const key = wordKey(word);
    if (!key) return null;
    const now = Date.now();
    const prev = this.state.srs[key] || { level: 'new', reps: 0, intervalDays: 0 };

    let next;
    if (rating === 'unknown') {
      next = {
        level: 'unknown',
        reps: 0,
        intervalDays: 0,
        nextReviewAt: now + 10 * 60 * 1000, // 10 minutes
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

    this.state.srs[key] = next;
    const today = getTodayKey();
    const cur = this.state.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0 };
    cur.words += 1;
    this.state.dailyActivity[today] = cur;
    this._save();
    return next;
  }

  getDueReviewQueue(wordsList, now = Date.now()) {
    const due = [];
    const fresh = [];
    for (const item of wordsList) {
      const rec = this.getWordSrs(item.word);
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

  // ---- Personal Vocabulary Notebook ----

  isInNotebook(word) {
    return Boolean(this.state.notebook[wordKey(word)]);
  }

  addToNotebook({ word, phonetic = '', meaning = '', tag = '生词本', source = '核心词库' }) {
    const key = wordKey(word);
    if (!key) return false;
    const existing = this.state.notebook[key];
    this.state.notebook[key] = {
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
    if (this.state.notebook[key]) {
      delete this.state.notebook[key];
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

  getNotebookList() {
    return Object.values(this.state.notebook).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }

  // ---- Reading Progress & Mistakes ----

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

    const prev = this.state.readingProgress[passage.id];
    this.state.readingProgress[passage.id] = {
      completed: true,
      bestScore: Math.max(prev ? prev.bestScore : 0, correctCount),
      lastScore: correctCount,
      total: passage.questions.length,
      lastAttemptAt: Date.now()
    };

    // Update mistakes: remove newly corrected questions from this passage, upsert wrong ones
    const correctKeys = new Set(
      passage.questions
        .filter((q) => answersMap[q.number] === q.answer)
        .map((q) => `${passage.id}#${q.number}`)
    );
    const filtered = this.state.readingMistakes.filter(
      (m) => !correctKeys.has(m.key) && !wrongList.some((w) => w.key === m.key)
    );
    this.state.readingMistakes = [...wrongList, ...filtered];

    const today = getTodayKey();
    const cur = this.state.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0 };
    cur.readings += 1;
    this.state.dailyActivity[today] = cur;
    this._save();

    return { correctCount, total: passage.questions.length, wrongList };
  }

  removeReadingMistake(mistakeKey) {
    this.state.readingMistakes = this.state.readingMistakes.filter((m) => m.key !== mistakeKey);
    this._save();
  }

  // ---- Writing & Translation History ----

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
    this.state.writingHistory = [entry, ...this.state.writingHistory].slice(0, 60);
    const today = getTodayKey();
    const cur = this.state.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0 };
    cur.writings += 1;
    this.state.dailyActivity[today] = cur;
    this._save();
    return entry;
  }

  deleteWritingSubmission(id) {
    this.state.writingHistory = this.state.writingHistory.filter((item) => item.id !== id);
    this._save();
  }

  // ---- Listening Progress ----

  recordListeningAttempt(setItem, correctCount) {
    const prev = this.state.listeningProgress[setItem.id];
    this.state.listeningProgress[setItem.id] = {
      completed: true,
      bestScore: Math.max(prev ? prev.bestScore : 0, correctCount),
      lastScore: correctCount,
      total: setItem.questions.length,
      lastAttemptAt: Date.now()
    };
    const today = getTodayKey();
    const cur = this.state.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0 };
    cur.listenings += 1;
    this.state.dailyActivity[today] = cur;
    this._save();
  }

  // ---- Translation Sight-Recognition Drill ----

  getTranslationPhraseStatus(phraseId) {
    return this.state.translationDrill?.[phraseId]?.level || null;
  }

  rateTranslationPhrase(phraseId, level) {
    if (!phraseId || !['unfamiliar', 'familiar', 'fluent'].includes(level)) return;
    if (!this.state.translationDrill) this.state.translationDrill = {};
    this.state.translationDrill[phraseId] = {
      level,
      updatedAt: Date.now()
    };
    const today = getTodayKey();
    const cur = this.state.dailyActivity[today] || { words: 0, readings: 0, writings: 0, listenings: 0, phrases: 0 };
    cur.phrases = (cur.phrases || 0) + 1;
    this.state.dailyActivity[today] = cur;
    this._save();
  }

  recordTranslationQuizCombo(combo) {
    if (combo > (this.state.translationQuizBestCombo || 0)) {
      this.state.translationQuizBestCombo = combo;
      this._save();
    }
  }

  // ---- Backup Export / Import & Markdown Export ----

  exportBackupJson() {
    return JSON.stringify(
      {
        app: 'CET-6-Study-Studio',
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
    this.state = {
      ...base,
      ...payload,
      pomodoro: { ...base.pomodoro, ...(payload.pomodoro || {}) },
      readingPrefs: { ...base.readingPrefs, ...(payload.readingPrefs || {}) },
      srs: payload.srs && typeof payload.srs === 'object' ? payload.srs : {},
      notebook: payload.notebook && typeof payload.notebook === 'object' ? payload.notebook : {},
      dailyActivity: payload.dailyActivity && typeof payload.dailyActivity === 'object' ? payload.dailyActivity : {},
      readingProgress: payload.readingProgress && typeof payload.readingProgress === 'object' ? payload.readingProgress : {},
      readingMistakes: Array.isArray(payload.readingMistakes) ? payload.readingMistakes : [],
      writingHistory: Array.isArray(payload.writingHistory) ? payload.writingHistory : [],
      listeningProgress: payload.listeningProgress && typeof payload.listeningProgress === 'object' ? payload.listeningProgress : {},
      translationDrill: payload.translationDrill && typeof payload.translationDrill === 'object' ? payload.translationDrill : {},
      translationQuizBestCombo: Number(payload.translationQuizBestCombo) || 0
    };
    document.documentElement.setAttribute('data-theme', this.state.theme);
    this._save();
  }

  exportMarkdownNotes(wordsLookup = new Map()) {
    const lines = [
      '# CET-6 个人复习笔记',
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
    if (!this.state.readingMistakes.length) {
      lines.push('_暂无阅读错题_', '');
    } else {
      for (const m of this.state.readingMistakes) {
        lines.push(`### Q${m.number} · ${m.passageTitle}`);
        lines.push(`- 题干：${m.stem}`);
        lines.push(`- 我的作答：**${m.yourAnswer}** ｜ 正确答案：**${m.correctAnswer}**`);
        if (m.explanation) lines.push(`- 解析：${m.explanation}`);
        lines.push('');
      }
    }

    lines.push('## 三、写作与翻译作答记录', '');
    if (!this.state.writingHistory.length) {
      lines.push('_暂无写作与翻译记录_', '');
    } else {
      for (const h of this.state.writingHistory) {
        lines.push(`### [${h.type === 'writing' ? '写作' : '翻译'}] ${h.title}（${h.wordCount} 词）`);
        lines.push('', h.content, '');
      }
    }

    return lines.join('\n');
  }

  clearSection(section) {
    if (section === 'notebook') this.state.notebook = {};
    else if (section === 'mistakes') this.state.readingMistakes = [];
    else if (section === 'writing') this.state.writingHistory = [];
    else if (section === 'all') {
      const keepTheme = this.state.theme;
      const keepDate = this.state.examDate;
      this.state = createDefaultState();
      this.state.theme = keepTheme;
      this.state.examDate = keepDate;
    }
    this._save();
  }
}

export const store = new StudyStore();
