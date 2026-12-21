# CET-4 / CET-6 一站式沉浸学习站 · 数据结构规范（DATA_SCHEMA）

本网站采用**纯静态前端 + 双轨数据分离**架构，支持 **CET-4（大学英语四级）** 与 **CET-6（大学英语六级）** 独立分区学习与进度隔离。所有学习内容均通过 `./` 相对路径动态 `fetch` 加载，完全兼容 GitHub Pages 子路径 `/CET-test/` 部署，无需任何编译或构建步骤。

后续使用 Python / Google Colab 批量清洗 Google Drive 中的更多真题与词表时，只需按以下字段规范覆盖对应分区目录的 JSON / MP3 文件并推送到 `main` 分支，**无需修改任何前端代码**。用户保存在浏览器 `localStorage`（`cet_studio_state_v3`，自动兼容迁移旧版 `cet6_studio_state_v2`）中的学习进度、艾宾浩斯复习状态、生词本与错题本均按考级分区（`tracks.cet4` / `tracks.cet6`）与唯一键索引，更新数据时不会丢失已有记录。

---

## 目录结构总览

```text
audio/
├── *.mp3                          # CET-6 原版真题听力 MP3（21 篇 / 3 整套，单声道 40kbps）
└── cet4/
    └── *.mp3                      # CET-4 原版真题听力 MP3（24 篇 / 3 整套，单声道 40kbps）

data/
├── words.json                     # CET-6 核心词汇与艾宾浩斯记忆库（177 词）
├── readings.json                  # CET-6 20 篇真题阅读理解、逐段译文与长难句解析
├── writing_translation.json       # CET-6 写作真题、翻译真题、高分模板与升档纠错库
├── translation_phrases.json       # CET-6 当代中国发展高频翻译词组（140 词 · 眼熟训练）
├── listening.json                 # CET-6 21 篇原版真题听力（A×6 + B×6 + C×9）
└── cet4/
    ├── words.json                 # CET-4 核心高频词汇与艾宾浩斯记忆库（180 词）
    ├── readings.json              # CET-4 20 篇真题阅读理解（2023.06–2025.12，100 题）
    ├── writing_translation.json   # CET-4 写作与翻译真题（各 6 套）、模板与升档表达
    ├── translation_phrases.json   # CET-4 翻译高频词组（140 词 · 眼熟训练）
    └── listening.json             # CET-4 24 篇原版真题听力（A×9 + B×6 + C×9，75 题）
```

> [!TIP]
> CET-4 与 CET-6 使用**完全相同的 JSON Schema**。区别仅在目录路径（CET-6 为 `./data/*.json` 与 `./audio/*.mp3`；CET-4 为 `./data/cet4/*.json` 与 `./audio/cet4/*.mp3`）以及听力单套卷篇数（CET-4 为每套 8 篇：A×3 新闻报道 + B×2 长对话 + C×3 短文；CET-6 为每套 7 篇：A×2 长对话 + B×2 短文 + C×3 讲座），前端会自动自适应渲染。

---

## 1. `words.json` — 核心词汇与艾宾浩斯记忆库

- CET-6 路径：`./data/words.json`
- CET-4 路径：`./data/cet4/words.json`

顶层结构：**JSON 数组（`Array<WordItem>`）**。

完全兼容初代 4 字段（`word, phonetic, meaning, tag`），所有扩展字段均为**可选**，缺失时前端自动优雅降级，不会报错。

| 字段名 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `word` | `string` | 是 | 英文单词（同时作为 `localStorage` 进度的去重主键，匹配时自动转小写去空格） |
| `phonetic` | `string` | 是 | IPA 国际音标，例如 `"/ˈkɑːɡnətɪv/"`（可留空字符串） |
| `meaning` | `string` | 是 | 词性与中文核心释义，例如 `"adj. 认知的，认识的"` |
| `tag` | `string` | 是 | 分类标签（如 `"四级核心高频"` / `"阅读高频词"` / `"听力高频词"` / `"选词填空高频"` / `"熟词僻义"`），前端会自动聚合全部标签生成筛选胶囊 |
| `frequency` | `string` | 否 | 真题考频标注，例如 `"真题出现 ×14 · 必背高频"` |
| `example_en` | `string` | 否 | 英文例句（支持点击一键英音/美音朗读） |
| `example_cn` | `string` | 否 | 例句中文翻译 |
| `collocations` | `string[]` | 否 | 高频固定搭配数组 |
| `synonyms` | `string[]` | 否 | 同义替换词数组 |
| `exam_tip` | `string` | 否 | 考场提示、同义替换规则或易错辨析 |

