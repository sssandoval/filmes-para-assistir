// Filmes para Assistir — interface
import * as TMDB from './tmdb.js';
import * as Cloud from './cloud.js';
import { runMerge } from './merge.js';
import { computeStats, computeTVStats, buildSlides, PERIODS, renderShareImage, periodInfo, archive } from './recap.js';
import { computeAchievements, computeTracks } from './achievements.js';
import { Playlist } from './playlist.js';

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
const isTV = TMDB.isTV;
/** dados do item: filmes em S (S.my, S.their, S.coupleList), séries em S.tv (mesmo formato) */
const ST = (id) => (isTV(id) ? S.tv : S);
/** estado do casal (match/merge) do tipo atual: filmes no documento do casal, séries em S.tv.couple */
const CS = () => (Kind.tv ? S.tv.couple : S.couple) || {};
/** palavras do tipo atual (filme/série) */
const W = () => (Kind.tv
  ? { one: 'série', pl: 'séries', um: 'uma série', o: 'a série', Um: 'Uma série', O: 'A série', da: 'da série', no: 'na', cap: 'Série', seu: 'sua', noite: 'série da noite', escolhido: 'escolhida', nenhum: 'Nenhuma série escolhida', outro: 'outra' }
  : { one: 'filme', pl: 'filmes', um: 'um filme', o: 'o filme', Um: 'Um filme', O: 'O filme', da: 'do filme', no: 'no', cap: 'Filme', seu: 'seu', noite: 'filme da noite', escolhido: 'escolhido', nenhum: 'Nenhum filme escolhido', outro: 'outro' });
/** catálogo e lista mostram filmes OU séries; a escolha fica salva no aparelho */
const Kind = {
  cur: (() => { try { return localStorage.getItem('fpa_kind') === 'tv' ? 'tv' : 'movie'; } catch { return 'movie'; } })(),
  get tv() { return this.cur === 'tv'; },
  store() { return this.tv ? S.tv : S; },
  set(k) {
    if (k === this.cur) return;
    this.cur = k;
    try { localStorage.setItem('fpa_kind', k); } catch { /* ok */ }
    this.apply();
    Home.switchKind();
    if (Router.current === 'list') MyList.render();
    if (Router.current === 'merge') Casal.render();
    if (Router.current === 'recap') { Recap.renderControls(); Recap.start(); }
    syncActionStates();
  },
  apply() {
    const tv = this.tv;
    document.body.classList.toggle('kind-tv', tv);
    $$('.logo__a').forEach((el) => { el.textContent = tv ? 'Séries' : 'Filmes'; });
    $$('.topbar .logo').forEach((el) => el.setAttribute('aria-label', `${tv ? 'Séries' : 'Filmes'} para Assistir — início`));
    const t = $('#intro-title'); if (t) t.innerHTML = `${tv ? 'Séries' : 'Filmes'}<br><em>para assistir</em>`;
    const l = $('#intro-lede'); if (l) l.textContent = tv
      ? 'Uma série por tela, em ordem aleatória. Marque o que já viu, o que está assistindo e continue de onde parou.'
      : 'Um filme por tela, em ordem aleatória. Mexa nas pipocas, role devagar e marque o que já viu.';
    const si = $('#search-input'); if (si) si.placeholder = tv ? 'Buscar uma série — Breaking Bad, Dark…' : 'Buscar um título — Interestelar, Batman…';
    const sl = $('#search-label'); if (sl) sl.textContent = tv ? 'Buscar série' : 'Buscar filme';
    const rt = $('#recap-title'); if (rt) rt.innerHTML = `Sua temporada<br><em>em ${tv ? 'séries' : 'filmes'}</em>`;
    $$('[data-kindset]').forEach((b) => { const on = b.dataset.kindset === this.cur; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
    document.title = `${tv ? 'Séries' : 'Filmes'} para Assistir`;
  },
};
const myName = () => (S.profile && S.profile.name) || 'Você';
const partnerName = () => (S.partner && S.partner.name) || (S.couple && S.couple.names && S.couple.names[S.partnerId]) || 'Seu par';

let toastT;
function toast(msg, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${msg}</span>${action ? `<button class="toast__btn" type="button">${esc(action.label)}</button>` : ''}`;
  el.classList.toggle('has-action', !!action);
  if (action) $('.toast__btn', el).onclick = () => { el.classList.remove('show'); action.run(); };
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), action ? 6500 : 2800);
}
/** variáveis para o título caber na coluna: palavra mais longa (--lw) e tamanho total (--tl) */
const titleVars = (t) => {
  const s = String(t || '');
  const lw = Math.max(4, ...s.split(/\s+/).map((w) => w.length));
  return `--lw:${lw};--tl:${Math.max(8, s.length)}`;
};
/** Janela de confirmação no visual do site (substitui o confirm() nativo). Resolve true/false. */
function confirmBox({ title, text = '', ok = 'Confirmar', cancel = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const el = document.createElement('div');
    el.className = 'cbox';
    el.innerHTML = `<div class="cbox__backdrop"></div>
      <div class="cbox__panel" role="alertdialog" aria-modal="true" aria-labelledby="cbox-title" aria-describedby="cbox-text">
        <h3 class="cbox__title" id="cbox-title">${title}</h3>
        ${text ? `<p class="cbox__text" id="cbox-text">${text}</p>` : ''}
        <div class="cbox__actions">
          <button class="btn" data-cbox="0" type="button" data-own-pop>${esc(cancel)}</button>
          <button class="btn ${danger ? 'btn--solid-danger' : 'btn--primary'}" data-cbox="1" type="button" data-own-pop>${esc(ok)}</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    let done = false;
    const close = (v) => {
      if (done) return; done = true;
      document.removeEventListener('keydown', onKey, true);
      el.classList.remove('in'); el.classList.add('out');
      setTimeout(() => { el.remove(); if (prevFocus && prevFocus.focus) prevFocus.focus(); }, 220);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(document.activeElement !== el.querySelector('[data-cbox="0"]')); }
      if (e.key === 'Tab') { // mantém o foco dentro da janela
        const b = [...el.querySelectorAll('button')]; const i = b.indexOf(document.activeElement);
        e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('[data-cbox]');
      if (b) close(b.dataset.cbox === '1');
      else if (e.target.classList.contains('cbox__backdrop')) close(false);
    });
    requestAnimationFrame(() => { el.classList.add('in'); el.querySelector('[data-cbox="1"]').focus(); });
  });
}

const starsHTML = (n) => `<span class="stars">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;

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
  // castPeople só existe quando os detalhes completos já vieram do TMDB (o que está salvo na lista não tem elenco)
  if (m && m.full) return m;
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
  const each = (sel, fn) => $$(sel).forEach((b) => { const h = b.closest('[data-id]'); if (h) fn(b, h.dataset.id, ST(h.dataset.id)); });
  each('[data-action="watch"]', (b, id, st) => {
    const on = st.my.watched.has(id);
    b.classList.toggle('is-on', on);
    const sp = b.querySelector('span'); if (sp) sp.textContent = on ? (isTV(id) ? 'Assistida' : 'Assistido') : 'Já assisti';
  });
  each('[data-action="watchlist"]', (b, id, st) => {
    const on = st.my.watchlist.has(id);
    b.classList.toggle('is-on', on);
    const sp = b.querySelector('span'); if (sp) sp.textContent = on ? 'Na lista' : 'Quero ver';
  });
  each('[data-action="couplelist"]', (b, id, st) => {
    const on = st.coupleList.has(id);
    b.classList.toggle('is-on', on);
    const sp = b.querySelector('span'); if (sp) sp.textContent = on ? 'Na lista do casal' : 'Lista do casal';
  });
  $$('.reel').forEach((r) => {
    const id = r.dataset.id, st = ST(id);
    r.classList.toggle('is-seen', st.my.watched.has(id));
    const pb = r.querySelector('.reel__partner');
    if (pb) { const on = st.their.watched.has(id); pb.hidden = !on; if (on) pb.textContent = `${partnerName()} já viu`; }
    const pr = r.querySelector('.reel__prog');
    if (pr) { const p = isTV(id) && S.tv.my.progress.get(id); pr.hidden = !p || st.my.watched.has(id); if (p) pr.textContent = `Assistindo · T${p.season} E${p.episode}`; }
  });
  addPlayButtons();
  const k = Kind.store().my;
  const n = k.watched.size + (Kind.tv ? k.progress.size : 0);
  ['#list-badge', '#list-badge-m'].forEach((s) => { const b = $(s); if (b) { b.textContent = n; b.hidden = !n; } });
}

/* =========================================================================
   FOTO DE PERFIL
   ========================================================================= */
const initials = (name) => String(name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

/** Botão da conta no canto superior direito: só a sua foto, ou a dos dois quando há um casal ativo */
function renderMeBtn() {
  const mb = $('#me-btn');
  const myPhoto = S.profile && S.profile.photo;
  const linked = !!(S.couple && S.partnerId);
  mb.classList.toggle('is-couple', linked);
  if (linked) {
    const theirPhoto = S.partner && S.partner.photo;
    mb.innerHTML = `<span class="me-btn__av${myPhoto ? ' has-photo' : ''}">${avatarInner(myPhoto, myName())}</span>`
      + `<span class="me-btn__av${theirPhoto ? ' has-photo' : ''}">${avatarInner(theirPhoto, partnerName())}</span>`;
    mb.classList.remove('has-photo');
    mb.setAttribute('aria-label', `Sua conta — ${myName()} e ${partnerName()}`);
  } else {
    mb.innerHTML = avatarInner(myPhoto, myName());
    mb.classList.toggle('has-photo', !!myPhoto);
    mb.setAttribute('aria-label', 'Sua conta e convites');
  }
}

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
        <div class="couple-pair" aria-hidden="true">
          <span class="couple-pair__av">${avatarInner(S.profile && S.profile.photo, myName())}</span>
          <span class="couple-pair__av">${avatarInner(S.partner && S.partner.photo, partnerName())}</span>
        </div>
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
        if (!(await confirmBox({ title: `Desfazer o casal com ${esc(partnerName())}?`, text: 'Vocês deixam de ver as listas um do outro e o Match, o Merge e o diário ficam indisponíveis. As listas pessoais continuam salvas.', ok: 'Desfazer casal', danger: true }))) return true;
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
    if (await confirmBox({ title: `${esc(inv.fromName)} te convidou`, text: 'Aceitar o convite e virar um casal no Filmes para Assistir? Vocês vão ver o que o outro assiste e liberar o Match e o Merge.', ok: 'Aceitar convite', cancel: 'Agora não' })) await this.join(code);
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

  renderChips() {
    const list = Kind.tv ? TMDB.FILTERS_TV : TMDB.FILTERS;
    $('#genre-chips').innerHTML = list.map(([k, l]) => `<button class="chip-btn ${String(k) === String(this.genre) ? 'is-active' : ''}" data-genre="${k}" type="button">${esc(l)}</button>`).join('');
  },
  /** troca filmes ↔ séries: novo sorteio, gêneros do tipo, busca limpa */
  switchKind() {
    this.genre = 'all'; this.query = ''; this.token++; this.loading = false;
    this.renderChips();
    ContStrip.render();
    $('#search-input').value = ''; $('#search-clear').hidden = true;
    this.scroller.scrollTo({ top: 0, behavior: 'auto' });
    this.reset();
  },
  init() {
    this.renderChips();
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
    $('#intro-shuffle').addEventListener('click', () => { this.reset(); toast(Kind.tv ? 'Novo sorteio de séries' : 'Novo sorteio de filmes'); });
    this.scroller = $('#home-scroller');
    const G = FXE().genie;
    if (G) { G.setScroller(this.scroller); G.onIndex = (i) => this.onIndex(i); }
    // cada filme = altura exata da área de rolagem (acompanha barra do Safari, rotação etc.)
    const setH = () => {
      const h = this.scroller.clientHeight;
      if (!h) return;
      this.scroller.style.setProperty('--feed-h', h + 'px');
      if (G) G.measure();
    };
    if ('ResizeObserver' in window) new ResizeObserver(setH).observe(this.scroller);
    window.addEventListener('resize', setH);
    setH();
    this.initPaging();
  },

  /** posições de encaixe dentro da área de rolagem: abertura + cada filme */
  snapTops() {
    const feed = $('#catalog-grid');
    // topo mais alto que a tela (ex.: com a noite agendada): o fim dele também é uma parada,
    // senão "Sortear de novo" e os gêneros ficariam escondidos (pularia direto para o 1º título)
    const introEnd = feed.offsetTop - this.scroller.clientHeight;
    return [0, ...(introEnd > 24 ? [introEnd] : []), ...$$('#catalog-grid .reel').map((r) => feed.offsetTop + r.offsetTop)];
  },

  /* O encaixe é nativo (um filme por gesto, sempre completo). Só um caso precisa de ajuda:
     arrastar DEVAGAR e pouco — aí o nativo voltaria para o mesmo filme, então completamos
     a passagem. Deslizes rápidos ficam 100% com o navegador (é o mais fluido). */
  initPaging() {
    const sc = this.scroller;
    let sy = null, st = 0, startIdx = 0;
    const nearest = (list, y) => list.reduce((b, t, i) => (Math.abs(t - y) < Math.abs(list[b] - y) ? i : b), 0);
    sc.addEventListener('touchstart', (e) => {
      sy = null;
      if (!this.items.length || e.touches.length > 1) return;
      if (e.target.closest('input, textarea')) return; // toque x arrasto é decidido pela distância
      sy = e.touches[0].clientY; st = performance.now();
      startIdx = nearest(this.snapTops(), sc.scrollTop);
    }, { passive: true });
    sc.addEventListener('touchend', (e) => {
      if (sy === null) return;
      const dy = sy - e.changedTouches[0].clientY;
      const v = Math.abs(dy) / Math.max(1, performance.now() - st); // px/ms
      sy = null;
      if (Math.abs(dy) < 40) return;                       // foi um toque
      const list = this.snapTops();
      const target = Math.max(0, Math.min(list.length - 1, startIdx + (dy > 0 ? 1 : -1)));
      if (v > 0.35 || Math.abs(dy) > sc.clientHeight * 0.45) {
        // "flick" ou passou da metade: o nativo completa. Rede de segurança: se depois que
        // o nativo terminar ainda estivermos no mesmo filme, completamos a passagem.
        setTimeout(() => {
          if (sy === null && nearest(this.snapTops(), sc.scrollTop) === startIdx) sc.scrollTo({ top: list[target], behavior: 'smooth' });
        }, 520);
        return;
      }
      sc.scrollTo({ top: list[target], behavior: 'smooth' }); // arrasto curto e devagar
    }, { passive: true });

    // ---- computador: um filme por giro da roda / gesto do trackpad
    let lock = false, acc = 0, lastWheel = 0;
    const page = (dir) => {
      const list = this.snapTops();
      const idx = nearest(list, sc.scrollTop);
      const target = Math.max(0, Math.min(list.length - 1, idx + dir));
      if (target !== idx) sc.scrollTo({ top: list[target], behavior: 'smooth' });
    };
    sc.addEventListener('wheel', (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // zoom / rolagem lateral
      // coluna "Continuar assistindo" com rolagem própria: a roda rola a lista enquanto houver o que rolar
      const own = e.target.closest('.cont-strip__row');
      if (own && own.scrollHeight > own.clientHeight + 2) {
        const atTop = own.scrollTop <= 0, atEnd = own.scrollTop + own.clientHeight >= own.scrollHeight - 2;
        if ((e.deltaY < 0 && !atTop) || (e.deltaY > 0 && !atEnd)) return;
      }
      e.preventDefault();
      const now = performance.now();
      if (lock) { lastWheel = now; return; } // ignora a inércia do trackpad do mesmo gesto
      if (now - lastWheel > 250) acc = 0;
      lastWheel = now;
      acc += e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
      if (Math.abs(acc) < 24) return;
      page(acc > 0 ? 1 : -1);
      acc = 0; lock = true;
      // destrava quando o gesto termina (sem eventos da roda por um instante)
      const release = () => { if (performance.now() - lastWheel > 160) lock = false; else setTimeout(release, 60); };
      setTimeout(release, 420);
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if (Router.current !== 'home' || e.target.closest('input, textarea') || $('#sheet').classList.contains('open') || $('.cbox')) return;
      const dir = { ArrowDown: 1, PageDown: 1, ' ': 1, ArrowUp: -1, PageUp: -1 }[e.key];
      if (!dir) return;
      e.preventDefault();
      page(dir);
    });
  },

  toFeed() {
    const feed = $('#catalog-grid'), first = $('#catalog-grid .reel');
    if (first) this.scroller.scrollTo({ top: feed.offsetTop + first.offsetTop, behavior: 'smooth' });
  },

  onIndex(i) {
    const c = $('#feed-counter');
    if (i < 0 || !this.items.length) c.classList.remove('show');
    else { c.innerHTML = `<b>${pad2(i + 1)}</b><span></span>${this.query ? pad2(this.items.length) : '∞'}`; c.classList.add('show'); }
    if (!this.query && i >= this.items.length - 5) this.loadMore();
  },

  async reset() {
    this.items = [];
    const st = Kind.store().my;
    this.feed = new TMDB.RandomFeed(this.genre, new Set(st.watched.keys()), Kind.cur);
    $('#catalog-grid').innerHTML = '';
    $('#search-status').textContent = '';
    await this.loadMore();
  },

  async loadMore() {
    if (this.loading || this.query || !this.feed) return;
    this.loading = true;
    const tok = this.token;
    try {
      const feed = this.feed;
      const list = await feed.next(14);
      if (tok !== this.token || feed !== this.feed) return;
      this.append(list);
    } catch (e) {
      if (!this.items.length) $('#catalog-grid').innerHTML = `<div class="empty"><p>Não consegui carregar ${Kind.tv ? 'séries' : 'filmes'}.</p><p class="muted">Confira a conexão e toque em “Sortear de novo”.</p></div>`;
    } finally { this.loading = false; }
  },

  append(list) {
    const start = this.items.length;
    list.forEach((m) => this.items.push(reg(m)));
    $('#catalog-grid').insertAdjacentHTML('beforeend', list.map((m, i) => this.reelHTML(m, start + i)).join(''));
    icons();
    syncActionStates();
    fillSeasons();
    const G = FXE().genie;
    if (G) G.setItems($$('#catalog-grid .reel'), $('#view-home'));
  },

  reelHTML(mv, i) {
    const genres = (mv.genres || []).slice(0, 3).join(' / ');
    const bg = TMDB.img(mv.backdrop, 'w780') || TMDB.img(mv.poster, 'w342');
    const tv = isTV(mv.id);
    return `<article class="card reel" data-id="${esc(mv.id)}">
      <div class="card__inner reel__frame">
        <div class="reel__bg" ${bg ? `style="background-image:url('${bg}')"` : ''}></div>
        <div class="reel__layout">
          ${posterHTML(mv, 'reel__poster', 'w780')}
          <div class="reel__text">
            <p class="reel__index"><b>${pad2(i + 1)}</b><span class="reel__seen">${tv ? 'Assistida' : 'Já visto'}</span>${tv ? '<span class="reel__prog" hidden></span>' : ''}<span class="reel__partner" hidden></span></p>
            <h2 class="reel__title fit-title" style="${titleVars(mv.title)}">${esc(mv.title)}</h2>
            ${mv.original ? `<p class="reel__orig">${esc(mv.original)}</p>` : ''}
            <dl class="reel__facts">
              ${mv.vote ? `<div><dt>Nota</dt><dd class="gold">${fmtVote(mv.vote)}</dd></div>` : ''}
              ${mv.year ? `<div><dt>${tv ? 'Estreia' : 'Ano'}</dt><dd>${mv.year}</dd></div>` : ''}
              ${genres ? `<div><dt>Gênero</dt><dd>${esc(genres)}</dd></div>` : ''}
              ${tv ? seasonsFact(mv) : ''}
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
      const list = await TMDB.search(q, Kind.cur);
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
/* =========================================================================
   CONTINUAR ASSISTINDO — faixa no topo do catálogo de séries, com o play do próximo episódio
   ========================================================================= */
