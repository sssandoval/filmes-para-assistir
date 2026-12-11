// Conquistas em NÍVEIS: cada trilha tem etapas (ex.: 10 → 30 → 60 filmes).
// Ao completar uma etapa, aparece a próxima, com o progresso contando a partir da anterior.
const DAY = 86400000;
const weekKey = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };

function longestDayStreak(timestamps) {
  const days = [...new Set(timestamps.map((t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }))].sort((a, b) => a - b);
  let best = 0, cur = 0, prev = null;
  days.forEach((d) => { cur = prev !== null && Math.round((d - prev) / DAY) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = d; });
  return best;
}
function longestWeekStreak(timestamps) {
  const weeks = [...new Set(timestamps.map(weekKey))].sort((a, b) => a - b);
  let best = 0, cur = 0, prev = null;
  weeks.forEach((w) => { cur = prev !== null && Math.round((w - prev) / (7 * DAY)) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = w; });
  return best;
}
function maxInWindow(timestamps, windowMs) {
  const t = timestamps.slice().sort((a, b) => a - b);
  let best = 0, i = 0;
  for (let j = 0; j < t.length; j++) { while (t[j] - t[i] > windowMs) i++; best = Math.max(best, j - i + 1); }
  return best;
}

/**
 * Definição das trilhas. tiers: [meta, título] em ordem crescente.
 * desc(meta) descreve a etapa; unit é usada no "12 / 30 filmes".
 */
const COUPLE_TRACKS = [
  { id: 'together', name: 'Sessões a dois', unit: 'filmes', desc: (g) => g === 1 ? 'Marcar um filme como “assistimos juntos”' : `Assistir ${g} filmes juntos`,
    tiers: [[1, 'Primeira sessão a dois'], [10, '10 filmes juntos'], [30, '30 filmes juntos'], [60, 'Sofá oficial'], [100, 'Casal de cinema'], [200, 'Lenda das sessões']] },
  { id: 'streak', name: 'Sem pular a sessão', unit: 'dias seguidos', desc: (g) => `Filme juntos em ${g} dias seguidos`,
    tiers: [[3, 'Três noites seguidas'], [7, 'Uma semana sem pular a sessão'], [14, 'Duas semanas de pipoca'], [30, 'Um mês de sessão diária']] },
  { id: 'weeks', name: 'Sessão fixa', unit: 'semanas seguidas', desc: (g) => `Pelo menos um filme juntos por semana, ${g} semanas seguidas`,
    tiers: [[4, 'Sessão fixa'], [8, 'Hábito de casal'], [12, 'Um trimestre de sessões'], [26, 'Meio ano juntos no sofá'], [52, 'Um ano inteiro de sessões']] },
  { id: 'horror', name: 'Maratona de terror', unit: 'filmes de terror em 7 dias', desc: (g) => `${g} filmes de terror juntos em 7 dias`,
    tiers: [[3, 'Maratona de terror'], [5, 'Coragem em dobro'], [8, 'Imunes a sustos']] },
  { id: 'genres', name: 'Exploradores', unit: 'gêneros juntos', desc: (g) => `Assistir juntos filmes de ${g} gêneros diferentes`,
    tiers: [[5, 'Exploradores'], [10, 'Sem preconceito de gênero'], [15, 'Já viram de tudo']] },
  { id: 'same', name: 'Sintonia', unit: 'notas iguais', desc: (g) => `Dar a mesma nota em ${g} filmes`,
    tiers: [[5, 'Sintonia'], [15, 'Mesma frequência'], [30, 'Uma mente só'], [60, 'Telepatia cinéfila']] },
  { id: 'opposite', name: 'Gostos opostos', unit: 'discordâncias', desc: (g) => g === 1 ? 'Discordar por 4 estrelas num filme' : `Discordar por 4 estrelas em ${g} filmes`,
    tiers: [[1, 'Gostos opostos'], [3, 'Debate garantido'], [6, 'Crítica dividida'], [10, 'Opostos que se atraem']] },
  { id: 'match', name: 'Match', unit: 'filmes escolhidos', desc: (g) => g === 1 ? 'Escolher um filme numa sessão de Match' : `Escolher ${g} filmes no Match`,
    tiers: [[1, 'Deu match'], [5, 'Mestres do match'], [15, 'Match perfeito'], [30, 'Cupidos do cinema'], [60, 'Algoritmo humano']] },
];

