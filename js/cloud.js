// Firebase — login, perfil, convites, casal, sincronização em tempo real e IA (AI Logic)
import { CONFIG } from '../config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  signOut, updateProfile, sendPasswordResetEmail, GoogleAuthProvider, signInWithPopup,
} from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, getDoc, setDoc,
  updateDoc, deleteDoc, collection, onSnapshot, runTransaction, writeBatch, addDoc, arrayUnion, increment,
  query, orderBy, limit, getDocs,
} from 'https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js';
import { snapshot, isTV } from './tmdb.js';

const app = initializeApp(CONFIG.firebase);

// App Check (opcional até o deploy): protege a cota do Gemini
if (CONFIG.recaptchaSiteKey) {
  import('https://www.gstatic.com/firebasejs/12.7.0/firebase-app-check.js').then(({ initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider }) => {
    const Provider = CONFIG.recaptchaType === 'v3' ? ReCaptchaV3Provider : ReCaptchaEnterpriseProvider;
    initializeAppCheck(app, { provider: new Provider(CONFIG.recaptchaSiteKey), isTokenAutoRefreshEnabled: true });
  }).catch((e) => console.warn('App Check', e));
}

const auth = getAuth(app);
auth.languageCode = 'pt';
let db;
try {
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
} catch {
  db = initializeFirestore(app, {});
}

/* ---------- estado + eventos ---------- */
const listeners = new Set();
export const state = {
  ready: false,
  user: null,
  profile: null,
  couple: null,
  partner: null,
  partnerId: null,
  my: { watched: new Map(), watchlist: new Map() },
  their: { watched: new Map(), watchlist: new Map() },
  coupleList: new Map(),
  sessions: new Map(), // noites de filme agendadas (do casal)
  // séries: mesmas listas, em coleções próprias; progress = "assistindo" (temporada/episódio onde parou)
  tv: {
    my: { watched: new Map(), watchlist: new Map(), progress: new Map() },
    their: { watched: new Map(), watchlist: new Map(), progress: new Map() },
    coupleList: new Map(),
    // match/merge das séries do casal (couples/{cid}/tvState/main): picks, lastMerge, match, matchCount
    couple: { picks: {}, lastMerge: null, match: null, matchCount: 0 },
  },
};
/** coleções do Firestore de cada lista (séries têm as suas) */
const TV_COL = { watched: 'tvWatched', watchlist: 'tvWatchlist', progress: 'tvProgress' };
const TV_LISTS = Object.keys(TV_COL);
const colName = (list, id) => (isTV(id) ? TV_COL[list] : list);
/** onde estão os dados de um item no estado: filmes em state, séries em state.tv */
const store = (id) => (isTV(id) ? state.tv : state);
const freshTV = () => ({ watched: new Map(), watchlist: new Map(), progress: new Map() });
export const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (what) => listeners.forEach((fn) => fn(what));

let unsubs = { profile: null, my: [], couple: null, partner: [], coupleList: null, sessions: null };
// avisa uma vez se as regras do Firestore ainda não liberam as coleções de séries
let rulesWarned = false;
const tvDenied = (e) => {
  if (rulesWarned || !e || e.code !== 'permission-denied') return;
  rulesWarned = true; emit('tvRules');
};
let authPending = false;   // emite 'auth' uma vez a cada login/logout
let signingUpName = null; // evita corrida entre o cadastro e a criação automática do perfil
let signingUpPhoto = null; // foto escolhida no cadastro (data URL já reduzida)
const off = (u) => { if (Array.isArray(u)) u.forEach((f) => f && f()); else if (u) u(); };

const mapFrom = (snap) => {
  const m = new Map();
  snap.forEach((d) => m.set(d.id, d.data()));
  return m;
};

