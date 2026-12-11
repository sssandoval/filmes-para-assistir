// TMDB — catálogo, busca, detalhes, recomendações e "onde assistir" (BR)
import { CONFIG } from '../config.js';

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';

// gêneros oficiais do TMDB (pt-BR)
export const GENRES = {
  28: 'Ação', 12: 'Aventura', 16: 'Animação', 35: 'Comédia', 80: 'Crime', 99: 'Documentário',
  18: 'Drama', 10751: 'Família', 14: 'Fantasia', 36: 'História', 27: 'Terror', 10402: 'Música',
  9648: 'Mistério', 10749: 'Romance', 878: 'Ficção científica', 10770: 'Filme de TV', 53: 'Suspense',
  10752: 'Guerra', 37: 'Faroeste',
};
// gêneros das séries no TMDB (são outros ids)
export const GENRES_TV = {
  10759: 'Ação e aventura', 16: 'Animação', 35: 'Comédia', 80: 'Crime', 99: 'Documentário', 18: 'Drama',
  10751: 'Família', 10762: 'Infantil', 9648: 'Mistério', 10763: 'Notícias', 10764: 'Reality', 10765: 'Ficção e fantasia',
  10766: 'Novela', 10767: 'Talk show', 10768: 'Guerra e política', 37: 'Faroeste',
};
export const FILTERS_TV = [
  ['all', 'Todas'], [10759, 'Ação e aventura'], [35, 'Comédia'], [18, 'Drama'], [80, 'Crime'], [10765, 'Ficção e fantasia'],
  [9648, 'Mistério'], [16, 'Animação'], [99, 'Documentário'], [10764, 'Reality'], [10751, 'Família'],
];
// séries: o id no app ganha o prefixo "tv" (o TMDB numera filmes e séries separadamente)
export const isTV = (id) => /^tv\d+$/.test(String(id || ''));
const tmdbId = (id) => String(id).replace(/^tv/, '');
// talk shows, telejornais e novelas ficam fora do catálogo
const TV_SKIP = [10767, 10763, 10766];
const TV_STATUS = { 'Returning Series': 'Em exibição', Ended: 'Finalizada', Canceled: 'Cancelada', 'In Production': 'Em produção', Planned: 'Anunciada', Pilot: 'Piloto' };

// filtros que aparecem na tela inicial
export const FILTERS = [
  ['all', 'Todos'], [28, 'Ação'], [35, 'Comédia'], [18, 'Drama'], [53, 'Suspense'], [27, 'Terror'],
  [878, 'Ficção científica'], [10749, 'Romance'], [16, 'Animação'], [80, 'Crime'], [9648, 'Mistério'],
];

export const img = (path, size = 'w780') => (path ? `${IMG}${size}${path}` : null);

const memo = new Map();
async function get(path, params = {}, { cache = true } = {}) {
  const qs = new URLSearchParams({ api_key: CONFIG.tmdbKey, language: 'pt-BR', ...params });
  const url = `${API}${path}?${qs}`;
  if (cache && memo.has(url)) return memo.get(url);
  const p = (async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 9000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error('TMDB ' + res.status);
      return await res.json();
    } finally { clearTimeout(t); }
  })();
  if (cache) {
    memo.set(url, p);
    p.catch(() => memo.delete(url));
  }
  return p;
}

/** Formato único de filme usado no app inteiro (e salvo no Firestore) */
export function normalize(m) {
  if (!m) return null;
  const ids = m.genre_ids || (m.genres || []).map((g) => g.id);
  return {
    id: String(m.id),
    title: m.title || m.name || '',
    original: m.original_title && m.original_title !== m.title ? m.original_title : null,
    year: m.release_date ? +m.release_date.slice(0, 4) : null,
    overview: m.overview || '',
    poster: m.poster_path || null,
    backdrop: m.backdrop_path || null,
    vote: m.vote_average ? Math.round(m.vote_average * 10) / 10 : null,
    votes: m.vote_count || 0,
    genreIds: ids,
    genres: ids.map((id) => GENRES[id]).filter(Boolean),
    runtime: m.runtime || null,
    popularity: m.popularity || 0,
  };
}