const SOLO_TRACKS = [
  { id: 'seen', name: 'Filmes vistos', unit: 'filmes', desc: (g) => `${g} filmes marcados como vistos`,
    tiers: [[10, 'Cinéfilo de carteirinha'], [30, 'Frequentador de sessão'], [60, 'Maratonista'], [100, 'Centenário'], [200, 'Devorador de filmes'], [365, 'Um por dia, um ano inteiro'], [500, 'Lenda da tela']] },
  { id: 'hours', name: 'Horas de tela', unit: 'horas', desc: (g) => `${g} horas de filme`,
    tiers: [[24, 'Um dia inteiro de filmes'], [72, 'Fim de semana prolongado'], [168, 'Uma semana de tela'], [336, 'Duas semanas de tela'], [720, 'Um mês de tela']] },
  { id: 'rated', name: 'Crítico', unit: 'avaliações', desc: (g) => `${g} filmes avaliados`,
    tiers: [[10, 'Crítico de sofá'], [30, 'Crítico de plantão'], [60, 'Crítico respeitado'], [100, 'Voz da crítica'], [200, 'Academia de um só']] },
  { id: 'decades', name: 'Viajante do tempo', unit: 'décadas', desc: (g) => `Filmes de ${g} décadas diferentes`,
    tiers: [[5, 'Viajante do tempo'], [7, 'Arqueólogo do cinema'], [9, 'Do mudo ao streaming']] },
  { id: 'directors', name: 'Olho de diretor', unit: 'diretores', desc: (g) => `Filmes de ${g} diretores diferentes`,
    tiers: [[10, 'Olho de diretor'], [30, 'Conhecedor de autores'], [60, 'Enciclopédia de diretores']] },
];