const ContStrip = {
  pending: new Set(), // séries cujo próximo episódio ainda está sendo descoberto
  done: new Set(),    // já buscamos e mesmo assim não sabemos (sem temporadas no TMDB)
  /** próximo episódio depois de onde parou: pela playlist (o que dá para tocar) ou pelas temporadas do TMDB */
  nextOf(show, p) {
    const sh = Playlist.findShow(show);
    const full = registry.get(show.id);
    const bySeasons = full && full.seasons && full.seasons.some((x) => x.n > 0) ? Episodes.next(full, p.season, p.episode) : undefined;
    if (sh && sh.eps.length) {
      const after = sh.eps.filter((x) => x[0] > 0 && (x[0] > p.season || (x[0] === p.season && x[1] > p.episode)))
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
      if (after) {
        // a playlist pode pular episódios: se o TMDB diz que o próximo é outro, vale o do TMDB (sem link)
        if (bySeasons && (bySeasons.s !== after[0] || bySeasons.e !== after[1])) return { ...bySeasons, url: null };
        return { s: after[0], e: after[1], url: after[2] ? Playlist.episodeUrl(sh, after[0], after[1]) : null };
      }
    }
    if (bySeasons !== undefined) return bySeasons ? { ...bySeasons, url: sh ? Playlist.episodeUrl(sh, bySeasons.s, bySeasons.e) : null } : null;
    return undefined; // ainda não sabemos
  },
  /** busca o que falta (temporadas no TMDB, episódios da playlist pela API) e redesenha */
  resolve(show) {
    if (this.pending.has(show.id)) return;
    this.pending.add(show.id);
    const jobs = [];
    if (!(registry.get(show.id) || {}).seasons) jobs.push(full(show.id).catch(() => null));
    if (!Playlist.findShow(show) && Playlist.hasShow(show)) jobs.push(Playlist.ensureShow(show).catch(() => null));
    Promise.all(jobs).then(() => { this.done.add(show.id); this.render(); });
  },
  render() {
    const box = $('#cont-strip');
    if (!box) return;
    const list = Kind.tv && S.user ? [...S.tv.my.progress.values()].filter((e) => e.movie).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 12) : [];
    box.parentElement.classList.toggle('has-cont', !!list.length);
    if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
    const pn = partnerName().split(/\s+/)[0];
    const cards = list.map((p) => {
      const show = p.movie;
      if (!registry.get(show.id)) reg(show);
      const nx = this.nextOf(show, p);
      const sh = Playlist.findShow(show);
      // série da playlist pela API ainda sem episódios carregados, ou próximo episódio desconhecido: busca e redesenha
      const needPl = !sh && Playlist.hasShow(show);
      if ((nx === undefined || needPl) && !this.done.has(show.id)) this.resolve(show);
      const loading = (nx === undefined || needPl) && !this.done.has(show.id);
      const tp = S.couple ? S.tv.their.progress.get(show.id) : null;
      // igual à Minha lista: o play principal CONTINUA o episódio onde parou
      const cur = sh ? Playlist.episodeUrl(sh, p.season, p.episode) : null;
      const main = cur
        ? `<button class="btn btn--sm btn--watchnow" data-action="continue" data-s="${p.season}" data-e="${p.episode}" type="button" data-own-pop><i data-lucide="play"></i><span>Continuar T${p.season} E${p.episode}</span></button>`
        : `<button class="btn btn--sm" data-action="episodes" type="button"><i data-lucide="list-video"></i><span>Episódios</span></button>`;
      // e, menor, o próximo (para quando já terminou o atual)
      let second = '';
      if (nx && nx.url) second = `<button class="btn btn--sm btn--link cont-card__next" data-action="continue" data-s="${nx.s}" data-e="${nx.e}" type="button" data-own-pop><i data-lucide="skip-forward"></i><span>Próximo: T${nx.s} E${nx.e}</span></button>`;
      else if (nx === null) second = `<button class="btn btn--sm btn--link cont-card__next" data-action="watch" type="button"><i data-lucide="check"></i><span>Terminei a série</span></button>`;
      const info = loading ? '<span class="spinner"></span>'
        : nx === null ? 'Era o último episódio'
          : nx && !nx.url ? `Próximo: T${nx.s} E${nx.e} · fora da playlist`
            : !cur && sh ? 'Esse episódio não está na playlist' : '';
      const act = main + second;
      return `<article class="cont-card" data-id="${esc(show.id)}">
        <button class="cont-card__poster" data-action="episodes" type="button" aria-label="Temporadas e episódios de ${esc(show.title)}">${posterHTML(show, 'poster--thumb', 'w154')}</button>
        <div class="cont-card__info">
          <b title="${esc(show.title)}">${esc(show.title)}</b>
          <span>Parou em T${p.season} · E${p.episode}</span>
          ${p.epName ? `<small title="${esc(p.epName)}">${esc(p.epName)}</small>` : ''}
          ${info ? `<small>${info}</small>` : ''}
          ${tp ? `<small class="cont-card__partner">${esc(pn)} está em T${tp.season} E${tp.episode}</small>` : ''}
          <div class="cont-card__act">${act}</div>
        </div>
      </article>`;
    }).join('');
    box.hidden = false;
    box.innerHTML = `<p class="kicker cont-strip__k">Continuar assistindo <span>${list.length}</span></p><div class="cont-strip__row">${cards}</div>`;
    icons();
  },
};

/* catálogo de séries: "Temporadas" vem de uma busca por série (guardada no aparelho) */
function seasonsFact(mv) {
  const n = mv.nSeasons || TMDB.seasonsKnown(mv.id);
  if (n === 0) return '';
  return `<div class="reel__ns" ${n ? '' : 'hidden'}><dt>Temporadas</dt><dd data-nseasons="${esc(mv.id)}" ${n ? 'data-done' : ''}>${n || ''}</dd></div>`;
}
let nsRunning = 0;
function fillSeasons() {
  const todo = $$('[data-nseasons]:not([data-done]):not([data-busy])');
  todo.forEach((dd) => {
    if (nsRunning >= 4) return;
    nsRunning++;
    dd.dataset.busy = '1';
    const id = dd.dataset.nseasons;
    TMDB.seasonsCount(id).then((n) => {
      $$(`[data-nseasons="${id}"]`).forEach((el) => {
        el.dataset.done = '1';
        el.textContent = n;
        const box = el.closest('.reel__ns'); if (box) box.hidden = !n;
      });
      const mv = registry.get(id); if (mv && n) mv.nSeasons = mv.nSeasons || n;
    }).catch(() => { delete dd.dataset.busy; dd.dataset.done = '1'; })
      .finally(() => { nsRunning--; fillSeasons(); });
  });
}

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
    // esvazia o conteúdo ao fechar (para o trailer parar de tocar)
    const done = () => { sh.className = 'sheet'; sh.setAttribute('aria-hidden', 'true'); document.body.classList.remove('no-scroll'); Details.current = null; $('#sheet-content').innerHTML = ''; };
    if (window.gsap && !FXE().FX.reduced) {
      gsap.to('.sheet__panel', { yPercent: 100, duration: 0.3, ease: 'power3.in', onComplete: done });
      gsap.to('.sheet__backdrop', { opacity: 0, duration: 0.25 });
    } else done();
  },
};