/** Formato de série: mesmo jeito de um filme (title, year…), com id "tv123" e kind 'tv' */
export function normalizeTV(m) {
  if (!m) return null;
  const ids = m.genre_ids || (m.genres || []).map((g) => g.id);
  return {
    id: 'tv' + m.id,
    kind: 'tv',
    title: m.name || m.title || '',
    original: m.original_name && m.original_name !== m.name ? m.original_name : null,
    year: m.first_air_date ? +m.first_air_date.slice(0, 4) : null,
    overview: m.overview || '',
    poster: m.poster_path || null,
    backdrop: m.backdrop_path || null,
    vote: m.vote_average ? Math.round(m.vote_average * 10) / 10 : null,
    votes: m.vote_count || 0,
    genreIds: ids,
    genres: ids.map((id) => GENRES_TV[id]).filter(Boolean),
    runtime: (m.episode_run_time && m.episode_run_time[0]) || null,
    popularity: m.popularity || 0,
  };
}

/** Versão enxuta para salvar no banco (sem sinopse longa) */
export function snapshot(mv) {
  const { id, title, original, year, poster, backdrop, vote, genreIds, genres, runtime, director, directorId } = mv;
  return {
    id, title, original: original || null, year: year || null, poster: poster || null, backdrop: backdrop || null,
    vote: vote || null, genreIds: genreIds || [], genres: genres || [], runtime: runtime || null,
    director: director || null, directorId: directorId || null,
    ...(mv.kind === 'tv' ? { kind: 'tv', nSeasons: mv.nSeasons || null, nEpisodes: mv.nEpisodes || null } : {}),
  };
}

/* ---------- feed aleatório ---------- */
export class RandomFeed {
  constructor(genre = 'all', exclude = new Set(), kind = 'movie') {
    this.genre = genre;
    this.exclude = exclude;
    this.kind = kind;
    this.path = kind === 'tv' ? '/discover/tv' : '/discover/movie';
    this.norm = kind === 'tv' ? normalizeTV : normalize;
    this.seen = new Set();
    this.pagesLeft = null;
    this.mode = Math.random() < 0.5 ? 'popular' : 'acclaimed';
  }
  params(page) {
    const tv = this.kind === 'tv';
    const p = {
      page, include_adult: 'false',
      'vote_count.gte': this.mode === 'popular' ? (tv ? 150 : 400) : (tv ? 500 : 1200),
      sort_by: this.mode === 'popular' ? 'popularity.desc' : 'vote_average.desc',
    };
    if (tv) p.without_genres = TV_SKIP.join(','); else p.region = 'BR';
    if (this.genre !== 'all') p.with_genres = this.genre;
    return p;
  }
  async next(count = 16) {
    const out = [];
    let guard = 0;
    while (out.length < count && guard++ < 5) {
      if (this.pagesLeft === null) {
        // 1ª página aleatória entre as primeiras 30 só para descobrir o total
        const first = await get(this.path, this.params(1 + Math.floor(Math.random() * (this.kind === 'tv' ? 8 : 30))));
        const total = Math.min(first.total_pages || 1, 400);
        this.pagesLeft = shuffle(Array.from({ length: total }, (_, i) => i + 1));
        this.take(first.results, out);
        continue;
      }
      if (!this.pagesLeft.length) {
        // acabou esse modo: troca de ordenação e recomeça
        this.mode = this.mode === 'popular' ? 'acclaimed' : 'popular';
        this.pagesLeft = null;
        continue;
      }
      const data = await get(this.path, this.params(this.pagesLeft.pop()));
      this.take(data.results, out);
    }
    return shuffle(out).slice(0, count + 4);
  }
  take(results, out) {
    (results || []).forEach((r) => {
      const id = (this.kind === 'tv' ? 'tv' : '') + r.id;
      if (!r.poster_path || this.seen.has(id) || this.exclude.has(id)) return;
      this.seen.add(id);
      out.push(this.norm(r));
    });
  }
}

export async function search(q, kind = 'movie') {
  const tv = kind === 'tv';
  const data = await get(tv ? '/search/tv' : '/search/movie', { query: q, include_adult: 'false' });
  return (data.results || []).filter((r) => r.poster_path).sort((a, b) => b.popularity - a.popularity).map(tv ? normalizeTV : normalize);
}

