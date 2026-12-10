// Filmes para Assistir — interface
import * as TMDB from './tmdb.js';
import * as Cloud from './cloud.js';
import { runMerge } from './merge.js';
import { computeStats, buildSlides, PERIODS } from './recap.js';

/* =========================================================================
   UTILS
   ========================================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const icons = () => { if (window.lucide) window.lucide.createIcons(); };
const pad2 = (n) => String(n).padStart(2, '0');
const fmtRuntime = (min) => { if (!min) return null; const h = Math.floor(min / 60), m = min % 60; return h ? `${h}h ${pad2(m)}min` : `${m}min`; };
const fmtVote = (v) => (v ? (+v).toFixed(1).replace('.', ',') : null);
const FXE = () => window.FX_ENGINE || {};
const isMobile = () => window.matchMedia('(max-width: 899px)').matches;
const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
const fmtAgo = (ts) => {
  const d = (ts - Date.now()) / 1000, a = Math.abs(d);
  if (a < 3600) return rtf.format(Math.round(d / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(d / 3600), 'hour');
  return rtf.format(Math.round(d / 86400), 'day');
};
const S = Cloud.state;
const myName = () => (S.profile && S.profile.name) || 'Você';
const partnerName = () => (S.partner && S.partner.name) || (S.couple && S.couple.names && S.couple.names[S.partnerId]) || 'Seu par';

let toastT;
function toast(msg) {
  const el = $('#toast');
  el.innerHTML = `<span>${msg}</span>`;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2800);
}

/* registro de filmes vistos pela interface (para as ações acharem o objeto) */
const registry = new Map();
function reg(m) {
  if (!m || !m.id) return m;
  const prev = registry.get(m.id);
  const merged = prev ? { ...prev, ...Object.fromEntries(Object.entries(m).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length))) } : m;
  registry.set(m.id, merged);
  return merged;
}
async function full(id) {
  const m = registry.get(id);
  if (m && m.director !== undefined && m.runtime) return m;
  return reg(await TMDB.details(id));
}

/* =========================================================================
   COMPONENTES
   ========================================================================= */
function posterHTML(mv, cls = '', size = 'w500') {
  const src = TMDB.img(mv.poster, size);
  return `<div class="poster ${cls}">
    <div class="poster__fallback"><span class="poster__ftitle">${esc(mv.title)}</span><span class="poster__fyear">${esc(mv.year || '')}</span></div>
    ${src ? `<img src="${src}" alt="Pôster de ${esc(mv.title)}" loading="lazy" decoding="async">` : ''}
  </div>`;
}

function actionButtons({ compact = true, couple = false, trailer = false } = {}) {
  return `<div class="actions">
    <button class="btn btn--watch" data-action="watch" type="button"><i data-lucide="check"></i><span>Já assisti</span></button>
    ${trailer ? '<button class="btn" data-action="trailer" type="button"><i data-lucide="play"></i><span>Trailer</span></button>'
      : `<button class="btn" data-action="details" type="button"><i data-lucide="info"></i><span>${compact ? 'Detalhes' : 'Detalhes / Onde assistir'}</span></button>`}
    <button class="btn btn--icon btn--wl" data-action="watchlist" type="button" aria-label="Quero ver"><i data-lucide="bookmark"></i></button>
    ${couple && S.couple ? '<button class="btn btn--icon btn--cl" data-action="couplelist" type="button" aria-label="Lista do casal"><i data-lucide="heart"></i></button>' : ''}
  </div>`;
}

function syncActionStates() {
  const w = S.my.watched, l = S.my.watchlist, c = S.coupleList, tw = S.their.watched;
  $$('[data-action="watch"]').forEach((b) => {
    const h = b.closest('[data-id]'); if (!h) return;
    const on = w.has(h.dataset.id);
    b.classList.toggle('is-on', on);
    const sp = b.querySelector('span'); if (sp) sp.textContent = on ? 'Assistido' : 'Já assisti';
  });
  $$('[data-action="watchlist"]').forEach((b) => {
    const h = b.closest('[data-id]'); if (!h) return;
    const on = l.has(h.dataset.id);
    b.classList.toggle('is-on', on);
    const sp = b.querySelector('span'); if (sp) sp.textContent = on ? 'Na lista' : 'Quero ver';
  });
  $$('[data-action="couplelist"]').forEach((b) => {
    const h = b.closest('[data-id]'); if (!h) return;
    b.classList.toggle('is-on', c.has(h.dataset.id));
    const sp = b.querySelector('span'); if (sp) sp.textContent = c.has(h.dataset.id) ? 'Na lista do casal' : 'Lista do casal';
  });
  $$('.reel').forEach((r) => {
    r.classList.toggle('is-seen', w.has(r.dataset.id));
    const pb = r.querySelector('.reel__partner');
    if (pb) { const on = tw.has(r.dataset.id); pb.hidden = !on; if (on) pb.textContent = `${partnerName()} já viu`; }
  });
  const n = w.size;
  ['#list-badge', '#list-badge-m'].forEach((s) => { const b = $(s); if (b) { b.textContent = n; b.hidden = !n; } });
}

/* =========================================================================
   FOTO DE PERFIL
   ========================================================================= */
const initials = (name) => String(name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

/** Conteúdo de um avatar redondo: foto, ou as iniciais quando não há foto */
function avatarInner(photo, name) {
  return photo ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer">` : esc(initials(name));
}

/** Recorta no centro, reduz para 256×256 e devolve JPEG em data URL (~15–30KB) */
function processPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) { reject(new Error('Escolha um arquivo de imagem.')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const S = 256, side = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas');
      c.width = c.height = S;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, S, S);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não consegui abrir essa imagem.')); };
    img.src = url;
  });
}

/* =========================================================================
   AUTH
   ========================================================================= */
const Auth = {
  mode: 'login',
  photo: null,
  init() {
    // foto opcional no cadastro
    const input = $('#auth-photo-input');
    $('#auth-photo-btn').addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      try { this.photo = await processPhoto(f); this.renderPhoto(); } catch (err) { this.error(err.message); }
    });
    $('#auth-photo-remove').addEventListener('click', () => { this.photo = null; this.renderPhoto(); });
    $('#auth-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]'); if (!b) return;
      this.setMode(b.dataset.mode);
    });
    $('#auth-form').addEventListener('submit', (e) => this.submit(e));
    $('#auth-google').addEventListener('click', async () => {
      this.error('');
      try { await Cloud.signInGoogle(); } catch (err) { this.error(Cloud.authErrorMessage(err)); }
    });
    $('#auth-forgot').addEventListener('click', async () => {
      const email = $('#auth-email').value.trim();
      if (!email) { this.error('Digite seu e-mail acima para receber o link.'); return; }
      try { await Cloud.resetPassword(email); this.error(''); toast('Enviamos um link para redefinir a senha.'); }
      catch (err) { this.error(Cloud.authErrorMessage(err)); }
    });
  },
  setMode(m) {
    this.mode = m;
    $$('#auth-tabs [data-mode]').forEach((x) => x.classList.toggle('is-active', x.dataset.mode === m));
    $('#auth-name-row').hidden = m !== 'signup';
    $('#auth-photo-row').hidden = m !== 'signup';
    $('#auth-submit span').textContent = m === 'signup' ? 'Criar conta' : 'Entrar';
    $('#auth-password').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    $('#auth-forgot').hidden = m === 'signup';
    this.error('');
  },
  renderPhoto() {
    const b = $('#auth-photo-btn');
    b.innerHTML = this.photo ? `<img src="${this.photo}" alt="Sua foto">` : '<i data-lucide="camera"></i>';
    b.classList.toggle('has-photo', !!this.photo);
    $('#auth-photo-label').textContent = this.photo ? 'Ficou ótima. Toque para trocar.' : 'Adicionar foto';
    $('#auth-photo-remove').hidden = !this.photo;
    icons();
  },
  error(msg) { const e = $('#auth-error'); e.textContent = msg; e.hidden = !msg; },
  async submit(e) {
    e.preventDefault();
    const name = $('#auth-name').value.trim();
    const email = $('#auth-email').value.trim();
    const pass = $('#auth-password').value;
    const btn = $('#auth-submit');
    if (this.mode === 'signup' && !name) { this.error('Como você quer ser chamado?'); return; }
    btn.disabled = true; btn.classList.add('is-loading');
    try {
      if (this.mode === 'signup') await Cloud.signUp(name, email, pass, this.photo);
      else await Cloud.signIn(email, pass);
    } catch (err) { this.error(Cloud.authErrorMessage(err)); }
    btn.disabled = false; btn.classList.remove('is-loading');
  },
  showInviteBanner(inv) {
    const b = $('#auth-invite');
    if (!inv) { b.hidden = true; return; }
    b.hidden = false;
    b.innerHTML = `<b>${esc(inv.fromName || 'Alguém')}</b> te convidou para ser par no Filmes para Assistir. Crie sua conta ou entre para aceitar.`;
    this.setMode('signup');
  },
};

