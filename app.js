/* 金融ニュース — articles.json を読み込んで表示するシングルページアプリ */
(() => {
  'use strict';

  // ---------- 分野の定義 ----------
  const FIELDS = {
    news: { label: 'ニュース', categories: {
      domestic: '国内・社会', incident: '事件・事故', disaster: '災害・気象', life: '暮らし・お金',
      business: '企業・ビジネス', market: 'マーケット', world: '海外', sports: 'スポーツ', culture: '文化・エンタメ',
    }},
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
    { name: 'NHK', url: 'https://www3.nhk.or.jp/news/' },
    { name: '共同通信', url: 'https://www.kyodo.co.jp/' },
    { name: '朝日新聞', url: 'https://www.asahi.com/' },
    { name: '読売新聞', url: 'https://www.yomiuri.co.jp/' },
    { name: '毎日新聞', url: 'https://mainichi.jp/' },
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
  const K = {
    read: 'kn.read.v1', fav: 'kn.favorites.v1', removed: 'kn.favRemoved.v1',
    filter: 'kn.filter.v1', token: 'kn.syncToken.v1', lastSync: 'kn.lastSync.v1',
  };

  let readMap = store.get(K.read, {});          // { id: 既読にした時刻 }
  let favorites = store.get(K.fav, {});         // { id: { savedAt, article(スナップショット) } }
  let favRemoved = store.get(K.removed, {});    // { id: お気に入りを外した時刻 }（同期で復活しないように）
  let filter = Object.assign({ field: 'all', category: 'all' }, store.get(K.filter, {}));

  const isRead = (id) => Object.prototype.hasOwnProperty.call(readMap, id);
  const isFav = (id) => Object.prototype.hasOwnProperty.call(favorites, id);
  function pruneRead() {
    // 古い既読記録は 3,000 件を上限に整理
    const ids = Object.keys(readMap);
    if (ids.length > 3000) {
      ids.sort((a, b) => readMap[a] - readMap[b]).slice(0, ids.length - 3000).forEach((k) => delete readMap[k]);
    }
  }
  function markRead(id) {
    if (isRead(id)) return;
    readMap[id] = Date.now();
    pruneRead();
    store.set(K.read, readMap);
    sync.schedule();
  }
  function toggleFav(article) {
    if (isFav(article.id)) { delete favorites[article.id]; favRemoved[article.id] = Date.now(); }
    else { favorites[article.id] = { savedAt: Date.now(), article }; delete favRemoved[article.id]; }
    store.set(K.fav, favorites);
    store.set(K.removed, favRemoved);
    sync.schedule();
  }

  // ---------- 端末間の同期（非公開リポジトリの state.json） ----------
  const sync = (() => {
    const API = 'https://api.github.com/repos/naoto1868-crypto/news-site-data/contents/state.json';
    let timer = null;
    let running = null;
    let status = '';

    const token = () => store.get(K.token, '');
    const enabled = () => !!token();

    function b64encode(str) {
      const bytes = new TextEncoder().encode(str);
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    }
    function b64decode(b64) {
      const bin = atob(b64.replace(/\s/g, ''));
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    }
    async function api(method, body) {
      const res = await fetch(API + (method === 'GET' ? `?t=${Date.now()}` : ''), {
        method,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token()}`,
          Accept: 'application/vnd.github+json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 401 || res.status === 403) throw new Error('auth');
      if (res.status === 404 && method === 'GET') return null;
      if (!res.ok) { const e = new Error(String(res.status)); e.status = res.status; throw e; }
      return res.json();
    }

    // 2つの状態を合わせる：既読は和集合、お気に入りは「追加」と「解除」の新しい方を採用
    function merge(remote) {
      const r = remote || {};
      for (const [id, t] of Object.entries(r.read || {})) {
        if (!(id in readMap) || t < readMap[id]) readMap[id] = t;
      }
      pruneRead();
      const ids = new Set([...Object.keys(favorites), ...Object.keys(favRemoved),
        ...Object.keys(r.favorites || {}), ...Object.keys(r.removed || {})]);
      const nf = {}; const nr = {};
      for (const id of ids) {
        const added = [favorites[id], r.favorites?.[id]].filter(Boolean).sort((a, b) => b.savedAt - a.savedAt)[0];
        const removedAt = Math.max(favRemoved[id] || 0, r.removed?.[id] || 0);
        if (added && added.savedAt > removedAt) nf[id] = added;
        else if (removedAt) nr[id] = removedAt;
      }
      // 解除記録は 180 日で捨てる
      const cutoff = Date.now() - 180 * 864e5;
      for (const id of Object.keys(nr)) if (nr[id] < cutoff) delete nr[id];
      favorites = nf; favRemoved = nr;
      store.set(K.read, readMap); store.set(K.fav, favorites); store.set(K.removed, favRemoved);
    }

    async function run() {
      if (!enabled()) return;
      if (running) return running;
      running = (async () => {
        status = '同期中…'; onStatus();
        try {
          for (let attempt = 0; attempt < 3; attempt++) {
            const file = await api('GET');
            const remoteText = file ? b64decode(file.content) : '';
            const before = JSON.stringify([readMap, favorites, favRemoved]);
            if (remoteText) merge(JSON.parse(remoteText));
            const changedLocally = JSON.stringify([readMap, favorites, favRemoved]) !== before;
            const state = { version: 1, read: readMap, favorites, removed: favRemoved };
            const text = JSON.stringify(state);
            if (remoteText && JSON.stringify(JSON.parse(remoteText)) === text) {
              if (changedLocally) render();
              break;
            }
            try {
              await api('PUT', { message: '同期', content: b64encode(text + '\n'), ...(file ? { sha: file.sha } : {}) });
              if (changedLocally) render();
              break;
            } catch (e) {
              if (e.status === 409 || e.status === 422) continue; // 他の端末と同時に書いた → 取り直して再試行
              throw e;
            }
          }
          store.set(K.lastSync, Date.now());
          status = '';
        } catch (e) {
          status = e.message === 'auth' ? '鍵が無効です。設定し直してください' : '同期できませんでした（あとで再試行します）';
          console.warn('sync failed', e);
        } finally {
          running = null;
          onStatus();
        }
      })();
      return running;
    }

    function schedule() {
      if (!enabled()) return;
      clearTimeout(timer);
      timer = setTimeout(run, 1500);
    }
    let onStatus = () => {};
    return {
      run, schedule, enabled,
      get status() { return status; },
      set onStatus(fn) { onStatus = fn; },
      setToken(t) { store.set(K.token, t.trim()); },
      clearToken() { try { localStorage.removeItem(K.token); localStorage.removeItem(K.lastSync); } catch {} },
    };
  })();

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
    for (const list of archiveCache.values()) list?.forEach((a) => { if (!byId.has(a.id)) byId.set(a.id, a); });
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
    return label ? `<span class="cat ${['corporate', 'news'].includes(a.field) ? a.field : 'general'}">${esc(label)}</span>` : '';
  }
  function meta(a) {
    return `<div class="meta">${catBadge(a)}<span class="source">${esc(a.source || '')}</span>` +
      `<time datetime="${esc(a.published_at || '')}">${esc(fmtTime(a.published_at))}</time>${importanceLabel(a)}</div>`;
  }
  function storyHTML(a, variant = '') {
    const flags = [];
    if (isFav(a.id)) flags.push('<span class="fav" aria-label="お気に入り">★</span>');
    return `<a class="story ${variant} ${isRead(a.id) ? 'read' : ''}" href="#/article/${encodeURIComponent(a.id)}">` +
      (variant.includes('deep') ? '<div class="kicker">今日の深掘り</div>' : variant === 'top' ? '<div class="kicker">トップニュース</div>' : '') +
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
      <div class="seg" role="group" aria-label="分野">${segBtn('all', 'すべて')}${segBtn('news', 'ニュース')}${segBtn('corporate', '企業法務')}${segBtn('general', '教養')}</div>
      ${cats.length ? `<div class="chips">${chip('all', 'すべて')}${cats.map(([k, l]) => chip(k, l)).join('')}</div>` : ''}
    </div>`;

    if (data.loadError && !data.articles.length) {
      html += `<div class="empty"><strong>記事を読み込めませんでした</strong>通信状態を確認して、もう一度開いてください。</div>`;
    } else if (!list.length) {
      html += `<div class="empty"><strong>この分野の記事はまだありません</strong>次の更新をお待ちください。</div>`;
    } else {
      // 直近24時間：「今日の深掘り」1本 → 未読を「重要度×学びの価値」順（分野が偏らないよう並べ替え）
      const since = Date.now() - 24 * 3600e3;
      const recent = list.filter((a) => (Date.parse(a.published_at) || 0) >= since);
      const deep = recent.filter((a) => a.deep_dive).sort((a, b) => score(b) - score(a))[0];
      const todays = diversify(recent.filter((a) => a !== deep && !isRead(a.id)).sort(byScore));
      const others = list.filter((a) => a !== deep && !todays.includes(a));
      const olderUnread = others.filter((a) => !isRead(a.id)).sort(byScore);
      const readOnes = others.filter((a) => isRead(a.id));

      if (deep) {
        html += `<h2 class="section-label">今日の深掘り <small>いちばん学びの多い1本</small></h2>`;
        html += storyHTML(deep, 'top deep');
      }
      if (todays.length) {
        html += `<h2 class="section-label">今日の未読 <small>${todays.length}件・<a href="#/guide">重要度と学びの順</a></small></h2>`;
        const [first, ...rest] = todays;
        html += storyHTML(first, deep ? 'second' : 'top');
        const majors = rest.slice(0, 4);
        const more = rest.slice(4);
        if (majors.length) html += `<div class="grid2">${majors.map((a) => storyHTML(a, 'second')).join('')}</div>`;
        if (more.length) html += more.map((a) => storyHTML(a)).join('');
        html += `<div class="toolbar"><button class="linkbtn" id="markAll">今日の未読 ${todays.length} 件をすべて既読にする</button></div>`;
      } else if (!deep) {
        html += `<div class="empty"><strong>今日の未読はありません</strong>次の更新（朝7時・夜19時）をお待ちください。</div>`;
      }
      if (olderUnread.length) {
        html += `<h2 class="section-label">それ以前の未読 <small>${olderUnread.length}件</small></h2>` +
          olderUnread.map((a) => storyHTML(a)).join('');
      }
      if (readOnes.length) {
        html += `<h2 class="section-label">既読 <small>${readOnes.length}件</small></h2>` + readOnes.map((a) => storyHTML(a, 'compact')).join('');
      }
      var markTargets = todays;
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
    $('#markAll', view)?.addEventListener('click', () => { (markTargets || []).forEach((a) => markRead(a.id)); renderFeed(); });
  }

  // ---------- 並べ方：重要度 × 学びの価値 ----------
  // importance（1〜5）＝社会全体にとっての重要度、learning（1〜5）＝本人の成長・教養にとっての学びの価値。どちらも Muse が付ける。
  // 目的は「成長のための幅広い教養」なので、学びの価値を少し重く見る。分野による好みの補正はしない（幅広さを優先）。
  const lv = (v, d) => (Number(v) >= 1 && Number(v) <= 5 ? Number(v) : d);
  function score(a) {
    const imp = lv(a.importance, a.top ? 4 : 3);
    const learn = lv(a.learning, 3);
    const sources = Math.min((a.sources_checked || []).length, 3) * 0.1;
    return imp * 2 + learn * 2.5 + sources;
  }
  const byScore = (a, b) => score(b) - score(a) || (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0);

  // 上位10本で偏らないように：同じ category は2本まで、ニュース・企業法務・教養はそれぞれ最低1本
  function diversify(sorted) {
    const TOP = 10, PER_CAT = 2;
    const top = [], rest = [], perCat = {};
    for (const a of sorted) {
      const k = a.category || a.field;
      if (top.length < TOP && (perCat[k] || 0) < PER_CAT) { top.push(a); perCat[k] = (perCat[k] || 0) + 1; }
      else rest.push(a);
    }
    for (const f of Object.keys(FIELDS)) {
      if (top.length < TOP || top.some((a) => a.field === f)) continue;
      const i = rest.findIndex((a) => a.field === f);
      if (i < 0) continue;
      // 一番点の低い、他分野が2本以上ある記事と入れ替える
      for (let j = top.length - 1; j >= 0; j--) {
        if (top.filter((x) => x.field === top[j].field).length > 1) {
          rest.push(top[j]);
          top[j] = rest.splice(i, 1)[0];
          break;
        }
      }
    }
    return [...top.sort(byScore), ...rest.sort(byScore)];
  }
  function dots(n) { return '●'.repeat(n) + '○'.repeat(5 - n); }
  function importanceLabel(a) {
    const i = Number(a.importance), l = Number(a.learning);
    const parts = [];
    if (i >= 1 && i <= 5) parts.push(`<span class="imp imp${i}" title="社会的な重要度 ${i}">重要${dots(i)}</span>`);
    if (l >= 1 && l <= 5) parts.push(`<span class="imp learn${l}" title="学びの価値 ${l}">学び${dots(l)}</span>`);
    return parts.join('');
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

  // ---------- ニュースの選び方（基準の説明） ----------
  function renderGuide() {
    setChrome('sources', true);
    const row = (n, a, b) => `<tr><th>${n}</th><td>${a}</td><td>${b}</td></tr>`;
    view.innerHTML = `<article class="reader guide">
      <h2>ニュースの選び方</h2>
      <p class="lead">このアプリは「幅広い教養を身につけ、成長するため」のニュースを集めています。記事ごとに2つの物差しで評価し、その合計で並べます。</p>

      <h3 class="subhead">物差し1：社会的な重要度</h3>
      <p>報道の世界で「ニュースバリュー（報道価値）」と呼ばれる考え方がもとになっています。新聞やテレビが何をトップに置くかを決めるときの、代表的な判断材料は次のとおりです。</p>
      <ul class="plain">
        <li><b>影響の広さ</b>：どれだけ多くの人に関係するか</li>
        <li><b>影響の深さ</b>：命・安全・お金・権利にどれだけ関わるか</li>
        <li><b>時事性</b>：いま起きている、またはすぐ影響が出るか</li>
        <li><b>不可逆性</b>：あとから取り返しがつくか</li>
        <li><b>近さ</b>：日本や自分の生活にどれだけ近いか</li>
      </ul>
      <table class="rubric"><thead><tr><th></th><th>基準</th><th>例</th></tr></thead><tbody>
        ${row('5', '国全体・多くの人の暮らしに、すぐ大きな影響', '大災害、首相交代、戦争・国際危機、日銀の政策変更、増税・年金の制度変更、最高裁の違憲判断')}
        ${row('4', '広い範囲に影響、数日〜数週間の大きな話題', '主要法案の成立、大企業の経営危機・大型再編、物価・雇用の大きな変化、主要国の首脳会談')}
        ${row('3', '特定の業界・地域・層に影響、続報を追う価値', '法案提出、企業不祥事・行政処分、当局の指針、上場企業のM&A')}
        ${row('2', '背景を理解するための解説・分析', '制度解説、業界動向、キャリア')}
        ${row('1', '話題・周辺情報', 'スポーツ結果、エンタメ、小さな人事')}
      </tbody></table>

      <h3 class="subhead">物差し2：学びの価値</h3>
      <p>重要なニュースが、必ずしも学びになるとは限りません（大事故の速報は重要でも、仕組みの理解にはつながりにくい）。そこで、成長につながるかを別に評価します。</p>
      <ul class="plain">
        <li><b>構造がわかる</b>：出来事の裏にある経済・政治・法律・技術の仕組みが見える</li>
        <li><b>長く効く</b>：1年後も使える知識・考え方になる</li>
        <li><b>ほかとつながる</b>：別の分野やニュースの理解にも役立つ</li>
      </ul>
      <table class="rubric"><tbody>
        ${row('5', '3つすべてを満たす', '利上げが家計・企業・為替に波及する仕組み')}
        ${row('4', '2つを満たす', '大型M&Aの狙いと業界構造')}
        ${row('3', '1つを満たす', '制度変更の概要、決算と業界動向')}
        ${row('2', '事実を知る価値はあるが学びは少ない', '事件・事故の速報、人事')}
        ${row('1', 'ほぼ学びがない', '芸能、通常のスポーツ結果')}
      </tbody></table>

      <h3 class="subhead">並べ方</h3>
      <ul class="plain">
        <li>点数 ＝ 重要度 × 2 ＋ 学びの価値 × 2.5（学びを少し重く見る）。裏取りした情報源が多い記事はわずかに加点</li>
        <li>直近24時間の未読を点数順に並べる。読んだ記事は「既読」に移る</li>
        <li>上位10本では、同じジャンルは2本まで。ニュース・企業法務・教養は最低1本ずつ入れて、幅広さを保つ</li>
        <li>朝の更新で、いちばん学びの多い1本を「今日の深掘り」として図解つきで載せる</li>
        <li>1回の更新は15本前後（ニュース約6・教養約5・企業法務約4）。朝7時と夜19時に更新</li>
      </ul>
      <p class="note">評価は Muse が記事ごとに付けています。基準を変えたいときは、この基準そのものを直します。</p>
    </article>`;
  }

  function renderSources() {
    setChrome('sources', false);
    const counts = {};
    data.articles.forEach((a) => { counts[a.source] = (counts[a.source] || 0) + 1; });
    view.innerHTML = `<a class="guide-link" href="#/guide"><strong>ニュースの選び方</strong><span>どんな基準で記事を選び、並べているか</span></a>` +
      `<h2 class="section-label">媒体</h2><ul class="source-list">` +
      data.sources.map((s) => `<li><a class="source-row" href="#/source/${encodeURIComponent(s.name)}">
        <span class="name">${esc(s.name)}${s.url ? `<span class="sub">${esc(s.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</span>` : ''}</span>
        <span class="count">${counts[s.name] || 0}件</span>
        <svg class="chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </a></li>`).join('') + `</ul>` + archiveSectionHTML() + syncSectionHTML();
    bindSyncSection();
  }

  // ---------- 過去の記事（archive/YYYY-MM.json） ----------
  const ARCHIVE_START = '2026-12';
  const archiveCache = new Map(); // 'YYYY-MM' -> articles[] | null（未作成）
  function archiveMonths() {
    const out = [];
    const [sy, sm] = ARCHIVE_START.split('-').map(Number);
    const now = new Date();
    for (let y = now.getFullYear(), m = now.getMonth() + 1; y > sy || (y === sy && m >= sm); m--) {
      if (m === 0) { m = 12; y--; if (y < sy) break; }
      out.push(`${y}-${pad(m)}`);
    }
    return out;
  }
  async function loadMonth(ym) {
    if (archiveCache.has(ym)) return archiveCache.get(ym);
    try {
      const res = await fetch(`archive/${ym}.json`, { cache: 'no-cache' });
      const list = res.ok ? normalize(await res.json()).articles : null;
      archiveCache.set(ym, list);
      list?.forEach((a) => { if (!byId.has(a.id)) byId.set(a.id, a); });
      return list;
    } catch { return null; }
  }
  function archiveSectionHTML() {
    return `<h2 class="section-label">過去の記事</h2><ul class="source-list">` +
      archiveMonths().map((ym) => `<li><a class="source-row" href="#/archive/${ym}">
        <span class="name">${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月</span>
        <svg class="chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </a></li>`).join('') + `</ul>`;
  }
  async function renderArchive(ym) {
    setChrome('sources', true);
    const title = `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月の記事`;
    view.innerHTML = `<h2 class="section-label">${esc(title)}</h2><div class="empty">読み込み中…</div>`;
    const list = await loadMonth(ym);
    if (location.hash !== `#/archive/${ym}`) return;
    const sorted = (list || []).slice().sort((a, b) => (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0));
    view.innerHTML = `<h2 class="section-label">${esc(title)} <small>${sorted.length}件</small></h2>` +
      (sorted.length ? sorted.map((a) => storyHTML(a)).join('') : `<div class="empty"><strong>この月の記事はありません</strong>容量のために Mac のバックアップへ移した月の可能性があります。</div>`);
  }

  function syncSectionHTML() {
    const last = store.get(K.lastSync, 0);
    return `<h2 class="section-label">端末間の同期</h2><div class="settings">` + (sync.enabled()
      ? `<p>既読とお気に入りを、この端末とほかの端末で共有しています。</p>
         <p class="muted" id="syncStatus">${esc(sync.status || (last ? `最終同期 ${fmtTime(new Date(last).toISOString())}` : '未同期'))}</p>
         <div class="actions"><button class="btn primary" id="syncNow">今すぐ同期</button><button class="btn" id="syncOff">この端末の同期をやめる</button></div>`
      : `<p>同期用の鍵を入れると、既読とお気に入りを iPhone・PC など全端末で共有できます。各端末で一度だけ入力してください。鍵はこの端末の中にだけ保存されます。</p>
         <form id="syncForm" class="token-form">
           <input id="syncToken" type="password" autocomplete="off" placeholder="github_pat_…" aria-label="同期用の鍵">
           <button class="btn primary" type="submit">同期を始める</button>
         </form>
         <p class="muted" id="syncStatus">${esc(sync.status)}</p>`) + `</div>`;
  }
  function bindSyncSection() {
    $('#syncNow', view)?.addEventListener('click', () => sync.run());
    $('#syncOff', view)?.addEventListener('click', () => { sync.clearToken(); renderSources(); });
    $('#syncForm', view)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const t = $('#syncToken', view).value;
      if (!t.trim()) return;
      sync.setToken(t);
      await sync.run();
      if (sync.status.startsWith('鍵が無効')) { const s = sync.status; sync.clearToken(); renderSources(); $('#syncStatus', view).textContent = s; }
      else if (location.hash.startsWith('#/sources')) renderSources();
    });
  }
  sync.onStatus = () => { const el = document.getElementById('syncStatus'); if (el && sync.status) el.textContent = sync.status; };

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

  // 図解：figures/ に置いた SVG・画像を <img> で表示（SVG 内のスクリプトは実行されない）
  const FIG_KIND = { relation: '相関図', timeline: '時系列', flow: '流れ', chart: 'グラフ', structure: '構造図', map: '地図' };
  function figuresHTML(a) {
    const figs = (a.figures || []).filter((f) => f && f.src && /^(figures\/|https:\/\/)/.test(f.src));
    if (!figs.length) return '';
    return `<div class="figures">` + figs.map((f) => `<figure>
        <a href="${esc(f.src)}" target="_blank" rel="noopener"><img src="${esc(f.src)}" alt="${esc(f.alt || f.caption || '図解')}" loading="lazy"></a>
        <figcaption>${FIG_KIND[f.kind] ? `<span class="tag">${FIG_KIND[f.kind]}</span> ` : ''}${esc(f.caption || '')}</figcaption>
      </figure>`).join('') + `</div>`;
  }

  function renderArticle(id) {
    setChrome(null, true);
    const a = byId.get(id) || favorites[id]?.article;
    if (!a) {
      // 最新分にない → 過去の記事から新しい月順に探す
      view.innerHTML = `<div class="empty">記事を探しています…</div>`;
      (async () => {
        for (const ym of archiveMonths()) {
          await loadMonth(ym);
          if (byId.has(id)) break;
        }
        if (location.hash !== `#/article/${encodeURIComponent(id)}`) return;
        if (byId.has(id)) renderArticle(id);
        else view.innerHTML = `<div class="empty"><strong>記事が見つかりません</strong>保存された記事の中にありませんでした。</div>`;
      })();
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
      ${a.body_type === 'original' && showBody ? `<p class="note">この本文は、元記事と同じ出来事について、公式発表や公開情報をもとに独自に書いた記事です。元記事の文章ではありません。</p>` : ''}
      <div class="body">
        ${a.summary ? `<p><strong>${esc(a.summary)}</strong></p>` : ''}
        ${showBody ? body.map((p) => /^■|^【.+】$/.test(p) ? `<h3 class="subhead">${esc(p.replace(/^■\s*/, ''))}</h3>` : `<p>${esc(p)}</p>`).join('') : ''}
      </div>
      ${figuresHTML(a)}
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
    else if (route === 'guide') renderGuide();
    else if (route === 'archive' && /^\d{4}-\d{2}$/.test(p)) renderArchive(p);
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
    if (e.key === K.removed) favRemoved = store.get(K.removed, {});
    if (e.key === K.read || e.key === K.fav) render();
  });

  // 日付
  const now = new Date();
  $('#todayLabel').textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日（${WD[now.getDay()]}）`;

  // アプリに戻ったとき、データを再取得
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { load(); sync.run(); }
    else if (sync.enabled()) sync.run(); // 閉じる前に送る
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  load();
  sync.run();
})();
