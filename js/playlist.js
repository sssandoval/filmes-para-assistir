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
  async savedUrl() { if (this.url == null) this.url = (await idbGet('url').catch(() => null)) || ''; return this.url; },

  /** precisa do servidor? (link http, ou https que não libera acesso direto) */
  needsProxy(url) { try { return new URL(url).protocol !== 'https:'; } catch { return true; } },

  /**
   * Importa por link. https: tenta ler direto do aparelho; se o servidor da playlist
   * não permitir (ou for http), baixa pela função do site (/api/playlist).
   */
  async importUrl(url) {
    const u = new URL(String(url).trim());
    let text = null, via = 'aparelho';
    if (u.protocol === 'https:') {
      try {
        const r = await fetch(u.href, { cache: 'no-store' });
        if (r.ok) { const t = await r.text(); if (/#EXTINF/i.test(t)) text = t; }
      } catch { /* sem acesso direto (CORS): usa o servidor */ }
    }
    if (text == null) {
      via = 'servidor';
      const r = await fetch('/api/playlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: u.href }) });
      if (!r.ok) {
        let msg = ''; try { msg = (await r.json()).error; } catch { /* ok */ }
        throw new Error(msg || 'Não consegui baixar a playlist desse link.');
      }
      text = await r.text();
    }
    const n = await this.importText(text, 'link');
    await idbSet('url', u.href); this.url = u.href;
    return { n, via };
  },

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