onAuthStateChanged(auth, async (user) => {
  off(unsubs.profile); off(unsubs.my); off(unsubs.couple); off(unsubs.partner); off(unsubs.coupleList); off(unsubs.sessions);
  unsubs = { profile: null, my: [], couple: null, partner: [], coupleList: null, sessions: null };
  Object.assign(state, { user, profile: null, couple: null, partner: null, partnerId: null });
  state.my = { watched: new Map(), watchlist: new Map() };
  state.their = { watched: new Map(), watchlist: new Map() };
  state.coupleList = new Map();
  state.tv = { my: freshTV(), their: freshTV(), coupleList: new Map(), couple: freshTVCouple() };

  if (!user) { state.ready = true; emit('auth'); return; }
  authPending = true;

  // garante o perfil (contas Google entram sem passar pelo cadastro)
  const ref = doc(db, 'users', user.uid);
  // transação: lê SEMPRE do servidor (nunca do cache local, que pode estar vazio depois de
  // "apagar dados do site") e só cria se o perfil realmente não existir — nunca sobrescreve
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) return;
      tx.set(ref, {
        name: cleanName(signingUpName || user.displayName || user.email.split('@')[0]),
        coupleId: null,
        createdAt: Date.now(),
        photo: signingUpPhoto || user.photoURL || null, // contas Google já vêm com foto
      });
    });
  } catch (e) { console.warn('perfil', e); }

  unsubs.profile = onSnapshot(ref, (s) => {
    const prev = state.profile && state.profile.coupleId;
    state.profile = s.data() || null;
    if (authPending && state.profile) { authPending = false; state.ready = true; emit('auth'); }
    emit('profile');
    const cid = state.profile && state.profile.coupleId;
    if (cid !== prev) watchCouple(cid);
  });
  unsubs.my = ['watched', 'watchlist'].map((list) =>
    onSnapshot(collection(db, 'users', user.uid, list), (s) => { state.my[list] = mapFrom(s); emit('my'); }));
  TV_LISTS.forEach((list) => unsubs.my.push(
    onSnapshot(collection(db, 'users', user.uid, TV_COL[list]), (s) => { state.tv.my[list] = mapFrom(s); emit('my'); }, tvDenied)));
});

const freshTVCouple = () => ({ picks: {}, lastMerge: null, match: null, matchCount: 0 });
const tvStateRef = (cid) => doc(db, 'couples', cid, 'tvState', 'main');
function watchCouple(cid) {
  off(unsubs.couple); off(unsubs.partner); off(unsubs.coupleList); off(unsubs.sessions);
  unsubs.couple = null; unsubs.partner = []; unsubs.coupleList = null; unsubs.sessions = null;
  state.sessions = new Map();
  state.couple = null; state.partner = null; state.partnerId = null;
  state.their = { watched: new Map(), watchlist: new Map() };
  state.coupleList = new Map();
  state.tv.their = freshTV(); state.tv.coupleList = new Map();
  state.tv.couple = freshTVCouple();
  if (!cid) { emit('couple'); return; }

  unsubs.couple = onSnapshot(doc(db, 'couples', cid), (s) => {
    state.couple = s.exists() ? { id: s.id, ...s.data() } : null;
    const pid = state.couple ? state.couple.members.find((m) => m !== state.user.uid) : null;
    if (pid && pid !== state.partnerId) {
      state.partnerId = pid;
      off(unsubs.partner);
      unsubs.partner = [
        onSnapshot(doc(db, 'users', pid), (p) => { state.partner = { id: pid, ...p.data() }; emit('couple'); }),
        ...['watched', 'watchlist'].map((list) =>
          onSnapshot(collection(db, 'users', pid, list), (x) => { state.their[list] = mapFrom(x); emit('their'); }, () => {})),
        ...TV_LISTS.map((list) =>
          onSnapshot(collection(db, 'users', pid, TV_COL[list]), (x) => { state.tv.their[list] = mapFrom(x); emit('their'); }, () => {})),
      ];
    }
    emit('couple');
  }, () => { state.couple = null; emit('couple'); });

  const offMovies = onSnapshot(collection(db, 'couples', cid, 'watchlist'), (s) => {
    state.coupleList = mapFrom(s); emit('coupleList');
  }, () => {});
  const offTV = onSnapshot(collection(db, 'couples', cid, 'tvWatchlist'), (s) => {
    state.tv.coupleList = mapFrom(s); emit('coupleList');
  }, () => {});
  const offTVState = onSnapshot(tvStateRef(cid), (s) => {
    state.tv.couple = { ...freshTVCouple(), ...(s.exists() ? s.data() : {}) };
    if (!state.tv.couple.picks) state.tv.couple.picks = {};
    emit('couple');
  }, () => {});
  unsubs.coupleList = [offMovies, offTV, offTVState];
  unsubs.sessions = onSnapshot(collection(db, 'couples', cid, 'sessions'), (s) => {
    state.sessions = mapFrom(s); emit('sessions');
  }, () => {});
}