/** Detalhes completos: elenco, direção, palavras-chave, recomendações, onde assistir, trailer */
export async function details(id) {
  if (isTV(id)) return tvDetails(id);
  const d = await get(`/movie/${id}`, { append_to_response: 'credits,keywords,recommendations,similar,watch/providers,external_ids,videos' });
  const mv = normalize(d);
  const crew = (d.credits && d.credits.crew) || [];
  const dir = crew.find((c) => c.job === 'Director');
  mv.director = dir ? dir.name : null;
  mv.directorId = dir ? dir.id : null;
  mv.cast = ((d.credits && d.credits.cast) || []).slice(0, 6).map((c) => c.name);
  mv.castPeople = ((d.credits && d.credits.cast) || []).slice(0, 6).map((c) => ({ id: c.id, name: c.name }));
  mv.keywords = ((d.keywords && d.keywords.keywords) || []).map((k) => k.name);
  mv.keywordIds = ((d.keywords && d.keywords.keywords) || []).map((k) => k.id);
  mv.tagline = d.tagline || '';
  mv.imdbId = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || null;
  const br = (d['watch/providers'] && d['watch/providers'].results && d['watch/providers'].results.BR) || null;
  mv.providers = br ? {
    link: br.link || null,
    flatrate: (br.flatrate || []).map(prov),
    rent: (br.rent || []).map(prov),
    buy: (br.buy || []).map(prov),
  } : null;
  const vids = ((d.videos && d.videos.results) || []).filter((v) => v.site === 'YouTube');
  const trailer = vids.find((v) => v.type === 'Trailer') || vids[0];
  mv.trailer = trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null;
  mv.recommendations = ((d.recommendations && d.recommendations.results) || []).map(normalize);
  mv.similar = ((d.similar && d.similar.results) || []).map(normalize);
  mv.full = true;
  return mv;
}

/** Detalhes de uma série: temporadas, criação, elenco, onde assistir, trailer */
async function tvDetails(id) {
  const d = await get(`/tv/${tmdbId(id)}`, {
    append_to_response: 'aggregate_credits,keywords,recommendations,similar,watch/providers,external_ids,videos',
    include_video_language: 'pt,en,null',
  });
  const mv = normalizeTV(d);
  const by = d.created_by || [];
  mv.director = by.length ? by.map((c) => c.name).join(', ') : null;
  mv.directorId = by.length ? by[0].id : null;
  mv.creators = by.map((c) => ({ id: c.id, name: c.name }));
  const cast = ((d.aggregate_credits && d.aggregate_credits.cast) || []).slice(0, 6);
  mv.cast = cast.map((c) => c.name);
  mv.castPeople = cast.map((c) => ({ id: c.id, name: c.name }));
  mv.keywords = ((d.keywords && d.keywords.results) || []).map((k) => k.name);
  mv.keywordIds = ((d.keywords && d.keywords.results) || []).map((k) => k.id);
  mv.tagline = d.tagline || '';
  mv.imdbId = (d.external_ids && d.external_ids.imdb_id) || null;
  mv.status = TV_STATUS[d.status] || d.status || '';
  mv.lastYear = d.last_air_date ? +d.last_air_date.slice(0, 4) : null;
  mv.nSeasons = d.number_of_seasons || null;
  mv.nEpisodes = d.number_of_episodes || null;
  mv.networks = (d.networks || []).map((n) => n.name);
  if (!mv.runtime && d.last_episode_to_air && d.last_episode_to_air.runtime) mv.runtime = d.last_episode_to_air.runtime;
  mv.seasons = (d.seasons || []).filter((x) => x.episode_count > 0).map((x) => ({
    n: x.season_number, name: x.name || `Temporada ${x.season_number}`, count: x.episode_count,
    year: x.air_date ? +x.air_date.slice(0, 4) : null, poster: x.poster_path || null,
  })).sort((a, b) => (a.n === 0) - (b.n === 0) || a.n - b.n); // especiais (temporada 0) por último
  const nx = d.next_episode_to_air;
  mv.nextEp = nx ? { s: nx.season_number, e: nx.episode_number, air: nx.air_date } : null;
  const br = (d['watch/providers'] && d['watch/providers'].results && d['watch/providers'].results.BR) || null;
  mv.providers = br ? { link: br.link || null, flatrate: (br.flatrate || []).map(prov), rent: (br.rent || []).map(prov), buy: (br.buy || []).map(prov) } : null;
  const vids = ((d.videos && d.videos.results) || []).filter((v) => v.site === 'YouTube');
  const trailer = vids.find((v) => v.type === 'Trailer' && v.iso_639_1 === 'pt') || vids.find((v) => v.type === 'Trailer') || vids[0];
  mv.trailer = trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null;
  mv.recommendations = ((d.recommendations && d.recommendations.results) || []).map(normalizeTV);
  mv.similar = ((d.similar && d.similar.results) || []).map(normalizeTV);
  mv.full = true;
  return mv;
}

