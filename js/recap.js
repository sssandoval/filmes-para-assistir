// Recap — estatísticas e slides no estilo "Wrapped"
import { GENRES, GENRES_TV, img } from './tmdb.js';

const DAY = 86400000;
export const PERIODS = { week: { label: '7 dias', ms: 7 * DAY }, month: { label: '30 dias', ms: 30 * DAY }, all: { label: 'Tudo', ms: Infinity } };
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtH = (min) => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h}h${m ? ' ' + String(m).padStart(2, '0') + 'min' : ''}` : `${m}min`; };
const BADGES = {
  28: 'Lenda da adrenalina', 12: 'Explorador de mundos', 16: 'Coração animado', 35: 'Mestre das risadas', 80: 'Detetive de sofá',
  99: 'Curioso profissional', 18: 'Alma dramática', 10751: 'Sessão em família', 14: 'Mago das fantasias', 36: 'Viajante do tempo',
  27: 'Sobrevivente do terror', 10402: 'Ouvido absoluto', 9648: 'Caçador de mistérios', 10749: 'Romântico incurável',
  878: 'Viajante do multiverso', 53: 'Mestre do suspense', 10752: 'Estrategista', 37: 'Cowboy da madrugada',
};

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** Períodos de calendário: 'm-2026-10' (mês) e 'y-2026' (ano) */
export function periodInfo(period) {
  if (PERIODS[period]) return { key: period, type: 'rolling', label: PERIODS[period].label, ms: PERIODS[period].ms };
  let m = /^m-(\d{4})-(\d{1,2})$/.exec(period);
  if (m) {
    const y = +m[1], mo = +m[2];
    return { key: period, type: 'month', year: y, month: mo, label: `${cap(MONTHS[mo])} ${y}`, short: MONTHS[mo],
      from: new Date(y, mo, 1).getTime(), to: new Date(y, mo + 1, 1).getTime() };
  }
  m = /^y-(\d{4})$/.exec(period);
  if (m) {
    const y = +m[1];
    return { key: period, type: 'year', year: y, label: `Wrapped ${y}`, short: String(y),
      from: new Date(y, 0, 1).getTime(), to: new Date(y + 1, 0, 1).getTime() };
  }
  return periodInfo('week');
}

/** Meses fechados e anos com filmes, do mais recente ao mais antigo (para o arquivo) */
export function archive(entries, now = new Date()) {
  const curM = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const months = new Map(), years = new Map();
  entries.forEach((e) => {
    const d = new Date(e.watchedAt);
    const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    if (start < curM) months.set(`m-${d.getFullYear()}-${d.getMonth()}`, (months.get(`m-${d.getFullYear()}-${d.getMonth()}`) || 0) + 1);
    // o Wrapped do ano fica pronto em dezembro (e para sempre nos anos anteriores)
    if (d.getFullYear() < now.getFullYear() || now.getMonth() === 11) years.set(`y-${d.getFullYear()}`, (years.get(`y-${d.getFullYear()}`) || 0) + 1);
  });
  const sortKey = (k) => periodInfo(k).from;
  return {
    months: [...months.entries()].sort((a, b) => sortKey(b[0]) - sortKey(a[0])).map(([key, n]) => ({ key, n, ...periodInfo(key) })),
    years: [...years.entries()].sort((a, b) => sortKey(b[0]) - sortKey(a[0])).map(([key, n]) => ({ key, n, ...periodInfo(key) })),
  };
}

/** entries: [{ movie, watchedAt }] */
export function computeStats(entries, period = 'week', cmp = null) {
  const now = Date.now();
  const PI = periodInfo(period);
  const inP = PI.type === 'rolling' ? (e) => now - e.watchedAt <= PI.ms : (e) => e.watchedAt >= PI.from && e.watchedAt < PI.to;
  const list = entries.filter(inP).sort((a, b) => b.watchedAt - a.watchedAt);
  const movies = list.map((e) => e.movie);
  const total = movies.length;
  const minutes = movies.reduce((s, m) => s + (m.runtime || 110), 0);

  const count = (arr) => arr.reduce((acc, k) => { if (k != null) acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  const rank = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]);

  const genres = rank(count(movies.flatMap((m) => m.genreIds || [])));
  const topGenre = genres[0] ? +genres[0][0] : null;
  const genrePct = topGenre ? Math.round((genres[0][1] / total) * 100) : 0;

  const decades = rank(count(movies.map((m) => (m.year ? Math.floor(m.year / 10) * 10 : null))));
  const directors = rank(count(movies.map((m) => m.director)));
  const days = rank(count(list.map((e) => new Date(e.watchedAt).getDay())));
  const hours = list.map((e) => new Date(e.watchedAt).getHours());
  const slot = rank(count(hours.map((h) => (h < 6 ? 'madrugada' : h < 12 ? 'manhã' : h < 18 ? 'tarde' : 'noite'))));
  const withRt = movies.filter((m) => m.runtime);
  const longest = withRt.slice().sort((a, b) => b.runtime - a.runtime)[0] || null;
  const shortest = withRt.slice().sort((a, b) => a.runtime - b.runtime)[0] || null;
  const voted = movies.filter((m) => m.vote);
  const avgVote = voted.length ? voted.reduce((s, m) => s + m.vote, 0) / voted.length : null;
  const best = voted.slice().sort((a, b) => b.vote - a.vote)[0] || null;

  // estrelas dadas (1 a 5) no período
  const rated = list.filter((e) => e.rating);
  const avgStars = rated.length ? rated.reduce((s, e) => s + e.rating, 0) / rated.length : null;
  const topStar = rated.slice().sort((a, b) => b.rating - a.rating || b.watchedAt - a.watchedAt)[0] || null;

  let couple = null;
  if (cmp) {
    const mine = cmp.mine.filter(inP), theirs = cmp.theirs.filter(inP);
    const ids = new Set(mine.map((e) => e.movie.id));
    const theirMap = new Map(theirs.map((e) => [e.movie.id, e]));
    // filmes que os dois avaliaram: nota média do casal, melhor filme e maior discordância
    const pairs = mine.filter((e) => e.rating && theirMap.get(e.movie.id) && theirMap.get(e.movie.id).rating)
      .map((e) => ({ movie: e.movie, a: e.rating, b: theirMap.get(e.movie.id).rating, ra: e.review, rb: theirMap.get(e.movie.id).review }));
    const together = mine.filter((e) => e.together);
    couple = {
      myTotal: mine.length, theirTotal: theirs.length,
      common: theirs.filter((e) => ids.has(e.movie.id)).map((e) => e.movie),
      together: together.map((e) => e.movie),
      togetherMinutes: together.reduce((s, e) => s + (e.movie.runtime || 110), 0),
      pairs,
      coupleAvg: pairs.length ? pairs.reduce((s, p) => s + p.a + p.b, 0) / (pairs.length * 2) : null,
      bestPair: pairs.slice().sort((x, y) => (y.a + y.b) - (x.a + x.b))[0] || null,
      disagree: pairs.filter((p) => Math.abs(p.a - p.b) >= 2).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b))[0] || null,
      agree: pairs.filter((p) => p.a === p.b).length,
    };
  }

  return {
    avgStars, topStar, rated: rated.length,
    period, periodLabel: PI.label, periodType: PI.type, periodShort: PI.short || PI.label.toLowerCase(), total, minutes, movies, list,
    byMonth: PI.type === 'year' ? MONTHS.map((_, i) => list.filter((e) => new Date(e.watchedAt).getMonth() === i).length) : null,
    genres, topGenre, genrePct, badge: topGenre ? BADGES[topGenre] || 'Cinéfilo de carteirinha' : null,
    decades, topDecade: decades[0] ? +decades[0][0] : null,
    directors, topDirector: directors[0] && directors[0][0] !== 'null' ? { name: directors[0][0], n: directors[0][1] } : null,
    topDay: days[0] ? +days[0][0] : null, topSlot: slot[0] ? slot[0][0] : null,
    longest, shortest, avgVote, best, couple,
  };
}

/* -------------------------------------------------------------------------
   SÉRIES — o recap vem do histórico de episódios (tvLog) + séries terminadas
   src: { log: [{ show, season, episode, runtime, at }], watched: [{ movie, watchedAt, rating, review, together }] }
   ------------------------------------------------------------------------- */
const BADGES_TV = {
  10759: 'Lenda da adrenalina', 16: 'Coração animado', 35: 'Mestre das risadas', 80: 'Detetive de sofá', 99: 'Curioso profissional',
  18: 'Alma dramática', 10751: 'Sessão em família', 10762: 'Criança por dentro', 9648: 'Caçador de mistérios', 10764: 'Viciado em reality',
  10765: 'Viajante do multiverso', 10768: 'Estrategista', 37: 'Cowboy da madrugada',
};
const EP_MIN = 45; // duração de episódio quando o TMDB não informa
export function computeTVStats(src, period = 'week', cmp = null) {
  const now = Date.now();
  const PI = periodInfo(period);
  const inT = PI.type === 'rolling' ? (t) => now - t <= PI.ms : (t) => t >= PI.from && t < PI.to;
  const logs = (src.log || []).filter((x) => inT(x.at)).sort((a, b) => b.at - a.at);
  const fin = (src.watched || []).filter((e) => e.movie && e.watchedAt && inT(e.watchedAt)).sort((a, b) => b.watchedAt - a.watchedAt);
  const epMin = (x) => +x.runtime || (x.show && x.show.runtime) || EP_MIN;

  const shows = new Map();
  logs.forEach((x) => {
    const c = shows.get(x.show.id) || { movie: x.show, eps: 0, minutes: 0, last: 0 };
    c.eps++; c.minutes += epMin(x); c.last = Math.max(c.last, x.at);
    shows.set(x.show.id, c);
  });
  fin.forEach((e) => { if (!shows.has(e.movie.id)) shows.set(e.movie.id, { movie: e.movie, eps: 0, minutes: 0, last: e.watchedAt }); else shows.get(e.movie.id).movie = { ...shows.get(e.movie.id).movie, ...e.movie }; });
  const ranked = [...shows.values()].sort((a, b) => b.eps - a.eps || b.last - a.last);
  const movies = ranked.map((c) => c.movie);
  const total = movies.length, episodes = logs.length;
  const minutes = Math.round(logs.reduce((sum, x) => sum + epMin(x), 0));

  const count = (arr) => arr.reduce((acc, k) => { if (k != null && k !== '') acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  const rank = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]);
  const genres = rank(count(movies.flatMap((m) => m.genreIds || [])));
  const topGenre = genres[0] ? +genres[0][0] : null;
  const genrePct = topGenre ? Math.round((genres[0][1] / Math.max(1, total)) * 100) : 0;
  const decades = rank(count(movies.map((m) => (m.year ? Math.floor(m.year / 10) * 10 : null))));
  const creators = rank(count(movies.flatMap((m) => String(m.director || '').split(',').map((x) => x.trim()))));
  const times = logs.length ? logs.map((x) => x.at) : fin.map((e) => e.watchedAt);
  const days = rank(count(times.map((t) => new Date(t).getDay())));
  const slot = rank(count(times.map((t) => { const h = new Date(t).getHours(); return h < 6 ? 'madrugada' : h < 12 ? 'manhã' : h < 18 ? 'tarde' : 'noite'; })));

  // maratona: mais episódios da mesma série num dia
  const binges = new Map();
  logs.forEach((x) => {
    const d = new Date(x.at); const k = `${x.show.id}|${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const c = binges.get(k) || { movie: x.show, n: 0, at: x.at, eps: [] };
    c.n++; c.eps.push(x); binges.set(k, c);
  });
  const binge = [...binges.values()].sort((a, b) => b.n - a.n || b.at - a.at)[0] || null;

  const voted = movies.filter((m) => m.vote);
  const avgVote = voted.length ? voted.reduce((sum, m) => sum + m.vote, 0) / voted.length : null;
  const best = voted.slice().sort((a, b) => b.vote - a.vote)[0] || null;
  const rated = fin.filter((e) => e.rating);
  const avgStars = rated.length ? rated.reduce((sum, e) => sum + e.rating, 0) / rated.length : null;
  const topStar = rated.slice().sort((a, b) => b.rating - a.rating || b.watchedAt - a.watchedAt)[0] || null;

  let couple = null;
  if (cmp) {
    const lm = (cmp.mine.log || []).filter((x) => inT(x.at)), lt = (cmp.theirs.log || []).filter((x) => inT(x.at));
    const fm = (cmp.mine.watched || []).filter((e) => e.movie && e.watchedAt && inT(e.watchedAt));
    const ft = (cmp.theirs.watched || []).filter((e) => e.movie && e.watchedAt && inT(e.watchedAt));
    const act = (l, f) => { const m = new Map(); l.forEach((x) => m.set(x.show.id, x.show)); f.forEach((e) => m.set(e.movie.id, e.movie)); return m; };
    const am = act(lm, fm), at = act(lt, ft);
    const theirMap = new Map(ft.map((e) => [e.movie.id, e]));
    const pairs = fm.filter((e) => e.rating && theirMap.get(e.movie.id) && theirMap.get(e.movie.id).rating)
      .map((e) => ({ movie: e.movie, a: e.rating, b: theirMap.get(e.movie.id).rating, ra: e.review, rb: theirMap.get(e.movie.id).review }));
    const together = fm.filter((e) => e.together);
    couple = {
      myTotal: lm.length, theirTotal: lt.length, unit: 'episódios',
      myShows: am.size, theirShows: at.size,
      common: [...am.keys()].filter((id) => at.has(id)).map((id) => am.get(id)),
      together: together.map((e) => e.movie),
      togetherMinutes: together.reduce((sum, e) => sum + ((e.movie.nEpisodes || 10) * (e.movie.runtime || EP_MIN)), 0),
      pairs,
      coupleAvg: pairs.length ? pairs.reduce((sum, x) => sum + x.a + x.b, 0) / (pairs.length * 2) : null,
      bestPair: pairs.slice().sort((x, y) => (y.a + y.b) - (x.a + x.b))[0] || null,
      disagree: pairs.filter((x) => Math.abs(x.a - x.b) >= 2).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b))[0] || null,
      agree: pairs.filter((x) => x.a === x.b).length,
    };
  }

  return {
    kind: 'tv',
    avgStars, topStar, rated: rated.length,
    period, periodLabel: PI.label, periodType: PI.type, periodShort: PI.short || PI.label.toLowerCase(),
    total, episodes, minutes, movies, logs, finished: fin.map((e) => e.movie),
    topShows: ranked.filter((c) => c.eps).slice(0, 5),
    byMonth: PI.type === 'year' ? MONTHS.map((_, i) => logs.filter((x) => new Date(x.at).getMonth() === i).length) : null,
    genres, topGenre, genrePct, badge: topGenre ? BADGES_TV[topGenre] || 'Maratonista de carteirinha' : null,
    decades, topDecade: decades[0] ? +decades[0][0] : null,
    topCreator: creators[0] ? { name: creators[0][0], n: creators[0][1] } : null,
    topDay: days[0] ? +days[0][0] : null, topSlot: slot[0] ? slot[0][0] : null,
    binge, avgVote, best, couple,
  };
}