/* =========================================================================
   CONVITES / CASAL
   ========================================================================= */
const PENDING_KEY = 'fpa_pending_invite';
const Invites = {
  lastCode: null,
  panel() {
    if (S.couple) {
      return `<div class="invite invite--linked">
        <p class="kicker">Casal conectado</p>
        <h3 class="invite__title">${esc(myName())} <em>&</em> ${esc(partnerName())}</h3>
        <p class="muted small">Desde ${new Date(S.couple.createdAt).toLocaleDateString('pt-BR')}. Vocês veem os vistos e listas um do outro, em tempo real.</p>
        <button class="btn btn--link btn--danger" data-invite="leave" type="button">Desfazer casal</button>
      </div>`;
    }
    const code = this.lastCode;
    const link = code ? `${location.origin}${location.pathname}#convite/${code}` : '';
    return `<div class="invite">
      <p class="kicker">Convide seu par</p>
      <h3 class="invite__title">O merge é a dois.</h3>
      <p class="muted small">Gere um convite e mande para a pessoa. Quando ela entrar pelo link (ou digitar o código), vocês viram um casal aqui e passam a ver o que o outro assiste.</p>
      ${code ? `<div class="invite__code" aria-label="Código do convite">${code.split('').map((c) => `<span>${c}</span>`).join('')}</div>
        <div class="invite__row">
          <button class="btn btn--primary" data-invite="share" type="button"><i data-lucide="send"></i><span>Enviar link</span></button>
          <button class="btn" data-invite="copy" type="button"><i data-lucide="copy"></i><span>Copiar link</span></button>
        </div>
        <p class="invite__link">${esc(link)}</p>`
        : `<button class="btn btn--primary" data-invite="create" type="button"><span>Gerar convite</span></button>`}
      <form class="invite__join" data-invite-form>
        <p class="muted small">Recebeu um código?</p>
        <div class="invite__joinrow">
          <input class="invite__input" name="code" maxlength="6" autocomplete="off" autocapitalize="characters" placeholder="ABC123" required>
          <button class="btn" type="submit">Entrar no casal</button>
        </div>
      </form>
    </div>`;
  },
  async handle(e) {
    const b = e.target.closest('[data-invite]');
    if (!b) return false;
    const act = b.dataset.invite;
    try {
      if (act === 'create') {
        b.disabled = true;
        this.lastCode = await Cloud.createInvite();
        try { localStorage.setItem('fpa_last_invite', this.lastCode); } catch { /* ok */ }
        refreshInvitePanels();
      } else if (act === 'copy' || act === 'share') {
        const link = `${location.origin}${location.pathname}#convite/${this.lastCode}`;
        const text = `${myName()} te convidou para o Filmes para Assistir. Entre por aqui: ${link}`;
        if (act === 'share' && navigator.share) {
          await navigator.share({ title: 'Filmes para Assistir', text, url: link }).catch(() => {});
        } else {
          await navigator.clipboard.writeText(link);
          toast('Link copiado');
        }
      } else if (act === 'leave') {
        if (!confirm(`Desfazer o casal com ${partnerName()}? As listas pessoais continuam salvas.`)) return true;
        await Cloud.leaveCouple();
        toast('Casal desfeito');
      }
    } catch (err) { toast(esc(err.message || 'Não deu certo')); b.disabled = false; }
    return true;
  },
  async join(code) {
    try {
      await Cloud.acceptInvite(code);
      try { localStorage.removeItem(PENDING_KEY); } catch { /* ok */ }
      toast('Pronto, vocês agora são um casal');
      const P = FXE().popcorn; if (P) P.burst(innerWidth / 2, innerHeight / 2, { count: 70, power: 1.4, spread: 2, inherit: false });
    } catch (err) { toast(esc(err.message || 'Não foi possível aceitar o convite')); }
  },
  async checkPending() {
    let code = null;
    try { code = localStorage.getItem(PENDING_KEY); } catch { /* ok */ }
    if (!code || !S.user || !S.profile) return;
    if (S.profile.coupleId) { try { localStorage.removeItem(PENDING_KEY); } catch { /* ok */ } return; }
    const inv = await Cloud.getInvite(code).catch(() => null);
    if (!inv || inv.status !== 'open' || inv.from === S.user.uid) { try { localStorage.removeItem(PENDING_KEY); } catch { /* ok */ } return; }
    if (confirm(`${inv.fromName} te convidou para ser o par dele(a) no site. Aceitar?`)) await this.join(code);
    else { try { localStorage.removeItem(PENDING_KEY); } catch { /* ok */ } }
  },
};
function refreshInvitePanels() {
  $$('[data-invite-slot]').forEach((el) => { el.innerHTML = Invites.panel(); });
  icons();
}

/* =========================================================================
   CATÁLOGO (rolo infinito aleatório)
   ========================================================================= */