/* ---------- autenticação ---------- */
const cleanName = (n) => String(n || '').trim().slice(0, 40) || 'Sem nome';

export async function signUp(name, email, password, photo = null) {
  signingUpName = cleanName(name);
  signingUpPhoto = photo;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: signingUpName });
    return cred.user;
  } finally { setTimeout(() => { signingUpName = null; signingUpPhoto = null; }, 5000); }
}

/** Foto de perfil: data URL JPEG pequena (256px) guardada no próprio perfil; null remove */
export async function setPhoto(dataUrl) {
  await updateDoc(doc(db, 'users', state.user.uid), { photo: dataUrl || null });
}
export const signIn = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const signInGoogle = () => signInWithPopup(auth, new GoogleAuthProvider());
export const resetPassword = (email) => sendPasswordResetEmail(auth, email);
export const logout = () => signOut(auth);
export async function rename(name) {
  await updateDoc(doc(db, 'users', state.user.uid), { name: cleanName(name) });
  await updateProfile(state.user, { displayName: cleanName(name) });
}

export function authErrorMessage(e) {
  const code = (e && e.code) || '';
  return ({
    'auth/invalid-email': 'E-mail inválido.',
    'auth/missing-password': 'Digite a senha.',
    'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
    'auth/email-already-in-use': 'Já existe uma conta com esse e-mail. Tente entrar.',
    'auth/invalid-credential': 'E-mail ou senha incorretos.',
    'auth/wrong-password': 'E-mail ou senha incorretos.',
    'auth/user-not-found': 'Não existe conta com esse e-mail.',
    'auth/too-many-requests': 'Muitas tentativas. Espere um pouco e tente de novo.',
    'auth/popup-closed-by-user': 'Login cancelado.',
    'auth/operation-not-allowed': 'Esse tipo de login não está ativado no Firebase.',
    'auth/unauthorized-domain': 'Este endereço não está autorizado no Firebase (Authentication → Configurações → Domínios autorizados).',
    'auth/network-request-failed': 'Sem conexão com a internet.',
  })[code] || 'Não deu certo: ' + (e && e.message ? e.message : code);
}

/* ---------- listas pessoais ---------- */
// myCol(lista, id): a coleção certa (filme ou série) a partir do id
const myCol = (list, id) => collection(db, 'users', state.user.uid, colName(list, id));
export async function markWatched(movie, watchedAt = Date.now()) {
  const st = store(movie.id);
  await setDoc(doc(myCol('watched', movie.id), movie.id), { movie: snapshot(movie), watchedAt }, { merge: true });
  if (st.my.watchlist.has(movie.id)) await deleteDoc(doc(myCol('watchlist', movie.id), movie.id));
  // série terminada sai de "assistindo"
  if (isTV(movie.id) && st.my.progress.has(movie.id)) await deleteDoc(doc(myCol('progress', movie.id), movie.id));
}
export async function unmarkWatched(id) {
  const st = store(id);
  const mine = st.my.watched.get(id);
  // se tinha sido "juntos" e fui eu que marquei para o par, desfaz lá também
  const theirs = st.their.watched.get(id);
  if (mine && mine.together && theirs && theirs.addedBy === state.user.uid && state.partnerId) {
    await deleteDoc(doc(db, 'users', state.partnerId, colName('watched', id), id)).catch(() => {});
  }
  await deleteDoc(doc(myCol('watched', id), id));
}