/* -------------------------------------------------------------------------
   Curiosidades do tempo de tela: [minutos por unidade, singular, plural]
   A cada recap são sorteadas 3, só entre as que dão um número que faça sentido.
   ------------------------------------------------------------------------- */
const CURIOSITIES = [
  [60, 'ponte aérea Rio–SP', 'pontes aéreas Rio–SP'],
  [105, 'jogo de futebol com intervalo', 'jogos de futebol com intervalo'],
  [3.5, 'música seguida', 'músicas seguidas'],
  [45, 'episódio de série', 'episódios de série'],
  [50, 'capítulo de novela', 'capítulos de novela'],
  [3, 'pacote de pipoca de micro-ondas', 'pacotes de pipoca de micro-ondas'],
  [3, 'miojo preparado', 'miojos preparados'],
  [92, 'volta da Estação Espacial ao redor da Terra', 'voltas da Estação Espacial ao redor da Terra'],
  [126, 'maratona olímpica (no ritmo do campeão)', 'maratonas olímpicas (no ritmo do campeão)'],
  [480, 'noite de sono de 8 horas', 'noites de sono de 8 horas'],
  [360, 'viagem de carro de São Paulo ao Rio', 'viagens de carro de São Paulo ao Rio'],
  [600, 'voo de São Paulo a Lisboa', 'voos de São Paulo a Lisboa'],
  [780, 'voo de São Paulo a Tóquio (só a 1ª perna)', 'voos de São Paulo a Tóquio (só a 1ª perna)'],
  [686, 'maratona de O Senhor dos Anéis (versão estendida)', 'maratonas de O Senhor dos Anéis (versão estendida)'],
  [194, 'sessão de Titanic', 'sessões de Titanic'],
  [47, 'audição completa de Abbey Road', 'audições completas de Abbey Road'],
  [6, 'vez Bohemian Rhapsody no repeat', 'vezes Bohemian Rhapsody no repeat'],
  [90, 'corrida de Fórmula 1', 'corridas de Fórmula 1'],
  [135, 'jogo da NBA', 'jogos da NBA'],
  [120, 'show de 2 horas', 'shows de 2 horas'],
  [70, 'desfile de escola de samba', 'desfiles de escola de samba'],
  [50, 'aula de faculdade', 'aulas de faculdade'],
  [10, 'banho demorado', 'banhos demorados'],
  [360, 'livro de 300 páginas lido', 'livros de 300 páginas lidos'],
  [60, 'caminhada de 5 km', 'caminhadas de 5 km'],
  [10, 'partida de xadrez rápido', 'partidas de xadrez rápido'],
  [25, 'pomodoro de foco', 'pomodoros de foco'],
  [22, 'episódio de Friends', 'episódios de Friends'],
  [5200, 'maratona completa de Friends', 'maratonas completas de Friends'],
  [4560, 'viagem da Apollo 11 até a Lua', 'viagens da Apollo 11 até a Lua'],
  [1440, 'dia inteiro sem dormir', 'dias inteiros sem dormir'],
  [30, 'pizza assada no forno', 'pizzas assadas no forno'],
  [15, 'café coado com calma', 'cafés coados com calma'],
  [165, 'final de Wimbledon', 'finais de Wimbledon'],
  [8, 'volta de montanha-russa (com fila curta)', 'voltas de montanha-russa (com fila curta)'],
  [480, 'viagem de ônibus de São Paulo a BH', 'viagens de ônibus de São Paulo a BH'],
  [40, 'partida de videogame', 'partidas de videogame'],
  [2, 'vídeo curto no celular', 'vídeos curtos no celular'],
  [240, 'churrasco de domingo', 'churrascos de domingo'],
  [100, 'jogo de vôlei de cinco sets', 'jogos de vôlei de cinco sets'],
];
function pickCuriosities(minutes, n) {
  const ok = CURIOSITIES
    .map(([per, one, many]) => { const q = Math.round(minutes / per); return [q, q === 1 ? one : many]; })
    .filter(([q]) => q >= 1 && q <= 99999);
  for (let i = ok.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ok[i], ok[j]] = [ok[j], ok[i]]; }
  return ok.slice(0, n);
}