const Home = {
  genre: 'all',
  feed: null,
  items: [],
  loading: false,
  query: '',
  token: 0,

  init() {
    $('#genre-chips').innerHTML = TMDB.FILTERS.map(([k, l]) => `<button class="chip-btn ${k === 'all' ? 'is-active' : ''}" data-genre="${k}" type="button">${esc(l)}</button>`).join('');
    $('#genre-chips').addEventListener('click', (e) => {
      const b = e.target.closest('.chip-btn'); if (!b) return;
      this.genre = b.dataset.genre;
      $$('.chip-btn').forEach((x) => x.classList.toggle('is-active', x === b));
      $('#search-input').value = ''; $('#search-clear').hidden = true; this.query = '';
      this.reset();
    });
    const input = $('#search-input');
    const run = debounce((v) => this.search(v), 420);
    input.addEventListener('input', () => { $('#search-clear').hidden = !input.value; run(input.value.trim()); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); this.search(input.value.trim()).then(() => this.toFeed()); } });
    $('#search-clear').addEventListener('click', () => { input.value = ''; $('#search-clear').hidden = true; this.search(''); });
    $('#intro-go').addEventListener('click', () => this.toFeed());
    $('#intro-shuffle').addEventListener('click', () => { this.reset(); toast('Novo sorteio de filmes'); });
    const G = FXE().genie;
    if (G) G.onIndex = (i) => this.onIndex(i);
    this.initPaging();
  },

  /* Celular: qualquer deslize (>= 30px) vira a "página" inteira — um filme por gesto,
     sempre completando a transição, não importa o quanto o dedo andou. */
  initPaging() {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    let sy = null, startIdx = 0;
    const tops = () => [0, ...$$('#catalog-grid .reel').map((r) => Math.round(r.getBoundingClientRect().top + window.scrollY))];
    const nearest = (list, y) => list.reduce((b, t, i) => (Math.abs(t - y) < Math.abs(list[b] - y) ? i : b), 0);
    window.addEventListener('touchstart', (e) => {
      sy = null;
      if (Router.current !== 'home' || !this.items.length) return;
      if (document.body.classList.contains('no-scroll') || e.touches.length > 1) return;
      if (e.target.closest('input, textarea, .chips, .ac__list, .sheet')) return;
      sy = e.touches[0].clientY;
      startIdx = nearest(tops(), window.scrollY);
    }, { passive: true });
    window.addEventListener('touchend', (e) => {
      if (sy === null) return;
      const dy = sy - e.changedTouches[0].clientY;
      sy = null;
      if (Math.abs(dy) < 30) return; // toque, não deslize
      const list = tops();
      const target = Math.max(0, Math.min(list.length - 1, startIdx + (dy > 0 ? 1 : -1)));
      window.scrollTo({ top: list[target], behavior: 'smooth' });
    }, { passive: true });
  },

  toFeed() {
    const first = $('#catalog-grid .reel');
    if (first) window.scrollTo({ top: first.getBoundingClientRect().top + window.scrollY, behavior: 'smooth' });
  },

  onIndex(i) {
    const c = $('#feed-counter');
    if (i < 0 || !this.items.length) c.classList.remove('show');
    else { c.innerHTML = `<b>${pad2(i + 1)}</b><span></span>${this.query ? pad2(this.items.length) : '∞'}`; c.classList.add('show'); }
    if (!this.query && i >= this.items.length - 5) this.loadMore();
  },

  async reset() {
    this.items = [];
    this.feed = new TMDB.RandomFeed(this.genre, new Set(S.my.watched.keys()));
    $('#catalog-grid').innerHTML = '';
    $('#search-status').textContent = '';
    await this.loadMore();
  },

  async loadMore() {
    if (this.loading || this.query || !this.feed) return;
    this.loading = true;
    const tok = this.token;
    try {
      const list = await this.feed.next(14);
      if (tok !== this.token) return;
      this.append(list);
    } catch (e) {
      if (!this.items.length) $('#catalog-grid').innerHTML = `<div class="empty"><p>Não consegui carregar filmes.</p><p class="muted">Confira a conexão e toque em “Sortear de novo”.</p></div>`;
    } finally { this.loading = false; }
  },

  append(list) {
    const start = this.items.length;
    list.forEach((m) => this.items.push(reg(m)));
    $('#catalog-grid').insertAdjacentHTML('beforeend', list.map((m, i) => this.reelHTML(m, start + i)).join(''));
    icons();
    syncActionStates();
    const G = FXE().genie;
    if (G) G.setItems($$('#catalog-grid .reel'), $('#view-home'));
  },

  reelHTML(mv, i) {
    const genres = (mv.genres || []).slice(0, 3).join(' / ');
    const bg = TMDB.img(mv.backdrop, 'w780') || TMDB.img(mv.poster, 'w342');
    return `<article class="card reel" data-id="${esc(mv.id)}">
      <div class="card__inner reel__frame">
        <div class="reel__bg" ${bg ? `style="background-image:url('${bg}')"` : ''}></div>
        <div class="reel__layout">
          ${posterHTML(mv, 'reel__poster', 'w780')}
          <div class="reel__text">
            <p class="reel__index"><b>${pad2(i + 1)}</b><span class="reel__seen">Já visto</span><span class="reel__partner" hidden></span></p>
            <h2 class="reel__title">${esc(mv.title)}</h2>
            ${mv.original ? `<p class="reel__orig">${esc(mv.original)}</p>` : ''}
            <dl class="reel__facts">
              ${mv.vote ? `<div><dt>Nota</dt><dd class="gold">${fmtVote(mv.vote)}</dd></div>` : ''}
              ${mv.year ? `<div><dt>Ano</dt><dd>${mv.year}</dd></div>` : ''}
              ${genres ? `<div><dt>Gênero</dt><dd>${esc(genres)}</dd></div>` : ''}
            </dl>
            ${mv.overview ? `<p class="reel__plot">${esc(mv.overview)}</p>` : ''}
            ${actionButtons()}
          </div>
        </div>
      </div>
    </article>`;
  },

  async search(q) {
    this.query = q;
    const tok = ++this.token;
    const st = $('#search-status');
    if (!q) { this.token++; this.loading = false; this.reset(); return; }
    st.innerHTML = `<span class="spinner"></span>Procurando “${esc(q)}”…`;
    try {
      const list = await TMDB.search(q);
      if (tok !== this.token) return;
      this.items = [];
      $('#catalog-grid').innerHTML = list.length ? '' : `<div class="empty"><p>Nada encontrado para “${esc(q)}”.</p></div>`;
      this.append(list);
      st.textContent = `${list.length} resultado${list.length === 1 ? '' : 's'}`;
    } catch { st.textContent = 'Sem conexão com o catálogo agora.'; }
  },
};

/* =========================================================================
   DETALHES (sheet)
   ========================================================================= */
const Sheet = {
  open(html, cls = '') {
    const sh = $('#sheet');
    $('#sheet-content').innerHTML = html;
    sh.className = 'sheet open ' + cls;
    sh.setAttribute('aria-hidden', 'false');
    document.body.classList.add('no-scroll');
    icons(); syncActionStates();
    if (window.gsap && !FXE().FX.reduced) {
      gsap.fromTo('.sheet__panel', { yPercent: 100 }, { yPercent: 0, duration: 0.5, ease: 'power4.out' });
      gsap.fromTo('.sheet__backdrop', { opacity: 0 }, { opacity: 1, duration: 0.3 });
    }
  },
  close() {
    const sh = $('#sheet');
    if (!sh.classList.contains('open')) return;
    const done = () => { sh.className = 'sheet'; sh.setAttribute('aria-hidden', 'true'); document.body.classList.remove('no-scroll'); Details.current = null; };
    if (window.gsap && !FXE().FX.reduced) {
      gsap.to('.sheet__panel', { yPercent: 100, duration: 0.3, ease: 'power3.in', onComplete: done });
      gsap.to('.sheet__backdrop', { opacity: 0, duration: 0.25 });
    } else done();
  },
};