const Details = {
  current: null,
  /** toca o trailer do YouTube dentro da janela de detalhes */
  async playTrailer(m) {
    const key = (/[?&]v=([\w-]{6,})/.exec(m.trailer || '') || [])[1];
    if (!key) { window.open(m.trailer, '_blank', 'noopener'); return; }
    if (this.current !== m.id || !$('#sheet-content .details')) { await this.open(m.id); }
    const host = $('#sheet-content .details');
    if (!host) return;
    let box = $('.trailer', host);
    if (!box) {
      host.insertAdjacentHTML('afterbegin', `<div class="trailer"><iframe src="https://www.youtube-nocookie.com/embed/${key}?autoplay=1&rel=0&playsinline=1&modestbranding=1" title="Trailer de ${esc(m.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe><button class="trailer__close btn btn--sm" type="button" data-trailer-close>Fechar trailer</button></div>`);
      box = $('.trailer', host);
      box.querySelector('[data-trailer-close]').onclick = () => box.remove();
    }
    $('#sheet .sheet__panel').scrollTo({ top: 0, behavior: 'smooth' });
  },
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
    if (isTV(mv.id)) return this.tvHtml(mv, loading);
    return `<div class="details" data-id="${esc(mv.id)}">
      <div class="details__backdrop" style="background-image:url('${TMDB.img(mv.backdrop, 'w780') || TMDB.img(mv.poster, 'w342') || ''}')"></div>
      <div class="details__head">
        ${posterHTML(mv, 'poster--details', 'w342')}
        <div class="details__info">
          <h2 class="details__title fit-title" style="${titleVars(mv.title)}">${esc(mv.title)}</h2>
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
        ${mv.director ? `<div><dt>Direção</dt><dd>${mv.directorId ? personLink(mv.directorId, mv.director, 'director') : esc(mv.director)}</dd></div>` : ''}
        ${mv.cast && mv.cast.length ? `<div><dt>Elenco</dt><dd>${mv.castPeople && mv.castPeople.length
          ? mv.castPeople.slice(0, 4).map((c) => personLink(c.id, c.name, 'cast')).join(', ')
          : esc(mv.cast.slice(0, 4).join(', '))}</dd></div>` : ''}
      </dl>` : ''}
      ${playBlockHTML(mv)}
      ${actionButtons({ couple: true, trailer: !!mv.trailer })}
      ${S.couple ? `<button class="btn btn--block btn--cl" data-action="couplelist" type="button"><i data-lucide="heart"></i><span>Lista do casal</span></button>` : ''}
      ${S.couple ? `<button class="btn btn--block" data-action="schedule" type="button"><i data-lucide="calendar-plus"></i><span>Agendar noite de filme</span></button>` : ''}
      ${rateBlockHTML(mv)}
      ${whereHTML(mv, loading)}
    </div>`;
  },

  /** detalhes de uma série: temporadas, onde parou, episódios */
  tvHtml(mv, loading) {
    const years = mv.year ? (mv.lastYear && mv.lastYear !== mv.year ? `${mv.year}–${mv.status === 'Em exibição' ? '' : mv.lastYear}` : `${mv.year}${mv.status === 'Em exibição' ? '–' : ''}`) : '';
    const people = (list, role) => list.map((c) => personLink(c.id, c.name, role, 'tv')).join(', ');
    return `<div class="details details--tv" data-id="${esc(mv.id)}">
      <div class="details__backdrop" style="background-image:url('${TMDB.img(mv.backdrop, 'w780') || TMDB.img(mv.poster, 'w342') || ''}')"></div>
      <div class="details__head">
        ${posterHTML(mv, 'poster--details', 'w342')}
        <div class="details__info">
          <p class="details__kind">Série${mv.status ? ` · ${esc(mv.status)}` : ''}</p>
          <h2 class="details__title fit-title" style="${titleVars(mv.title)}">${esc(mv.title)}</h2>
          ${mv.original ? `<p class="details__orig">${esc(mv.original)}</p>` : ''}
          <div class="details__meta">
            ${mv.vote ? `<span class="gold">Nota ${fmtVote(mv.vote)}</span>` : ''}
            ${years ? `<span>${years}</span>` : ''}
            ${mv.nSeasons ? `<span>${mv.nSeasons} temporada${mv.nSeasons > 1 ? 's' : ''}</span>` : ''}
            ${mv.nEpisodes ? `<span>${mv.nEpisodes} ep.</span>` : ''}
          </div>
          <p class="details__genres">${esc((mv.genres || []).join(' · '))}</p>
        </div>
      </div>
      ${mv.tagline ? `<p class="details__tagline">“${esc(mv.tagline)}”</p>` : ''}
      <p class="details__plot">${loading ? '<span class="spinner"></span>Carregando…' : esc(mv.overview || 'Sinopse indisponível em português.')}</p>
      ${(mv.creators && mv.creators.length) || (mv.castPeople && mv.castPeople.length) || (mv.networks && mv.networks.length) ? `<dl class="details__credits">
        ${mv.creators && mv.creators.length ? `<div><dt>Criação</dt><dd>${people(mv.creators.slice(0, 3), 'director')}</dd></div>` : ''}
        ${mv.castPeople && mv.castPeople.length ? `<div><dt>Elenco</dt><dd>${people(mv.castPeople.slice(0, 4), 'cast')}</dd></div>` : ''}
        ${mv.networks && mv.networks.length ? `<div><dt>Canal</dt><dd>${esc(mv.networks.slice(0, 3).join(', '))}</dd></div>` : ''}
      </dl>` : ''}
      ${loading ? '' : tvProgressHTML(mv)}
      ${actionButtons({ couple: true, trailer: !!mv.trailer })}
      ${S.couple ? `<button class="btn btn--block btn--cl" data-action="couplelist" type="button"><i data-lucide="heart"></i><span>Lista do casal</span></button>` : ''}
      ${rateBlockHTML(mv)}
      ${whereHTML(mv, loading)}
    </div>`;
  },
};

/** "Onde assistir no Brasil" + links externos (filmes e séries) */
function whereHTML(mv, loading) {
  const p = mv.providers;
  const provRow = (label, list) => list && list.length ? `<div class="prov"><span class="prov__label">${label}</span><div class="prov__logos">${list.map((x) => `<img src="${x.logo}" alt="${esc(x.name)}" title="${esc(x.name)}" loading="lazy">`).join('')}</div></div>` : '';
  const imdb = mv.imdbId ? `<a class="where__item" href="https://www.imdb.com/title/${mv.imdbId}/" target="_blank" rel="noopener"><span>IMDb<small>Notas, elenco e curiosidades</small></span><i data-lucide="external-link"></i></a>` : '';
  return `<h3 class="details__h">Onde assistir no Brasil</h3>
      ${loading ? '' : p && (p.flatrate.length || p.rent.length || p.buy.length)
        ? `${provRow('Assinatura', p.flatrate)}${provRow('Aluguel', p.rent)}${provRow('Compra', p.buy)}
           <p class="muted small">Dados do JustWatch via TMDB.</p>`
        : '<p class="muted small">Nenhum serviço de streaming informado para o Brasil agora.</p>'}
      <div class="where">
        ${p && p.link ? `<a class="where__item" href="${p.link}" target="_blank" rel="noopener"><span>Ver todas as opções<small>JustWatch / TMDB</small></span><i data-lucide="external-link"></i></a>` : ''}
        ${imdb}
        <a class="where__item" href="https://www.google.com/search?q=${encodeURIComponent('onde assistir ' + (mv.original || mv.title) + ' ' + (mv.year || ''))}" target="_blank" rel="noopener"><span>Google<small>Busca rápida</small></span><i data-lucide="external-link"></i></a>
      </div>`;
}

/** bloco "onde parei" de uma série: continuar, escolher episódio, progresso do par */
function tvProgressHTML(mv) {
  const p = S.tv.my.progress.get(mv.id);
  const tp = S.couple ? S.tv.their.progress.get(mv.id) : null;
  const done = S.tv.my.watched.has(mv.id);
  let sh = Playlist.findShow(mv);
  const inPl = !!sh || Playlist.hasShow(mv);
  if (!sh && inPl) {
    // baixa os episódios (API) e redesenha o bloco quando chegarem
    Playlist.ensureShow(mv).then((x) => { if (x) refreshDetailsPlay(); }).catch((err) => {
      const el = $('#sheet-content [data-tvprog] .tvprog__from'); if (el) el.textContent = err.message;
    });
    sh = { eps: [], pending: true };
  }
  const url = p && sh && !sh.pending ? Playlist.episodeUrl(sh, p.season, p.episode) : null;
  const pn = partnerName().split(/\s+/)[0];
  const ep = (x) => `T${x.season} · E${x.episode}`;
  const nEps = sh ? sh.eps.length : 0;
  return `<div class="tvprog" data-tvprog>
    ${p ? `<p class="kicker">Você parou em</p>
      <p class="tvprog__now"><b>${ep(p)}</b>${p.epName ? `<span>${esc(p.epName)}</span>` : ''}</p>`
      : `<p class="kicker">${done ? 'Você já assistiu' : sh ? 'Na sua playlist' : 'Episódios'}</p>`}
    <div class="tvprog__row">
      ${url ? `<button class="btn btn--primary btn--watchnow" data-action="continue" data-s="${p.season}" data-e="${p.episode}" type="button" data-own-pop><i data-lucide="play"></i><span>Continuar ${ep(p).replace(' · ', ' ')}</span></button>` : ''}
      ${!p && sh ? `<button class="btn btn--primary btn--watchnow" data-action="episodes" type="button"><i data-lucide="play"></i><span>Assistir</span></button>` : ''}
      <button class="btn" data-action="episodes" type="button"><i data-lucide="list-video"></i><span>${p || sh ? 'Temporadas e episódios' : 'Marcar onde parei'}</span></button>
    </div>
    ${sh && sh.pending ? '<p class="tvprog__from"><span class="spinner"></span>Buscando os episódios na sua playlist…</p>'
      : sh ? `<p class="tvprog__from">${nEps} episódio${nEps === 1 ? '' : 's'} na sua playlist</p>`
      : Playlist.entries.length || Playlist.series.length ? '<p class="tvprog__from">Essa série não está na sua playlist — dá para marcar onde parou mesmo assim.</p>' : ''}
    ${!sh && Playlist.site ? '<button class="btn btn--link" data-action="site" type="button">Assistir no meu site</button>' : ''}
    ${tp ? `<p class="tvprog__partner">${esc(pn)} parou em <b>${ep(tp)}</b>${tp.epName ? ` — ${esc(tp.epName)}` : ''}</p>` : ''}
    ${p ? '<button class="btn btn--link btn--danger" data-action="unprogress" type="button">Não estou mais assistindo</button>' : ''}
  </div>`;
}

/* =========================================================================
   DROPDOWN — menu de opções no estilo do site (no lugar do <select> nativo)
   ========================================================================= */
const openDropdowns = new Set();
document.addEventListener('pointerdown', (e) => { openDropdowns.forEach((d) => { if (!d.root.contains(e.target)) d.close(); }); });

class Dropdown {
  /** opções: [{ value, label, count?, group? }] */
  constructor(root, { icon, label, onChange }) {
    Object.assign(this, { root, icon, label, onChange, options: [], value: null });
    root.innerHTML = `<button class="dd__btn" type="button" aria-haspopup="listbox" aria-expanded="false">
        <i data-lucide="${icon}"></i><span class="dd__txt"><span class="dd__kick">${esc(label)}</span><span class="dd__val"></span></span><i data-lucide="chevron-down" class="dd__chev"></i>
      </button>
      <div class="dd__menu" role="listbox" aria-label="${esc(label)}" tabindex="-1"></div>`;
    this.btn = $('.dd__btn', root); this.menu = $('.dd__menu', root);
    this.btn.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
    this.btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.open(); }
    });
    this.menu.addEventListener('click', (e) => {
      const o = e.target.closest('.dd__opt'); if (!o) return;
      this.pick(o.dataset.v);
    });
    this.menu.addEventListener('keydown', (e) => this.key(e));
  }
  get isOpen() { return this.root.classList.contains('is-open'); }
  set(options, value) {
    this.options = options; this.value = value;
    const cur = options.find((o) => o.value === value) || options[0];
    $('.dd__val', this.root).textContent = cur ? cur.label : '';
    this.btn.classList.toggle('is-set', !!cur && cur !== options[0]);
    let lastGroup = null, i = 0;
    this.menu.innerHTML = options.map((o) => {
      const head = o.group && o.group !== lastGroup ? `<p class="dd__group">${esc(o.group)}</p>` : '';
      lastGroup = o.group || lastGroup;
      const on = o.value === value;
      return `${head}<button class="dd__opt ${on ? 'is-on' : ''}" type="button" role="option" aria-selected="${on}" data-v="${esc(o.value)}" style="--i:${i++}" tabindex="-1">
        <span class="dd__label">${esc(o.label)}</span>
        ${o.count != null ? `<span class="dd__count">${o.count}</span>` : ''}
        <i data-lucide="check" class="dd__check"></i>
      </button>`;
    }).join('');
    icons();
  }
  open() {
    openDropdowns.forEach((d) => d !== this && d.close());
    this.root.classList.add('is-open'); this.btn.setAttribute('aria-expanded', 'true');
    openDropdowns.add(this);
    const on = $('.dd__opt.is-on', this.menu) || $('.dd__opt', this.menu);
    if (on) { on.focus({ preventScroll: true }); this.menu.scrollTop = Math.max(0, on.offsetTop - this.menu.clientHeight / 2); }
    // se o menu passar da tela (ou ficar atrás da barra de baixo), rola a página até ele aparecer inteiro
    // se não der para rolar o bastante (lista curta), o menu encolhe e rola por dentro
    this.menu.style.maxHeight = '';
    requestAnimationFrame(() => {
      const r = this.menu.getBoundingClientRect();
      const bnav = $('.bnav'), bottom = bnav && bnav.offsetParent ? bnav.getBoundingClientRect().top : window.innerHeight;
      const over = r.bottom + 12 - bottom;
      if (over <= 0) return;
      const canScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight - window.scrollY);
      const by = Math.min(over, canScroll);
      if (by > 0) window.scrollBy({ top: by, behavior: FXE().FX.reduced ? 'auto' : 'smooth' });
      if (over > by) this.menu.style.maxHeight = Math.max(170, r.height - (over - by)) + 'px';
    });
  }
  close(focusBtn) {
    if (!this.isOpen) return;
    this.root.classList.remove('is-open'); this.btn.setAttribute('aria-expanded', 'false');
    openDropdowns.delete(this);
    if (focusBtn) this.btn.focus({ preventScroll: true });
  }
  pick(v) {
    this.close(true);
    if (v === this.value) return;
    this.value = v;
    this.onChange(v);
  }
  key(e) {
    const opts = $$('.dd__opt', this.menu), i = opts.indexOf(document.activeElement);
    const go = (n) => { const o = opts[(n + opts.length) % opts.length]; if (o) { o.focus(); o.scrollIntoView({ block: 'nearest' }); } };
    if (e.key === 'ArrowDown') { e.preventDefault(); go(i + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); go(i - 1); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(opts.length - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); this.close(true); }
    else if (e.key === 'Tab') this.close();
    else if (e.key === 'Enter' || e.key === ' ') { if (i >= 0) { e.preventDefault(); this.pick(opts[i].dataset.v); } }
  }
}

/* =========================================================================
   EPISÓDIOS — escolher temporada/episódio, abrir o link da playlist e salvar onde parou
   ========================================================================= */
const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const fmtDay = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS_SHORT[m - 1]} ${y}`; };
const Episodes = {
  id: null, show: null, season: null, eps: [], tk: 0, stk: 0,
  get isOpen() { return !!$('#sheet-content .eps'); },
  /** próximo episódio depois de (s, e), pelas contagens das temporadas */
  next(show, s, e) {
    const seasons = (show.seasons || []).filter((x) => x.n > 0);
    const cur = seasons.find((x) => x.n === s);
    if (cur && e < cur.count) return { s, e: e + 1 };
    const nx = seasons.find((x) => x.n > s);
    return nx ? { s: nx.n, e: 1 } : null;
  },
  async open(id, season) {
    const tk = ++this.tk;
    this.id = id;
    const base = registry.get(id) || (S.tv.my.progress.get(id) || S.tv.my.watched.get(id) || S.tv.my.watchlist.get(id) || {}).movie || { title: 'Série' };
    Sheet.open(`<div class="eps" data-id="${esc(id)}">${this.headHTML(base, null)}<p class="muted"><span class="spinner"></span>Carregando temporadas…</p></div>`);
    $('#sheet .sheet__panel').scrollTop = 0;
    let show;
    try { show = await full(id); } catch { if (tk === this.tk) toast('Não consegui carregar a série'); return; }
    if (tk !== this.tk || !this.isOpen) return;
    Details.current = null;
    this.show = show;
    this.loadErr = '';
    if (!Playlist.findShow(show) && Playlist.hasShow(show)) {
      const msg = $('#sheet-content .eps .muted'); if (msg) msg.innerHTML = '<span class="spinner"></span>Buscando os episódios na sua playlist…';
      try { await Playlist.ensureShow(show); } catch (err) { if (tk === this.tk) this.loadErr = err.message || 'Não consegui buscar os episódios na playlist.'; }
      if (tk !== this.tk || !this.isOpen) return;
    }
    const seasons = show.seasons || [];
    const p = S.tv.my.progress.get(id);
    const first = seasons.find((x) => x.n > 0) || seasons[0];
    this.season = season != null ? +season : p && seasons.some((x) => x.n === p.season) ? p.season : first ? first.n : null;
    this.renderShell();
    if (this.season != null) await this.loadSeason(this.season);
  },
  headHTML(show, sh) {
    const n = sh ? sh.eps.length : 0;
    return `<div class="eps__head">
      <button class="btn btn--link filmo__back" type="button" data-eps-back><i data-lucide="arrow-left"></i><span>${esc(show.title)}</span></button>
      <p class="kicker">Temporadas e episódios</p>
      <h2 class="invite__title">${esc(show.title)}</h2>
      ${show.seasons ? `<p class="eps__sub">${show.nSeasons || show.seasons.filter((x) => x.n > 0).length} temporada${(show.nSeasons || 0) === 1 ? '' : 's'} · ${sh ? `${n} episódio${n === 1 ? '' : 's'} na sua playlist — toque para assistir` : this.loadErr ? 'toque num episódio para marcar onde parou' : 'fora da sua playlist — toque num episódio para marcar onde parou'}</p>` : ''}
      ${!sh && this.loadErr ? `<p class="pl__hint"><b>A série está na sua playlist, mas não consegui buscar os episódios.</b> ${esc(this.loadErr)}</p>` : ''}
    </div>`;
  },
  renderShell() {
    const show = this.show, sh = Playlist.findShow(show);
    const seasons = show.seasons || [];
    $('#sheet-content').innerHTML = `<div class="eps" data-id="${esc(show.id)}">
      ${this.headHTML(show, sh)}
      <div class="eps__resume" id="eps-resume">${this.resumeHTML()}</div>
      ${seasons.length ? `<div class="eps__seasons" role="tablist" aria-label="Temporadas">
        ${seasons.map((x) => `<button class="eps__season ${x.n === this.season ? 'is-active' : ''}" type="button" role="tab" aria-selected="${x.n === this.season}" data-season="${x.n}">
          <b>${x.n === 0 ? 'Especiais' : `T${x.n}`}</b><small>${x.count} ep.${sh ? ` · ${sh.eps.filter((e) => e[0] === x.n).length} na playlist` : ''}</small></button>`).join('')}
      </div>
      <div class="eps__list" id="eps-list"></div>` : '<p class="muted">O TMDB ainda não tem a lista de episódios dessa série.</p>'}
    </div>`;
    icons();
  },
  resumeHTML() {
    const show = this.show; if (!show) return '';
    const p = S.tv.my.progress.get(show.id), sh = Playlist.findShow(show);
    if (!p) return '';
    const nx = this.next(show, p.season, p.episode);
    const has = (s, e) => !!(sh && Playlist.episodeUrl(sh, s, e));
    return `<div class="eps__resume-card">
      <div><p class="kicker">Você parou em</p><p class="tvprog__now"><b>T${p.season} · E${p.episode}</b>${p.epName ? `<span>${esc(p.epName)}</span>` : ''}</p></div>
      <div class="tvprog__row">
        <button class="btn btn--primary btn--watchnow" type="button" data-ep-go data-s="${p.season}" data-e="${p.episode}" data-own-pop><i data-lucide="${has(p.season, p.episode) ? 'play' : 'rotate-ccw'}"></i><span>${has(p.season, p.episode) ? 'Continuar' : 'Ir para o episódio'}</span></button>
        ${nx ? `<button class="btn" type="button" data-ep-go data-s="${nx.s}" data-e="${nx.e}" data-own-pop><i data-lucide="${has(nx.s, nx.e) ? 'skip-forward' : 'check'}"></i><span>${has(nx.s, nx.e) ? 'Próximo' : 'Vi o próximo'}: T${nx.s} E${nx.e}</span></button>` : ''}
      </div>
    </div>`;
  },
  async loadSeason(n) {
    const tk = ++this.stk;
    this.season = +n;
    $$('.eps__season').forEach((b) => { const on = +b.dataset.season === this.season; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
    const act = $('.eps__season.is-active'); if (act) act.scrollIntoView({ block: 'nearest', inline: 'center' });
    const box = $('#eps-list'); if (!box) return;
    box.innerHTML = '<p class="muted"><span class="spinner"></span>Carregando episódios…</p>';
    let eps;
    try { eps = await TMDB.season(this.show.id, this.season); } catch { if (tk === this.stk) box.innerHTML = '<p class="muted">Não consegui carregar essa temporada.</p>'; return; }
    if (tk !== this.stk || !this.isOpen) return;
    this.eps = eps;
    this.renderList();
  },
  renderList() {
    const box = $('#eps-list'); if (!box || !this.show) return;
    const show = this.show, sh = Playlist.findShow(show), s = this.season;
    const p = S.tv.my.progress.get(show.id), tp = S.couple ? S.tv.their.progress.get(show.id) : null;
    const done = S.tv.my.watched.has(show.id);
    const pn = partnerName().split(/\s+/)[0];
    const today = new Date().toISOString().slice(0, 10);
    box.innerHTML = this.eps.map((ep) => {
      const url = sh ? Playlist.episodeUrl(sh, s, ep.n) : null;
      const seen = done || (p && (s < p.season || (s === p.season && ep.n < p.episode)) && s > 0);
      const cur = p && p.season === s && p.episode === ep.n;
      const future = ep.air && ep.air > today;
      const still = TMDB.img(ep.still, 'w300');
      const meta = [`E${pad2(ep.n)}`, fmtRuntime(ep.runtime), future ? `estreia ${fmtDay(ep.air)}` : fmtDay(ep.air)].filter(Boolean).join(' · ');
      const tags = [cur ? '<span class="ep__tag ep__tag--me">Você parou aqui</span>' : '',
        tp && tp.season === s && tp.episode === ep.n ? `<span class="ep__tag">${esc(pn)} parou aqui</span>` : ''].join('');
      return `<div class="ep ${seen ? 'is-seen' : ''} ${cur ? 'is-current' : ''} ${url ? 'has-link' : ''} ${future ? 'is-future' : ''}" data-s="${s}" data-e="${ep.n}">
        <button class="ep__main" type="button" data-ep-play ${future && !url ? 'disabled' : ''} aria-label="${url ? 'Assistir' : 'Marcar onde parei:'} T${s} E${ep.n} — ${esc(ep.name)}">
          <span class="ep__still">${still ? `<img src="${still}" alt="" loading="lazy">` : `<span class="ep__ph">E${pad2(ep.n)}</span>`}
            ${url ? '<span class="ep__play"><i data-lucide="play"></i></span>' : ''}
            ${seen ? '<span class="ep__seen"><i data-lucide="check"></i></span>' : ''}</span>
          <span class="ep__txt"><span class="ep__meta">${meta}</span><b class="ep__name">${esc(ep.name)}</b>${tags ? `<span class="ep__tags">${tags}</span>` : ''}
            ${ep.overview ? `<span class="ep__plot">${esc(ep.overview)}</span>` : ''}</span>
        </button>
        ${url ? `<button class="ep__mark" type="button" data-ep-mark aria-label="Marcar T${s} E${ep.n} como onde parei, sem abrir" title="Marcar como onde parei"><i data-lucide="bookmark-check"></i></button>` : ''}
      </div>`;
    }).join('') || '<p class="muted">Sem episódios nessa temporada.</p>';
    icons();
  },
  /** atualiza marcações quando o progresso muda (inclusive vindo de outro aparelho) */
  refresh() {
    if (!this.isOpen || !this.show) return;
    const r = $('#eps-resume'); if (r) { r.innerHTML = this.resumeHTML(); icons(); }
    if (this.eps.length) this.renderList();
  },
  /** toque num episódio: abre o link (no mesmo toque, para o navegador não bloquear) e salva onde parou */
  async choose(show, s, e, play, name) {
    const sh = Playlist.findShow(show);
    const url = play && sh ? Playlist.episodeUrl(sh, s, e) : null;
    if (url) window.open(url, '_blank', 'noopener');
    const epObj = this.show && this.show.id === show.id && this.season === s ? this.eps.find((x) => x.n === e) || {} : {};
    const epName = name || epObj.name || '';
    try {
      await Cloud.setProgress(show, s, e, epName, epObj.runtime || null);
    } catch (err) { console.error(err); toast(tvSaveError(err)); return; }
    const seasons = (show.seasons || []).filter((x) => x.n > 0);
    const last = seasons[seasons.length - 1];
    const finale = last && s === last.n && e >= last.count && show.status !== 'Em exibição';
    if (finale) toast(`${url ? 'Abrindo o último episódio' : 'Último episódio'} — terminou <b>${esc(show.title)}</b>?`, { label: 'Marcar como assistida', run: () => Cloud.markWatched(show).then(() => toast(`<b>${esc(show.title)}</b> foi para “Assistidas”`)).catch((x) => toast(tvSaveError(x))) });
    else if (url) toast(`Abrindo <b>T${s} E${e}</b> — salvei onde você parou`);
    else if (play && sh) toast(`T${s} E${e} não está na sua playlist — marquei como onde você parou`);
    else toast(`Marcado: você parou em <b>T${s} · E${e}</b>`);
  },
};
/** séries ainda não liberadas nas regras do Firebase: explica em vez de "confira a conexão" */
const tvSaveError = (err) => (err && err.code === 'permission-denied'
  ? 'As séries ainda não salvam: falta publicar as regras novas do Firebase (firestore.rules).'
  : 'Não consegui salvar. Confira a conexão.');

/* =========================================================================
   FILMOGRAFIA — toque no nome do diretor ou de um ator nos detalhes
   ========================================================================= */
function personLink(id, name, role, kind = 'movie') {
  return `<button class="person-link" type="button" data-person="${esc(id)}" data-role="${role}" data-pkind="${kind}">${esc(name)}</button>`;
}

const Filmo = {
  token: 0,
  async open(pid, role, name, kind = 'movie') {
    const back = Details.current;
    const backTitle = back && registry.get(back) ? registry.get(back).title : '';
    const tk = ++this.token;
    const head = (photo) => `<div class="filmo__head">
        ${back ? `<button class="btn btn--link filmo__back" type="button" data-filmo-back="${esc(back)}"><i data-lucide="arrow-left"></i><span>${esc(backTitle || 'Voltar')}</span></button>` : ''}
        <div class="filmo__who">
          ${photo ? `<img class="filmo__photo" src="${photo}" alt="" loading="lazy">` : ''}
          <div><p class="kicker">${kind === 'tv' ? (role === 'director' ? 'Séries que criou' : 'Séries em que atuou') : (role === 'director' ? 'Filmes que dirigiu' : 'Filmes em que atuou')}</p>
          <h2 class="invite__title">${esc(name)}</h2></div>
        </div>
      </div>`;
    Sheet.open(`<div class="filmo">${head(null)}<p class="muted"><span class="spinner"></span>Carregando filmografia…</p></div>`);
    $('#sheet .sheet__panel').scrollTop = 0;
    let P;
    try { P = await TMDB.person(pid, role, kind); } catch { if (tk === this.token) toast('Não consegui carregar a filmografia'); return; }
    if (tk !== this.token || !$('#sheet-content .filmo')) return;
    Details.current = null;
    const pn = partnerName().split(/\s+/)[0];
    const seenMe = P.movies.filter((m) => ST(m.id).my.watched.has(m.id)).length;
    const seenThem = S.couple ? P.movies.filter((m) => ST(m.id).their.watched.has(m.id)).length : 0;
    const items = P.movies.map((m) => {
      const mv = reg(m);
      const me = ST(mv.id).my.watched.has(mv.id), them = S.couple && ST(mv.id).their.watched.has(mv.id);
      const tag = me && them ? 'Vocês dois viram' : me ? 'Você viu' : them ? `${esc(pn)} viu` : '';
      return `<div class="filmo__item ${me || them ? 'is-seen' : ''}" data-id="${esc(mv.id)}">
        <button class="filmo__open" data-action="details" type="button" aria-label="Detalhes de ${esc(mv.title)}">
          ${posterHTML(mv, 'poster--filmo', 'w185')}
          ${tag ? `<span class="filmo__tag">${tag}</span>` : ''}
        </button>
        <b class="filmo__title">${esc(mv.title)}</b>
        <small class="filmo__meta">${esc([mv.year, m.character].filter(Boolean).join(' · '))}</small>
      </div>`;
    }).join('');
    $('#sheet-content').innerHTML = `<div class="filmo">${head(P.photo)}
      <p class="filmo__sum">${P.movies.length} ${kind === 'tv' ? 'série' : 'filme'}${P.movies.length === 1 ? '' : 's'} · você viu <b>${seenMe}</b>${S.couple ? ` · ${esc(pn)} viu <b>${seenThem}</b>` : ''}</p>
      ${items ? `<div class="filmo__grid">${items}</div>` : `<p class="muted">Nenhum${kind === 'tv' ? 'a série encontrada' : ' filme encontrado'}.</p>`}
    </div>`;
    icons();
  },
};

/* =========================================================================
   MERGE (compartilhado em tempo real)
   ========================================================================= */
/* =========================================================================
   AVALIAÇÃO + "ASSISTIMOS JUNTOS"
   ========================================================================= */
function rateBlockHTML(mv) {
  const st = ST(mv.id);
  const w = st.my.watched.get(mv.id), tw = st.their.watched.get(mv.id);
  const pn = partnerName().split(/\s+/)[0];
  const mine = w ? `<div class="rate-row">
      <button class="btn" data-action="rate" type="button"><i data-lucide="star"></i><span>${w.rating ? `Sua nota ${starsHTML(w.rating)}` : 'Avaliar'}</span></button>
      ${S.couple ? `<button class="btn btn--tg ${w.together ? 'is-on' : ''}" data-action="together" type="button"><i data-lucide="users"></i><span>${w.together ? 'Vimos juntos' : 'Assistimos juntos'}</span></button>` : ''}
    </div>${w.review ? `<p class="rate-note">Você: “${esc(w.review)}”</p>` : ''}`
    : `<button class="btn btn--link" data-action="rate" type="button">Já vi — avaliar</button>`;
  const theirs = tw && tw.rating ? `<p class="rate-note">${esc(pn)} deu ${starsHTML(tw.rating)}${tw.review ? ` — “${esc(tw.review)}”` : ''}</p>` : '';
  return `<div class="rate-block">${mine}${theirs}</div>`;
}

async function openRating(id) {
  const st = ST(id);
  const base = registry.get(id) || (st.my.watched.get(id) || st.my.progress?.get(id) || {}).movie;
  if (!base) return;
  const w = st.my.watched.get(id) || {};
  const tw = st.their.watched.get(id);
  const pn = partnerName().split(/\s+/)[0];
  let stars = w.rating || 0;
  Sheet.open(`<div class="rate" data-id="${esc(id)}">
    <p class="kicker">Sua avaliação</p>
    <h2 class="details__title fit-title" style="${titleVars(base.title)}">${esc(base.title)}</h2>
    ${isTV(id) && !st.my.watched.has(id) ? '<p class="muted small">Ao salvar, a série vai para “Assistidas”.</p>' : ''}
    <div class="rate__stars" role="radiogroup" aria-label="Nota de 1 a 5">
      ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" aria-label="${n} estrela${n > 1 ? 's' : ''}" class="${n <= stars ? 'on' : ''}">★</button>`).join('')}
    </div>
    <label class="field"><span>Uma frase (opcional)</span>
      <textarea id="rate-review" maxlength="140" rows="2" placeholder="O que achou?">${esc(w.review || '')}</textarea>
    </label>
    ${S.couple ? `<label class="rate__together"><input type="checkbox" id="rate-together" ${w.together ? 'checked' : ''}><span>Assistimos juntos <small>— entra nos vistos de ${esc(pn)} também</small></span></label>` : ''}
    ${tw && tw.rating ? `<p class="rate-note">${esc(pn)} deu ${starsHTML(tw.rating)}${tw.review ? ` — “${esc(tw.review)}”` : ''}</p>` : ''}
    <div class="rate__actions">
      <button class="btn btn--primary" id="rate-save" type="button" data-own-pop>Salvar</button>
      ${w.rating ? '<button class="btn btn--link" id="rate-clear" type="button">Tirar a nota</button>' : ''}
    </div>
  </div>`);
  const paint = () => $$('.rate__stars [data-star]').forEach((b) => b.classList.toggle('on', +b.dataset.star <= stars));
  $('.rate__stars').addEventListener('click', (e) => {
    const b = e.target.closest('[data-star]'); if (!b) return;
    stars = +b.dataset.star; paint();
    const P = FXE().popcorn; if (P) P.burstFromElement(b, { count: 6 + stars * 3 });
  });
  const save = async (clear) => {
    try {
      const movie = st.my.watched.has(id) ? base : await full(id);
      if (!st.my.watched.has(id)) await Cloud.markWatched(movie);
      await Cloud.rate(id, clear ? null : stars || null, clear ? '' : $('#rate-review').value);
      const tg = $('#rate-together');
      if (tg && tg.checked !== !!w.together) await Cloud.setTogether(movie, tg.checked);
      Sheet.close();
      toast(clear ? 'Nota removida' : stars ? `Nota salva: ${starsHTML(stars)}` : 'Salvo');
    } catch (err) { console.error(err); toast('Não consegui salvar a avaliação.'); }
  };
  $('#rate-save').addEventListener('click', () => save(false));
  const cl = $('#rate-clear'); if (cl) cl.addEventListener('click', () => save(true));
}

/* "assistimos juntos" marcado pelo par: avisa e deixa desfazer */
const TogetherNotice = {
  key() { return `fpa_together_seen_${S.user && S.user.uid}`; },
  check() {
    if (!S.user || !S.partnerId) return;
    let seen;
    try { seen = new Set(JSON.parse(localStorage.getItem(this.key()) || '[]')); } catch { seen = new Set(); }
    const fresh = [...S.my.watched.entries()].filter(([id, e]) => e.addedBy === S.partnerId && e.together && !seen.has(id));
    if (!fresh.length) return;
    fresh.forEach(([id]) => seen.add(id));
    try { localStorage.setItem(this.key(), JSON.stringify([...seen].slice(-300))); } catch { /* ok */ }
    const recent = fresh.filter(([, e]) => Date.now() - e.watchedAt < 3 * 86400000);
    if (!recent.length) return;
    const [id, e] = recent[recent.length - 1];
    toast(`${esc(partnerName().split(/\s+/)[0])} marcou que vocês viram <b>${esc(e.movie.title)}</b> juntos`, {
      label: 'Desfazer', run: () => Cloud.unmarkWatched(id).then(() => toast('Desfeito')).catch(() => toast('Não consegui desfazer')),
    });
  },
};

/* conquistas: avisa quando uma nova é desbloqueada */
/** dados das conquistas de um tipo (filmes ou séries) */
function achArgs(kind) {
  const tv = kind === 'tv', st = tv ? S.tv : S, cs = tv ? S.tv.couple : S.couple;
  const vals = (m) => [...m.values()].filter((e) => e.movie);
  return [vals(st.my.watched), vals(st.their.watched), {
    couple: !!S.couple, kind, matchCount: (S.couple && cs && cs.matchCount) || 0,
    myProgress: tv ? vals(S.tv.my.progress) : [], theirProgress: tv && S.couple ? vals(S.tv.their.progress) : [],
  }];
}
const Ach = {
  ready: false,
  KINDS: ['movie', 'tv'],
  list(kind = 'movie') { return computeAchievements(...achArgs(kind)); },
  key(kind = 'movie') { return kind === 'tv' ? `fpa_ach_tv_${S.user && S.user.uid}` : `fpa_ach2_${S.user && S.user.uid}`; }, // v2: conquistas em níveis
  arm() {
    this.ready = false;
    clearTimeout(this.t);
    // espera os dados chegarem para não "desbloquear" tudo de uma vez no login
    this.t = setTimeout(() => {
      if (!S.user) return;
      this.KINDS.forEach((k) => {
        let stored = null;
        try { stored = JSON.parse(localStorage.getItem(this.key(k)) || 'null'); } catch { /* ok */ }
        if (!stored) { try { localStorage.setItem(this.key(k), JSON.stringify(this.list(k).filter((a) => a.unlocked).map((a) => a.id))); } catch { /* ok */ } }
      });
      this.ready = true;
      this.check();
    }, 4500);
  },
  check() {
    if (!this.ready || !S.user) return;
    let a = null, tvWon = false;
    this.KINDS.forEach((k) => {
      let stored;
      try { stored = new Set(JSON.parse(localStorage.getItem(this.key(k)) || '[]')); } catch { stored = new Set(); }
      const won = this.list(k).filter((x) => x.unlocked && !stored.has(x.id));
      if (!won.length) return;
      won.forEach((x) => stored.add(x.id));
      try { localStorage.setItem(this.key(k), JSON.stringify([...stored])); } catch { /* ok */ }
      a = won[won.length - 1]; tvWon = k === 'tv';
    });
    if (!a) return;
    const show = () => {
      // não cobre um aviso com botão (ex.: "Desfazer" do assistimos juntos)
      if ($('#toast').classList.contains('show') && $('#toast').classList.contains('has-action')) { setTimeout(show, 1500); return; }
      toast(`Conquista desbloqueada${tvWon ? ' (séries)' : ''}: <b>${esc(a.title)}</b>`);
    };
    setTimeout(show, 400);
    const P = FXE().popcorn; if (P) P.burst(innerWidth / 2, innerHeight * 0.7, { count: 50, power: 1.2, spread: 1.6, inherit: false });
  },
};

/* =========================================================================
   CASAL — Match | Merge
   ========================================================================= */
const Casal = {
  tab: (() => { try { return localStorage.getItem('fpa_casal_tab') || 'match'; } catch { return 'match'; } })(),
  init() {
    $('#casal-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ctab]'); if (!b) return;
      this.tab = b.dataset.ctab;
      try { localStorage.setItem('fpa_casal_tab', this.tab); } catch { /* ok */ }
      this.render();
      FXE().FX.viewIn($('#view-merge'));
    });
  },
  render() {
    const linked = !!S.couple;
    $('#casal-tabs').hidden = !linked;
    $$('#casal-tabs [data-ctab]').forEach((b) => b.classList.toggle('is-active', b.dataset.ctab === this.tab));
    const tv = Kind.tv;
    const heads = tv ? {
      match: ['Sessão de hoje', 'Deu <em>match</em>', 'Os dois deslizam as mesmas séries, cada um no seu celular. O que os dois curtirem vira match — no fim vocês escolhem a próxima série do casal.'],
      merge: ['Sessão para dois', 'Series <em>Merge</em>', 'Cada um escolhe uma série de que gosta. O merge lê enredo, temas, tom, criação e as notas que vocês deram, e acha uma terceira série que agrade ao casal.'],
      ach: ['Progresso do casal', 'Con<em>quistas</em>', 'Conquistas das séries: terminar juntos, ver as mesmas histórias, maratonar. Cada uma tem níveis.'],
      roleta: ['Para quando ninguém decide', 'Ro<em>leta</em>', 'Gira entre as séries da lista do casal. Parou, é essa. Sem discussão (ou quase).'],
      diario: ['Memórias do casal', 'Di<em>ário</em>', 'As próximas sessões agendadas e as séries que vocês terminaram juntos, com as notas e frases dos dois.'],
    } : {
      match: ['Sessão de hoje', 'Deu <em>match</em>', `Os dois deslizam os mesmos filmes, cada um no seu celular. O que os dois curtirem vira match — no fim vocês escolhem o filme da noite.`],
      merge: ['Sessão para dois', 'Movie <em>Merge</em>', 'Cada um escolhe um filme de que gosta. O merge lê enredo, temas, tom, direção e as notas que vocês deram, e acha um terceiro filme que agrade ao casal.'],
      ach: ['Progresso do casal', 'Con<em>quistas</em>', 'Cada conquista tem níveis: completou uma etapa, aparece a próxima — e o progresso continua de onde parou.'],
      roleta: ['Para quando ninguém decide', 'Ro<em>leta</em>', 'Gira entre os filmes da lista do casal. Parou, é esse. Sem discussão (ou quase).'],
      diario: ['Memórias do casal', 'Di<em>ário</em>', 'As próximas sessões agendadas e tudo o que vocês já viram juntos, com as notas e frases dos dois.'],
    };
    const ks = $('#casal-kind'); if (ks) ks.hidden = !linked;
    const head = heads[linked ? this.tab : 'match'] || heads.match;
    $('#casal-kicker').textContent = head[0];
    $('#casal-title').innerHTML = head[1];
    $('#casal-lede').textContent = head[2];
    $('#merge-gate').hidden = linked;
    $('#match-app').hidden = !linked || this.tab !== 'match';
    $('#merge-app').hidden = !linked || this.tab !== 'merge';
    $('#ach-app').hidden = !linked || this.tab !== 'ach';
    $('#roleta-app').hidden = !linked || this.tab !== 'roleta';
    $('#diario-app').hidden = !linked || this.tab !== 'diario';
    if (!linked) { $('#merge-gate').innerHTML = `<div data-invite-slot>${Invites.panel()}</div>`; icons(); return; }
    Match.render();
    Merge.render();
    if (this.tab === 'ach') AchView.render();
    if (this.tab === 'roleta') Roleta.render();
    if (this.tab === 'diario') Diario.render();
    const act = $('#casal-tabs .is-active'); if (act) act.scrollIntoView({ inline: 'center', block: 'nearest' });
  },
};

/* =========================================================================
   NOITE DE FILME AGENDADA — contagem regressiva na tela inicial + aviso no site
   ========================================================================= */
const WEEK = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const Agenda = {
  list() {
    return [...S.sessions.entries()].map(([id, s]) => ({ id, ...s })).sort((a, b) => a.at - b.at);
  },
  /** próximas (inclui a que começou há menos de 4h — "é agora") */
  upcoming() { const now = Date.now(); return this.list().filter((s) => s.at > now - 4 * 3600e3); },
  next() { return this.upcoming()[0] || null; },

  whenText(at) {
    const d = new Date(at), now = new Date();
    const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const diffD = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - day0) / 86400e3);
    const hh = `${d.getHours()}h${d.getMinutes() ? pad2(d.getMinutes()) : ''}`;
    if (diffD === 0) return `hoje, ${hh}`;
    if (diffD === 1) return `amanhã, ${hh}`;
    if (diffD > 1 && diffD < 7) return `${WEEK[d.getDay()]}, ${hh}`;
    return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}, ${hh}`;
  },
  countdown(at) {
    let ms = at - Date.now();
    if (ms <= 0) return ms > -4 * 3600e3 ? 'É agora!' : 'Já passou';
    const d = Math.floor(ms / 86400e3); ms -= d * 86400e3;
    const h = Math.floor(ms / 3600e3); ms -= h * 3600e3;
    const m = Math.max(1, Math.ceil(ms / 60e3));
    return d ? `faltam ${d}d ${h}h` : h ? `faltam ${h}h ${pad2(m)}min` : `faltam ${m}min`;
  },

  /** sugestões rápidas de horário + escolha livre */
  openSchedule(movie) {
    if (!S.couple) { toast('Convide seu par para agendar uma noite de filme.'); return; }
    reg(movie);
    const now = new Date();
    const at = (addDays, h = 21) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + addDays, h, 0); return d.getTime(); };
    const nextDow = (dow) => { const add = (dow - now.getDay() + 7) % 7 || 7; return at(add); };
    const opts = [];
    if (now.getHours() < 20) opts.push(['Hoje, 21h', at(0)]);
    opts.push(['Amanhã, 21h', at(1)]);
    if (now.getDay() !== 5) opts.push(['Sexta, 21h', nextDow(5)]);
    if (now.getDay() !== 6) opts.push(['Sábado, 21h', nextDow(6)]);
    opts.push(['Domingo, 19h', (() => { const add = (7 - now.getDay()) % 7 || 7; return at(add, 19); })()]);
    const def = new Date(opts[0][1]);
    const local = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    Sheet.open(`<div class="sched" data-id="${esc(movie.id)}">
      <p class="kicker">${isTV(movie.id) ? 'Noite de série' : 'Noite de filme'}</p>
      <div class="sched__movie">${posterHTML(movie, 'poster--thumb', 'w154')}<h2 class="details__title fit-title" style="${titleVars(movie.title)}">${esc(movie.title)}</h2></div>
      <div class="sched__quick">${opts.map(([l, t]) => `<button class="btn" data-sched-at="${t}" type="button">${l}</button>`).join('')}</div>
      <label class="field"><span>Ou escolha dia e hora</span><input type="datetime-local" id="sched-custom" value="${local(def)}" min="${local(now)}"></label>
      <button class="btn btn--primary btn--block" id="sched-save" type="button" data-own-pop>Agendar</button>
      <p class="muted small">Aparece a contagem regressiva na tela inicial dos dois, e um aviso quando faltar 1 hora (com o site aberto).</p>
    </div>`);
    const save = async (t) => {
      if (!t || t < Date.now() - 60e3) { toast('Escolha um horário no futuro'); return; }
      try {
        await Cloud.scheduleSession(movie, t);
        Sheet.close();
        toast(`Agendado: <b>${esc(movie.title)}</b> — ${this.whenText(t)}`);
        const P = FXE().popcorn; if (P) P.burst(innerWidth / 2, innerHeight * 0.6, { count: 50, power: 1.2, spread: 1.6, inherit: false });
      } catch (err) { toast(esc(err.message || 'Não consegui agendar')); }
    };
    $$('[data-sched-at]').forEach((b) => b.addEventListener('click', () => save(+b.dataset.schedAt)));
    $('#sched-save').addEventListener('click', () => { const v = $('#sched-custom').value; save(v ? new Date(v).getTime() : 0); });
  },

  /** cartão da próxima sessão no topo da tela inicial */
  renderHome() {
    const box = $('#agenda-home');
    if (!box) return;
    const s = S.couple ? this.next() : null;
    if (!s) { box.hidden = true; box.innerHTML = ''; return; }
    reg(s.movie);
    const live = s.at <= Date.now();
    box.hidden = false;
    box.innerHTML = `<div class="agenda-card ${live ? 'is-live' : ''}" data-id="${esc(s.movie.id)}">
      ${posterHTML(s.movie, 'poster--thumb', 'w154')}
      <div class="agenda-card__info">
        <p class="kicker">${live ? 'Sessão agora' : isTV(s.movie.id) ? 'Próxima noite de série' : 'Próxima noite de filme'}</p>
        <b>${esc(s.movie.title)}</b>
        <span>${esc(this.whenText(s.at))} · <em data-countdown="${s.at}">${this.countdown(s.at)}</em></span>
      </div>
      <div class="agenda-card__actions">
        ${live ? `<button class="btn btn--sm btn--primary" data-agenda-done="${esc(s.id)}" type="button">Assistimos</button>` : ''}
        <button class="btn btn--sm" data-action="details" type="button">Onde assistir</button>
      </div>
    </div>`;
  },
  tick() {
    $$('[data-countdown]').forEach((el) => { el.textContent = this.countdown(+el.dataset.countdown); });
    this.remind();
  },
  /** aviso dentro do site: 1h antes e na hora */
  remind() {
    if (!S.user || !S.couple) return;
    const now = Date.now();
    let seen; try { seen = JSON.parse(localStorage.getItem('fpa_agenda_seen') || '{}'); } catch { seen = {}; }
    for (const s of this.upcoming()) {
      const ms = s.at - now;
      const stage = ms <= 0 ? 'now' : ms <= 3600e3 ? 'hour' : null;
      if (!stage || seen[s.id] === stage || (stage === 'hour' && seen[s.id] === 'now')) continue;
      seen[s.id] = stage;
      try { localStorage.setItem('fpa_agenda_seen', JSON.stringify(seen)); } catch { /* ok */ }
      toast(stage === 'now' ? `É agora: <b>${esc(s.movie.title)}</b>. Pipoca pronta?` : `Falta ${this.countdown(s.at).replace('faltam ', '')} para <b>${esc(s.movie.title)}</b>`,
        { label: 'Onde assistir', run: () => { reg(s.movie); Details.open(s.movie.id); } });
      const P = FXE().popcorn; if (P) P.burst(innerWidth / 2, innerHeight * 0.6, { count: 40, inherit: false });
      break;
    }
  },
  async handle(e) {
    const done = e.target.closest('[data-agenda-done]');
    if (done) {
      const s = S.sessions.get(done.dataset.agendaDone);
      if (s) {
        try {
          const m = await full(s.movie.id);
          if (isTV(m.id)) {
            // série: a sessão acaba, mas a série continua (o episódio fica salvo em "Assistindo")
            await Cloud.cancelSession(done.dataset.agendaDone);
            toast(`Boa sessão de <b>${esc(m.title)}</b>! Marque o episódio onde pararam`, { label: 'Episódios', run: () => Episodes.open(m.id) });
            pop(e, done, { count: 40 });
            return true;
          }
          if (!S.my.watched.has(m.id)) await Cloud.markWatched(m, s.at);
          await Cloud.setTogether(m, true);
          await Cloud.cancelSession(done.dataset.agendaDone);
          toast(`<b>${esc(m.title)}</b> entrou no diário de vocês`, { label: 'Avaliar', run: () => openRating(m.id) });
          pop(e, done, { count: 40 });
        } catch { toast('Não consegui salvar'); }
      }
      return true;
    }
    const cancel = e.target.closest('[data-agenda-cancel]');
    if (cancel) {
      if (await confirmBox({ title: 'Cancelar a noite de filme?', text: 'A sessão sai da agenda e da tela inicial dos dois.', ok: 'Cancelar sessão', cancel: 'Manter', danger: true })) { await Cloud.cancelSession(cancel.dataset.agendaCancel).catch(() => {}); toast('Sessão cancelada'); }
      return true;
    }
    return false;
  },
};