function subtitle(s, couple) {
  const w = s.kind === 'tv' ? 'séries' : 'filmes';
  if (s.periodType === 'month') return couple ? `o ${s.periodShort} de vocês em ${w}.` : `seu ${s.periodShort} em ${w}.`;
  if (s.periodType === 'year') return couple ? `o ${s.periodShort} de vocês em ${w}.` : `seu ${s.periodShort} em ${w}.`;
  return couple ? `a temporada de vocês em ${w}.` : `sua temporada em ${w}.`;
}
const genreName = (s, id) => (s.kind === 'tv' ? GENRES_TV : GENRES)[id] || (s.kind === 'tv' ? 'Séries' : 'Cinema');

function personality(avg) {
  if (avg == null) return null;
  if (avg >= 7.9) return ['Crítico exigente', 'Você só dá play no que a crítica aplaude.'];
  if (avg >= 7.2) return ['Faro apurado', 'Seu gosto anda junto com o que é bem avaliado.'];
  if (avg >= 6.5) return ['Eclético', 'Clássico, pipoca, aposta — você topa de tudo.'];
  return ['Caçador de joias', 'Você não liga para a nota. E tudo bem.'];
}

const shapes = (kind) => ({
  circles: '<i class="sh sh--c1"></i><i class="sh sh--c2"></i><i class="sh sh--c3"></i>',
  stripes: '<i class="sh sh--stripes"></i>',
  blob: '<i class="sh sh--blob"></i><i class="sh sh--c3"></i>',
  rings: '<i class="sh sh--ring"></i><i class="sh sh--ring sh--ring2"></i>',
  grid: '<i class="sh sh--dots"></i>',
})[kind] || '';

const poster = (m, cls = '') => m && m.poster ? `<img class="w-poster ${cls}" src="${img(m.poster, 'w342')}" alt="${esc(m.title)}" loading="lazy">` : '';

const stars = (n) => `<span class="w-stars">${'★'.repeat(n)}<span class="w-off">${'★'.repeat(5 - n)}</span></span>`;

