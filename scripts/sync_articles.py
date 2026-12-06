#!/usr/bin/env python3
"""Muse の定期サーチ結果（~/workspace/news-site/articles.json）をリポジトリに取り込む。

使い方:
  python3 scripts/sync_articles.py            # 検証してコピーだけ
  python3 scripts/sync_articles.py --push     # コピー後に git commit & push（GitHub Pages に反映）
  python3 scripts/sync_articles.py --src PATH # 取り込み元を変える
  python3 scripts/sync_articles.py --check    # 検証だけ（GitHub Actions が公開前に実行）
"""
import argparse, json, pathlib, subprocess, sys
from datetime import datetime, timezone, timedelta

REPO = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_SRC = pathlib.Path.home() / "workspace" / "news-site" / "articles.json"
DEST = REPO / "articles.json"
JST = timezone(timedelta(hours=9))
CATEGORIES = {
    "news": {"domestic", "incident", "disaster", "life", "business", "market", "world", "sports", "culture"},
    "corporate": {"ma", "corporate", "finreg", "tax", "insolvency", "ip", "labor", "antitrust", "career"},
    "general": {"politics", "economy", "intl", "tech", "society", "energy", "space", "medical"},
}


def validate(data):
    """致命的な問題は例外、軽い問題は警告のリストを返す。"""
    articles = data if isinstance(data, list) else data.get("articles")
    if not isinstance(articles, list) or not articles:
        raise ValueError("articles が空、または配列ではありません")
    warnings, seen = [], set()
    for i, a in enumerate(articles):
        where = f"articles[{i}]"
        for key in ("id", "title", "source", "published_at"):
            if not a.get(key):
                raise ValueError(f"{where}: {key} がありません")
        if a["id"] in seen:
            raise ValueError(f"{where}: id が重複しています（{a['id']}）")
        seen.add(a["id"])
        try:
            datetime.fromisoformat(str(a["published_at"]).replace("Z", "+00:00"))
        except ValueError:
            raise ValueError(f"{where}: published_at が ISO 8601 形式ではありません")
        url = a.get("url", "")
        if url and not url.startswith(("http://", "https://")):
            raise ValueError(f"{where}: url が http(s) ではありません")
        field, cat = a.get("field"), a.get("category")
        if field and field not in CATEGORIES:
            warnings.append(f"{where}: 未知の field '{field}'")
        if cat and not any(cat in v for v in CATEGORIES.values()):
            warnings.append(f"{where}: 未知の category '{cat}'")
        for key in ("importance", "learning"):
            v = a.get(key)
            if v is None:
                warnings.append(f"{where}: {key} がありません")
            elif not (isinstance(v, int) and 1 <= v <= 5):
                warnings.append(f"{where}: {key} は 1〜5 の整数にしてください（{v}）")
        if a.get("front_page") and len(a.get("front_page_sources") or []) < 1:
            warnings.append(f"{where}: front_page なのに front_page_sources がありません")
        if a.get("body_type") not in (None, "full", "summary", "original"):
            warnings.append(f"{where}: 未知の body_type '{a.get('body_type')}'")
        for f in a.get("figures") or []:
            src = (f or {}).get("src", "")
            if not (src.startswith("figures/") or src.startswith("https://")):
                warnings.append(f"{where}: 図解の src が figures/ でも https:// でもありません（{src}）")
            elif src.startswith("figures/") and not (REPO / src).exists():
                warnings.append(f"{where}: 図解ファイルがありません（{src}）")
        c = a.get("commentary") or {}
        if len(c.get("checkpoints") or []) != 3:
            warnings.append(f"{where}: 「読むときのチェック」が3点ではありません")
    if not any(a.get("front_page") for a in articles):
        warnings.append("今日の一面（front_page）が1本もありません")
    return articles, warnings


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", type=pathlib.Path, default=DEFAULT_SRC)
    ap.add_argument("--push", action="store_true")
    ap.add_argument("--check", action="store_true", help="検証だけして終了（GitHub Actions 用）")
    args = ap.parse_args()

    if not args.src.exists():
        sys.exit(f"取り込み元が見つかりません: {args.src}")
    try:
        data = json.loads(args.src.read_text(encoding="utf-8"))
        articles, warnings = validate(data)
    except ValueError as e:  # JSONDecodeError も ValueError
        sys.exit(f"articles.json に問題があります: {e}")
    for w in warnings:
        print("警告:", w)
    if args.check:
        print(f"OK: 記事 {len(articles)} 件")
        return

    if isinstance(data, list):
        data = {"articles": data}
    data.setdefault("updated_at", datetime.now(JST).isoformat(timespec="seconds"))

    new_text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if not (DEST.exists() and DEST.read_text(encoding="utf-8") == new_text):
        DEST.write_text(new_text, encoding="utf-8")
    print(f"記事 {len(articles)} 件を確認しました")

    if args.push:
        git = lambda *c: subprocess.run(["git", "-C", str(REPO), *c], check=True)
        changed = subprocess.run(["git", "-C", str(REPO), "status", "--porcelain", "articles.json"],
                                 capture_output=True, text=True).stdout.strip()
        if not changed:
            print("前回の公開から変更なし")
            return
        git("pull", "--rebase", "--autostash", "-q")
        git("add", "articles.json")
        git("commit", "-m", f"articles.json を更新（{len(articles)}件）")
        git("push")
        print("GitHub に push しました（数分で GitHub Pages に反映）")


if __name__ == "__main__":
    main()
