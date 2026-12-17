#!/usr/bin/env python3
"""
Splits cleaned book chapters into moderate-length reading parts (~500-700 words),
harvests reference stressed word forms from existing HTML books in the repository,
and writes parts.json + per-part inputs/<part_id>.json.
"""
import argparse
import glob
import json
import os
import re


def default_repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))


def harvest_repo_stress_hints(repo_root):
    import html as html_lib

    stress_counts = {}
    pattern = os.path.join(repo_root, "*", "chapter_*.html")
    for fpath in sorted(glob.glob(pattern)):
        try:
            txt = open(fpath, encoding="utf-8").read()
        except OSError:
            continue
        m = re.search(r'<article class="story">(.*?)</article>', txt, re.S)
        if not m:
            continue
        story = m.group(1)
        story = re.sub(r'<span class="sep"[^>]*>·</span>', " ", story)
        story = re.sub(r"<button[^>]*>.*?</button>", " ", story)
        story = re.sub(r"<strong>(.*?)</strong>", r"**\1**", story, flags=re.S)
        plain_marked = html_lib.unescape(re.sub(r"<[^>]+>", "", story))
        for tok in re.findall(r"[A-Za-z0-9*’'-]+", plain_marked):
            if "**" not in tok:
                continue
            w_clean = tok.replace("**", "").strip(".,!?;:\"'“”‘’()-")
            if not w_clean or w_clean[0] in "'’":
                continue
            lw = w_clean.lower().replace("’", "'")
            dsl_form = tok.strip(".,!?;:\"'“”‘’()-").lower()
            bucket = stress_counts.setdefault(lw, {})
            bucket[dsl_form] = bucket.get(dsl_form, 0) + 1

    return {
        lw: max(forms.items(), key=lambda kv: kv[1])[0]
        for lw, forms in stress_counts.items()
    }


def split_chapter_paragraphs(paras, target_words=600, max_single_words=760):
    total_words = sum(len(p.split()) for p in paras)
    if total_words <= max_single_words or len(paras) <= 1:
        return [paras]

    num_parts = max(2, round(total_words / target_words))
    if total_words / num_parts > max_single_words - 20:
        num_parts += 1
    num_parts = min(num_parts, len(paras))
    if num_parts == 1:
        return [paras]

    word_counts = [len(p.split()) for p in paras]
    ideal_each = total_words / num_parts
    n = len(paras)
    prefix = [0] * (n + 1)
    for i in range(n):
        prefix[i + 1] = prefix[i] + word_counts[i]

    def boundary_penalty(idx):
        prev_p = paras[idx - 1]
        next_p = paras[idx]
        pen = 0.0
        if prev_p.count("“") > prev_p.count("”"):
            pen += 5000.0
        if prev_p.endswith("?”") or prev_p.endswith("?"):
            pen += 80.0
        if not next_p.startswith("“") and not next_p.startswith('"'):
            pen -= 35.0
        return pen

    inf = 1e18
    dp = [[inf] * (n + 1) for _ in range(num_parts + 1)]
    parent = [[-1] * (n + 1) for _ in range(num_parts + 1)]
    dp[0][0] = 0.0

    for k in range(1, num_parts + 1):
        for i in range(k, n + 1):
            for j in range(k - 1, i):
                part_w = prefix[i] - prefix[j]
                if part_w < 320 or part_w > 850:
                    size_cost = ((part_w - ideal_each) ** 2) * 0.05 + 2000.0
                else:
                    size_cost = ((part_w - ideal_each) ** 2) * 0.02
                b_cost = boundary_penalty(j) if j > 0 else 0.0
                cost = dp[k - 1][j] + size_cost + b_cost
                if cost < dp[k][i]:
                    dp[k][i] = cost
                    parent[k][i] = j

    cuts = []
    curr = n
    for k in range(num_parts, 0, -1):
        prev = parent[k][curr]
        cuts.append((prev, curr))
        curr = prev
    cuts.reverse()
    return [paras[a:b] for a, b in cuts]


