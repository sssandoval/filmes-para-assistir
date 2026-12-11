// Função da Vercel: lê a lista de episódios de uma série no servidor da playlist (API dos apps de IPTV).
// O navegador não consegue fazer isso direto: o site é https e o servidor da playlist é http,
// e esse servidor não deixa outros sites lerem. Aqui só passam os dados da lista (nunca o vídeo).
// Uso: /api/xtream?host=http://servidor:porta&u=USUÁRIO&p=SENHA&action=get_series_info&series_id=123

const ACTIONS = new Set(['get_series_info', 'get_series']);
// nada de endereços internos (localhost, rede privada)
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?$|\[?f[cd])/i;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { host, u, p, action, series_id: sid } = req.query || {};
  if (!ACTIONS.has(action)) return res.status(400).json({ error: 'Ação não permitida.' });
  if (!u || !p) return res.status(400).json({ error: 'Faltam usuário e senha da playlist.' });
  if (action === 'get_series_info' && !/^\d{1,10}$/.test(String(sid || ''))) return res.status(400).json({ error: 'Série inválida.' });

  let url;
  try { url = new URL('/player_api.php', String(host || '')); } catch { return res.status(400).json({ error: 'Endereço do servidor inválido.' }); }
  if (!/^https?:$/.test(url.protocol) || PRIVATE.test(url.hostname)) return res.status(400).json({ error: 'Endereço do servidor inválido.' });
  url.search = new URLSearchParams({ username: String(u), password: String(p), action, ...(sid ? { series_id: String(sid) } : {}) }).toString();

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', Accept: 'application/json' },
    });
    if (!r.ok) return res.status(502).json({ error: `O servidor da playlist respondeu ${r.status}.` });
    const body = await r.text();
    try { JSON.parse(body); } catch { return res.status(502).json({ error: 'O servidor da playlist não devolveu a lista de episódios.' }); }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(body);
  } catch (e) {
    return res.status(504).json({ error: e && e.name === 'AbortError' ? 'O servidor da playlist demorou demais para responder.' : 'Não consegui falar com o servidor da playlist.' });
  } finally {
    clearTimeout(timer);
  }
};