### 示例

```json
[
  {
    "word": "cognitive",
    "phonetic": "/ˈkɑːɡnətɪv/",
    "meaning": "adj. 认知的，认识的",
    "tag": "选词填空高频",
    "frequency": "选词词库 ×4 · 阅读 16 篇",
    "example_en": "Recent findings challenge claims that complex cognitive tasks require a human brain.",
    "example_cn": "近期研究结果对“复杂认知任务需要人类大脑”的说法提出了质疑。",
    "collocations": ["cognitive biases", "cognitive domains"],
    "synonyms": ["mental", "intellectual"],
    "exam_tip": "常修饰 biases / tasks / domains。"
  }
]
```

---

## 2. `readings.json` — 真题阅读与双栏精读

- CET-6 路径：`./data/readings.json`
- CET-4 路径：`./data/cet4/readings.json`

顶层结构：**JSON 数组（`Array<ReadingPassage>`）**。

| 字段名 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `id` | `string` | 是 | 唯一文章 ID（如 `"cet4-2024-06-s1-p1"` 或 `"2023-12-s1-p1"`），用于记录完成率与错题 |
| `title` | `string` | 是 | 英文标题 |
| `subtitle` | `string` | 否 | 考期与卷号说明（如 `"2024年6月四级真题（第1套）· Section C Passage One"`） |
| `year` | `string` | 否 | 考期标签（如 `"2024.06"`） |
| `topic` | `string` | 否 | 题材分类（如 `"校园生活与社会观察"`） |
| `recommended_minutes` | `number` | 否 | 建议作答时长（分钟，默认 `10`） |
| `strategy_tip` | `string` | 否 | 文章主旨脉络与考场破题导引（提交后自动显示或点击「精读破题导引」展开） |
| `paragraphs` | `Array<{ id, en, cn }>` | 是 | 正文段落列表：`id`（段号 1 起）、`en`（英文段落）、`cn`（中文译文，可选） |
| `key_words` | `Array<{ word, phonetic, meaning }>` | 否 | 文内高亮生词列表，点击可弹出释义并一键加入生词本 |
| `sentences` | `Array<{ paragraph, en, cn, structure, key_points }>` | 否 | 长难句语法拆解列表 |
| `questions` | `Array<ReadingQuestion>` | 是 | 题目列表，详见下表 |

### `ReadingQuestion` 字段说明

| 字段名 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `number` | `number` | 是 | 题号（如 `46`） |
| `stem` | `string` | 是 | 英文题干 |
| `options` | `Array<{ label, text }>` | 是 | 选项数组，`label` 为 `"A"` / `"B"` / `"C"` / `"D"` |
| `answer` | `string` | 是 | 正确答案字母（如 `"B"`） |
| `evidence_paragraph` | `number` | 否 | 对应定位段号（提交后点击可高亮定位左侧原文段落） |
| `explanation` | `string` | 否 | 详细解析与干扰项排除说明 |

---

## 3. `writing_translation.json` — 翻译与写作工作台

- CET-6 路径：`./data/writing_translation.json`
- CET-4 路径：`./data/cet4/writing_translation.json`

顶层结构：**JSON 对象（`Object`）**，包含以下 5 个键（除 `writing_tasks` 和 `translation_tasks` 外其余均为可选）：

| 顶层键名 | 类型 | 说明 |
| :--- | :--- | :--- |
| `writing_tasks` | `Array<WritingTask>` | 写作真题列表（含给定首句、关键词提示、大纲、范文与译文；CET-4 建议 `120–180` 词，CET-6 建议 `150–200` 词） |
| `translation_tasks` | `Array<TranslationTask>` | 段落翻译真题列表（含中文原文、关键词提示、高分译文、保底译文、语法陷阱提醒） |
| `templates` | `Array<{ id, name, scope, body }>` | 写作高分模板抽屉内容（支持一键插入到写作框或复制） |
| `golden_sentences` | `Array<{ label, en, cn }>` | 通用高分论证金句 |
| `upgrades` | `Array<{ basic, upgraded, note }>` | 表达升档对照与避坑纠错清单 |

### `WritingTask` 核心字段