/* ---------- séries: onde parou (temporada/episódio) ---------- */
export async function setProgress(show, season, episode, epName = '', runtime = null) {
  const st = store(show.id);
  // histórico de episódios (para o recap de séries): ignora o mesmo episódio marcado de novo em menos de 6h
  const lastLog = (state.tv.my.log || []).find((x) => x.show && x.show.id === show.id);
  const dup = lastLog && lastLog.season === +season && lastLog.episode === +episode && Date.now() - lastLog.at < 6 * 3600e3;
  if (!dup) {
    const entry = { show: snapshot(show), season: +season, episode: +episode, epName: String(epName || '').slice(0, 120) || null,
      runtime: +runtime || show.runtime || null, at: Date.now() };
    addDoc(collection(db, 'users', state.user.uid, 'tvLog'), entry)
      .then((r) => { if (state.tv.my.log) { state.tv.my.log.unshift({ id: r.id, ...entry }); emit('tvLog'); } })
      .catch((e) => { if (e && e.code === 'permission-denied') emit('tvLogRules'); });
  }
  await setDoc(doc(myCol('progress', show.id), show.id), {
    movie: snapshot(show), season: +season, episode: +episode, epName: String(epName || '').slice(0, 120) || null,
    updatedAt: Date.now(), startedAt: (st.my.progress.get(show.id) || {}).startedAt || Date.now(),
  });
  if (st.my.watchlist.has(show.id)) await deleteDoc(doc(myCol('watchlist', show.id), show.id)).catch(() => {});
}
/** histórico de episódios (o seu ou o do par), carregado sob demanda e guardado em state.tv.{my|their}.log */
const logLoads = {};
export function loadTvLog(who = 'my') {
  const uid = who === 'my' ? state.user && state.user.uid : state.partnerId;
  if (!uid) return Promise.resolve([]);
  const key = `${who}:${uid}`;
  if (state.tv[who].log && state.tv[who].logUid === uid) return Promise.resolve(state.tv[who].log);
  if (!logLoads[key]) {
    logLoads[key] = getDocs(query(collection(db, 'users', uid, 'tvLog'), orderBy('at', 'desc'), limit(4000)))
      .then((snap) => {
        state.tv[who].log = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => x.show && x.at);
        state.tv[who].logUid = uid;
        return state.tv[who].log;
      })
      .catch((e) => {
        if (e && e.code === 'permission-denied') emit('tvLogRules');
        state.tv[who].log = []; state.tv[who].logUid = uid; state.tv[who].logDenied = true;
        return [];
      })
      .finally(() => { delete logLoads[key]; });
  }
  return logLoads[key];
}
export const clearProgress = (id) => deleteDoc(doc(myCol('progress', id), id));

/* ---------- avaliação (1 a 5 estrelas + frase opcional) ---------- */
export async function rate(id, rating, review) {
  const data = { rating: rating ? Math.max(1, Math.min(5, Math.round(rating))) : null, review: (review || '').trim().slice(0, 140) || null, ratedAt: Date.now() };
  await updateDoc(doc(myCol('watched', id), id), data);
}

