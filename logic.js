/* Чистая игровая логика «Туз-Банк». Работает и в браузере (window.L), и в Node (для тестов). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.L = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const L = {};

  /* ---------- случайность ---------- */
  function rnd() {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return a[0] / 4294967296;
  }
  function ri(n) { return Math.floor(rnd() * n); }
  function pickWeighted(items, wKey) {
    const total = items.reduce((s, i) => s + i[wKey], 0);
    let r = rnd() * total;
    for (const it of items) { r -= it[wKey]; if (r < 0) return it; }
    return items[items.length - 1];
  }
  L.rnd = rnd; L.ri = ri;

  /* ---------- экономика (стартовый баланс 1000) ---------- */
  L.CFG = {
    START_CASH: 1000,
    MIN_BET: 10,
    HIDE_PRICE: 100000,
    ALARM_PRICE: 500,
    TICKET_PRICE: 50,
    CHIPS: [10, 50, 100, 500, 1000],
    BET_TIME: 15000,
    ROULETTE_BET_TIME: 20000,
    COUNTDOWN: 3000,
    PLAY_TIMEOUT: 45000,
    EVENT_EVERY: 30 * 60 * 1000,   // раз в 30 минут онлайна
    EVENT_CHANCE: 0.35,
    JOB_MAX: 5000,                 // потолок заработка за одну смену
    JOB_COOLDOWN: { wagon: 0, memory: 3 * 60000, safe: 10 * 60000, dealer: 30 * 60000, prison: 60000 },  // отдых между сменами, мс
    DEALER_PACKS: 5, DEALER_PER: 20000,   // «чёрная темка»: 5 посылок по $20 000 = до $100 000
    COP_CATCH: 0.5,                       // шанс, что остановит патруль
    COP_HONEST: 0.3,                      // шанс, что мент честный и взятку не возьмёт
    BRIBE_PCT: 0.6,                       // взятка — 60% заработка
    PRISON_TIME: 30 * 60000,              // срок (мс)
    BAIL: 50000                           // выкуп друга из тюрьмы
  };

  /* ---------- карты ---------- */
  L.RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  L.SUITS = ['S', 'H', 'D', 'C'];
  L.newShoe = function (decks) {
    decks = decks || 4;
    const cards = [];
    for (let d = 0; d < decks; d++)
      for (const s of L.SUITS) for (const r of L.RANKS) cards.push(r + s);
    for (let i = cards.length - 1; i > 0; i--) {
      const j = ri(i + 1);
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  };
  L.rank = c => c.slice(0, -1);
  L.suit = c => c.slice(-1);
  L.cardValue = r => r === 'A' ? 11 : (r === 'J' || r === 'Q' || r === 'K') ? 10 : parseInt(r, 10);
  L.handValue = function (cards) {
    let t = 0, aces = 0;
    for (const c of cards || []) {
      const r = L.rank(c);
      if (r === 'A') aces++;
      t += L.cardValue(r);
    }
    while (t > 21 && aces) { t -= 10; aces--; }
    return { total: t, soft: aces > 0 };
  };
  L.isBJ = cards => !!cards && cards.length === 2 && L.handValue(cards).total === 21;
  L.dealerShouldHit = cards => L.handValue(cards).total < 17;

  /* Итог раунда для одной руки. mult — сколько вернуть от ставки (включая саму ставку). */
  L.settle = function (hand, dealerCards) {
    const pt = L.handValue(hand.cards).total;
    if (pt > 21) return { res: 'lose', mult: 0 };
    const pBJ = L.isBJ(hand.cards), dBJ = L.isBJ(dealerCards);
    if (pBJ && dBJ) return { res: 'push', mult: 1 };
    if (pBJ) return { res: 'bj', mult: 2.5 };
    if (dBJ) return { res: 'lose', mult: 0 };
    const dt = L.handValue(dealerCards).total;
    if (dt > 21 || pt > dt) return { res: 'win', mult: 2 };
    if (pt === dt) return { res: 'push', mult: 1 };
    return { res: 'lose', mult: 0 };
  };

  /* ---------- слоты ---------- */
  L.SLOT_SYMS = [
    { s: '🍒', w: 30, p3: 3 },
    { s: '🍋', w: 25, p3: 5 },
    { s: '🔔', w: 18, p3: 10 },
    { s: '⭐', w: 12, p3: 20 },
    { s: '💎', w: 7, p3: 50 },
    { s: '7️⃣', w: 4, p3: 120 }
  ];
  L.SLOT_BETS = [10, 50, 100, 500];
  L.slotSpin = () => [0, 1, 2].map(() => pickWeighted(L.SLOT_SYMS, 'w').s);
  L.slotMult = function (reels) {
    if (reels[0] === reels[1] && reels[1] === reels[2])
      return L.SLOT_SYMS.find(x => x.s === reels[0]).p3;
    const cherries = reels.filter(x => x === '🍒').length;
    if (cherries === 2) return 1.5;
    if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) return 0.5;
    if (cherries === 1) return 0.5;
    return 0;
  };
  L.slotRTP = function () {
    const tot = L.SLOT_SYMS.reduce((s, x) => s + x.w, 0);
    let ev = 0;
    for (const a of L.SLOT_SYMS) for (const b of L.SLOT_SYMS) for (const c of L.SLOT_SYMS)
      ev += (a.w * b.w * c.w) / (tot ** 3) * L.slotMult([a.s, b.s, c.s]);
    return ev;
  };

  /* ---------- лотерея (билет покупается, стирается сразу) ---------- */
  L.LOTTERY = [
    { mult: 0, p: 0.762 }, { mult: 1, p: 0.12 }, { mult: 2, p: 0.07 },
    { mult: 5, p: 0.03 }, { mult: 20, p: 0.0165 }, { mult: 100, p: 0.0015 }
  ];
  L.lotteryDraw = () => pickWeighted(L.LOTTERY, 'p').mult;
  L.lotteryRTP = () => L.LOTTERY.reduce((s, t) => s + t.mult * t.p, 0);

  /* ---------- рулетка ---------- */
  L.REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  L.rouletteSpin = () => ri(37);
  L.rouletteColor = n => n === 0 ? 'green' : L.REDS.has(n) ? 'red' : 'black';
  /* Выплаты: красное/чёрное/чёт/нечёт/1–18/19–36 ×2; ряды и дюжины ×3; число ×5; ноль ×10 (на ноле внешние ставки проигрывают) */
  /* ставка: {t:'n'|'red'|'black'|'even'|'odd'|'low'|'high'|'d1'..'d3'|'c1'..'c3', v:число, a:сумма} */
  /* Коэффициенты (сколько возвращается от ставки, считая саму ставку):
     красное/чёрное, чёт/нечёт, 1–18, 19–36 — ×2; 12-ки и ряды — ×3; отдельное число — ×5; ZERO — ×10.
     Выпал 0 — все внешние ставки (цвет, чёт/нечёт, 1–18, 19–36, 12-ки, ряды) проигрывают. */
  L.ROULETTE_PAY = { outside2: 2, group3: 3, number: 5, zero: 10 };
  L.rouletteMult = function (bet, n) {
    const P = L.ROULETTE_PAY;
    switch (bet.t) {
      case 'n': return n === bet.v ? (bet.v === 0 ? P.zero : P.number) : 0;
      case 'red': return n && L.REDS.has(n) ? P.outside2 : 0;
      case 'black': return n && !L.REDS.has(n) ? P.outside2 : 0;
      case 'even': return n && n % 2 === 0 ? P.outside2 : 0;
      case 'odd': return n && n % 2 === 1 ? P.outside2 : 0;
      case 'low': return n >= 1 && n <= 18 ? P.outside2 : 0;
      case 'high': return n >= 19 ? P.outside2 : 0;
      case 'd1': return n >= 1 && n <= 12 ? P.group3 : 0;
      case 'd2': return n >= 13 && n <= 24 ? P.group3 : 0;
      case 'd3': return n >= 25 ? P.group3 : 0;
      case 'c1': return n && n % 3 === 1 ? P.group3 : 0;
      case 'c2': return n && n % 3 === 2 ? P.group3 : 0;
      case 'c3': return n && n % 3 === 0 ? P.group3 : 0;
    }
    return 0;
  };
  L.roulettePayout = (list, n) => (list || []).reduce((s, b) => s + b.a * L.rouletteMult(b, n), 0);

  /* ---------- каталог имущества ---------- */
  L.CATALOG = [
    { id: 'dorm', kind: 'home', name: 'Комната в общаге', emoji: '🛏️', value: 2000, start: true },
    { id: 'lada', kind: 'car', name: 'Старая «Ласточка»', emoji: '🚗', value: 1200, start: true },
    { id: 'hatch', kind: 'car', name: 'Городской хэтчбек', emoji: '🚙', value: 6000 },
    { id: 'studio', kind: 'home', name: 'Студия в центре', emoji: '🏢', value: 12000 },
    { id: 'sedan', kind: 'car', name: 'Седан бизнес-класса', emoji: '🚘', value: 25000 },
    { id: 'flat', kind: 'home', name: '2-комнатная квартира', emoji: '🏠', value: 45000 },
    { id: 'sport', kind: 'car', name: 'Спорткар', emoji: '🏎️', value: 120000 },
    { id: 'house', kind: 'home', name: 'Загородный дом', emoji: '🏡', value: 150000 },
    { id: 'penthouse', kind: 'home', name: 'Пентхаус', emoji: '🌆', value: 500000 },
    { id: 'hyper', kind: 'car', name: 'Гиперкар', emoji: '🚀', value: 400000 }
  ];
  L.asset = id => L.CATALOG.find(a => a.id === id);

  /* ---------- Туз-Банк ---------- */
  const DAY = 86400000;
  L.DAY = DAY;
  L.BANK = {
    name: 'Туз-Банк', plainRate: 0.08, pledgeRate: 0.03, overdueRate: 0.02,
    pledgeLTV: 0.6, sellRate: 0.8, seizeAfterDays: 3, termMs: DAY, minLimit: 500
  };
  /* займ: {kind:'plain'|'pledge', principal, rate, taken, due, asset?} */
  L.loanOwed = function (loan, now) {
    const days = Math.max(0, (now - loan.taken) / DAY);
    let owed = loan.principal * (1 + loan.rate * days);
    if (now > loan.due) owed += loan.principal * L.BANK.overdueRate * ((now - loan.due) / DAY);
    return Math.ceil(owed);
  };
  L.loanSeized = (loan, now) => now > loan.due + L.BANK.seizeAfterDays * DAY;
  L.assetsValue = assets => Object.keys(assets || {}).reduce((s, id) => s + (L.asset(id) ? L.asset(id).value : 0), 0);
  L.netWorth = function (u, now) {
    const debt = Object.values(u.loans || {}).reduce((s, l) => s + L.loanOwed(l, now), 0);
    return (u.cash || 0) + (u.deposit || 0) + L.assetsValue(u.assets) - debt;
  };
  L.creditLimit = function (u, now) {
    const lim = Math.floor(Math.max(0, L.netWorth(u, now)) * 0.3 / 10) * 10;
    return Math.max(L.BANK.minLimit, lim);
  };
  L.plainDebtBase = u => Object.values(u.loans || {}).filter(l => l.kind === 'plain').reduce((s, l) => s + l.principal, 0);

  /* ---------- случайные события ---------- */
  L.rollEvent = function (u) {
    if (rnd() > L.CFG.EVENT_CHANCE) return null;
    if (rnd() < 0.5) {
      return { type: 'robbery', pct: 0.1 + rnd() * 0.2 };
    }
    const owned = u.assets || {};
    const cheap = L.CATALOG.filter(a => a.value <= 15000 && !owned[a.id]);
    if (cheap.length && rnd() < 0.3) return { type: 'inherit', asset: cheap[ri(cheap.length)].id };
    return { type: 'inherit', cash: Math.max(50, Math.round((200 + rnd() * 1800) / 50) * 50) };
  };

  /* ---------- подработка: 3 мини-игры (доступны всегда, не зависят от денег) ---------- */
  L.JOBS = [
    { id: 'wagon', emoji: '📦', name: 'Разгрузка вагонов', level: 'Лёгкая', max: 150,
      desc: '20 секунд жмите на подсвеченные ящики. $5 за каждый.' },
    { id: 'memory', emoji: '🧠', name: 'Курьер-запоминалка', level: 'Средняя', max: 1500,
      desc: 'Запомните и повторите цепочку цветов. 12 уровней, $125 за каждый пройденный.' },
    { id: 'safe', emoji: '🔐', name: 'Взлом сейфа', level: 'Сложная', max: 5000,
      desc: 'Угадайте код из 4 разных цифр за 8 попыток. Чем быстрее, тем больше платят.' },
    { id: 'dealer', emoji: '🕶️', name: 'Кладмен', level: 'Чёрная темка', max: 100000, dark: true,
      desc: 'Ночью спрячьте 5 посылок там, где нет камер. $20 000 за каждую. Но на выходе вас может ждать патруль (50%).' },
    { id: 'prison', emoji: '🧵', name: 'Тюремная швейка', level: 'Зона', max: 40, jail: true,
      desc: '20 секунд жмите на подсвеченные катушки. $2 за каждую.' }
  ];
  L.prisonPay = hits => Math.min(40, Math.max(0, Math.floor(hits * 2)));
  L.dealerPay = n => Math.min(L.CFG.DEALER_PACKS, Math.max(0, n)) * L.CFG.DEALER_PER;
  L.dealerCams = round => 5 + round;                  // камер на поле 4×4: 5,6,7,8,9
  L.dealerCaught = () => rnd() < L.CFG.COP_CATCH;
  L.bribeTaken = () => rnd() >= L.CFG.COP_HONEST;
  L.bribeSum = earn => Math.round(earn * L.CFG.BRIBE_PCT);
  const capJob = v => Math.min(L.CFG.JOB_MAX, Math.max(0, Math.floor(v)));
  L.wagonPay = hits => Math.min(150, capJob(hits * 5));
  L.memoryPay = levels => Math.min(1500, capJob(levels * 125));
  L.safeCode = function () {
    const d = '0123456789'.split('');
    for (let i = d.length - 1; i > 0; i--) { const j = ri(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
    return d.slice(0, 4).join('');
  };
  L.safeCheck = function (secret, guess) {
    let bulls = 0, cows = 0;
    for (let i = 0; i < 4; i++) { if (guess[i] === secret[i]) bulls++; else if (secret.includes(guess[i])) cows++; }
    return { bulls, cows };
  };
  /* по каждой позиции: 'g' — цифра на своём месте, 'y' — есть в коде, но не здесь, 'n' — в коде нет */
  L.safeDigits = (secret, guess) => guess.split('').map((d, i) => d === secret[i] ? 'g' : secret.includes(d) ? 'y' : 'n');
  /* открыл с N-й попытки из 8: 1-я = $5000, 8-я = $650 */
  L.safePay = attempt => capJob(Math.round(5000 * (9 - attempt) / 8 / 50) * 50);

  /* ---------- «удача» (режим разработчика) ----------
     luck от -1 до +1: плюс — игроку везёт чаще, минус — реже. 0 — честная игра. */
  L.effLuck = (personal, pub) => Math.max(-100, Math.min(100, (+personal || 0) + (+pub || 0))) / 100;
  /* выбрать лучший (luck>0) или худший (luck<0) из кандидатов с вероятностью |luck|, иначе — первый (случайный) */
  function luckChoose(cands, score, luck) {
    if (!luck || rnd() >= Math.abs(luck)) return cands[0];
    let best = [cands[0]], bs = score(cands[0]);
    for (let i = 1; i < cands.length; i++) {
      const sc = score(cands[i]) * Math.sign(luck), cmp = bs * Math.sign(luck);
      if (sc > cmp) { best = [cands[i]]; bs = score(cands[i]); } else if (sc === cmp) best.push(cands[i]);
    }
    return best[ri(best.length)];
  }
  L.slotSpinLuck = luck => luckChoose(Array.from({ length: 8 }, () => L.slotSpin()), L.slotMult, luck);
  L.lotteryDrawLuck = luck => luckChoose(Array.from({ length: 5 }, () => L.lotteryDraw()), m => m, luck);
  /* взять карту из колоды для руки cards: luck>0 — выгодную держателю руки, luck<0 — невыгодную */
  L.drawCardLuck = function (deck, cards, luck) {
    if (!luck || rnd() >= Math.abs(luck)) return deck.pop();
    const n = Math.min(6, deck.length), idx = [];
    for (let i = 0; i < n; i++) idx.push(deck.length - 1 - i);
    const score = i => { const t = L.handValue((cards || []).concat(deck[i])).total; return t > 21 ? -1 : t; };
    let bi = idx[0];
    for (const i of idx) if (score(i) * Math.sign(luck) > score(bi) * Math.sign(luck)) bi = i;
    return deck.splice(bi, 1)[0];
  };
  /* рулетка: bettors = [{luck, list:[{t,v,a}], bet}] — с вероятностью среднего |luck| выбираем исход в пользу/против игроков */
  L.rouletteSpinLuck = function (bettors) {
    const act = (bettors || []).filter(b => b.luck);
    if (!act.length) return L.rouletteSpin();
    const q = act.reduce((x, b) => x + Math.abs(b.luck), 0) / act.length;
    if (rnd() >= q) return L.rouletteSpin();
    let bestN = [], bs = -Infinity;
    for (let n = 0; n < 37; n++) {
      const sc = act.reduce((x, b) => x + b.luck * (L.roulettePayout(b.list, n) - b.bet), 0);
      if (sc > bs + 1e-9) { bs = sc; bestN = [n]; } else if (Math.abs(sc - bs) <= 1e-9) bestN.push(n);
    }
    return bestN[ri(bestN.length)];
  };

  return L;
});