/* ---------- séries: trilhas próprias ---------- */
const COUPLE_TV_TRACKS = [
  { id: 'together', name: 'Séries a dois', unit: 'séries', desc: (g) => g === 1 ? 'Terminar uma série juntos (“assistimos juntos”)' : `Terminar ${g} séries juntos`,
    tiers: [[1, 'Primeira série a dois'], [5, 'Cinco temporadas de sofá'], [10, 'Dez séries juntos'], [20, 'Maratonistas oficiais'], [40, 'Casal de streaming']] },
  { id: 'shared', name: 'Mesma história', unit: 'séries em comum', desc: (g) => `Os dois assistindo ou já tendo visto as mesmas ${g} séries`,
    tiers: [[1, 'Mesma série'], [3, 'Assunto para o jantar'], [6, 'Sem spoilers em casa'], [12, 'Mesma watchlist da vida']] },
  { id: 'genres', name: 'Exploradores de séries', unit: 'gêneros juntos', desc: (g) => `Terminar juntos séries de ${g} gêneros diferentes`,
    tiers: [[3, 'Zapeando juntos'], [6, 'De tudo um pouco'], [10, 'Já viram de tudo']] },
  { id: 'same', name: 'Sintonia', unit: 'notas iguais', desc: (g) => `Dar a mesma nota em ${g} séries`,
    tiers: [[3, 'Sintonia'], [8, 'Mesma frequência'], [15, 'Uma mente só']] },
  { id: 'opposite', name: 'Gostos opostos', unit: 'discordâncias', desc: (g) => g === 1 ? 'Discordar por 4 estrelas numa série' : `Discordar por 4 estrelas em ${g} séries`,
    tiers: [[1, 'Gostos opostos'], [3, 'Debate garantido'], [6, 'Crítica dividida']] },
  { id: 'match', name: 'Match de séries', unit: 'séries escolhidas', desc: (g) => g === 1 ? 'Escolher uma série numa sessão de Match' : `Escolher ${g} séries no Match`,
    tiers: [[1, 'Deu match'], [5, 'Mestres do match'], [15, 'Match perfeito'], [30, 'Cupidos do streaming']] },
];
const SOLO_TV_TRACKS = [
  { id: 'seen', name: 'Séries assistidas', unit: 'séries', desc: (g) => g === 1 ? 'Terminar a primeira série' : `${g} séries assistidas até o fim`,
    tiers: [[1, 'Primeira série'], [5, 'Viciado em séries'], [10, 'Maratonista'], [25, 'Sem tempo para dormir'], [50, 'Enciclopédia de séries'], [100, 'Lenda do streaming']] },
  { id: 'started', name: 'Uma de cada vez?', unit: 'séries começadas', desc: (g) => `${g} séries começadas (assistindo ou assistidas)`,
    tiers: [[3, 'Só o primeiro episódio'], [10, 'Fila de séries'], [25, 'Muitas abas abertas'], [50, 'Controle remoto na mão']] },
  { id: 'hours', name: 'Horas de maratona', unit: 'horas', desc: (g) => `${g} horas de séries assistidas`,
    tiers: [[24, 'Um dia inteiro'], [100, 'Maratona séria'], [250, 'Sofá moldado'], [500, 'Meio milhar de horas'], [1000, 'Mil horas de tela']] },
  { id: 'rated', name: 'Crítico de séries', unit: 'avaliações', desc: (g) => `${g} séries avaliadas`,
    tiers: [[3, 'Crítico de sofá'], [10, 'Crítico de plantão'], [25, 'Voz da crítica'], [50, 'Academia de um só']] },
  { id: 'decades', name: 'Viajante do tempo', unit: 'décadas', desc: (g) => `Séries de ${g} décadas diferentes`,
    tiers: [[3, 'Clássicos da TV'], [5, 'Arqueólogo da TV'], [7, 'Desde a TV em preto e branco']] },
  { id: 'creators', name: 'Fã de criadores', unit: 'criadores', desc: (g) => `Séries de ${g} criadores diferentes`,
    tiers: [[5, 'Olho de roteirista'], [15, 'Conhecedor de criadores'], [30, 'Sala de roteiro']] },
];
function metricsCoupleTV(mine, theirs, opts) {
  const base = metricsCouple(mine, theirs, opts);
  const mineIds = new Set([...mine.map((e) => e.movie.id), ...(opts.myProgress || []).map((e) => e.movie && e.movie.id)]);
  const theirIds = new Set([...theirs.map((e) => e.movie.id), ...(opts.theirProgress || []).map((e) => e.movie && e.movie.id)]);
  return { ...base, shared: [...mineIds].filter((id) => id && theirIds.has(id)).length };
}
function metricsSoloTV(list, progress = []) {
  const ids = new Set([...list.map((e) => e.movie.id), ...progress.map((e) => e.movie && e.movie.id).filter(Boolean)]);
  return {
    seen: list.length,
    started: ids.size,
    hours: Math.floor(list.reduce((s, e) => s + ((e.movie.nEpisodes || 10) * (e.movie.runtime || 45)), 0) / 60),
    rated: list.filter((e) => e.rating).length,
    decades: new Set(list.map((e) => e.movie.year && Math.floor(e.movie.year / 10)).filter(Boolean)).size,
    creators: new Set(list.flatMap((e) => String(e.movie.director || '').split(',').map((x) => x.trim())).filter(Boolean)).size,
  };
}

