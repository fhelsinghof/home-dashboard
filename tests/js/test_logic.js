const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../../site/logic.js');

function hrs(n, start) { var out = []; for (var i = 0; i < n; i++) out.push({ t: '2026-12-11T' + String(start + i).padStart(2, '0') + ':00', price: i, forecast: null }); return out; }

test('trailingGapStart is the index after the last price', () => {
  assert.strictEqual(L.trailingGapStart([1, null, 2, null, null]), 3);
  assert.strictEqual(L.trailingGapStart([1, 2]), 2);
  assert.strictEqual(L.trailingGapStart([null, null]), 0);
  assert.strictEqual(L.trailingGapStart([]), 0);
});
test('hourKey uses local wall clock', () => {
  assert.strictEqual(L.hourKey(new Date(2026, 11, 11, 11, 43)), '2026-12-11T11:00');
  assert.strictEqual(L.hourKey(new Date(2027, 0, 5, 3, 0)), '2027-01-05T03:00');
});
test('visibleHours starts at now and is empty when now is missing', () => {
  var h = hrs(10, 8);
  assert.deepStrictEqual(L.visibleHours(h, '2026-12-11T11:00', 4).map(x => x.t), ['2026-12-11T11:00', '2026-12-11T12:00', '2026-12-11T13:00', '2026-12-11T14:00']);
  assert.strictEqual(L.visibleHours(h, '2026-12-11T16:00', 36).length, 2);
  assert.deepStrictEqual(L.visibleHours(h, '2026-12-14T11:00', 36), []);
  assert.deepStrictEqual(L.visibleHours([], '2026-12-11T11:00', 36), []);
});
test('mergePrices prefers official and flags forecast', () => {
  var m = L.mergePrices([{ price: 2, forecast: null }, { price: null, forecast: 3 }, { price: null, forecast: null }]);
  assert.deepStrictEqual(m.prices, [2, 3, null]);
  assert.deepStrictEqual(m.isForecast, [false, true, false]);
});
test('levels split into thirds and ignore nulls', () => {
  var lv = L.levels([3, null, 1, 2, 6, 5, 4]);
  assert.strictEqual(L.levelOf(1, lv), 'good');
  assert.strictEqual(L.levelOf(2, lv), 'good');
  assert.strictEqual(L.levelOf(4, lv), 'warn');
  assert.strictEqual(L.levelOf(6, lv), 'crit');
});
test('bestWindow finds the cheapest run and skips gaps', () => {
  assert.deepStrictEqual(L.bestWindow([5, 4, 1, 1, 9], 2), { start: 2, len: 2, sum: 2 });
  assert.deepStrictEqual(L.bestWindow([1, null, 1, 3, 3], 2), { start: 2, len: 2, sum: 4 });
  assert.strictEqual(L.bestWindow([1, 2, null], 3), null);
  assert.strictEqual(L.bestWindow([], 4), null);
});
test('bestWindow handles negative prices and takes the earliest on ties', () => {
  assert.deepStrictEqual(L.bestWindow([2, -1, -0.5, 2], 2), { start: 1, len: 2, sum: -1.5 });
  assert.strictEqual(L.bestWindow([1, 1, 1, 1], 2).start, 0);
});
test('staleness', () => {
  var now = Date.parse('2026-12-11T13:00:00Z');
  assert.strictEqual(L.ageMinutes('2026-12-11T10:43:00Z', now), 137);
  assert.strictEqual(L.isStale('2026-12-11T10:43:00Z', now), false);
  assert.strictEqual(L.isStale('2026-12-11T09:59:00Z', now), true);
  assert.strictEqual(L.isStale('nonsense', now), true);
});
test('Danish number formats', () => {
  assert.strictEqual(L.fmtKr(1.972), '1,97');
  assert.strictEqual(L.fmtKr(-0.41), '−0,41');
  assert.strictEqual(L.fmtDeg(-0.6), '−1°');
  assert.strictEqual(L.fmtDeg(0.4), '0°');
  assert.strictEqual(L.fmtDeg(-0.4), '0°');
});
test('wind arrow points the way the wind blows', () => {
  assert.strictEqual(L.arrowRotation(270), 90);   // from the west -> points right
  assert.strictEqual(L.arrowRotation(180), 0);    // from the south -> points up
  assert.strictEqual(L.arrowRotation(0), 180);
});
test('axisMax', () => {
  assert.strictEqual(L.axisMax([1.83, 2.68]), 3);
  assert.strictEqual(L.axisMax([0.2, 0.4]), 1);
  assert.strictEqual(L.axisMax([-0.4, 3.17]), 3.5);
});
test('site scripts stay ES5', () => {
  var dir = path.join(__dirname, '..', '..', 'site');
  fs.readdirSync(dir).filter(f => f.endsWith('.js')).forEach(f => {
    var src = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\]|\\.)*'/g, "''");
    assert.ok(!/=>|`|\b(let|const|class|async|await)\b/.test(src), f + ' uses syntax newer than ES5');
  });
});