const Details = {
  current: null,
  async open(id) {
    this.current = id;
    const base = registry.get(id);
    if (base) Sheet.open(this.html(base, true));
    try {
      const mv = await full(id);
      if (this.current !== id) return;
      if (base) { $('#sheet-content').innerHTML = this.html(mv, false); icons(); syncActionStates(); }
      else Sheet.open(this.html(mv, false));
    } catch { toast('Não consegui carregar os detalhes'); }
  },
  html(mv, loading) {
    const p = mv.providers;
    const provRow = (label, list) => list && list.length ? `<div class="prov"><span class="prov__label">${label}</span><div class="prov__logos">${list.map((x) => `<img src="${x.logo}" alt="${esc(x.name)}" title="${esc(x.name)}" loading="lazy">`).join('')}</div></div>` : '';
    const q = encodeURIComponent(mv.original || mv.title);
    return `<div class="details" data-id="${esc(mv.id)}">
      <div class="details__backdrop" style="background-image:url('${TMDB.img(mv.backdrop, 'w780') || TMDB.img(mv.poster, 'w342') || ''}')"></div>
      <div class="details__head">
        ${posterHTML(mv, 'poster--details', 'w342')}
        <div class="details__info">
          <h2 class="details__title">${esc(mv.title)}</h2>
          ${mv.original ? `<p class="details__orig">${esc(mv.original)}</p>` : ''}
          <div class="details__meta">
            ${mv.vote ? `<span class="gold">Nota ${fmtVote(mv.vote)}</span>` : ''}
            ${mv.year ? `<span>${mv.year}</span>` : ''}
            ${fmtRuntime(mv.runtime) ? `<span>${fmtRuntime(mv.runtime)}</span>` : ''}
          </div>
          <p class="details__genres">${esc((mv.genres || []).join(' · '))}</p>
        </div>
      </div>
      ${mv.tagline ? `<p class="details__tagline">“${esc(mv.tagline)}”</p>` : ''}
      <p class="details__plot">${loading ? '<span class="spinner"></span>Carregando…' : esc(mv.overview || 'Sinopse indisponível em português.')}</p>
      ${mv.director || (mv.cast && mv.cast.length) ? `<dl class="details__credits">
        ${mv.director ? `<div><dt>Direção</dt><dd>${esc(mv.director)}</dd></div>` : ''}
        ${mv.cast && mv.cast.length ? `<div><dt>Elenco</dt><dd>${esc(mv.cast.slice(0, 4).join(', '))}</dd></div>` : ''}
      </dl>` : ''}
      ${actionButtons({ couple: true, trailer: !!mv.trailer })}
      ${S.couple ? `<button class="btn btn--block btn--cl" data-action="couplelist" type="button"><i data-lucide="heart"></i><span>Lista do casal</span></button>` : ''}
      <h3 class="details__h">Onde assistir no Brasil</h3>
      ${loading ? '' : p && (p.flatrate.length || p.rent.length || p.buy.length)
        ? `${provRow('Assinatura', p.flatrate)}${provRow('Aluguel', p.rent)}${provRow('Compra', p.buy)}
           <p class="muted small">Dados do JustWatch via TMDB.</p>`
        : '<p class="muted small">Nenhum serviço de streaming informado para o Brasil agora.</p>'}
      <div class="where">
        ${p && p.link ? `<a class="where__item" href="${p.link}" target="_blank" rel="noopener"><span>Ver todas as opções<small>JustWatch / TMDB</small></span><i data-lucide="external-link"></i></a>` : ''}
        ${mv.imdbId ? `<a class="where__item" href="https://www.imdb.com/title/${mv.imdbId}/" target="_blank" rel="noopener"><span>IMDb<small>Notas, elenco e curiosidades</small></span><i data-lucide="external-link"></i></a>` : ''}
        <a class="where__item" href="https://www.google.com/search?q=${encodeURIComponent('onde assistir ' + (mv.original || mv.title) + ' ' + (mv.year || ''))}" target="_blank" rel="noopener"><span>Google<small>Busca rápida</small></span><i data-lucide="external-link"></i></a>
      </div>
    </div>`;
  },
};

/* =========================================================================
   MERGE (compartilhado em tempo real)
   ========================================================================= */