- `id` (`string`, 必填)：唯一任务 ID（用于关联本地写作历史）
- `title` (`string`, 必填)：中文题目概览
- `source` (`string`, 可选)：真题考期来源
- `category` (`string`, 可选)：主题类型
- `time_minutes` (`number`, 可选)：倒计时分钟数，默认 `30`
- `word_range` (`string`, 可选)：建议字数范围（四级如 `"120-180"`，六级如 `"150-200"`）
- `directions` (`string`, 可选)：英文写作指令
- `given_opening` (`string`, 可选)：给定首句（若提供，支持一键填充到写作区开头）
- `keywords` (`Array<{ en, cn }>`, 可选)：高分主题词块
- `outline` (`string[]`, 可选)：三段式提纲
- `model_essay` (`string`, 必填)：参考范文（段落以 `\n\n` 分隔）
- `model_cn` (`string`, 可选)：范文参考译文
- `highlights` (`string[]`, 可选)：亮点句式摘录

### `TranslationTask` 核心字段

- `id` (`string`, 必填)：唯一任务 ID
- `title` (`string`, 必填)：翻译话题名称
- `source` (`string`, 可选)：真题考期来源
- `category` (`string`, 可选)：题材分类
- `time_minutes` (`number`, 可选)：倒计时分钟数，默认 `30`
- `source_cn` (`string`, 必填)：待翻译中文段落
- `keywords` (`Array<{ cn, en, tip }>`, 可选)：关键词提示与易错提醒
- `reference_en` (`string`, 必填)：高分参考译文
- `basic_en` (`string`, 可选)：保底及格参考译文
- `grammar_notes` (`string[]`, 可选)：语法陷阱与句式拆并提示

---

## 4. `translation_phrases.json` — 翻译高频词组「眼熟训练」

- CET-6 路径：`./data/translation_phrases.json`
- CET-4 路径：`./data/cet4/translation_phrases.json`

顶层结构：**JSON 数组（`Array<TranslationPhrase>`）**。驱动「写作与翻译 → 翻译眼熟训练」中的极速闪刷、看中选英速测与分类词表速览。

| 字段名 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `id` | `string` | 是 | 唯一词条 ID（如 `"cet4-tp-001"` / `"tp-001"`），用于记录「陌生 / 眼熟 / 脱口而出」状态 |
| `cn` | `string` | 是 | 中文高频热词或短语（如 `"城市漫步"`、`"杂交水稻"`、`"低空经济"`、`"银发经济"`） |
| `en` | `string` | 是 | 官方/高分标准英文表达（如 `"city walk"`、`"low-altitude economy"`） |
| `category` | `string` | 是 | 专题分类（前端自动聚合生成筛选胶囊） |
| `alt` | `string[]` | 否 | 其他地道替代表达数组 |
| `hot_level` | `number` | 否 | 热度等级 `1–3`（`3` 展示为 `★★★ 必考热词`） |
| `example_en` | `string` | 否 | 真题风格英文例句 |
| `example_cn` | `string` | 否 | 例句中文译文 |
| `pitfall` | `string` | 否 | 中式英语避坑提醒（如 `勿直译为 low-sky economy ❌`） |
| `distractors` | `string[]` | 否 | 看中选英速测专用干扰项（可填典型中式错译；不足 3 项时前端自动从同库补充） |

---

## 5. `listening.json` — 原版真题听力（整套连刷 + A/B/C 专项）

- CET-6 路径：`./data/listening.json`（音频：`./audio/*.mp3`，每套 **7 篇**：A×2 长对话 + B×2 听力短文 + C×3 讲座报告）
- CET-4 路径：`./data/cet4/listening.json`（音频：`./audio/cet4/*.mp3`，每套 **8 篇**：A×3 新闻报道 + B×2 长对话 + C×3 听力短文）

顶层结构：**JSON 数组（`Array<ListeningUnit>`）**。同一套真题共享相同的 `exam_id`，前端根据当前分区的 `section_name` 和每套卷篇数自动编排「整套连刷（A→B→C）」与「专项刷题（单刷全部 A / B / C）」双模式。

