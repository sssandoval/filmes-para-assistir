// Playlist pessoal (.m3u) — fica neste aparelho (IndexedDB) e na conta do dono (só ele lê).
// Cruza os filmes e as séries da playlist com o catálogo pelo nome/ano e libera "Assistir agora".
// Séries: cada episódio vira { temporada, episódio, link }, agrupado pelo nome da série.
// O site não fornece conteúdo: quem escolhe e importa a fonte é o próprio usuário.

const DB_NAME = 'fpa-playlist', STORE = 'kv';

function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    t.onsuccess = () => resolve(t.result); t.onerror = () => reject(t.error);
  });
}
async function idbSet(key, val) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    if (val === undefined) tx.objectStore(STORE).delete(key); else tx.objectStore(STORE).put(val, key);
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
  });
}

/* ---------- normalização de títulos ---------- */
const QUALITY = /\b(4k|uhd|fhd|full ?hd|hd|sd|1080p|720p|480p|2160p|hdr|dual|dub(lado)?|leg(endado)?|nacional|cam|ts|hdcam|web[- ]?dl|bluray|brrip|h26[45]|x26[45])\b/gi;
export function normTitle(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' e ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function cleanRaw(raw) {
  let t = String(raw || '');
  const ym = t.match(/[\(\[\s-](19\d{2}|20\d{2})[\)\]\s]?/);
  const year = ym ? +ym[1] : null;
  t = t.replace(/\[[^\]]*\]/g, ' ')             // [L], [4K]…
    .replace(/\((19|20)\d{2}\)/g, ' ')          // (2014)
    .replace(/\([^)]*\)/g, ' ')                 // (Dublado)…
    .replace(/\b(19|20)\d{2}\b\s*$/, ' ')      // ano no final
    .replace(QUALITY, ' ')
    .replace(/[|•·]+.*$/, ' ');                 // "Título | extra"
  return { title: t.trim(), year };
}

/* ---------- episódios: "Nome S01E02", "Nome S01 E02", "Nome T1 EP2", "Nome 1x02" ---------- */
const EP_RE = [
  /^(.*?)[\s._\-–|:]*\b[ST](\d{1,2})[\s._\-]*E[Pp]?[\s._]*(\d{1,4})\b/i,
  /^(.*?)[\s._\-–|:]*\b(\d{1,2})x(\d{1,3})\b/i,
  /^(.*?)[\s._\-–|:]*\bTemp(?:orada)?\.?\s*(\d{1,2})[\s._\-–|:]*Ep(?:is[óo]dio)?\.?\s*(\d{1,4})\b/i,
];
export function parseEpisode(name) {
  for (const re of EP_RE) {
    const m = String(name || '').match(re);
    if (m && m[1].trim()) return { show: m[1].trim(), s: +m[2], e: +m[3] };
  }
  return null;
}

/* ---------- leitura do .m3u ---------- */
const VIDEO_EXT = /\.(mp4|mkv|avi|m4v|mov|webm|mpg|mpeg)(\?|$)/i;
/** só os filmes (compatível com o formato antigo) */
export function parseM3U(text) { return parseAll(text).movies; }
/** filmes e episódios de séries */
export function parseAll(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  const shows = new Map(); // chave "nome|ano" -> { n, t, y, eps: [[temporada, episódio, link]] }
  const diag = { seriesLinks: 0, unparsed: [] }; // para explicar quando nenhuma série entra
  let info = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const attr = (k) => { const m = line.match(new RegExp(`${k}="([^"]*)"`, 'i')); return m ? m[1] : ''; };
      const comma = line.lastIndexOf(',');
      info = { name: attr('tvg-name') || (comma >= 0 ? line.slice(comma + 1) : ''), group: attr('group-title'), logo: attr('tvg-logo') };
      continue;
    }
    if (line.startsWith('#')) continue;
    if (!/^https?:\/\//i.test(line)) { info = null; continue; }
    const url = line;
    const name = info ? info.name : decodeURIComponent(url.split('/').pop().replace(VIDEO_EXT, ''));
    const group = info ? info.group : '';
    info = null;
    const isSeries = /\/series\//i.test(url) || /\bS\d{1,2}\s?E\d{1,3}\b/i.test(name) || /s[ée]ries?/i.test(group);
    const isLive = /\/live\//i.test(url) || /\.(ts|m3u8)(\?|$)/i.test(url) && !/\/(movie|series)\//i.test(url);
    if (isSeries && !isLive) {
      diag.seriesLinks++;
      const ep = parseEpisode(name);
      if (!ep) { if (diag.unparsed.length < 5) diag.unparsed.push(name.trim().slice(0, 80)); continue; }
      const { title, year } = cleanRaw(ep.show);
      const n = normTitle(title);
      if (n.length < 2) continue;
      const key = n + '|' + (year || '');
      let sh = shows.get(key);
      if (!sh) { sh = { n, t: title.trim() || ep.show, y: year, eps: [], seen: new Set() }; shows.set(key, sh); }
      const k = ep.s + 'x' + ep.e;
      if (!sh.seen.has(k)) { sh.seen.add(k); sh.eps.push([ep.s, ep.e, url]); }
      continue;
    }
    // filmes: fora canais ao vivo
    const isMovie = /\/movie\//i.test(url) || VIDEO_EXT.test(url) || /(filme|movie|vod)/i.test(group);
    if (isLive || !isMovie) continue;
    const { title, year } = cleanRaw(name);
    const n = normTitle(title);
    if (n.length < 2) continue;
    out.push({ n, y: year, u: url, t: name.trim() });
  }
  const series = [...shows.values()].map(({ n, t, y, eps }) => ({ n, t, y, eps: eps.sort((a, b) => a[0] - b[0] || a[1] - b[1]) }));
  return { movies: out, series, diag };
}