const Merge = {
  running: false,
  shownAt: 0,
  primed: false, // já desenhou uma vez? (para saber se um merge novo veio do par)
  tried: new Set(),

  render() {
    const linked = !!S.couple;
    $('#merge-gate').hidden = linked;
    $('#merge-app').hidden = !linked;
    if (!linked) { $('#merge-gate').innerHTML = `<div data-invite-slot>${Invites.panel()}</div>`; icons(); return; }
    const me = S.user.uid, pid = S.partnerId;
    const slots = [[1, me, myName()], [2, pid, partnerName()]];
    slots.forEach(([n, uid, name]) => {
      const slot = $(`.merge-slot[data-slot="${n}"]`);
      slot.dataset.uid = uid || '';
      $('.merge-slot__name', slot).textContent = name;
      const photo = uid === me ? S.profile && S.profile.photo : S.partner && S.partner.photo;
      $('.avatar', slot).innerHTML = avatarInner(photo, name);
      $('.ac__input', slot).placeholder = `Filme ${n === 1 ? 'seu' : 'de ' + name}…`;
      const pick = S.couple.picks && S.couple.picks[uid];
      const stage = $('.merge-slot__stage', slot);
      const pickId = pick ? pick.id : '';
      if (stage.dataset.pick !== pickId) {
        stage.dataset.pick = pickId;
        stage.innerHTML = pick ? `${posterHTML(reg(pick), 'poster--merge', 'w342')}<p class="merge-slot__title">${esc(pick.title)}<small>${esc(pick.year || '')}</small></p>`
          : '<div class="merge-slot__empty"><span>Nenhum filme escolhido</span></div>';
      }
    });
    const ready = slots.every(([, uid]) => S.couple.picks && S.couple.picks[uid]);
    $('#merge-btn').disabled = !ready || this.running;
    $('#merge-hint').textContent = ready ? '' : `Cada um escolhe um filme — pode ser daqui ou do celular de ${partnerName()}.`;
    const lm = S.couple.lastMerge;
    if (lm && lm.at !== this.shownAt && !this.running) {
      this.shownAt = lm.at;
      this.renderResult(lm, this.primed && lm.by !== S.user.uid);
    } else if (!lm) {
      $('#merge-result').innerHTML = '';
    }
    this.primed = true;
  },

  init() {
    $$('.merge-slot').forEach((slot) => this.bindSlot(slot));
    $('#merge-btn').addEventListener('click', (e) => this.run(e));
    $('#merge-random').addEventListener('click', async (e) => {
      const P = FXE().popcorn; if (P) P.burst(e.clientX || innerWidth / 2, e.clientY || innerHeight / 2, { count: 24 });
      const f = new TMDB.RandomFeed('all');
      const l = await f.next(6);
      await Cloud.setPick(S.user.uid, l[0]);
      await Cloud.setPick(S.partnerId, l.find((m) => !m.genreIds.some((g) => l[0].genreIds.includes(g))) || l[1]);
    });
  },

  bindSlot(slot) {
    const input = $('.ac__input', slot), list = $('.ac__list', slot);
    let items = [], tok = 0;
    const render = (arr, loading) => {
      items = arr;
      list.innerHTML = arr.map((m, i) => `<li class="ac__item" data-i="${i}"><span class="ac__thumb">${posterHTML(m, 'poster--thumb', 'w92')}</span><span class="ac__text"><b>${esc(m.title)}</b><small>${esc(m.year || '')}${m.original ? ' · ' + esc(m.original) : ''}</small></span></li>`).join('')
        + (loading ? '<li class="ac__loading"><span class="spinner"></span>buscando…</li>' : '') + (!arr.length && !loading ? '<li class="ac__loading">Nada encontrado</li>' : '');
      list.hidden = false;
    };
    const run = debounce(async (q) => {
      if (!q) { list.hidden = true; return; }
      const t = ++tok; render([], true);
      try { const r = await TMDB.search(q); if (t === tok) render(r.slice(0, 8), false); } catch { if (t === tok) render([], false); }
    }, 320);
    input.addEventListener('input', () => run(input.value.trim()));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && items[0]) { e.preventDefault(); choose(items[0]); } if (e.key === 'Escape') list.hidden = true; });
    list.addEventListener('click', (e) => { const li = e.target.closest('.ac__item'); if (li) choose(items[+li.dataset.i], e); });
    document.addEventListener('click', (e) => { if (!slot.contains(e.target)) list.hidden = true; });
    const choose = async (m, e) => {
      list.hidden = true; input.value = ''; input.blur();
      reg(m);
      const P = FXE().popcorn; if (P && e) P.burst(e.clientX, e.clientY, { count: 18 });
      if (!slot.dataset.uid) return;
      try { await Cloud.setPick(slot.dataset.uid, m); } catch { toast('Não consegui salvar a escolha'); }
    };
  },

  async run(e) {
    if (this.running) return;
    const me = S.user.uid, pid = S.partnerId;
    const a = S.couple.picks[me], b = S.couple.picks[pid];
    if (!a || !b) return;
    if (a.id === b.id) { toast('Escolham filmes diferentes'); return; }
    this.running = true;
    const btn = $('#merge-btn');
    btn.disabled = true; btn.classList.add('is-loading'); $('span', btn).textContent = 'Procurando o filme dos dois';
    const P = FXE().popcorn; if (P) P.burst(e.clientX || innerWidth / 2, e.clientY || innerHeight / 2, { count: 30 });
    const again = e.currentTarget && e.currentTarget.id === 'merge-again';
    if (!again) this.tried = new Set();
    if (S.couple.lastMerge && again) this.tried.add(S.couple.lastMerge.movie.id);
    const exclude = new Set([...this.tried, ...[...S.my.watched.keys()].filter((id) => S.their.watched.has(id))]);
    $('#merge-result').innerHTML = '';
    try {
      const [res] = await Promise.all([
        runMerge(a, b, { a: myName(), b: partnerName() }, exclude),
        FXE().FX.mergeFusion($('.merge-slot[data-slot="1"] .poster'), $('.merge-slot[data-slot="2"] .poster'), $('#merge-result')),
      ]);
      const payload = {
        a: TMDB.snapshot(res.a), b: TMDB.snapshot(res.b),
        movie: { ...TMDB.snapshot(res.movie), overview: res.movie.overview ? res.movie.overview.slice(0, 600) : '' },
        alternatives: res.alternatives.map(TMDB.snapshot),
        compat: res.compat, headline: res.headline, explanation: res.explanation, reasons: res.reasons, ai: res.ai,
      };
      reg(res.movie);
      await Cloud.saveMerge(payload);
    } catch (err) {
      console.error(err);
      toast(esc(err.message || 'O merge falhou. Tente de novo.'));
    } finally {
      this.running = false;
      btn.classList.remove('is-loading'); $('span', btn).textContent = 'Fazer merge';
      this.render();
    }
  },

  renderResult(r, fromPartner) {
    const c = reg(r.movie);
    (r.alternatives || []).forEach(reg);
    const el = $('#merge-result');
    el.innerHTML = `<article class="merge-result" data-id="${esc(c.id)}">
      <p class="merge-result__label">${fromPartner ? `${esc(partnerName())} fez um merge` : 'O filme dos dois'} · ${r.ai ? 'escolhido com Gemini' : 'escolhido pelo contexto do TMDB'}</p>
      <div class="merge-result__flow">
        <span>${posterHTML(reg(r.a), 'poster--thumb', 'w92')}</span><i>+</i>
        <span>${posterHTML(reg(r.b), 'poster--thumb', 'w92')}</span><i>=</i>
        <span>${posterHTML(c, 'poster--thumb', 'w92')}</span>
      </div>
      <div class="merge-result__grid">
        ${posterHTML(c, 'poster--result', 'w500')}
        <div class="merge-result__info">
          <h2 class="merge-result__title">${esc(c.title)}</h2>
          <p class="hero__meta">${c.vote ? `<span class="gold">Nota ${fmtVote(c.vote)}</span>` : ''}<span>${esc(c.year || '')}</span>${fmtRuntime(c.runtime) ? `<span>${fmtRuntime(c.runtime)}</span>` : ''}<span>${esc((c.genres || []).slice(0, 3).join(' / '))}</span></p>
          <div class="compat">
            <div class="compat__head"><span>Compatibilidade</span><b>${r.compat}%</b></div>
            <div class="compat__track"><div class="compat__fill" data-value="${r.compat}" style="width:${r.compat}%"></div></div>
          </div>
          ${r.headline ? `<p class="merge-result__headline">${esc(r.headline)}</p>` : ''}
          <p class="merge-result__why">${esc(r.explanation)}</p>
          <div class="reasons">${(r.reasons || []).map((x) => `<span class="reason">${esc(x)}</span>`).join('')}</div>
          ${actionButtons({ couple: true })}
          ${r.alternatives && r.alternatives.length ? `<div class="alts"><p class="kicker">Também funcionariam</p>${r.alternatives.map((m) => `<button class="alt" data-id="${esc(m.id)}" data-action="details" type="button">${posterHTML(reg(m), 'poster--thumb', 'w92')}<span>${esc(m.title)}<small>${esc(m.year || '')}</small></span></button>`).join('')}</div>` : ''}
        </div>
      </div>
      <button class="btn btn--link" id="merge-again" type="button">Outra sugestão com o mesmo par</button>
    </article>`;
    icons(); syncActionStates();
    FXE().FX.resultIn($('.merge-result', el));
    $('#merge-again').onclick = (e) => this.run(e);
    if (Router.current === 'merge') setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  },
};

/* =========================================================================
   MINHA LISTA
   ========================================================================= */
