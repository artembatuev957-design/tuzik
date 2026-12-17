/* Телефон игрока: Банк, Имущество, Слоты, Лотерея, Переводы, Подработка, Магазин, СМС. */
(function () {
  const { $, esc, fmt } = App;
  const el = () => $('#phone');
  let open = false, app = null, ctx = {}, jobTimer = null, busy = false;
  const Phone = window.Phone = {};
  const U = () => App.S.user;
  const DAY = L.DAY;

  const APPS = [
    ['bank', '🏦', 'Туз-Банк'], ['assets', '🏠', 'Имущество'], ['slots', '🎰', 'Слоты'], ['lottery', '🎟️', 'Лотерея'],
    ['transfer', '💸', 'Переводы'], ['job', '🛠️', 'Подработка'], ['shop', '🛒', 'Магазин'], ['sms', '💬', 'СМС']
  ];
  const locked = u => new Set(Object.values(u.loans || {}).filter(l => l.kind === 'pledge').map(l => l.asset));
  const dur = ms => { const m = Math.round(Math.abs(ms) / 60000); if (m < 60) return m + ' мин'; const h = Math.floor(m / 60); return h < 24 ? h + ' ч ' + (m % 60) + ' мин' : Math.floor(h / 24) + ' дн ' + (h % 24) + ' ч'; };
  const imgBox = a => `<div class="aimg"><span>${a.emoji}</span><img src="images/${a.id}.webp" alt="" onerror="this.remove()"></div>`;

  let sig = '';
  Phone.toggle = function () { open = !open; el().hidden = !open; document.body.classList.toggle('phone-open', open); sig = ''; if (open) render(); else stopJob(); };
  Phone.onUser = function () {
    const u = U(); if (!open || !u) return;
    const s = JSON.stringify([u.cash, u.deposit, u.assets, u.loans, u.alarm, u.hideBought, u.hideOn, App.S.sms.length, App.S.sms.filter(m => !m.read).length]);
    if (s === sig) return;            // служебные обновления (seen и т.п.) экран не трогают
    sig = s;
    const b = $('#ph-bal'); if (b) b.textContent = fmt(u.cash || 0) + (u.deposit ? ' · 🏦 ' + fmt(u.deposit) : '');
    if (busy || (app === 'job' && ctx.job)) return;   // не мешаем анимациям
    const f = document.activeElement;
    if (f && el().contains(f) && /INPUT|SELECT/.test(f.tagName)) return; // не стираем набираемую сумму
    render();
  };

  function frame(title, body) {
    const unread = App.S.sms.filter(m => !m.read).length;
    return `<div class="ph-frame"><div class="ph-notch"></div>
      <div class="ph-status"><span>${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</span><span id="ph-bal">${fmt(U().cash || 0)}${U().deposit ? ' · 🏦 ' + fmt(U().deposit) : ''}</span></div>
      <div class="ph-bar">${app ? '<button data-p="home">‹</button>' : ''}<b>${title}</b><button data-p="close">✕</button></div>
      <div class="ph-body">${body}</div></div>`;
  }

  function render() {
    const u = U(); if (!u || !open) return;
    const fn = { bank, assets, slots, lottery, transfer, job, shop, sms }[app];
    if (!app) {
      const unread = App.S.sms.filter(m => !m.read).length;
      el().innerHTML = frame('Телефон', `<div class="ph-grid">${APPS.map(([id, ic, nm]) => `<button class="ph-app" data-app="${id}"><span class="ic">${ic}${id === 'sms' && unread ? `<i class="badge">${unread}</i>` : ''}</span>${nm}</button>`).join('')}</div>`);
    } else el().innerHTML = frame(APPS.find(a => a[0] === app)[2], fn(u));
  }

  /* ---------- Банк ---------- */
  function bank(u) {
    const now = Date.now();
    const loans = Object.entries(u.loans || {});
    const lim = L.creditLimit(u, now), avail = Math.max(0, lim - L.plainDebtBase(u));
    const lk = locked(u);
    const free = Object.keys(u.assets || {}).filter(a => !lk.has(a)).map(L.asset);
    const sel = ctx.pledge && free.find(a => a.id === ctx.pledge) ? ctx.pledge : (free[0] && free[0].id);
    const selA = sel && L.asset(sel);
    return `
      <div class="p-card"><div class="row"><span>Наличные</span><b>${fmt(u.cash || 0)}</b></div><div class="row"><span>На счёте в банке</span><b>${fmt(u.deposit || 0)}</b></div>
        <div class="muted small">Деньги на счёте не крадут грабители.</div>
        <div class="row gap"><input id="dep" type="number" min="1" placeholder="сумма"><button class="btn small" data-p="deposit">Положить</button><button class="btn small ghost" data-p="withdraw">Снять</button></div></div>
      <div class="p-card"><h4>Мои кредиты</h4>
        ${loans.length ? loans.map(([id, l]) => { const owed = L.loanOwed(l, now), left = l.due - now; return `<div class="loan ${left < 0 ? 'over' : ''}">
          <div class="row"><b>${l.kind === 'pledge' ? '🔒 Под залог: ' + esc(L.asset(l.asset).name) : 'Без залога'}</b><span>${fmt(owed)}</span></div>
          <div class="muted small">взято ${fmt(l.principal)} · ${left >= 0 ? 'срок через ' + dur(left) : '⚠️ просрочка ' + dur(left)}</div>
          <button class="btn small gold" data-p="repay" data-id="${id}">Погасить ${fmt(owed)}</button></div>`; }).join('') : '<div class="muted">Кредитов нет.</div>'}</div>
      <div class="p-card"><h4>Кредит без залога · ${L.BANK.plainRate * 100}% в сутки</h4>
        <div class="muted small">Лимит растёт с вашим состоянием: сейчас доступно ${fmt(avail)} (лимит ${fmt(lim)})</div>
        <div class="row gap"><input id="loan-plain" type="number" min="10" max="${avail}" placeholder="сумма"><button class="btn small" data-p="loan-plain" ${avail < 10 ? 'disabled' : ''}>Взять</button></div></div>
      <div class="p-card"><h4>Кредит под залог · ${L.BANK.pledgeRate * 100}% в сутки</h4>
        ${free.length ? `<div class="muted small">До ${L.BANK.pledgeLTV * 100}% стоимости. Имущество нельзя продать, пока оно в залоге.</div>
        <select id="pledge-asset" data-p="pick-pledge">${free.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${a.emoji} ${esc(a.name)} (${fmt(a.value)})</option>`).join('')}</select>
        <div class="row gap"><input id="loan-pledge" type="number" min="10" max="${Math.floor(selA.value * L.BANK.pledgeLTV)}" value="${Math.floor(selA.value * L.BANK.pledgeLTV)}"><button class="btn small" data-p="loan-pledge">Взять до ${fmt(Math.floor(selA.value * L.BANK.pledgeLTV))}</button></div>` : '<div class="muted">Нет свободного имущества для залога.</div>'}</div>
      <div class="muted small">Срок кредита — сутки. Просрочка: +${L.BANK.overdueRate * 100}% в сутки, а через ${L.BANK.seizeAfterDays} дня банк забирает имущество.</div>`;
  }

  /* ---------- Имущество ---------- */
  function assets(u) {
    const lk = locked(u), owned = Object.keys(u.assets || {}).map(L.asset).filter(Boolean);
    const shop = L.CATALOG.filter(a => !(u.assets || {})[a.id]);
    return `<div class="p-card"><h4>Моё имущество · ${fmt(L.assetsValue(u.assets))}</h4>
      ${owned.map(a => `<div class="asset">${imgBox(a)}<div class="ainfo"><b>${esc(a.name)}</b><div class="muted small">стоит ${fmt(a.value)}${lk.has(a.id) ? ' · 🔒 в залоге' : ''}</div>
        <div class="row gap"><button class="btn small" data-p="sell" data-id="${a.id}" ${lk.has(a.id) ? 'disabled' : ''}>Продать ${fmt(Math.floor(a.value * L.BANK.sellRate))}</button>
        <button class="btn small ghost" data-p="to-pledge" data-id="${a.id}" ${lk.has(a.id) ? 'disabled' : ''}>В залог</button></div></div></div>`).join('') || '<div class="muted">Пока ничего нет.</div>'}</div>
      <div class="p-card"><h4>Купить</h4><div class="muted small">Продажа возвращает ${L.BANK.sellRate * 100}% цены. Залог — кредит без потери вещи.</div>
      ${shop.map(a => `<div class="asset">${imgBox(a)}<div class="ainfo"><b>${esc(a.name)}</b><div class="muted small">${a.kind === 'car' ? 'машина' : 'недвижимость'}</div>
        <button class="btn small gold" data-p="buy" data-id="${a.id}">Купить ${fmt(a.value)}</button></div></div>`).join('') || '<div class="muted">Вы скупили всё!</div>'}</div>`;
  }

  /* ---------- Слоты ---------- */
  function slots(u) {
    const bet = ctx.slotBet || L.SLOT_BETS[0];
    const r = ctx.reels || ['🍒', '🔔', '7️⃣'];
    return `<div class="slot-machine"><div class="reels">${r.map((s, i) => `<div class="reel" id="reel${i}">${s}</div>`).join('')}</div>
      <div class="slot-msg" id="slot-msg">${ctx.slotMsg || 'Крути барабаны!'}</div>
      <div class="row gap center">${L.SLOT_BETS.map(b => `<button class="chipbtn ${b === bet ? 'act' : ''}" data-p="slot-bet" data-v="${b}">${b}</button>`).join('')}</div>
      <button class="btn gold big" data-p="spin" ${(u.cash || 0) < bet ? 'disabled' : ''}>Крутить за ${fmt(bet)}</button></div>
      <div class="p-card"><h4>Таблица выплат</h4>
        ${L.SLOT_SYMS.slice().reverse().map(s => `<div class="row"><span>${s.s}${s.s}${s.s}</span><b>×${s.p3}</b></div>`).join('')}
        <div class="row"><span>🍒🍒 (две вишни)</span><b>×1.5</b></div><div class="row"><span>Любая пара</span><b>×0.5</b></div><div class="row"><span>Одна вишня</span><b>×0.5</b></div></div>`;
  }
  async function spin() {
    if (busy) return; busy = true;
    const bet = ctx.slotBet || L.SLOT_BETS[0];
    const ok = await App.addCash(-bet);
    if (!ok.ok) { busy = false; return App.toast('Недостаточно денег', 'bad'); }
    const res = L.slotSpin(), mult = L.slotMult(res);
    ctx.slotMsg = '';
    const t0 = Date.now(), syms = L.SLOT_SYMS.map(s => s.s);
    const iv = setInterval(() => {
      const now = Date.now();
      for (let i = 0; i < 3; i++) { const r = $('#reel' + i); if (r) { const stop = t0 + 800 + i * 450; r.textContent = now >= stop ? res[i] : syms[L.ri(syms.length)]; r.classList.toggle('spinning', now < stop); } }
      if (now >= t0 + 800 + 2 * 450 + 50) {
        clearInterval(iv);
        ctx.reels = res;
        const win = Math.floor(bet * mult);
        (async () => {
          if (win > 0) await App.addCash(win);
          ctx.slotMsg = win > bet ? `🎉 ×${mult}! Выигрыш ${fmt(win)}` : win > 0 ? `Вернулось ${fmt(win)} (×${mult})` : 'Не повезло…';
          busy = false;
          if (app === 'slots') render();
        })();
      }
    }, 70);
  }

  /* ---------- Лотерея ---------- */
  function lottery(u) {
    const t = ctx.ticket;
    return `<div class="p-card center"><h4>Скретч-билет · ${fmt(L.CFG.TICKET_PRICE)}</h4>
      <div class="muted small">Призы от ×1 до ×100. Билет можно только купить.</div>
      ${t ? `<div class="scratch">${t.cells.map((c, i) => `<button class="sc ${t.open[i] ? 'open' : ''}" data-p="scratch" data-i="${i}">${t.open[i] ? c : '?'}</button>`).join('')}</div>
        <div class="slot-msg">${t.open.every(Boolean) ? (t.mult ? `🎉 Выигрыш ×${t.mult} = ${fmt(t.mult * L.CFG.TICKET_PRICE)}` : 'Пусто. Повезёт в следующий раз!') : 'Сотрите все клетки (приз уже на счёте, если он есть)'}</div>` : ''}
      <button class="btn gold big" data-p="ticket" ${(u.cash || 0) < L.CFG.TICKET_PRICE ? 'disabled' : ''}>Купить билет</button></div>
      <div class="p-card"><h4>Шансы</h4>${L.LOTTERY.map(x => `<div class="row"><span>${x.mult ? '×' + x.mult : 'пусто'}</span><b>${(x.p * 100).toFixed(2).replace(/\.?0+$/, '')}%</b></div>`).join('')}</div>`;
  }
  async function ticket() {
    if (busy) return; busy = true;
    const price = L.CFG.TICKET_PRICE;
    const ok = await App.addCash(-price);
    if (!ok.ok) { busy = false; return App.toast('Недостаточно денег', 'bad'); }
    const mult = L.lotteryDraw();
    const fill = ['💣', '🍀', '❌', '🎲', '🔔', '🍋'];
    let cells;
    if (mult) { cells = Array.from({ length: 6 }, () => fill[L.ri(fill.length)]); const idx = [0, 1, 2, 3, 4, 5].sort(() => L.rnd() - 0.5).slice(0, 3); idx.forEach(i => cells[i] = '×' + mult); }
    else { cells = ['💣', '🍀', '❌', '🎲', '🔔', '🍋'].sort(() => L.rnd() - 0.5); }
    ctx.ticket = { mult, cells, open: Array(6).fill(false) };
    if (mult) await App.addCash(price * mult);
    busy = false; render();
  }

  /* ---------- Переводы ---------- */
  function transfer(u) {
    return `<div class="p-card"><h4>Перевод другу</h4>
      <label>Ник получателя<input id="tr-nick" list="friends" placeholder="ник друга" value="${esc(ctx.trNick || '')}"></label>
      <datalist id="friends">${(ctx.friends || []).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <label>Сумма<input id="tr-amt" type="number" min="1" placeholder="0"></label>
      <label>Комментарий<input id="tr-com" maxlength="40" placeholder="за кофе"></label>
      <button class="btn gold big" data-p="send">Отправить</button>
      <div class="muted small">Получатель увидит СМС, как только зайдёт в игру. Доступно наличных: ${fmt(u.cash || 0)}</div></div>`;
  }
  async function send() {
    if (busy) return;
    const nick = $('#tr-nick').value.trim(), amt = Math.floor(+$('#tr-amt').value), com = $('#tr-com').value.trim().slice(0, 40);
    if (!nick || !(amt >= 1)) return App.toast('Введите ник и сумму', 'bad');
    busy = true;
    try {
      const to = await DB.get('nicks/' + nickKey(nick));
      if (!to) throw new Error('Игрок «' + nick + '» не найден');
      if (to === App.S.uid) throw new Error('Нельзя переводить самому себе');
      const ok = await App.addCash(-amt);
      if (!ok.ok) throw new Error('Недостаточно наличных');
      try { await DB.push('users/' + to + '/inbox', { type: 'transfer', fromNick: U().nick, amount: amt, comment: com, ts: Date.now() }); }
      catch (e) { await App.addCash(amt); throw new Error('Не удалось отправить'); }
      App.sms(`Вы перевели ${fmt(amt)} игроку ${nick}${com ? ' — «' + com + '»' : ''}`, 'Переводы');
      App.toast(`💸 Отправлено ${fmt(amt)} → ${nick}`, 'good');
      ctx.trNick = ''; app = 'transfer';
    } catch (e) { App.toast(e.message, 'bad'); }
    busy = false; render();
  }

  /* ---------- Подработка (только банкротам) ---------- */
  function job(u) {
    const bankrupt = (u.cash || 0) <= L.CFG.JOB_MAX_CASH;
    if (!bankrupt) return `<div class="p-card center"><div style="font-size:42px">🛠️</div><p>Подработка доступна только банкротам (меньше ${fmt(L.CFG.MIN_BET)} наличными).</p><p class="muted small">Пока у вас есть деньги, играйте или берите кредит.</p></div>`;
    const j = ctx.job;
    return `<div class="p-card center"><h4>📦 Разгрузка вагонов</h4>
      <div class="muted small">20 секунд. Жмите на подсвеченные ящики — каждый приносит $2.</div>
      <div class="job-info">${j ? `Осталось: <b id="job-t">${j.left}</b> с · Заработано: <b id="job-s">${fmt(j.score * 2)}</b>` : ''}</div>
      <div class="job-grid">${Array.from({ length: 9 }, (_, i) => `<button class="jc" id="jc${i}" data-p="jhit" data-i="${i}">📦</button>`).join('')}</div>
      ${j ? '' : '<button class="btn gold big" data-p="jstart">Выйти на смену</button>'}</div>`;
  }
  function stopJob() { clearInterval(jobTimer); jobTimer = null; }
  function jobStart() {
    ctx.job = { left: 20, score: 0, cur: -1 };
    render();
    const mark = () => { document.querySelectorAll('.jc').forEach(b => b.classList.remove('on')); const i = L.ri(9); ctx.job.cur = i; const b = $('#jc' + i); if (b) b.classList.add('on'); };
    mark();
    let ticks = 0;
    stopJob();
    jobTimer = setInterval(async () => {
      ticks++;
      if (ticks % 4 === 0) { ctx.job.left--; const t = $('#job-t'); if (t) t.textContent = ctx.job.left; }
      if (ctx.job.left <= 0) {
        stopJob(); const earned = ctx.job.score * 2; ctx.job = null;
        if (earned) { await App.addCash(earned); App.toast(`Смена окончена: +${fmt(earned)}`, 'good'); }
        else App.toast('Смена окончена, но вы ничего не заработали', 'bad');
        if (app === 'job') render();
        return;
      }
      if (ticks % 3 === 0) mark();
    }, 250);
  }
  function jobHit(i) {
    if (!ctx.job || ctx.job.cur !== i) return;
    ctx.job.score++; ctx.job.cur = -1;
    const b = $('#jc' + i); if (b) b.classList.remove('on');
    const s = $('#job-s'); if (s) s.textContent = fmt(ctx.job.score * 2);
  }

  /* ---------- Магазин ---------- */
  function shop(u) {
    return `<div class="p-card"><div class="asset"><div class="aimg"><span>🚨</span></div><div class="ainfo"><b>Сигнализация</b>
      <div class="muted small">При ограблении теряете на 75% меньше.</div>
      ${u.alarm ? '<div class="tag gold">Куплено ✔</div>' : `<button class="btn small gold" data-p="buy-alarm">Купить ${fmt(L.CFG.ALARM_PRICE)}</button>`}</div></div></div>
      <div class="p-card"><div class="asset"><div class="aimg"><span>🙈</span></div><div class="ainfo"><b>Режим «Инкогнито»</b>
      <div class="muted small">Прячет ваш баланс и ставки от других игроков в комнате. Включается и выключается в любой момент. Покупка одна.</div>
      ${u.hideBought ? `<button class="btn small ${u.hideOn ? 'gold' : ''}" data-p="hide-toggle">${u.hideOn ? '🙈 Включено — выключить' : '👁️ Выключено — включить'}</button>` : `<button class="btn small gold" data-p="buy-hide">Купить ${fmt(L.CFG.HIDE_PRICE)}</button>`}</div></div></div>
      <div class="muted small">Оплата — наличными. Деньги со счёта в банке сначала снимите.</div>`;
  }

  /* ---------- СМС ---------- */
  function sms() {
    const list = App.S.sms;
    setTimeout(markRead, 600);
    return list.length ? `<div class="sms-list">${list.map(m => `<div class="sms ${m.read ? '' : 'new'}"><div class="muted small">${esc(m.from)} · ${new Date(m.ts).toLocaleString('ru-RU', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}</div>${esc(m.text)}</div>`).join('')}</div><button class="btn small ghost" data-p="sms-clear">Очистить</button>` : '<div class="muted center">Сообщений нет.</div>';
  }
  async function markRead() {
    const unread = App.S.sms.filter(m => !m.read);
    if (!unread.length || app !== 'sms') return;
    const up = {}; unread.forEach(m => up['users/' + App.S.uid + '/sms/' + m.k + '/read'] = true);
    await DB.update('', up);
  }

  /* ---------- действия ---------- */
  async function doAction(a, d) {
    const u = U(), now = Date.now();
    const fail = m => App.toast(m, 'bad');
    switch (a) {
      case 'deposit': case 'withdraw': {
        const amt = Math.floor(+$('#dep').value); if (!(amt >= 1)) return fail('Введите сумму');
        const r = await App.mutateUser(c => {
          if (a === 'deposit') { if ((c.cash || 0) < amt) return false; c.cash -= amt; c.deposit = (c.deposit || 0) + amt; }
          else { if ((c.deposit || 0) < amt) return false; c.deposit -= amt; c.cash = (c.cash || 0) + amt; }
        });
        return r.ok ? render() : fail('Недостаточно средств');
      }
      case 'repay': {
        let paid = 0;
        const r = await App.mutateUser(c => {
          const l = (c.loans || {})[d.id]; if (!l) return false;
          const owed = L.loanOwed(l, now);
          if ((c.cash || 0) + (c.deposit || 0) < owed) return false;
          let rest = owed; const fromCash = Math.min(rest, c.cash || 0); c.cash -= fromCash; rest -= fromCash; c.deposit = (c.deposit || 0) - rest;
          delete c.loans[d.id]; paid = owed;
        });
        if (r.ok) { App.sms(`Кредит погашен: ${fmt(paid)}. Спасибо!`, 'Туз-Банк'); App.toast('Кредит погашен', 'good'); } else fail('Не хватает денег для погашения (наличные + счёт)');
        return render();
      }
      case 'loan-plain': {
        const amt = Math.floor(+$('#loan-plain').value); if (!(amt >= 10)) return fail('Минимум $10');
        const r = await App.mutateUser(c => {
          const avail = L.creditLimit(c, now) - L.plainDebtBase(c);
          if (amt > avail) return false;
          c.loans = c.loans || {}; c.loans['l' + now.toString(36)] = { kind: 'plain', principal: amt, rate: L.BANK.plainRate, taken: now, due: now + L.BANK.termMs };
          c.cash = (c.cash || 0) + amt;
        });
        if (r.ok) { App.sms(`Кредит ${fmt(amt)} выдан под ${L.BANK.plainRate * 100}% в сутки. Верните в течение суток.`, 'Туз-Банк'); App.toast('Кредит получен', 'good'); } else fail('Сумма выше доступного лимита');
        return render();
      }
      case 'pick-pledge': ctx.pledge = $('#pledge-asset').value; return render();
      case 'loan-pledge': {
        const id = $('#pledge-asset').value, amt = Math.floor(+$('#loan-pledge').value);
        const r = await App.mutateUser(c => {
          if (!(c.assets || {})[id] || locked(c).has(id)) return false;
          if (amt < 10 || amt > Math.floor(L.asset(id).value * L.BANK.pledgeLTV)) return false;
          c.loans = c.loans || {}; c.loans['l' + now.toString(36)] = { kind: 'pledge', asset: id, principal: amt, rate: L.BANK.pledgeRate, taken: now, due: now + L.BANK.termMs };
          c.cash = (c.cash || 0) + amt;
        });
        if (r.ok) { App.sms(`Кредит ${fmt(amt)} под залог «${L.asset(id).name}» выдан (${L.BANK.pledgeRate * 100}% в сутки).`, 'Туз-Банк'); App.toast('Кредит под залог получен', 'good'); } else fail('Не удалось: проверьте сумму');
        return render();
      }
      case 'to-pledge': ctx.pledge = d.id; app = 'bank'; return render();
      case 'sell': {
        const r = await App.mutateUser(c => { if (!(c.assets || {})[d.id] || locked(c).has(d.id)) return false; delete c.assets[d.id]; c.cash = (c.cash || 0) + Math.floor(L.asset(d.id).value * L.BANK.sellRate); });
        if (r.ok) App.toast(`Продано: ${L.asset(d.id).name}`, 'good'); else fail('Нельзя продать (в залоге?)');
        return render();
      }
      case 'buy': {
        const price = L.asset(d.id).value;
        const r = await App.mutateUser(c => { if ((c.assets || {})[d.id] || (c.cash || 0) < price) return false; c.cash -= price; c.assets = c.assets || {}; c.assets[d.id] = true; });
        if (r.ok) App.toast(`Куплено: ${L.asset(d.id).name}`, 'good'); else fail('Не хватает наличных');
        return render();
      }
      case 'slot-bet': ctx.slotBet = +d.v; return render();
      case 'spin': return spin();
      case 'ticket': return ticket();
      case 'scratch': if (ctx.ticket) { ctx.ticket.open[+d.i] = true; render(); } return;
      case 'send': return send();
      case 'jstart': return jobStart();
      case 'jhit': return jobHit(+d.i);
      case 'buy-alarm': { const r = await App.mutateUser(c => { if (c.alarm || (c.cash || 0) < L.CFG.ALARM_PRICE) return false; c.cash -= L.CFG.ALARM_PRICE; c.alarm = true; }); r.ok ? App.toast('Сигнализация установлена', 'good') : fail('Не хватает наличных'); return render(); }
      case 'buy-hide': { const r = await App.mutateUser(c => { if (c.hideBought || (c.cash || 0) < L.CFG.HIDE_PRICE) return false; c.cash -= L.CFG.HIDE_PRICE; c.hideBought = true; c.hideOn = true; }); r.ok ? App.toast('Режим «Инкогнито» куплен и включён!', 'good') : fail('Нужно ' + fmt(L.CFG.HIDE_PRICE) + ' наличными'); return render(); }
      case 'hide-toggle': await App.mutateUser(c => { c.hideOn = !c.hideOn; }); return render();
      case 'sms-clear': await DB.remove('users/' + App.S.uid + '/sms'); return;
    }
  }

  document.addEventListener('click', e => {
    const ph = el(); if (!ph || !ph.contains(e.target)) return;
    const a = e.target.closest('[data-app]');
    if (a) { app = a.dataset.app; ctx.job = null; stopJob(); fillFriends(); return render(); }
    const b = e.target.closest('[data-p]'); if (!b || b.disabled) return;
    const p = b.dataset.p;
    if (p === 'close') { Phone.toggle(); return; }
    if (p === 'home') { app = null; stopJob(); ctx.job = null; return render(); }
    doAction(p, b.dataset);
  });
  ph_change();
  function ph_change() { document.addEventListener('change', e => { if (e.target.id === 'pledge-asset') doAction('pick-pledge', {}); }); }

  /* друзья из текущей комнаты — подсказки для переводов */
  async function fillFriends() {
    try {
      ctx.friends = Array.from(document.querySelectorAll('.seat .nm')).map(n => n.firstChild.textContent.trim()).filter(n => n && n !== U().nick);
    } catch (e) { ctx.friends = []; }
  }
})();