| 字段名 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `id` | `string` | 是 | 唯一听力单元 ID（如 `"cet4-2024-06-s1-a1"` / `"2023-12-s1-a1"`） |
| `exam_id` | `string` | 是 | 所属整套真题 ID（如 `"cet4-2024-06-s1"`），用于整套连刷分组与总分统计 |
| `exam_label` | `string` | 是 | 真题套卷名称（如 `"2024年6月 四级第1套"`） |
| `section` | `"A" \| "B" \| "C"` | 是 | 所属题型大类（CET-4: A 新闻 / B 对话 / C 短文；CET-6: A 对话 / B 短文 / C 讲座） |
| `section_name` | `string` | 否 | 题型中文名称（如 `"Section A 新闻报道"` / `"Section A 长对话"`），前端用于动态展示标签 |
| `unit_order` | `number` | 是 | 在整套卷中的顺序（CET-4 为 `1..8`，CET-6 为 `1..7`） |
| `unit_code` | `string` | 是 | 卷内编号（如 `"News Report 1"` / `"Conversation 1"` / `"Passage 2"` / `"Recording 3"`） |
| `q_range` | `string` | 否 | 题号范围（如 `"Q1–Q2"` / `"Q1–Q4"`） |
| `title` | `string` | 是 | 英文内容标题 |
| `topic` | `string` | 否 | 中文主题标签 |
| `audio_url` | `string` | 否 | 原版音频相对路径（如 `"./audio/cet4/cet4-2024-06-s1-a1.mp3"`）或外链。**留空时自动降级为浏览器 `Web Speech API` 逐句合成朗读** |
| `duration_sec` | `number` | 否 | 音频实际时长（秒） |
| `duration_hint` | `string` | 否 | 时长文本展示（如 `"01:48"`） |
| `segments` | `Array<TranscriptSegment>` | 是 | 带秒级时间戳的分句原文，驱动同步高亮、点句跳转与真原声单句复读 |
| `questions` | `Array<ListeningQuestion>` | 是 | 配套真题选择题 |

### `TranscriptSegment` 字段说明

- `speaker` (`string`, 可选)：说话人标签（如 `"News Anchor"` / `"Man"` / `"Woman"` / `"Narrator"` / `"Lecturer"`）
- `start` (`number`, 推荐)：该句在当前 MP3 音频中的起始秒数（如 `12.4`），用于点击跳播、实时跟随高亮与原声单句复读
- `end` (`number`, 推荐)：该句在当前 MP3 音频中的结束秒数（如 `19.8`）
- `accent` (`string`, 可选)：无音频降级 TTS 时的口音，`"en-GB"` 或 `"en-US"`
- `en` (`string`, 必填)：英文原句
- `cn` (`string`, 可选)：中文译文
- `signals` (`string[]`, 可选)：该句中的听力信号词（如 `["However", "Actually"]`），字幕模式下自动微高亮

### `ListeningQuestion` 字段说明

- `number` (`number`, 必填)：原卷题号（`1..25`）
- `question` (`string`, 必填)：音频中播报的英文题干（支持开启「隐藏题干」模拟真实考场）
- `options` (`Array<{ label, text }>`, 必填)：原卷 A/B/C/D 选项
- `answer` (`string`, 必填)：正确答案字母
- `segment_index` (`number`, 可选)：答案对应的 `segments` 数组下标（从 `0` 开始），交卷后可一键原声复听该证据句
- `explanation` (`string`, 可选)：题目精析与干扰项排除
- `paraphrase_note` (`string`, 可选)：口语原声 ↔ 选项书面改写规律提示

---

## 6. Colab 批量写入示例（Python）

```python
import json
from pathlib import Path

def save_json(filepath: str, data):
    path = Path(filepath)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

# 示例：覆盖 CET-4 或 CET-6 词汇库（保持 UTF-8 无 BOM）
sample_words = [
    {
        "word": "sustainable",
        "phonetic": "/səˈsteɪnəbl/",
        "meaning": "adj. 可持续的，可维持的",
        "tag": "四级核心高频",
        "frequency": "真题出现 ×16 · 必背高频",
        "example_en": "Cities are investing in sustainable public transportation.",
        "example_cn": "城市正在投资可持续的公共交通系统。",
        "collocations": ["sustainable development", "sustainable energy"],
        "synonyms": ["viable", "renewable"]
    }
]

save_json("data/cet4/words.json", sample_words)  # 四级
# save_json("data/words.json", sample_words)     # 六级
```

推送至 GitHub 仓库 `main` 分支后，GitHub Pages 会在 1–2 分钟内自动刷新生效。
