/* Ядро приложения: сессия, профиль, экраны входа и лобби, события, банковские проверки. */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const S = { uid: null, user: null, screen: 'auth', rooms: {}, sms: [], unsubs: [] };
  const App = { S, $ };
  window.App = App;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => '$' + Math.round(n).toLocaleString('ru-RU').replace(/\u00a0/g, ' ');
  const clone = o => JSON.parse(JSON.stringify(o));
  App.esc = esc; App.fmt = fmt;
  /* настройки интерфейса (хранятся только в этом браузере) */
  App.cfg = { anim: true, toasts: true };
  try { Object.assign(App.cfg, JSON.parse(localStorage.getItem('tuz_cfg') || '{}')); } catch (e) { /* ignore */ }
  App.saveCfg = () => { try { localStorage.setItem('tuz_cfg', JSON.stringify(App.cfg)); } catch (e) { /* ignore */ } };
  S.publicLuck = 0; S.banned = false;

  const AV_EMOJI = ['🦊', '🐼', '🦁', '🐯', '🐸', '🐙', '🦄', '🐲', '🦉', '🐧', '🐺', '🦈', '🤖', '👻', '👽', '🎩', '😎', '🤠', '🥷', '🧛', '🧙', '🃏', '💀', '🔥'];
  const AV_COLOR = ['#e0b84c', '#d9534f', '#3fa7d6', '#59c27a', '#b36ae2', '#ee8a3a', '#e86aa6', '#9aa5b1'];
  App.avatar = (a, size) => {
    a = a || { e: '🙂', c: '#9aa5b1' };
    return `<span class="av" style="--c:${esc(a.c)};${size ? `width:${size}px;height:${size}px;font-size:${size * 0.55}px` : ''}">${esc(a.e)}</span>`;
  };

  /* ---------- уведомления и окна ---------- */
  App.toast = function (msg, kind) {
    if (!App.cfg.toasts && kind !== 'bad') return;
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3200);
  };
  App.modal = function (html, opts) {
    opts = opts || {};
    const m = document.createElement('div');
    m.className = 'modal-bg';
    m.innerHTML = `<div class="modal ${opts.cls || ''}">${html}<div class="modal-actions"><button class="btn gold" data-close>${esc(opts.ok || 'Ок')}</button></div></div>`;
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-close]')) { m.remove(); if (opts.onClose) opts.onClose(); } });
    $('#modals').appendChild(m);
    return m;
  };

  /* ---------- работа с профилем ---------- */
  /* Безопасное изменение профиля. fn получает копию, возвращает false чтобы отменить. */
  App.mutateUser = async function (fn) {
    let out;
    const r = await DB.tx('users/' + S.uid, u => {
      if (!u) return undefined;
      const c = clone(u); out = undefined;
      const res = fn(c, u);
      if (res === false) return undefined;
      out = res;
      return c;
    });
    return r.committed ? { ok: true, out } : { ok: false };
  };
  App.addCash = amount => App.mutateUser(u => {
    if ((u.cash || 0) + amount < 0) return false;
    u.cash = Math.round(((u.cash || 0) + amount) * 100) / 100;
  });
  App.jailed = u => !!(u && u.jail && u.jail.until > serverNow());
  App.sms = (text, from) => DB.push('users/' + S.uid + '/sms', { from: from || 'Туз-Банк', text, ts: Date.now(), read: false });
  App.userRef = uid => 'users/' + uid;

  /* ---------- вход / выход ---------- */
  function startSession(uid) {
    S.uid = uid;
    S.unsubs.push(DB.on('users/' + uid, u => {
      const first = !S.user;
      S.user = u;
      if (!u) return;
      renderHeader();
      if (first) { onFirstUser(); }
      if (window.Phone) Phone.onUser();
      if (window.Room) Room.onUserChange();
    }));
    S.unsubs.push(DB.on('users/' + uid + '/sms', v => { S.sms = Object.entries(v || {}).map(([k, m]) => ({ k, ...m })).sort((a, b) => b.ts - a.ts); renderHeader(); if (window.Phone) Phone.onUser(); }));
    S.unsubs.push(DB.on('users/' + uid + '/inbox', processInbox));
    S.unsubs.push(DB.on('roomIndex', v => { S.rooms = v || {}; if (S.screen === 'lobby') renderRoomList(); }));
    S.unsubs.push(DB.on('config/luck', v => { S.publicLuck = +v || 0; }));
    S.unsubs.push(DB.on('bans/' + uid, b => { S.banned = !!b; applyBan(); }));
  }
  function stopSession() {
    S.unsubs.forEach(f => f()); S.unsubs = [];
    clearInterval(S.tick); S.tick = null;
    S.uid = null; S.user = null; S.sms = []; S.banned = false; if (window.Dev) Dev.lock();
    if (window.Room) Room.leave(true);
  }
  function onFirstUser() {
    S.lastTick = Date.now();
    S.eventClock = S.user.eventClock || 0;
    clearInterval(S.tick);
    S.tick = setInterval(tick, 10000);
    tick();
    show('lobby');
  }

  /* входящие переводы */
  async function processInbox(v) {
    if (!v) return;
    for (const [k, item] of Object.entries(v)) {
      if (S.busyInbox && S.busyInbox[k]) continue;
      (S.busyInbox = S.busyInbox || {})[k] = true;
      const r = await DB.tx('users/' + S.uid + '/inbox/' + k, cur => cur ? null : undefined);
      if (!r.committed) continue;
      if (item.type === 'transfer') {
        await App.addCash(item.amount);
        await App.sms(`${item.fromNick} перевёл(а) вам ${fmt(item.amount)}${item.comment ? ' — «' + item.comment + '»' : ''}`, item.fromNick);
        App.toast(`💸 Перевод от ${item.fromNick}: ${fmt(item.amount)}`, 'good');
      } else if (item.type === 'bailed') {
        await App.sms(`${item.fromNick} выкупил(а) вас из тюрьмы!`, item.fromNick);
        App.toast('🔓 Друг вас выкупил из тюрьмы!', 'good');
      } else if (item.type === 'event' && item.ev) {
        await applyEvent(item.ev);
      }
    }
  }

  /* ---------- периодические задачи ---------- */
  async function tick() {
    if (!S.uid || !S.user) return;
    const now = Date.now();
    DB.set('users/' + S.uid + '/seen', now);
    const dt = Math.min(65000, now - (S.lastTick || now));
    S.lastTick = now;
    if (S.user.jail) {                                   // тюрьма: ни событий, ни банковских проверок
      if (!App.jailed(S.user)) {
        const r = await App.mutateUser(c => { if (!c.jail || c.jail.until > serverNow()) return false; delete c.jail; });
        if (r.ok) { App.sms('Срок отбыт. Вы вышли на свободу, счёт разблокирован.', 'Тюрьма'); App.toast('🔓 Вы на свободе!', 'good'); }
      }
      return;
    }
    S.eventClock = (S.eventClock || 0) + dt;
    bankCheck(now);
    if (S.eventClock >= L.CFG.EVENT_EVERY) {
      S.eventClock -= L.CFG.EVENT_EVERY;
      runEvent();
    }
    if (Math.floor(now / 60000) !== S.lastSaveMin) { S.lastSaveMin = Math.floor(now / 60000); DB.set('users/' + S.uid + '/eventClock', Math.round(S.eventClock)); }
  }
  App.tick = tick;

  async function runEvent() {
    const ev = L.rollEvent(S.user);
    if (ev) applyEvent(ev);
  }
  App.applyEvent = applyEvent;
  async function applyEvent(ev) {
    let title, text, cls;
    if (ev.type === 'robbery') {
      const pct = Math.min(1, Math.max(0, +ev.pct || 0.2));
      const r = await App.mutateUser(u => {
        let loss = Math.floor((u.cash || 0) * pct);
        if (u.alarm) loss = Math.floor(loss * 0.25);
        if ((u.cash || 0) < 20) loss = 0;
        u.cash -= loss;
        return { loss, saved: !!u.alarm };
      });
      if (!r.ok) return;
      const { loss, saved } = r.out;
      title = '🦹 ОГРАБЛЕНИЕ!'; cls = 'bad';
      text = loss ? `Грабители унесли ${fmt(loss)} наличных.${saved ? ' Сигнализация спасла большую часть!' : ''} Деньги на счёте в банке не тронуты.` : 'Грабители залезли к вам, но взять было нечего. Повезло!';
      App.sms(loss ? `Ограбление! Потеряно ${fmt(loss)}.` : 'Ограбление, но вы ничего не потеряли.', 'Полиция');
    } else {
      const r = await App.mutateUser(u => {
        if (ev.asset && L.asset(ev.asset)) { u.assets = u.assets || {}; if (u.assets[ev.asset]) return { cash: 0 }; u.assets[ev.asset] = true; return { asset: ev.asset }; }
        const cash = Math.max(0, Math.floor(+ev.cash || 0)); u.cash = (u.cash || 0) + cash; return { cash };
      });
      if (!r.ok) return;
      title = '💌 НАСЛЕДСТВО!'; cls = 'good';
      text = r.out.asset ? `Дальний родственник оставил вам: ${L.asset(r.out.asset).emoji} ${L.asset(r.out.asset).name}!` : `Дальний родственник оставил вам ${fmt(r.out.cash)}!`;
      App.sms(text, 'Нотариус');
    }
    App.modal(`<div class="event ${cls}"><div class="event-title">${title}</div><p>${esc(text)}</p></div>`, { cls: 'event-modal' });
  }

  /* просрочки и изъятие имущества */
  async function bankCheck(now) {
    const u = S.user;
    const loans = u.loans || {};
    const ids = Object.keys(loans);
    if (!ids.length) return;
    let seize = false;
    for (const id of ids) if (L.loanSeized(loans[id], now)) seize = true;
    if (seize) {
      const msgs = [];
      const r = await App.mutateUser(c => {
        msgs.length = 0;
        for (const id of Object.keys(c.loans || {})) {
          const loan = c.loans[id];
          if (!L.loanSeized(loan, now)) continue;
          if (loan.kind === 'pledge') {
            delete c.assets[loan.asset]; delete c.loans[id];
            msgs.push(`Банк забрал в счёт долга: ${L.asset(loan.asset).name}.`);
          } else {
            let owed = L.loanOwed(loan, now);
            const take = (k) => { const t = Math.min(owed, c[k] || 0); c[k] = (c[k] || 0) - t; owed -= t; };
            take('cash'); take('deposit');
            const locked = new Set(Object.values(c.loans).filter(l => l.kind === 'pledge').map(l => l.asset));
            const sellable = Object.keys(c.assets || {}).filter(a => !locked.has(a)).sort((a, b) => L.asset(b).value - L.asset(a).value);
            for (const a of sellable) { if (owed <= 0) break; const price = Math.floor(L.asset(a).value * L.BANK.sellRate); delete c.assets[a]; owed -= price; msgs.push(`Банк изъял ${L.asset(a).name}.`); }
            if (owed < 0) c.cash += -owed; // сдача
            delete c.loans[id];
            msgs.push('Просроченный кредит погашен принудительно.');
          }
        }
      });
      if (r.ok) msgs.forEach(m => App.sms(m, 'Туз-Банк'));
      if (r.ok && msgs.length) App.modal(`<div class="event bad"><div class="event-title">🏦 ИЗЪЯТИЕ</div><p>${esc(msgs.join(' '))}</p></div>`, { cls: 'event-modal' });
      return;
    }
    /* напоминания «СМС» */
    const flags = {};
    for (const id of ids) {
      const l = loans[id], left = l.due - now;
      if (left < 0 && !l.warnOver) flags[id] = 'warnOver';
      else if (left >= 0 && left < 2 * 3600000 && !l.warn2h) flags[id] = 'warn2h';
    }
    for (const id of Object.keys(flags)) {
      const l = loans[id];
      const ok = await App.mutateUser(c => { if (!c.loans || !c.loans[id] || c.loans[id][flags[id]]) return false; c.loans[id][flags[id]] = true; });
      if (ok.ok) {
        const text = flags[id] === 'warn2h' ? `Платёж по кредиту ${fmt(L.loanOwed(l, now))} через ${Math.max(1, Math.ceil((l.due - now) / 60000))} мин.` : `Просрочка! Долг растёт: сейчас ${fmt(L.loanOwed(l, now))}. Через ${L.BANK.seizeAfterDays} дн. банк заберёт имущество.`;
        App.sms(text, 'Туз-Банк'); App.toast('📱 Новое СМС от Туз-Банка');
      }
    }
  }

  /* ---------- экраны ---------- */
  function show(screen) {
    if (S.banned && screen !== 'auth') screen = 'banned';
    S.screen = screen;
    $('#app').dataset.screen = screen;
    if (screen !== 'room' && window.Room) Room.leave();
    if (screen === 'banned') { if (window.Room) Room.leave(true); if (window.Phone) Phone.close(); $('#view').innerHTML = `<div class="card auth"><h1>🚫 Доступ закрыт</h1><p class="sub">Ваш аккаунт заблокирован администратором.</p><div class="center"><button class="btn" data-act="logout">Выйти</button></div></div>`; }
    else if (screen === 'auth') renderAuth();
    else if (screen === 'lobby') renderLobby();
    else if (screen === 'room') Room.render($('#view'));
    renderHeader();
  }
  App.show = show;

  function renderHeader() {
    const h = $('#header');
    if (!S.uid || !S.user || S.banned) { h.innerHTML = `<div class="logo">♠ Туз-Банк</div>`; $('#phone-btn').hidden = true; return; }
    const u = S.user;
    const unread = S.sms.filter(m => !m.read).length;
    h.innerHTML = `
      <div class="logo" data-act="home">♠ Туз-Банк</div>
      <div class="hdr-right">
        <div class="bal" title="Наличные / на счёте в банке"><b>${fmt(u.cash || 0)}</b>${u.deposit ? `<small>🏦 ${fmt(u.deposit)}</small>` : ''}</div>
        ${u.hideBought ? `<button class="icon-btn ${u.hideOn ? 'on' : ''}" data-act="hide" title="Скрыть баланс и ставки">${u.hideOn ? '🙈' : '👁️'}</button>` : ''}
        <div class="hme">${App.avatar(u.avatar, 30)}<span>${esc(u.nick)}</span></div>
        <button class="btn ghost small" data-act="logout">Выйти</button>
      </div>`;
    const pb = $('#phone-btn');
    pb.hidden = false;
    pb.innerHTML = `📱${unread ? `<i class="badge">${unread}</i>` : ''}`;
  }

  function applyBan() {
    if (!S.uid || !S.user) return;
    if (S.banned) show('banned');
    else if (S.screen === 'banned') show('lobby');
    renderHeader();
  }

  /* --- авторизация --- */
  function renderAuth() {
    let mode = 'in', av = { e: AV_EMOJI[0], c: AV_COLOR[0] };
    const v = $('#view');
    const draw = () => {
      v.innerHTML = `
      <div class="card auth">
        <h1>♠ ♥ Туз-Банк ♦ ♣</h1>
        <p class="sub">Онлайн-блэкджек с друзьями, кредитами и слотами</p>
        <div class="tabs"><button data-m="in" class="${mode === 'in' ? 'act' : ''}">Вход</button><button data-m="up" class="${mode === 'up' ? 'act' : ''}">Регистрация</button></div>
        <form id="authform" autocomplete="off">
          <label>Ник<input name="nick" maxlength="14" placeholder="например: ТузПик" required></label>
          <label>Пароль<input name="pw" type="password" minlength="6" placeholder="минимум 6 символов" required></label>
          ${mode === 'up' ? `<div class="av-pick"><div class="av-prev">${App.avatar(av, 64)}</div>
            <div class="av-grid">${AV_EMOJI.map(e => `<button type="button" data-e="${e}" class="${av.e === e ? 'act' : ''}">${e}</button>`).join('')}</div>
            <div class="av-colors">${AV_COLOR.map(c => `<button type="button" data-c="${c}" style="background:${c}" class="${av.c === c ? 'act' : ''}"></button>`).join('')}</div></div>` : ''}
          <div class="err" id="autherr"></div>
          <button class="btn gold big" type="submit">${mode === 'in' ? 'Войти' : 'Создать аккаунт'}</button>
        </form>
        ${DB.mode === 'local' ? `<p class="note">⚠️ Локальный режим: Firebase не подключён, данные только в этом браузере. См. README.</p>` : ''}
      </div>`;
    };
    draw();
    v.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.m) { mode = b.dataset.m; draw(); }
      if (b.dataset.e) { av.e = b.dataset.e; const keep = { n: $('[name=nick]').value, p: $('[name=pw]').value }; draw(); $('[name=nick]').value = keep.n; $('[name=pw]').value = keep.p; }
      if (b.dataset.c) { av.c = b.dataset.c; const keep = { n: $('[name=nick]').value, p: $('[name=pw]').value }; draw(); $('[name=nick]').value = keep.n; $('[name=pw]').value = keep.p; }
    };
    v.onsubmit = async e => {
      e.preventDefault();
      const f = e.target, nick = f.nick.value.trim(), pw = f.pw.value, err = $('#autherr');
      err.textContent = '';
      if (!NICK_RE.test(nick)) { err.textContent = 'Ник: 2–14 символов (буквы, цифры, пробел, _ . -)'; return; }
      try {
        if (mode === 'up') await Auth.signUp(nick, pw, av); else await Auth.signIn(nick, pw);
      } catch (ex) { err.textContent = ex.message || 'Ошибка'; }
    };
  }

  /* --- лобби --- */
  function renderLobby() {
    const u = S.user; if (!u) return;
    $('#view').innerHTML = `
      <div class="lobby">
        <div class="card hero">
          <h2>Привет, ${esc(u.nick)}!</h2>
          <p>Стол ждёт. Дилер — бот, карты раздаёт случайно.</p>
          <div class="hero-btns">
            <button class="btn gold big" data-act="solo">🃏 Одиночная игра</button>
            <button class="btn big" data-act="create">➕ Создать комнату</button>
          </div>
          <form class="joinrow" id="joinform"><input name="code" maxlength="4" placeholder="КОД" autocomplete="off"><button class="btn" type="submit">Войти по коду</button></form>
        </div>
        <div class="card"><h3>Открытые комнаты</h3><div id="roomlist"></div></div>
      </div>`;
    renderRoomList();
    $('#view').onsubmit = e => { e.preventDefault(); const c = e.target.code.value.trim().toUpperCase(); if (c) joinRoom(c); };
  }
  function renderRoomList() {
    const el = $('#roomlist'); if (!el) return;
    const now = serverNow();
    const list = Object.entries(S.rooms).filter(([, r]) => r && now - (r.seen || 0) < 40000).sort((a, b) => b[1].seen - a[1].seen);
    el.innerHTML = list.length ? list.map(([c, r]) => `
      <div class="roomrow"><div><b>${esc(r.name || c)}</b> <span class="code">${c}</span><div class="muted">${r.mode === 'roulette' ? '🎡 Рулетка' : '🃏 Blackjack'} · игроков: ${r.count || 0} · хост ${esc(r.hostNick || '?')}</div></div>
      <button class="btn small gold" data-join="${c}">Войти</button></div>`).join('') : `<p class="muted">Пока никого нет. Создайте комнату и позовите друзей по коду!</p>`;
  }
  async function joinRoom(code) {
    try { await Room.join(code); show('room'); }
    catch (e) { App.toast(e.message, 'bad'); }
  }
  async function createRoom(solo) {
    let name = '', hidden = false;
    if (!solo) {
      const n = prompt('Название комнаты (можно пустое):', `Стол ${esc(S.user.nick)}`);
      if (n === null) return;
      name = n.slice(0, 24);
      hidden = confirm('Сделать комнату скрытой (вход только по коду)?\nОК — скрытая, Отмена — видна в списке.');
    }
    try { await Room.create({ solo, name: name || (solo ? 'Одиночная игра' : ''), hidden }); show('room'); }
    catch (e) { App.toast(e.message, 'bad'); }
  }

  /* --- клики по шапке и лобби --- */
  document.addEventListener('click', async e => {
    const j = e.target.closest('[data-join]'); if (j) return joinRoom(j.dataset.join);
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'home') { if (S.uid && S.user && S.screen === 'room' && !confirm('Выйти из комнаты?')) return; if (S.uid && S.user) show('lobby'); }
    if (act === 'logout') { stopSession(); await Auth.signOut(); }
    if (act === 'hide') App.mutateUser(u => { u.hideOn = !u.hideOn; });
    if (act === 'solo') createRoom(true);
    if (act === 'create') createRoom(false);
  });
  $('#phone-btn').addEventListener('click', () => Phone.toggle());

  /* ---------- старт ---------- */
  Auth.onChange(uid => {
    if (uid && uid !== S.uid) { stopSession(); startSession(uid); }
    else if (!uid) { stopSession(); show('auth'); }
  });
  show('auth');
})();
