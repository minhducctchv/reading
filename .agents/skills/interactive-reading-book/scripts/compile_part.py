#!/usr/bin/env python3
"""
Validates compact DSL JSON annotations (annotations/<part_id>.json) against the
source paragraphs in parts.json and compiles interactive reading HTML files.
"""
import argparse
import glob
import html
import json
import os
import re
import sys

VALID_POS = {"n", "pro", "v", "adj", "adv", "num", "prep", "conj", "art", "int"}
ABBREVS_WITH_DOT = {
    "mr.", "mrs.", "ms.", "dr.", "st.", "jr.", "sr.", "prof.", "rev.",
    "gen.", "col.", "capt.", "lt.", "sgt.", "no.", "vs.", "etc.", "a.m.", "p.m."
}
SPECIAL_TRAILING_APOS = {"ol’", "ma’am"}


def default_repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))


def resolve_template_path(repo_root, explicit_template=None):
    if explicit_template:
        return explicit_template
    preferred = os.path.join(repo_root, "the_little_prince", "chapter_18.html")
    if os.path.exists(preferred):
        return preferred
    candidates = sorted(glob.glob(os.path.join(repo_root, "*", "chapter_*.html")))
    if not candidates:
        raise FileNotFoundError("No reference chapter_*.html template found in repository")
    return candidates[0]


def normalize_plain_for_compare(s):
    s = s.replace("'", "’").replace("‘", "’")
    s = s.replace("“", '"').replace("”", '"')
    s = re.sub(r"\s+", " ", s).strip()
    return s.lower()


def is_abbrev_with_dot(word_str):
    lw = word_str.lower()
    if lw in ABBREVS_WITH_DOT:
        return True
    # Single-letter middle initials like A., E., B.
    if re.match(r"^[a-z]\.$", lw):
        return True
    return False


