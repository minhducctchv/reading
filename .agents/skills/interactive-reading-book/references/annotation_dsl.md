# Interactive Reading Annotation DSL Specification

When annotating a book part (`<part_id>`), write a UTF-8 JSON file at `annotations/<part_id>.json` that `compile_part.py` compiles into the interactive HTML reader.

## 1. Top-Level JSON Schema

```json
{
  "vi_title": "Fern chặn chiếc rìu của cha để cứu chú lợn còi",
  "paragraphs": [
    [
      {
        "ks": "ks-1",
        "chunks": [
          "“**Where**’s **Pa**pa **go**ing",
          "with that {**ax**}?”",
          "**said** **Fern** to her **moth**er",
          "as they were {**set**ting the **ta**ble}",
          "for **break**fast."
        ],
        "chunk_vi": [
          "“Ba đang đi đâu vậy",
          "với chiếc rìu đó?”",
          "Fern hỏi mẹ",
          "khi hai mẹ con đang dọn bàn",
          "ăn sáng."
        ]
      },
      {
        "ks": null,
        "chunks": [
          "“**Out** to the {**hog**house},”",
          "{re**plied**} **Mrs.** **Ar**able."
        ],
        "chunk_vi": [
          "“Ra ngoài chuồng lợn,”",
          "bà Arable đáp."
        ]
      }
    ]
  ],
  "keywords": {
    "ax": ["danh từ", "chiếc rìu", "/æks/", "ẮKS"],
    "setting the table": ["cụm động từ", "dọn bàn ăn, bày biện bàn ăn", "/ˈset.ɪŋ ðə ˈteɪ.bəl/", "XÉT-tinh đơ TÂY-bồ"],
    "hoghouse": ["danh từ", "chuồng lợn", "/ˈhɑːɡ.haʊs/", "HÓG-haoz"],
    "replied": ["động từ", "đáp lại, trả lời", "/rɪˈplaɪd/", "ri-PLAI-đ"]
  },
  "key_sentences": {
    "ks-1": {
      "en": "“Where’s Papa going with that ax?” said Fern to her mother as they were setting the table for breakfast.",
      "vi": "“Ba mang cây rìu đó đi đâu vậy mẹ?” Fern hỏi mẹ khi hai mẹ con đang dọn bàn ăn sáng.",
      "grammar": [
        "<code>Where’s Papa going with that ax?</code>: Thì <strong>Hiện tại tiếp diễn</strong> (<code>is ... going</code>) diễn tả hành động đang diễn ra ngay trước mắt người nói.",
        "<code>as they were setting the table</code>: Liên từ <code>as</code> (= <code>while</code>: trong lúc) dẫn mệnh đề <strong>Quá khứ tiếp diễn</strong> làm bối cảnh nền; <code>set the table</code> là cụm cố định chỉ việc dọn bàn ăn."
      ]
    }
  }
}
```

