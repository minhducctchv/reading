---
name: interactive-reading-book
description: >-
  Convert raw English books (.txt, .pdf, or chapters) into moderate-length
  interactive HTML reading files with breath-group chunks, primary stressed
  syllable capitalization, 10 part-of-speech colors, clickable Vietnamese
  vocabulary popovers, and key-sentence grammar drawers, then register them in
  index.html. Use whenever the user asks to add, convert, or generate reading
  files for a new book or chapter in this repository.
---

# Interactive Reading Book Builder

Use this workflow to transform a raw English book into interactive HTML reading pages matching `the_little_prince/` and `charlottes_web/`.

## Core Invariants

1. **Zero OCR / Text Corruption**: Clean and audit 100% of the raw text before splitting or annotating. Never pass raw OCR noise to annotator agents.
2. **Moderate File Length (~500–700 words/file)**: Keep chapters `<= 760` words as a single file (`chapter_<N>.html`); split longer chapters at natural scene/paragraph boundaries into balanced parts (`chapter_<N>_<P>.html`) averaging ~600 words.
3. **DSL -> Deterministic Compiler (Never Raw HTML by Hand)**: Author compact JSON annotations following [annotation_dsl.md](./references/annotation_dsl.md) and validate/compile via [compile_part.py](./scripts/compile_part.py) rather than writing raw `<span>` HTML directly.
4. **Batched Parallel Workflow**: Orchestrate part annotations with `run_workflow` in batches of 8–10 parallel agents so progress persists per batch and avoids rate-limit spikes.

## Step-by-Step Procedure

### Step 1: Clean & Audit Raw Book Text

Write a one-off cleaning script in `<artifact_dir>/scratch/` to produce `chapters_clean.json` with schema:

```json
[
  {
    "chapter": 1,
    "title": "Before Breakfast",
    "paragraphs": [
      "First clean paragraph...",
      "Second clean paragraph..."
    ]
  }
]
```

*(Use `""` for `"title"` if the book's chapters do not have titles.)*

Mandatory audit checks on `chapters_clean.json` before proceeding:
- Strip front/back matter, running page headers, standalone page numbers, and illustration artifacts.
- Fix chapter-opening drop-cap splits (e.g., `W HERE'S` -> `“Where’s`, missing dropped initial letters, or column-interleaved lines next to large drop caps).
- Rejoin end-of-line hyphenations while preserving genuine compound hyphens (`good-bye`, `well-known`, `head-down`).
- Merge paragraphs split mid-sentence or mid-unclosed-quote across page breaks; restore missing paragraph breaks between consecutive lines spoken by different speakers.
- Audit weird character tokens, unbalanced quotes (`“` vs `”`), short opening adverbial phrases ending in `.` instead of `,`, and unique word lists (`freq == 1`, `freq == 2`, `freq >= 3`) to eliminate all OCR typos (`rn`/`m`, `l`/`I`/`7`, `c`/`e`, `v`/`y`, `cl`/`d`).

### Step 2: Split Chapters & Prepare Agent Inputs

Run [split_book.py](./scripts/split_book.py) to split long chapters into ~600-word parts and harvest reference stressed word forms from existing HTML books in the repository:

```powershell
python ".agents/skills/interactive-reading-book/scripts/split_book.py" `
  --chapters "<scratch>/chapters_clean.json" `
  --work-dir "<scratch>/<book_slug>_build" `
  --book-slug "<book_slug>" `
  --book-title "<Book Display Title>" `
  --target-words 600
```

Verify the printed word-count summary (`min` ~350, `max` ~750, `avg` ~550–620).

### Step 3: Pilot One Part First

Before fanning out across all parts:
1. Read [annotation_dsl.md](./references/annotation_dsl.md) and `<scratch>/<book_slug>_build/inputs/<first_part_id>.json`.
2. Author `<scratch>/<book_slug>_build/annotations/<first_part_id>.json`.
3. Compile and validate it:
   ```powershell
   python ".agents/skills/interactive-reading-book/scripts/compile_part.py" `
     --work-dir "<scratch>/<book_slug>_build" `
     --out-dir "<workspace>/<book_slug>" `
     <first_part_id>
   ```
4. Confirm `SUCCESS:` output so `<first_part_id>.json` serves as a verified gold-standard example for worker agents.

### Step 4: Fan Out Remaining Parts via `run_workflow`

Read the `run-workflow` skill and write a workflow script in `<scratch>/` that:
- Loads `parts.json` and skips parts whose compiled HTML file already exists and is valid.
- Batches remaining parts in groups of **8–10** (`BATCH_SIZE = 9`) and runs `await parallel(batch, ...)` per phase.
- Instructs each worker agent (`type_name="self"`) to:
  1. Read `.agents/skills/interactive-reading-book/references/annotation_dsl.md` and its assigned `inputs/<part_id>.json` (and optionally lines 1–100 of `annotations/<first_part_id>.json`).
  2. Write `annotations/<part_id>.json` with `45–75` underlined `{...}` keyword occurrences and `8–12` sequential `ks-1..ks-N` key sentences.
  3. Run `compile_part.py` on `<part_id>` via `run_command`, fix any reported word/POS/keyword/key-sentence error with `edit_file`, and only call `finish` after `compile_part.py` exits with code `0` (`SUCCESS:`).

### Step 5: Compile All Parts, Update `index.html` & Verify

1. Re-compile all parts in one sweep to guarantee uniform output:
   ```powershell
   python ".agents/skills/interactive-reading-book/scripts/compile_part.py" `
     --work-dir "<scratch>/<book_slug>_build" `
     --out-dir "<workspace>/<book_slug>" `
     all
   ```
2. Register/update the book in `index.html` and run full end-to-end verification:
   ```powershell
   python ".agents/skills/interactive-reading-book/scripts/update_catalog.py" `
     --work-dir "<scratch>/<book_slug>_build" `
     --book-id "<kebab-book-id>" `
     --book-title "<Book Display Title>" `
     --author "<Author Name>"
   ```