const MyList = {
  tab: 'watched',
  init() {
    $('#list-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ltab]'); if (!b) return;
      this.tab = b.dataset.ltab; this.render();
    });
  },
  render() {
    const pn = partnerName().split(/\s+/)[0];
    const tabs = [['watched', 'Vistos', S.my.watched.size], ['watchlist', 'Quero ver', S.my.watchlist.size]];
    if (S.couple) {
      tabs.push(
        ['partner', `${pn} viu`, S.their.watched.size],
        ['partnerWl', `${pn} quer ver`, S.their.watchlist.size],
        ['couple', 'Do casal', S.coupleList.size],
      );
    }
    if (!tabs.some((t) => t[0] === this.tab)) this.tab = 'watched';
    $('#list-tabs').innerHTML = tabs.map(([k, l, n]) => `<button class="seg__btn ${k === this.tab ? 'is-active' : ''}" data-ltab="${k}" type="button">${esc(l)} <span>${n}</span></button>`).join('');

    const mins = [...S.my.watched.values()].reduce((s, e) => s + ((e.movie && e.movie.runtime) || 110), 0);
    $('#list-stats').innerHTML = `
      <div class="stat"><b>${S.my.watched.size}</b><span>vistos</span></div>
      <div class="stat"><b>${Math.round(mins / 60)}h</b><span>de tela</span></div>
      <div class="stat"><b>${S.couple ? S.coupleList.size : S.my.watchlist.size}</b><span>${S.couple ? 'na lista do casal' : 'quero ver'}</span></div>`;

    const src = { watched: S.my.watched, watchlist: S.my.watchlist, partner: S.their.watched, partnerWl: S.their.watchlist, couple: S.coupleList }[this.tab];
    const arr = [...src.values()].sort((a, b) => (b.watchedAt || b.addedAt) - (a.watchedAt || a.addedAt));
    const theirs = this.tab === 'partner' || this.tab === 'partnerWl';
    const html = arr.map((e) => {
      const mv = reg(e.movie);
      const by = this.tab === 'couple' && e.addedBy ? ' por ' + esc(e.addedBy === S.user.uid ? myName() : partnerName()) : '';
      const when = e.watchedAt ? `Visto ${fmtAgo(e.watchedAt)}` : `Salvo ${fmtAgo(e.addedAt)}${by}`;
      let note = '';
      if (this.tab === 'partner' && S.my.watched.has(mv.id)) note = ' · você também viu';
      if (this.tab === 'partnerWl') {
        if (S.my.watchlist.has(mv.id)) note = ' · <b class="match">vocês dois querem ver</b>';
        else if (S.my.watched.has(mv.id)) note = ' · você já viu';
      }
      if (this.tab === 'watchlist' && S.their.watchlist.has(mv.id)) note = ` · <b class="match">${esc(pn)} também quer ver</b>`;
      const rm = { watched: 'unwatch', watchlist: 'unlist', couple: 'uncouple' }[this.tab];
      // na lista do par: salvar na minha lista e mandar para a lista do casal
      const mine = theirs
        ? `${this.tab === 'partnerWl' ? '<button class="btn btn--icon btn--wl" data-action="watchlist" type="button" aria-label="Também quero ver"><i data-lucide="bookmark"></i></button>' : ''}
           <button class="btn btn--icon btn--cl" data-action="couplelist" type="button" aria-label="Lista do casal"><i data-lucide="heart"></i></button>`
        : '';
      return `<div class="litem" data-id="${esc(mv.id)}">
        ${posterHTML(mv, 'poster--litem', 'w154')}
        <div class="litem__info"><b>${esc(mv.title)}</b><small>${esc([mv.year, fmtRuntime(mv.runtime)].filter(Boolean).join(' · '))}</small><span class="litem__when">${when}${note}</span></div>
        <div class="litem__actions">
          ${this.tab !== 'watched' && this.tab !== 'partner' ? '<button class="btn btn--icon btn--watch" data-action="watch" type="button" aria-label="Marcar como visto"><i data-lucide="check"></i></button>' : ''}
          ${mine}
          <button class="btn btn--icon" data-action="details" type="button" aria-label="Detalhes"><i data-lucide="info"></i></button>
          ${rm ? `<button class="btn btn--icon btn--danger" data-action="${rm}" type="button" aria-label="Remover"><i data-lucide="x"></i></button>` : ''}
        </div>
      </div>`;
    }).join('');
    const empty = {
      watched: 'Nenhum filme visto ainda.',
      watchlist: 'Sua lista está vazia.',
      partner: `${esc(partnerName())} ainda não marcou filmes como vistos.`,
      partnerWl: `${esc(partnerName())} ainda não salvou nada em “Quero ver”.`,
      couple: 'A lista do casal está vazia. Use o coração nos detalhes de um filme.',
    }[this.tab];
    $('#list-items').innerHTML = html || `<div class="empty"><p>${empty}</p><p class="muted">Explore o catálogo e marque o que já viu.</p></div>`;
    icons(); syncActionStates();
  },
};

/* =========================================================================
   RECAP — stories em tela cheia
   ========================================================================= */
const Recap = {
  period: 'week', who: 'me',
  idx: 0, slides: [], tween: null, paused: false, open: false,

  init() {
    $('#recap-controls').addEventListener('click', (e) => {
      const b = e.target.closest('[data-period],[data-who]'); if (!b) return;
      if (b.dataset.period) this.period = b.dataset.period;
      if (b.dataset.who) this.who = b.dataset.who;
      this.renderControls(); this.start();
    });
    $('#recap-open').addEventListener('click', () => this.start(true));
    const root = $('#stories');
    let downAt = 0, hold;
    root.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button:not(.stories__tap), a')) return;
      downAt = Date.now(); hold = setTimeout(() => this.pause(true), 220);
    });
    root.addEventListener('pointerup', (e) => {
      clearTimeout(hold);
      if (!downAt) return;
      const held = Date.now() - downAt; downAt = 0;
      if (held >= 220) { this.resume(); return; }
      if (e.target.closest('button:not(.stories__tap), a')) return;
      const r = root.getBoundingClientRect();
      if ((e.clientX - r.left) / r.width < 0.3) this.prev(); else this.next();
    });
    root.addEventListener('pointercancel', () => { clearTimeout(hold); downAt = 0; this.resume(); });
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-recap="close"]')) this.close();
      if (e.target.closest('[data-recap="replay"]')) this.go(0);
      if (e.target.closest('[data-recap="pp"]')) (this.paused ? this.resume() : this.pause());
    });
  },

  entries(who) {
    const toList = (m) => [...m.values()].filter((e) => e.movie && e.watchedAt);
    if (who === 'partner') return toList(S.their.watched);
    if (who === 'couple') {
      const all = new Map();
      [...toList(S.my.watched), ...toList(S.their.watched)].forEach((e) => { const p = all.get(e.movie.id); if (!p || e.watchedAt < p.watchedAt) all.set(e.movie.id, e); });
      return [...all.values()];
    }
    return toList(S.my.watched);
  },

  renderControls() {
    const whos = [['me', myName()]];
    if (S.couple) whos.push(['partner', partnerName()], ['couple', 'Casal']);
    if (!whos.some((w) => w[0] === this.who)) this.who = 'me';
    $('#recap-controls').innerHTML = `
      <div class="seg seg--small">${Object.entries(PERIODS).map(([k, p]) => `<button class="seg__btn ${k === this.period ? 'is-active' : ''}" data-period="${k}" type="button">${p.label}</button>`).join('')}</div>
      <div class="seg seg--small">${whos.map(([k, l]) => `<button class="seg__btn ${k === this.who ? 'is-active' : ''}" data-who="${k}" type="button">${esc(l)}</button>`).join('')}</div>`;
    const s = computeStats(this.entries(this.who), this.period);
    $('#recap-list').innerHTML = s.movies.length
      ? s.movies.slice(0, 12).map((m) => `<div class="mini" data-id="${esc(m.id)}">${posterHTML(reg(m), 'poster--mini', 'w92')}<div><b>${esc(m.title)}</b><small>${esc([m.year, fmtRuntime(m.runtime)].filter(Boolean).join(' · '))}</small></div></div>`).join('')
      : '<p class="muted small">Nenhum filme no período.</p>';
  },

  async start(forceOpen) {
    const entries = this.entries(this.who);
    const cmp = S.couple ? { mine: this.entries('me'), theirs: this.entries('partner') } : null;
    const s = computeStats(entries, this.period, cmp);
    let rec = null;
    try {
      const seen = new Set([...S.my.watched.keys(), ...S.their.watched.keys()]);
      const params = { sort_by: 'vote_average.desc', 'vote_count.gte': 900, page: 1 + Math.floor(Math.random() * 4) };
      if (s.topGenre) params.with_genres = s.topGenre;
      const l = (await TMDB.discover(params)).filter((m) => !seen.has(m.id) && m.poster);
      rec = l.length ? reg(l[Math.floor(Math.random() * Math.min(6, l.length))]) : null;
    } catch { /* sem recomendação */ }
    this.slides = buildSlides(s, { who: this.who, name: myName(), partnerName: partnerName(), rec });
    const root = $('#stories');
    root.innerHTML = `
      <div class="stories__bars">${this.slides.map(() => '<span class="sbar"><i></i></span>').join('')}</div>
      <div class="stories__top">
        <span class="stories__brand">Recap</span>
        <span class="stories__range">${esc(PERIODS[this.period].label)}</span>
        <button class="stories__btn" data-recap="pp" type="button" aria-label="Pausar"><i data-lucide="pause"></i></button>
        <button class="stories__btn stories__close" data-recap="close" type="button" aria-label="Fechar"><i data-lucide="x"></i></button>
      </div>
      ${this.slides.map((sl) => `<section class="w-slide ${sl.theme}">${sl.html}</section>`).join('')}
      <button class="stories__tap stories__tap--prev" type="button" aria-label="Anterior"></button>
      <button class="stories__tap stories__tap--next" type="button" aria-label="Próximo"></button>`;
    icons(); syncActionStates();
    if (isMobile() || forceOpen) this.setOpen(true);
    this.go(0);
  },

  setOpen(on) {
    this.open = on;
    document.body.classList.toggle('recap-open', on && isMobile());
  },
  close() { this.stop(); this.setOpen(false); },
  stop() { if (this.tween) this.tween.kill(); this.tween = null; },

  go(i) {
    this.idx = Math.max(0, Math.min(this.slides.length - 1, i));
    this.paused = false;
    const secs = $$('#stories .w-slide');
    secs.forEach((s, k) => s.classList.toggle('is-active', k === this.idx));
    const bars = $$('#stories .sbar i');
    bars.forEach((b, k) => { b.style.transform = `scaleX(${k < this.idx ? 1 : 0})`; });
    $('#stories').dataset.theme = this.slides[this.idx] ? this.slides[this.idx].theme : '';
    const slide = secs[this.idx];
    FXE().FX.slideIn(slide);
    $$('[data-count]', slide).forEach((el) => FXE().FX.countUp(el, +el.dataset.count, { duration: 1.5, suffix: el.dataset.suffix || '', decimals: +(el.dataset.decimals || 0) }));
    this.updatePP();
    this.stop();
    if (!window.gsap) return;
    this.tween = gsap.fromTo(bars[this.idx], { scaleX: 0 }, { scaleX: 1, duration: 6.5, ease: 'none', onComplete: () => { if (this.idx < this.slides.length - 1) this.next(); } });
    if (this.idx === 1) {
      const P = FXE().popcorn;
      setTimeout(() => { if (P && this.idx === 1) { const r = $('#stories').getBoundingClientRect(); P.burst(r.left + r.width / 2, r.top + r.height * 0.45, { count: 40, power: 1.1, spread: 1.8, inherit: false }); } }, 1100);
    }
  },
  next() { if (this.idx < this.slides.length - 1) this.go(this.idx + 1); },
  prev() { this.go(this.idx - 1); },
  pause(hold) { this.paused = true; if (this.tween) this.tween.pause(); this.updatePP(); if (hold) $('#stories').classList.add('is-held'); },
  resume() { this.paused = false; if (this.tween) this.tween.resume(); this.updatePP(); $('#stories').classList.remove('is-held'); },
  updatePP() {
    const b = $('[data-recap="pp"]'); if (!b) return;
    b.innerHTML = `<i data-lucide="${this.paused ? 'play' : 'pause'}"></i>`;
    icons();
  },
};

