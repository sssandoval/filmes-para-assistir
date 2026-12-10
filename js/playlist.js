// Playlist pessoal (.m3u) — fica SÓ neste aparelho (IndexedDB), nunca vai para o banco nem para o código.
// Cruza os filmes da playlist com o catálogo pelo nome/ano e libera "Assistir agora".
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

/* ---------- leitura do .m3u ---------- */
const VIDEO_EXT = /\.(mp4|mkv|avi|m4v|mov|webm|mpg|mpeg)(\?|$)/i;
export function parseM3U(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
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
    // só filmes: fora canais ao vivo e episódios de séries
    const isSeries = /\/series\//i.test(url) || /\bS\d{1,2}\s?E\d{1,3}\b/i.test(name) || /s[ée]ries?/i.test(group);
    const isLive = /\/live\//i.test(url) || /\.(ts|m3u8)(\?|$)/i.test(url) && !/\/movie\//i.test(url);
    const isMovie = /\/movie\//i.test(url) || VIDEO_EXT.test(url) || /(filme|movie|vod)/i.test(group);
    if (isSeries || isLive || !isMovie) continue;
    const { title, year } = cleanRaw(name);
    const n = normTitle(title);
    if (n.length < 2) continue;
    out.push({ n, y: year, u: url, t: name.trim() });
  }
  return out;
}

/* ---------- troca de usuário/senha em links no formato /movie/USUÁRIO/SENHA/código.ext ---------- */
const XTREAM = /^(https?:\/\/[^/]+\/(?:movie|series))\/([^/]+)\/([^/]+)\/([^/?#]+)$/i;

export const Playlist = {
  entries: [],
  index: new Map(),
  meta: null,   // { count, importedAt, source }
  creds: null,  // { user, pass }
  ready: false,

  async load() {
    try {
      const data = await idbGet('playlist');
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

  /** importa o texto de um .m3u; devolve quantos filmes entraram */
  async importText(text, source = 'arquivo') {
    const entries = parseM3U(text);
    if (!entries.length) throw new Error('Não encontrei filmes nessa playlist. Confira se é um arquivo .m3u com filmes (VOD).');
    const meta = { count: entries.length, importedAt: Date.now(), source };
    await idbSet('playlist', { entries, meta });
    this.set(entries, meta);
    return entries.length;
  },

  async clear() {
    await idbSet('playlist', undefined);
    await idbSet('creds', undefined);
    await idbSet('url', undefined);
    this.creds = null; this.url = null;
    this.set([], null);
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
    return { base, json: JSON.stringify(rows), meta: this.meta, creds: this.creds, site: this.site || '' };
  },
  async importCompact({ base, json, meta, creds, site }) {
    const rows = JSON.parse(json);
    // guarda o nome original; a chave de busca é refeita aqui
    const entries = rows.map((r) => ({ n: normTitle(cleanRaw(r[0]).title), y: r[1] || null, u: r[3] ? r[2] : base + r[2], t: r[0] }));
    await idbSet('playlist', { entries, meta });
    this.set(entries, meta);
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
