/* Комнаты: Blackjack (голосование, отсчёт, ставки, скрытые карты) и рулетка.
   Дилер — бот: роль «хоста» выполняет браузер одного из игроков (при его уходе хост переходит к другому). */
(function () {
  const { $, esc, fmt } = App;
  const C = () => L.CFG;
  let code = null, data = null, unsub = null;
  let timers = [], hbusy = false, deck = null, deckRound = -1;
  let chip = 50, banner = null, settling = -1, pendingAct = false, lastMirror = '', lastBettingKey = '';
  let container = null, wheelNum = null, customAmt = '';

  const me = () => App.S.uid;
  const effLuck = uid => L.effLuck((pls()[uid] || {}).luck, App.S.publicLuck);   // удача хоста учитывает общую и личную
  const base = () => 'rooms/' + code;
  const st = () => (data && data.state) || {};
  const pls = () => (data && data.players) || {};
  const mode = () => (data && data.meta && data.meta.mode) || 'blackjack';
  const isHost = () => data && data.meta && data.meta.host === me();
  const activeIds = () => { const n = serverNow(); return Object.keys(pls()).filter(u => n - (pls()[u].seen || 0) < 20000).sort(); };
  const betTime = () => mode() === 'roulette' ? C().ROULETTE_BET_TIME : C().BET_TIME;
  const myBet = () => { const b = (data.bets || {})[me()]; return b ? b.total || 0 : 0; };

  const Room = window.Room = {};

  /* ---------- вход / выход ---------- */
  function genCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 4; i++) s += a[L.ri(a.length)]; return s; }

  Room.create = async function ({ solo, name, hidden }) {
    let c, tries = 0;
    do { c = genCode(); tries++; } while ((await DB.get('rooms/' + c + '/meta')) && tries < 20);
    const u = App.S.user;
    await DB.set('rooms/' + c, {
      meta: { name: name || ('Стол ' + u.nick), host: me(), hostNick: u.nick, mode: 'blackjack', solo: !!solo, hidden: !!hidden, created: serverNow() },
      state: { phase: 'wait', round: 0 }
    });
    await Room.join(c);
  };

  Room.join = async function (c) {
    c = c.toUpperCase();
    const meta = await DB.get('rooms/' + c + '/meta');
    if (!meta) throw new Error('Комната ' + c + ' не найдена');
    Room.leave(true);
    code = c; data = null; deck = null; deckRound = -1; banner = null; settling = -1; pendingAct = false;
    const u = App.S.user;
    await DB.set(base() + '/players/' + me(), { nick: u.nick, avatar: u.avatar, seen: serverNow(), cash: u.cash || 0, hide: !!u.hideOn, luck: u.luck || 0, joined: serverNow() });
    lastMirror = '';
    unsub = DB.on(base(), v => onData(v));
    timers.push(setInterval(() => hostTick(), 300));
    timers.push(setInterval(() => tickUI(), 250));
    timers.push(setInterval(() => heartbeat(), 5000));
    timers.push(setInterval(() => checkHost(), 3000));
  };

  Room.leave = function (silent) {
    timers.forEach(clearInterval); timers = [];
    if (unsub) { unsub(); unsub = null; }
    if (code && me()) {
      const c = code, d = data;
      code = null; data = null;
      (async () => {
        try {
          const s = d && d.state, b = d && d.bets && d.bets[me()];
          if (s && s.phase === 'betting' && b && b.total) await App.addCash(b.total); // вернуть ставку
          await DB.remove('rooms/' + c + '/players/' + me());
          await DB.remove('rooms/' + c + '/bets/' + me());
          const left = await DB.get('rooms/' + c + '/players');
          const n = serverNow();
          const alive = Object.entries(left || {}).filter(([, p]) => n - (p.seen || 0) < 20000);
          if (!alive.length) { await DB.remove('rooms/' + c); await DB.remove('roomIndex/' + c); }
          else if (d && d.meta && d.meta.host === me()) await DB.set('rooms/' + c + '/meta/host', alive[0][0]);
        } catch (e) { /* ignore */ }
      })();
    }
    code = null; data = null;
  };

  /* зеркало баланса для остальных игроков */
  Room.onUserChange = function () {
    if (!code || !App.S.user) return;
    const u = App.S.user, key = (u.cash || 0) + '|' + !!u.hideOn + '|' + (u.luck || 0) + '|' + JSON.stringify(u.avatar);
    if (key !== lastMirror) { lastMirror = key; DB.update(base() + '/players/' + me(), { cash: u.cash || 0, hide: !!u.hideOn, luck: u.luck || 0, avatar: u.avatar }); }
    if (container && data) draw();
  };

  function heartbeat() {
    if (!code) return;
    DB.set(base() + '/players/' + me() + '/seen', serverNow());
    if (isHost() && data.meta && !data.meta.solo && !data.meta.hidden)
      DB.set('roomIndex/' + code, { name: data.meta.name, hostNick: App.S.user.nick, mode: mode(), count: activeIds().length, seen: serverNow() });
  }

  /* если хост пропал — самый «младший» активный игрок берёт роль на себя */
  async function checkHost() {
    if (!data || !data.meta) return;
    const h = data.meta.host, hp = pls()[h], n = serverNow();
    if (hp && n - (hp.seen || 0) < 15000) return;
    const act = activeIds();
    if (act[0] === me()) {
      await DB.tx(base() + '/meta/host', cur => cur === h ? me() : undefined);
      await DB.set(base() + '/meta/hostNick', App.S.user.nick);
    }
  }

  function onData(v) {
    if (!code) return;
    if (!v) { App.toast('Комната закрыта', 'bad'); Room.leave(true); App.show('lobby'); return; }
    if (!(v.players && v.players[me()])) { /* нас выкинуло — вернёмся */
      DB.set(base() + '/players/' + me(), { nick: App.S.user.nick, avatar: App.S.user.avatar, seen: serverNow(), cash: App.S.user.cash || 0, hide: !!App.S.user.hideOn, joined: serverNow() });
    }
    data = v;
    const s = st();
    const mh = (s.hands || {})[me()];
    const bk = s.phase + ':' + s.round + ':' + (mh ? window.arr(mh.cards).length + mh.status : '');
    if (bk !== lastBettingKey) { lastBettingKey = bk; pendingAct = false; }
    maybeSettle();
    if (container) draw();
  }

  /* ---------- расчёт выигрыша (у каждого игрока свой) ---------- */
  async function maybeSettle() {
    const s = st();
    if (s.phase !== 'wait' || !s.results || !s.results[me()]) return;
    const p = pls()[me()];
    if (!p || p.settled === s.round || settling === s.round) return;
    settling = s.round;
    const r = s.results[me()];
    const tx = await DB.tx(base() + '/players/' + me() + '/settled', cur => cur === s.round ? undefined : s.round);
    if (!tx.committed) return;
    if (r.payout > 0) await App.addCash(r.payout);
    const profit = r.payout - r.bet;
    banner = { res: r.res, profit, roulette: mode() === 'roulette', until: serverNow() + 3800, round: s.round };
    setTimeout(() => { if (container && data) draw(); }, 3900);
    if (container) draw();
  }

  /* ---------- серверная часть: выполняет хост ---------- */
  async function hostTick() {
    if (hbusy || !data || !isHost()) return;
    hbusy = true;
    try { await hostStep(); } catch (e) { console.error('host', e); }
    hbusy = false;
  }

  async function hostStep() {
    const s = st(), now = serverNow(), up = o => DB.update(base(), o);
    const act = activeIds();

    /* голосование за смену режима */
    if (s.modeVote) {
      if (s.phase !== 'wait') return up({ 'state/modeVote': null });
      const yes = act.filter(u => s.modeVote.yes && s.modeVote.yes[u] === true).length;
      const no = act.filter(u => s.modeVote.yes && s.modeVote.yes[u] === false).length;
      if (yes * 2 > act.length) {
        const to = s.modeVote.to;
        if (!data.meta.solo && !data.meta.hidden) DB.update('roomIndex/' + code, { mode: to });
        return up({ 'meta/mode': to, 'state/modeVote': null, 'state/votes': null, 'state/hands': null, 'state/dealer': null, 'state/results': null, 'state/spin': null, 'bets': null });
      }
      if (no * 2 >= act.length) return up({ 'state/modeVote': null });
    }

    switch (s.phase) {
      case 'wait':
        if (act.length && act.every(u => s.votes && s.votes[u]))
          return up({ 'state/phase': 'countdown', 'state/endsAt': now + C().COUNTDOWN, 'state/votes': null, 'state/note': null });
        return;
      case 'countdown':
        if (now >= s.endsAt)
          return up({ 'state/phase': 'betting', 'state/endsAt': now + betTime(), 'state/round': (s.round || 0) + 1, 'state/hands': null, 'state/dealer': null, 'state/results': null, 'state/spin': null, 'bets': null });
        return;
      case 'betting':
        if (now < s.endsAt + 600) return; // небольшая задержка, чтобы успели дойти последние ставки
        return mode() === 'roulette' ? closeRoulette() : dealBlackjack();
      case 'playing': return playStep();
      case 'dealer': return dealerStep();
      case 'spinning':
        if (now >= s.nextAt) return finishRoulette();
        return;
    }
  }

  const tableLuck = ids => ids.length ? ids.reduce((x, u) => x + effLuck(u), 0) / ids.length : 0;

  async function dealBlackjack() {
    const s = st(), now = serverNow();
    const bets = data.bets || {};
    const bettors = Object.keys(bets).filter(u => (bets[u].total || 0) >= C().MIN_BET && pls()[u]).sort();
    if (!bettors.length) return DB.update(base(), { 'state/phase': 'wait', 'state/votes': null, 'state/note': 'Никто не поставил — раунд пропущен' });
    deck = L.newShoe(4); deckRound = s.round;
    const hands = {};
    for (const u of bettors) { const lu = effLuck(u), c = []; c.push(L.drawCardLuck(deck, c, lu)); c.push(L.drawCardLuck(deck, c, lu)); hands[u] = { cards: c, bet: bets[u].total, status: 'playing' }; }
    const dl = -tableLuck(bettors), dcs = []; dcs.push(L.drawCardLuck(deck, dcs, dl)); dcs.push(L.drawCardLuck(deck, dcs, dl));
    const dealer = { cards: dcs };
    for (const u of bettors) if (L.isBJ(hands[u].cards)) hands[u].status = 'bj';
    const allDone = bettors.every(u => hands[u].status !== 'playing');
    await DB.update(base(), {
      'secret/deck': deck, 'state/hands': hands, 'state/dealer': dealer,
      'state/phase': allDone ? 'dealer' : 'playing', 'state/endsAt': now + C().PLAY_TIMEOUT, 'state/nextAt': now + 1200, 'state/note': null
    });
  }

  async function playStep() {
    const s = st(), now = serverNow();
    if (deckRound !== s.round || !deck) { deck = window.arr(await DB.get(base() + '/secret/deck')); deckRound = s.round; }
    const hands = JSON.parse(JSON.stringify(s.hands || {}));
    const acts = data.actions || {};
    const upd = {};
    for (const k of Object.keys(acts).sort()) {
      const a = acts[k], h = hands[a.uid];
      upd['actions/' + k] = null;
      if (!h || h.status !== 'playing') continue;
      h.cards = window.arr(h.cards);
      if (a.type === 'stand') h.status = 'stand';
      else if (a.type === 'hit' || (a.type === 'double' && h.cards.length === 2)) {
        if (a.type === 'double') h.bet *= 2;
        h.cards.push(L.drawCardLuck(deck, h.cards, effLuck(a.uid)));
        const t = L.handValue(h.cards).total;
        h.status = t > 21 ? 'bust' : (t === 21 || a.type === 'double') ? 'stand' : 'playing';
      }
    }
    const timedOut = now >= s.endsAt;
    for (const u of Object.keys(hands)) {
      hands[u].cards = window.arr(hands[u].cards);
      if (hands[u].status === 'playing' && (timedOut || !pls()[u])) hands[u].status = 'stand';
    }
    const changed = Object.keys(upd).length > 0 || timedOut;
    if (!changed) return;
    const done = Object.values(hands).every(h => h.status !== 'playing');
    Object.assign(upd, { 'state/hands': hands, 'secret/deck': deck });
    if (done) Object.assign(upd, { 'state/phase': 'dealer', 'state/nextAt': now + 1000 });
    await DB.update(base(), upd);
  }

  async function dealerStep() {
    const s = st(), now = serverNow();
    if (now < (s.nextAt || 0)) return;
    if (deckRound !== s.round || !deck) { deck = window.arr(await DB.get(base() + '/secret/deck')); deckRound = s.round; }
    const dc = window.arr(s.dealer.cards);
    const hands = s.hands || {};
    const needs = Object.values(hands).some(h => h.status === 'stand');
    if (needs && L.dealerShouldHit(dc)) {
      dc.push(L.drawCardLuck(deck, dc, -tableLuck(Object.keys(hands).filter(u => hands[u].status === 'stand'))));
      return DB.update(base(), { 'state/dealer/cards': dc, 'secret/deck': deck, 'state/nextAt': now + 950 });
    }
    const results = {};
    for (const u of Object.keys(hands)) {
      const h = hands[u], cards = window.arr(h.cards);
      const r = L.settle({ cards }, dc);
      results[u] = { res: r.res, mult: r.mult, bet: h.bet, payout: Math.floor(h.bet * r.mult * 100) / 100 };
    }
    return DB.update(base(), { 'state/results': results, 'state/phase': 'wait', 'state/votes': null, 'state/nextAt': null });
  }

  async function closeRoulette() {
    const bets = data.bets || {};
    const any = Object.keys(bets).some(u => (bets[u].total || 0) >= C().MIN_BET && pls()[u]);
    if (!any) return DB.update(base(), { 'state/phase': 'wait', 'state/votes': null, 'state/note': 'Никто не поставил — раунд пропущен' });
    const n = L.rouletteSpinLuck(Object.keys(bets).filter(u => (bets[u].total || 0) >= C().MIN_BET && pls()[u]).map(u => ({ luck: effLuck(u), list: window.arr(bets[u].list), bet: bets[u].total }))), now = serverNow();
    return DB.update(base(), { 'state/phase': 'spinning', 'state/spin': { n, at: now }, 'state/nextAt': now + 5500, 'state/note': null });
  }
  async function finishRoulette() {
    const s = st(), n = s.spin.n, bets = data.bets || {}, results = {};
    for (const u of Object.keys(bets)) {
      const list = window.arr(bets[u].list), bet = bets[u].total || 0;
      if (!bet || !pls()[u]) continue;
      const payout = L.roulettePayout(list, n);
      results[u] = { res: payout > bet ? 'win' : payout === bet ? 'push' : 'lose', bet, payout };
    }
    const hist = window.arr(s.history); hist.push(n);
    return DB.update(base(), { 'state/results': results, 'state/phase': 'wait', 'state/votes': null, 'state/nextAt': null, 'state/history': hist.slice(-14) });
  }

  /* ---------- действия игрока ---------- */
  async function act(type) {
    if (pendingAct) return;
    const s = st(), h = (s.hands || {})[me()];
    if (s.phase !== 'playing' || !h || h.status !== 'playing') return;
    if (type === 'double') {
      if ((App.S.user.cash || 0) < h.bet) return App.toast('Не хватает денег на удвоение', 'bad');
      if (window.arr(h.cards).length !== 2) return;
      if (!(await App.addCash(-h.bet)).ok) return App.toast('Не хватает денег', 'bad');
    }
    pendingAct = true;
    await DB.push(base() + '/actions', { uid: me(), type });
  }

  async function placeBlackjackBet(amt) {
    const s = st();
    if (s.phase !== 'betting') return App.toast('Ставки принимаются только в фазу ставок', 'bad');
    if (serverNow() > s.endsAt - 150) return App.toast('Время ставок вышло', 'bad');
    if ((App.S.user.cash || 0) < amt) return App.toast('Недостаточно денег', 'bad');
    if (!(await App.addCash(-amt)).ok) return;
    await DB.tx(base() + '/bets/' + me(), cur => ({ total: ((cur && cur.total) || 0) + amt }));
  }
  async function placeRouletteBet(t, v) {
    const s = st();
    if (s.phase !== 'betting') return App.toast('Ставки принимаются только в фазу ставок', 'bad');
    if (serverNow() > s.endsAt - 150) return App.toast('Время ставок вышло', 'bad');
    const cash = App.S.user.cash || 0;
    let a = chip;
    if (cash < a) {
      a = C().CHIPS.slice().reverse().find(x => x <= cash);
      if (!a) return App.toast('Нет денег на ставку', 'bad');
      chip = a;
    }
    if (!(await App.addCash(-a)).ok) return App.toast('Недостаточно денег', 'bad');
    await DB.tx(base() + '/bets/' + me(), cur => {
      const list = window.arr(cur && cur.list).map(x => ({ ...x }));
      const f = list.find(x => x.t === t && (x.v || 0) === (v || 0));
      if (f) f.a += a; else list.push(v === undefined ? { t, a } : { t, v, a });
      return { total: ((cur && cur.total) || 0) + a, list };
    });
  }
  async function clearBet() {
    const s = st();
    if (s.phase !== 'betting' || serverNow() > s.endsAt - 150) return;
    const r = await DB.tx(base() + '/bets/' + me(), cur => cur ? null : undefined);
    if (r.committed) { const prev = myBet(); if (prev) await App.addCash(prev); }
  }
  const vote = () => DB.set(base() + '/state/votes/' + me(), true);
  const modeVoteStart = () => { const to = mode() === 'roulette' ? 'blackjack' : 'roulette'; DB.set(base() + '/state/modeVote', { to, by: me(), yes: { [me()]: true } }); };
  const modeSwitchNow = to => {
    if (!data.meta.solo || st().phase !== 'wait') return;
    DB.update(base(), { 'meta/mode': to, 'state/votes': null, 'state/hands': null, 'state/dealer': null, 'state/results': null, 'state/spin': null, 'state/note': null, 'bets': null });
  };
  const modeVoteAnswer = yes => DB.set(base() + '/state/modeVote/yes/' + me(), yes);


  /* своя сумма: в Blackjack сразу ставит, в рулетке становится «фишкой» */
  function useCustom() {
    const inp = $('#custom-amt', container);
    const amt = Math.floor(+(inp ? inp.value : customAmt));
    if (!(amt >= 1)) return App.toast('Введите сумму', 'bad');
    if (amt > (App.S.user.cash || 0)) return App.toast('Столько денег нет: у вас ' + fmt(App.S.user.cash || 0), 'bad');
    customAmt = '';
    if (inp) inp.value = '';
    if (mode() === 'roulette') { chip = amt; App.toast('Фишка: ' + fmt(amt) + '. Нажимайте на поле', 'good'); draw(); }
    else placeBlackjackBet(amt);
  }

  /* ---------- отрисовка ---------- */
  /* Экран разбит на независимые области: перерисовывается только то, что реально изменилось.
     Поэтому кнопки не «моргают» под пальцем, а карты не анимируются заново при каждом обновлении. */
  Room.render = function (el) {
    container = el;
    el.innerHTML = '<div class="room" id="room"></div>';
    el.onclick = onClick;
    el.oninput = e => { if (e.target.id === 'custom-amt') customAmt = e.target.value; };
    el.onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'custom-amt') useCustom(); };
    el.addEventListener('focusout', e => { if (e.target.id === 'custom-amt') setTimeout(() => { if (container && data) draw(); }, 350); });
    if (data) draw();
  };

  function onClick(e) {
    const b = e.target.closest('[data-r]'); if (!b) return;
    const k = b.dataset.r;
    if (k === 'ready') vote();
    else if (k === 'hit' || k === 'stand' || k === 'double') act(k);
    else if (k === 'chip') { chip = +b.dataset.v; draw(); }
    else if (k === 'bet') placeBlackjackBet(+b.dataset.v);
    else if (k === 'clear') clearBet();
    else if (k === 'rbet') { const [t, v] = b.dataset.b.split(':'); placeRouletteBet(t, v === undefined || v === '' ? undefined : +v); }
    else if (k === 'custom') useCustom();
    else if (k === 'mode') modeVoteStart();
    else if (k === 'modenow') modeSwitchNow(b.dataset.to);
    else if (k === 'yes') modeVoteAnswer(true);
    else if (k === 'no') modeVoteAnswer(false);
    else if (k === 'leave') { if (confirm('Выйти из комнаты?')) App.show('lobby'); }
    else if (k === 'copy') { navigator.clipboard && navigator.clipboard.writeText(code); App.toast('Код скопирован: ' + code); }
  }

  const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const seenAt = {}; let seenRound = -1;
  /* анимация только у новых карт (key — уникальный ключ карты на столе) */
  function cardHTML(c, key, i) {
    if (!c) return '<div class="pcard back"></div>';
    const now = Date.now();
    if (!(key in seenAt)) seenAt[key] = now + (i || 0) * 80;
    const el = now - seenAt[key];
    const anim = (el < 450 && App.cfg.anim) ? `animation-delay:${-el}ms` : 'animation:none';
    return `<div class="pcard ${'HD'.includes(L.suit(c)) ? 'red' : ''}" style="${anim}"><span>${L.rank(c)}</span><i>${SUIT[L.suit(c)]}</i></div>`;
  }
  const hideMoney = p => p && p.hide;
  const money = (p, v) => hideMoney(p) ? '🙈 скрыто' : fmt(v);
  const RES = { win: 'ПОБЕДА', bj: 'БЛЭКДЖЕК', push: 'НИЧЬЯ', lose: 'ПОРАЖЕНИЕ' };

  function set(id, html) {
    const e = $('#' + id, container);
    if (!e || e._h === html) return;
    const f = document.activeElement;
    if (f && f.tagName === 'INPUT' && e.contains(f) && html.includes('id="' + f.id + '"')) return;   // не мешаем вводу, пока поле остаётся на экране
    e._h = html; e.innerHTML = html;
  }

  function draw() {
    const root = $('#room', container); if (!root || !data) return;
    const s = st(), m = mode(), act = activeIds();
    if (s.round !== seenRound) { Object.keys(seenAt).forEach(k => delete seenAt[k]); seenRound = s.round; }
    if (root.dataset.mode !== m) {
      root.dataset.mode = m;
      root.innerHTML = '<div class="room-top" id="r-top"></div>' + (m === 'roulette'
        ? '<div class="table rl"><div class="wheel-row" id="r-wheel"></div><div class="board" id="r-board"></div><div class="rl-legend">Выплаты: цвет, чёт/нечёт, 1–18, 19–36 — <b>×2</b> · 12-ки и ряды — <b>×3</b> · число — <b>×5</b> · ZERO — <b>×10</b></div><div class="seats" id="r-seats"></div><div id="r-note"></div></div>'
        : '<div class="table bj"><div class="dealer" id="r-dealer"></div><div class="seats" id="r-seats"></div><div id="r-note"></div></div>')
        + '<div id="r-ctl"></div><div id="r-over"></div>';
    }
    set('r-top', `<div><b>${esc(data.meta.name)}</b> <button class="code" data-r="copy" title="Скопировать код">${code}</button>
      <span class="mode-badge">${m === 'roulette' ? '🎡 Рулетка' : '🃏 Blackjack'}</span></div>
      <button class="btn ghost small" data-r="leave">Выйти</button>`);
    if (m === 'roulette') {
      set('r-wheel', wheelHTML(s)); set('r-board', boardHTML()); set('r-seats', rouletteSeats(s, act));
      const bd = $('#r-board', container); if (bd) bd.classList.toggle('locked', s.phase !== 'betting');
    }
    else { set('r-dealer', dealerHTML(s)); set('r-seats', bjSeats(s, act)); }
    set('r-note', s.note ? `<div class="note-line">${esc(s.note)}</div>` : '');
    set('r-ctl', drawControls(s, act, data.meta.solo));
    set('r-over', overlayHTML(s));
    tickUI();
  }

  function overlayHTML(s) {
    const rb = banner && serverNow() < banner.until ? banner : null;
    let h = s.phase === 'countdown' ? `<div class="overlay cd-over"><div class="cd-num" id="cd">${cdNum(s)}</div></div>` : '';
    if (rb && rb.roulette) {
      /* рулетка: без слов «победа/поражение», только сколько заработал или проиграл */
      const pr = rb.profit, cls = pr > 0 ? 'win' : pr < 0 ? 'lose' : 'push';
      h += `<div class="overlay banner ${cls}"><div class="banner-text">${pr > 0 ? '+' + fmt(pr) : pr < 0 ? '−' + fmt(-pr) : '±' + fmt(0)}</div></div>`;
    } else if (rb) {
      h += `<div class="overlay banner ${rb.res === 'lose' ? 'lose' : rb.res === 'push' ? 'push' : 'win'}"><div class="banner-text">${{ win: 'ПОБЕДА', bj: 'БЛЭКДЖЕК!', push: 'НИЧЬЯ', lose: 'ПОРАЖЕНИЕ' }[rb.res]}</div><div class="banner-sub">${rb.profit > 0 ? '+' + fmt(rb.profit) : rb.profit < 0 ? '−' + fmt(-rb.profit) : 'ставка возвращена'}</div></div>`;
    }
    return h;
  }
  const cdNum = s => Math.min(3, Math.max(1, Math.ceil((s.endsAt - serverNow()) / 1000)));

  function seat(uid, p, s, extra) {
    const r = (s.results || {})[uid];
    const b = (data.bets || {})[uid];
    const isMe = uid === me();
    const bet = (s.hands && s.hands[uid]) ? s.hands[uid].bet : (b ? b.total : 0);
    const voted = s.phase === 'wait' && s.votes && s.votes[uid];
    const diff = r ? r.payout - r.bet : 0;
    const hid = hideMoney(p) && !isMe;
    return `<div class="seat ${isMe ? 'me' : ''} ${r ? 'r-' + r.res : ''}">
      <div class="seat-head">${App.avatar(p.avatar, 34)}<div><div class="nm">${esc(p.nick)}${uid === data.meta.host ? ' <small title="хост (раздаёт карты)">👑</small>' : ''}</div><div class="bl">${money(p, p.cash || 0)}</div></div>${voted ? '<span class="vote-ok" title="готов">✔</span>' : ''}</div>
      ${bet ? `<div class="bet-tag">ставка ${hid ? '🙈' : fmt(bet)}</div>` : ''}
      ${extra || ''}
      ${r ? (mode() === 'roulette'
        ? `<div class="res-tag ${diff > 0 ? 'win' : diff < 0 ? 'lose' : 'push'}">${hid ? '' : diff > 0 ? '+' + fmt(diff) : diff < 0 ? '−' + fmt(-diff) : '±' + fmt(0)}</div>`
        : `<div class="res-tag ${r.res}">${RES[r.res]} ${hid ? '' : diff > 0 ? '+' + fmt(diff) : diff < 0 ? '−' + fmt(-diff) : ''}</div>`) : ''}
    </div>`;
  }

  function dealerHTML(s) {
    const ph = s.phase, dc = window.arr(s.dealer && s.dealer.cards);
    const open = ph === 'dealer' || (ph === 'wait' && dc.length);
    const total = open ? L.handValue(dc).total : (dc.length ? L.handValue([dc[0]]).total : 0);
    return `<div class="dl-title">🤖 Дилер ${dc.length ? `<span class="tot">${total}${!open && dc.length > 1 ? '+?' : ''}</span>` : ''}</div>
      <div class="cards">${dc.length ? dc.map((c, i) => (i === 1 && !open) ? cardHTML(null) : cardHTML(c, 'd:' + i + ':' + c, i)).join('') : '<div class="deck-ph">🂠</div>'}</div>`;
  }

  function bjSeats(s, act) {
    const ph = s.phase, hands = s.hands || {};
    const ids = Object.keys(pls()).filter(u => act.includes(u) || hands[u]);
    return ids.map(uid => {
      const p = pls()[uid], h = hands[uid];
      let extra = '';
      if (h) {
        const cards = window.arr(h.cards);
        const reveal = uid === me() || h.status !== 'playing' || ph === 'dealer' || ph === 'wait';
        extra = `<div class="cards">${cards.map((c, i) => reveal ? cardHTML(c, uid + ':' + i + ':' + c, i) : cardHTML(null)).join('')}</div>
          <div class="tot">${reveal ? L.handValue(cards).total : '?'} ${h.status === 'bj' ? '<b class="tag gold">BLACKJACK</b>' : h.status === 'bust' ? '<b class="tag red">ПЕРЕБОР</b>' : h.status === 'stand' && ph === 'playing' ? '<b class="tag">хватит</b>' : ''}</div>`;
      } else if (ph !== 'wait' && ph !== 'countdown') extra = '<div class="muted small">наблюдает</div>';
      return seat(uid, p, s, extra);
    }).join('');
  }

  const BETNAME = { red: '🔴', black: '⚫', even: 'чёт', odd: 'нечёт', low: '1–18', high: '19–36', d1: '1-я 12', d2: '2-я 12', d3: '3-я 12', c1: 'ряд1', c2: 'ряд2', c3: 'ряд3' };
  function rouletteSeats(s, act) {
    const ids = Object.keys(pls()).filter(u => act.includes(u) || (data.bets || {})[u]);
    return ids.map(uid => {
      const p = pls()[uid], b = (data.bets || {})[uid];
      return seat(uid, p, s, b && b.total ? `<div class="muted small">${hideMoney(p) && uid !== me() ? 'ставки скрыты' : window.arr(b.list).map(x => `${x.t === 'n' ? '№' + x.v : BETNAME[x.t]}:${x.a}`).join(' · ')}</div>` : '');
    }).join('');
  }

  function wheelHTML(s) {
    const ph = s.phase, hist = window.arr(s.history).slice().reverse();
    let n = s.spin ? s.spin.n : null;
    if (n !== null && ph === 'spinning' && serverNow() < s.spin.at + 4500) n = null; // не спойлерим результат
    return `<div class="wheel ${n !== null ? L.rouletteColor(n) : ''}" id="wheel">${n !== null ? n : '🎡'}</div>
      <div class="hist">${hist.map(x => `<span class="hn ${L.rouletteColor(x)}">${x}</span>`).join('')}</div>`;
  }

  function boardHTML() {
    const mine = window.arr(((data.bets || {})[me()] || {}).list);
    const on = (t, v) => { const f = mine.find(x => x.t === t && (x.v || 0) === (v || 0)); return f ? `<b class="chip-on">${f.a}</b>` : ''; };
    const cell = (t, v, label, cls) => `<button class="rc ${cls || ''}" data-r="rbet" data-b="${t}:${v === undefined ? '' : v}">${label}${on(t, v)}</button>`;
    let nums = '';
    for (let row = 3; row >= 1; row--) for (let col = 0; col < 12; col++) { const n = col * 3 + row; nums += cell('n', n, n, 'n ' + L.rouletteColor(n)); }
    return `<button class="rc zero" data-r="rbet" data-b="n:0">0<small>×10</small>${on('n', 0)}</button>
      <div class="nums">${nums}</div>
      <div class="cols">${cell('c3', undefined, '2:1')}${cell('c2', undefined, '2:1')}${cell('c1', undefined, '2:1')}</div>
      <div class="dozens">${cell('d1', undefined, '1-я 12')}${cell('d2', undefined, '2-я 12')}${cell('d3', undefined, '3-я 12')}</div>
      <div class="outs">${cell('low', undefined, '1–18')}${cell('even', undefined, 'Чёт')}${cell('red', undefined, '◆ Красное', 'red')}${cell('black', undefined, '◆ Чёрное', 'black')}${cell('odd', undefined, 'Нечёт')}${cell('high', undefined, '19–36')}</div>
      <div class="legend"><b>×2</b> красное · чёрное · чёт · нечёт · 1–18 · 19–36 &nbsp;|&nbsp; <b>×3</b> ряды (2:1) и блоки по 12 &nbsp;|&nbsp; <b>×5</b> число &nbsp;|&nbsp; <b>×10</b> ноль</div>`;
  }

  function drawControls(s, act, solo) {
    const ph = s.phase, u = App.S.user, m = mode(), other = m === 'roulette' ? 'blackjack' : 'roulette';
    const otherName = other === 'roulette' ? '🎡 Рулетку' : '🃏 Blackjack';
    let h = '';
    if (ph === 'wait') {
      const voted = act.filter(x => s.votes && s.votes[x]).length;
      const iVoted = s.votes && s.votes[me()];
      h += `<div class="ctl"><button class="btn gold big" data-r="ready" ${iVoted ? 'disabled' : ''}>${iVoted ? `Ждём остальных… ${voted}/${act.length}` : (s.round ? 'Следующий раунд' : 'Начать игру')}</button>
        <div class="muted small">Когда все нажмут — отсчёт 3-2-1 и ${Math.round(betTime() / 1000)} секунд на ставки${m === 'roulette' ? '. Ставки на поле принимаются только в эти секунды' : ''}</div></div>`;
      if (solo) h += `<div class="ctl"><button class="btn small" data-r="modenow" data-to="${other}">Переключить на ${otherName}</button></div>`;
      else {
        const mv = s.modeVote;
        if (mv) {
          const mine = mv.yes && mv.yes[me()], by = pls()[mv.by];
          h += `<div class="ctl modevote">${by ? esc(by.nick) : 'Игрок'} предлагает переключить комнату на «${mv.to === 'roulette' ? 'Рулетку' : 'Blackjack'}» для всех. За: ${act.filter(x => mv.yes && mv.yes[x] === true).length}/${act.length}
            ${mine === undefined ? '<button class="btn small gold" data-r="yes">За</button><button class="btn small" data-r="no">Против</button>' : `<span class="muted">ваш голос: ${mine ? 'за' : 'против'}</span>`}</div>`;
        } else h += `<div class="ctl"><button class="btn small" data-r="mode">Предложить ${otherName} (голосование)</button></div>`;
      }
    } else if (ph === 'betting') {
      const mb = ((data.bets || {})[me()] || {}).total || 0;
      h += `<div class="ctl"><div class="timer"><div class="bar"><i id="tbar"></i></div><span id="timer"></span></div>
        ${m === 'roulette' ? `<div class="chip-hint">Фишка: <b>${chip}</b> — выберите номинал и нажимайте на поле</div>` : ''}
        <div class="chips">${C().CHIPS.map(v => m === 'roulette'
          ? `<button class="chipbtn ${chip === v ? 'act' : ''}" data-r="chip" data-v="${v}">${v}</button>`
          : `<button class="chipbtn" data-r="bet" data-v="${v}">${v}</button>`).join('')}
          <button class="btn small ghost" data-r="clear">Сбросить</button></div>
        <div class="custom"><input id="custom-amt" type="number" inputmode="numeric" min="1" placeholder="своя сумма" value="${esc(customAmt)}"><button class="btn small gold" data-r="custom">${m === 'roulette' ? 'Взять как фишку' : 'Поставить'}</button></div>
        <div>Ваша ставка: <b>${fmt(mb)}</b> · остаток ${fmt(u.cash || 0)}</div>
        ${(u.cash || 0) < C().MIN_BET && !mb ? '<div class="muted">Нет денег на ставку? Откройте 📱 → «Подработка» или кредит в Туз-Банке.</div>' : ''}</div>`;
    } else if (ph === 'playing') {
      const hand = (s.hands || {})[me()];
      if (hand && hand.status === 'playing') {
        const cards = window.arr(hand.cards);
        h += `<div class="ctl"><div class="timer"><div class="bar"><i id="tbar"></i></div><span id="timer"></span></div>
          <div class="actions"><button class="btn big" data-r="hit">Ещё</button><button class="btn gold big" data-r="stand">Хватит</button>
          <button class="btn big" data-r="double" ${cards.length !== 2 || (u.cash || 0) < hand.bet ? 'disabled' : ''}>×2</button></div></div>`;
      } else h += `<div class="ctl muted">${hand ? 'Вы закончили. Ждём остальных игроков…' : 'Вы наблюдаете за раундом'}</div>`;
    } else if (ph === 'dealer') h += '<div class="ctl muted">Дилер открывает карту…</div>';
    else if (ph === 'spinning') h += '<div class="ctl muted">Ставок больше нет. Шарик крутится…</div>';
    else if (ph === 'countdown') h += '<div class="ctl muted">Приготовьтесь…</div>';
    return h;
  }

  /* лёгкое обновление таймеров без перерисовки */
  function tickUI() {
    if (!container || !data) return;
    const s = st(), now = serverNow();
    const t = $('#timer', container), bar = $('#tbar', container);
    if ((s.phase === 'betting' || s.phase === 'playing') && t && bar) {
      const total = s.phase === 'betting' ? betTime() : C().PLAY_TIMEOUT;
      const left = Math.max(0, s.endsAt - now);
      t.textContent = Math.ceil(left / 1000) + ' с';
      bar.style.width = Math.min(100, left / total * 100) + '%';
    }
    const cd = $('#cd', container);
    if (cd && s.phase === 'countdown') { const n = String(cdNum(s)); if (cd.textContent !== n) { cd.textContent = n; cd.classList.remove('pop'); void cd.offsetWidth; cd.classList.add('pop'); } }
    const w = $('#wheel', container);
    if (w && s.phase === 'spinning' && s.spin) {
      if (now < s.spin.at + 4500) { const n = L.ri(37); w.textContent = n; w.className = 'wheel spin ' + L.rouletteColor(n); }
      else { w.textContent = s.spin.n; w.className = 'wheel ' + L.rouletteColor(s.spin.n); }
    }
    if (banner && now >= banner.until) { banner = null; set('r-over', overlayHTML(s)); }
  }
})();