/** conquistas (de todos os tempos) — igual para filmes e séries */
function achSlide(opts) {
  if (!opts.achievements || !opts.achievements.length) return null;
  const list = opts.achievements.filter((a) => opts.who === 'couple' ? a.scope === 'couple' : true);
  const won = list.filter((a) => a.unlocked);
  // progresso de cada etapa conta a partir da etapa anterior (ex.: de 10 até 30)
  const ratio = (a) => (a.progress[0] - (a.from || 0)) / Math.max(1, a.progress[1] - (a.from || 0));
  const next = list.filter((a) => !a.unlocked).sort((a, b) => ratio(b) - ratio(a));
  const shownWon = won.slice(-3);
  return {
    theme: 't-ink', html: `${shapes('grid')}
      <p class="w-kicker" data-anim>Conquistas · ${won.length} desbloqueada${won.length === 1 ? '' : 's'}</p>
      <ul class="w-ach" data-anim>
        ${shownWon.map((a) => `<li class="is-won"><b>${esc(a.title)}</b><span>${esc(a.desc)}</span></li>`).join('')}
        ${next.slice(0, 6 - shownWon.length).map((a) => `<li><b>${esc(a.title)}</b><span>${esc(a.desc)}</span><i style="--w:${Math.round(Math.max(0, Math.min(1, ratio(a))) * 100)}%"></i><em>${a.progress[0]}/${a.progress[1]}</em></li>`).join('')}
      </ul>
      <p class="w-note small" data-anim>Todas as conquistas ficam na aba Casal.</p>`,
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const fmtDay = (t) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });

/** slides do recap de SÉRIES */
function buildTVSlides(s, opts) {
  const P = s.periodType === 'rolling' ? s.periodLabel.toLowerCase() : s.periodShort;
  const isCouple = opts.who === 'couple';
  const you = opts.who === 'partner' ? opts.partnerName : isCouple ? 'Vocês' : 'Você';
  const slides = [];
  slides.push({
    theme: 't-red', html: `${shapes('circles')}
      <p class="w-kicker" data-anim>Recap de séries · ${esc(P)}</p>
      <h2 class="w-huge" data-anim>${esc(isCouple ? `${opts.name} & ${opts.partnerName}` : opts.who === 'partner' ? opts.partnerName : opts.name)},</h2>
      <h2 class="w-huge w-huge--alt" data-anim>${subtitle(s, isCouple)}</h2>
      <p class="w-note" data-anim>Toque para começar.</p>`,
  });
  if (!s.total) {
    slides.push({
      theme: 't-ink', html: `${shapes('rings')}
        <p class="w-kicker" data-anim>Ainda não tem nada aqui</p>
        <h2 class="w-big" data-anim>Nenhum episódio marcado nos últimos ${esc(P)}.</h2>
        <p class="w-note" data-anim>Toque num episódio (na tela de temporadas) ou marque onde parou — o recap de séries se monta sozinho.</p>`,
    });
    if (opts.rec) slides.push(recSlide(opts.rec, s, opts));
    return slides;
  }
  const fan = s.movies.slice(0, 5).map((m, i, a) => `<span class="w-fan__i" style="--i:${i - (a.length - 1) / 2};--y:${Math.abs(i - (a.length - 1) / 2) * 10}px">${poster(m)}</span>`).join('');
  if (s.episodes) {
    slides.push({
      theme: 't-lime', html: `${shapes('stripes')}
        <p class="w-kicker" data-anim>${esc(you)} ${isCouple ? 'assistiram' : 'assistiu'}</p>
        <div class="w-mega" style="--d:${String(s.episodes).length}" data-anim><span data-count="${s.episodes}">0</span></div>
        <p class="w-unit" data-anim>${s.episodes === 1 ? 'episódio' : 'episódios'} de ${plural(s.total, 'série', 'séries')}</p>
        <div class="w-fan" data-anim>${fan}</div>`,
    });
    slides.push({
      theme: 't-blue', html: `${shapes('rings')}
        <p class="w-kicker" data-anim>Tempo de maratona</p>
        <div class="w-mega" style="--d:${String(s.minutes).length}" data-anim><span data-count="${s.minutes}">0</span></div>
        <p class="w-unit" data-anim>minutos · ${fmtH(s.minutes)}</p>
        <p class="w-kicker w-kicker--soft" data-anim>Dava para…</p>
        <ul class="w-list" data-anim>
          ${pickCuriosities(s.minutes, 3).map(([n, label]) => `<li><b>${n.toLocaleString('pt-BR')}</b> ${esc(label)}</li>`).join('')}
        </ul>`,
    });
  } else {
    slides.push({
      theme: 't-lime', html: `${shapes('stripes')}
        <p class="w-kicker" data-anim>${esc(you)} ${isCouple ? 'terminaram' : 'terminou'}</p>
        <div class="w-mega" style="--d:${String(s.total).length}" data-anim><span data-count="${s.total}">0</span></div>
        <p class="w-unit" data-anim>${s.total === 1 ? 'série' : 'séries'}</p>
        <div class="w-fan" data-anim>${fan}</div>`,
    });
  }
  if (s.topShows.length) {
    const t = s.topShows[0];
    slides.push({
      theme: 't-purple', html: `${shapes('blob')}
        <p class="w-kicker" data-anim>${isCouple ? 'A série de vocês' : opts.who === 'partner' ? `A série de ${esc(opts.partnerName)}` : 'Sua série'} do período</p>
        <div class="w-rec" data-anim>${poster(t.movie, 'w-rec__poster')}<div><h2 class="w-big w-big--sm">${esc(t.movie.title)}</h2><p>${plural(t.eps, 'episódio', 'episódios')} · ${fmtH(Math.round(t.minutes))}</p></div></div>
        ${s.topShows.length > 1 ? `<ol class="w-bars" data-anim>${s.topShows.slice(0, 4).map((c, i) => `<li style="--w:${Math.round((c.eps / t.eps) * 100)}%;--d:${i * 90}ms"><span>${i + 1}</span><b>${esc(c.movie.title)}</b><i></i><em>${c.eps}</em></li>`).join('')}</ol>` : ''}`,
    });
  }
  if (s.binge && s.binge.n >= 3) {
    const b = s.binge, ord = b.eps.slice().sort((x, y) => x.season - y.season || x.episode - y.episode), e0 = ord[0], e1 = ord[ord.length - 1];
    slides.push({
      theme: 't-orange', html: `${shapes('circles')}
        <p class="w-kicker" data-anim>Maior maratona</p>
        <div class="w-mega" style="--d:${String(b.n).length}" data-anim><span data-count="${b.n}">0</span></div>
        <p class="w-unit" data-anim>episódios de ${esc(b.movie.title)} num dia só</p>
        <p class="w-note" data-anim>${esc(fmtDay(b.at))} · de T${e0.season} E${e0.episode} a T${e1.season} E${e1.episode}. “Só mais um” virou ${b.n}.</p>`,
    });
  }
  if (s.topGenre) {
    slides.push({
      theme: 't-pink', html: `${shapes('blob')}
        <p class="w-kicker" data-anim>Gênero que mais apareceu</p>
        <h2 class="w-big" data-anim>${esc(genreName(s, s.topGenre))}</h2>
        <div class="w-pct" style="--d:${String(s.genrePct).length + 1}" data-anim><span data-count="${s.genrePct}" data-suffix="%">0%</span><small>das séries</small></div>
        <p class="w-badge" data-anim>${esc(s.badge)}</p>`,
    });
  }
  if (s.topDecade && s.total >= 2) {
    const sample = s.movies.filter((m) => m.year && Math.floor(m.year / 10) * 10 === s.topDecade).slice(0, 3);
    slides.push({
      theme: 't-cream', html: `${shapes('grid')}
        <p class="w-kicker" data-anim>Séries que estrearam nos</p>
        <div class="w-mega w-mega--decade" style="--d:3" data-anim>${String(s.topDecade).slice(2)}s</div>
        <p class="w-note" data-anim>${sample.map((m) => esc(m.title)).join(' · ')}</p>`,
    });
  }
  if (s.topCreator && s.topCreator.n >= 2) {
    const theirs = s.movies.filter((m) => String(m.director || '').includes(s.topCreator.name)).slice(0, 3);
    slides.push({
      theme: 't-purple', html: `${shapes('stripes')}
        <p class="w-kicker" data-anim>Criação que ${isCouple ? 'vocês mais viram' : 'você mais viu'}</p>
        <h2 class="w-big" data-anim>${esc(s.topCreator.name)}</h2>
        <div class="w-row" data-anim>${theirs.map((m) => poster(m)).join('')}</div>
        <p class="w-note" data-anim>${plural(s.topCreator.n, 'série', 'séries')} no período.</p>`,
    });
  }
  if (s.topDay != null && (s.logs.length >= 2)) {
    slides.push({
      theme: 't-green', html: `${shapes('rings')}
        <p class="w-kicker" data-anim>Horário nobre</p>
        <h2 class="w-big" data-anim>${esc(WEEKDAYS[s.topDay])}<br><span class="w-alt">de ${esc(s.topSlot)}</span></h2>
        <p class="w-note" data-anim>É quando ${isCouple ? 'vocês mais dão' : 'você mais dá'} play no próximo episódio.</p>`,
    });
  }
  if (s.finished.length) {
    slides.push({
      theme: 't-yellow', html: `${shapes('circles')}
        <p class="w-kicker" data-anim>Chegaram ao último episódio</p>
        <div class="w-mega" style="--d:${String(s.finished.length).length}" data-anim><span data-count="${s.finished.length}">0</span></div>
        <p class="w-unit" data-anim>${s.finished.length === 1 ? 'série terminada' : 'séries terminadas'}</p>
        <div class="w-row" data-anim>${s.finished.slice(0, 3).map((m) => poster(m)).join('')}</div>`,
    });
  }
  const C = s.couple;
  if (C && (C.myTotal || C.theirTotal || C.myShows || C.theirShows)) {
    const byEps = C.myTotal || C.theirTotal;
    const me = byEps ? C.myTotal : C.myShows, them = byEps ? C.theirTotal : C.theirShows, max = Math.max(1, me, them);
    slides.push({
      theme: 't-red', html: `${shapes('circles')}
        <p class="w-kicker" data-anim>${esc(opts.name)} × ${esc(opts.partnerName)} · ${byEps ? 'episódios' : 'séries'}</p>
        <div class="w-vs" data-anim>
          <div style="--w:${Math.round((me / max) * 100)}%"><span>${esc(opts.name)}</span><i></i><b>${me}</b></div>
          <div style="--w:${Math.round((them / max) * 100)}%"><span>${esc(opts.partnerName)}</span><i></i><b>${them}</b></div>
        </div>
        <p class="w-note" data-anim>${C.common.length ? `${plural(C.common.length, 'série', 'séries')} que os dois acompanharam: ${C.common.slice(0, 3).map((m) => esc(m.title)).join(', ')}.` : 'Nenhuma série em comum no período. Hora de um Series Merge.'}</p>`,
    });
  }
  if (C && C.together.length) {
    slides.push({
      theme: 't-purple', html: `${shapes('circles')}
        <p class="w-kicker" data-anim>Lado a lado</p>
        <div class="w-mega" style="--d:${String(C.together.length).length}" data-anim><span data-count="${C.together.length}">0</span></div>
        <p class="w-unit" data-anim>${C.together.length === 1 ? 'série terminada juntos' : 'séries terminadas juntos'}</p>
        <p class="w-note" data-anim>${C.together.slice(0, 3).map((m) => esc(m.title)).join(' · ')}</p>`,
    });
  }
  if (C && C.pairs.length) {
    slides.push({
      theme: 't-yellow', html: `${shapes('blob')}
        <p class="w-kicker" data-anim>Nota média do casal</p>
        <div class="w-mega" style="--d:3" data-anim><span data-count="${C.coupleAvg.toFixed(1)}" data-decimals="1">0</span></div>
        <p class="w-unit" data-anim>de 5 estrelas</p>
        ${C.bestPair ? `<p class="w-note" data-anim>A favorita dos dois: <b>${esc(C.bestPair.movie.title)}</b> — ${esc(opts.name)} ${stars(C.bestPair.a)} · ${esc(opts.partnerName)} ${stars(C.bestPair.b)}</p>` : ''}
        <p class="w-note" data-anim>${C.agree ? `Deram a mesma nota em ${plural(C.agree, 'série', 'séries')}.` : ''}</p>`,
    });
  } else if (s.avgStars) {
    slides.push({
      theme: 't-yellow', html: `${shapes('blob')}
        <p class="w-kicker" data-anim>${isCouple ? 'Vocês deram' : opts.who === 'partner' ? `${esc(opts.partnerName)} deu` : 'Você deu'} em média</p>
        <div class="w-mega" style="--d:3" data-anim><span data-count="${s.avgStars.toFixed(1)}" data-decimals="1">0</span></div>
        <p class="w-unit" data-anim>estrelas em ${plural(s.rated, 'série', 'séries')}</p>
        ${s.topStar ? `<p class="w-note" data-anim>Nota máxima: <b>${esc(s.topStar.movie.title)}</b> ${stars(s.topStar.rating)}${s.topStar.review ? ` — “${esc(s.topStar.review)}”` : ''}</p>` : ''}`,
    });
  }
  const ach = achSlide(opts); if (ach) slides.push(ach);
  if (s.periodType === 'year' && s.episodes) {
    const MON = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const max = Math.max(1, ...s.byMonth), bestM = s.byMonth.indexOf(max);
    slides.push({
      theme: 't-green', html: `${shapes('grid')}
        <p class="w-kicker" data-anim>${isCouple ? 'O mês mais maratonado de vocês' : 'Seu mês mais maratonado'}</p>
        <h2 class="w-big" data-anim>${cap(MONTHS[bestM])}</h2>
        <div class="w-months" data-anim>${s.byMonth.map((n, i) => `<div class="${i === bestM ? 'is-top' : ''}"><i style="--h:${Math.round((n / max) * 100)}%"></i><span>${MON[i]}</span></div>`).join('')}</div>
        <p class="w-note" data-anim>${plural(max, 'episódio', 'episódios')} só nesse mês.</p>`,
    });
    const first = s.logs[s.logs.length - 1], last = s.logs[0];
    if (first && last && first !== last) {
      slides.push({
        theme: 't-cream', html: `${shapes('rings')}
          <p class="w-kicker" data-anim>Do primeiro ao último episódio</p>
          <div class="w-duel" data-anim>
            <div>${poster(first.show)}<b>${esc(fmtDay(first.at))}</b><span>${esc(first.show.title)} · T${first.season} E${first.episode}</span></div>
            <div>${poster(last.show)}<b>${esc(fmtDay(last.at))}</b><span>${esc(last.show.title)} · T${last.season} E${last.episode}</span></div>
          </div>`,
      });
    }
  }
  if (opts.rec) slides.push(recSlide(opts.rec, s, opts));
  const tiles = [
    ['Séries', s.total], ['Episódios', s.episodes],
    ['Gênero', s.topGenre ? genreName(s, s.topGenre) : '—'], ['Horas', Math.round(s.minutes / 60)],
  ];
  slides.push(summarySlide(s, P, tiles));
  return slides;
}

