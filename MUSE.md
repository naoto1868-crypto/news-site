# Muse 向け：記事データの更新手順

金融ニュース（https://naoto1868-crypto.github.io/news-site/）の記事は、GitHub リポジトリ
`naoto1868-crypto/news-site` の `articles.json` 1ファイルで管理しています。
定期サーチのたびに、このファイルを丸ごと新しい内容で上書きしてください。
上書きすると数分でサイトに反映されます。JSON が壊れているとサイトに記事が表示されなくなるので、書き込む前に必ず JSON として正しいか確認してください。

## 書き込み方法（GitHub REST API）

認証にはユーザーから渡された GitHub トークン（このリポジトリの Contents 読み書き権限のみ）を使います。

1. 今のファイルの `sha` を取得する

```
GET https://api.github.com/repos/naoto1868-crypto/news-site/contents/articles.json
Authorization: Bearer <トークン>
Accept: application/vnd.github+json
```

応答の `sha` を控える。

2. 新しい内容で上書きする

```
PUT https://api.github.com/repos/naoto1868-crypto/news-site/contents/articles.json
Authorization: Bearer <トークン>
Accept: application/vnd.github+json

{
  "message": "articles.json を更新",
  "content": "<新しい articles.json を UTF-8 で Base64 にしたもの>",
  "sha": "<1で控えた sha>",
  "branch": "main"
}
```

`409` や `422`（sha が古い）が返ったら、1からやり直す。

## articles.json の形式

```json
{
  "updated_at": "2026-12-07T07:00:00+09:00",
  "articles": [
    {
      "id": "記事ごとに一意で、更新しても変わらないID（URLのハッシュなど）",
      "title": "見出し",
      "source": "日本経済新聞",
      "url": "https://元記事のURL",
      "published_at": "2026-12-07T06:30:00+09:00",
      "field": "corporate",
      "category": "ma",
      "top": true,
      "summary": "要約（2〜3文）",
      "body_type": "full",
      "body": ["本文（段落ごと）。body_type が summary のときは空でよい"],
      "sources_checked": ["裏取りに使った媒体名（任意）"],
      "tags": ["任意のキーワード"],
      "commentary": {
        "background": "背景",
        "legal_issues": "法的論点",
        "checkpoints": ["読むときのチェック1", "チェック2", "チェック3"],
        "why_it_matters": "なぜ知るべきか"
      }
    }
  ]
}
```

### 必須の項目
`id`、`title`、`source`、`published_at`（ISO 8601、タイムゾーン付き）。`id` の重複は不可。`url` は http(s) のみ。

### field と category

- `field: "corporate"`（企業法務）：`ma`（M&A）、`corporate`（会社法／資本市場）、`finreg`（金融規制）、`tax`（税務）、`insolvency`（倒産・再生）、`ip`（知財）、`labor`（労働）、`antitrust`（独禁法）、`career`（法曹・キャリア）
- `field: "general"`（教養）：`politics`（政治・行政）、`economy`（経済全体）、`intl`（国際情勢）、`tech`（テクノロジー）、`society`（社会・人口）、`energy`（環境・エネルギー）、`space`（科学・宇宙）、`medical`（科学・医療）

### 本文の扱い（body_type）
- `"full"`：本文を取得・掲載できる媒体。取得した本文を `body` に入れると、アプリ内で本文を表示する。
- `"summary"`：有料記事（日経など）や規約上全文を転載できない媒体。`body` は入れず、`summary` と `commentary` だけを書く。アプリは「要約と解説」表示に切り替え、元記事へのリンクを出す。

### 要約の作法
- 見出しだけで要約しない。本文を読んでから書く。
- 同じニュースは複数のソースで裏を取る（使った媒体を `sources_checked` に入れる）。
- 読めていないものは要約しない。推測で補わない。

### その他
- `top: true` はその回のトップニュース1本だけに付ける。
- `commentary.checkpoints` は必ず3点。
- `id` は記事ごとに固定する（既読・お気に入りの判定に使うため、毎回変えない）。
- 媒体名は「日本経済新聞」「Reuters」「時事ドットコム」「弁護士ドットコム」「BUSINESS LAWYERS」「東洋経済オンライン」「ダイヤモンド・オンライン」の表記に揃える。