/* =========================================================================
   CONTA
   ========================================================================= */
function photoBlockHTML() {
  const photo = S.profile && S.profile.photo;
  return `<button class="account__avatar ${photo ? 'has-photo' : ''}" id="acc-photo-btn" type="button" aria-label="${photo ? 'Trocar foto' : 'Adicionar foto'}">
      ${photo ? `<img src="${esc(photo)}" alt="Sua foto" referrerpolicy="no-referrer">` : `<span>${esc(initials(myName()))}</span>`}
      <i class="account__cam" data-lucide="camera"></i>
    </button>
    <div class="account__photo-actions">
      <button class="btn btn--sm" id="acc-photo-change" type="button">${photo ? 'Trocar foto' : 'Adicionar foto'}</button>
      ${photo ? '<button class="btn btn--link btn--danger" id="acc-photo-remove" type="button">Remover foto</button>' : ''}
    </div>`;
}

function bindPhotoBlock() {
  const input = $('#acc-photo-input');
  const pick = () => input.click();
  $('#acc-photo-btn').addEventListener('click', pick);
  $('#acc-photo-change').addEventListener('click', pick);
  const rm = $('#acc-photo-remove');
  if (rm) rm.addEventListener('click', async () => {
    try { await Cloud.setPhoto(null); toast('Foto removida'); } catch { toast('Não consegui remover a foto'); }
  });
}

function refreshAccountPhoto() {
  const box = $('#acc-photo');
  if (!box) return;
  box.innerHTML = photoBlockHTML();
  icons(); bindPhotoBlock();
}

function openAccount() {
  Sheet.open(`<div class="account">
    <div class="account__photo" id="acc-photo">${photoBlockHTML()}</div>
    <input type="file" id="acc-photo-input" accept="image/*" hidden>
    <p class="kicker">Sua conta</p>
    <h2 class="account__name">${esc(myName())}</h2>
    <p class="muted small">${esc(S.user.email || '')}</p>
    <form class="account__rename" id="rename-form">
      <input name="name" maxlength="40" value="${esc(myName())}" aria-label="Seu nome">
      <button class="btn btn--sm" type="submit">Salvar nome</button>
    </form>
    <div data-invite-slot>${Invites.panel()}</div>
    <div class="account__foot">
      <button class="btn install-btn" type="button" data-own-pop ${window.__deferredPrompt ? '' : 'hidden'}>Instalar app</button>
      <button class="btn btn--link" id="logout-btn" type="button">Sair da conta</button>
    </div>
    ${/iphone|ipad|ipod/i.test(navigator.userAgent) ? '<p class="muted small">No iPhone: Compartilhar → Adicionar à Tela de Início para usar como app.</p>' : ''}
  </div>`, 'sheet--account');
  $('#rename-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await Cloud.rename(e.target.name.value); toast('Nome atualizado'); } catch { toast('Não consegui salvar'); }
  });
  $('#logout-btn').addEventListener('click', async () => { Sheet.close(); await Cloud.logout(); });
  bindPhotoBlock();
  $('#acc-photo-input').addEventListener('change', async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const data = await processPhoto(f);
      await Cloud.setPhoto(data);
      toast('Foto atualizada');
      const P = FXE().popcorn; const b = $('#acc-photo-btn'); if (P && b) P.burstFromElement(b, { count: 30 });
    } catch (err) { toast(esc(err.message || 'Não consegui salvar a foto')); }
  });
}

/* =========================================================================
   ROUTER
   ========================================================================= */
