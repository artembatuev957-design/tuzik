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
    ['transfer', '💸', 'Переводы'], ['job', '🛠️', 'Подработка'], ['shop', '🛒', 'Магазин'], ['sms', '💬', 'СМС'], ['settings', '⚙️', 'Настройки']
  ];
  const myLuck = () => L.effLuck(U().luck, App.S.publicLuck);
  const locked = u => new Set(Object.values(u.loans || {}).filter(l => l.kind === 'pledge').map(l => l.asset));
  const dur = ms => { const m = Math.round(Math.abs(ms) / 60000); if (m < 60) return m + ' мин'; const h = Math.floor(m / 60); return h < 24 ? h + ' ч ' + (m % 60) + ' мин' : Math.floor(h / 24) + ' дн ' + (h % 24) + ' ч'; };
  const imgBox = a => `<div class="aimg"><span>${a.emoji}</span><img src="${a.id}.webp" alt="" onerror="this.remove()"></div>`;

  let sig = '';
  Phone.toggle = function () { open = !open; el().hidden = !open; document.body.classList.toggle('phone-open', open); sig = ''; if (open) render(); else stopJob(); };
  Phone.close = function () { if (open) Phone.toggle(); };
  Phone.refresh = () => render();
  Phone.go = a => { app = a; ctx.job = null; stopJob(); if (!open) { open = true; el().hidden = false; document.body.classList.add('phone-open'); } render(); };
  Phone.onUser = function () {
    const u = U(); if (!open || !u) return;
    const s = JSON.stringify([u.cash, u.deposit, u.assets, u.loans, u.alarm, u.hideBought, u.hideOn, u.jail && u.jail.until, App.S.sms.length, App.S.sms.filter(m => !m.read).length]);
    if (s === sig) return;            // служебные обновления (seen и т.п.) экран не трогают
    sig = s;
    const b = $('#ph-bal'); if (b) b.textContent = fmt(u.cash || 0) + (u.deposit ? ' · 🏦 ' + fmt(u.deposit) : '');
    if (busy || (app === 'job' && ctx.job)) return;   // не мешаем анимациям
    const f = document.activeElement;
    if (f && el().contains(f) && /INPUT|SELECT/.test(f.tagName)) return; // не стираем набираемую сумму
    render();
  };

  const jailLeft = u => App.jailed(u) ? `<div class="muted small" style="margin-top:6px">До освобождения: ${dur(u.jail.until - serverNow())}. Друг может выкупить вас за ${fmt(L.CFG.BAIL)}.</div>` : '';
  function frame(title, body) {
    const unread = App.S.sms.filter(m => !m.read).length;
    return `<div class="ph-frame"><div class="ph-notch"></div>
      <div class="ph-status"><span>${new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</span><span id="ph-bal">${fmt(U().cash || 0)}${U().deposit ? ' · 🏦 ' + fmt(U().deposit) : ''}</span></div>
      <div class="ph-bar">${app ? '<button data-p="home">‹</button>' : ''}<b>${title}</b><button data-p="close">✕</button></div>
      ${App.jailed(U()) ? '<div class="ph-jail">🔒 Тюрьма · счёт заблокирован</div>' : ''}<div class="ph-body">${body}</div></div>`;
  }

  function render() {
    const u = U(); if (!u || !open) return;
    if (App.jailed(u) && ['bank', 'assets', 'slots', 'lottery', 'shop'].includes(app)) {
      el().innerHTML = frame(APPS.find(a => a[0] === app)[2], `<div class="p-card center jailcard"><h4>🔒 Недоступно</h4><div>Вы в тюрьме. Банковский счёт заблокирован, остались только наличные. Их можно тратить в блэкджеке и рулетке.</div>${jailLeft(u)}</div>`);
      return;
    }
    const fn = { bank, assets, slots, lottery, transfer, job, shop, sms, settings, dev: u2 => window.Dev.view(u2) }[app];
    if (!app) {
      const unread = App.S.sms.filter(m => !m.read).length;
      el().innerHTML = frame('Телефон', `<div class="ph-grid">${APPS.map(([id, ic, nm]) => `<button class="ph-app" data-app="${id}"><span class="ic">${ic}${id === 'sms' && unread ? `<i class="badge">${unread}</i>` : ''}</span>${nm}</button>`).join('')}</div>`);
    } else el().innerHTML = frame(app === 'dev' ? 'Служебное' : APPS.find(a => a[0] === app)[2], fn(u));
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
    const res = L.slotSpinLuck(myLuck()), mult = L.slotMult(res);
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
    const mult = L.lotteryDrawLuck(myLuck());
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
    const jl = App.jailed(u);
    const bail = `<div class="p-card"><h4>🔓 Выкупить друга из тюрьмы</h4>
      <label>Ник<input id="bl-nick" list="friends" placeholder="ник друга"></label>
      <button class="btn gold big" data-p="bail" ${jl ? 'disabled' : ''}>Выкупить за ${fmt(L.CFG.BAIL)}</button></div>`;
    if (jl) return `<div class="p-card center jailcard"><h4>🔒 Отправлять нельзя</h4><div>Из тюрьмы переводы отправлять нельзя. Получать деньги можно: друзья могут вам их перевести.</div>${jailLeft(u)}</div>`;
    return bail0(u) + bail;
  }
  function bail0(u) {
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
    if (App.jailed(U())) return App.toast('Из тюрьмы переводить нельзя', 'bad');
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

  async function bail() {
    if (busy || App.jailed(U())) return;
    const nick = ($('#bl-nick') || {}).value.trim(); if (!nick) return App.toast('Введите ник', 'bad');
    busy = true;
    try {
      const to = await DB.get('nicks/' + nickKey(nick));
      if (!to) throw new Error('Игрок «' + nick + '» не найден');
      if (to === App.S.uid) throw new Error('Себя выкупить нельзя');
      const jail = await DB.get('users/' + to + '/jail');
      if (!jail || jail.until <= serverNow()) throw new Error(nick + ' не в тюрьме');
      const ok = await App.addCash(-L.CFG.BAIL);
      if (!ok.ok) throw new Error('Нужно ' + fmt(L.CFG.BAIL) + ' наличными');
      const r = await DB.tx('users/' + to + '/jail', cur => cur ? null : undefined);
      if (!r.committed) { await App.addCash(L.CFG.BAIL); throw new Error(nick + ' уже на свободе'); }
      await DB.push('users/' + to + '/inbox', { type: 'bailed', fromNick: U().nick, ts: Date.now() });
      App.sms(`Вы выкупили ${nick} из тюрьмы за ${fmt(L.CFG.BAIL)}`, 'Переводы');
      App.toast(`🔓 ${nick} на свободе!`, 'good');
    } catch (e) { App.toast(e.message, 'bad'); }
    busy = false; render();
  }

  /* ---------- Подработка: 3 мини-игры, доступны всегда (деньги не важны) ---------- */
  const cdLeft = (u, id) => Math.max(0, (L.CFG.JOB_COOLDOWN[id] || 0) - (serverNow() - ((u.jobAt || {})[id] || 0)));
  const mins = ms => Math.max(1, Math.ceil(ms / 60000)) + ' мин';

  function job(u) {
    if (ctx.job) return jobGame(ctx.job);
    const res = ctx.jobResult;
    return (res ? `<div class="p-card center"><h4>${esc(res.title)}</h4><div>${esc(res.text)}</div></div>` : '')
      + (App.jailed(u) ? `<div class="p-card jailcard"><b>🔒 Вы в тюрьме.</b> ${jailLeft(u)}</div>` : '')
      + L.JOBS.filter(x => !!x.jail === App.jailed(u)).map(x => { const left = cdLeft(u, x.id); return `<div class="p-card${x.dark ? ' dark' : ''}"><div class="row"><b>${x.emoji} ${x.name}</b><span class="tag ${x.dark ? 'dk' : x.id === 'safe' ? 'red' : x.id === 'memory' ? 'gold' : ''}">${x.level}</span></div>
        <div class="muted small">${x.desc}</div>
        <div class="row gap"><span>до <b>${fmt(x.max)}</b></span><button class="btn small gold" data-p="jstart" data-id="${x.id}" ${left ? 'disabled' : ''}>${left ? 'Отдых ' + mins(left) : 'Начать'}</button></div></div>`; }).join('')
      + (App.jailed(u) ? `<div class="muted small">В тюрьме доступна только эта работа, платят совсем немного.</div>` : `<div class="muted small">Работать можно в любой момент, даже с деньгами. Чем сложнее работа, тем больше платят, но не более ${fmt(L.CFG.JOB_MAX)} за смену. «Чёрная темка» платит больше, но это риск.</div>`);
  }

  function jobGame(j) {
    if (j.type === 'dealer') return dealerView(j);
    if (j.type === 'wagon') return `<div class="p-card center"><h4>${j.kind === 'prison' ? '🧵 Тюремная швейка' : '📦 Разгрузка вагонов'}</h4>
      <div class="job-info">Осталось: <b id="job-t">${j.left}</b> с · Заработано: <b id="job-s">${fmt(wPay(j))}</b></div>
      <div class="job-grid">${Array.from({ length: 9 }, (_, i) => `<button class="jc" id="jc${i}" data-p="jhit" data-i="${i}">${j.kind === 'prison' ? '🧵' : '📦'}</button>`).join('')}</div>
      <button class="btn small ghost" data-p="jquit">Закончить смену</button></div>`;
    if (j.type === 'memory') return `<div class="p-card center"><h4>🧠 Курьер-запоминалка</h4>
      <div class="job-info">Уровень <b>${j.done + 1}</b> из 12 · заработано <b>${fmt(L.memoryPay(j.done))}</b></div>
      <div class="slot-msg">${j.phase === 'show' ? 'Запоминайте…' : j.phase === 'input' ? 'Повторите цепочку' : '✔ Верно! Следующий уровень…'}</div>
      <div class="mem-grid">${[0, 1, 2, 3].map(i => `<button class="mp mp${i}" id="mp${i}" data-p="mpad" data-i="${i}"></button>`).join('')}</div>
      <button class="btn small ghost" data-p="jquit">Забрать ${fmt(L.memoryPay(j.done))} и уйти</button></div>`;
    /* что уже известно про каждую цифру: g — стоит на месте, y — есть в коде, n — в коде нет */
    const known = {};
    j.tries.forEach(t => L.safeDigits(j.secret, t.g).forEach((c, i) => {
      const d = t.g[i], old = known[d];
      known[d] = (old === 'g' || c === 'g') ? 'g' : (old === 'y' || c === 'y') ? 'y' : 'n';
    }));
    return `<div class="p-card center"><h4>🔐 Взлом сейфа</h4>
      <div class="muted small">Код — 4 разные цифры. Попыток осталось: <b>${8 - j.tries.length}</b>. Открыли с 1-й попытки — ${fmt(L.safePay(1))}, с 8-й — ${fmt(L.safePay(8))}.</div>
      <div class="dg-legend"><span class="dg g">1</span> на своём месте <span class="dg y">2</span> есть, но не здесь <span class="dg n">3</span> в коде нет</div>
      <div class="safe-hist">${j.tries.map(t => `<div class="safe-row">${L.safeDigits(j.secret, t.g).map((c, i) => `<span class="dg ${c}">${t.g[i]}</span>`).join('')}</div>`).join('')}</div>
      <div class="dgt">${'0123456789'.split('').map(d => `<span class="dgt-d ${known[d] || ''}">${d}</span>`).join('')}</div>
      <div class="row gap"><input id="safe-in" inputmode="numeric" maxlength="4" placeholder="например 1234" autocomplete="off"><button class="btn gold small" data-p="safe-try">Проверить</button></div>
      <button class="btn small ghost" data-p="jquit">Сдаться</button></div>`;
  }

  const wPay = j => (j.kind === 'prison' ? L.prisonPay : L.wagonPay)(j.score);

  /* ЧЁРНАЯ ТЕМКА: кладмен. Камеры показываются пару секунд, потом гаснут — прячем посылку туда, где камеры не было */
  function dealerView(j) {
    const earn = L.dealerPay(j.ok);
    if (j.phase === 'caught') return `<div class="p-card center dark"><h4>🚔 Вас остановил патруль!</h4>
      <div>В кармане ${fmt(earn)}. Мент смотрит на вас…</div>
      <button class="btn gold big" data-p="d-bribe">Дать взятку ${fmt(L.bribeSum(earn))}</button>
      <div class="muted small">Возьмёт — оставите себе ${fmt(earn - L.bribeSum(earn))}. Но мент может оказаться честным (${Math.round(L.CFG.COP_HONEST * 100)}%): тогда тюрьма и деньги изымут.</div>
      <button class="btn small ghost" data-p="d-jail">Не платить и сдаться</button></div>`;
    const cell = i => {
      const cam = j.cams.includes(i), tap = j.picked === i;
      const show = j.phase === 'show' || j.phase === 'reveal';
      return `<button class="dl ${show && cam ? 'cam' : ''} ${j.phase === 'reveal' && tap ? (cam ? 'bad' : 'good') : ''}" data-p="d-pick" data-i="${i}" ${j.phase !== 'pick' ? 'disabled' : ''}>${show && cam ? '📹' : j.phase === 'reveal' && tap ? '📦' : ''}</button>`;
    };
    const msg = j.phase === 'show' ? 'Запоминайте, где камеры…' : j.phase === 'pick' ? `Прячьте посылку! <b id="job-t">${j.left}</b> с` : j.msg;
    return `<div class="p-card center dark"><h4>🕶️ Кладмен</h4>
      <div class="job-info">Посылка <b>${Math.min(j.round + 1, L.CFG.DEALER_PACKS)}</b> из ${L.CFG.DEALER_PACKS} · спрятано <b>${j.ok}</b> · в кармане <b>${fmt(earn)}</b></div>
      <div class="slot-msg">${msg}</div>
      <div class="dl-grid">${Array.from({ length: 16 }, (_, i) => cell(i)).join('')}</div>
      <button class="btn small ghost" data-p="jquit">Уйти с ${fmt(earn)}</button></div>`;
  }
  function dealerStart() { ctx.job = { type: 'dealer', round: 0, ok: 0, cams: [], phase: 'show', timers: [], msg: '' }; dealerRound(); }
  function dealerRound() {
    const j = ctx.job; if (!j) return;
    const all = Array.from({ length: 16 }, (_, i) => i);
    for (let i = all.length - 1; i > 0; i--) { const k = L.ri(i + 1); [all[i], all[k]] = [all[k], all[i]]; }
    j.cams = all.slice(0, L.dealerCams(j.round)); j.phase = 'show'; j.picked = -1; render();
    j.timers.push(setTimeout(() => {
      if (ctx.job !== j) return;
      j.phase = 'pick'; j.left = 6; render();
      clearInterval(jobTimer);
      jobTimer = setInterval(() => {
        if (ctx.job !== j || j.phase !== 'pick') return clearInterval(jobTimer);
        j.left--; const t = $('#job-t'); if (t) t.textContent = j.left;
        if (j.left <= 0) { clearInterval(jobTimer); dealerResult(-1); }
      }, 1000);
    }, 2400));
  }
  function dealerPick(i) { const j = ctx.job; if (j && j.type === 'dealer' && j.phase === 'pick') { clearInterval(jobTimer); dealerResult(i); } }
  function dealerResult(i) {
    const j = ctx.job; if (!j) return;
    const good = i >= 0 && !j.cams.includes(i);
    j.picked = i; j.phase = 'reveal'; if (good) j.ok++;
    j.msg = i < 0 ? '⏱ Не успели, посылку не спрятали' : good ? '✅ Спрятано чисто' : '📹 Камера! Посылка потеряна';
    j.round++; render();
    j.timers.push(setTimeout(() => { if (ctx.job !== j) return; if (j.round >= L.CFG.DEALER_PACKS) dealerEnd(); else dealerRound(); }, 1400));
  }
  async function dealerEnd() {
    const j = ctx.job; if (!j) return;
    stopJob();
    const earn = L.dealerPay(j.ok);
    if (!earn) { ctx.job = null; ctx.jobResult = { title: 'Пустая смена', text: 'Ни одной посылки не спрятали. Зато и мент не заметил.' }; return render(); }
    if (L.dealerCaught()) { j.phase = 'caught'; j.earn = earn; return render(); }
    ctx.job = null; await App.addCash(earn); App.toast(`Смена окончена: +${fmt(earn)}`, 'good');
    ctx.jobResult = { title: `Чисто сработали: +${fmt(earn)}`, text: 'Патруль вас не заметил.' };
    render();
  }
  async function dealerBribe() {
    const j = ctx.job; if (!j || j.phase !== 'caught' || busy) return; busy = true;
    const earn = j.earn; ctx.job = null;
    if (L.bribeTaken()) {
      const keep = earn - L.bribeSum(earn); await App.addCash(keep); App.toast(`Откупились: +${fmt(keep)}`, 'good');
      ctx.jobResult = { title: `Откупились: +${fmt(keep)}`, text: `Мент взял ${fmt(L.bribeSum(earn))} и сделал вид, что ничего не видел.` };
    } else await goJail('Мент оказался честным и взятку не взял. Деньги изъяли, вас забрали.');
    busy = false; render();
  }
  async function dealerJail() { const j = ctx.job; if (!j || j.phase !== 'caught' || busy) return; busy = true; ctx.job = null; await goJail('Вы сдались. Деньги изъяли, вас забрали.'); busy = false; render(); }
  async function goJail(text) {
    await App.mutateUser(c => { c.jail = { until: serverNow() + L.CFG.PRISON_TIME, ts: serverNow() }; });
    App.sms(`Вас арестовали. Срок: ${Math.round(L.CFG.PRISON_TIME / 60000)} мин. Выкуп друзьями: ${fmt(L.CFG.BAIL)}.`, 'Полиция');
    ctx.jobResult = { title: '🚔 Вы в тюрьме', text };
    App.modal(`<div class="event bad"><div class="event-title">🚔 ТЮРЬМА</div><p>${esc(text)} Счёт заблокирован, тратить наличные можно только в блэкджеке и рулетке.</p></div>`, { cls: 'event-modal' });
  }

  function stopJob() { clearInterval(jobTimer); jobTimer = null; if (ctx.job && ctx.job.timers) ctx.job.timers.forEach(clearTimeout); }

  async function jobStart(id) {
    const jb = L.JOBS.find(x => x.id === id);
    if (busy || !jb || !!jb.jail !== App.jailed(U())) return;
    const cd = L.CFG.JOB_COOLDOWN[id] || 0;
    if (cd) {
      const r = await App.mutateUser(c => { const at = (c.jobAt || {})[id] || 0; if (serverNow() - at < cd) return false; c.jobAt = c.jobAt || {}; c.jobAt[id] = serverNow(); });
      if (!r.ok) { render(); return App.toast('Вы ещё отдыхаете после прошлой смены', 'bad'); }
    }
    ctx.jobResult = null;
    if (id === 'wagon' || id === 'prison') wagonStart(id); else if (id === 'dealer') dealerStart(); else if (id === 'memory') memStart(); else { ctx.job = { type: 'safe', secret: L.safeCode(), tries: [], timers: [] }; render(); }
  }

  async function jobFinish(pay, title, text) {
    stopJob(); ctx.job = null;
    pay = Math.min(L.CFG.JOB_MAX, Math.max(0, Math.floor(pay)));
    if (pay) { await App.addCash(pay); App.toast(`Смена окончена: +${fmt(pay)}`, 'good'); }
    ctx.jobResult = { title: pay ? `${title}: +${fmt(pay)}` : title, text };
    if (app === 'job') render();
  }

  /* лёгкая: ящики */
  function wagonStart(kind) {
    ctx.job = { type: 'wagon', kind, left: 20, score: 0, cur: -1, timers: [] };
    render();
    const mark = () => { document.querySelectorAll('.jc').forEach(b => b.classList.remove('on')); const i = L.ri(9); ctx.job.cur = i; const b = $('#jc' + i); if (b) b.classList.add('on'); };
    mark(); let ticks = 0; clearInterval(jobTimer);
    jobTimer = setInterval(() => {
      if (!ctx.job || ctx.job.type !== 'wagon') return stopJob();
      ticks++;
      if (ticks % 4 === 0) { ctx.job.left--; const t = $('#job-t'); if (t) t.textContent = ctx.job.left; }
      if (ctx.job.left <= 0) return jobFinish(wPay(ctx.job), 'Смена окончена', `${ctx.job.kind === 'prison' ? 'Сшито' : 'Разгружено ящиков'}: ${ctx.job.score}`);
      if (ticks % 3 === 0) mark();
    }, 250);
  }
  function jobHit(i) {
    const j = ctx.job; if (!j || j.type !== 'wagon' || j.cur !== i) return;
    j.score++; j.cur = -1;
    const b = $('#jc' + i); if (b) b.classList.remove('on');
    const s = $('#job-s'); if (s) s.textContent = fmt(wPay(j));
  }

  /* средняя: цепочка цветов */
  const flash = (n, ms) => { const b = $('#mp' + n); if (!b) return; b.classList.add('on'); setTimeout(() => b.classList.remove('on'), ms); };
  function memStart() { ctx.job = { type: 'memory', seq: [L.ri(4), L.ri(4)], pos: 0, done: 0, phase: 'show', timers: [] }; memShow(); }
  function memShow() {
    const j = ctx.job; if (!j) return;
    j.phase = 'show'; j.pos = 0; render();
    j.seq.forEach((n, i) => j.timers.push(setTimeout(() => { if (ctx.job === j) flash(n, 450); }, 700 + i * 700)));
    j.timers.push(setTimeout(() => { if (ctx.job === j) { j.phase = 'input'; render(); } }, 700 + j.seq.length * 700));
  }
  function memPad(i) {
    const j = ctx.job; if (!j || j.type !== 'memory' || j.phase !== 'input') return;
    flash(i, 200);
    if (j.seq[j.pos] !== i) return jobFinish(L.memoryPay(j.done), 'Ошибка', `Ошибка на уровне ${j.done + 1}. Пройдено уровней: ${j.done}`);
    j.pos++;
    if (j.pos === j.seq.length) {
      j.done++;
      if (j.done >= 12) return jobFinish(L.memoryPay(12), 'Идеально', 'Все 12 уровней пройдены!');
      j.seq.push(L.ri(4)); j.phase = 'wait'; render();
      j.timers.push(setTimeout(() => { if (ctx.job === j) memShow(); }, 700));
    }
  }

  /* сложная: сейф */
  function safeTry() {
    const j = ctx.job; if (!j || j.type !== 'safe') return;
    const g = (($('#safe-in') || {}).value || '').trim();
    if (!/^\d{4}$/.test(g) || new Set(g).size !== 4) return App.toast('Введите 4 разные цифры', 'bad');
    const r = L.safeCheck(j.secret, g); j.tries.push({ g, ...r });
    if (r.bulls === 4) return jobFinish(L.safePay(j.tries.length), 'Сейф открыт', `Код ${j.secret} угадан с ${j.tries.length}-й попытки!`);
    if (j.tries.length >= 8) return jobFinish(0, 'Сейф не поддался', `Попытки кончились. Код был ${j.secret}`);
    render(); const i = $('#safe-in'); if (i) i.focus();
  }
  function jobQuit() {
    const j = ctx.job; if (!j) return;
    if (j.type === 'dealer') { if (j.phase === 'caught') return; stopJob(); j.round = L.CFG.DEALER_PACKS; return dealerEnd(); }
    const pay = j.type === 'wagon' ? wPay(j) : j.type === 'memory' ? L.memoryPay(j.done) : 0;
    jobFinish(pay, 'Смена закончена', j.type === 'safe' ? `Вы сдались. Код был ${j.secret}` : 'Вы ушли с работы.');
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

  /* ---------- Настройки ---------- */
  const AV_E = ['🦊', '🐼', '🦁', '🐯', '🐸', '🐙', '🦄', '🐲', '🦉', '🐧', '🐺', '🦈', '🤖', '👻', '👽', '🎩', '😎', '🤠', '🥷', '🧛', '🧙', '🃏', '💀', '🔥'];
  const AV_C = ['#e0b84c', '#d9534f', '#3fa7d6', '#59c27a', '#b36ae2', '#ee8a3a', '#e86aa6', '#9aa5b1'];
  function settings(u) {
    const av = ctx.av || u.avatar || { e: '🙂', c: '#9aa5b1' };
    const tog = (key, label, hint) => `<div class="row set-row"><div><b>${label}</b><div class="muted small">${hint}</div></div><button class="switch ${App.cfg[key] ? 'on' : ''}" data-p="set-toggle" data-k="${key}" aria-label="${label}"><i></i></button></div>`;
    return `<div class="p-card"><h4>Аватар</h4>
        <div class="center">${App.avatar(av, 56)}</div>
        <div class="av-grid ph-av">${AV_E.map(e => `<button data-p="av-e" data-v="${e}" class="${av.e === e ? 'act' : ''}">${e}</button>`).join('')}</div>
        <div class="av-colors">${AV_C.map(c => `<button data-p="av-c" data-v="${c}" style="background:${c}" class="${av.c === c ? 'act' : ''}"></button>`).join('')}</div>
        <button class="btn small gold" data-p="av-save" style="margin-top:8px">Сохранить аватар</button></div>
      <div class="p-card"><h4>Интерфейс</h4>
        ${tog('anim', 'Анимация карт', 'Карты «вылетают» при раздаче')}
        ${tog('toasts', 'Всплывающие подсказки', 'Короткие уведомления сверху (ошибки показываются всегда)')}
        ${u.hideBought ? `<div class="row set-row"><div><b>Инкогнито</b><div class="muted small">Прятать баланс и ставки от других</div></div><button class="switch ${u.hideOn ? 'on' : ''}" data-p="hide-toggle" aria-label="Инкогнито"><i></i></button></div>` : ''}</div>
      <div class="p-card"><h4>Об игре</h4><div class="muted small">Туз-Банк · онлайн-блэкджек с друзьями</div>
        <div class="muted small ver" data-p="ver">Версия 1.6.0</div></div>`;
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
      case 'jstart': return jobStart(d.id);
      case 'bail': return bail();
      case 'd-pick': return dealerPick(+d.i);
      case 'd-bribe': return dealerBribe();
      case 'd-jail': return dealerJail();
      case 'jhit': return jobHit(+d.i);
      case 'mpad': return memPad(+d.i);
      case 'safe-try': return safeTry();
      case 'jquit': return jobQuit();
      case 'buy-alarm': { const r = await App.mutateUser(c => { if (c.alarm || (c.cash || 0) < L.CFG.ALARM_PRICE) return false; c.cash -= L.CFG.ALARM_PRICE; c.alarm = true; }); r.ok ? App.toast('Сигнализация установлена', 'good') : fail('Не хватает наличных'); return render(); }
      case 'buy-hide': { const r = await App.mutateUser(c => { if (c.hideBought || (c.cash || 0) < L.CFG.HIDE_PRICE) return false; c.cash -= L.CFG.HIDE_PRICE; c.hideBought = true; c.hideOn = true; }); r.ok ? App.toast('Режим «Инкогнито» куплен и включён!', 'good') : fail('Нужно ' + fmt(L.CFG.HIDE_PRICE) + ' наличными'); return render(); }
      case 'hide-toggle': await App.mutateUser(c => { c.hideOn = !c.hideOn; }); return render();
      case 'av-e': ctx.av = { ...(ctx.av || u.avatar), e: d.v }; return render();
      case 'av-c': ctx.av = { ...(ctx.av || u.avatar), c: d.v }; return render();
      case 'av-save': { const av = ctx.av || u.avatar; await App.mutateUser(c => { c.avatar = av; }); ctx.av = null; App.toast('Аватар сохранён', 'good'); return render(); }
      case 'set-toggle': App.cfg[d.k] = !App.cfg[d.k]; App.saveCfg(); return render();
      case 'ver': if (window.Dev) Dev.tap(); return;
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
    if (p.startsWith('dev-')) return window.Dev && Dev.action(p, b.dataset);
    doAction(p, b.dataset);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'safe-in') safeTry(); });
  ph_change();
  function ph_change() { document.addEventListener('change', e => { if (e.target.id === 'pledge-asset') doAction('pick-pledge', {}); }); }

  /* друзья из текущей комнаты — подсказки для переводов */
  async function fillFriends() {
    try {
      ctx.friends = Array.from(document.querySelectorAll('.seat .nm')).map(n => n.firstChild.textContent.trim()).filter(n => n && n !== U().nick);
    } catch (e) { ctx.friends = []; }
  }
})();
