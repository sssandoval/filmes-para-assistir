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

/** Versão enxuta para salvar no banco (sem sinopse longa) */
export function snapshot(mv) {
  const { id, title, original, year, poster, backdrop, vote, genreIds, genres, runtime, director, directorId } = mv;
  return {
    id, title, original: original || null, year: year || null, poster: poster || null, backdrop: backdrop || null,
    vote: vote || null, genreIds: genreIds || [], genres: genres || [], runtime: runtime || null,
    director: director || null, directorId: directorId || null,
  };
}

/* ---------- feed aleatório ---------- */
export class RandomFeed {
  constructor(genre = 'all', exclude = new Set()) {
    this.genre = genre;
    this.exclude = exclude;
    this.seen = new Set();
    this.pagesLeft = null;
    this.mode = Math.random() < 0.5 ? 'popular' : 'acclaimed';
  }
  params(page) {
    const p = {
      page, region: 'BR', include_adult: 'false', 'vote_count.gte': this.mode === 'popular' ? 400 : 1200,
      sort_by: this.mode === 'popular' ? 'popularity.desc' : 'vote_average.desc',
    };
    if (this.genre !== 'all') p.with_genres = this.genre;
    return p;
  }
  async next(count = 16) {
    const out = [];
    let guard = 0;
    while (out.length < count && guard++ < 5) {
      if (this.pagesLeft === null) {
        // 1ª página aleatória entre as primeiras 30 só para descobrir o total
        const first = await get('/discover/movie', this.params(1 + Math.floor(Math.random() * 30)));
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
      const data = await get('/discover/movie', this.params(this.pagesLeft.pop()));
      this.take(data.results, out);
    }
    return shuffle(out).slice(0, count + 4);
  }
  take(results, out) {
    (results || []).forEach((r) => {
      const id = String(r.id);
      if (!r.poster_path || this.seen.has(id) || this.exclude.has(id)) return;
      this.seen.add(id);
      out.push(normalize(r));
    });
  }
}

export async function search(q) {
  const data = await get('/search/movie', { query: q, include_adult: 'false' });
  return (data.results || []).filter((r) => r.poster_path).sort((a, b) => b.popularity - a.popularity).map(normalize);
}

/** Detalhes completos: elenco, direção, palavras-chave, recomendações, onde assistir, trailer */
export async function details(id) {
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
  return mv;
}
const prov = (p) => ({ name: p.provider_name, logo: img(p.logo_path, 'w92') });

/** Filmografia de uma pessoa: como diretor(a) (role 'director') ou no elenco (role 'cast') */
export async function person(id, role = 'cast') {
  const d = await get(`/person/${id}`, { append_to_response: 'movie_credits' });
  const cr = d.movie_credits || {};
  const raw = role === 'director' ? (cr.crew || []).filter((c) => c.job === 'Director') : (cr.cast || []);
  const seen = new Set();
  const movies = raw
    .filter((m) => !seen.has(m.id) && seen.add(m.id) && m.release_date)
    .map((m) => ({ ...normalize(m), character: role === 'cast' ? m.character || '' : '' }))
    .sort((a, b) => (b.year || 0) - (a.year || 0) || b.popularity - a.popularity);
  return { id: String(d.id), name: d.name || '', photo: img(d.profile_path, 'w185'), movies };
}

export async function discover(params) {
  const data = await get('/discover/movie', { include_adult: 'false', ...params });
  return (data.results || []).map(normalize);
}

export function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