/* ---------- "assistimos juntos": marca nos vistos dos dois ---------- */
export async function setTogether(movie, on) {
  const me = state.user.uid, pid = state.partnerId;
  if (!pid) throw new Error('Convide seu par primeiro.');
  const st = store(movie.id), col = colName('watched', movie.id);
  const mineRef = doc(db, 'users', me, col, movie.id);
  const theirRef = doc(db, 'users', pid, col, movie.id);
  const theirs = st.their.watched.get(movie.id);
  if (on) {
    const when = (st.my.watched.get(movie.id) || {}).watchedAt || Date.now();
    await setDoc(mineRef, { movie: snapshot(movie), watchedAt: when, together: true }, { merge: true });
    if (theirs) await updateDoc(theirRef, { together: true });
    else await setDoc(theirRef, { movie: snapshot(movie), watchedAt: when, together: true, addedBy: me });
  } else {
    await updateDoc(mineRef, { together: false });
    if (theirs && theirs.addedBy === me) await deleteDoc(theirRef);
    else if (theirs) await updateDoc(theirRef, { together: false });
  }
}
export const addWatchlist = (movie) => setDoc(doc(myCol('watchlist', movie.id), movie.id), { movie: snapshot(movie), addedAt: Date.now() });
export const removeWatchlist = (id) => deleteDoc(doc(myCol('watchlist', id), id));

/* ---------- lista do casal ---------- */
export async function addCoupleList(movie) {
  if (!state.couple) throw new Error('sem casal');
  await setDoc(doc(db, 'couples', state.couple.id, colName('watchlist', movie.id), movie.id), {
    movie: snapshot(movie), addedAt: Date.now(), addedBy: state.user.uid,
  });
}
export const removeCoupleList = (id) => deleteDoc(doc(db, 'couples', state.couple.id, colName('watchlist', id), id));

/* ---------- convites e casal ---------- */
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHA[b % ALPHA.length]).join('');

export async function createInvite() {
  const code = newCode();
  await setDoc(doc(db, 'invites', code), {
    from: state.user.uid, fromName: state.profile.name, status: 'open', createdAt: Date.now(),
  });
  return code;
}

export async function getInvite(code) {
  const s = await getDoc(doc(db, 'invites', code.toUpperCase()));
  return s.exists() ? { code: s.id, ...s.data() } : null;
}

export async function acceptInvite(rawCode) {
  const code = rawCode.trim().toUpperCase();
  const me = state.user.uid;
  if (state.profile && state.profile.coupleId) throw new Error('Você já faz parte de um casal.');
  await runTransaction(db, async (tx) => {
    const invRef = doc(db, 'invites', code);
    const inv = await tx.get(invRef);
    if (!inv.exists()) throw new Error('Convite não encontrado. Confira o código.');
    const d = inv.data();
    if (d.status !== 'open') throw new Error('Esse convite já foi usado.');
    if (d.from === me) throw new Error('Esse convite é seu. Envie para o seu par.');
    const fromRef = doc(db, 'users', d.from);
    const fromUser = await tx.get(fromRef);
    if (fromUser.exists() && fromUser.data().coupleId) throw new Error(`${d.fromName} já está em um casal.`);
    tx.set(doc(db, 'couples', code), {
      members: [d.from, me],
      names: { [d.from]: d.fromName, [me]: state.profile.name },
      createdAt: Date.now(),
    });
    tx.update(invRef, { status: 'used', usedBy: me, usedAt: Date.now() });
    tx.update(doc(db, 'users', me), { coupleId: code });
    tx.update(fromRef, { coupleId: code });
  });
}

export async function leaveCouple() {
  const c = state.couple;
  if (!c) return;
  const batch = writeBatch(db);
  c.members.forEach((uid) => batch.update(doc(db, 'users', uid), { coupleId: null }));
  batch.delete(doc(db, 'couples', c.id));
  await batch.commit();
}