/* aviso "seu recap de novembro está pronto" (e o Wrapped do ano em dezembro) */
const RecapNotice = {
  done: false,
  check() {
    if (this.done || !S.user || !S.my.watched.size) return;
    this.done = true;
    setTimeout(() => {
      const now = new Date();
      const entries = [...S.my.watched.values()].filter((e) => e.movie && e.watchedAt);
      const arc = archive(entries, now);
      const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const mk = `m-${lastMonth.getFullYear()}-${lastMonth.getMonth()}`;
      const yk = `y-${now.getFullYear()}`;
      const key = `fpa_recap_seen_${S.user.uid}`;
      let seen; try { seen = new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch { seen = new Set(); }
      const cand = [];
      if (now.getMonth() === 11 && arc.years.some((y) => y.key === yk)) cand.push(yk);       // Wrapped em dezembro
      if (arc.months.some((m) => m.key === mk)) cand.push(mk);                               // mês que acabou
      const k = cand.find((c) => !seen.has(c));
      if (!k) return;
      seen.add(k); try { localStorage.setItem(key, JSON.stringify([...seen])); } catch { /* ok */ }
      const info = periodInfo(k);
      toast(info.type === 'year' ? `Seu <b>Wrapped ${info.year}</b> está pronto` : `Seu recap de <b>${esc(info.short)}</b> está pronto`, {
        label: 'Ver agora', run: () => { Recap.period = k; Recap.who = 'me'; if (Router.current === 'recap') { Recap.renderControls(); Recap.start(true); } else { location.hash = '#recap'; } },
      });
    }, 2500);
  },
};

/* =========================================================================
   ROLETA DA INDECISÃO — gira entre os filmes da lista do casal
   ========================================================================= */
const Roleta = {
  rot: 0,
  spinning: false,
  result: null,
  COLORS: ['#d8452f', '#e0b04a', '#8fb3b0', '#b9a6c9', '#d39a7c', '#9fae7a', '#ede6d6', '#5a554b'],
  items() {
    const st = Kind.store();
    let l = [...st.coupleList.values()].map((e) => e.movie).filter(Boolean);
    let from = 'lista do casal';
    if (l.length < 2) {
      const seen = new Set(l.map((m) => m.id));
      [...st.my.watchlist.values(), ...st.their.watchlist.values()].forEach((e) => { if (e.movie && !seen.has(e.movie.id)) { seen.add(e.movie.id); l.push(e.movie); } });
      from = 'lista do casal + “quero ver” dos dois';
    }
    l = l.filter((m) => !st.my.watched.has(m.id) || !st.their.watched.has(m.id)).slice(0, 16);
    l.forEach(reg);
    return { list: l, from };
  },
  render() {
    const el = $('#roleta-app');
    const { list, from } = this.items();
    if (list.length < 2) {
      const w = W();
      el.innerHTML = `<div class="empty"><p>Precisa de pelo menos 2 ${w.pl}.</p><p class="muted">Adicione ${w.pl} à lista do casal (o coração nos detalhes ${Kind.tv ? 'de uma série' : 'de um filme'}) ou ao “quero ver”.</p></div>`;
      return;
    }
    this.list = list;
    el.innerHTML = `<p class="muted small">${list.length} ${W().pl} · ${esc(from)}</p>
      <div class="roleta">
        <div class="roleta__pointer" aria-hidden="true"></div>
        <canvas class="roleta__wheel" id="roleta-wheel" width="720" height="720" aria-label="Roleta com ${list.length} ${W().pl}"></canvas>
        <button class="roleta__hub" id="roleta-spin" type="button" data-own-pop>Girar</button>
      </div>
      <div class="roleta__result" id="roleta-result"></div>`;
    this.draw();
    $('#roleta-spin').onclick = () => this.spin();
    $('#roleta-wheel').onclick = () => this.spin();
    if (this.result && list.some((m) => m.id === this.result.id)) this.showResult(this.result, false);
  },
  draw() {
    const c = $('#roleta-wheel'); if (!c) return;
    const g = c.getContext('2d'), n = this.list.length, R = 350, cx = 360, cy = 360;
    g.clearRect(0, 0, 720, 720);
    g.save(); g.translate(cx, cy); g.rotate(this.rot);
    const slice = (Math.PI * 2) / n;
    this.list.forEach((m, i) => {
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, i * slice, (i + 1) * slice); g.closePath();
      g.fillStyle = this.COLORS[i % this.COLORS.length]; g.fill();
      g.strokeStyle = '#0c0b09'; g.lineWidth = 3; g.stroke();
      g.save(); g.rotate(i * slice + slice / 2);
      g.fillStyle = ['#ede6d6', '#5a554b'].includes(this.COLORS[i % this.COLORS.length]) ? (this.COLORS[i % this.COLORS.length] === '#5a554b' ? '#ede6d6' : '#141210') : '#141210';
      g.font = `700 ${n > 10 ? 22 : 26}px "Inter Tight", sans-serif`;
      g.textAlign = 'right'; g.textBaseline = 'middle';
      let t = m.title; while (g.measureText(t).width > R - 110 && t.length > 4) t = t.slice(0, -2);
      if (t !== m.title) t = t.trim() + '…';
      g.fillText(t, R - 24, 0);
      g.restore();
    });
    g.restore();
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.lineWidth = 6; g.strokeStyle = '#ede6d6'; g.stroke();
  },
  spin() {
    if (this.spinning || !this.list) return;
    this.spinning = true;
    $('#roleta-result').innerHTML = '';
    const n = this.list.length, slice = (Math.PI * 2) / n;
    const pick = Math.floor(Math.random() * n);
    // o ponteiro fica no topo (-90°): gira até o centro da fatia sorteada parar lá, com voltas extras
    const target = -Math.PI / 2 - (pick * slice + slice / 2) + (Math.random() - 0.5) * slice * 0.6;
    const cur = this.rot % (Math.PI * 2);
    const delta = ((target - cur) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) + Math.PI * 2 * (5 + Math.floor(Math.random() * 3));
    const obj = { r: this.rot };
    const done = () => { this.spinning = false; this.rot = obj.r % (Math.PI * 2); this.showResult(this.list[pick], true); };
    if (window.gsap && !FXE().FX.reduced) {
      let lastTick = 0;
      gsap.to(obj, {
        r: this.rot + delta, duration: 4.6, ease: 'power4.out',
        onUpdate: () => {
          this.rot = obj.r; this.draw();
          const idx = Math.floor(((-(obj.r + Math.PI / 2)) % (Math.PI * 2) + Math.PI * 4) % (Math.PI * 2) / slice);
          if (idx !== lastTick && navigator.vibrate) { navigator.vibrate(4); lastTick = idx; }
        },
        onComplete: done,
      });
    } else { obj.r = this.rot + delta; this.rot = obj.r; this.draw(); done(); }
  },
  showResult(m, celebrate) {
    this.result = m;
    const box = $('#roleta-result'); if (!box) return;
    box.innerHTML = `<div class="roleta__pick" data-id="${esc(m.id)}">
      ${posterHTML(m, 'poster--merge', 'w342')}
      <div>
        <p class="kicker">A roleta escolheu</p>
        <h2 class="mt-done__title fit-title" style="${titleVars(m.title)}">${esc(m.title)}</h2>
        <p class="muted small">${esc([m.year, m.nSeasons ? `${m.nSeasons} temporada${m.nSeasons > 1 ? 's' : ''}` : '', (m.genres || []).slice(0, 2).join(' / ')].filter(Boolean).join(' · '))}</p>
        <div class="mt-done__actions">
          <button class="btn btn--primary" data-action="schedule" type="button"><i data-lucide="calendar-plus"></i><span>Agendar</span></button>
          ${isTV(m.id) && Playlist.hasShow(m) ? `<button class="btn btn--watchnow" data-action="episodes" type="button"><i data-lucide="play"></i><span>Episódios</span></button>` : ''}
          <button class="btn" data-action="details" type="button"><span>Onde assistir</span></button>
          <button class="btn btn--link" id="roleta-again" type="button">Girar de novo</button>
        </div>
      </div>
    </div>`;
    icons();
    $('#roleta-again').onclick = () => this.spin();
    if (celebrate) {
      const r = box.getBoundingClientRect();
      const P = FXE().popcorn; if (P) P.burst(r.left + r.width / 2, Math.min(innerHeight * 0.7, r.top + 60), { count: 55, power: 1.2, spread: 1.7, inherit: false });
      if (window.gsap && !FXE().FX.reduced) gsap.fromTo(box, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.6, ease: 'power3.out' });
      setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 150);
    }
  },
};

/* =========================================================================
   DIÁRIO DO CASAL — próximas sessões + linha do tempo do que viram juntos
   ========================================================================= */