def main():
    ap = argparse.ArgumentParser(description="Split cleaned chapters into balanced interactive reading parts.")
    ap.add_argument("--chapters", required=True, help="Path to chapters_clean.json")
    ap.add_argument("--work-dir", required=True, help="Scratch directory to write parts.json and inputs/")
    ap.add_argument("--book-slug", required=True, help="Folder slug for HTML files (e.g. charlottes_web)")
    ap.add_argument("--book-title", required=True, help="Display title of the book (e.g. Charlotte’s Web)")
    ap.add_argument("--target-words", type=int, default=600, help="Target words per reading file (default: 600)")
    ap.add_argument("--max-single-words", type=int, default=760, help="Max words for an unsplit chapter (default: 760)")
    ap.add_argument("--repo-root", default=default_repo_root(), help="Repository root path")
    args = ap.parse_args()

    chapters = json.load(open(args.chapters, encoding="utf-8"))
    inputs_dir = os.path.join(args.work_dir, "inputs")
    annotations_dir = os.path.join(args.work_dir, "annotations")
    os.makedirs(inputs_dir, exist_ok=True)
    os.makedirs(annotations_dir, exist_ok=True)

    best_stress = harvest_repo_stress_hints(args.repo_root)
    print(f"Harvested {len(best_stress)} reference stressed word forms from existing books")

    storage_prefix = re.sub(r"[^a-z0-9]+", "_", args.book_slug.lower()).strip("_")
    all_parts = []

    for ch in chapters:
        ch_num = ch["chapter"]
        ch_title = (ch.get("title") or "").strip()
        paras = [p.strip() for p in ch["paragraphs"] if p.strip()]
        part_lists = split_chapter_paragraphs(
            paras,
            target_words=args.target_words,
            max_single_words=args.max_single_words,
        )
        total_p = len(part_lists)
        title_suffix = f": {ch_title}" if ch_title else ""

        for p_idx, p_paras in enumerate(part_lists, 1):
            wc = sum(len(p.split()) for p in p_paras)
            if total_p == 1:
                filename = f"chapter_{ch_num}.html"
                part_id = f"ch{ch_num}"
                h1_title = f"{args.book_title} — Chapter {ch_num}{title_suffix}"
                toc_label = f"Chapter {ch_num}"
                storage_key = f"{storage_prefix}_chapter_{ch_num}_highlights"
            else:
                filename = f"chapter_{ch_num}_{p_idx}.html"
                part_id = f"ch{ch_num}_p{p_idx}"
                h1_title = f"{args.book_title} — Chapter {ch_num}{title_suffix} (Part {p_idx})"
                toc_label = f"Part {p_idx}"
                storage_key = f"{storage_prefix}_chapter_{ch_num}_{p_idx}_highlights"

            all_parts.append({
                "part_id": part_id,
                "book_slug": args.book_slug,
                "book_title": args.book_title,
                "chapter": ch_num,
                "chapter_title": ch_title,
                "part_num": p_idx,
                "total_parts_in_chapter": total_p,
                "filename": filename,
                "href": f"{args.book_slug}/{filename}",
                "h1_title": h1_title,
                "toc_label": toc_label,
                "storage_key": storage_key,
                "word_count": wc,
                "paragraphs": p_paras,
            })

    for idx, pt in enumerate(all_parts):
        pt["prev_filename"] = all_parts[idx - 1]["filename"] if idx > 0 else None
        pt["next_filename"] = all_parts[idx + 1]["filename"] if idx + 1 < len(all_parts) else None

        part_hints = {}
        for p in pt["paragraphs"]:
            for w in re.findall(r"[A-Za-z’'-]+", p):
                lw = w.lower().replace("’", "'")
                if lw in best_stress and len(lw) >= 5:
                    part_hints[w.lower()] = best_stress[lw]

        inp = {
            "part_id": pt["part_id"],
            "chapter": pt["chapter"],
            "chapter_title": pt["chapter_title"],
            "part_num": pt["part_num"],
            "total_parts_in_chapter": pt["total_parts_in_chapter"],
            "filename": pt["filename"],
            "h1_title": pt["h1_title"],
            "word_count": pt["word_count"],
            "paragraphs": [
                {"index": pi, "text": p_text}
                for pi, p_text in enumerate(pt["paragraphs"])
            ],
            "reference_stress_hints": dict(sorted(part_hints.items())[:90]),
        }
        with open(os.path.join(inputs_dir, f"{pt['part_id']}.json"), "w", encoding="utf-8") as f:
            json.dump(inp, f, ensure_ascii=False, indent=2)

    parts_path = os.path.join(args.work_dir, "parts.json")
    with open(parts_path, "w", encoding="utf-8") as f:
        json.dump(all_parts, f, ensure_ascii=False, indent=2)

    wcs = [pt["word_count"] for pt in all_parts]
    print(f"Total parts: {len(all_parts)} across {len(chapters)} chapters -> saved to {parts_path}")
    print(
        f"Words/part -> min={min(wcs)}, max={max(wcs)}, "
        f"avg={sum(wcs)/len(wcs):.1f}, median={sorted(wcs)[len(wcs)//2]}"
    )


if __name__ == "__main__":
    main()
