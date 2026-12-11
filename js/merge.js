// Movie Merge — candidatos pelo CONTEXTO (enredo, palavras-chave, direção, recomendações do TMDB)
// e escolha final explicada pelo Gemini. Sem IA, cai num ranking contextual.
import * as TMDB from './tmdb.js';
import { askGemini } from './cloud.js';

const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

function describe(m) {
  return [
    `Título: ${m.title}${m.original ? ` (original: ${m.original})` : ''} — ${m.year || 's/ano'}`,
    `Gêneros: ${m.genres.join(', ') || '—'}`,
    m.director ? `Direção: ${m.director}` : '',
    m.cast && m.cast.length ? `Elenco: ${m.cast.slice(0, 4).join(', ')}` : '',
    m.keywords && m.keywords.length ? `Palavras-chave: ${m.keywords.slice(0, 14).join(', ')}` : '',
    m.tagline ? `Slogan: ${m.tagline}` : '',
    `Sinopse: ${cut(m.overview, 520)}`,
  ].filter(Boolean).join('\n');
}

// histórico de avaliações dos dois, para a IA calibrar o gosto
function tasteText(taste, names) {
  if (!taste) return '';
  const part = (who, t) => {
    if (!t) return '';
    const l = [];
    if (t.loved && t.loved.length) l.push(`- ${who} AMOU (4–5 estrelas): ${t.loved.slice(0, 8).join('; ')}`);
    if (t.disliked && t.disliked.length) l.push(`- ${who} NÃO GOSTOU (1–2 estrelas): ${t.disliked.slice(0, 6).join('; ')}`);
    return l.join('\n');
  };
  const txt = [part(names.a, taste.a), part(names.b, taste.b)].filter(Boolean).join('\n');
  return txt ? `\nHISTÓRICO DE AVALIAÇÕES (use para calibrar o gosto de cada um; evite o que se parece com o que não gostaram):\n${txt}\n` : '';
}

/**
 * @param a,b filmes escolhidos (formato normalize)
 * @param names { a: 'Lucas', b: 'Maria Clara' }
 * @param exclude ids a evitar (já vistos pelos dois, sugestões anteriores)
 * @param taste { a: { loved: [títulos], disliked: [títulos] }, b: {...} } — vem das avaliações
 */