/* ---------- troca de usuário/senha em links no formato /movie/USUÁRIO/SENHA/código.ext ---------- */
const XTREAM = /^(https?:\/\/[^/]+\/(?:movie|series))\/([^/]+)\/([^/]+)\/([^/?#]+)$/i;

/** junta versões da mesma série (ex.: "[L]" e dublada): o primeiro link de cada episódio vale */
function merged(list) {
  if (list.length === 1) return list[0];
  const seen = new Set(), eps = [];
  list.slice().sort((a, b) => b.eps.length - a.eps.length).forEach((sh) => sh.eps.forEach((x) => {
    const k = x[0] + 'x' + x[1]; if (!seen.has(k)) { seen.add(k); eps.push(x); }
  }));
  return { ...list[0], eps: eps.sort((a, b) => a[0] - b[0] || a[1] - b[1]) };
}

export const Playlist = {
  entries: [],
  index: new Map(),
  series: [],          // [{ n, t, y, eps: [[temporada, episódio, link]] }]
  sindex: new Map(),
  // séries pela API do servidor (quando a playlist completa é bloqueada): só a lista; episódios sob demanda
  apiSeries: [],       // [{ n, t, y, sid }]
  aindex: new Map(),
  api: null,           // { host, user, pass }
  epCache: new Map(),  // sid -> [[temporada, episódio, link]]
  meta: null,   // { count, importedAt, source }
  creds: null,  // { user, pass }
  ready: false,

  async load() {
    try {
      const data = await idbGet('playlist');
      this.setSeries((await idbGet('series')) || []);
      this.setApiSeries((await idbGet('apiSeries')) || []);
      this.api = (await idbGet('api')) || null;
      const ec = (await idbGet('epcache')) || {};
      this.epCache = new Map(Object.entries(ec));
      this.creds = (await idbGet('creds')) || null;
      this.url = (await idbGet('url')) || '';
      this.syncedAt = (await idbGet('synced')) || 0;
      this.set(data ? data.entries : [], data ? data.meta : null);
    } catch { this.set([], null); }
    this.ready = true;
    return this;
  },

  set(entries, meta) {
    this.entries = entries || [];
    this.meta = meta;
    this.index = new Map();
    for (const e of this.entries) {
      if (!this.index.has(e.n)) this.index.set(e.n, []);
      this.index.get(e.n).push(e);
    }
  },

  setSeries(list) {
    this.series = list || [];
    this.sindex = new Map();
    for (const sh of this.series) {
      if (!this.sindex.has(sh.n)) this.sindex.set(sh.n, []);
      this.sindex.get(sh.n).push(sh);
    }
  },
  setApiSeries(list) {
    this.apiSeries = list || [];
    this.aindex = new Map();
    for (const sh of this.apiSeries) {
      if (!this.aindex.has(sh.n)) this.aindex.set(sh.n, []);
      this.aindex.get(sh.n).push(sh);
    }
  },
  /** lista vinda da API: [[nome, id da série, ano]] */
  apiListFrom(rows) {
    return (rows || []).map((r) => {
      const { title, year } = cleanRaw(r[0]);
      const y = +String(r[2] || '').slice(0, 4) || year || null;
      return { n: normTitle(title), t: title.trim() || String(r[0]), y, sid: String(r[1]) };
    }).filter((x) => x.n.length >= 2 && /^\d+$/.test(x.sid));
  },
  /** quantos episódios há na playlist */
  episodeCount() { return this.series.reduce((s, sh) => s + sh.eps.length, 0); },

  /** importa o texto de um .m3u; devolve quantos filmes entraram (séries ficam em meta.shows / meta.episodes) */
  async importText(text, source = 'arquivo', note = '', opts = {}) {
    const { movies: entries, series, diag } = parseAll(text);
    const apiSeries = this.apiListFrom(opts.seriesList);
    if (!entries.length && !series.length && !apiSeries.length) throw new Error('Não encontrei filmes nem séries nessa playlist. Confira se é um arquivo .m3u com filmes ou séries (VOD).');
    const episodes = series.reduce((s, sh) => s + sh.eps.length, 0);
    const meta = {
      count: entries.length, shows: series.length, episodes, importedAt: Date.now(), source,
      seriesLinks: diag.seriesLinks, unparsed: diag.unparsed, note: String(note || '').slice(0, 300),
      apiShows: apiSeries.length,
    };
    await idbSet('playlist', { entries, meta });
    await idbSet('series', series);
    await idbSet('apiSeries', apiSeries);
    this.set(entries, meta);
    this.setSeries(series);
    this.setApiSeries(apiSeries);
    if (opts.api && opts.api.host) { this.api = { host: String(opts.api.host), user: String(opts.api.user || ''), pass: String(opts.api.pass || '') }; await idbSet('api', this.api); }
    this.epCache = new Map(); await idbSet('epcache', undefined);
    return entries.length;
  },

  async clear() {
    await idbSet('playlist', undefined);
    await idbSet('series', undefined);
    await idbSet('apiSeries', undefined);
    await idbSet('api', undefined);
    await idbSet('epcache', undefined);
    this.setApiSeries([]); this.api = null; this.epCache = new Map();
    await idbSet('creds', undefined);
    await idbSet('url', undefined);
    this.creds = null; this.url = null;
    this.set([], null);
    this.setSeries([]);
  },

  url: null,
  syncedAt: 0, // versão da conta que este aparelho já tem
  async setSynced(t) { this.syncedAt = t || 0; await idbSet('synced', t || undefined); },
  async savedUrl() { if (this.url == null) this.url = (await idbGet('url').catch(() => null)) || ''; return this.url; },

  async rememberUrl(url) { await idbSet('url', url); this.url = url; },

  /**
   * Lê a playlist DIRETO do link, no próprio aparelho (sem servidor, sem download).
   * Link http em site https só funciona se o navegador permitir (Chrome do computador:
   * Configurações do site → Conteúdo não seguro → Permitir). Senão: erro code 'BLOCKED'.
   */
  async importUrl(url) {
    const u = new URL(String(url).trim());
    await this.rememberUrl(u.href);
    let text;
    try {
      const r = await fetch(u.href, { cache: 'no-store' });
      if (!r.ok) throw Object.assign(new Error(`O servidor da playlist respondeu ${r.status}.`), { code: 'HTTP' });
      text = await r.text();
    } catch (e) {
      if (e && e.code === 'HTTP') throw e;
      throw Object.assign(new Error('O navegador bloqueou a leitura desse link.'), { code: 'BLOCKED' });
    }
    if (!/#EXTINF/i.test(text)) throw new Error('O link não parece ser uma playlist .m3u.');
    return { n: await this.importText(text, 'link') };
  },

  /* ---------- formato compacto para sincronizar com a conta ---------- */
  /** a maioria dos links é http://servidor/movie/USUÁRIO/SENHA/<código>: guarda o começo uma vez só */
  exportCompact() {
    const counts = new Map();
    for (const e of this.entries.slice(0, 2000)) {
      const m = e.u.match(/^(https?:\/\/[^/]+\/movie\/[^/]+\/[^/]+\/)/i);
      if (m) counts.set(m[1], (counts.get(m[1]) || 0) + 1);
    }
    const base = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const rows = this.entries.map((e) => (base && e.u.startsWith(base) ? [e.t, e.y || 0, e.u.slice(base.length)] : [e.t, e.y || 0, e.u, 1]));
    // séries: o começo do link (http://servidor/series/USUÁRIO/SENHA/) também vai uma vez só
    const sc = new Map();
    for (const sh of this.series.slice(0, 300)) for (const ep of sh.eps.slice(0, 5)) {
      const m = ep[2].match(/^(https?:\/\/[^/]+\/series\/[^/]+\/[^/]+\/)/i);
      if (m) sc.set(m[1], (sc.get(m[1]) || 0) + 1);
    }
    const sbase = [...sc.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const srows = this.series.map((sh) => [sh.t, sh.y || 0, sh.eps.map(([se, e, u]) => (sbase && u.startsWith(sbase) ? [se, e, u.slice(sbase.length)] : [se, e, u, 1]))]);
    const ajson = this.apiSeries.length ? JSON.stringify(this.apiSeries.map((x) => [x.t, x.sid, x.y || 0])) : '';
    return { base, json: JSON.stringify(rows), sbase, sjson: srows.length ? JSON.stringify(srows) : '', ajson, api: this.api, meta: this.meta, creds: this.creds, site: this.site || '' };
  },
  async importCompact({ base, json, sbase, sjson, ajson, api, meta, creds, site }) {
    const rows = JSON.parse(json || '[]');
    // guarda o nome original; a chave de busca é refeita aqui
    const entries = rows.map((r) => ({ n: normTitle(cleanRaw(r[0]).title), y: r[1] || null, u: r[3] ? r[2] : base + r[2], t: r[0] }));
    const series = sjson ? JSON.parse(sjson).map(([t, y, eps]) => ({
      n: normTitle(t), t, y: y || null, eps: eps.map((r) => [r[0], r[1], r[3] ? r[2] : (sbase || '') + r[2]]),
    })) : [];
    const apiSeries = ajson ? this.apiListFrom(JSON.parse(ajson)) : [];
    await idbSet('playlist', { entries, meta });
    await idbSet('series', series);
    await idbSet('apiSeries', apiSeries);
    this.set(entries, meta);
    this.setSeries(series);
    this.setApiSeries(apiSeries);
    if (api && api.host) { this.api = api; await idbSet('api', api); }
    this.creds = creds || null; await idbSet('creds', this.creds || undefined);
    if (site && !this.site) await this.setSite(site);
  },

  /* ---------- "seu site de filmes": só redireciona, não baixa nada ---------- */
  site: '',
  async loadSite() { this.site = (await idbGet('site').catch(() => '')) || ''; return this.site; },
  async setSite(url) { this.site = String(url || '').trim(); await idbSet('site', this.site || undefined); },
  /** monta o link: troca {titulo}/{original}/{ano} se houver; senão devolve o endereço como está */
  siteFor(movie) {
    if (!this.site || !movie) return null;
    const rep = (s) => encodeURIComponent(s || '');
    return this.site
      .replace(/\{(titulo|title|nome)\}/gi, rep(movie.title))
      .replace(/\{original\}/gi, rep(movie.original || movie.title))
      .replace(/\{ano\}/gi, rep(movie.year || ''));
  },
  siteHasSearch() { return /\{(titulo|title|nome|original)\}/i.test(this.site); },

  async setCreds(user, pass) {
    this.creds = user || pass ? { user: String(user || '').trim(), pass: String(pass || '').trim() } : null;
    await idbSet('creds', this.creds || undefined);
  },

  /** acha o filme na playlist pelo título (pt-BR ou original) e ano (±1) */
  find(movie) {
    if (!movie || !this.entries.length) return null;
    const keys = [...new Set([normTitle(movie.title), normTitle(movie.original)].filter(Boolean))];
    const y = movie.year ? +movie.year : null;
    let cands = [];
    keys.forEach((k) => { if (this.index.has(k)) cands = cands.concat(this.index.get(k)); });
    if (!cands.length) return null;
    if (y) {
      const exact = cands.find((c) => c.y === y) || cands.find((c) => c.y && Math.abs(c.y - y) <= 1);
      if (exact) return exact;
      const noYear = cands.filter((c) => !c.y);
      return noYear.length === 1 ? noYear[0] : null; // sem ano, só aceita se não houver ambiguidade
    }
    return cands[0];
  },

  /** acha a série na playlist pelo nome (pt-BR ou original) e ano de estreia (±1) */
  findShow(show) {
    const m = this.matchShow(show, this.sindex, true);
    if (m) return m;
    const a = this.matchShow(show, this.aindex, false);
    if (a && this.epCache.has(a.sid)) return { ...a, eps: this.epCache.get(a.sid) };
    return null;
  },
  /** a série está na playlist? (sem precisar dos episódios) */
  hasShow(show) { return !!(this.matchShow(show, this.sindex, true) || this.matchShow(show, this.aindex, false)); },
  /** garante os episódios: da playlist completa, ou baixa pela API (função /api/xtream) */
  async ensureShow(show) {
    const m = this.findShow(show);
    if (m) return m;
    const a = this.matchShow(show, this.aindex, false);
    if (!a) return null;
    const f = (this.failed || (this.failed = new Map())).get(a.sid);
    if (f && Date.now() - f.at < 60000) throw f.err; // não martela o servidor a cada redesenho
    try { await this.loadApiEpisodes(a.sid); } catch (err) { this.failed.set(a.sid, { at: Date.now(), err }); throw err; }
    return this.findShow(show);
  },
  apiCreds() {
    let host = this.api && this.api.host, user = this.api && this.api.user, pass = this.api && this.api.pass;
    try {
      const u = new URL(this.url || '');
      host = host || u.origin;
      user = user || u.searchParams.get('username');
      pass = pass || u.searchParams.get('password');
    } catch { /* sem link */ }
    if (this.creds && this.creds.user && this.creds.pass) { user = this.creds.user; pass = this.creds.pass; }
    return host && user && pass ? { host, user, pass } : null;
  },
  async loadApiEpisodes(sid) {
    const a = this.apiCreds();
    if (!a) throw new Error('Faltam os dados de acesso da playlist. Importe de novo pelo botão de favoritos.');
    const qs = new URLSearchParams({ host: a.host, u: a.user, p: a.pass, action: 'get_series_info', series_id: sid });
    let r;
    try { r = await fetch('api/xtream?' + qs, { cache: 'no-store' }); } catch { throw new Error('Sem conexão para buscar os episódios.'); }
    if (r.status === 404) throw new Error('A busca de episódios ainda não está no ar (a função /api/xtream precisa estar publicada na Vercel).');
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error((j && j.error) || `Não consegui buscar os episódios (${r.status}).`);
    const eps = [];
    const E = (j && j.episodes) || {};
    const groups = Array.isArray(E) ? [E.flat()] : Object.keys(E).map((k) => (E[k] || []).map((ep) => ({ season: k, ...ep })));
    groups.forEach((list) => list.forEach((ep) => {
      const s = +ep.season, e = +ep.episode_num;
      if (!Number.isFinite(s) || !e || !ep.id) return;
      eps.push([s, e, `${a.host}/series/${encodeURIComponent(a.user)}/${encodeURIComponent(a.pass)}/${ep.id}.${ep.container_extension || 'mp4'}`]);
    }));
    eps.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    this.epCache.set(String(sid), eps);
    // guarda as últimas séries abertas para funcionar mais rápido (e sem rede para escolher)
    const keep = [...this.epCache.entries()].slice(-150);
    this.epCache = new Map(keep);
    idbSet('epcache', Object.fromEntries(keep)).catch(() => {});
    return eps;
  },
  matchShow(show, index, mergeAll) {
    if (!show || !index.size) return null;
    const keys = [...new Set([normTitle(show.title), normTitle(show.original)].filter(Boolean))];
    let cands = [];
    keys.forEach((k) => { if (index.has(k)) cands = cands.concat(index.get(k)); });
    if (!cands.length) return null;
    if (!mergeAll) {
      const y = show.year ? +show.year : null;
      if (!y) return cands[0];
      return cands.find((c) => c.y && Math.abs(c.y - y) <= 1) || cands.find((c) => !c.y) || null;
    }
    const y = show.year ? +show.year : null;
    const pick = (list) => list.slice().sort((a, b) => b.eps.length - a.eps.length)[0];
    if (y) {
      const near = cands.filter((c) => c.y && Math.abs(c.y - y) <= 1);
      if (near.length) return merged(near);
      const noYear = cands.filter((c) => !c.y);
      if (noYear.length) return merged(noYear);
      return null; // só versões de outro ano (outra série com o mesmo nome)
    }
    return merged(cands.length > 1 ? cands : [pick(cands)]);
  },
  /** link de um episódio (com usuário/senha atualizados) */
  episodeUrl(sh, season, ep) {
    if (!sh) return null;
    const hit = sh.eps.find((x) => x[0] === +season && x[1] === +ep);
    return hit ? this.urlFor({ u: hit[2] }) : null;
  },

  /** link final do filme (com usuário/senha atualizados, se informados) */
  urlFor(entry) {
    if (!entry) return null;
    const c = this.creds;
    if (c && c.user && c.pass) {
      const m = entry.u.match(XTREAM);
      if (m) return `${m[1]}/${encodeURIComponent(c.user)}/${encodeURIComponent(c.pass)}/${m[4]}`;
    }
    return entry.u;
  },

  vlcUrl(url) { return url ? `vlc://${url}` : null; },
};
