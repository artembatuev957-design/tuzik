/* Служебный режим (скрытый). Вход: в телефоне → «Настройки» → 5 быстрых нажатий на «Версия» → графический ключ.
   Ключ в коде хранится только в виде хеша. Это защита «от любопытных друзей», а не от разработчика. */
(function () {
  const { $, esc, fmt } = App;
  const HASH = '351483be70e3760ccb870c0c05effbeaf64e3df77548b130c35dab804f71c214';
  const Dev = window.Dev = { on: false };
  const st = { bans: null, pub: 0 };
  let taps = [];

  Dev.lock = () => { Dev.on = false; st.bans = null; };

  /* ---------- скрытый вход ---------- */
  Dev.tap = function () {
    const now = Date.now();
    taps = taps.filter(t => now - t < 4000); taps.push(now);
    if (taps.length < 5) return;
    taps = [];
    if (Dev.on) { Phone.go('dev'); Dev.load(); return; }
    const lock = readLock();
    if (lock.until > now) return App.toast('Попробуйте позже', 'bad');
    openPattern();
  };
  const readLock = () => { try { return JSON.parse(localStorage.getItem('tuz_dl')) || { n: 0, until: 0 }; } catch (e) { return { n: 0, until: 0 }; } };
  const saveLock = l => { try { localStorage.setItem('tuz_dl', JSON.stringify(l)); } catch (e) { /* ignore */ } };
  async function sha(s) {
    if (!(window.crypto && crypto.subtle)) return '';
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /* графический ключ 3×3: точки 1..9 слева направо, сверху вниз */
  function openPattern() {
    const m = document.createElement('div');
    m.className = 'modal-bg';
    const dots = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<div class="pdot" data-n="${n}" style="left:${((n - 1) % 3) * 80 + 40}px;top:${Math.floor((n - 1) / 3) * 80 + 40}px"><i></i></div>`).join('');
    m.innerHTML = `<div class="modal pat-modal"><div class="pat-title">Доступ</div>
      <div class="pat" id="pat"><svg class="pat-svg" viewBox="0 0 240 240"><polyline id="pat-line" points=""/></svg>${dots}</div>
      <div class="pat-msg" id="pat-msg">&nbsp;</div><button class="btn ghost small" data-x>Отмена</button></div>`;
    $('#modals').appendChild(m);
    const pad = $('#pat', m), line = $('#pat-line', m), msg = $('#pat-msg', m);
    let seq = [], drawing = false, busy = false;
    const C = n => [((n - 1) % 3) * 80 + 40, Math.floor((n - 1) / 3) * 80 + 40];
    const close = () => m.remove();
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-x]')) close(); });
    const paint = p => {
      const pts = seq.map(C); if (p) pts.push([p.x, p.y]);
      line.setAttribute('points', pts.map(a => a.join(',')).join(' '));
      pad.querySelectorAll('.pdot').forEach(d => d.classList.toggle('on', seq.includes(+d.dataset.n)));
    };
    const pos = e => { const r = pad.getBoundingClientRect(); return { x: (e.clientX - r.left) * 240 / r.width, y: (e.clientY - r.top) * 240 / r.height }; };
    const update = e => {
      const p = pos(e);
      for (let n = 1; n <= 9; n++) { const [x, y] = C(n); if (!seq.includes(n) && Math.hypot(p.x - x, p.y - y) < 30) seq.push(n); }
      paint(p);
    };
    const reset = () => { seq = []; paint(null); };
    pad.addEventListener('pointerdown', e => { if (busy) return; e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ } drawing = true; seq = []; update(e); });
    pad.addEventListener('pointermove', e => { if (drawing) update(e); });
    const end = async () => {
      if (!drawing) return; drawing = false; paint(null);
      if (seq.length < 2) return reset();
      busy = true;
      const ok = (await sha('tuz-dev-v1:' + seq.join(''))) === HASH;
      if (ok) {
        saveLock({ n: 0, until: 0 }); Dev.on = true; close(); Phone.go('dev'); Dev.load(); return;
      }
      const l = readLock(); l.n = (l.n || 0) + 1;
      if (l.n >= 5) { l.n = 0; l.until = Date.now() + 60000; }
      saveLock(l);
      msg.textContent = l.until > Date.now() ? 'Слишком много попыток' : 'Неверный ключ';
      pad.classList.add('shake');
      setTimeout(() => { pad.classList.remove('shake'); reset(); msg.innerHTML = '&nbsp;'; busy = false; if (l.until > Date.now()) close(); }, 700);
    };
    pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  }

  /* ---------- меню ---------- */
  Dev.load = async function () {
    try { st.bans = (await DB.get('bans')) || {}; st.pub = +(await DB.get('config/luck')) || 0; } catch (e) { st.bans = st.bans || {}; }
    Phone.refresh();
  };

  Dev.view = function (u) {
    if (!Dev.on) return '<div class="p-card center">Нет доступа</div>';
    const bans = Object.entries(st.bans || {});
    const lkMe = u.luck || 0, lkAll = st.pub || 0;
    return `
      <div class="p-card"><h4>💰 Деньги себе</h4>
        <div class="row gap"><input id="dv-money" type="number" min="1" placeholder="сумма"><button class="btn small gold" data-p="dev-money">Начислить</button></div></div>

      <div class="p-card"><h4>🎭 Событие игроку</h4>
        <label>Ник (пусто — себе)<input id="dv-target" autocomplete="off"></label>
        <select id="dv-ev"><option value="robbery">🦹 Ограбление</option><option value="cash">💌 Наследство: деньги</option><option value="asset">💌 Наследство: вещь</option></select>
        <input id="dv-evnum" type="number" min="1" placeholder="ограбление: % наличных (по умолч. 25) · наследство: сумма" style="margin-top:6px">
        <select id="dv-asset" style="margin-top:6px">${L.CATALOG.map(a => `<option value="${a.id}">${a.emoji} ${esc(a.name)}</option>`).join('')}</select>
        <button class="btn small gold" data-p="dev-event" style="margin-top:8px">Отправить</button>
        <div class="muted small">Придёт игроку сразу, если он в игре, или при следующем входе.</div></div>

      <div class="p-card"><h4>🔨 Бан</h4>
        <div class="row gap"><input id="dv-ban" placeholder="ник" autocomplete="off"><button class="btn small" data-p="dev-ban">Забанить</button></div>
        ${bans.length ? bans.map(([id, b]) => `<div class="row gap"><span>🚫 ${esc(b.nick || id)}</span><button class="btn small ghost" data-p="dev-unban" data-id="${esc(id)}">Разбанить</button></div>`).join('') : '<div class="muted small">Забаненных нет.</div>'}</div>

      <div class="p-card"><h4>🍀 Удача</h4>
        <div class="muted small">+ игроку везёт чаще, − реже, 0 — честная игра. Действует в Blackjack, рулетке, слотах и лотерее.</div>
        <label>Только для меня: <b id="dv-lk-me-v">${lkMe}</b>%<input id="dv-lk-me" type="range" min="-100" max="100" step="5" value="${lkMe}"></label>
        <button class="btn small gold" data-p="dev-luck-me">Применить себе</button>
        <label>Для всех игроков: <b id="dv-lk-all-v">${lkAll}</b>%<input id="dv-lk-all" type="range" min="-100" max="100" step="5" value="${lkAll}"></label>
        <button class="btn small gold" data-p="dev-luck-all">Применить всем</button></div>

      <button class="btn small ghost" data-p="dev-exit">Выйти из служебного режима</button>`;
  };

  document.addEventListener('input', e => {
    if (e.target.id === 'dv-lk-me' || e.target.id === 'dv-lk-all') { const v = $('#' + e.target.id + '-v'); if (v) v.textContent = e.target.value; }
  });

  const uidByNick = async nick => nick ? DB.get('nicks/' + nickKey(nick)) : App.S.uid;

  Dev.action = async function (a, d) {
    if (!Dev.on) return;
    const bad = m => App.toast(m, 'bad'), ok = m => App.toast(m, 'good');
    switch (a) {
      case 'dev-money': {
        const amt = Math.floor(+$('#dv-money').value);
        if (!(amt >= 1) || amt > 1e9) return bad('Введите сумму (до 1 000 000 000)');
        await App.addCash(amt); ok('Начислено ' + fmt(amt)); return;
      }
      case 'dev-event': {
        const nick = $('#dv-target').value.trim(), uid = await uidByNick(nick);
        if (!uid) return bad('Игрок «' + nick + '» не найден');
        const kind = $('#dv-ev').value, num = Math.floor(+$('#dv-evnum').value) || 0;
        const ev = kind === 'robbery' ? { type: 'robbery', pct: Math.min(100, Math.max(1, num || 25)) / 100 }
          : kind === 'cash' ? { type: 'inherit', cash: Math.min(1e9, Math.max(1, num || 1000)) }
            : { type: 'inherit', asset: $('#dv-asset').value };
        await DB.push('users/' + uid + '/inbox', { type: 'event', ev, ts: Date.now() });
        ok(nick ? 'Отправлено игроку ' + nick : 'Отправлено вам'); return;
      }
      case 'dev-ban': {
        const nick = $('#dv-ban').value.trim(); if (!nick) return bad('Введите ник');
        const uid = await DB.get('nicks/' + nickKey(nick));
        if (!uid) return bad('Игрок «' + nick + '» не найден');
        if (uid === App.S.uid) return bad('Себя банить нельзя');
        const real = (await DB.get('users/' + uid + '/nick')) || nick;
        await DB.set('bans/' + uid, { nick: real, ts: Date.now(), by: App.S.uid });
        ok('Забанен: ' + real); return Dev.load();
      }
      case 'dev-unban': await DB.remove('bans/' + d.id); ok('Бан снят'); return Dev.load();
      case 'dev-luck-me': { const v = +$('#dv-lk-me').value || 0; await (v ? DB.set('users/' + App.S.uid + '/luck', v) : DB.remove('users/' + App.S.uid + '/luck')); ok('Ваша удача: ' + v + '%'); return; }
      case 'dev-luck-all': { const v = +$('#dv-lk-all').value || 0; await (v ? DB.set('config/luck', v) : DB.remove('config/luck')); st.pub = v; ok('Удача для всех: ' + v + '%'); return Phone.refresh(); }
      case 'dev-exit': Dev.on = false; Phone.go(null); return;
    }
  };
})();