export async function runMerge(a, b, names, exclude = new Set(), taste = null) {
  const tv = TMDB.isTV(a.id);
  const disc = (params) => TMDB.discover(params, tv ? 'tv' : 'movie');
  const V = (n) => (tv ? Math.max(30, Math.round(n / 4)) : n); // séries têm bem menos votos no TMDB
  const [A, B] = await Promise.all([TMDB.details(a.id), TMDB.details(b.id)]);

  // ---- 1. pool de candidatos por contexto
  const pool = new Map();
  const add = (list, source, weight) => (list || []).forEach((m) => {
    if (!m || !m.poster || m.id === A.id || m.id === B.id || exclude.has(m.id)) return;
    const c = pool.get(m.id) || { m, score: 0, from: new Set() };
    c.score += weight;
    c.from.add(source);
    pool.set(m.id, c);
  });
  add(A.recommendations, 'recA', 1.2); add(A.similar, 'simA', 0.6);
  add(B.recommendations, 'recB', 1.2); add(B.similar, 'simB', 0.6);

  const sharedGenres = A.genreIds.filter((g) => B.genreIds.includes(g));
  const sharedKw = A.keywordIds.filter((k) => B.keywordIds.includes(k));
  const extra = [];
  // filmes que carregam palavras-chave dos DOIS
  if (sharedKw.length) extra.push(disc({ with_keywords: sharedKw.slice(0, 5).join('|'), sort_by: 'vote_average.desc', 'vote_count.gte': V(150) }).then((l) => add(l, 'kwBoth', 2.2)));
  // ponte: palavras-chave de A + gênero de B e vice-versa
  if (A.keywordIds.length && B.genreIds.length) extra.push(disc({ with_keywords: A.keywordIds.slice(0, 6).join('|'), with_genres: B.genreIds.slice(0, 2).join('|'), sort_by: 'popularity.desc', 'vote_count.gte': V(200) }).then((l) => add(l, 'bridgeAB', 1.4)));
  if (B.keywordIds.length && A.genreIds.length) extra.push(disc({ with_keywords: B.keywordIds.slice(0, 6).join('|'), with_genres: A.genreIds.slice(0, 2).join('|'), sort_by: 'popularity.desc', 'vote_count.gte': V(200) }).then((l) => add(l, 'bridgeBA', 1.4)));
  if (sharedGenres.length) extra.push(disc({ with_genres: sharedGenres.join(','), sort_by: 'vote_average.desc', 'vote_count.gte': V(1500), page: 1 + Math.floor(Math.random() * 3) }).then((l) => add(l, 'genres', 0.5)));
  if (A.directorId && !tv) extra.push(disc({ with_crew: A.directorId, sort_by: 'vote_average.desc', 'vote_count.gte': V(200) }).then((l) => add(l, 'dirA', 0.7)));
  if (B.directorId && !tv) extra.push(disc({ with_crew: B.directorId, sort_by: 'vote_average.desc', 'vote_count.gte': V(200) }).then((l) => add(l, 'dirB', 0.7)));
  await Promise.allSettled(extra);

  // ---- 2. ranking contextual (também é o plano B sem IA)
  const yearMid = ((A.year || 2005) + (B.year || 2005)) / 2;
  const ranked = [...pool.values()].map((c) => {
    const g = c.m.genreIds;
    const gA = g.filter((x) => A.genreIds.includes(x)).length / Math.max(1, A.genreIds.length);
    const gB = g.filter((x) => B.genreIds.includes(x)).length / Math.max(1, B.genreIds.length);
    const fromA = [...c.from].some((s) => /A$|Both|genres/.test(s));
    const fromB = [...c.from].some((s) => /B$|Both|genres/.test(s));
    let s = c.score;
    s += Math.min(gA, gB) * 1.6 + (gA + gB) * 0.4;   // precisa agradar os dois
    if (fromA && fromB) s += 1.5;                      // apareceu pelos dois lados
    s += Math.max(0, ((c.m.vote || 6) - 6.2)) * 0.5;   // qualidade
    s += Math.max(0, 1 - Math.abs((c.m.year || yearMid) - yearMid) / 40) * 0.3;
    if (c.m.votes < V(300)) s -= 0.6;
    return { ...c, s };
  }).sort((x, y) => y.s - x.s);

  const top = ranked.slice(0, 28);
  if (!top.length) throw new Error('Não encontrei candidatos para esse par.');

  // ---- 3. Gemini escolhe pelo contexto e explica
  let pick = null, ai = null;
  try {
    const W = tv ? { um: 'UMA série', o: 'a série', obra: 'série', obras: 'séries', cur: 'curador de séries de TV', vis: 'Prefira séries bem avaliadas.', ctx: 'temas, tom, ritmo, tipo de história, estilo, sensação que a série deixa' }
      : { um: 'UM filme', o: 'o filme', obra: 'filme', obras: 'filmes', cur: 'curador de cinema', vis: 'Prefira filmes bem avaliados.', ctx: 'temas, tom, ritmo, tipo de história, estilo da direção, sensação que o filme deixa' };
    const prompt = `Você é um ${W.cur} que ajuda um casal a escolher ${W.um} para assistir juntos.
${names.a} escolheu ${tv ? 'uma série' : 'um filme'} de que gosta e ${names.b} escolheu ${tv ? 'outra' : 'outro'}. Encontre, entre os CANDIDATOS, ${W.o} que melhor une o gosto dos dois.
Considere o CONTEXTO (${W.ctx}) — não apenas o gênero.
Evite escolher algo que agrade só um dos dois. ${W.vis}

${W.obra.toUpperCase()} DE ${names.a.toUpperCase()}:
${describe(A)}

${W.obra.toUpperCase()} DE ${names.b.toUpperCase()}:
${describe(B)}
${tasteText(taste, names)}
CANDIDATOS (id | título | ano | gêneros | nota | sinopse):
${top.map((c) => `${c.m.id} | ${c.m.title} | ${c.m.year || ''} | ${c.m.genres.join('/')} | ${c.m.vote || ''} | ${cut(c.m.overview, 170)}`).join('\n')}

Responda em português do Brasil, em tom natural (sem exageros nem emojis):
- pickId: id do candidato escolhido
- compat: 0 a 100, quão bem ${tv ? 'essa série' : 'esse filme'} une os dois gostos (seja honesto; pares muito diferentes merecem nota menor)
- headline: uma frase curta (até 12 palavras) resumindo por que é ${tv ? 'a série' : 'o filme'} do casal
- explanation: 3 a 4 frases citando ${names.a} e ${names.b} pelo nome e o que cada um vai reconhecer ${tv ? 'da própria série' : 'do próprio filme'}
- reasons: 3 pontos curtíssimos (até 5 palavras cada) do que conecta ${tv ? 'as séries' : 'os filmes'}
- alternatives: 2 ids de outros candidatos que também funcionariam`;
    ai = await askGemini(prompt, (Schema) => Schema.object({
      properties: {
        pickId: Schema.string(),
        compat: Schema.integer(),
        headline: Schema.string(),
        explanation: Schema.string(),
        reasons: Schema.array({ items: Schema.string() }),
        alternatives: Schema.array({ items: Schema.string() }),
      },
    }));
    pick = top.find((c) => c.m.id === String(ai.pickId)) || null;
  } catch (e) {
    console.warn('Gemini indisponível, usando ranking contextual', e);
  }

  if (!pick) {
    pick = top[0];
    ai = null;
  }
  const movie = await TMDB.details(pick.m.id);
  const altIds = ai && Array.isArray(ai.alternatives) ? ai.alternatives.map(String) : top.slice(1, 3).map((c) => c.m.id);
  const alternatives = altIds.map((id) => (pool.get(id) || {}).m).filter(Boolean).slice(0, 2);

  const result = ai ? {
    compat: Math.max(1, Math.min(100, Math.round(ai.compat))),
    headline: ai.headline,
    explanation: ai.explanation,
    reasons: (ai.reasons || []).slice(0, 3),
    ai: true,
  } : { ...explainLocal(A, B, movie, names, pick), ai: false };

  return { a: A, b: B, movie, alternatives, ...result };
}

