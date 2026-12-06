/* 金融ニュース — articles.json を読み込んで表示するシングルページアプリ */
(() => {
  'use strict';

  // ---------- 分野の定義 ----------
  const FIELDS = {
    corporate: { label: '企業法務', categories: {
      ma: 'M&A', corporate: '会社法／資本市場', finreg: '金融規制', tax: '税務',
      insolvency: '倒産・再生', ip: '知財', labor: '労働', antitrust: '独禁法', career: '法曹・キャリア',
    }},
    general: { label: '教養', categories: {
      politics: '政治・行政', economy: '経済全体', intl: '国際情勢', tech: 'テクノロジー',
      society: '社会・人口', energy: '環境・エネルギー', space: '科学・宇宙', medical: '科学・医療',
    }},
  };
  const CATEGORY_LABEL = {};
  const CATEGORY_FIELD = {};
  for (const [f, def] of Object.entries(FIELDS)) {
    for (const [k, v] of Object.entries(def.categories)) { CATEGORY_LABEL[k] = v; CATEGORY_FIELD[k] = f; }
  }

  // 既定の媒体リスト（articles.json の "sources" で上書き・追加できる）
  const DEFAULT_SOURCES = [
    { name: '日本経済新聞', url: 'https://www.nikkei.com/' },
    { name: 'Reuters', url: 'https://jp.reuters.com/' },
    { name: '時事ドットコム', url: 'https://www.jiji.com/' },
    { name: '弁護士ドットコム', url: 'https://www.bengo4.com/times/' },
    { name: 'BUSINESS LAWYERS', url: 'https://www.businesslawyers.jp/' },
    { name: '東洋経済オンライン', url: 'https://toyokeizai.net/' },
    { name: 'ダイヤモンド・オンライン', url: 'https://diamond.jp/' },
  ];

  // ---------- 永続化（localStorage） ----------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 容量超過・プライベートモード */ }
    },
  };
  const K = { read: 'kn.read.v1', fav: 'kn.favorites.v1', filter: 'kn.filter.v1' };

  let readMap = store.get(K.read, {});          // { id: 既読にした時刻 }
  let favorites = store.get(K.fav, {});         // { id: { savedAt, article(スナップショット) } }
  let filter = Object.assign({ field: 'all', category: 'all' }, store.get(K.filter, {}));

  const isRead = (id) => Object.prototype.hasOwnProperty.call(readMap, id);
  const isFav = (id) => Object.prototype.hasOwnProperty.call(favorites, id);
  function markRead(id) {
    if (isRead(id)) return;
    readMap[id] = Date.now();
    // 古い既読記録は 2,000 件を上限に整理
    const ids = Object.keys(readMap);
    if (ids.length > 2000) {
      ids.sort((a, b) => readMap[a] - readMap[b]).slice(0, ids.length - 2000).forEach((k) => delete readMap[k]);
    }
    store.set(K.read, readMap);
  }
  function toggleFav(article) {
    if (isFav(article.id)) delete favorites[article.id];
    else favorites[article.id] = { savedAt: Date.now(), article };
    store.set(K.fav, favorites);
  }

  // ---------- データ ----------
  let data = { updated_at: null, articles: [], sources: DEFAULT_SOURCES };
  let byId = new Map();

  function normalize(raw) {
    const list = Array.isArray(raw) ? raw : (raw.articles || []);
    const articles = list
      .filter((a) => a && a.id && a.title)
      .map((a) => {
        const category = a.category || '';
        const field = a.field || CATEGORY_FIELD[category] || 'general';
        return { ...a, id: String(a.id), field, category, commentary: a.commentary || {} };
      })
      .sort((a, b) => (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0));

    const sources = [...DEFAULT_SOURCES];
    for (const s of (raw.sources || [])) {
      const i = sources.findIndex((x) => x.name === s.name);
      if (i >= 0) sources[i] = { ...sources[i], ...s }; else sources.push(s);
    }
    for (const a of articles) {
      if (a.source && !sources.some((s) => s.name === a.source)) sources.push({ name: a.source, url: originOf(a.url) });
    }
    return { updated_at: raw.updated_at || null, articles, sources };
  }

  async function load() {
    try {
      const res = await fetch('articles.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status);
      data = normalize(await res.json());
    } catch (e) {
      console.warn('articles.json を読み込めませんでした', e);
      data.loadError = true;
    }
    byId = new Map(data.articles.map((a) => [a.id, a]));
    $('#updatedLabel').textContent = data.updated_at ? `更新 ${fmtTime(data.updated_at, true)}` : '';
    render();
  }

  // ---------- ユーティリティ ----------
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : '#'; } catch { return '#'; } };
  function originOf(u) { try { return new URL(u).origin + '/'; } catch { return ''; } }
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const pad = (n) => String(n).padStart(2, '0');

  function fmtTime(iso, short) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const now = new Date();
    const diff = (now - d) / 60000;
    if (!short && diff >= 0 && diff < 60) return `${Math.max(1, Math.round(diff))}分前`;
    if (!short && diff >= 0 && diff < 60 * 12) return `${Math.floor(diff / 60)}時間前`;
    const sameYear = d.getFullYear() === now.getFullYear();
    return `${sameYear ? '' : d.getFullYear() + '/'}${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fmtFull(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function catBadge(a) {
    const label = CATEGORY_LABEL[a.category] || FIELDS[a.field]?.label || '';
    return label ? `<span class="cat ${a.field === 'corporate' ? 'corporate' : 'general'}">${esc(label)}</span>` : '';
  }
  function meta(a) {
    return `<div class="meta">${catBadge(a)}<span class="source">${esc(a.source || '')}</span>` +
      `<time datetime="${esc(a.published_at || '')}">${esc(fmtTime(a.published_at))}</time></div>`;
  }
  function storyHTML(a, variant = '') {
    const flags = [];
    if (isFav(a.id)) flags.push('<span class="fav" aria-label="お気に入り">★</span>');
    return `<a class="story ${variant} ${isRead(a.id) ? 'read' : ''}" href="#/article/${encodeURIComponent(a.id)}">` +
      (variant === 'top' ? '<div class="kicker">トップニュース</div>' : '') +
      meta(a) +
      `<h3>${esc(a.title)}</h3>` +
      (a.summary && variant !== 'compact' ? `<p class="lede">${esc(a.summary)}</p>` : '') +
      (flags.length ? `<div class="flags">${flags.join('')}</div>` : '') +
      `</a>`;
  }

  // ---------- 画面 ----------
  const view = $('#view');

  function setChrome(tab, showBack) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
    $('#backBtn').hidden = !showBack;
  }

  function renderFeed() {
    setChrome('feed', false);
    let list = data.articles;
    if (filter.field !== 'all') list = list.filter((a) => a.field === filter.field);
    if (filter.category !== 'all') list = list.filter((a) => a.category === filter.category);

    const cats = filter.field === 'all'
      ? []
      : Object.entries(FIELDS[filter.field].categories);
    const segBtn = (v, l) => `<button data-field="${v}" aria-pressed="${filter.field === v}">${l}</button>`;
    const chip = (v, l) => `<button class="chip" data-cat="${v}" aria-pressed="${filter.category === v}">${esc(l)}</button>`;

    let html = `<div class="filters">
      <div class="seg" role="group" aria-label="分野">${segBtn('all', 'すべて')}${segBtn('corporate', '企業法務')}${segBtn('general', '教養')}</div>
      ${cats.length ? `<div class="chips">${chip('all', 'すべて')}${cats.map(([k, l]) => chip(k, l)).join('')}</div>` : ''}
    </div>`;

    if (data.loadError && !data.articles.length) {
      html += `<div class="empty"><strong>記事を読み込めませんでした</strong>通信状態を確認して、もう一度開いてください。</div>`;
    } else if (!list.length) {
      html += `<div class="empty"><strong>この分野の記事はまだありません</strong>次の更新をお待ちください。</div>`;
    } else {
      const top = list.find((a) => a.top) || list[0];
      const rest = list.filter((a) => a !== top);
      const majors = rest.slice(0, 4);
      const latest = rest.slice(4);
      html += storyHTML(top, 'top');
      if (majors.length) {
        html += `<h2 class="section-label">主要ニュース</h2><div class="grid2">${majors.map((a) => storyHTML(a, 'second')).join('')}</div>`;
      }
      if (latest.length) {
        html += `<h2 class="section-label">新着 <small>${latest.length}件</small></h2>${latest.map((a) => storyHTML(a)).join('')}`;
      }
      const unread = list.filter((a) => !isRead(a.id)).length;
      if (unread && unread < list.length + 1) {
        html += `<div class="toolbar"><button class="linkbtn" id="markAll">表示中の ${unread} 件をすべて既読にする</button></div>`;
      }
    }
    view.innerHTML = html;

    view.querySelectorAll('[data-field]').forEach((b) => b.addEventListener('click', () => {
      filter = { field: b.dataset.field, category: 'all' };
      store.set(K.filter, filter); renderFeed();
    }));
    view.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
      filter.category = b.dataset.cat;
      store.set(K.filter, filter); renderFeed();
      b.scrollIntoView?.({ inline: 'center', block: 'nearest' });
    }));
    $('#markAll', view)?.addEventListener('click', () => { list.forEach((a) => markRead(a.id)); renderFeed(); });
  }

  function renderFavorites() {
    setChrome('favorites', false);
    const items = Object.values(favorites)
      .sort((a, b) => b.savedAt - a.savedAt)
      .map((f) => byId.get(f.article.id) || f.article);
    view.innerHTML = `<h2 class="section-label">お気に入り <small>${items.length}件</small></h2>` +
      (items.length ? items.map((a) => storyHTML(a)).join('')
        : `<div class="empty"><strong>お気に入りはまだありません</strong>記事を開いて「お気に入り」を押すと、ここに保存されます。<br>元のデータが入れ替わっても残ります。</div>`);
  }

  function renderSources() {
    setChrome('sources', false);
    const counts = {};
    data.articles.forEach((a) => { counts[a.source] = (counts[a.source] || 0) + 1; });
    view.innerHTML = `<h2 class="section-label">媒体</h2><ul class="source-list">` +
      data.sources.map((s) => `<li><a class="source-row" href="#/source/${encodeURIComponent(s.name)}">
        <span class="name">${esc(s.name)}${s.url ? `<span class="sub">${esc(s.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</span>` : ''}</span>
        <span class="count">${counts[s.name] || 0}件</span>
        <svg class="chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </a></li>`).join('') + `</ul>`;
  }

  function renderSource(name) {
    setChrome('sources', true);
    const s = data.sources.find((x) => x.name === name) || { name };
    const list = data.articles.filter((a) => a.source === name);
    view.innerHTML = `<div class="source-head"><h2>${esc(s.name)}</h2>` +
      (s.url ? `<a class="btn" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">サイトを開く</a>` : '') + `</div>` +
      `<h2 class="section-label">記事 <small>${list.length}件</small></h2>` +
      (list.length ? list.map((a) => storyHTML(a)).join('') : `<div class="empty"><strong>この媒体の記事はまだありません</strong></div>`);
  }

  function paragraphs(body) {
    if (!body) return [];
    if (Array.isArray(body)) return body;
    return String(body).split(/\n{2,}|\r?\n/).map((s) => s.trim()).filter(Boolean);
  }

  function renderArticle(id) {
    setChrome(null, true);
    const a = byId.get(id) || favorites[id]?.article;
    if (!a) {
      view.innerHTML = `<div class="empty"><strong>記事が見つかりません</strong>データが更新され、掲載が終わった可能性があります。</div>`;
      return;
    }
    markRead(a.id);
    const c = a.commentary || {};
    const body = paragraphs(a.body);
    // body_type: "full"（全文を表示できる媒体）/ "summary"（有料・規約上、要約＋解説のみ）
    const showBody = body.length > 0 && a.body_type !== 'summary';
    const checks = (c.checkpoints || []).slice(0, 3);
    const starIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" fill="currentColor"/></svg>';

    view.innerHTML = `<article class="reader">
      <div class="meta">${catBadge(a)}<span class="source">${esc(a.source || '')}</span><time datetime="${esc(a.published_at || '')}">${esc(fmtFull(a.published_at))} 配信</time></div>
      <h2>${esc(a.title)}</h2>
      ${a.tags?.length ? `<div class="tags">${a.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="actions">
        ${a.url ? `<a class="btn primary" href="${esc(safeUrl(a.url))}" target="_blank" rel="noopener">元記事を読む（${esc(a.source || '外部サイト')}）</a>` : ''}
        <button class="btn" id="favBtn" aria-pressed="${isFav(a.id)}">${starIcon}<span>${isFav(a.id) ? 'お気に入り済み' : 'お気に入り'}</span></button>
      </div>
      <div class="body">
        ${a.summary ? `<p><strong>${esc(a.summary)}</strong></p>` : ''}
        ${showBody ? body.map((p) => `<p>${esc(p)}</p>`).join('') : ''}
      </div>
      ${!showBody ? `<p class="note">${a.body_type === 'summary'
        ? 'この媒体は全文を掲載できないため、要約と解説を表示しています。本文は元記事でお読みください。'
        : '本文は媒体の公開ページでお読みください。ここでは要約と解説を表示しています。'}</p>` : ''}
      ${a.sources_checked?.length ? `<p class="note">確認した情報源：${a.sources_checked.map((s) => esc(s)).join('、')}</p>` : ''}
      <div class="explain">
        <h3>解説</h3>
        ${c.background ? `<section><h4>背景</h4><p>${esc(c.background)}</p></section>` : ''}
        ${c.legal_issues ? `<section><h4>法的論点</h4><p>${esc(c.legal_issues)}</p></section>` : ''}
        ${checks.length ? `<section><h4>読むときのチェック</h4><ol>${checks.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></section>` : ''}
        ${c.why_it_matters ? `<div class="why"><h4>なぜ知るべきか</h4><p>${esc(c.why_it_matters)}</p></div>` : ''}
      </div>
    </article>`;

    $('#favBtn').addEventListener('click', (e) => {
      toggleFav(a);
      const on = isFav(a.id);
      e.currentTarget.setAttribute('aria-pressed', on);
      e.currentTarget.querySelector('span').textContent = on ? 'お気に入り済み' : 'お気に入り';
    });
  }

  // ---------- ルーティング ----------
  function render() {
    const [, route = 'feed', param] = (location.hash || '#/feed').split('/');
    const p = param ? decodeURIComponent(param) : '';
    if (route === 'article' && p) renderArticle(p);
    else if (route === 'favorites') renderFavorites();
    else if (route === 'sources') renderSources();
    else if (route === 'source' && p) renderSource(p);
    else renderFeed();
  }

  const scrollPos = {};
  let currentHash = location.hash;
  let inAppSteps = 0; // アプリ内で進んだ回数（0 なら戻る先がないのでフィードへ）
  window.addEventListener('hashchange', () => {
    scrollPos[currentHash] = window.scrollY;
    currentHash = location.hash;
    inAppSteps++;
    render();
    window.scrollTo(0, scrollPos[currentHash] || 0);
  });

  $('#backBtn').addEventListener('click', () => {
    if (inAppSteps > 0) { inAppSteps -= 2; history.back(); }
    else location.hash = '#/feed';
  });

  // 他タブで既読・お気に入りが変わったら反映
  window.addEventListener('storage', (e) => {
    if (e.key === K.read) readMap = store.get(K.read, {});
    if (e.key === K.fav) favorites = store.get(K.fav, {});
    if (e.key === K.read || e.key === K.fav) render();
  });

  // 日付
  const now = new Date();
  $('#todayLabel').textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日（${WD[now.getDay()]}）`;

  // アプリに戻ったとき、データを再取得
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(); });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  load();
})();