### Field Requirements
1. **`"vi_title"`** *(string)*: Concise, vivid Vietnamese topic summary for this specific part in `index.html` (6–16 words).
2. **`"paragraphs"`** *(array)*: Must have the **EXACT same length and order** as `"paragraphs"` in `inputs/<part_id>.json`. Each element `paragraphs[i]` is a list of sentence objects `{"ks": "ks-N" | null, "chunks": [...], "chunk_vi": [...]}` reconstructing `inputs.paragraphs[i].text`. `"chunk_vi"` is a parallel list of natural Vietnamese translations matching each chunk in `"chunks"` (rendered as `data-vi` so clicking the trailing `·` copies `<slow>\n{{en}}\n</slow>\nNghĩa là: {{vi}}` by default, or the user's custom template).
3. **`"keywords"`** *(object)*: Maps **every** underlined `{...}` word or phrase (lowercased, single-spaced, stripped of outer punctuation) to `[pos_vi, meaning_vi, ipa, vi_phonetic]`:
   - `pos_vi`: Vietnamese part-of-speech / phrase label in context (`"danh từ"`, `"danh từ (số nhiều)"`, `"động từ"`, `"động từ (V-ing)"`, `"tính từ"`, `"trạng từ"`, `"cụm động từ"`, `"cụm danh từ"`, `"cụm trạng từ"`, `"cụm giới từ"`, `"thành ngữ"`, `"thán từ"`).
   - `meaning_vi`: Natural, contextually accurate Vietnamese meaning in the story.
   - `ipa`: American English IPA enclosed in `/.../` with syllable dots `.` and primary stress `ˈ` (e.g., `"/ɪnˈdʒʌs.tɪs/"`).
   - `vi_phonetic`: Beginner-friendly Vietnamese phonetic approximation with the primary stressed syllable in ALL CAPS (e.g., `"in-GIẮT-xtịt-s"`).
4. **`"key_sentences"`** *(object)*: Maps `"ks-1"` through `"ks-N"` sequentially (`7` to `13` key sentences per ~600-word part, distributed across the part) to:
   - `"en"`: Plain-text English sentence matching the annotated sentence.
   - `"vi"`: Natural, literary Vietnamese translation faithful to the story's tone.
   - `"grammar"`: 2–3 Vietnamese grammar & usage bullets using `<code>...</code>` for cited English phrases/patterns and `<strong>...</strong>` for grammatical terms.

---

## 2. Strict Chunk & Stress DSL Rules

### 2.1. 100% Text, Casing & Punctuation Fidelity
- Never omit, insert, or alter any word, original capitalization, or punctuation mark from `inputs.paragraphs[i].text`.
- Do **not** add part-of-speech tags (`/n`, `/v`, etc.) or uppercase syllables for stress.
- Split each sentence into natural beginner-friendly **breath/thought groups (`chunks`)** of ~2–7 words:
  - Keep articles/determiners/adjectives attached to their noun (`a {mag**nif**icent} {**pic**ture}`).
  - Keep prepositions attached to short noun phrases (`in the **barn**`).
  - Keep subject pronouns attached to auxiliaries/short verbs (`I **don’t** **see**`).
  - **Never** let an underlined `{...}` span or bold `**...**` marker cross from one chunk string into the next chunk string.

### 2.2. Bold Primary Stressed Syllables (`**...**`)
Check `reference_stress_hints` in `inputs/<part_id>.json` first for project-wide consistency.
- **Content words** (nouns, main verbs, adjectives, adverbs, numbers, interjections, negative contractions `**don’t**, **did**n’t`, question words `**Where**, **What**, **Why**, **How**`):
  - **1-syllable content words** (including `-ed` verbs where `-ed` is pronounced `/t/` or `/d/`, such as `**walked**`, `**looked**`, `**stopped**`, `**climbed**`, `**smelled**`): wrap the whole word in `**...**`: `**Once**`, `**ax**`, `**said**`, `**Fern**`, `**night**`.
  - **Multi-syllable content words**: wrap **ONLY the primary stressed syllable** in `**...**`, keeping original English capitalization intact and never inserting extra hyphens: `**mor**ning`, `**break**fast`, `in**jus**tice`, `mag**nif**icent`, `ter**rif**ic`, `con**tin**ued`, `re**plied**`, `under**stand**`, `im**me**diately`, `**A**very`, `**E**dith`.
  - **Clitics** (`**Where**’s`, `**Wil**bur’s`, `**Fern**’s`): never bold an unstressed verb clitic (`’s`, `’re`, `’ve`, `’ll`, `’d`, `’m`).
  - **No spaces or `{`/`}` inside `**...**`**: bold markers must wrap only the stressed syllable/word, never multiple words at once.
- **Unstressed function words** (`a, an, the`; prepositions; conjunctions; unstressed pronouns `I, you, he, she, it, we, they, me, him, her, us, them, my, your, his, its, our, their, who, which`; unstressed auxiliaries/modals `is, am, are, was, were, be, been, have, has, had, do, did, will, would, can, could, should, may, might, must`; infinitive `to`): leave unbolded.

### 2.3. Underlined Keywords `{...}`
- Wrap **45 to 75** high-value words, phrasal verbs, collocations, or idioms per part in `{...}`:
  - Single word: `{**runt**}`
  - Multi-word phrase within one chunk: `{**do** a**way** with}`, `{**caught** **up** with}`, `{a **mat**ter of **life** and **death**}`
- Do not include commas, periods, or semicolons inside `{...}` (place outer punctuation outside `}`, e.g. `{**ax**}?”` or `{**hog**house},”`).
