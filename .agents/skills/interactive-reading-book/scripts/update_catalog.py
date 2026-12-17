#!/usr/bin/env python3
"""
Registers or updates a compiled book in index.html's CATALOG and runs end-to-end
verification across all href links, HIGHLIGHT_STORAGE_KEY values, navigation links,
DOM tag balance, KEYWORDS lookup parity, and KEY_SENTENCES integrity.
"""
import argparse
import html
import json
import os
import re


def default_repo_root():
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))


def locate_parts_file(work_dir):
    for name in ("parts.json", "parts_clean.json"):
        p = os.path.join(work_dir, name)
        if os.path.exists(p):
            return p
    raise FileNotFoundError(f"Could not find parts.json in {work_dir}")


def build_book_node(parts, work_dir, book_id, book_title, author):
    has_split_chapters = any(p["total_parts_in_chapter"] > 1 for p in parts)
    annotations_dir = os.path.join(work_dir, "annotations")

    if not has_split_chapters:
        children = []
        for pt in parts:
            ann = json.load(open(os.path.join(annotations_dir, f"{pt['part_id']}.json"), encoding="utf-8"))
            vi_title = ann["vi_title"].strip()
            ch_title = (pt.get("chapter_title") or "").strip()
            full_title = f"{ch_title} — {vi_title}" if ch_title else vi_title
            children.append({
                "label": f"Chapter {pt['chapter']}",
                "title": full_title,
                "href": pt["href"],
                "storageKey": pt["storage_key"],
            })
        return {
            "id": book_id,
            "kind": "book",
            "title": book_title,
            "meta": author,
            "open": True,
            "children": children,
        }

    chapters_map = {}
    chapter_order = []
    for pt in parts:
        ch_num = pt["chapter"]
        if ch_num not in chapters_map:
            ch_title = (pt.get("chapter_title") or "").strip()
            part_heading = f"Chapter {ch_num} — {ch_title}" if ch_title else f"Chapter {ch_num}"
            chapters_map[ch_num] = {
                "id": f"{book_id}-ch-{ch_num}",
                "kind": "part",
                "title": part_heading,
                "open": True,
                "children": [],
            }
            chapter_order.append(ch_num)

        ann = json.load(open(os.path.join(annotations_dir, f"{pt['part_id']}.json"), encoding="utf-8"))
        chapters_map[ch_num]["children"].append({
            "label": pt["toc_label"],
            "title": ann["vi_title"].strip(),
            "href": pt["href"],
            "storageKey": pt["storage_key"],
        })

    return {
        "id": book_id,
        "kind": "book",
        "title": book_title,
        "meta": author,
        "countLabel": f"{len(chapter_order)} chương · {len(parts)} phần",
        "countUnit": "phần",
        "open": True,
        "children": [chapters_map[c] for c in chapter_order],
    }


def walk_leaves(nodes):
    leaves = []
    for n in nodes:
        if "children" in n:
            leaves.extend(walk_leaves(n["children"]))
        else:
            leaves.append(n)
    return leaves