/* ---------- playlist privada (só o dono lê): sincroniza entre os aparelhos ---------- */
const PART = 300000; // caracteres por documento (limite do Firestore é ~1 MB em bytes; acentos ocupam mais)
const plCol = () => collection(db, 'users', state.user.uid, 'playlist');
export async function savePlaylistCloud(pack) {
  const prev = await getDoc(doc(plCol(), 'meta')).catch(() => null);
  const prevParts = prev && prev.exists() ? prev.data().parts || 0 : 0;
  const prevSParts = prev && prev.exists() ? prev.data().sparts || 0 : 0;
  const split = (txt) => { const out = []; for (let i = 0; i < (txt || '').length; i += PART) out.push(txt.slice(i, i + PART)); return out; };
  const prevAParts = prev && prev.exists() ? prev.data().aparts || 0 : 0;
  const parts = split(pack.json), sparts = split(pack.sjson), aparts = split(pack.ajson);
  for (let i = 0; i < aparts.length; i++) await setDoc(doc(plCol(), `a${i}`), { d: aparts[i] });
  for (let i = 0; i < parts.length; i++) await setDoc(doc(plCol(), `c${i}`), { d: parts[i] });
  for (let i = 0; i < sparts.length; i++) await setDoc(doc(plCol(), `s${i}`), { d: sparts[i] });
  const updatedAt = Date.now();
  const m = pack.meta || {};
  await setDoc(doc(plCol(), 'meta'), {
    base: pack.base || '', parts: parts.length, count: m.count || 0,
    sbase: pack.sbase || '', sparts: sparts.length, shows: m.shows || 0, episodes: m.episodes || 0,
    seriesLinks: m.seriesLinks || 0, unparsed: m.unparsed || [], note: m.note || '',
    aparts: aparts.length, apiShows: m.apiShows || 0, api: pack.api || null,
    importedAt: m.importedAt || Date.now(), source: m.source || '',
    creds: pack.creds || null, site: pack.site || '', updatedAt,
  });
  for (let i = parts.length; i < prevParts; i++) await deleteDoc(doc(plCol(), `c${i}`)).catch(() => {});
  for (let i = sparts.length; i < prevSParts; i++) await deleteDoc(doc(plCol(), `s${i}`)).catch(() => {});
  for (let i = aparts.length; i < prevAParts; i++) await deleteDoc(doc(plCol(), `a${i}`)).catch(() => {});
  return updatedAt;
}
export async function playlistCloudMeta() {
  const m = await getDoc(doc(plCol(), 'meta'));
  return m.exists() ? m.data() : null;
}
export async function loadPlaylistCloud(meta) {
  const load = (prefix, n) => Promise.all(Array.from({ length: n || 0 }, (_, i) => getDoc(doc(plCol(), `${prefix}${i}`))))
    .then((list) => list.map((p) => (p.exists() ? p.data().d : '')).join(''));
  const [json, sjson, ajson] = await Promise.all([load('c', meta.parts), load('s', meta.sparts), load('a', meta.aparts)]);
  return {
    base: meta.base, json, sbase: meta.sbase || '', sjson, ajson, api: meta.api || null,
    meta: {
      count: meta.count, shows: meta.shows || 0, episodes: meta.episodes || 0, importedAt: meta.importedAt, source: meta.source,
      seriesLinks: meta.seriesLinks || 0, unparsed: meta.unparsed || [], note: meta.note || '', apiShows: meta.apiShows || 0,
    },
    creds: meta.creds || null, site: meta.site || '',
  };
}
export async function clearPlaylistCloud() {
  const m = await getDoc(doc(plCol(), 'meta')).catch(() => null);
  const n = m && m.exists() ? m.data().parts || 0 : 0;
  const ns = m && m.exists() ? m.data().sparts || 0 : 0;
  const na = m && m.exists() ? m.data().aparts || 0 : 0;
  for (let i = 0; i < na; i++) await deleteDoc(doc(plCol(), `a${i}`)).catch(() => {});
  for (let i = 0; i < n; i++) await deleteDoc(doc(plCol(), `c${i}`)).catch(() => {});
  for (let i = 0; i < ns; i++) await deleteDoc(doc(plCol(), `s${i}`)).catch(() => {});
  await deleteDoc(doc(plCol(), 'meta')).catch(() => {});
}

/* ---------- noite de filme agendada ---------- */
export async function scheduleSession(movie, at) {
  if (!state.couple) throw new Error('Convide seu par para agendar sessões.');
  await addDoc(collection(db, 'couples', state.couple.id, 'sessions'), {
    movie: snapshot(movie), at, createdBy: state.user.uid, createdAt: Date.now(),
  });
}
export const cancelSession = (id) => deleteDoc(doc(db, 'couples', state.couple.id, 'sessions', id));