// palavras-chave técnicas do TMDB que não dizem nada sobre a história
const JUNK_KW = /stinger|woman director|based on|sequel|remake|duringcredits|aftercredits|3d|imax|anime|live action|lgbt/i;

function explainLocal(A, B, C, names, pick) {
  const kwA = C.keywords.filter((k) => A.keywords.includes(k) && !JUNK_KW.test(k));
  const kwB = C.keywords.filter((k) => B.keywords.includes(k) && !JUNK_KW.test(k));
  const gA = C.genres.filter((g) => A.genres.includes(g));
  const gB = C.genres.filter((g) => B.genres.includes(g));
  const parts = [];
  parts.push(`${names.a} trouxe ${A.title} e ${names.b} trouxe ${B.title}.`);
  if (pick.from.has('recA') && pick.from.has('recB')) parts.push(`${C.title} aparece entre as recomendações ${TMDB.isTV(C.id) ? 'das duas séries' : 'dos dois filmes'} ao mesmo tempo.`);
  if (gA.length || gB.length) parts.push(`Tem ${(gA[0] || gB[0]).toLowerCase()}${gA[0] && gB[0] && gA[0] !== gB[0] ? ` e ${gB[0].toLowerCase()}` : ''}, o que conversa com as duas escolhas.`);
  if (kwA.length || kwB.length) parts.push(`Temas em comum: ${[...new Set([...kwA, ...kwB])].slice(0, 3).join(', ')}.`);
  if (C.director && (C.director === A.director || C.director === B.director)) parts.push(TMDB.isTV(C.id) ? `Tem a mesma criação: ${C.director}.` : `É do mesmo diretor, ${C.director}.`);
  if (C.vote) parts.push(`Nota ${String(C.vote).replace('.', ',')} no TMDB.`);
  const reasons = [
    gA[0] && gB[0] ? `${gA[0]} + ${gB[0]}` : (C.genres[0] || 'Mesmo clima'),
    kwA[0] || kwB[0] || (C.year ? `Anos ${Math.floor(C.year / 10) * 10}` : 'Bem avaliado'),
    C.vote ? `Nota ${String(C.vote).replace('.', ',')}` : 'Recomendado pelos dois',
  ];
  const compat = Math.round(Math.max(55, Math.min(92, 50 + pick.s * 6)));
  return { compat, headline: `O ponto de encontro entre ${A.title} e ${B.title}`, explanation: parts.join(' '), reasons };
}
