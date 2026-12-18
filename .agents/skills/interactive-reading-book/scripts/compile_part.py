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

LEFTOVER_POS_RE = re.compile(r"[A-Za-z]/(n|pro|v|adj|adv|num|prep|conj|art|int)(?:[^A-Za-z]|$)")
ABBREVS_WITH_DOT = {
    "mr.", "mrs.", "ms.", "dr.", "st.", "jr.", "sr.", "prof.", "rev.",
    "gen.", "col.", "capt.", "lt.", "sgt.", "no.", "vs.", "etc.", "a.m.", "p.m."
}


def is_abbrev_with_dot(word_str):
    lw = word_str.lower()
    return lw in ABBREVS_WITH_DOT or bool(re.match(r"^[a-z]\.$", lw))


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


def render_stress_and_escape(text_segment):
    """Convert **syllable** markers to <strong>syllable</strong> and escape HTML."""
    if "*" not in text_segment:
        return html.escape(text_segment)

    out = []
    pos = 0
    while pos < len(text_segment):
        start = text_segment.find("**", pos)
        if start == -1:
            rem = text_segment[pos:]
            if "*" in rem:
                raise ValueError(f"Stray '*' in text segment: {text_segment!r}")
            out.append(html.escape(rem))
            break
        before = text_segment[pos:start]
        if "*" in before:
            raise ValueError(f"Stray '*' before '**' in text segment: {text_segment!r}")
        out.append(html.escape(before))

        end = text_segment.find("**", start + 2)
        if end == -1:
            raise ValueError(f"Unclosed '**' in text segment: {text_segment!r}")
        inner = text_segment[start + 2 : end]
        if not inner:
            raise ValueError(f"Empty '****' in text segment: {text_segment!r}")
        if "*" in inner or re.search(r"\s", inner) or "{" in inner or "}" in inner:
            raise ValueError(
                f"Invalid content inside '**...**' (must be single-word syllable, no spaces/braces): {inner!r}"
            )
        out.append(f"<strong>{html.escape(inner)}</strong>")
        pos = end + 2
    return "".join(out)


def parse_chunk_dsl(chunk_str):
    text = chunk_str.strip()
    if not text:
        raise ValueError("Empty chunk found")

    if LEFTOVER_POS_RE.search(text):
        raise ValueError(f"Deprecated /pos tag found in chunk (POS colors were removed): {chunk_str!r}")

    html_parts = []
    completed_underlines = []
    pos = 0
    n = len(text)

    while pos < n:
        open_idx = text.find("{", pos)
        close_idx = text.find("}", pos)

        if close_idx != -1 and (open_idx == -1 or close_idx < open_idx):
            raise ValueError(f"Unmatched '}}' in chunk: {chunk_str!r}")

        if open_idx == -1:
            html_parts.append(render_stress_and_escape(text[pos:]))
            break

        if open_idx > pos:
            html_parts.append(render_stress_and_escape(text[pos:open_idx]))

        next_open = text.find("{", open_idx + 1)
        end_brace = text.find("}", open_idx + 1)
        if end_brace == -1:
            raise ValueError(f"Unclosed '{{' inside chunk (underlines must not cross chunks): {chunk_str!r}")
        if next_open != -1 and next_open < end_brace:
            raise ValueError(f"Nested '{{' in chunk: {chunk_str!r}")

        u_raw = text[open_idx + 1 : end_brace]
        u_plain = u_raw.replace("**", "")
        if not u_plain.strip() or not re.search(r"[A-Za-z0-9]", u_plain):
            raise ValueError(f"Empty or punctuation-only '{{...}}' in chunk: {chunk_str!r}")
        if u_plain[0] in ",.;:" or (u_plain[-1] in ",;:") or (u_plain[-1] == "." and not is_abbrev_with_dot(u_plain.split()[-1])):
            raise ValueError(f"Do not include outer ,.;: inside '{{...}}': {u_raw!r}")

        html_parts.append(f"<u>{render_stress_and_escape(u_raw)}</u>")
        completed_underlines.append(re.sub(r"\s+", " ", u_plain).strip())
        pos = end_brace + 1

    plain_text = re.sub(r"\s+", " ", text.replace("**", "").replace("{", "").replace("}", "")).strip()
    return "".join(html_parts), plain_text, completed_underlines


def load_reference_sections(template_path):
    ref = open(template_path, encoding="utf-8").read()
    style_block = re.search(r"(<style>.*?</style>)", ref, re.S).group(1)

    if ".story strong" not in style_block:
        strong_css = "\n    .story strong {\n      font-weight: 700;\n      color: var(--heading);\n    }\n"
        style_block = style_block.replace(
            "    /* Keyword underlines */",
            strong_css + "\n    /* Keyword underlines */",
        )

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

    overlays_block = re.search(r"(<!-- Keyword Popover -->.*?)(?=\s*<script>)", ref, re.S).group(1).rstrip()
    js_tail = ref.split("/* ==================== Keyword Popover ==================== */")[1]
    return style_block, overlays_block, js_tail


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

        sent_html_list = []
        reconstructed_sents = []

        for si, sent_obj in enumerate(sentences):
            is_last_sent = si == len(sentences) - 1
            ks_id = sent_obj.get("ks")
            chunks = sent_obj.get("chunks")
            if not isinstance(chunks, list) or len(chunks) == 0:
                raise ValueError(f"Paragraph {pi}, sentence {si}: 'chunks' must be a non-empty list")

            chunk_vi = sent_obj.get("chunk_vi")
            if chunk_vi is not None:
                if (
                    not isinstance(chunk_vi, list)
                    or len(chunk_vi) != len(chunks)
                    or not all(isinstance(v, str) and v.strip() for v in chunk_vi)
                ):
                    raise ValueError(
                        f"Paragraph {pi}, sentence {si}: 'chunk_vi' must be a list of {len(chunks)} non-empty strings"
                    )

            chunk_html_list = []
            chunk_plain_list = []
            for ci, ch_str in enumerate(chunks):
                is_last_chunk = ci == len(chunks) - 1
                ch_html, ch_plain, u_list = parse_chunk_dsl(ch_str)
                all_u_occurrences.extend((pi, u_phrase) for u_phrase in u_list)
                chunk_plain_list.append(ch_plain)

                vi_attr = f' data-vi="{html.escape(chunk_vi[ci].strip(), quote=True)}"' if chunk_vi else ""
                sep_cls = "sep sent-end" if (not ks_id and not is_last_sent and is_last_chunk) else "sep"
                chunk_html_list.append(
                    f'<span class="chunk"{vi_attr}>{ch_html}</span><span class="{sep_cls}">·</span>'
                )

            joined_chunks_html = " ".join(chunk_html_list)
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
    style_block, overlays_block, js_tail = template_sections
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
      <p class="subtitle">Chia thành các cụm hơi (chunks) dễ tập đọc &amp; phát âm, in đậm âm tiết trọng âm, gạch chân từ khóa, giải thích câu trọng tâm &amp; nhấn dấu · cuối cụm để copy kèm nghĩa tiếng Việt</p>
    </header>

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
    for tag in ("p", "span", "u", "button", "strong"):
        opens = len(re.findall(fr"<{tag}\b", story_check))
        closes = len(re.findall(fr"</{tag}>", story_check))
        if opens != closes:
            raise AssertionError(f"Post-compile check failed: unbalanced <{tag}> ({opens} vs {closes})")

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