/** Episódios de uma temporada */
export async function season(id, n) {
  const d = await get(`/tv/${tmdbId(id)}/season/${n}`);
  return (d.episodes || []).map((e) => ({
    n: e.episode_number, name: e.name || `Episódio ${e.episode_number}`, overview: e.overview || '',
    still: e.still_path || null, air: e.air_date || null, runtime: e.runtime || null, vote: e.vote_average || null,
  }));
}
const prov = (p) => ({ name: p.provider_name, logo: img(p.logo_path, 'w92') });

/** Filmografia de uma pessoa: como diretor(a) (role 'director') ou no elenco (role 'cast') */
export async function person(id, role = 'cast', kind = 'movie') {
  const tv = kind === 'tv';
  const d = await get(`/person/${id}`, { append_to_response: tv ? 'tv_credits' : 'movie_credits' });
  const cr = (tv ? d.tv_credits : d.movie_credits) || {};
  const crewJob = tv ? ['Creator'] : ['Director'];
  let raw = role === 'director' ? (cr.crew || []).filter((c) => crewJob.includes(c.job)) : (cr.cast || []);
  if (tv) raw = raw.filter((m) => !(m.genre_ids || []).some((g) => TV_SKIP.includes(g)));
  const seen = new Set();
  const movies = raw
    .filter((m) => !seen.has(m.id) && seen.add(m.id) && (tv ? m.first_air_date : m.release_date))
    .map((m) => ({ ...(tv ? normalizeTV(m) : normalize(m)), character: role === 'cast' ? m.character || '' : '' }))
    .sort((a, b) => (b.year || 0) - (a.year || 0) || b.popularity - a.popularity);
  return { id: String(d.id), name: d.name || '', photo: img(d.profile_path, 'w185'), movies };
}

export async function discover(params, kind = 'movie') {
  if (kind === 'tv') {
    const data = await get('/discover/tv', { include_adult: 'false', without_genres: TV_SKIP.join(','), ...params });
    return (data.results || []).map(normalizeTV);
  }
  const data = await get('/discover/movie', { include_adult: 'false', ...params });
  return (data.results || []).map(normalize);
}

/* ---------- quantas temporadas (para o catálogo) — guardado no aparelho por 7 dias ---------- */
const NS_KEY = 'fpa_tv_nseasons';
let nsCache = null;
const nsLoad = () => { if (!nsCache) { try { nsCache = JSON.parse(localStorage.getItem(NS_KEY) || '{}'); } catch { nsCache = {}; } } return nsCache; };
/** número de temporadas já conhecido (ou null) */
export function seasonsKnown(id) {
  const c = nsLoad()[tmdbId(id)];
  return c && Date.now() - c[1] < 7 * 86400e3 ? c[0] : null;
}
export async function seasonsCount(id) {
  const k = seasonsKnown(id);
  if (k != null) return k;
  const d = await get(`/tv/${tmdbId(id)}`);
  const n = d.number_of_seasons || 0;
  const c = nsLoad();
  c[tmdbId(id)] = [n, Date.now()];
  const keys = Object.keys(c);
  if (keys.length > 800) keys.sort((a, b) => c[a][1] - c[b][1]).slice(0, keys.length - 800).forEach((x) => delete c[x]);
  clearTimeout(nsLoad.t);
  nsLoad.t = setTimeout(() => { try { localStorage.setItem(NS_KEY, JSON.stringify(c)); } catch { /* ok */ } }, 400);
  return n;
}

export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