function summarySlide(s, P, tiles) {
  return {
    theme: 't-ink', html: `
      <p class="w-kicker" data-anim>Resumo · ${esc(P)}</p>
      <div class="w-summary" data-anim>
        <div class="w-summary__posters">${s.movies.slice(0, 4).map((m) => poster(m)).join('')}</div>
        <dl>${tiles.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        ${s.badge ? `<p class="w-summary__badge">${esc(s.badge)}</p>` : ''}
      </div>
      <div class="w-actions" data-anim>
        <button class="btn" data-recap="share" type="button"><span>Compartilhar no story</span></button>
        <button class="btn btn--link w-replay" data-recap="replay" type="button">Ver de novo</button>
      </div>`,
  };
}

/**
 * Retorna a lista de slides: { theme, html, count?: [{sel, to, suffix}] }
 * opts: { who, name, partnerName, rec }
 */
export function buildSlides(s, opts) {
  if (s.kind === 'tv') return buildTVSlides(s, opts);
  const P = s.periodType === 'rolling' ? s.periodLabel.toLowerCase() : s.periodShort;
  const isCouple = opts.who === 'couple';
  const you = opts.who === 'partner' ? opts.partnerName : isCouple ? 'Vocês' : 'Você';
  const slides = [];

  slides.push({
    theme: 't-red', html: `${shapes('circles')}
      <p class="w-kicker" data-anim>Recap · ${esc(P)}</p>
      <h2 class="w-huge" data-anim>${esc(isCouple ? `${opts.name} & ${opts.partnerName}` : opts.who === 'partner' ? opts.partnerName : opts.name)},</h2>
      <h2 class="w-huge w-huge--alt" data-anim>${subtitle(s, isCouple)}</h2>
      <p class="w-note" data-anim>Toque para começar.</p>`,
  });

  if (!s.total) {
    slides.push({
      theme: 't-ink', html: `${shapes('rings')}
        <p class="w-kicker" data-anim>Ainda não tem nada aqui</p>
        <h2 class="w-big" data-anim>Nenhum filme marcado nos últimos ${esc(P)}.</h2>
        <p class="w-note" data-anim>Marque “Já assisti” no catálogo e o recap se monta sozinho.</p>`,
    });
    if (opts.rec) slides.push(recSlide(opts.rec, s, opts));
    return slides;
  }

  const fan = s.movies.slice(0, 5).map((m, i, a) => `<span class="w-fan__i" style="--i:${i - (a.length - 1) / 2};--y:${Math.abs(i - (a.length - 1) / 2) * 10}px">${poster(m)}</span>`).join('');
  slides.push({
    theme: 't-lime', html: `${shapes('stripes')}
      <p class="w-kicker" data-anim>${esc(you)} ${isCouple ? 'assistiram' : 'assistiu'}</p>
      <div class="w-mega" style="--d:${String(s.total).length}" data-anim><span data-count="${s.total}">0</span></div>
      <p class="w-unit" data-anim>${s.total === 1 ? 'filme' : 'filmes'}</p>
      <div class="w-fan" data-anim>${fan}</div>`,
  });

  slides.push({
    theme: 't-blue', html: `${shapes('rings')}
      <p class="w-kicker" data-anim>Tempo de tela</p>
      <div class="w-mega" style="--d:${String(s.minutes).length}" data-anim><span data-count="${s.minutes}">0</span></div>
      <p class="w-unit" data-anim>minutos · ${fmtH(s.minutes)}</p>
      <p class="w-kicker w-kicker--soft" data-anim>Dava para…</p>
      <ul class="w-list" data-anim>
        ${pickCuriosities(s.minutes, 3).map(([n, label]) => `<li><b>${n.toLocaleString('pt-BR')}</b> ${esc(label)}</li>`).join('')}
      </ul>`,
  });

  if (s.topGenre) {
    slides.push({
      theme: 't-pink', html: `${shapes('blob')}
        <p class="w-kicker" data-anim>Gênero que mais apareceu</p>
        <h2 class="w-big" data-anim>${esc(GENRES[s.topGenre] || 'Cinema')}</h2>
        <div class="w-pct" style="--d:${String(s.genrePct).length + 1}" data-anim><span data-count="${s.genrePct}" data-suffix="%">0%</span><small>dos filmes</small></div>
        <p class="w-badge" data-anim>${esc(s.badge)}</p>`,
    });
    const bars = s.genres.slice(0, 5).map(([id, n], i) => `<li style="--w:${Math.round((n / s.genres[0][1]) * 100)}%;--d:${i * 90}ms"><span>${i + 1}</span><b>${esc(GENRES[id] || id)}</b><i></i><em>${n}</em></li>`).join('');
    slides.push({
      theme: 't-ink', html: `${shapes('grid')}
        <p class="w-kicker" data-anim>Seu mix de gêneros</p>
        <ol class="w-bars" data-anim>${bars}</ol>`,
    });
  }

  if (s.topDecade) {
    const sample = s.movies.filter((m) => m.year && Math.floor(m.year / 10) * 10 === s.topDecade).slice(0, 3);
    slides.push({
      theme: 't-orange', html: `${shapes('circles')}
        <p class="w-kicker" data-anim>${isCouple ? 'Vocês vivem' : 'Você vive'} nos</p>
        <div class="w-mega w-mega--decade" style="--d:3" data-anim>${String(s.topDecade).slice(2)}s</div>
        <p class="w-note" data-anim>${sample.map((m) => esc(m.title)).join(' · ')}</p>`,
    });
  }

  if (s.topDirector) {
    const theirs = s.movies.filter((m) => m.director === s.topDirector.name).slice(0, 3);
    slides.push({
      theme: 't-purple', html: `${shapes('stripes')}
        <p class="w-kicker" data-anim>Direção que ${isCouple ? 'vocês mais viram' : 'você mais viu'}</p>
        <h2 class="w-big" data-anim>${esc(s.topDirector.name)}</h2>
        <div class="w-row" data-anim>${theirs.map((m) => poster(m)).join('')}</div>
        <p class="w-note" data-anim>${s.topDirector.n} filme${s.topDirector.n > 1 ? 's' : ''} no período.</p>`,
    });
  }

  if (s.topDay != null && s.list.length >= 2) {
    slides.push({
      theme: 't-green', html: `${shapes('rings')}
        <p class="w-kicker" data-anim>Horário nobre</p>
        <h2 class="w-big" data-anim>${esc(WEEKDAYS[s.topDay])}<br><span class="w-alt">de ${esc(s.topSlot)}</span></h2>
        <p class="w-note" data-anim>É quando ${isCouple ? 'vocês mais dão' : 'você mais dá'} play.</p>`,
    });
  }

  if (s.longest && s.shortest && s.longest.id !== s.shortest.id) {
    slides.push({
      theme: 't-cream', html: `${shapes('grid')}
        <p class="w-kicker" data-anim>Do maior ao menor</p>
        <div class="w-duel" data-anim>
          <div>${poster(s.longest)}<b>${fmtH(s.longest.runtime)}</b><span>${esc(s.longest.title)}</span></div>
          <div>${poster(s.shortest)}<b>${fmtH(s.shortest.runtime)}</b><span>${esc(s.shortest.title)}</span></div>
        </div>`,
    });
  }

  const pers = personality(s.avgVote);
  if (pers) {
    slides.push({
      theme: 't-yellow', html: `${shapes('blob')}
        <p class="w-kicker" data-anim>Nota média dos filmes</p>
        <div class="w-mega" style="--d:3" data-anim><span data-count="${s.avgVote.toFixed(1)}" data-decimals="1">0</span></div>
        <h2 class="w-big w-big--sm" data-anim>${esc(pers[0])}</h2>
        <p class="w-note" data-anim>${esc(pers[1])}${s.best ? ` O mais bem avaliado: ${esc(s.best.title)}.` : ''}</p>`,
    });
  }

  if (s.couple && (s.couple.myTotal || s.couple.theirTotal)) {
    const me = s.couple.myTotal, them = s.couple.theirTotal, max = Math.max(1, me, them);
    slides.push({
      theme: 't-red', html: `${shapes('circles')}
        <p class="w-kicker" data-anim>${esc(opts.name)} × ${esc(opts.partnerName)}</p>
        <div class="w-vs" data-anim>
          <div style="--w:${Math.round((me / max) * 100)}%"><span>${esc(opts.name)}</span><i></i><b>${me}</b></div>
          <div style="--w:${Math.round((them / max) * 100)}%"><span>${esc(opts.partnerName)}</span><i></i><b>${them}</b></div>
        </div>
        <p class="w-note" data-anim>${s.couple.common.length ? `${s.couple.common.length} filme${s.couple.common.length > 1 ? 's' : ''} que os dois viram: ${s.couple.common.slice(0, 3).map((m) => esc(m.title)).join(', ')}.` : 'Nenhum filme em comum no período. Hora de um Movie Merge.'}</p>`,
    });
  }

  const C = s.couple;

  // filmes vistos JUNTOS (dado real do "assistimos juntos")
  if (C && C.together.length) {
    slides.push({
      theme: 't-purple', html: `${shapes('circles')}
        <p class="w-kicker" data-anim>Lado a lado</p>
        <div class="w-mega" style="--d:${String(C.together.length).length}" data-anim><span data-count="${C.together.length}">0</span></div>
        <p class="w-unit" data-anim>${C.together.length === 1 ? 'filme juntos' : 'filmes juntos'}</p>
        <p class="w-note" data-anim>${fmtH(C.togetherMinutes)} de sofá dividido. ${C.together.slice(0, 3).map((m) => esc(m.title)).join(' · ')}</p>`,
    });
  }

  // notas: do casal (se os dois avaliaram) ou só suas
  if (C && C.pairs.length) {
    slides.push({
      theme: 't-yellow', html: `${shapes('blob')}
        <p class="w-kicker" data-anim>Nota média do casal</p>
        <div class="w-mega" style="--d:3" data-anim><span data-count="${C.coupleAvg.toFixed(1)}" data-decimals="1">0</span></div>
        <p class="w-unit" data-anim>de 5 estrelas</p>
        ${C.bestPair ? `<p class="w-note" data-anim>O favorito dos dois: <b>${esc(C.bestPair.movie.title)}</b> — ${esc(opts.name)} ${stars(C.bestPair.a)} · ${esc(opts.partnerName)} ${stars(C.bestPair.b)}</p>` : ''}
        <p class="w-note" data-anim>${C.agree ? `Deram a mesma nota em ${C.agree} filme${C.agree > 1 ? 's' : ''}.` : ''}</p>`,
    });
    if (C.disagree) {
      const d = C.disagree;
      slides.push({
        theme: 't-orange', html: `${shapes('stripes')}
          <p class="w-kicker" data-anim>Onde vocês mais discordaram</p>
          <div class="w-rec" data-anim>${poster(d.movie, 'w-rec__poster')}<div><h2 class="w-big w-big--sm">${esc(d.movie.title)}</h2></div></div>
          <div class="w-vs w-vs--stars" data-anim>
            <div><span>${esc(opts.name)}</span>${stars(d.a)}${d.ra ? `<em>“${esc(d.ra)}”</em>` : ''}</div>
            <div><span>${esc(opts.partnerName)}</span>${stars(d.b)}${d.rb ? `<em>“${esc(d.rb)}”</em>` : ''}</div>
          </div>`,
      });
    }
  } else if (s.avgStars) {
    slides.push({
      theme: 't-yellow', html: `${shapes('blob')}
        <p class="w-kicker" data-anim>${isCouple ? 'Vocês deram' : opts.who === 'partner' ? `${esc(opts.partnerName)} deu` : 'Você deu'} em média</p>
        <div class="w-mega" style="--d:3" data-anim><span data-count="${s.avgStars.toFixed(1)}" data-decimals="1">0</span></div>
        <p class="w-unit" data-anim>estrelas em ${s.rated} filme${s.rated > 1 ? 's' : ''}</p>
        ${s.topStar ? `<p class="w-note" data-anim>Nota máxima: <b>${esc(s.topStar.movie.title)}</b> ${stars(s.topStar.rating)}${s.topStar.review ? ` — “${esc(s.topStar.review)}”` : ''}</p>` : ''}`,
    });
  }

  // conquistas (de todos os tempos)
  const ach = achSlide(opts); if (ach) slides.push(ach);

  // ---- Wrapped do ano: slides extras
  if (s.periodType === 'year' && s.total) {
    const MON = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const max = Math.max(1, ...s.byMonth);
    const best = s.byMonth.indexOf(max);
    slides.push({
      theme: 't-green', html: `${shapes('grid')}
        <p class="w-kicker" data-anim>${isCouple ? 'O mês mais cinéfilo de vocês' : 'Seu mês mais cinéfilo'}</p>
        <h2 class="w-big" data-anim>${['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'][best]}</h2>
        <div class="w-months" data-anim>${s.byMonth.map((n, i) => `<div class="${i === best ? 'is-top' : ''}"><i style="--h:${Math.round((n / max) * 100)}%"></i><span>${MON[i]}</span></div>`).join('')}</div>
        <p class="w-note" data-anim>${max} filme${max > 1 ? 's' : ''} só nesse mês.</p>`,
    });
    const top = s.list.slice().sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.movie.vote || 0) - (a.movie.vote || 0)).slice(0, 5);
    slides.push({
      theme: 't-pink', html: `${shapes('stripes')}
        <p class="w-kicker" data-anim>Top 5 de ${esc(s.periodShort)}</p>
        <ol class="w-top" data-anim>${top.map((e, i) => `<li><span>${i + 1}</span>${poster(e.movie)}<div><b>${esc(e.movie.title)}</b><em>${e.rating ? '★'.repeat(e.rating) : e.movie.vote ? 'nota ' + String(e.movie.vote).replace('.', ',') : ''}</em></div></li>`).join('')}</ol>`,
    });
    const first = s.list[s.list.length - 1], last = s.list[0];
    if (first && last && first !== last) {
      slides.push({
        theme: 't-cream', html: `${shapes('rings')}
          <p class="w-kicker" data-anim>Do primeiro ao último</p>
          <div class="w-duel" data-anim>
            <div>${poster(first.movie)}<b>${new Date(first.watchedAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</b><span>${esc(first.movie.title)}</span></div>
            <div>${poster(last.movie)}<b>${new Date(last.watchedAt).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</b><span>${esc(last.movie.title)}</span></div>
          </div>`,
      });
    }
  }

  if (opts.rec) slides.push(recSlide(opts.rec, s, opts));

  const tiles = [
    ['Filmes', s.total], ['Minutos', s.minutes],
    ['Gênero', s.topGenre ? GENRES[s.topGenre] : '—'], ['Década', s.topDecade ? `${String(s.topDecade).slice(2)}s` : '—'],
  ];
  slides.push(summarySlide(s, P, tiles));
  return slides;
}

