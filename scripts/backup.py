#!/usr/bin/env python3
"""記事データをこの Mac にバックアップし、GitHub Pages の容量が埋まりそうなら古い月を Mac に移す。

毎日 launchd（~/Library/LaunchAgents/io.github.naoto1868-crypto.news-site-backup.plist）から実行される。
手で動かす場合:
  python3 ~/workspace/news-site/scripts/backup.py            # バックアップ（必要なら古い月を移動）
  python3 ~/workspace/news-site/scripts/backup.py --dry-run  # 何をするかだけ表示

- バックアップ先: ~/workspace/news-site-backup/（archive/・figures/・articles.json の写し。消さずに貯める）
- GitHub Pages の公開サイズ上限は 1GB。公開ファイルの合計が LIMIT_MB を超えたら、
  古い月の archive/YYYY-MM.json と、その月の記事だけが使う図解を GitHub から外す（Mac には残る）。
"""
import argparse, datetime, json, pathlib, shutil, subprocess, sys

REPO = pathlib.Path(__file__).resolve().parent.parent
BACKUP = pathlib.Path.home() / "workspace" / "news-site-backup"
LIMIT_MB = 800      # これを超えたら古い月を外す（上限 1GB の 8 割）
TARGET_MB = 600     # 外すときはここまで減らす
KEEP_MONTHS = 3     # 直近この月数は必ず GitHub に残す
LOG = BACKUP / "backup.log"


def log(msg):
    line = f"{datetime.datetime.now():%Y-%m-%d %H:%M} {msg}"
    print(line)
    BACKUP.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def git(*args, check=True):
    return subprocess.run(["git", "-C", str(REPO), *args], check=check, capture_output=True, text=True)


def site_size_bytes():
    return sum(p.stat().st_size for p in REPO.rglob("*") if p.is_file() and ".git" not in p.parts)


def copy_new_files():
    """archive・figures・articles.json を BACKUP に写す（変わったものだけ。消さない）。"""
    n = 0
    for rel in ["articles.json", *[str(p.relative_to(REPO)) for d in ("archive", "figures") if (REPO / d).exists()
                                   for p in (REPO / d).rglob("*") if p.is_file()]]:
        src, dst = REPO / rel, BACKUP / rel
        if dst.exists() and dst.stat().st_size == src.stat().st_size and dst.read_bytes() == src.read_bytes():
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        n += 1
    # 1日1回、その日の articles.json も日付つきで残す
    snap = BACKUP / "snapshots" / f"articles-{datetime.date.today():%Y-%m-%d}.json"
    if (REPO / "articles.json").exists() and not snap.exists():
        snap.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(REPO / "articles.json", snap)
        n += 1
    return n


def figures_used(paths):
    used = set()
    for p in paths:
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for a in data.get("articles", []) if isinstance(data, dict) else data:
            for f in a.get("figures") or []:
                if str(f.get("src", "")).startswith("figures/"):
                    used.add(f["src"])
    return used


def offload_old_months(dry):
    months = sorted((REPO / "archive").glob("*.json")) if (REPO / "archive").exists() else []
    candidates = months[:-KEEP_MONTHS] if len(months) > KEEP_MONTHS else []
    removed = []
    for m in candidates:
        if site_size_bytes() / 1e6 <= TARGET_MB:
            break
        keep = figures_used([p for p in months if p not in removed and p != m] + [REPO / "articles.json"])
        figs = [f for f in figures_used([m]) if f not in keep]
        log(f"容量のため {m.name} と図解 {len(figs)} 件を GitHub から外します（Mac に保存済み）")
        if not dry:
            git("rm", "-q", str(m.relative_to(REPO)))
            for f in figs:
                if (REPO / f).exists():
                    git("rm", "-q", f)
        removed.append(m)
    if removed and not dry:
        git("commit", "-q", "-m", f"容量確保のため古い記事 {len(removed)} か月分を Mac のバックアップに移動")
        git("push", "-q")
    return removed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    r = git("pull", "--rebase", "--autostash", "-q", check=False)
    if r.returncode != 0:
        log(f"GitHub から取得できませんでした: {r.stderr.strip()[:200]}")
        sys.exit(1)

    copied = 0 if args.dry_run else copy_new_files()
    size_mb = site_size_bytes() / 1e6
    log(f"バックアップ {copied} 件更新 / 公開ファイル合計 {size_mb:.1f}MB（上限 1000MB、整理開始 {LIMIT_MB}MB）")

    if size_mb > LIMIT_MB:
        removed = offload_old_months(args.dry_run)
        if not removed:
            log(f"警告: {size_mb:.0f}MB ですが、外せる古い月がありません（直近 {KEEP_MONTHS} か月は残す設定）")


if __name__ == "__main__":
    main()