def verify_all(repo_root, catalog, parts):
    leaves = walk_leaves(catalog)
    for leaf in leaves:
        target = os.path.join(repo_root, leaf["href"].replace("/", os.sep))
        assert os.path.exists(target), f"Missing target file for href: {leaf['href']}"
        ftxt = open(target, encoding="utf-8").read()
        sk_m = re.search(r'const HIGHLIGHT_STORAGE_KEY = "([^"]+)";', ftxt)
        assert sk_m, f"Missing HIGHLIGHT_STORAGE_KEY in {target}"
        assert sk_m.group(1) == leaf["storageKey"], (
            f"storageKey mismatch in {leaf['href']}: {sk_m.group(1)} != {leaf['storageKey']}"
        )

    total_words = 0
    total_u = 0
    total_ks = 0
    for pt in parts:
        fpath = os.path.join(repo_root, pt["href"].replace("/", os.sep))
        fdir = os.path.dirname(fpath)
        txt = open(fpath, encoding="utf-8").read()

        for nav_href in re.findall(r'<a class="nav-link" href="([^"]+)">', txt):
            resolved = os.path.normpath(os.path.join(fdir, nav_href))
            assert os.path.exists(resolved), f"Broken nav link {nav_href} in {pt['href']}"

        story = re.search(r'<article class="story">(.*?)</article>', txt, re.S).group(1)
        for tag in ("p", "span", "u", "button", "strong"):
            opens = len(re.findall(fr"<{tag}\b", story))
            closes = len(re.findall(fr"</{tag}>", story))
            assert opens == closes, f"Unbalanced <{tag}> in {pt['href']}: {opens} vs {closes}"

        kw_str = re.search(r"const KEYWORDS = (\{.*?\});\s*const KEY_SENTENCES", txt, re.S).group(1)
        ks_str = re.search(r"const KEY_SENTENCES = (\{.*?\});\s*/\* ====", txt, re.S).group(1)
        kws = json.loads(kw_str)
        kss = json.loads(ks_str)

        u_list = re.findall(r"<u>(.*?)</u>", story, re.S)
        total_u += len(u_list)
        for u_inner in u_list:
            clean_u = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html.unescape(u_inner))).strip().lower()
            assert clean_u in kws, f"Missing keyword {clean_u!r} in {pt['href']}"

        ks_btns = re.findall(r'class="ks-btn" data-ks="([^"]+)"', story)
        total_ks += len(ks_btns)
        for kid in ks_btns:
            assert kid in kss, f"Missing key sentence {kid} in {pt['href']}"

        total_words += pt["word_count"]

    print(
        f"VERIFIED: {len(leaves)} total catalog links across {len(catalog)} books | "
        f"This book: {len(parts)} files, {total_words:,} words, {total_u:,} <u> tags, {total_ks:,} key sentences."
    )


def main():
    ap = argparse.ArgumentParser(description="Register/update a compiled book in index.html and verify all files.")
    ap.add_argument("--work-dir", required=True, help="Scratch directory containing parts.json and annotations/")
    ap.add_argument("--book-id", required=True, help="Kebab-case book ID (e.g. charlottes-web)")
    ap.add_argument("--book-title", required=True, help="Display title of the book")
    ap.add_argument("--author", required=True, help="Author display name")
    ap.add_argument("--repo-root", default=default_repo_root(), help="Repository root path")
    args = ap.parse_args()

    parts = json.load(open(locate_parts_file(args.work_dir), encoding="utf-8"))
    index_path = os.path.join(args.repo_root, "index.html")
    txt = open(index_path, encoding="utf-8").read()

    m = re.search(r"(    const CATALOG = )(\[.*?\])(;\s*\n\s*const treeContainer)", txt, re.S)
    if not m:
        raise RuntimeError(f"Could not locate CATALOG in {index_path}")

    key_pat = r"(\s)(id|kind|title|meta|open|children|label|href|storageKey|countLabel|countUnit):"
    json_ready = re.sub(key_pat, r'\1"\2":', m.group(2))
    catalog = json.loads(json_ready)

    new_node = build_book_node(parts, args.work_dir, args.book_id, args.book_title, args.author)
    replaced = False
    for idx, b in enumerate(catalog):
        if b.get("id") == args.book_id:
            catalog[idx] = new_node
            replaced = True
            break
    if not replaced:
        catalog.append(new_node)

    pretty_json = json.dumps(catalog, ensure_ascii=False, indent=2)
    pretty_js = re.sub(
        r'"(id|kind|title|meta|open|children|label|href|storageKey|countLabel|countUnit)":',
        r"\1:",
        pretty_json,
    )
    indented_js = "\n".join(("    " + line if i > 0 else line) for i, line in enumerate(pretty_js.splitlines()))
    new_txt = txt[: m.start(2)] + indented_js + txt[m.end(2) :]

    old_count_line = "countEl.textContent = `${chapterCount} chương`;"
    new_count_line = (
        'countEl.textContent = (!isFiltering && node.countLabel) ? node.countLabel : '
        '`${chapterCount} ${node.countUnit || (node.kind === "part" ? "phần" : "chương")}`;'
    )
    if old_count_line in new_txt:
        new_txt = new_txt.replace(old_count_line, new_count_line)

    with open(index_path, "w", encoding="utf-8") as f:
        f.write(new_txt)

    verify_all(args.repo_root, catalog, parts)


if __name__ == "__main__":
    main()