const Router = {
  current: null,
  views: ['home', 'recap', 'merge', 'list'],
  fromHash() {
    const h = location.hash.replace('#', '');
    const m = h.match(/^convite\/([A-Za-z0-9]{6})$/);
    if (m) {
      try { localStorage.setItem(PENDING_KEY, m[1].toUpperCase()); } catch { /* ok */ }
      history.replaceState(null, '', '#home');
      return 'home';
    }
    return this.views.includes(h) ? h : 'home';
  },
  go(name) {
    if (!S.user) return;
    if (name === this.current) return;
    const prev = this.current;
    this.current = name;
    if (prev === 'recap') Recap.close();
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === name));
    $$('[data-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === name));
    if (location.hash.replace('#', '') !== name) history.replaceState(null, '', '#' + name);
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.body.dataset.view = name;
    document.documentElement.classList.toggle('snap', name === 'home');
    const G = FXE().genie; if (G) G.setActive(name === 'home');
    const F = FXE().field; if (F) F.setActive(name === 'home');
    if (name !== 'home') $('#feed-counter').classList.remove('show');
    if (name === 'recap') { Recap.renderControls(); Recap.start(); }
    if (name === 'list') MyList.render();
    if (name === 'merge') Merge.render();
    if (window.ScrollTrigger) setTimeout(() => ScrollTrigger.refresh(), 60);
    FXE().FX.viewIn($(`.view[data-view="${name}"]`));
  },
};

/* =========================================================================
   AÇÕES (delegação) + PIPOCA EM QUALQUER TOQUE
   ========================================================================= */
function pop(e, el, opts) {
  const P = FXE().popcorn; if (!P) return;
  if (e && e.clientX) P.burst(e.clientX, e.clientY, opts); else if (el) P.burstFromElement(el, opts);
}

async function onClick(e) {
  if (await Invites.handle(e)) return;
  const btn = e.target.closest('[data-action]');
  if (!btn) {
    const big = e.target.closest('.reel__poster, .merge-slot__stage .poster, .w-rec, .poster--details, .poster--result');
    if (big) { pop(e, big, { count: 34, power: 1.1 }); return; }
    const ctl = e.target.closest('.btn:not([data-own-pop]), .chip-btn, .seg__btn, .topnav__link, .bnav__item, .me-btn');
    if (ctl) { pop(e, ctl, { count: 16, power: 0.85 }); return; }
    // toque em qualquer área livre da tela também estoura pipoca
    if (!e.target.closest('input, textarea, select, label, a, .sheet__panel, #stories, .ac__list') && e.clientX) {
      pop(e, null, { count: 14, power: 0.8 });
    }
    return;
  }
  const host = btn.closest('[data-id]');
  const id = host && host.dataset.id;
  if (!id) return;
  const action = btn.dataset.action;
  const base = registry.get(id);

  try {
    if (action === 'details') { Details.open(id); return; }
    if (action === 'trailer') { const m = await full(id); if (m.trailer) window.open(m.trailer, '_blank', 'noopener'); return; }
    if (action === 'watch') {
      if (S.my.watched.has(id)) { await Cloud.unmarkWatched(id); toast(`<b>${esc(base ? base.title : 'Filme')}</b> saiu dos vistos`); return; }
      pop(e, btn, { count: 40, power: 1.15 });
      const m = await full(id); // duração e direção entram no recap
      await Cloud.markWatched(m);
      toast(`<b>${esc(m.title)}</b> entrou no seu recap${S.couple ? ` — ${esc(partnerName())} vai ver` : ''}`);
      return;
    }
    if (action === 'watchlist') {
      if (S.my.watchlist.has(id)) { await Cloud.removeWatchlist(id); toast('Saiu da sua lista'); return; }
      pop(e, btn, { count: 28 });
      await Cloud.addWatchlist(base || await full(id));
      toast(`<b>${esc((base || {}).title || 'Filme')}</b> está na sua lista`);
      return;
    }
    if (action === 'couplelist') {
      if (!S.couple) { toast('Convide seu par para ter a lista do casal'); return; }
      if (S.coupleList.has(id)) { await Cloud.removeCoupleList(id); toast('Saiu da lista do casal'); return; }
      pop(e, btn, { count: 34 });
      await Cloud.addCoupleList(base || await full(id));
      toast(`Na lista do casal — ${esc(partnerName())} vai ver`);
      return;
    }
    if (action === 'unwatch') await Cloud.unmarkWatched(id);
    if (action === 'unlist') await Cloud.removeWatchlist(id);
    if (action === 'uncouple') await Cloud.removeCoupleList(id);
  } catch (err) {
    console.error(err);
    toast('Não consegui salvar. Confira a conexão.');
  }
}

/* =========================================================================
   PWA
   ========================================================================= */
function initPWA() {
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); window.__deferredPrompt = e;
    $$('.install-btn').forEach((b) => { b.hidden = false; });
  });
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('.install-btn'); if (!b || !window.__deferredPrompt) return;
    window.__deferredPrompt.prompt(); await window.__deferredPrompt.userChoice; window.__deferredPrompt = null;
    $$('.install-btn').forEach((x) => { x.hidden = true; });
  });
}

/* =========================================================================
   BOOT
   ========================================================================= */
let booted = false;
function showApp(signedIn) {
  document.body.classList.toggle('signed-out', !signedIn);
  document.body.classList.remove('booting');
  if (!signedIn) {
    Router.current = null;
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === 'auth'));
    document.body.dataset.view = 'auth';
    document.documentElement.classList.remove('snap');
    const G = FXE().genie; if (G) G.setActive(false);
    if (FXE().field) FXE().field.setActive(false);
    if (FXE().authField) FXE().authField.setActive(true);
    let code = null; try { code = localStorage.getItem(PENDING_KEY); } catch { /* ok */ }
    Auth.showInviteBanner(null);
    if (code) Cloud.getInvite(code).then((inv) => Auth.showInviteBanner(inv)).catch(() => Auth.showInviteBanner({ fromName: 'Alguém' }));
    return;
  }
  if (FXE().authField) FXE().authField.setActive(false);
  if (!booted) { booted = true; Home.reset(); }
  Router.current = null;
  Router.go(Router.fromHash());
}

function boot() {
  FXE().init && FXE().init();
  Auth.init(); Home.init(); Merge.init(); MyList.init(); Recap.init();
  initPWA();
  Router.fromHash(); // guarda convite do link antes do login

  document.addEventListener('click', onClick);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { Sheet.close(); if (Recap.open) Recap.close(); }
    if (Router.current === 'recap' && !$('#sheet').classList.contains('open')) {
      if (e.key === 'ArrowRight') Recap.next();
      if (e.key === 'ArrowLeft') Recap.prev();
    }
  });
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-invite-form]'); if (!f) return;
    e.preventDefault(); Invites.join(f.code.value);
  });
  $$('[data-close]').forEach((el) => el.addEventListener('click', () => Sheet.close()));
  $('#me-btn').addEventListener('click', openAccount);
  window.addEventListener('hashchange', () => Router.go(Router.fromHash()));
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.poster')) e.target.remove(); }, true);

  try { Invites.lastCode = localStorage.getItem('fpa_last_invite'); } catch { /* ok */ }

  Cloud.on((what) => {
    if (what === 'auth') {
      showApp(!!S.user);
      if (!S.user) booted = false;
      return;
    }
    if (what === 'profile') {
      const mb = $('#me-btn');
      mb.innerHTML = avatarInner(S.profile && S.profile.photo, myName());
      mb.classList.toggle('has-photo', !!(S.profile && S.profile.photo));
      refreshAccountPhoto();
      if (Router.current === 'merge') Merge.render();
      Invites.checkPending();
    }
    if (what === 'couple') {
      if (S.couple && Invites.lastCode) { Invites.lastCode = null; try { localStorage.removeItem('fpa_last_invite'); } catch { /* ok */ } }
      refreshInvitePanels();
      if (Router.current === 'merge') Merge.render();
    }
    syncActionStates();
    if (Router.current === 'list') MyList.render();
    if (Router.current === 'recap' && (what === 'my' || what === 'their') && !Recap.open) Recap.renderControls();
  });
}

boot();