const Diario = {
  render() {
    const el = $('#diario-app');
    const pn = partnerName().split(/\s+/)[0], mn = myName().split(/\s+/)[0];
    const up = Agenda.upcoming();
    const st = Kind.store(), tvk = Kind.tv;
    const together = [...st.my.watched.values()].filter((e) => e.together && e.movie).sort((a, b) => b.watchedAt - a.watchedAt);
    const groups = new Map();
    together.forEach((e) => {
      const d = new Date(e.watchedAt);
      const k = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    });
    const rate = (who, r, rv) => r ? `<p class="diary__rate"><b>${esc(who)}</b> ${starsHTML(r)}${rv ? ` <q>${esc(rv)}</q>` : ''}</p>` : '';
    el.innerHTML = `
      <section class="diary__sec">
        <p class="kicker">Próximas sessões</p>
        ${up.length ? `<div class="litems">${up.map((s) => { reg(s.movie); return `<div class="litem" data-id="${esc(s.movie.id)}">
          ${posterHTML(s.movie, 'poster--litem', 'w154')}
          <div class="litem__info"><b>${esc(s.movie.title)}</b><small>${esc(Agenda.whenText(s.at))}</small><span class="litem__when"><em data-countdown="${s.at}">${Agenda.countdown(s.at)}</em> · agendado por ${esc(s.createdBy === S.user.uid ? mn : pn)}</span></div>
          <div class="litem__actions">
            ${s.at <= Date.now() ? `<button class="btn btn--sm btn--primary" data-agenda-done="${esc(s.id)}" type="button">Assistimos</button>` : ''}
            <button class="btn btn--icon" data-action="details" type="button" aria-label="Onde assistir"><i data-lucide="tv"></i></button>
            <button class="btn btn--icon btn--danger" data-agenda-cancel="${esc(s.id)}" type="button" aria-label="Cancelar"><i data-lucide="x"></i></button>
          </div>
        </div>`; }).join('')}</div>`
          : `<p class="muted small">Nada agendado. Use “Agendar” nos detalhes ${tvk ? 'de uma série' : 'de um filme'}, no resultado do Match, do Merge ou da Roleta.</p>`}
      </section>
      <section class="diary__sec">
        <p class="kicker">${tvk ? 'Séries terminadas juntos' : 'Vistos juntos'} · ${together.length}</p>
        ${together.length ? [...groups.entries()].map(([month, items]) => `
          <h3 class="diary__month">${esc(month.charAt(0).toUpperCase() + month.slice(1))}</h3>
          <ol class="diary">${items.map((e) => {
            const m = reg(e.movie), t = st.their.watched.get(m.id) || {};
            const d = new Date(e.watchedAt);
            return `<li class="diary__item" data-id="${esc(m.id)}">
              <div class="diary__date"><b>${pad2(d.getDate())}</b><span>${WEEK[d.getDay()].slice(0, 3)}</span></div>
              ${posterHTML(m, 'poster--litem', 'w154')}
              <div class="diary__body">
                <h4>${esc(m.title)}</h4>
                <small>${esc([m.year, tvk ? (m.nSeasons ? `${m.nSeasons} temporada${m.nSeasons > 1 ? 's' : ''}` : '') : fmtRuntime(m.runtime)].filter(Boolean).join(' · '))}</small>
                ${rate(mn, e.rating, e.review)}${rate(pn, t.rating, t.review)}
                ${!e.rating ? '<button class="btn btn--link" data-action="rate" type="button">Dar nota</button>' : ''}
              </div>
            </li>`;
          }).join('')}</ol>`).join('')
          : `<div class="empty"><p>${tvk ? 'Nenhuma série terminada juntos ainda.' : 'O diário ainda está em branco.'}</p><p class="muted">Marque “Assistimos juntos” ${tvk ? 'numa série assistida' : 'num filme visto'} (na avaliação ou nos detalhes) e ${tvk ? 'ela aparece' : 'ele aparece'} aqui.</p></div>`}
      </section>`;
    icons();
  },
};

/* =========================================================================
   CONQUISTAS — trilhas com níveis (aba Casal)
   ========================================================================= */
const AchView = {
  section: 'couple',
  render() {
    const el = $('#ach-app');
    const T = computeTracks(...achArgs(Kind.cur));
    const pn = partnerName().split(/\s+/)[0];
    const sections = [['couple', 'Do casal', T.couple], ['mine', 'Suas', T.mine], ['theirs', pn, T.theirs]];
    const all = [...T.couple, ...T.mine];
    const levels = all.reduce((s, t) => s + t.level, 0), maxLevels = all.reduce((s, t) => s + t.levels, 0);
    const list = (sections.find((x) => x[0] === this.section) || sections[0])[2];
    // ordem: em andamento mais perto de completar primeiro, completas no fim
    const ordered = list.slice().sort((a, b) => (a.complete - b.complete) || (b.pct - a.pct));
    el.innerHTML = `
      <div class="ach-summary">
        <div><b>${levels}</b><span>níveis conquistados</span></div>
        <div><b>${all.filter((t) => t.level > 0).length}<small>/${all.length}</small></b><span>trilhas iniciadas</span></div>
        <div><b>${Math.round((levels / Math.max(1, maxLevels)) * 100)}%</b><span>do total</span></div>
      </div>
      <div class="seg seg--small ach-tabs">${sections.map(([k, l, arr]) => `<button class="seg__btn ${k === this.section ? 'is-active' : ''}" data-ach-sec="${k}" type="button">${esc(l)} <span>${arr.reduce((s, t) => s + t.level, 0)}</span></button>`).join('')}</div>
      <div class="ach-list">${ordered.map((t) => this.cardHTML(t)).join('')}</div>`;
    el.onclick = (e) => {
      const b = e.target.closest('[data-ach-sec]');
      if (b) { this.section = b.dataset.achSec; this.render(); }
    };
  },
  cardHTML(t) {
    const dots = Array.from({ length: t.levels }, (_, i) => `<i class="${i < t.level ? 'on' : ''}"></i>`).join('');
    const fmt = (n) => Number(n).toLocaleString('pt-BR');
    return `<article class="ach ${t.complete ? 'is-complete' : ''} ${t.level ? 'has-level' : ''}">
      <header class="ach__head">
        <p class="ach__track">${esc(t.name)}</p>
        <span class="ach__dots" aria-label="Nível ${t.level} de ${t.levels}">${dots}</span>
      </header>
      ${t.complete
        ? `<h3 class="ach__title">${esc(t.done[t.done.length - 1].title)}</h3><p class="ach__desc">Trilha completa — todos os ${t.levels} níveis.</p>`
        : `<h3 class="ach__title">${esc(t.current.title)}</h3>
           <p class="ach__desc">${esc(t.current.desc)}</p>
           <div class="ach__bar"><i style="width:${Math.round(t.pct * 100)}%"></i></div>
           <p class="ach__num"><b>${fmt(t.value)}</b> / ${fmt(t.current.goal)} ${esc(t.unit)}${t.prev ? `<span>desde a etapa de ${fmt(t.prev)}</span>` : ''}</p>`}
      ${t.done.length ? `<ul class="ach__won">${t.done.map((d) => `<li title="${esc(d.desc)}">${esc(d.title)}</li>`).join('')}</ul>` : ''}
    </article>`;
  },
};

/* =========================================================================
   MATCH — os dois deslizam o mesmo baralho; o que os dois curtirem vira match
   ========================================================================= */
const Match = {
  sessionId: null,
  seen: new Set(),
  primed: false,
  renderedPos: -1,
  chosenSeen: null,
  busy: false,

  genres: { movie: 'all', tv: 'all' },
  get genre() { return this.genres[Kind.cur] || 'all'; },
  set genre(v) { if (this.genres) this.genres[Kind.cur] = v; },
  m() { return S.couple ? CS().match || null : null; },
  kindOf(M) { return (M && M.kind) || Kind.cur; },
  matches(M) {
    const a = new Set((M.likes || {})[S.user.uid] || []), b = new Set((M.likes || {})[S.partnerId] || []);
    return M.deck.filter((x) => a.has(x.id) && b.has(x.id));
  },

  render() {
    const el = $('#match-app');
    if (!S.couple) return;
    $('#view-merge').classList.remove('is-swiping');
    const M = this.m();
    if (!M) { this.sessionId = null; this.renderedPos = -1; el.innerHTML = this.startHTML(); icons(); return; }
    M.deck.forEach(reg);
    if (M.id !== this.sessionId) {
      this.sessionId = M.id; this.primed = false; this.renderedPos = -1;
      this.seen = new Set(this.matches(M).map((x) => x.id));
      this.chosenSeen = M.chosen || null;
    }
    // match novo? (vale para quem curtiu por último, em qualquer um dos celulares)
    const ms = this.matches(M);
    const fresh = ms.filter((x) => !this.seen.has(x.id));
    fresh.forEach((x) => this.seen.add(x.id));
    if (this.primed && fresh.length && !M.chosen) this.celebrate(fresh[fresh.length - 1], ms.length);
    if (M.chosen && M.chosen !== this.chosenSeen && this.primed) this.burst(60);
    this.chosenSeen = M.chosen || null;
    this.primed = true;

    const me = S.user.uid, len = M.deck.length;
    const pos = (M.pos || {})[me] || 0;
    if (M.chosen) { el.innerHTML = this.chosenHTML(M); this.renderedPos = -1; icons(); syncActionStates(); return; }
    if (pos >= len) { el.innerHTML = this.doneHTML(M, ms); this.renderedPos = -1; icons(); return; }
    $('#view-merge').classList.add('is-swiping');
    if (this.renderedPos !== pos || !$('.mt-stack', el)) {
      el.innerHTML = this.deckHTML(M, pos, ms);
      this.renderedPos = pos;
      icons();
      this.bindDeck(M, pos);
    } else {
      $('#mt-progress').innerHTML = this.progressHTML(M, pos, ms);
      icons();
    }
  },

  progressHTML(M, pos, ms) {
    const len = M.deck.length, pp = Math.min(len, (M.pos || {})[S.partnerId] || 0);
    const pn = partnerName().split(/\s+/)[0];
    return `<span>${W().cap} <b>${pos + 1}</b> de ${len}</span>
      <span class="mt-partner">${esc(pn)} ${pp >= len ? 'terminou' : `está no ${pp + 1}`}</span>
      <button class="mt-count ${ms.length ? 'has' : ''}" data-mt="list" type="button"><i data-lucide="heart"></i>${ms.length} match${ms.length === 1 ? '' : 'es'}</button>
      <button class="mt-endtop" data-mt="end" type="button" aria-label="Encerrar sessão" title="Encerrar sessão"><i data-lucide="x"></i><span>Encerrar</span></button>`;
  },

  startHTML() {
    return `<div class="mt-start">
      <p class="muted">Escolham um gênero (ou todos) e comecem. Os dois veem ${Kind.tv ? 'as mesmas 24 séries' : 'os mesmos 24 filmes'}: deslize para a direita ou toque no coração para curtir, para a esquerda para passar.</p>
      <div class="chips mt-genres">${(Kind.tv ? TMDB.FILTERS_TV : TMDB.FILTERS).map(([k, l]) => `<button class="chip-btn ${String(k) === String(this.genre) ? 'is-active' : ''}" data-mt-genre="${k}" type="button">${esc(l)}</button>`).join('')}</div>
      <button class="btn btn--primary btn--xl" data-mt="start" type="button" data-own-pop><i data-lucide="heart"></i><span>Começar sessão</span></button>
      <p class="muted small">Assim que um começar, a sessão aparece no celular de ${esc(partnerName())} também.</p>
    </div>`;
  },

  cardHTML(m, top) {
    const src = TMDB.img(m.poster, 'w500');
    return `<article class="mt-card ${top ? 'is-top' : 'is-next'}" data-id="${esc(m.id)}">
      ${src ? `<img class="mt-card__img" src="${src}" alt="" draggable="false">` : ''}
      <div class="mt-card__shade"></div>
      <span class="mt-stamp mt-stamp--yes">Quero</span>
      <span class="mt-stamp mt-stamp--no">Passo</span>
      <div class="mt-card__info">
        <h3 class="fit-title" style="${titleVars(m.title)}">${esc(m.title)}</h3>
        <p class="mt-card__meta">${esc([m.year, (m.genres || []).slice(0, 2).join(' / '), m.vote ? 'nota ' + fmtVote(m.vote) : null].filter(Boolean).join(' · '))}</p>
        ${m.overview ? `<p class="mt-card__ov">${esc(m.overview)}</p>` : ''}
      </div>
    </article>`;
  },

  deckHTML(M, pos, ms) {
    const cur = M.deck[pos], next = M.deck[pos + 1];
    return `<div class="mt-progress" id="mt-progress">${this.progressHTML(M, pos, ms)}</div>
      <div class="mt-stack">${next ? this.cardHTML(next, false) : ''}${this.cardHTML(cur, true)}</div>
      <div class="mt-actions" data-id="${esc(cur.id)}">
        <button class="mt-btn mt-btn--no" data-mt="no" type="button" aria-label="Passar"><i data-lucide="x"></i></button>
        <button class="mt-btn mt-btn--info" data-action="details" type="button" aria-label="Detalhes"><i data-lucide="info"></i></button>
        <button class="mt-btn mt-btn--yes" data-mt="yes" type="button" aria-label="Quero ver"><i data-lucide="heart"></i></button>
      </div>
      <p class="mt-keys">← passa · → quero · espaço: detalhes</p>`;
  },

  listHTML(ms, chooseable) {
    return ms.map((m) => `<div class="litem" data-id="${esc(m.id)}">
      ${posterHTML(m, 'poster--litem', 'w154')}
      <div class="litem__info"><b>${esc(m.title)}</b><small>${esc([m.year, (m.genres || []).slice(0, 2).join(' / ')].filter(Boolean).join(' · '))}</small></div>
      <div class="litem__actions">
        <button class="btn btn--icon" data-action="details" type="button" aria-label="Detalhes"><i data-lucide="info"></i></button>
        ${chooseable ? `<button class="btn btn--primary btn--sm" data-mt="choose" type="button" data-own-pop>Escolher</button>` : ''}
      </div>
    </div>`).join('');
  },

  doneHTML(M, ms) {
    const len = M.deck.length, pp = (M.pos || {})[S.partnerId] || 0;
    const waiting = pp < len;
    return `<div class="mt-done">
      <p class="kicker">Você terminou o baralho</p>
      <h2 class="mt-done__title">${ms.length ? `${ms.length} match${ms.length === 1 ? '' : 'es'}` : 'Nenhum match ainda'}</h2>
      <p class="muted">${waiting ? `${esc(partnerName())} ainda está ${W().no} ${W().one} ${pp + 1} de ${len} — novos matches aparecem aqui sozinhos.` : ms.length ? `Escolham ${Kind.tv ? 'a série do casal' : 'o filme da noite'}:` : `Os dois terminaram sem curtir ${Kind.tv ? 'a mesma série' : 'o mesmo filme'}. Que tal outra sessão com outro gênero?`}</p>
      <div class="litems">${this.listHTML(ms, true)}</div>
      <div class="mt-done__actions">
        <button class="btn" data-mt="new" type="button"><i data-lucide="rotate-ccw"></i><span>Nova sessão</span></button>
      </div>
    </div>`;
  },

  chosenHTML(M) {
    const m = M.deck.find((x) => x.id === M.chosen) || registry.get(M.chosen);
    if (!m) return '';
    return `<div class="mt-chosen" data-id="${esc(m.id)}">
      <p class="kicker">${isTV(m.id) ? 'Série do casal' : 'Filme da noite'}</p>
      ${posterHTML(m, 'mt-chosen__poster', 'w500')}
      <h2 class="mt-done__title fit-title" style="${titleVars(m.title)}">${esc(m.title)}</h2>
      <p class="muted">${esc([m.year, (m.genres || []).slice(0, 3).join(' / ')].filter(Boolean).join(' · '))} — já está na lista do casal.</p>
      <div class="mt-done__actions">
        <button class="btn btn--primary" data-action="schedule" type="button"><i data-lucide="calendar-plus"></i><span>Agendar</span></button>
        ${isTV(m.id) && Playlist.hasShow(m) ? `<button class="btn btn--watchnow" data-action="episodes" type="button"><i data-lucide="play"></i><span>Episódios</span></button>` : ''}
        <button class="btn" data-action="details" type="button"><i data-lucide="tv"></i><span>Onde assistir</span></button>
        <button class="btn" data-mt="new" type="button"><i data-lucide="rotate-ccw"></i><span>Nova sessão</span></button>
      </div>
    </div>`;
  },

  bindDeck(M, pos) {
    const card = $('#match-app .mt-card.is-top');
    if (!card) return;
    const yes = $('.mt-stamp--yes', card), no = $('.mt-stamp--no', card);
    let sx = 0, sy = 0, dx = 0, dy = 0, t0 = 0, drag = false;
    card.addEventListener('pointerdown', (e) => {
      drag = true; sx = e.clientX; sy = e.clientY; dx = dy = 0; t0 = performance.now();
      card.setPointerCapture(e.pointerId);
      card.style.transition = 'none';
    });
    card.addEventListener('pointermove', (e) => {
      if (!drag) return;
      dx = e.clientX - sx; dy = e.clientY - sy;
      card.style.transform = `translate(${dx}px, ${dy * 0.25}px) rotate(${dx / 16}deg)`;
      yes.style.opacity = Math.max(0, Math.min(1, dx / 100));
      no.style.opacity = Math.max(0, Math.min(1, -dx / 100));
    });
    const end = () => {
      if (!drag) return;
      drag = false;
      const v = dx / Math.max(1, performance.now() - t0);
      if (dx > 110 || v > 0.65) this.decide(true);
      else if (dx < -110 || v < -0.65) this.decide(false);
      else {
        card.style.transition = 'transform .45s cubic-bezier(.2,.9,.3,1.3)';
        card.style.transform = ''; yes.style.opacity = 0; no.style.opacity = 0;
      }
    };
    card.addEventListener('pointerup', end);
    card.addEventListener('pointercancel', end);
  },

  async decide(like) {
    const M = this.m(); if (!M || this.busy) return;
    const pos = (M.pos || {})[S.user.uid] || 0;
    const movie = M.deck[pos]; if (!movie) return;
    const card = $('#match-app .mt-card.is-top');
    this.busy = true;
    if (card) {
      const r = card.getBoundingClientRect();
      if (like) { const P = FXE().popcorn; if (P) P.burst(r.left + r.width / 2, r.top + r.height / 2, { count: 18, inherit: false }); }
      $(like ? '.mt-stamp--yes' : '.mt-stamp--no', card).style.opacity = 1;
      card.style.transition = 'transform .35s ease-in, opacity .35s ease-in';
      card.style.transform = `translate(${(like ? 1 : -1) * Math.round(window.innerWidth * 1.1)}px, -40px) rotate(${like ? 24 : -24}deg)`;
      card.style.opacity = '0';
      await new Promise((r2) => setTimeout(r2, 260));
    }
    try { await Cloud.swipe(pos, movie.id, like, this.kindOf(M)); } catch { toast('Não consegui salvar. Confira a conexão.'); this.renderedPos = -1; this.render(); }
    this.busy = false;
  },

  burst(n) {
    const P = FXE().popcorn; if (!P) return;
    P.burst(innerWidth * 0.3, innerHeight * 0.55, { count: n, power: 1.3, spread: 1.6, inherit: false });
    setTimeout(() => P.burst(innerWidth * 0.7, innerHeight * 0.5, { count: n, power: 1.3, spread: 1.6, inherit: false }), 180);
  },

  celebrate(m, total) {
    const ov = $('#match-overlay');
    ov.innerHTML = `<div class="mo__inner" data-id="${esc(m.id)}">
      <p class="mo__kicker">${esc(myName().split(/\s+/)[0])} + ${esc(partnerName().split(/\s+/)[0])}</p>
      <h2 class="mo__title">Deu match!</h2>
      ${posterHTML(m, 'mo__poster', 'w500')}
      <p class="mo__name fit-title" style="${titleVars(m.title)}">${esc(m.title)}</p>
      <div class="mo__actions">
        <button class="btn btn--primary" data-mo="close" type="button">Continuar deslizando</button>
        <button class="btn" data-mo="list" type="button">Ver ${total} match${total === 1 ? '' : 'es'}</button>
      </div>
    </div>`;
    ov.hidden = false;
    if (window.gsap && !FXE().FX.reduced) {
      gsap.fromTo('.mo__title', { scale: 0.4, rotate: -8, opacity: 0 }, { scale: 1, rotate: 0, opacity: 1, duration: 0.7, ease: 'back.out(2)' });
      gsap.fromTo('.mo__poster', { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, delay: 0.15, ease: 'power3.out' });
    }
    this.burst(70);
    if (navigator.vibrate) navigator.vibrate([60, 40, 120]);
  },

  showList() {
    const M = this.m(); if (!M) return;
    const ms = this.matches(M);
    Sheet.open(`<div class="account">
      <p class="kicker">Matches desta sessão</p>
      <h2 class="account__name">${ms.length ? `${ms.length} ${ms.length === 1 ? W().one : W().pl} que os dois curtiram` : 'Nenhum match ainda'}</h2>
      <div class="litems">${this.listHTML(ms, true)}</div>
    </div>`);
  },

  initKeys() {
    window.addEventListener('keydown', (e) => {
      if (Router.current !== 'merge' || Casal.tab !== 'match' || e.target.closest('input, textarea')) return;
      if ($('.cbox') || $('#sheet').classList.contains('open') || !$('#match-app .mt-card.is-top')) return;
      if (!$('#match-overlay').hidden) { if (e.key === 'Escape' || e.key === 'Enter') $('#match-overlay').hidden = true; return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); this.decide(true); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); this.decide(false); }
      else if (e.key === ' ') { e.preventDefault(); const id = $('#match-app .mt-card.is-top').dataset.id; Details.open(id); }
    });
  },

  async handle(e) {
    const g = e.target.closest('[data-mt-genre]');
    if (g) { this.genre = g.dataset.mtGenre; $$('[data-mt-genre]').forEach((x) => x.classList.toggle('is-active', x === g)); return true; }
    const mo = e.target.closest('[data-mo]');
    if (mo) { $('#match-overlay').hidden = true; if (mo.dataset.mo === 'list') this.showList(); return true; }
    const b = e.target.closest('[data-mt]');
    if (!b) return false;
    const act = b.dataset.mt;
    try {
      if (act === 'yes' || act === 'no') this.decide(act === 'yes');
      else if (act === 'list') this.showList();
      else if (act === 'start') await this.start(b);
      else if (act === 'end') {
        const ms = this.m() ? this.matches(this.m()).length : 0;
        if (await confirmBox({ title: 'Encerrar a sessão?', text: `A sessão termina para os dois${ms ? ` e os ${ms} match${ms === 1 ? '' : 'es'} desta rodada não serão guardados` : ''}. Dá para começar outra quando quiserem.`, ok: 'Encerrar', cancel: 'Continuar deslizando', danger: true })) await Cloud.endMatch(this.kindOf(this.m()));
      }
      else if (act === 'new') { await Cloud.endMatch(this.kindOf(this.m())); }
      else if (act === 'choose') {
        const id = b.closest('[data-id]').dataset.id;
        const m = (this.m() && this.m().deck.find((x) => x.id === id)) || registry.get(id);
        Sheet.close();
        await Cloud.chooseMatch(m);
        toast(`<b>${esc(m.title)}</b> é ${isTV(m.id) ? 'a série do casal' : 'o filme da noite'}`);
      }
    } catch (err) { console.error(err); toast('Não deu certo. Confira a conexão.'); }
    return true;
  },

  async start(btn) {
    btn.disabled = true; $('span', btn).textContent = 'Embaralhando…';
    const kind = Kind.cur, st = Kind.store();
    const seen = new Set([...st.my.watched.keys(), ...st.their.watched.keys()]);
    const feed = new TMDB.RandomFeed(this.genre, seen, kind);
    let list = [];
    for (let i = 0; i < 3 && list.length < 24; i++) list = list.concat(await feed.next(16));
    const deck = list.slice(0, 24).map((m) => ({ ...TMDB.snapshot(m), overview: (m.overview || '').slice(0, 240) }));
    if (deck.length < 5) { toast(`Poucos ${W().pl} nesse gênero. Tente outro.`); btn.disabled = false; $('span', btn).textContent = 'Começar sessão'; return; }
    await Cloud.startMatch(deck, this.genre, kind);
    const P = FXE().popcorn; if (P) P.burstFromElement(btn, { count: 30 });
  },
};

