// Vercel Serverless Function — baixa uma playlist .m3u informada pelo próprio usuário
// e devolve só as entradas de filmes (sem canais ao vivo/séries e sem logos), para caber
// no limite de resposta. Nada é salvo. O link chega no corpo (POST), não na URL, para as
// credenciais não aparecerem nos logs de acesso.

const MAX_DOWNLOAD = 80 * 1024 * 1024; // 80 MB
const TIMEOUT_MS = 25000;
const VIDEO_EXT = /\.(mp4|mkv|avi|m4v|mov|webm|mpg|mpeg)(\?|$)/i;

// bloqueia endereços internos (evita que a função seja usada para acessar a rede da Vercel)
function isBlockedHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true;
  if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [+m[1], +m[2]];
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return true;
  }
  return false;
}

// mantém só pares #EXTINF + URL que parecem filmes; remove tvg-logo (links longos)
function onlyMovies(text) {
  const lines = text.split(/\r?\n/);
  const out = ['#EXTM3U'];
  let info = null, count = 0;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) { info = line.replace(/\s*tvg-logo="[^"]*"/i, ''); continue; }
    if (line.startsWith('#')) continue;
    if (!/^https?:\/\//i.test(line)) { info = null; continue; }
    const name = info ? (info.match(/tvg-name="([^"]*)"/i) || [])[1] || info.slice(info.lastIndexOf(',') + 1) : '';
    const group = info ? (info.match(/group-title="([^"]*)"/i) || [])[1] || '' : '';
    const isSeries = /\/series\//i.test(line) || /\bS\d{1,2}\s?E\d{1,3}\b/i.test(name) || /s[ée]ries?/i.test(group);
    const isLive = /\/live\//i.test(line) || (/\.(ts|m3u8)(\?|$)/i.test(line) && !/\/movie\//i.test(line));
    const isMovie = /\/movie\//i.test(line) || VIDEO_EXT.test(line) || /(filme|movie|vod)/i.test(group);
    if (!isSeries && !isLive && isMovie) {
      out.push(info || `#EXTINF:-1,${decodeURIComponent(line.split('/').pop())}`);
      out.push(line);
      count++;
    }
    info = null;
  }
  return { text: out.join('\n'), count };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'Use POST.' }); return; }

  let url = req.body && (typeof req.body === 'string' ? JSON.parse(req.body || '{}').url : req.body.url);
  let target;
  try { target = new URL(String(url || '').trim()); } catch { res.status(400).json({ error: 'Link inválido.' }); return; }
  if (!/^https?:$/.test(target.protocol)) { res.status(400).json({ error: 'O link precisa começar com http:// ou https://' }); return; }
  if (isBlockedHost(target.hostname)) { res.status(400).json({ error: 'Esse endereço não é permitido.' }); return; }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(target.href, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (FilmesParaAssistir playlist import)', Accept: '*/*' } });
    if (!r.ok) { res.status(502).json({ error: `O servidor da playlist respondeu ${r.status}.` }); return; }
    const len = +(r.headers.get('content-length') || 0);
    if (len > MAX_DOWNLOAD) { res.status(413).json({ error: 'Playlist grande demais (mais de 80 MB).' }); return; }

    // lê com limite de tamanho
    const reader = r.body.getReader();
    const chunks = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_DOWNLOAD) { ctrl.abort(); res.status(413).json({ error: 'Playlist grande demais (mais de 80 MB).' }); return; }
      chunks.push(value);
    }
    const text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    if (!/#EXTM3U|#EXTINF/i.test(text.slice(0, 200000))) { res.status(422).json({ error: 'O link não parece ser uma playlist .m3u.' }); return; }
    const { text: movies, count } = onlyMovies(text);
    if (!count) { res.status(422).json({ error: 'A playlist não tem filmes (só canais ou séries).' }); return; }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Movie-Count', String(count));
    res.status(200).send(movies);
  } catch (e) {
    const msg = e && e.name === 'AbortError' ? 'O servidor da playlist demorou demais para responder.' : 'Não consegui baixar a playlist desse link.';
    res.status(504).json({ error: msg });
  } finally {
    clearTimeout(timer);
  }
};