/* -------------------------------------------------------------------------
   Imagem 1080×1920 para story (Instagram/WhatsApp)
   ------------------------------------------------------------------------- */
function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

export async function renderShareImage(s, opts) {
  const W = 1080, H = 1920;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  try {
    await Promise.all(['900 120px "Inter Tight"', '700 40px "Inter Tight"', '400 80px "Instrument Serif"', 'italic 400 80px "Instrument Serif"']
      .map((f) => document.fonts.load(f)));
  } catch { /* usa a fonte do sistema */ }

  const BG = '#ff4632', FG = '#1a0603', AC = '#ffe14d';
  g.fillStyle = BG; g.fillRect(0, 0, W, H);
  // formas
  g.fillStyle = 'rgba(26,6,3,0.10)';
  g.beginPath(); g.arc(W - 40, 260, 420, 0, Math.PI * 2); g.fill();
  g.fillStyle = AC;
  g.beginPath(); g.arc(W - 120, H - 380, 190, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(26,6,3,0.12)'; g.lineWidth = 34;
  g.beginPath(); g.arc(-60, 1100, 260, 0, Math.PI * 2); g.stroke();

  const P = s.periodType === 'rolling' ? s.periodLabel.toLowerCase() : s.periodShort;
  const who = opts.who === 'couple' ? `${opts.name} & ${opts.partnerName}` : opts.who === 'partner' ? opts.partnerName : opts.name;
  g.fillStyle = FG; g.textBaseline = 'alphabetic';
  g.font = '700 40px "Inter Tight", sans-serif';
  g.fillText(`RECAP · ${P.toUpperCase()}`, 80, 150);
  g.font = '900 96px "Inter Tight", sans-serif';
  wrap(g, `${who},`, 80, 290, W - 160, 96);
  g.fillStyle = 'rgba(26,6,3,0.55)';
  const sub = subtitle(s, opts.who === 'couple');
  wrap(g, sub, 80, 290 + 100 * lines(g, `${who},`, W - 160), W - 160, 96);

  // números
  g.fillStyle = FG;
  const row = (y, big, label) => {
    g.font = '800 54px "Inter Tight", sans-serif';
    const lw = g.measureText(label).width;
    let size = 230;
    g.font = `900 ${size}px "Inter Tight", sans-serif`;
    // diminui o número até número + rótulo caberem na largura
    while (size > 90 && g.measureText(String(big)).width + 30 + lw > W - 160) { size -= 10; g.font = `900 ${size}px "Inter Tight", sans-serif`; }
    g.fillText(String(big), 76, y);
    const w = g.measureText(String(big)).width;
    g.font = '800 54px "Inter Tight", sans-serif'; g.fillText(label, 76 + w + 30, y - 24);
  };
  if (s.kind === 'tv') {
    row(840, s.episodes || s.total, s.episodes ? (s.episodes === 1 ? 'episódio' : 'episódios') : (s.total === 1 ? 'série' : 'séries'));
    row(1080, s.episodes ? s.minutes : s.finished.length, s.episodes ? 'minutos' : 'terminadas');
  } else {
    row(840, s.total, s.total === 1 ? 'filme' : 'filmes');
    row(1080, s.minutes, 'minutos');
  }
  g.font = '700 40px "Inter Tight", sans-serif';
  g.fillText('GÊNERO DO PERÍODO', 80, 1180);
  g.font = '900 88px "Inter Tight", sans-serif';
  g.fillText(s.topGenre ? genreName(s, s.topGenre) : '—', 80, 1270);
  if (s.badge) {
    g.font = '800 44px "Inter Tight", sans-serif';
    const bw = g.measureText(s.badge).width + 60;
    g.fillStyle = FG; roundRect(g, 80, 1310, bw, 84, 42); g.fill();
    g.fillStyle = BG; g.fillText(s.badge, 110, 1367);
  }

  // capas
  // "?cors=1" evita reaproveitar a cópia sem CORS do cache (que bloquearia o desenho no canvas)
  const imgs = await Promise.all(s.movies.slice(0, 4).map((m) => loadImg(m.poster ? img(m.poster, 'w342') + '?cors=1' : null)));
  const pw = 200, ph = 300, gap = 26, y0 = 1460;
  imgs.forEach((im, i) => {
    const x = 80 + i * (pw + gap);
    g.save(); roundRect(g, x, y0, pw, ph, 14); g.clip();
    if (im) g.drawImage(im, x, y0, pw, ph); else { g.fillStyle = 'rgba(26,6,3,0.2)'; g.fillRect(x, y0, pw, ph); }
    g.restore();
  });

  g.fillStyle = FG;
  g.font = 'italic 400 54px "Instrument Serif", serif';
  g.fillText(s.kind === 'tv' ? 'Séries para assistir' : 'Filmes para assistir', 80, H - 90);
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function splitLines(g, text, maxW) {
  const words = text.split(' '); const out = []; let line = '';
  words.forEach((w) => { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; });
  if (line) out.push(line);
  return out;
}
function lines(g, text, maxW) { return splitLines(g, text, maxW).length; }
function wrap(g, text, x, y, maxW, lh) { splitLines(g, text, maxW).forEach((l, i) => g.fillText(l, x, y + i * lh)); }

function recSlide(rec, s, opts) {
  return {
    theme: 't-blue', id: rec.id, html: `${shapes('rings')}
      <p class="w-kicker" data-anim>Para ${opts.who === 'couple' ? 'a próxima sessão de vocês' : 'a próxima sessão'}</p>
      <div class="w-rec" data-anim data-id="${esc(rec.id)}">
        ${poster(rec, 'w-rec__poster')}
        <div><h2 class="w-big w-big--sm">${esc(rec.title)}</h2><p>${rec.year || ''}${rec.vote ? ` · nota ${String(rec.vote).replace('.', ',')}` : ''}</p></div>
      </div>
      <p class="w-note" data-anim>${s.topGenre ? `Porque ${genreName(s, s.topGenre).toLowerCase()} dominou o período.` : s.kind === 'tv' ? 'Uma das mais bem avaliadas para começar.' : 'Um dos mais bem avaliados para começar.'}</p>
      <div class="w-actions" data-anim data-id="${esc(rec.id)}">
        <button class="btn btn--wl" data-action="watchlist" type="button"><span>Quero ver</span></button>
        <button class="btn" data-action="details" type="button"><span>Detalhes</span></button>
      </div>`,
  };
}
