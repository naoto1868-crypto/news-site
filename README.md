# 金融ニュース

企業法務と教養のニュースを、解説つきで読む PWA。GitHub Pages で公開する。

## ファイル

| ファイル | 役割 |
|---|---|
| `index.html` / `styles.css` / `app.js` | 画面（フィード／お気に入り／媒体、記事リーダー） |
| `manifest.webmanifest` / `icons/` | ホーム画面用（名前「金融ニュース」、180/192/512） |
| `sw.js` | オフライン対応（画面はキャッシュ、articles.json は最新を優先） |
| `articles.json` | 記事データ。Muse の定期サーチで差し替える |
| `scripts/sync_articles.py` | `~/workspace/news-site/articles.json` を検証して取り込む |

## 記事データの更新

```bash
python3 scripts/sync_articles.py --push
```

## articles.json の形式

```json
{
  "updated_at": "2026-12-07T07:00:00+09:00",
  "articles": [{
    "id": "一意のID",
    "title": "見出し",
    "source": "日本経済新聞",
    "url": "https://...",
    "published_at": "2026-12-07T06:30:00+09:00",
    "field": "corporate | general",
    "category": "ma | corporate | finreg | tax | insolvency | ip | labor | antitrust | career | politics | economy | intl | tech | society | energy | space | medical",
    "top": true,
    "summary": "要約",
    "body": ["本文の段落（任意）"],
    "tags": ["任意"],
    "commentary": {
      "background": "背景",
      "legal_issues": "法的論点",
      "checkpoints": ["読むときのチェック1", "2", "3"],
      "why_it_matters": "なぜ知るべきか"
    }
  }]
}
```

- `top: true` の記事がトップに大きく出る（なければ最新記事）。
- 既読・お気に入りはブラウザの localStorage に保存。お気に入りは記事の内容ごと保存するので、articles.json が入れ替わっても残る。

## アイコン

`icons/` は仮のアイコン（紺地に新聞＋チャート矢印）。Muse で作ったアイコンに差し替えるときは、同じファイル名
（`apple-touch-icon.png` 180px、`icon-192.png`、`icon-512.png`）で上書きする。