/* ---------- Match (sessão de hoje): os dois deslizam o mesmo baralho ---------- */
const coupleRef = () => doc(db, 'couples', state.couple.id);
// filmes: campos no documento do casal; séries: documento próprio (couples/{cid}/tvState/main)
const kindRef = (kind) => (kind === 'tv' ? tvStateRef(state.couple.id) : coupleRef());
const kindState = (kind) => (kind === 'tv' ? state.tv.couple : state.couple);
/** grava campos inteiros (substitui o valor) criando o documento das séries se ainda não existir */
async function putFields(kind, data) {
  if (kind === 'tv') await setDoc(kindRef(kind), data, { mergeFields: Object.keys(data) });
  else await updateDoc(kindRef(kind), data);
}
export async function startMatch(deck, genre, kind = 'movie') {
  if (!state.couple) return;
  const id = Date.now().toString(36);
  const [a, b] = state.couple.members;
  await putFields(kind, {
    match: {
      id, kind, genre: String(genre || 'all'), startedBy: state.user.uid, startedAt: Date.now(),
      deck, likes: { [a]: [], [b]: [] }, pos: { [a]: 0, [b]: 0 }, chosen: null, chosenAt: null,
    },
    updatedAt: Date.now(),
  });
}
export async function swipe(index, movieId, like, kind = 'movie') {
  const ks = state.couple && kindState(kind);
  if (!ks || !ks.match) return;
  const me = state.user.uid;
  const patch = { [`match.pos.${me}`]: index + 1, updatedAt: Date.now() };
  if (like) patch[`match.likes.${me}`] = arrayUnion(movieId);
  await updateDoc(kindRef(kind), patch);
}
export async function chooseMatch(movie) {
  const kind = isTV(movie.id) ? 'tv' : 'movie';
  const ks = state.couple && kindState(kind);
  if (!ks || !ks.match) return;
  await updateDoc(kindRef(kind), {
    'match.chosen': movie.id, 'match.chosenAt': Date.now(), matchCount: increment(1), updatedAt: Date.now(),
  });
  await addCoupleList(movie).catch(() => {});
}
export async function endMatch(kind = 'movie') {
  if (!state.couple) return;
  await putFields(kind, { match: null, updatedAt: Date.now() });
}

/* ---------- merge compartilhado ---------- */
export async function setPick(uid, movie, kind = 'movie') {
  if (!state.couple) return;
  const val = movie ? snapshot(movie) : null;
  if (kind === 'tv') await setDoc(kindRef(kind), { picks: { [uid]: val }, updatedAt: Date.now() }, { merge: true });
  else await updateDoc(coupleRef(), { [`picks.${uid}`]: val, updatedAt: Date.now() });
}
export async function saveMerge(result, kind = 'movie') {
  if (!state.couple) return;
  const lastMerge = { ...result, kind, by: state.user.uid, at: Date.now() };
  await putFields(kind, { lastMerge, updatedAt: Date.now() });
  addDoc(collection(db, 'couples', state.couple.id, 'merges'), lastMerge).catch(() => {});
}

/* ---------- IA (Firebase AI Logic → Gemini) ---------- */
let aiMod = null;
export async function askGemini(prompt, schemaBuilder) {
  if (!aiMod) aiMod = await import('https://www.gstatic.com/firebasejs/12.7.0/firebase-ai.js');
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = aiMod;
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  let lastErr;
  for (const model of CONFIG.geminiModels) {
    try {
      const m = getGenerativeModel(ai, {
        model,
        generationConfig: { responseMimeType: 'application/json', responseSchema: schemaBuilder(Schema), temperature: 0.7 },
      });
      const res = await m.generateContent(prompt);
      return JSON.parse(res.response.text());
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// acesso para depuração/limpeza
export { db, auth };