function metricsCouple(mine, theirs, opts) {
  const together = mine.filter((e) => e.together);
  const tTimes = together.map((e) => e.watchedAt);
  const theirMap = new Map(theirs.map((e) => [e.movie.id, e]));
  const pairs = mine.filter((e) => e.rating && theirMap.get(e.movie.id) && theirMap.get(e.movie.id).rating)
    .map((e) => [e.rating, theirMap.get(e.movie.id).rating]);
  return {
    together: together.length,
    streak: longestDayStreak(tTimes),
    weeks: longestWeekStreak(tTimes),
    horror: maxInWindow(together.filter((e) => (e.movie.genreIds || []).includes(27)).map((e) => e.watchedAt), 7 * DAY),
    genres: new Set(together.flatMap((e) => e.movie.genreIds || [])).size,
    same: pairs.filter(([a, b]) => a === b).length,
    opposite: pairs.filter(([a, b]) => Math.abs(a - b) >= 4).length,
    match: opts.matchCount || 0,
  };
}
function metricsSolo(list) {
  return {
    seen: list.length,
    hours: Math.floor(list.reduce((s, e) => s + ((e.movie && e.movie.runtime) || 110), 0) / 60),
    rated: list.filter((e) => e.rating).length,
    decades: new Set(list.map((e) => e.movie && e.movie.year && Math.floor(e.movie.year / 10)).filter(Boolean)).size,
    directors: new Set(list.map((e) => e.movie && e.movie.director).filter(Boolean)).size,
  };
}

/** Monta o estado de cada trilha: nível atual, próxima etapa e progresso a partir da etapa anterior */
function buildTrack(def, value, scope, owner) {
  const done = def.tiers.filter(([g]) => value >= g);
  const next = def.tiers.find(([g]) => value < g) || null;
  const prev = done.length ? done[done.length - 1][0] : 0;
  return {
    id: def.id, scope, owner, name: def.name, unit: def.unit, value,
    level: done.length, levels: def.tiers.length, complete: !next,
    done: done.map(([g, t]) => ({ goal: g, title: t, desc: def.desc(g) })),
    current: next ? { goal: next[0], title: next[1], desc: def.desc(next[0]) } : null,
    prev,
    // progresso da etapa atual: começa na meta anterior (ex.: de 10 até 30)
    pct: next ? Math.max(0, Math.min(1, (value - prev) / (next[0] - prev))) : 1,
  };
}

/**
 * Trilhas completas para a tela de conquistas.
 * @returns { couple: [...], mine: [...], theirs: [...] }
 */
export function computeTracks(mine, theirs, opts = {}) {
  const tv = opts.kind === 'tv';
  const SOLO = tv ? SOLO_TV_TRACKS : SOLO_TRACKS, COUPLE = tv ? COUPLE_TV_TRACKS : COUPLE_TRACKS;
  const sm = tv ? metricsSoloTV(mine, opts.myProgress) : metricsSolo(mine);
  const st = tv ? metricsSoloTV(theirs, opts.theirProgress) : metricsSolo(theirs);
  const out = {
    mine: SOLO.map((d) => buildTrack(d, sm[d.id], 'solo', 'me')),
    theirs: opts.couple ? SOLO.map((d) => buildTrack(d, st[d.id], 'solo', 'partner')) : [],
    couple: [],
  };
  if (opts.couple) {
    const cm = tv ? metricsCoupleTV(mine, theirs, opts) : metricsCouple(mine, theirs, opts);
    out.couple = COUPLE.map((d) => buildTrack(d, cm[d.id], 'couple', 'both'));
  }
  return out;
}

/**
 * Lista "achatada" (usada no recap e nos avisos): cada etapa concluída vira uma conquista
 * desbloqueada, e cada trilha mostra também a etapa em andamento.
 * @returns [{ id, title, desc, unlocked, progress: [atual, meta], scope }]
 */
export function computeAchievements(mine, theirs, opts = {}) {
  const t = computeTracks(mine, theirs, opts);
  const pre = opts.kind === 'tv' ? 'tv-' : '';
  const out = [];
  [...t.mine, ...t.couple].forEach((tr) => {
    tr.done.forEach((d) => out.push({ id: `${pre}${tr.id}-${d.goal}`, scope: tr.scope, title: d.title, desc: d.desc, unlocked: true, progress: [d.goal, d.goal] }));
    if (tr.current) out.push({ id: `${pre}${tr.id}-${tr.current.goal}`, scope: tr.scope, title: tr.current.title, desc: tr.current.desc, unlocked: false, progress: [tr.value, tr.current.goal], from: tr.prev });
  });
  return out;
}