const Merge = {
  running: false,
  shownAt: 0,
  primed: {}, // por tipo: já desenhou uma vez? (para saber se um merge novo veio do par)
  tried: new Set(),

  render() {
    if (!S.couple) return;
    const me = S.user.uid, pid = S.partnerId;
    const slots = [[1, me, myName()], [2, pid, partnerName()]];
    slots.forEach(([n, uid, name]) => {
      const slot = $(`.merge-slot[data-slot="${n}"]`);
      slot.dataset.uid = uid || '';
      $('.merge-slot__name', slot).textContent = name;
      const photo = uid === me ? S.profile && S.profile.photo : S.partner && S.partner.photo;
      $('.avatar', slot).innerHTML = avatarInner(photo, name);
      const w = W(), cs = CS(), picks = cs.picks || {};
      $('.ac__input', slot).placeholder = `${w.cap} ${n === 1 ? w.seu : 'de ' + name}…`;
      $('.ac__input', slot).setAttribute('aria-label', n === 1 ? `${w.cap === 'Série' ? 'Sua série' : 'Seu filme'}` : `${w.cap} do seu par`);
      const pick = picks[uid];
      const stage = $('.merge-slot__stage', slot);
      const pickId = pick ? pick.id : `none-${Kind.cur}`;
      if (stage.dataset.pick !== pickId) {
        stage.dataset.pick = pickId;
        stage.innerHTML = pick ? `${posterHTML(reg(pick), 'poster--merge', 'w342')}<p class="merge-slot__title">${esc(pick.title)}<small>${esc(pick.year || '')}</small></p>`
          : `<div class="merge-slot__empty"><span>${w.nenhum}</span></div>`;
      }
    });
    const cs = CS(), picks = cs.picks || {};
    const ready = slots.every(([, uid]) => picks[uid]);
    $('#merge-btn').disabled = !ready || this.running;
    $('#merge-hint').textContent = ready ? '' : `Cada um escolhe ${W().um} — pode ser daqui ou do celular de ${partnerName()}.`;
    const lm = cs.lastMerge, k = Kind.cur;
    const key = lm ? `${k}:${lm.at}` : '';
    if (lm && key !== this.shownAt && !this.running) {
      this.shownAt = key;
      this.renderResult(lm, this.primed[k] && lm.by !== S.user.uid, !this.primed[k]);
    } else if (!lm) {
      this.shownAt = '';
      $('#merge-result').innerHTML = '';
    }
    this.primed[k] = true;
  },

  init() {
    $$('.merge-slot').forEach((slot) => this.bindSlot(slot));
    $('#merge-btn').addEventListener('click', (e) => this.run(e));
    $('#merge-random').addEventListener('click', async (e) => {
      const P = FXE().popcorn; if (P) P.burst(e.clientX || innerWidth / 2, e.clientY || innerHeight / 2, { count: 24 });
      const kind = Kind.cur;
      const f = new TMDB.RandomFeed('all', new Set(), kind);
      const l = await f.next(6);
      await Cloud.setPick(S.user.uid, l[0], kind);
      await Cloud.setPick(S.partnerId, l.find((m) => !m.genreIds.some((g) => l[0].genreIds.includes(g))) || l[1], kind);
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
      try { const r = await TMDB.search(q, Kind.cur); if (t === tok) render(r.slice(0, 8), false); } catch { if (t === tok) render([], false); }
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
      try { await Cloud.setPick(slot.dataset.uid, m, isTV(m.id) ? 'tv' : 'movie'); } catch { toast('Não consegui salvar a escolha'); }
    };
  },

  async run(e) {
    if (this.running) return;
    const me = S.user.uid, pid = S.partnerId;
    const kind = Kind.cur, st = Kind.store(), cs = CS(), picks = cs.picks || {};
    const a = picks[me], b = picks[pid];
    if (!a || !b) return;
    if (a.id === b.id) { toast(`Escolham ${kind === 'tv' ? 'séries diferentes' : 'filmes diferentes'}`); return; }
    this.running = true;
    const btn = $('#merge-btn');
    btn.disabled = true; btn.classList.add('is-loading'); $('span', btn).textContent = kind === 'tv' ? 'Procurando a série dos dois' : 'Procurando o filme dos dois';
    const P = FXE().popcorn; if (P) P.burst(e.clientX || innerWidth / 2, e.clientY || innerHeight / 2, { count: 30 });
    const again = e.currentTarget && e.currentTarget.id === 'merge-again';
    if (!again) this.tried = new Set();
    if (cs.lastMerge && again) this.tried.add(cs.lastMerge.movie.id);
    const exclude = new Set([...this.tried, ...[...st.my.watched.keys()].filter((id) => st.their.watched.has(id))]);
    $('#merge-result').innerHTML = '';
    // as notas que cada um deu calibram o gosto para a IA
    const tasteOf = (map) => {
      const arr = [...map.values()].filter((x) => x.movie && x.rating);
      return {
        loved: arr.filter((x) => x.rating >= 4).sort((x, y) => y.rating - x.rating).map((x) => x.movie.title),
        disliked: arr.filter((x) => x.rating <= 2).map((x) => x.movie.title),
      };
    };
    const taste = { a: tasteOf(st.my.watched), b: tasteOf(st.their.watched) };
    try {
      const [res] = await Promise.all([
        runMerge(a, b, { a: myName(), b: partnerName() }, exclude, taste),
        FXE().FX.mergeFusion($('.merge-slot[data-slot="1"] .poster'), $('.merge-slot[data-slot="2"] .poster'), $('#merge-result')),
      ]);
      const payload = {
        a: TMDB.snapshot(res.a), b: TMDB.snapshot(res.b),
        movie: { ...TMDB.snapshot(res.movie), overview: res.movie.overview ? res.movie.overview.slice(0, 600) : '' },
        alternatives: res.alternatives.map(TMDB.snapshot),
        compat: res.compat, headline: res.headline, explanation: res.explanation, reasons: res.reasons, ai: res.ai,
      };
      reg(res.movie);
      await Cloud.saveMerge(payload, kind);
    } catch (err) {
      console.error(err);
      toast(esc(err.message || 'O merge falhou. Tente de novo.'));
    } finally {
      this.running = false;
      btn.classList.remove('is-loading'); $('span', btn).textContent = 'Fazer merge';
      this.render();
    }
  },

  renderResult(r, fromPartner, quiet = false) {
    const tv = isTV(r.movie.id);
    const c = reg(r.movie);
    (r.alternatives || []).forEach(reg);
    const el = $('#merge-result');
    el.innerHTML = `<article class="merge-result" data-id="${esc(c.id)}">
      <p class="merge-result__label">${fromPartner ? `${esc(partnerName())} fez um merge` : tv ? 'A série dos dois' : 'O filme dos dois'} · ${r.ai ? `${tv ? 'escolhida' : 'escolhido'} com Gemini` : `${tv ? 'escolhida' : 'escolhido'} pelo contexto do TMDB`}</p>
      <div class="merge-result__flow">
        <span>${posterHTML(reg(r.a), 'poster--thumb', 'w92')}</span><i>+</i>
        <span>${posterHTML(reg(r.b), 'poster--thumb', 'w92')}</span><i>=</i>
        <span>${posterHTML(c, 'poster--thumb', 'w92')}</span>
      </div>
      <div class="merge-result__grid">
        ${posterHTML(c, 'poster--result', 'w500')}
        <div class="merge-result__info">
          <h2 class="merge-result__title fit-title" style="${titleVars(c.title)}">${esc(c.title)}</h2>
          <p class="hero__meta">${c.vote ? `<span class="gold">Nota ${fmtVote(c.vote)}</span>` : ''}<span>${esc(c.year || '')}</span>${tv ? (c.nSeasons ? `<span>${c.nSeasons} temporada${c.nSeasons > 1 ? 's' : ''}</span>` : '') : fmtRuntime(c.runtime) ? `<span>${fmtRuntime(c.runtime)}</span>` : ''}<span>${esc((c.genres || []).slice(0, 3).join(' / '))}</span></p>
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
      <div class="merge-result__more">${tv && Playlist.hasShow(c) ? `<button class="btn btn--watchnow" data-action="episodes" type="button"><i data-lucide="play"></i><span>Episódios</span></button>` : ''}<button class="btn" data-action="schedule" type="button"><i data-lucide="calendar-plus"></i><span>${tv ? 'Agendar esta série' : 'Agendar este filme'}</span></button>
      <button class="btn btn--link" id="merge-again" type="button">Outra sugestão com o mesmo par</button></div>
    </article>`;
    icons(); syncActionStates();
    FXE().FX.resultIn($('.merge-result', el));
    $('#merge-again').onclick = (e) => this.run(e);
    if (Router.current === 'merge' && !quiet) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  },
};

/* =========================================================================
   MINHA LISTA
   ========================================================================= */
const MyList = {
  tabs: { movie: 'watched', tv: 'watching' }, // aba escolhida em cada tipo
  get tab() { return this.tabs[Kind.cur]; },
  set tab(v) { this.tabs[Kind.cur] = v; },
  q: '', sort: 'recent', genre: 'all',
  init() {
    $('#list-tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ltab]'); if (!b) return;
      this.tab = b.dataset.ltab; this.genre = 'all'; this.render();
    });
    const search = $('#list-search');
    const run = debounce(() => this.render(), 180);
    search.addEventListener('input', () => { this.q = search.value.trim(); $('#list-search-clear').hidden = !search.value; run(); });
    $('#list-search-clear').addEventListener('click', () => { search.value = ''; this.q = ''; $('#list-search-clear').hidden = true; this.render(); search.focus(); });
    this.sortDD = new Dropdown($('#list-sort'), { icon: 'arrow-down-up', label: 'Ordenar', onChange: (v) => { this.sort = v; this.render(); } });
    this.genreDD = new Dropdown($('#list-genre'), { icon: 'tag', label: 'Gênero', onChange: (v) => { this.genre = v; this.render(); } });
  },
  /** opções de ordenação da aba atual (nota pessoal só existe nos vistos) */
  sorts() {
    const rated = this.tab === 'watched' || this.tab === 'partner';
    const pn = partnerName().split(/\s+/)[0];
    const watching = this.tab === 'watching' || this.tab === 'partnerWatching';
    const when = rated ? 'Quando viu' : watching ? 'Último episódio' : 'Quando salvou';
    return [
      ['recent', rated ? (Kind.tv ? 'Vistas por último' : 'Vistos por último') : watching ? 'Assistidas por último' : 'Salvos por último', when],
      ['oldest', rated ? (Kind.tv ? 'Vistas primeiro' : 'Vistos primeiro') : watching ? 'Paradas há mais tempo' : 'Salvos primeiro', when],
      ...(rated ? [['rating', this.tab === 'partner' ? `Nota de ${pn}` : 'Sua nota', 'Notas']] : []),
      ['vote', 'Nota do TMDB', 'Notas'],
      ['short', 'Mais curtos', 'Duração'], ['long', 'Mais longos', 'Duração'],
      ['new', 'Mais novos', 'Lançamento'], ['old', 'Mais antigos', 'Lançamento'],
      ['az', 'Título de A a Z', 'Título'],
    ];
  },
  sorter() {
    const at = (e) => e.watchedAt || e.updatedAt || e.addedAt || 0;
    const m = (e) => e.movie || {};
    const last = (v, dir) => (v == null || v === 0 ? Infinity : dir * v); // sem dado vai para o fim
    return {
      recent: (a, b) => at(b) - at(a),
      oldest: (a, b) => at(a) - at(b),
      rating: (a, b) => last(a.rating, -1) - last(b.rating, -1) || at(b) - at(a),
      vote: (a, b) => last(m(a).vote, -1) - last(m(b).vote, -1),
      short: (a, b) => last(m(a).runtime, 1) - last(m(b).runtime, 1),
      long: (a, b) => last(m(a).runtime, -1) - last(m(b).runtime, -1),
      new: (a, b) => last(m(a).year, -1) - last(m(b).year, -1),
      old: (a, b) => last(m(a).year, 1) - last(m(b).year, 1),
      az: (a, b) => String(m(a).title || '').localeCompare(String(m(b).title || ''), 'pt-BR'),
    }[this.sort] || ((a, b) => at(b) - at(a));
  },
  render() {
    const pn = partnerName().split(/\s+/)[0];
    const tv = Kind.tv, K = Kind.store();
    const tabs = tv
      ? [['watching', 'Assistindo', K.my.progress.size], ['watched', 'Assistidas', K.my.watched.size], ['watchlist', 'Quero ver', K.my.watchlist.size]]
      : [['watched', 'Vistos', K.my.watched.size], ['watchlist', 'Quero ver', K.my.watchlist.size]];
    if (S.couple) {
      tabs.push(
        ...(tv ? [['partnerWatching', `${pn} assiste`, K.their.progress.size]] : []),
        ['partner', `${pn} viu`, K.their.watched.size],
        ['partnerWl', `${pn} quer ver`, K.their.watchlist.size],
        ['couple', 'Do casal', K.coupleList.size],
      );
    }
    if (!tabs.some((t) => t[0] === this.tab)) this.tab = tabs[0][0];
    $('#list-tabs').innerHTML = tabs.map(([k, l, n]) => `<button class="seg__btn ${k === this.tab ? 'is-active' : ''}" data-ltab="${k}" type="button">${esc(l)} <span>${n}</span></button>`).join('');

    if (tv) {
      $('#list-stats').innerHTML = `
      <div class="stat"><b>${K.my.progress.size}</b><span>assistindo</span></div>
      <div class="stat"><b>${K.my.watched.size}</b><span>assistidas</span></div>
      <div class="stat"><b>${S.couple ? K.coupleList.size : K.my.watchlist.size}</b><span>${S.couple ? 'na lista do casal' : 'quero ver'}</span></div>`;
    } else {
      const mins = [...S.my.watched.values()].reduce((s, e) => s + ((e.movie && e.movie.runtime) || 110), 0);
      $('#list-stats').innerHTML = `
      <div class="stat"><b>${S.my.watched.size}</b><span>vistos</span></div>
      <div class="stat"><b>${Math.round(mins / 60)}h</b><span>de tela</span></div>
      <div class="stat"><b>${S.couple ? S.coupleList.size : S.my.watchlist.size}</b><span>${S.couple ? 'na lista do casal' : 'quero ver'}</span></div>`;
    }

    const src = {
      watching: K.my.progress, watched: K.my.watched, watchlist: K.my.watchlist,
      partnerWatching: K.their.progress, partner: K.their.watched, partnerWl: K.their.watchlist, couple: K.coupleList,
    }[this.tab] || new Map();
    const all = [...src.values()].filter((e) => e.movie);
    // ordenação: se a escolhida não existe nesta aba (ex.: nota em "Quero ver"), volta para a padrão
    const sorts = this.sorts();
    if (!sorts.some(([k]) => k === this.sort)) this.sort = 'recent';
    this.sortDD.set(sorts.map(([value, label, group]) => ({ value, label, group })), this.sort);
    // gêneros presentes nesta aba, do mais comum ao menos comum
    const gcount = new Map();
    all.forEach((e) => (e.movie.genres || []).forEach((g) => gcount.set(g, (gcount.get(g) || 0) + 1)));
    const genres = [...gcount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
    if (this.genre !== 'all' && !gcount.has(this.genre)) this.genre = 'all';
    this.genreDD.set([{ value: 'all', label: 'Todos', count: all.length }, ...genres.map(([g, n]) => ({ value: g, label: g, count: n }))], this.genre);
    $('#list-filter').hidden = !all.length;
    const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = norm(this.q);
    const arr = all
      .filter((e) => this.genre === 'all' || (e.movie.genres || []).includes(this.genre))
      .filter((e) => !q || [e.movie.title, e.movie.original, e.movie.director, e.review].some((t) => norm(t).includes(q)))
      .sort(this.sorter());
    const filtered = arr.length !== all.length;
    $('#list-count').textContent = filtered ? `${arr.length} de ${all.length} ${tv ? 'séries' : 'filmes'}` : '';
    const theirs = this.tab === 'partner' || this.tab === 'partnerWl' || this.tab === 'partnerWatching';
    const watching = this.tab === 'watching' || this.tab === 'partnerWatching';
    const html = arr.map((e) => {
      const mv = reg(e.movie);
      const by = this.tab === 'couple' && e.addedBy ? ' por ' + esc(e.addedBy === S.user.uid ? myName() : partnerName()) : '';
      const a = tv ? 'a' : 'o';
      const when = watching ? `<span class="litem__ep">T${e.season} · E${e.episode}</span>${e.epName ? ` ${esc(e.epName)}` : ''} · ${fmtAgo(e.updatedAt)}`
        : e.watchedAt ? `Vist${a} ${fmtAgo(e.watchedAt)}` : `Salv${a} ${fmtAgo(e.addedAt)}${by}`;
      let note = '';
      if (this.tab === 'partner' && K.my.watched.has(mv.id)) note = ' · você também viu';
      if (this.tab === 'partnerWatching') {
        const mine = K.my.progress.get(mv.id);
        if (mine) note = ` · você está em T${mine.season} E${mine.episode}`;
        else if (K.my.watched.has(mv.id)) note = ' · você já viu';
      }
      if (this.tab === 'partnerWl') {
        if (K.my.watchlist.has(mv.id)) note = ' · <b class="match">vocês dois querem ver</b>';
        else if (K.my.watched.has(mv.id)) note = ' · você já viu';
      }
      if (this.tab === 'watchlist' && K.their.watchlist.has(mv.id)) note = ` · <b class="match">${esc(pn)} também quer ver</b>`;
      if (this.tab === 'watching') {
        const tp = K.their.progress.get(mv.id);
        if (tp) note = ` · <b class="match">${esc(pn)} está em T${tp.season} E${tp.episode}</b>`;
      }
      // estrelas, frase e selo "juntos"
      let extra = '';
      if (this.tab === 'watched' || this.tab === 'partner') {
        if (e.together) note += ' · <b class="match">juntos</b>';
        if (e.rating) extra += `<span class="litem__rate">${starsHTML(e.rating)}${e.review ? ` <q>${esc(e.review)}</q>` : ''}</span>`;
      }
      const rm = { watched: 'unwatch', watchlist: 'unlist', couple: 'uncouple', watching: 'unprogress' }[this.tab];
      // assistindo: continuar de onde parou (se o episódio estiver na playlist) e escolher episódio
      let cont = '';
      if (this.tab === 'watching') {
        const sh = Playlist.findShow(mv);
        const url = sh && Playlist.episodeUrl(sh, e.season, e.episode);
        cont = `${url ? `<button class="btn btn--icon btn--play" data-action="continue" data-s="${e.season}" data-e="${e.episode}" type="button" aria-label="Continuar T${e.season} E${e.episode}" title="Continuar T${e.season} E${e.episode}" data-own-pop><i data-lucide="play"></i></button>` : ''}
          <button class="btn btn--icon" data-action="episodes" type="button" aria-label="Temporadas e episódios" title="Temporadas e episódios"><i data-lucide="list-video"></i></button>`;
      }
      // na lista do par: salvar na minha lista e mandar para a lista do casal
      const mine = theirs
        ? `${this.tab === 'partnerWl' || this.tab === 'partnerWatching' ? '<button class="btn btn--icon btn--wl" data-action="watchlist" type="button" aria-label="Também quero ver"><i data-lucide="bookmark"></i></button>' : ''}
           <button class="btn btn--icon btn--cl" data-action="couplelist" type="button" aria-label="Lista do casal"><i data-lucide="heart"></i></button>`
        : '';
      return `<div class="litem" data-id="${esc(mv.id)}">
        ${posterHTML(mv, 'poster--litem', 'w154')}
        <div class="litem__info"><b>${esc(mv.title)}</b><small>${esc([mv.year, fmtRuntime(mv.runtime)].filter(Boolean).join(' · '))}</small><span class="litem__when">${when}${note}</span>${extra}</div>
        <div class="litem__actions">
          ${cont}
          ${this.tab !== 'watched' && this.tab !== 'partner' && this.tab !== 'partnerWatching' ? `<button class="btn btn--icon btn--watch" data-action="watch" type="button" aria-label="${tv ? 'Marcar série como assistida' : 'Marcar como visto'}"><i data-lucide="check"></i></button>` : ''}
          ${this.tab === 'watched' ? `<button class="btn btn--icon ${e.rating ? 'is-rated' : ''}" data-action="rate" type="button" aria-label="Avaliar"><i data-lucide="star"></i></button>` : ''}
          ${mine}
          <button class="btn btn--icon" data-action="details" type="button" aria-label="Detalhes"><i data-lucide="info"></i></button>
          ${rm ? `<button class="btn btn--icon btn--danger" data-action="${rm}" type="button" aria-label="Remover"><i data-lucide="x"></i></button>` : ''}
        </div>
      </div>`;
    }).join('');
    const empty = tv ? {
      watching: 'Nenhuma série em andamento. Abra uma série e toque em “Temporadas e episódios”.',
      watched: 'Nenhuma série assistida ainda.',
      watchlist: 'Nenhuma série em “Quero ver”.',
      partnerWatching: `${esc(partnerName())} não está assistindo nenhuma série agora.`,
      partner: `${esc(partnerName())} ainda não marcou séries como assistidas.`,
      partnerWl: `${esc(partnerName())} ainda não salvou séries em “Quero ver”.`,
      couple: 'A lista do casal está vazia. Use o coração nos detalhes de uma série.',
    }[this.tab] : {
      watched: 'Nenhum filme visto ainda.',
      watchlist: 'Sua lista está vazia.',
      partner: `${esc(partnerName())} ainda não marcou filmes como vistos.`,
      partnerWl: `${esc(partnerName())} ainda não salvou nada em “Quero ver”.`,
      couple: 'A lista do casal está vazia. Use o coração nos detalhes de um filme.',
    }[this.tab];
    $('#list-items').innerHTML = html || (all.length
      ? `<div class="empty"><p>Nenhum${tv ? 'a série' : ' filme'} com esse filtro.</p><button class="btn btn--sm" id="list-reset" type="button">Limpar filtros</button></div>`
      : `<div class="empty"><p>${empty}</p><p class="muted">Explore o catálogo de ${tv ? 'séries' : 'filmes'} e marque o que já viu.</p></div>`);
    const rs = $('#list-reset');
    if (rs) rs.onclick = () => { this.q = ''; this.genre = 'all'; $('#list-search').value = ''; $('#list-search-clear').hidden = true; this.render(); };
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
      const sh = e.target.closest('[data-recap="share"]');
      if (sh) this.share(sh);
      if (e.target.closest('[data-recap="pp"]')) (this.paused ? this.resume() : this.pause());
    });
  },

  /** gera a imagem 1080×1920 e abre o compartilhamento do celular (ou baixa no computador) */
  async share(btn) {
    if (!this.stats) return;
    this.pause();
    const label = $('span', btn); const old = label.textContent;
    label.textContent = 'Gerando imagem…'; btn.disabled = true;
    try {
      const blob = await renderShareImage(this.stats, this.opts);
      const tvk = this.stats.kind === 'tv';
      const file = new File([blob], tvk ? 'recap-series-para-assistir.png' : 'recap-filmes-para-assistir.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: tvk ? 'Meu recap de séries' : 'Meu recap de filmes' }).catch(() => {});
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast('Imagem baixada');
      }
    } catch (err) { console.error(err); toast('Não consegui gerar a imagem'); }
    label.textContent = old; btn.disabled = false;
  },

  /** séries: histórico de episódios + séries terminadas de cada um (o casal junta os dois, sem repetir episódio) */
  tvSrc(who) {
    const toList = (m) => [...m.values()].filter((e) => e.movie && e.watchedAt);
    const mine = { log: S.tv.my.log || [], watched: toList(S.tv.my.watched) };
    const theirs = { log: S.tv.their.log || [], watched: toList(S.tv.their.watched) };
    if (who === 'partner') return theirs;
    if (who === 'couple') {
      const eps = new Map();
      [...mine.log, ...theirs.log].forEach((x) => { const k = `${x.show.id}|${x.season}|${x.episode}`; const p = eps.get(k); if (!p || x.at < p.at) eps.set(k, x); });
      const all = new Map();
      [...mine.watched, ...theirs.watched].forEach((e) => { const p = all.get(e.movie.id); if (!p || e.watchedAt < p.watchedAt) all.set(e.movie.id, e); });
      return { log: [...eps.values()], watched: [...all.values()] };
    }
    return mine;
  },
  /** carrega o histórico de episódios (seu e do par) e redesenha quando chega */
  needLogs() {
    if (!S.user) return Promise.resolve();
    const want = [['my', S.user.uid]];
    if (S.couple && S.partnerId) want.push(['their', S.partnerId]);
    const missing = want.filter(([w, uid]) => !(S.tv[w].log && S.tv[w].logUid === uid));
    if (!missing.length) return Promise.resolve();
    return Promise.all(missing.map(([w]) => Cloud.loadTvLog(w)));
  },
  logsReady() {
    const okMy = S.tv.my.log && S.user && S.tv.my.logUid === S.user.uid;
    const okTheir = !S.couple || !S.partnerId || (S.tv.their.log && S.tv.their.logUid === S.partnerId);
    return !!(okMy && okTheir);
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
    const tv = Kind.tv;
    if (tv && !this.logsReady()) {
      this.needLogs().then(() => { if (Router.current === 'recap' && Kind.tv && this.logsReady()) { this.renderControls(); if (!this.open) this.start(); } });
    }
    // arquivo: meses fechados e Wrapped do ano (só os que têm filmes/episódios)
    const tvs = tv ? this.tvSrc(this.who) : null;
    const arc = archive(tv ? [...tvs.log.map((x) => ({ movie: x.show, watchedAt: x.at })), ...tvs.watched] : this.entries(this.who));
    const archived = [...arc.years, ...arc.months];
    $('#recap-controls').innerHTML = `
      <div class="seg seg--small">${Object.entries(PERIODS).map(([k, p]) => `<button class="seg__btn ${k === this.period ? 'is-active' : ''}" data-period="${k}" type="button">${p.label}</button>`).join('')}</div>
      <div class="seg seg--small">${whos.map(([k, l]) => `<button class="seg__btn ${k === this.who ? 'is-active' : ''}" data-who="${k}" type="button">${esc(l)}</button>`).join('')}</div>
      ${archived.length ? `<p class="kicker recap__arc-k">Recaps prontos</p>
      <div class="recap__arc">${archived.map((a) => `<button class="chip-btn ${a.key === this.period ? 'is-active' : ''} ${a.type === 'year' ? 'is-year' : ''}" data-period="${a.key}" type="button">${esc(a.type === 'year' ? a.label : a.label.replace(/ \d{4}$/, (y) => ' ’' + y.trim().slice(2)))}<sup>${a.n}</sup></button>`).join('')}</div>` : ''}`;
    if (tv) {
      const t = computeTVStats(tvs, this.period);
      const epsOf = new Map(t.topShows.map((c) => [c.movie.id, c.eps]));
      $('#recap-list').innerHTML = !this.logsReady() ? '<p class="muted small"><span class="spinner"></span>Carregando os episódios…</p>'
        : t.movies.length
          ? t.movies.slice(0, 12).map((m) => { const n = epsOf.get(m.id); return `<div class="mini" data-id="${esc(m.id)}">${posterHTML(reg(m), 'poster--mini', 'w92')}<div><b>${esc(m.title)}</b><small>${esc([m.year, n ? `${n} episódio${n > 1 ? 's' : ''}` : t.finished.some((x) => x.id === m.id) ? 'terminada' : ''].filter(Boolean).join(' · '))}</small></div></div>`; }).join('')
          : '<p class="muted small">Nenhum episódio no período. O recap de séries conta os episódios que você marca na tela de temporadas.</p>';
      return;
    }
    const s = computeStats(this.entries(this.who), this.period);
    $('#recap-list').innerHTML = s.movies.length
      ? s.movies.slice(0, 12).map((m) => `<div class="mini" data-id="${esc(m.id)}">${posterHTML(reg(m), 'poster--mini', 'w92')}<div><b>${esc(m.title)}</b><small>${esc([m.year, fmtRuntime(m.runtime)].filter(Boolean).join(' · '))}</small></div></div>`).join('')
      : '<p class="muted small">Nenhum filme no período.</p>';
  },

  async start(forceOpen) {
    const tv = Kind.tv, kind = Kind.cur;
    const tok = this.startTok = (this.startTok || 0) + 1;
    if (tv && !this.logsReady()) { await this.needLogs(); if (tok !== this.startTok) return; }
    let s;
    if (tv) {
      s = computeTVStats(this.tvSrc(this.who), this.period, S.couple ? { mine: this.tvSrc('me'), theirs: this.tvSrc('partner') } : null);
    } else {
      const cmp = S.couple ? { mine: this.entries('me'), theirs: this.entries('partner') } : null;
      s = computeStats(this.entries(this.who), this.period, cmp);
    }
    let rec = null;
    try {
      const st = Kind.store();
      const seen = new Set([...st.my.watched.keys(), ...st.their.watched.keys(),
        ...(tv ? [...S.tv.my.progress.keys(), ...S.tv.their.progress.keys(), ...(S.tv.my.log || []).map((x) => x.show.id)] : [])]);
      const params = { sort_by: 'vote_average.desc', 'vote_count.gte': tv ? 250 : 900, page: 1 + Math.floor(Math.random() * 4) };
      if (s.topGenre) params.with_genres = s.topGenre;
      const l = (await TMDB.discover(params, kind)).filter((m) => !seen.has(m.id) && m.poster);
      rec = l.length ? reg(l[Math.floor(Math.random() * Math.min(6, l.length))]) : null;
    } catch { /* sem recomendação */ }
    if (tok !== this.startTok) return;
    const [mineA, theirsA, oA] = achArgs(kind);
    const achievements = this.who === 'partner'
      ? computeAchievements(theirsA, mineA, { ...oA, myProgress: oA.theirProgress, theirProgress: oA.myProgress })
      : computeAchievements(mineA, theirsA, oA);
    this.stats = s;
    this.opts = { who: this.who, name: myName(), partnerName: partnerName(), rec, achievements };
    this.slides = buildSlides(s, this.opts);
    const root = $('#stories');
    root.innerHTML = `
      <div class="stories__bars">${this.slides.map(() => '<span class="sbar"><i></i></span>').join('')}</div>
      <div class="stories__top">
        <span class="stories__brand">Recap${tv ? ' · séries' : ''}</span>
        <span class="stories__range">${esc(periodInfo(this.period).label)}</span>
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
/* ---------- playlist pessoal: "Assistir agora" ---------- */
function addPlayButtons(root = document) {
  const hasList = Playlist.entries.length > 0 || Playlist.series.length > 0 || Playlist.apiSeries.length > 0, hasSite = !!Playlist.site;
  if (!hasList && !hasSite) return;
  let added = false;
  $$('.actions', root).forEach((box) => {
    if (box.querySelector('.btn--play')) return;
    const det = box.closest('.details'); if (det && det.querySelector('.play-block')) return; // nos detalhes já há o botão grande
    const host = box.closest('[data-id]'); if (!host) return;
    const mv = registry.get(host.dataset.id); if (!mv) return;
    const tv = isTV(mv.id);
    if (tv && box.closest('.details')) return; // nos detalhes da série há o bloco "onde parei"
    const inList = hasList && (tv ? Playlist.hasShow(mv) : Playlist.find(mv));
    if (!inList && !hasSite) return;
    const label = inList ? (tv ? 'Assistir episódios' : 'Assistir agora') : 'Assistir no meu site';
    const act = inList ? (tv ? 'episodes' : 'play') : 'site';
    box.insertAdjacentHTML('afterbegin', `<button class="btn btn--icon btn--play" data-action="${act}" type="button" aria-label="${label}" title="${label}"><i data-lucide="play"></i></button>`);
    added = true;
  });
  if (added) icons();
}
function playBlockHTML(mv) {
  const entry = Playlist.find(mv);
  if (entry) {
    const url = Playlist.urlFor(entry);
    return `<div class="play-block">
      <button class="btn btn--primary btn--block btn--watchnow" data-action="play" type="button"><i data-lucide="play"></i><span>Assistir agora</span></button>
      <a class="btn btn--link" href="${esc(Playlist.vlcUrl(url))}" rel="noopener">Abrir no VLC</a>
      <span class="play-block__from" title="${esc(entry.t)}">Da sua playlist: ${esc(entry.t)}</span>
    </div>`;
  }
  if (Playlist.site) {
    return `<div class="play-block">
      <button class="btn btn--primary btn--block btn--watchnow" data-action="site" type="button"><i data-lucide="play"></i><span>Assistir no meu site</span></button>
      <span class="play-block__from">${Playlist.siteHasSearch() ? 'Abre a busca do filme no seu site' : 'Abre o seu site e copia o nome do filme para colar na busca'}</span>
    </div>`;
  }
  return '';
}
function refreshDetailsPlay() {
  const tvp = $('#sheet-content .details [data-tvprog]');
  if (tvp) { const mv = registry.get(tvp.closest('[data-id]').dataset.id); if (mv) { tvp.outerHTML = tvProgressHTML(mv); icons(); } return; }
  if (Episodes.isOpen) { Episodes.refresh(); return; }
  const d = $('#sheet-content .details'); if (!d || d.querySelector('.play-block')) return;
  const mv = registry.get(d.dataset.id); if (!mv) return;
  const html = playBlockHTML(mv); if (!html) return;
  const actions = d.querySelector('.actions');
  if (actions) { actions.insertAdjacentHTML('beforebegin', html); icons(); }
}
/* sincroniza a playlist com a conta (área privada: só o dono lê) */
const PlaylistSync = {
  busy: false,
  async push() {
    if (!S.user) return;
    try {
      if (!Playlist.entries.length && !Playlist.series.length && !Playlist.apiSeries.length) { await Cloud.clearPlaylistCloud(); await Playlist.setSynced(0); return; }
      await Playlist.setSynced(await Cloud.savePlaylistCloud(Playlist.exportCompact()));
    } catch (e) { console.warn('playlist: não sincronizou', e); toast('A playlist ficou só neste aparelho (não consegui sincronizar com a conta).'); }
  },
  /** ao entrar: se a conta tem uma playlist mais nova que a do aparelho, traz */
  async pull() {
    if (!S.user || this.busy) return;
    this.busy = true;
    try {
      const meta = await Cloud.playlistCloudMeta();
      if (meta && (meta.parts || meta.sparts || meta.aparts) && (meta.updatedAt || 0) > Playlist.syncedAt) {
        await Playlist.importCompact(await Cloud.loadPlaylistCloud(meta));
        await Playlist.setSynced(meta.updatedAt);
        addPlayButtons(); if (Details.current) refreshDetailsPlay();
        const panel = $('#pl-panel'); if (panel) { panel.innerHTML = playlistPanelHTML(); icons(); bindPlaylistPanel(); }
      } else if (meta && !meta.parts && !meta.sparts && !meta.aparts && meta.site && !Playlist.site) {
        await Playlist.setSite(meta.site); addPlayButtons();
      }
    } catch (e) { console.warn('playlist: não baixou da conta', e); }
    this.busy = false;
  },
};

/* ---------- botão de favoritos: lê a playlist no endereço do próprio servidor e manda para cá ----------
   O servidor da playlist não deixa outros sites lerem (CORS). Um favorito clicado numa página
   DESSE servidor lê a playlist de lá (mesmo endereço, sem bloqueio) e entrega a esta aba. */
function bookmarkletCode(url) {
  const site = location.origin + location.pathname;
  const code = `(function(){var P=${JSON.stringify(url)},S=${JSON.stringify(site)},o=new URL(P).origin;`
    + `if(location.origin!==o){alert('Abra '+o+' nesta aba (qualquer página desse endereço) e clique no favorito de novo.');return;}`
    + `var w=window.open(S+'?receber-playlist','_blank');if(!w){alert('Permita pop-ups neste endereço e clique de novo.');return;}`
    + `var t=null,r=false,f=false,SL=[],go=function(){if(t&&r&&!f){f=true;w.postMessage({type:'fpa-playlist',text:t,notes:er,seriesList:SL,api:{host:o,user:U,pass:W}},new URL(S).origin);}};`
    + `window.addEventListener('message',function(e){if(e.source===w&&e.data&&e.data.type==='fpa-ready'){r=true;go();}});`
    // 1º a API dos apps (player_api.php: só os filmes, lista leve); se falhar, a playlist completa (get.php)
    + `var q=new URL(P).searchParams,U=q.get('username'),W=q.get('password'),er=[];`
    + `var m3u=function(){return fetch(P,{referrerPolicy:'no-referrer'}).then(function(x){if(!x.ok)throw new Error('playlist '+x.status);return x.text();});};`
    + `var api=function(){if(!U||!W)return Promise.reject(new Error('link sem usuário/senha'));`
    + `return fetch(o+'/player_api.php?username='+encodeURIComponent(U)+'&password='+encodeURIComponent(W)+'&action=get_vod_streams',{referrerPolicy:'no-referrer'})`
    + `.then(function(x){if(!x.ok)throw new Error('API '+x.status);return x.json();}).then(function(a){if(!Array.isArray(a)||!a.length)throw new Error('API sem filmes');`
    + `return '#EXTM3U\\n'+a.map(function(v){var n=String(v.name||'').replace(/["\\r\\n]/g,' ').trim();`
    + `return '#EXTINF:-1 tvg-name="'+n+'" group-title="Filmes",'+n+'\\n'+o+'/movie/'+encodeURIComponent(U)+'/'+encodeURIComponent(W)+'/'+v.stream_id+'.'+(v.container_extension||'mp4');}).join('\\n');});};`
    // séries: os episódios vêm da playlist completa (get.php); só as linhas de /series/ seguem para cá
    + `var pick=function(x){var L=String(x||'').split(/\\r?\\n/),o2=[],inf=null;for(var i=0;i<L.length;i++){var l=L[i].trim();`
    + `if(l.indexOf('#EXTINF')===0){inf=l;continue;}if(!l||l.charAt(0)==='#')continue;if(inf&&/\\/series\\//i.test(l))o2.push(inf,l);inf=null;}return o2;};`
    + `var full=o+'/get.php?username='+encodeURIComponent(U||'')+'&password='+encodeURIComponent(W||'')+'&type=m3u_plus&output=ts';`
    + `var ser=function(){return m3u().catch(function(e){er.push('séries: playlist do link '+e.message);return '';}).then(function(x){var a=pick(x);`
    + `if(a.length||!U||P===full)return a;if(x)er.push('séries: a playlist do link não tem episódios');`
    + `return fetch(full,{referrerPolicy:'no-referrer'}).then(function(y){if(!y.ok)throw new Error('playlist completa '+y.status);return y.text();}).then(pick)`
    + `.catch(function(e){er.push('séries: '+e.message);return [];});}).then(function(a){if(!a.length)er.push('séries: nenhum episódio encontrado no servidor');return a.join('\\n');});};`
    // lista de séries pela API (uma chamada só); os episódios o site busca quando a série é aberta
    + `var sl=function(){if(!U||!W)return Promise.resolve([]);return fetch(o+'/player_api.php?username='+encodeURIComponent(U)+'&password='+encodeURIComponent(W)+'&action=get_series',{referrerPolicy:'no-referrer'})`
    + `.then(function(x){if(!x.ok)throw new Error('API '+x.status);return x.json();}).then(function(a){if(!Array.isArray(a))throw new Error('resposta inesperada');`
    + `return a.map(function(s){return [String(s.name||''),s.series_id,String(s.releaseDate||s.release_date||s.year||'').slice(0,4)];});})`
    + `.catch(function(e){er.push('lista de séries: '+e.message);return [];});};`
    + `api().then(function(x){return Promise.all([ser(),sl()]).then(function(v){SL=v[1];return x+(v[0]?'\\n'+v[0]:'');});},function(e){er.push(e.message);return m3u();}).then(function(x){t=x;go();})`
    + `.catch(function(e){er.push(e.message);alert('Não consegui ler a playlist ('+er.join(' / ')+'). Se o servidor recusou (403), ele pode estar bloqueando o acesso pelo navegador.');});})();`;
  return 'javascript:' + encodeURIComponent(code);
}
function bookmarkletHelpHTML(url) {
  let host = ''; try { host = new URL(url).origin; } catch { /* ok */ }
  return `<p><b>Esse servidor não deixa outros sites lerem a playlist.</b> Use o botão de favoritos — ele lê a playlist no endereço do próprio servidor e manda para cá, sem baixar arquivo:</p>
    <p class="pl__bmrow"><a class="btn btn--primary btn--sm pl__bm" href="${esc(bookmarkletCode(url))}" draggable="true"><i data-lucide="bookmark"></i><span>Enviar playlist</span></a></p>
    <ol><li><b>Arraste</b> o botão acima para a barra de favoritos (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd> mostra a barra).</li>
      <li>Numa aba nova, abra <b>${esc(host)}</b> (o endereço do servidor da playlist; pode aparecer uma página em branco ou de erro, tudo bem).</li>
      <li>Clique no favorito <b>Enviar playlist</b>. Uma aba deste site abre e pergunta se pode importar.</li></ol>
    <p class="muted small">O favorito guarda o link da playlist (com usuário e senha) só no seu navegador. Se a senha mudar (ou se você arrastou uma versão antiga do botão), apague o favorito e arraste de novo.</p>`;
}
function bindBookmarklet(root) {
  icons();
  $$('.pl__bm', root).forEach((a) => { a.onclick = (e) => { e.preventDefault(); toast('Arraste este botão para a barra de favoritos — ele funciona clicado na página do servidor da playlist.'); }; });
}
/** aba aberta pelo favorito: avisa que está pronta e recebe a playlist */
const PlaylistReceive = {
  want: new URLSearchParams(location.search).has('receber-playlist'),
  sent: false, done: false,
  init() {
    if (!this.want) return;
    window.addEventListener('message', async (e) => {
      const d = e.data;
      if (this.done || !d || d.type !== 'fpa-playlist' || typeof d.text !== 'string' || e.source !== window.opener) return;
      this.done = true;
      let host = e.origin; try { host = new URL(e.origin).host; } catch { /* ok */ }
      if (!(await confirmBox({ title: 'Importar a playlist?', text: `Recebida de <b>${esc(host)}</b>. Ela substitui a playlist atual e fica salva na sua conta.`, ok: 'Importar' }))) { this.done = false; return; }
      try {
        const notes = Array.isArray(d.notes) ? d.notes.slice(0, 6).map((x) => String(x).slice(0, 120)).join(' · ') : '';
        const seriesList = Array.isArray(d.seriesList) ? d.seriesList.filter((x) => Array.isArray(x) && x.length >= 2) : [];
        const api = d.api && typeof d.api.host === 'string' && d.api.host === e.origin ? d.api : null;
        await Playlist.importText(d.text, host, seriesList.length ? '' : notes, { seriesList, api });
        await Playlist.setSynced(0);
        toast(`Playlist importada: ${plSummary(Playlist.meta)} — sincronizando com a sua conta…`);
        $$('.btn--play, .play-block').forEach((el) => el.remove()); addPlayButtons();
        await PlaylistSync.push();
        if (Playlist.syncedAt) toast(`Pronto: ${plSummary(Playlist.meta)} na sua conta. Já pode fechar a outra aba.`);
      } catch (err) { toast(esc(err.message || 'Não consegui ler a playlist')); }
    });
  },
  ready() {
    if (!this.want || this.sent || !S.user || !window.opener) return;
    this.sent = true;
    window.opener.postMessage({ type: 'fpa-ready' }, '*');
    history.replaceState(null, '', location.pathname + location.hash);
  },
};
PlaylistReceive.init();

const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
/** por que a importação não trouxe séries (para o usuário entender e poder me mandar) */
function seriesHint(m) {
  if (m.seriesLinks && m.unparsed && m.unparsed.length) {
    return `<b>Achei ${m.seriesLinks.toLocaleString('pt-BR')} links de episódios, mas não reconheci o formato dos nomes.</b> Exemplos: ${m.unparsed.slice(0, 3).map((x) => `“${esc(x)}”`).join(', ')}.`;
  }
  if (m.note) return `<b>Sem séries nesta importação.</b> O que aconteceu: ${esc(m.note)}.`;
  if (m.seriesLinks === 0) return '<b>Sem séries nesta importação:</b> a playlist recebida não tinha nenhum link de episódio (/series/). Se importou pelo botão de favoritos, apague o favorito antigo, arraste o novo (logo abaixo, em “Outras formas de importar”) e importe de novo.';
  return 'Sem séries nesta importação. Para trazer os episódios, importe de novo — pelo link ou pelo botão de favoritos novo (apague o antigo e arraste outra vez).';
}
/** "41.987 filmes e 1.203 séries (38.410 episódios)" */
function plSummary(m) {
  if (!m) return '';
  const f = (n) => (n || 0).toLocaleString('pt-BR');
  const films = `<b>${f(m.count)}</b> filme${m.count === 1 ? '' : 's'}`;
  const shows = (m.shows || 0) + (m.apiShows || 0);
  if (!shows) return films;
  return `${films} · <b>${f(shows)}</b> série${shows === 1 ? '' : 's'}${m.shows ? ` (${f(m.episodes)} episódios)` : ''}`;
}
function playlistPanelHTML() {
  const m = Playlist.meta, c = Playlist.creds || {};
  return `<p class="kicker">Assistir direto</p>
    <h3 class="invite__title">Sua <em>playlist</em></h3>
    <p class="muted small">Com a playlist, o botão <b>“Assistir agora”</b> leva direto ao <b>link do filme</b> — ou do <b>episódio</b>, nas séries —, numa nova aba. A lista fica salva na sua conta, só para você (nem o seu par vê), e aparece sozinha nos seus outros aparelhos.</p>
    ${m ? `<p class="pl__status">${plSummary(m)} · importada ${fmtAgo(m.importedAt)} · ${Playlist.syncedAt ? 'sincronizada na sua conta' : 'só neste aparelho'}</p>
      ${!m.shows && !m.apiShows ? `<p class="pl__hint">${seriesHint(m)}</p>` : ''}` : '<p class="pl__status">Nenhuma playlist ainda.</p>'}
    <div class="pl__link">
      <span class="pl__mask">
        <input id="pl-url" type="${Playlist.url ? 'password' : 'url'}" inputmode="url" autocomplete="off" data-lpignore="true" data-1p-ignore spellcheck="false" placeholder="Link da playlist (http://…)" value="${esc(Playlist.url || '')}">
        ${Playlist.url ? '<button class="pl__eye" id="pl-url-eye" type="button" aria-label="Mostrar o link" aria-pressed="false"><i data-lucide="eye"></i></button>' : ''}
      </span>
      <button class="btn btn--sm ${m ? '' : 'btn--primary'}" id="pl-url-go" type="button"><i data-lucide="link"></i><span>${m ? 'Atualizar' : 'Importar link'}</span></button>
    </div>
    <div class="pl__help" id="pl-help" hidden></div>
    <details class="pl__adv">
      <summary>Outras formas de importar</summary>
      <div class="invite__row">
        <label class="btn"><input type="file" id="pl-file" accept=".m3u,.m3u8,audio/x-mpegurl,application/x-mpegurl,text/plain" hidden><i data-lucide="upload"></i><span>Arquivo .m3u</span></label>
        <button class="btn" id="pl-paste-toggle" type="button"><i data-lucide="clipboard"></i><span>Colar o texto</span></button>
      </div>
      ${Playlist.url && !isIOS() ? `<div class="pl__help pl__help--soft">${bookmarkletHelpHTML(Playlist.url)}</div>` : ''}
      <div class="pl__paste" id="pl-paste" hidden>
        <textarea id="pl-text" rows="4" placeholder="#EXTM3U&#10;#EXTINF:-1 tvg-name=&quot;Nome do filme (2014)&quot; ...&#10;http://..."></textarea>
        <button class="btn btn--sm" id="pl-paste-save" type="button">Importar texto</button>
      </div>
    </details>
    ${m ? `<details class="pl__adv"><summary>Usuário e senha da playlist</summary>
        <p class="muted small">Se a senha mudar, atualize aqui — os links dos filmes (formato <code>/movie/usuário/senha/…</code>) são ajustados sem importar de novo.</p>
        <div class="pl__credrow">
          <input id="pl-user" autocomplete="off" placeholder="Usuário" value="${esc(c.user || '')}">
          <input id="pl-pass" type="password" autocomplete="off" placeholder="Senha" value="${esc(c.pass || '')}">
          <button class="btn btn--sm" id="pl-creds-save" type="button">Salvar</button>
        </div></details>
      <button class="btn btn--link btn--danger" id="pl-clear" type="button">Remover playlist</button>` : ''}

    <div class="pl__site">
      <p class="kicker">Para filmes fora da playlist</p>
      <p class="muted small">Opcional: o endereço do seu site de filmes. Filmes que não estão na playlist ganham “Assistir no meu site”, que abre o site e copia o nome do filme. Use <code>{titulo}</code> se o site tiver busca pelo endereço.</p>
      <div class="pl__link">
        <input id="pl-site" type="url" inputmode="url" autocomplete="off" placeholder="http://… endereço do seu site" value="${esc(Playlist.site || '')}">
        <button class="btn btn--sm" id="pl-site-save" type="button"><span>Salvar</span></button>
      </div>
      ${Playlist.site ? '<button class="btn btn--link btn--danger" id="pl-site-clear" type="button">Remover site</button>' : ''}
    </div>
    <p class="pl__legal">O site não fornece filmes: só leva você aos links que você mesmo importou. Use apenas fontes que você tem direito de acessar.</p>`;
}
function bindPlaylistPanel() {
  const panel = $('#pl-panel'); if (!panel) return;
  const refresh = () => { panel.innerHTML = playlistPanelHTML(); icons(); bindPlaylistPanel(); $$('.btn--play, .play-block').forEach((el) => el.remove()); addPlayButtons(); };
  const done = async (n) => {
    await Playlist.setSynced(0);
    toast(`Playlist importada: ${plSummary(Playlist.meta)} — sincronizando com a sua conta…`);
    refresh();
    await PlaylistSync.push();
    if ($('#pl-panel')) { $('#pl-panel').innerHTML = playlistPanelHTML(); icons(); bindPlaylistPanel(); }
  };
  const doImport = async (text, source) => {
    try { await done(await Playlist.importText(text, source)); } catch (err) { toast(esc(err.message || 'Não consegui ler a playlist')); }
  };
  bindBookmarklet(panel);
  const eye = $('#pl-url-eye');
  if (eye) eye.onclick = () => {
    const inp = $('#pl-url'), show = inp.type === 'password';
    inp.type = show ? 'url' : 'password';
    eye.setAttribute('aria-pressed', String(show));
    eye.setAttribute('aria-label', show ? 'Esconder o link' : 'Mostrar o link');
    eye.innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}"></i>`; icons();
  };
  const go = $('#pl-url-go');
  if (go) go.onclick = async () => {
    const url = $('#pl-url').value.trim();
    if (!/^https?:\/\//i.test(url)) { toast('Cole um link que comece com http:// ou https://'); return; }
    go.disabled = true; $('span', go).textContent = 'Lendo…';
    try { const { n } = await Playlist.importUrl(url); await done(n); }
    catch (err) {
      go.disabled = false; $('span', go).textContent = Playlist.meta ? 'Atualizar' : 'Importar link';
      if (err.code !== 'BLOCKED') { toast(esc(err.message || 'Não consegui ler a playlist')); return; }
      const help = $('#pl-help');
      help.hidden = false;
      help.innerHTML = isIOS()
        ? `<p><b>O iPhone não deixa sites lerem esse link.</b> Faça a importação uma vez no <b>computador</b> (Chrome), entrando com esta mesma conta — a playlist aparece aqui sozinha.</p>`
        : bookmarkletHelpHTML(url);
      bindBookmarklet(help);
      help.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };
  const f = $('#pl-file');
  if (f) f.onchange = async () => { const file = f.files && f.files[0]; f.value = ''; if (file) doImport(await file.text(), file.name); };
  const tg = $('#pl-paste-toggle'); if (tg) tg.onclick = () => { $('#pl-paste').hidden = !$('#pl-paste').hidden; };
  const ps = $('#pl-paste-save'); if (ps) ps.onclick = () => doImport($('#pl-text').value, 'texto colado');
  const cl = $('#pl-clear');
  if (cl) cl.onclick = async () => {
    if (!(await confirmBox({ title: 'Remover a playlist?', text: 'Ela sai deste aparelho e da sua conta (some também nos seus outros aparelhos).', ok: 'Remover', danger: true }))) return;
    const site = Playlist.site;
    await Playlist.clear(); await Playlist.setSite(site);
    await PlaylistSync.push();
    toast('Playlist removida'); refresh();
  };
  const cs = $('#pl-creds-save');
  if (cs) cs.onclick = async () => { await Playlist.setCreds($('#pl-user').value, $('#pl-pass').value); await PlaylistSync.push(); toast('Usuário e senha atualizados'); };
  const ss = $('#pl-site-save');
  if (ss) ss.onclick = async () => {
    const v = $('#pl-site').value.trim();
    if (v && !/^https?:\/\//i.test(v)) { toast('Cole um endereço que comece com http:// ou https://'); return; }
    await Playlist.setSite(v); if (Playlist.entries.length) await PlaylistSync.push();
    toast(v ? 'Site salvo' : 'Site removido'); refresh();
  };
  const sc = $('#pl-site-clear');
  if (sc) sc.onclick = async () => { await Playlist.setSite(''); if (Playlist.entries.length) await PlaylistSync.push(); toast('Site removido'); refresh(); };
}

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
    <div class="pl" id="pl-panel">${playlistPanelHTML()}</div>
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
  bindPlaylistPanel();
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
    // o catálogo rola na própria área; a página em si não rola nessa aba
    document.documentElement.classList.toggle('home-locked', name === 'home');
    const G = FXE().genie; if (G) G.setActive(name === 'home');
    const F = FXE().field; if (F) F.setActive(name === 'home');
    if (name !== 'home') $('#feed-counter').classList.remove('show');
    if (name === 'recap') { Recap.renderControls(); Recap.start(); }
    if (name === 'list') MyList.render();
    if (name === 'merge') Casal.render();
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
  const ks = e.target.closest('[data-kindset]');
  if (ks) { Kind.set(ks.dataset.kindset); return; }
  // episódios: tudo síncrono até abrir o link
  const epBtn = e.target.closest('[data-ep-play], [data-ep-mark], [data-ep-go]');
  if (epBtn && Episodes.show) {
    const row = epBtn.closest('[data-s]') || epBtn;
    const s = +row.dataset.s, ep = +row.dataset.e;
    Episodes.choose(Episodes.show, s, ep, !epBtn.hasAttribute('data-ep-mark'));
    if (epBtn.hasAttribute('data-ep-go') && s !== Episodes.season) Episodes.loadSeason(s);
    return;
  }
  const season = e.target.closest('[data-season]');
  if (season && Episodes.isOpen) { Episodes.loadSeason(season.dataset.season); return; }
  if (e.target.closest('[data-eps-back]')) { Details.open(Episodes.id); return; }
  const cont = e.target.closest('[data-action="continue"]');
  if (cont) {
    const host = cont.closest('[data-id]'); const id = host && host.dataset.id;
    const show = registry.get(id) || (S.tv.my.progress.get(id) || {}).movie;
    if (show) {
      pop(e, cont, { count: 30 });
      const p = S.tv.my.progress.get(id) || {};
      const same = p.season === +cont.dataset.s && p.episode === +cont.dataset.e;
      Episodes.choose(show, +cont.dataset.s, +cont.dataset.e, true, same ? p.epName : '');
    }
    return;
  }
  const person = e.target.closest('[data-person]');
  if (person) { Filmo.open(person.dataset.person, person.dataset.role, person.textContent, person.dataset.pkind || 'movie'); return; }
  const fback = e.target.closest('[data-filmo-back]');
  if (fback) { Details.open(fback.dataset.filmoBack); return; }
  if (await Invites.handle(e)) return;
  if (await Match.handle(e)) return;
  if (await Agenda.handle(e)) return;
  const btn = e.target.closest('[data-action]');
  if (!btn) {
    const big = e.target.closest('.reel__poster, .merge-slot__stage .poster, .w-rec, .poster--details, .poster--result');
    if (big) { pop(e, big, { count: 34, power: 1.1 }); return; }
    const ctl = e.target.closest('.btn:not([data-own-pop]), .chip-btn, .seg__btn, .topnav__link, .bnav__item, .me-btn, .dd__btn, .dd__opt');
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
    if (action === 'episodes') { Episodes.open(id); return; }
    if (action === 'unprogress') {
      const t = (base || (S.tv.my.progress.get(id) || {}).movie || {}).title || 'Série';
      await Cloud.clearProgress(id);
      toast(`<b>${esc(t)}</b> saiu de “Assistindo”`);
      return;
    }
    if (action === 'site') {
      const m = registry.get(id) || (ST(id).my.watched.get(id) || {}).movie;
      const url = Playlist.siteFor(m);
      if (!url) { toast('Configure “Seu site de filmes” na sua conta (bolinha no canto)'); return; }
      // abre primeiro (precisa ser no mesmo toque para o navegador não bloquear), depois copia o nome
      window.open(url, '_blank', 'noopener');
      if (!Playlist.siteHasSearch() && navigator.clipboard) {
        navigator.clipboard.writeText(m.title).then(() => toast(`<b>${esc(m.title)}</b> copiado — cole na busca do seu site`)).catch(() => toast(`Procure por <b>${esc(m.title)}</b> no seu site`));
      }
      pop(e, btn, { count: 24 });
      return;
    }
    if (action === 'play') {
      const m = registry.get(id) || await full(id);
      const url = Playlist.urlFor(Playlist.find(m));
      if (!url) { toast('Esse filme não está na sua playlist'); return; }
      pop(e, btn, { count: 30 });
      window.open(url, '_blank', 'noopener');
      return;
    }
    if (action === 'rate') { openRating(id); return; }
    if (action === 'together') {
      const m = registry.get(id) || (ST(id).my.watched.get(id) || {}).movie;
      const on = !(ST(id).my.watched.get(id) || {}).together;
      if (on) pop(e, btn, { count: 34 });
      await Cloud.setTogether(m, on);
      toast(on ? `Marcado como visto juntos — entrou nos vistos de ${esc(partnerName().split(/\s+/)[0])}` : 'Não é mais “juntos”');
      return;
    }
    if (action === 'trailer') { const m = await full(id); if (m.trailer) Details.playTrailer(m); else toast('Sem trailer disponível'); return; }
    if (action === 'schedule') { Agenda.openSchedule(registry.get(id) || await full(id)); return; }
    const st = ST(id), tv = isTV(id);
    if (action === 'watch') {
      if (st.my.watched.has(id)) { await Cloud.unmarkWatched(id); toast(`<b>${esc(base ? base.title : tv ? 'Série' : 'Filme')}</b> saiu ${tv ? 'das assistidas' : 'dos vistos'}`); return; }
      pop(e, btn, { count: 40, power: 1.15 });
      const m = await full(id); // duração e direção entram no recap
      await Cloud.markWatched(m);
      toast(tv ? `<b>${esc(m.title)}</b> marcada como assistida` : `<b>${esc(m.title)}</b> entrou no seu recap`, { label: 'Avaliar', run: () => openRating(id) });
      return;
    }
    if (action === 'watchlist') {
      if (st.my.watchlist.has(id)) { await Cloud.removeWatchlist(id); toast('Saiu da sua lista'); return; }
      pop(e, btn, { count: 28 });
      await Cloud.addWatchlist(base || await full(id));
      toast(`<b>${esc((base || {}).title || (tv ? 'Série' : 'Filme'))}</b> está na sua lista`);
      return;
    }
    if (action === 'couplelist') {
      if (!S.couple) { toast('Convide seu par para ter a lista do casal'); return; }
      if (st.coupleList.has(id)) { await Cloud.removeCoupleList(id); toast('Saiu da lista do casal'); return; }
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
    toast(isTV(id) ? tvSaveError(err) : 'Não consegui salvar. Confira a conexão.');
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
    document.documentElement.classList.remove('home-locked');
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
  Kind.apply();
  Auth.init(); Home.init(); Casal.init(); Match.initKeys(); Merge.init(); MyList.init(); Recap.init();
  initPWA();
  // playlist pessoal (fica só neste aparelho)
  Playlist.load().then(() => Playlist.loadSite()).then(() => { addPlayButtons(); ContStrip.render(); if (Details.current) refreshDetailsPlay(); });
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
  // contagem regressiva da noite de filme e aviso de 1h antes (com o site aberto)
  setInterval(() => Agenda.tick(), 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) Agenda.tick(); });
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.poster')) e.target.remove(); }, true);

  try { Invites.lastCode = localStorage.getItem('fpa_last_invite'); } catch { /* ok */ }

  Cloud.on((what) => {
    if (what === 'auth') {
      showApp(!!S.user);
      RecapNotice.done = false;
      if (!S.user) booted = false; else { Ach.arm(); Playlist.load().then(() => Playlist.loadSite()).then(() => PlaylistSync.pull()); PlaylistReceive.ready(); }
      return;
    }
    if (what === 'profile') {
      renderMeBtn();
      refreshAccountPhoto();
      if (Router.current === 'merge') Casal.render();
      Invites.checkPending();
    }
    if (what === 'couple') {
      renderMeBtn();
      if (S.couple && Invites.lastCode) { Invites.lastCode = null; try { localStorage.removeItem('fpa_last_invite'); } catch { /* ok */ } }
      refreshInvitePanels();
      // o Match reage em qualquer aba (o "Deu match!" aparece mesmo fora da tela do casal)
      if (Router.current === 'merge') Casal.render();
      else if (S.couple && CS().match) Match.render();
    }
    if (what === 'tvLogRules') toast('O histórico de episódios (recap de séries) precisa das regras novas do Firebase: publique o firestore.rules.');
    if (what === 'tvLog' && Router.current === 'recap' && Kind.tv && !Recap.open) Recap.renderControls();
    if (what === 'tvRules') toast('As séries ainda não salvam na sua conta: falta publicar as regras novas do Firebase (firestore.rules).');
    if (what === 'my') TogetherNotice.check();
    if (what === 'sessions' || what === 'couple') { Agenda.renderHome(); Agenda.remind(); }
    if (what === 'sessions' && Router.current === 'merge' && Casal.tab === 'diario') Diario.render();
    if ((what === 'coupleList' || what === 'my' || what === 'their') && Router.current === 'merge' && Casal.tab === 'roleta' && !Roleta.spinning) Roleta.render();
    if ((what === 'my' || what === 'their') && Router.current === 'merge' && Casal.tab === 'diario') Diario.render();
    if (what === 'my') RecapNotice.check();
    if (what === 'my' || what === 'their' || what === 'couple') Ach.check();
    if ((what === 'my' || what === 'their' || what === 'couple') && Router.current === 'merge' && Casal.tab === 'ach') AchView.render();
    // detalhes abertos: atualiza o bloco de avaliação
    if (Details.current && (what === 'my' || what === 'their')) {
      const rb = $('#sheet-content .rate-block');
      const mv = registry.get(Details.current);
      if (rb && mv) { rb.outerHTML = rateBlockHTML(mv); icons(); }
      const tvp = $('#sheet-content [data-tvprog]');
      if (tvp && mv) { tvp.outerHTML = tvProgressHTML(mv); icons(); }
    }
    if (what === 'my' || what === 'their' || what === 'couple') Episodes.refresh();
    if (what === 'my' || what === 'their' || what === 'auth' || what === 'couple') ContStrip.render();
    syncActionStates();
    if (Router.current === 'list') MyList.render();
    if (Router.current === 'recap' && (what === 'my' || what === 'their') && !Recap.open) Recap.renderControls();
  });
}

boot();
