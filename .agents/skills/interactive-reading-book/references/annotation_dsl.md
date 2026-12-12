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
          "“WHERE/adv’S/v PApa/n GOing/v",
          "with/prep that/adj {AX}/n?”",
          "SAID/v FERN/n to/prep her/pro MOTHer/n",
          "as/conj they/pro were/v {SETting/v the/art TAble/n}",
          "for/prep BREAKfast/n."
        ]
      },
      {
        "ks": null,
        "chunks": [
          "“OUT/adv to/prep the/art {HOGhouse}/n,”",
          "{rePLIED}/v MRS./n ARable/n."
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
2. **`"paragraphs"`** *(array)*: Must have the **EXACT same length and order** as `"paragraphs"` in `inputs/<part_id>.json`. Each element `paragraphs[i]` is a list of sentence objects `{"ks": "ks-N" | null, "chunks": [...]}` reconstructing `inputs.paragraphs[i].text`.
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

## 2. Strict Chunk & Token DSL Rules

### 2.1. 100% Text & Punctuation Fidelity
- Never omit, insert, or alter any word or punctuation mark from `inputs.paragraphs[i].text`.
- Split each sentence into natural beginner-friendly **breath/thought groups (`chunks`)** of ~2–7 words:
  - Keep articles/determiners/adjectives attached to their noun (`a/art {magNIFicent/adj} {PICture/n}`).
  - Keep prepositions attached to short noun phrases (`in/prep the/art BARN/n`).
  - Keep subject pronouns attached to auxiliaries/short verbs (`I/pro DON’T/v SEE/v`).
  - **Never** let an underlined `{...}` span cross from one chunk string into the next chunk string.

### 2.2. 10 Allowed Part-of-Speech Tags (`/pos`)
Every word token must carry one of these 10 tags after `/`:
- `/n` — **Danh từ**: common & proper nouns, titles (`MR./n`, `MRS./n`, `DR./n`), possessive nouns (`FERN’S/n`, `ZUCKermans’/n`).
- `/pro` — **Đại từ**: personal (`I, you, he, she, it, we, they, me, him, her, us, them`), possessive (`my, your, his, her, its, our, their, mine, yours`), reflexive (`mySELF, himSELF`), relative/interrogative pronouns (`who, whom, which, what, that`), indefinite pronouns (`ANything, SOMEthing, NObody, EVerybody, OTHers, ONE`).
- `/v` — **Động từ**: main verbs, auxiliaries/modals (`is, was, were, have, had, will, would, can, could, should, may, might, must`), negative contractions (`DON’T/v, DIDn’t/v, COULDn’t/v, WON’T/v`), and **infinitive marker `to/v`** before a verb (note: `to` before a noun phrase is `to/prep`).
- `/adj` — **Tính từ**: descriptive adjectives, demonstratives/quantifiers modifying a noun (`this/adj, that/adj, some/adj, any/adj, all/adj, no/adj, every/adj, other/adj`), adjectival participles.
- `/adv` — **Trạng từ**: adverbs of manner/time/place/degree, `NOT/adv`, existential `THERE/adv`, phrasal-verb particles (`UP/adv, OUT/adv, DOWN/adv, aWAY/adv, BACK/adv, ON/adv`), interrogative adverbs (`WHERE/adv, WHEN/adv, WHY/adv, HOW/adv`).
- `/num` — **Số từ**: cardinal & ordinal numbers (`ONE/num, TWO/num, EIGHT/num, FIRST/num, SECond/num, HUNdreds/num`).
- `/prep` — **Giới từ**: `in, on, at, of, from, with, by, for, about, into, over, under, through, between, without, to` (before NP).
- `/conj` — **Liên từ**: `and, but, or, nor, so, for, yet, as, if, when, while, because, since, although, though, than, that, whether, until`.
- `/art` — **Mạo từ**: strictly `a/art`, `an/art`, `the/art`.
- `/int` — **Thán từ**: `OH/int, WELL/int, PLEASE/int, HURray/int, OUCH/int, YES/int, NO/int` (interjection), `saluTAtions/int, good-BYE/int`.

### 2.3. Contractions & Standalone Punctuation
- **Pronoun/Adverb + Verb Clitics** (`’s, ’re, ’ve, ’ll, ’d, ’m`): split into two tags on one token:
  `It/pro’s/v`, `I/pro’ll/v`, `You/pro’re/v`, `WHERE/adv’S/v`, `There/adv’s/v`, `LET/v’S/pro`.
- **Negative Verb Contractions**: single `/v` tag: `DON’T/v`, `DIDn’t/v`, `COULDn’t/v`, `ISn’t/v`, `CAN’T/v`.
- **Possessive Nouns**: single `/n` tag: `WILbur’s/n`, `ARables’/n`.
- **Standalone Punctuation Tokens**: standalone em-dash `—` or spaced ellipsis dots `. . .` (separated by spaces) must be left untagged (`—`, `. . .”`).

### 2.4. Primary Stressed Syllable Capitalization
Check `reference_stress_hints` in `inputs/<part_id>.json` first for project-wide consistency.
- **Content words** (nouns, main verbs, adjectives, adverbs, numbers, interjections, negative contractions `DON’T, DIDn’t`, question words `WHERE, WHAT, WHY, HOW`):
  - **1-syllable content words** (including `-ed` verbs where `-ed` is pronounced `/t/` or `/d/`, such as `WALKED`, `LOOKED`, `STOPPED`, `CLIMBED`, `SMELLED`): **ALL CAPS**.
  - **Multi-syllable content words**: uppercase **ONLY the primary stressed syllable**, keeping all other syllables lowercase: `MORning/n`, `BREAKfast/n`, `inJUStice/n`, `magNIFicent/adj`, `terRIFic/adj`, `conTINued/v`, `rePLIED/v`, `underSTAND/v`, `imMEdiately/adv`. Never insert extra hyphens!
- **Unstressed function words** (`a, an, the`; prepositions; conjunctions; unstressed pronouns `I, you, he, she, it, we, they, me, him, her, us, them, my, your, his, its, our, their, who, which`; unstressed auxiliaries/modals `is, am, are, was, were, be, been, have, has, had, do, did, will, would, can, could, should, may, might, must`; infinitive `to`): keep lowercase (capitalize initial letter only at sentence start, or `I`).

### 2.5. Underlined Keywords `{...}`
- Wrap **45 to 75** high-value words, phrasal verbs, collocations, or idioms per part in `{...}`:
  - Single word: `{RUNT}/n` or `{RUNT/n}`
  - Multi-word phrase within one chunk: `{DO/v aWAY/adv with/prep}`, `{CAUGHT/v UP/adv with/prep}`, `{a/art MATter/n of/prep LIFE/n and/conj DEATH/n}`
- Do not include commas, periods, or semicolons inside `{...}`.
