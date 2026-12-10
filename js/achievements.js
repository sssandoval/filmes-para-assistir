// Conquistas — calculadas a partir dos vistos, avaliações e sessões de Match
const DAY = 86400000;
const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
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
 * @param mine   [{ movie, watchedAt, rating, together }]
 * @param theirs idem, do par (ou [] sem casal)
 * @param opts   { couple: bool, matchCount }
 * @returns [{ id, title, desc, unlocked, progress: [atual, meta], scope }]
 */
export function computeAchievements(mine, theirs, opts = {}) {
  const out = [];
  const add = (id, scope, title, desc, cur, goal) => out.push({ id, scope, title, desc, progress: [Math.min(cur, goal), goal], unlocked: cur >= goal });

  // ---- pessoais
  add('solo-10', 'solo', 'Cinéfilo de carteirinha', '10 filmes marcados como vistos', mine.length, 10);
  add('solo-50', 'solo', 'Maratonista', '50 filmes vistos', mine.length, 50);
  add('critic-10', 'solo', 'Crítico de sofá', '10 filmes avaliados', mine.filter((e) => e.rating).length, 10);
  const decades = new Set(mine.map((e) => e.movie && e.movie.year && Math.floor(e.movie.year / 10)).filter(Boolean));
  add('decades-5', 'solo', 'Viajante do tempo', 'Filmes de 5 décadas diferentes', decades.size, 5);

  if (!opts.couple) return out;

  // ---- do casal
  const together = mine.filter((e) => e.together);
  const tTimes = together.map((e) => e.watchedAt);
  add('together-1', 'couple', 'Primeira sessão a dois', 'Marcar um filme como “assistimos juntos”', together.length, 1);
  add('together-10', 'couple', '10 filmes juntos', 'Dez sessões a dois', together.length, 10);
  add('together-25', 'couple', 'Casal de cinema', '25 filmes juntos', together.length, 25);
  const horrorTimes = together.filter((e) => (e.movie.genreIds || []).includes(27)).map((e) => e.watchedAt);
  add('horror-3', 'couple', 'Maratona de terror', '3 filmes de terror juntos em 7 dias', maxInWindow(horrorTimes, 7 * DAY), 3);
  add('streak-7', 'couple', 'Uma semana sem pular a sessão', 'Filme juntos em 7 dias seguidos', longestDayStreak(tTimes), 7);
  add('weeks-4', 'couple', 'Sessão fixa', 'Pelo menos um filme juntos por semana, 4 semanas seguidas', longestWeekStreak(tTimes), 4);

  const theirMap = new Map(theirs.map((e) => [e.movie.id, e]));
  const pairs = mine.filter((e) => e.rating && theirMap.get(e.movie.id) && theirMap.get(e.movie.id).rating)
    .map((e) => [e.rating, theirMap.get(e.movie.id).rating]);
  add('same-5', 'couple', 'Sintonia', 'Dar a mesma nota em 5 filmes', pairs.filter(([a, b]) => a === b).length, 5);
  add('opposite', 'couple', 'Gostos opostos', 'Discordar por 4 estrelas num filme', pairs.some(([a, b]) => Math.abs(a - b) >= 4) ? 1 : 0, 1);
  add('match-1', 'couple', 'Deu match', 'Escolher um filme numa sessão de Match', opts.matchCount || 0, 1);
  add('match-5', 'couple', 'Mestres do match', '5 filmes escolhidos no Match', opts.matchCount || 0, 5);
  return out;
}

export { dayKey };