def parse_chunk_dsl(chunk_str, single_quote_state):
    tokens = chunk_str.strip().split()
    if not tokens:
        raise ValueError("Empty chunk found")

    html_parts = []
    plain_parts = []
    underlined_accum = []
    completed_underlines = []
    in_u = False

    for raw_tok in tokens:
        tok = raw_tok

        if "/" not in tok:
            stripped_braces = tok.replace("{", "").replace("}", "")
            if re.search(r"[A-Za-z0-9]", stripped_braces):
                raise ValueError(f"Word token missing /pos tag: {raw_tok!r} in chunk {chunk_str!r}")
            if "{" in tok or "}" in tok:
                raise ValueError(f"Braces around pure punctuation token {raw_tok!r}")
            html_parts.append(html.escape(tok))
            plain_parts.append(tok)
            if in_u:
                underlined_accum.append(tok)
            continue

        lead_before_u = ""
        opens_u = False
        idx = 0
        while idx < len(tok):
            ch = tok[idx]
            if ch == "{":
                if in_u or opens_u:
                    raise ValueError(f"Nested '{{' in token {raw_tok!r}")
                opens_u = True
                idx += 1
            elif ch in '“"‘\'(—':
                if ch in "‘'":
                    single_quote_state["open"] = True
                    ch = "‘"
                elif ch == '"':
                    ch = "“"
                lead_before_u += ch
                idx += 1
            else:
                break

        rem = tok[idx:]
        closes_u = False
        if "}" in rem:
            if rem.count("}") > 1:
                raise ValueError(f"Multiple '}}' in token {raw_tok!r}")
            closes_u = True
            rem = rem.replace("}", "")

        m_end_pos = re.match(
            r"^(.*?/(?:n|pro|v|adj|adv|num|prep|conj|art|int))([^A-Za-z0-9]*)$",
            rem,
        )
        if not m_end_pos:
            raise ValueError(f"Invalid /pos syntax in token {raw_tok!r} (remainder: {rem!r})")

        tagged_core = m_end_pos.group(1)
        trail_after = m_end_pos.group(2).replace('"', "”")

        seg_pattern = re.compile(
            r"^(.+?)/(n|pro|v|adj|adv|num|prep|conj|art|int)"
            r"(?:([’'][A-Za-z]+)/(n|pro|v|adj|adv|num|prep|conj|art|int))?$"
        )
        m_seg = seg_pattern.match(tagged_core)
        if not m_seg:
            raise ValueError(f"Cannot parse word/pos segments in {raw_tok!r} -> {tagged_core!r}")

        w1, pos1, w2, pos2 = m_seg.group(1), m_seg.group(2), m_seg.group(3), m_seg.group(4)

        target_w = w2 if w2 is not None else w1
        peeled_inner_trail = ""
        while target_w:
            last_ch = target_w[-1]
            if last_ch in ',!?;:”)—"':
                if last_ch == '"':
                    last_ch = "”"
                peeled_inner_trail = last_ch + peeled_inner_trail
                target_w = target_w[:-1]
            elif last_ch == ".":
                if is_abbrev_with_dot(target_w):
                    break
                peeled_inner_trail = last_ch + peeled_inner_trail
                target_w = target_w[:-1]
            elif last_ch in "’'":
                lw_norm = target_w.lower().replace("'", "’")
                is_plural_poss = lw_norm.endswith("s’") or lw_norm in SPECIAL_TRAILING_APOS
                if is_plural_poss and not single_quote_state["open"]:
                    break
                if single_quote_state["open"]:
                    single_quote_state["open"] = False
                    peeled_inner_trail = "’" + peeled_inner_trail
                    target_w = target_w[:-1]
                else:
                    peeled_inner_trail = "’" + peeled_inner_trail
                    target_w = target_w[:-1]
            else:
                break

        if w2 is not None:
            w2 = target_w
        else:
            w1 = target_w

        for ch in trail_after:
            if ch in "’'" and single_quote_state["open"]:
                single_quote_state["open"] = False

        full_trail = peeled_inner_trail + trail_after
        if not w1:
            raise ValueError(f"Empty word before /{pos1} in {raw_tok!r}")

        if w2 is not None:
            spans_html = (
                f'<span class="{pos1}">{html.escape(w1)}</span>'
                f'<span class="{pos2}">{html.escape(w2)}</span>'
            )
            word_plain = w1 + w2
        else:
            spans_html = f'<span class="{pos1}">{html.escape(w1)}</span>'
            word_plain = w1

        piece_html = ""
        if lead_before_u:
            piece_html += html.escape(lead_before_u)
        if opens_u:
            in_u = True
            underlined_accum = []
            piece_html += "<u>"

        piece_html += spans_html
        if in_u:
            underlined_accum.append(word_plain)

        if closes_u:
            if not in_u:
                raise ValueError(f"Closing '}}' without matching '{{' at {raw_tok!r} in chunk {chunk_str!r}")
            in_u = False
            piece_html += "</u>"
            completed_underlines.append(" ".join(underlined_accum))
            underlined_accum = []

        if full_trail:
            piece_html += html.escape(full_trail)

        html_parts.append(piece_html)
        plain_parts.append(lead_before_u + word_plain + full_trail)

    if in_u:
        raise ValueError(f"Unclosed '{{' inside chunk (underlines must not cross chunks): {chunk_str!r}")

    return " ".join(html_parts), " ".join(plain_parts), completed_underlines


def load_reference_sections(template_path):
    ref = open(template_path, encoding="utf-8").read()
    style_block = re.search(r"(<style>.*?</style>)", ref, re.S).group(1)
    if ".chapter-nav" not in style_block:
        nav_css = """
    .chapter-nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin-top: 2.5rem;
      padding-top: 1.35rem;
      border-top: 1px solid var(--border);
      font-size: 0.92rem;
    }

    .nav-link {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.45rem 0.85rem;
      border: 1px solid var(--border);
      border-radius: 9px;
      background-color: var(--bg);
      color: var(--text);
      text-decoration: none;
      font-weight: 500;
      transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }

    .nav-link:hover {
      background-color: #eff6ff;
      border-color: #bfdbfe;
      color: #1d4ed8;
    }

    .nav-placeholder {
      min-width: 1px;
    }
"""
        style_block = style_block.replace(
            "    @media (max-width: 640px) {",
            nav_css + "\n    @media (max-width: 640px) {",
        )
    legend_block = re.search(r'(<section class="legend".*?</section>)', ref, re.S).group(1)
    overlays_block = re.search(r"(<!-- Keyword Popover -->.*?aside>)", ref, re.S).group(1)
    js_tail = ref.split("/* ==================== Keyword Popover ==================== */")[1]
    return style_block, legend_block, overlays_block, js_tail


