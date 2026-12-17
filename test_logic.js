const L = require('../js/logic.js');
const assert = require('assert');
const c = (...a) => a;

// handValue
assert.strictEqual(L.handValue(['AS', 'KH']).total, 21);
assert.strictEqual(L.handValue(['AS', 'AH', '9D']).total, 21);
assert.strictEqual(L.handValue(['AS', 'AH', 'KD', '5C']).total, 17);
assert.strictEqual(L.handValue(['10S', '9H', '5D']).total, 24);
assert(L.isBJ(['AS', 'QH']) && !L.isBJ(['7S', '7H', '7D']));
// settle
assert.deepStrictEqual(L.settle({ cards: ['AS', 'KH'] }, ['10S', '9H']), { res: 'bj', mult: 2.5 });
assert.deepStrictEqual(L.settle({ cards: ['AS', 'KH'] }, ['AD', 'KD']), { res: 'push', mult: 1 });
assert.deepStrictEqual(L.settle({ cards: ['10S', '9H'] }, ['10D', '8D']), { res: 'win', mult: 2 });
assert.deepStrictEqual(L.settle({ cards: ['10S', '8H'] }, ['10D', '8D']), { res: 'push', mult: 1 });
assert.deepStrictEqual(L.settle({ cards: ['10S', '7H'] }, ['10D', '8D']), { res: 'lose', mult: 0 });
assert.deepStrictEqual(L.settle({ cards: ['10S', '7H'] }, ['10D', '6D', '9C']), { res: 'win', mult: 2 });
assert.deepStrictEqual(L.settle({ cards: ['10S', '7H', '9C'] }, ['10D', '6D', '9C']), { res: 'lose', mult: 0 });
assert.deepStrictEqual(L.settle({ cards: ['7S', '7H', '7C'] }, ['AD', 'KD']), { res: 'lose', mult: 0 });
// shoe
const shoe = L.newShoe(4);
assert.strictEqual(shoe.length, 208);
// roulette
assert.strictEqual(L.rouletteMult({ t: 'n', v: 17 }, 17), 36);
assert.strictEqual(L.rouletteMult({ t: 'red' }, 0), 0);
assert.strictEqual(L.rouletteMult({ t: 'red' }, 1), 2);
assert.strictEqual(L.rouletteMult({ t: 'c3' }, 36), 3);
assert.strictEqual(L.rouletteMult({ t: 'd2' }, 13), 3);
assert.strictEqual(L.rouletteMult({ t: 'high' }, 36), 2);
// RTP roulette exact: every bet type should be 36/37
const types = [['red'], ['black'], ['even'], ['odd'], ['low'], ['high'], ['d1'], ['d2'], ['d3'], ['c1'], ['c2'], ['c3']];
for (const [t] of types) { let s = 0; for (let n = 0; n < 37; n++) s += L.rouletteMult({ t }, n); assert(Math.abs(s / 37 - 36 / 37) < 1e-9, t); }
{ let s = 0; for (let n = 0; n < 37; n++) s += L.rouletteMult({ t: 'n', v: 5 }, n); assert(Math.abs(s / 37 - 36 / 37) < 1e-9); }
console.log('slots RTP', L.slotRTP().toFixed(4));
console.log('lottery RTP', L.lotteryRTP().toFixed(4), 'sum p', L.LOTTERY.reduce((s, t) => s + t.p, 0));
// bank
const now = 1e12;
const loan = { kind: 'plain', principal: 1000, rate: 0.08, taken: now, due: now + L.DAY };
assert.strictEqual(L.loanOwed(loan, now), 1000);
assert.strictEqual(L.loanOwed(loan, now + L.DAY), 1080);
assert.strictEqual(L.loanOwed(loan, now + 2 * L.DAY), Math.ceil(1000 * (1 + 0.16) + 1000 * 0.02));
assert(!L.loanSeized(loan, now + 3 * L.DAY) && L.loanSeized(loan, now + 4 * L.DAY + 1));
const u = { cash: 1000, deposit: 0, assets: { dorm: 1, lada: 1 }, loans: {} };
console.log('start net', L.netWorth(u, now), 'limit', L.creditLimit(u, now));
// event distribution
const ev = { robbery: 0, inh: 0, none: 0 };
for (let i = 0; i < 20000; i++) { const e = L.rollEvent(u); if (!e) ev.none++; else if (e.type === 'robbery') ev.robbery++; else ev.inh++; }
console.log('events', ev);
// simulated blackjack house edge with basic dealer-copy strategy
let bank = 0, N = 200000;
for (let i = 0; i < N; i++) {
  const sh = L.newShoe(1); const p = [sh.pop(), sh.pop()], d = [sh.pop(), sh.pop()];
  while (L.handValue(p).total < 17) p.push(sh.pop());
  while (L.dealerShouldHit(d)) d.push(sh.pop());
  bank += L.settle({ cards: p }, d).mult - 1;
}
console.log('mimic-dealer player EV per bet', (bank / N).toFixed(4));
console.log('OK');
