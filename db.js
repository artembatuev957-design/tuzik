/* Слой данных. Один и тот же API (DB, Auth) работает поверх:
   1) Firebase (если в js/config.js заполнен firebaseConfig) — настоящий онлайн;
   2) локального эмулятора в localStorage (работает между вкладками одного браузера) — для проверки без настройки. */
(function () {
  const cfg = window.TUZ_CONFIG && window.TUZ_CONFIG.firebaseConfig;
  const useFirebase = !!(cfg && cfg.apiKey && cfg.databaseURL && window.firebase);

  /* Время сервера: часы телефонов и компьютеров расходятся, поэтому все таймеры считаем по серверному */
  window.__tOff = 0;
  window.serverNow = () => Date.now() + (window.__tOff || 0);
  const clean = v => v === undefined ? null : v;
  // ключ ника = hex от нижнего регистра (в ключах Firebase нельзя точки и пробелы)
  const hex = s => Array.from(new TextEncoder().encode(s)).map(b => b.toString(16).padStart(2, '0')).join('');
  const nickKey = n => hex(n.trim().toLowerCase());
  const emailFor = n => nickKey(n) + '@tuz.game';
  window.NICK_RE = /^[A-Za-zА-Яа-яЁё0-9 _.-]{2,14}$/;

  const DEFAULT_USER = (nick, avatar, now) => ({
    nick, avatar, cash: window.L.CFG.START_CASH, deposit: 0,
    assets: { dorm: true, lada: true },
    alarm: false, hideBought: false, hideOn: false,
    seen: now, eventClock: 0, created: now
  });

  /* ================= Firebase ================= */
  function makeFirebase() {
    firebase.initializeApp(cfg);
    const fdb = firebase.database();
    fdb.ref('.info/serverTimeOffset').on('value', sn => { window.__tOff = sn.val() || 0; }); // поправка часов к серверу
    const fauth = firebase.auth();
    const ref = p => fdb.ref(p);
    const DB = {
      mode: 'firebase',
      get: p => ref(p).get().then(s => s.val()),
      set: (p, v) => ref(p).set(clean(v)),
      update: (p, o) => ref(p).update(o),
      push: (p, v) => { const r = ref(p).push(); return r.set(clean(v)).then(() => r.key); },
      remove: p => ref(p).remove(),
      tx: (p, fn) => {
        // Firebase сначала вызывает функцию с null (кэш пуст), а затем повторяет с реальными данными.
        let aborted = false;
        return ref(p).transaction(cur => {
          const r = fn(cur === undefined ? null : cur);
          aborted = (r === undefined);
          return aborted && cur === null ? null : r;
        }).then(r => ({ committed: r.committed && !aborted, value: r.snapshot.val() }));
      },
      on: (p, cb) => {
        const r = ref(p);
        const h = s => cb(s.val());
        r.on('value', h);
        return () => r.off('value', h);
      }
    };
    const Auth = {
      uid: null,
      async signUp(nick, pw, avatar) {
        let cred;
        try { cred = await fauth.createUserWithEmailAndPassword(emailFor(nick), pw); }
        catch (e) { throw new Error(e.code === 'auth/email-already-in-use' ? 'Этот ник уже занят' : (e.code === 'auth/weak-password' ? 'Пароль слишком простой (мин. 6 символов)' : e.message)); }
        const uid = cred.user.uid;
        const r = await DB.tx('nicks/' + nickKey(nick), c => c ? undefined : uid);
        if (!r.committed) { await cred.user.delete(); throw new Error('Этот ник уже занят'); }
        await DB.set('users/' + uid, DEFAULT_USER(nick.trim(), avatar, Date.now()));
        return uid;
      },
      async signIn(nick, pw) {
        try { return (await fauth.signInWithEmailAndPassword(emailFor(nick), pw)).user.uid; }
        catch (e) { throw new Error('Неверный ник или пароль'); }
      },
      signOut: () => fauth.signOut(),
      onChange(cb) { return fauth.onAuthStateChanged(u => { Auth.uid = u ? u.uid : null; cb(Auth.uid); }); }
    };
    return { DB, Auth };
  }

  /* ================= Локальный эмулятор ================= */
  function makeLocal() {
    const KEY = 'tuz_db_v1', AKEY = 'tuz_auth_v1', SKEY = 'tuz_session_v1';
    const listeners = new Map();
    let nid = 1;
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
    const save = t => localStorage.setItem(KEY, JSON.stringify(t));
    const parts = p => p.split('/').filter(Boolean);
    const getIn = (t, ps) => { let n = t; for (const k of ps) { if (n == null || typeof n !== 'object') return undefined; n = n[k]; } return n; };
    function setIn(t, ps, v) {
      if (!ps.length) return clean(v) === null ? {} : v;
      let n = t; const chain = [];
      for (let i = 0; i < ps.length - 1; i++) {
        if (n[ps[i]] == null || typeof n[ps[i]] !== 'object') n[ps[i]] = {};
        chain.push([n, ps[i]]); n = n[ps[i]];
      }
      const last = ps[ps.length - 1];
      if (clean(v) === null) {
        delete n[last];
        for (let i = chain.length - 1; i >= 0; i--) { const [o, k] = chain[i]; if (Object.keys(o[k]).length === 0) delete o[k]; else break; }
      } else n[last] = JSON.parse(JSON.stringify(v));
      return t;
    }
    function fire() {
      const tree = load();
      for (const l of listeners.values()) {
        const v = getIn(tree, parts(l.path));
        const s = JSON.stringify(v === undefined ? null : v);
        if (s !== l.last) { l.last = s; const c = JSON.parse(s); setTimeout(() => l.cb(c), 0); }
      }
    }
    window.addEventListener('storage', e => { if (e.key === KEY) fire(); });
    const write = (p, v) => { const t = setIn(load(), parts(p), v); save(t); fire(); };
    const read = p => { const v = getIn(load(), parts(p)); return v === undefined ? null : JSON.parse(JSON.stringify(v)); };
    const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

    const DB = {
      mode: 'local',
      get: async p => read(p),
      set: async (p, v) => write(p, v),
      update: async (p, o) => { let t = load(); for (const k of Object.keys(o)) t = setIn(t, parts(p + '/' + k), o[k]); save(t); fire(); },
      push: async (p, v) => { const k = rid(); write(p + '/' + k, v); return k; },
      remove: async p => write(p, null),
      tx: async (p, fn) => {
        const cur = read(p);
        const nv = fn(cur);
        if (nv === undefined) return { committed: false, value: cur };
        write(p, nv);
        return { committed: true, value: nv };
      },
      on: (p, cb) => {
        const id = nid++;
        const v = read(p);
        listeners.set(id, { path: p, cb, last: JSON.stringify(v) });
        setTimeout(() => cb(v), 0);
        return () => listeners.delete(id);
      }
    };

    const authMap = () => { try { return JSON.parse(localStorage.getItem(AKEY)) || {}; } catch (e) { return {}; } };
    const sha = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2, '0')).join('');
    let cbs = [];
    const emit = uid => { Auth.uid = uid; cbs.forEach(f => f(uid)); };
    const Auth = {
      uid: null,
      async signUp(nick, pw, avatar) {
        if (pw.length < 6) throw new Error('Пароль слишком простой (мин. 6 символов)');
        const em = emailFor(nick), m = authMap();
        if (m[em] || read('nicks/' + nickKey(nick))) throw new Error('Этот ник уже занят');
        const uid = 'u' + rid();
        m[em] = { uid, hash: await sha(pw) };
        localStorage.setItem(AKEY, JSON.stringify(m));
        write('nicks/' + nickKey(nick), uid);
        write('users/' + uid, DEFAULT_USER(nick.trim(), avatar, Date.now()));
        sessionStorage.setItem(SKEY, uid); emit(uid);
        return uid;
      },
      async signIn(nick, pw) {
        const a = authMap()[emailFor(nick)];
        if (!a || a.hash !== await sha(pw)) throw new Error('Неверный ник или пароль');
        sessionStorage.setItem(SKEY, a.uid); emit(a.uid);
        return a.uid;
      },
      async signOut() { sessionStorage.removeItem(SKEY); emit(null); },
      onChange(cb) { cbs.push(cb); setTimeout(() => cb(sessionStorage.getItem(SKEY)), 0); Auth.uid = sessionStorage.getItem(SKEY); return () => { cbs = cbs.filter(f => f !== cb); }; }
    };
    return { DB, Auth };
  }

  const impl = useFirebase ? makeFirebase() : makeLocal();
  window.DB = impl.DB;
  window.Auth = impl.Auth;
  window.nickKey = nickKey;

  /* Утилиты для данных (Firebase превращает массивы/пустые значения в объекты) */
  window.arr = x => !x ? [] : Array.isArray(x) ? x.filter(v => v != null) : Object.keys(x).sort((a, b) => a - b).map(k => x[k]);
})();