def locate_parts_file(work_dir):
    for name in ("parts.json", "parts_clean.json"):
        p = os.path.join(work_dir, name)
        if os.path.exists(p):
            return p
    raise FileNotFoundError(f"Could not find parts.json in {work_dir}")


def compile_one_part(part_meta, work_dir, out_dir, template_sections):
    part_id = part_meta["part_id"]
    ann_path = os.path.join(work_dir, "annotations", f"{part_id}.json")
    if not os.path.exists(ann_path):
        raise FileNotFoundError(f"Annotation file not found: {ann_path}")

    ann = json.load(open(ann_path, encoding="utf-8"))
    vi_title = (ann.get("vi_title") or "").strip()
    if not vi_title or len(vi_title) < 6:
        raise ValueError("Missing or too-short 'vi_title' (Vietnamese summary title for TOC)")

    expected_paras = part_meta["paragraphs"]
    ann_paras = ann.get("paragraphs")
    if not isinstance(ann_paras, list) or len(ann_paras) != len(expected_paras):
        raise ValueError(
            f"Paragraph count mismatch: expected {len(expected_paras)}, "
            f"got {len(ann_paras) if isinstance(ann_paras, list) else 'non-list'}"
        )

    keywords = ann.get("keywords")
    if not isinstance(keywords, dict):
        raise ValueError("'keywords' must be a JSON object")

    norm_keywords = {}
    for k, v in keywords.items():
        nk = re.sub(r"\s+", " ", k.strip().lower()).replace("'", "’")
        if not isinstance(v, list) or len(v) != 4 or not all(isinstance(x, str) and x.strip() for x in v):
            raise ValueError(f"Keyword {k!r} must map to [pos_vi, meaning_vi, ipa, vi_phonetic]")
        norm_keywords[nk] = v
        if "’" in nk:
            norm_keywords[nk.replace("’", "'")] = v

    key_sentences = ann.get("key_sentences")
    if not isinstance(key_sentences, dict):
        raise ValueError("'key_sentences' must be a JSON object")

    story_paras_html = []
    all_u_occurrences = []
    seen_ks_ids = []

    for pi, (exp_p, sentences) in enumerate(zip(expected_paras, ann_paras)):
        if not isinstance(sentences, list) or len(sentences) == 0:
            raise ValueError(f"Paragraph {pi} must be a non-empty list of sentence objects")

        sq_state = {"open": False}
        sent_html_list = []
        reconstructed_sents = []

        for si, sent_obj in enumerate(sentences):
            is_last_sent = si == len(sentences) - 1
            ks_id = sent_obj.get("ks")
            chunks = sent_obj.get("chunks")
            if not isinstance(chunks, list) or len(chunks) == 0:
                raise ValueError(f"Paragraph {pi}, sentence {si}: 'chunks' must be a non-empty list")

            chunk_html_list = []
            chunk_plain_list = []
            for ci, ch_str in enumerate(chunks):
                is_last_chunk = ci == len(chunks) - 1
                ch_html, ch_plain, u_list = parse_chunk_dsl(ch_str, sq_state)
                all_u_occurrences.extend((pi, u_phrase) for u_phrase in u_list)
                chunk_plain_list.append(ch_plain)

                chunk_cls = "chunk sent-end" if (not ks_id and not is_last_sent and is_last_chunk) else "chunk"
                chunk_html_list.append(f'<span class="{chunk_cls}">{ch_html}</span>')

            joined_chunks_html = '<span class="sep" aria-hidden="true">·</span> '.join(chunk_html_list)
            sent_plain = " ".join(chunk_plain_list)
            reconstructed_sents.append(sent_plain)

            if ks_id:
                if ks_id in seen_ks_ids:
                    raise ValueError(f"Duplicate ks id {ks_id!r} at paragraph {pi}")
                seen_ks_ids.append(ks_id)
                if ks_id not in key_sentences:
                    raise ValueError(f"Paragraph {pi} references {ks_id!r}, missing from 'key_sentences'")
                ks_data = key_sentences[ks_id]
                for req_field in ("en", "vi", "grammar"):
                    if req_field not in ks_data:
                        raise ValueError(f"key_sentences[{ks_id!r}] missing {req_field!r}")
                if not isinstance(ks_data["vi"], str) or len(ks_data["vi"].strip()) < 5:
                    raise ValueError(f"key_sentences[{ks_id!r}]['vi'] is empty or too short")
                if not isinstance(ks_data["grammar"], list) or len(ks_data["grammar"]) < 2:
                    raise ValueError(f"key_sentences[{ks_id!r}]['grammar'] must have >= 2 items")

                if normalize_plain_for_compare(ks_data["en"]).strip('"') != normalize_plain_for_compare(sent_plain).strip('"'):
                    raise ValueError(
                        f"key_sentences[{ks_id!r}]['en'] does not match sentence in paragraph {pi}!\n"
                        f"  Sentence plain: {sent_plain!r}\n"
                        f"  ks['en']      : {ks_data['en']!r}"
                    )

                ks_cls = "ks" if is_last_sent else "ks sent-end"
                btn_html = (
                    f'<button type="button" class="ks-btn" data-ks="{ks_id}" '
                    f'title="Nghĩa tiếng Việt &amp; Giải thích ngữ pháp" '
                    f'aria-label="Xem nghĩa tiếng Việt và giải thích ngữ pháp">'
                    f'<svg width="13" height="13" aria-hidden="true"><use href="#icon-ks"></use></svg></button>'
                )
                sent_html_list.append(f'<span class="{ks_cls}" data-ks="{ks_id}">{joined_chunks_html}{btn_html}</span>')
            else:
                sent_html_list.append(joined_chunks_html)

        recon_para = " ".join(reconstructed_sents)
        if normalize_plain_for_compare(recon_para) != normalize_plain_for_compare(exp_p):
            w_exp = normalize_plain_for_compare(exp_p).split()
            w_got = normalize_plain_for_compare(recon_para).split()
            diff_idx = 0
            while diff_idx < min(len(w_exp), len(w_got)) and w_exp[diff_idx] == w_got[diff_idx]:
                diff_idx += 1
            ctx_exp = " ".join(w_exp[max(0, diff_idx - 4) : diff_idx + 6])
            ctx_got = " ".join(w_got[max(0, diff_idx - 4) : diff_idx + 6])
            raise ValueError(
                f"Paragraph {pi} text mismatch at word #{diff_idx}!\n"
                f"  EXPECTED around diff: ... {ctx_exp} ...\n"
                f"  GOT around diff     : ... {ctx_got} ...\n"
                f"  Full EXPECTED: {exp_p}"
            )

        inner_p = "\n        ".join(sent_html_list)
        story_paras_html.append(f"      <p>\n        {inner_p}\n      </p>")

    missing_kws = []
    for pi, u_phrase in all_u_occurrences:
        lu = re.sub(r"\s+", " ", u_phrase.strip().lower())
        if lu not in norm_keywords:
            missing_kws.append((pi, lu))
    if missing_kws:
        samples = ", ".join(f"{lu!r} (P{pi})" for pi, lu in missing_kws[:15])
        raise ValueError(f"{len(missing_kws)} underlined keyword(s) missing from 'keywords': {samples}")

    min_u = max(18, part_meta["word_count"] // 18)
    if len(all_u_occurrences) < min_u:
        raise ValueError(f"Too few underlined keywords: got {len(all_u_occurrences)}, expected >= {min_u}")

    if len(seen_ks_ids) < 5 or len(seen_ks_ids) > 16:
        raise ValueError(f"Expected 5..16 key sentences per part, got {len(seen_ks_ids)}")

    expected_ks_seq = [f"ks-{i}" for i in range(1, len(seen_ks_ids) + 1)]
    if seen_ks_ids != expected_ks_seq:
        raise ValueError(f"Key sentence IDs must be sequential {expected_ks_seq}, got {seen_ks_ids}")

    ordered_ks = {kid: key_sentences[kid] for kid in expected_ks_seq}
    style_block, legend_block, overlays_block, js_tail = template_sections
    js_tail = re.sub(
        r'const HIGHLIGHT_STORAGE_KEY = "[^"]+";',
        f'const HIGHLIGHT_STORAGE_KEY = "{part_meta["storage_key"]}";',
        js_tail,
    )

    prev_html = (
        f'<a class="nav-link" href="{part_meta["prev_filename"]}">← Phần trước</a>'
        if part_meta.get("prev_filename")
        else '<span class="nav-placeholder"></span>'
    )
    next_html = (
        f'<a class="nav-link" href="{part_meta["next_filename"]}">Phần tiếp theo →</a>'
        if part_meta.get("next_filename")
        else '<span class="nav-placeholder"></span>'
    )
    nav_block = (
        f'    <nav class="chapter-nav" aria-label="Điều hướng chương">\n'
        f"      {prev_html}\n"
        f'      <a class="nav-link" href="../index.html">Mục lục</a>\n'
        f"      {next_html}\n"
        f"    </nav>"
    )

    story_joined = "\n\n".join(story_paras_html)
    kw_json_str = json.dumps(norm_keywords, ensure_ascii=False, indent=6)
    ks_json_str = json.dumps(ordered_ks, ensure_ascii=False, indent=6)

    full_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{html.escape(part_meta["h1_title"])}</title>
  {style_block}
</head>
<body>
  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <symbol id="icon-ks" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
    </symbol>
  </svg>

  <main>
    <header>
      <h1>{html.escape(part_meta["h1_title"])}</h1>
      <p class="subtitle">Chia thành các cụm hơi (chunks) dễ tập đọc &amp; phát âm, IN HOA âm tiết trọng âm, tô màu 10 loại từ, gạch chân từ khóa &amp; giải thích câu trọng tâm</p>
    </header>

    {legend_block}

    <article class="story">
{story_joined}
    </article>

{nav_block}
  </main>

  {overlays_block}

  <script>
    const KEYWORDS = {kw_json_str};

    const KEY_SENTENCES = {ks_json_str};

    /* ==================== Keyword Popover ==================== */{js_tail}"""

    os.makedirs(out_dir, exist_ok=True)
    out_file = os.path.join(out_dir, part_meta["filename"])
    with open(out_file, "w", encoding="utf-8") as f:
        f.write(full_html)

    story_check = re.search(r'<article class="story">(.*?)</article>', full_html, re.S).group(1)
    u_tags = re.findall(r"<u>(.*?)</u>", story_check, re.S)
    for u_inner in u_tags:
        raw_u = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html.unescape(u_inner))).strip().lower()
        if raw_u not in norm_keywords:
            raise AssertionError(f"Post-compile check failed: <u> text {raw_u!r} not in KEYWORDS!")

    print(
        f"SUCCESS: {part_meta['filename']} compiled ({len(full_html)} bytes, "
        f"{part_meta['word_count']} words, {len(u_tags)} <u> tags, {len(ordered_ks)} key sentences)"
    )


def main():
    ap = argparse.ArgumentParser(description="Validate and compile interactive reading HTML part(s).")
    ap.add_argument("--work-dir", required=True, help="Scratch directory containing parts.json and annotations/")
    ap.add_argument("--out-dir", required=True, help="Output directory for compiled HTML files")
    ap.add_argument("--template", default=None, help="Optional reference chapter HTML file")
    ap.add_argument("--repo-root", default=default_repo_root(), help="Repository root path")
    ap.add_argument("target", help="Specific part_id (e.g. ch1_p1) or 'all'")
    args = ap.parse_args()

    parts_file = locate_parts_file(args.work_dir)
    parts = json.load(open(parts_file, encoding="utf-8"))
    template_path = resolve_template_path(args.repo_root, args.template)
    template_sections = load_reference_sections(template_path)

    if args.target == "all":
        for pt in parts:
            compile_one_part(pt, args.work_dir, args.out_dir, template_sections)
    else:
        part_meta = next((p for p in parts if p["part_id"] == args.target), None)
        if not part_meta:
            print(f"ERROR: Unknown part_id {args.target!r}", file=sys.stderr)
            sys.exit(1)
        compile_one_part(part_meta, args.work_dir, args.out_dir, template_sections)


if __name__ == "__main__":
    main()
