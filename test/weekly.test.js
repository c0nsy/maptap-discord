import test from 'node:test';
import assert from 'node:assert/strict';
import { weekOf, lastFullWeek, weeklyStandings } from '../server/weekly.js';

test('weekOf: Monday to Sunday around any weekday', () => {
  const week = { start: '2026-12-14', end: '2026-12-20' };
  for (const day of ['2026-12-14', '2026-12-16', '2026-12-18', '2026-12-20']) {
    const w = weekOf(day);
    assert.deepEqual({ start: w.start, end: w.end }, week, day);
  }
  assert.deepEqual(weekOf('2026-12-18').days, ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
});

test('weekOf: crosses month and year boundaries', () => {
  assert.deepEqual([weekOf('2027-01-01').start, weekOf('2027-01-01').end], ['2026-12-28', '2027-01-03']);
});

test('lastFullWeek: the week before the current one, from any weekday', () => {
  for (const day of ['2026-12-14', '2026-12-17', '2026-12-20']) {
    const w = lastFullWeek(day);
    assert.deepEqual([w.start, w.end, w.days.length], ['2026-12-07', '2026-12-13', 7], day);
  }
});

test('weeklyStandings: sums finished days only and ranks by total', () => {
  const p = (username, total, finished = true) => ({ username, avatar: null, total, finished });
  const board = weeklyStandings([
    { a: p('Ann', 500), b: p('Bob', 900) },
    { a: p('Ann', 600), b: p('Bob', 950, false) }, // Bob's unfinished day is ignored
    {},
    undefined,
  ]);
  assert.deepEqual(board.map((r) => [r.userId, r.total, r.days]), [['a', 1100, 2], ['b', 900, 1]]);
});

test('weeklyStandings: equal totals go to the player with more days', () => {
  const p = (total) => ({ username: 'x', total, finished: true });
  const board = weeklyStandings([{ a: p(600), b: p(300) }, { b: p(300) }]);
  assert.deepEqual(board.map((r) => r.userId), ['b', 'a']);
});

test('weeklyStandings: keeps the latest username and avatar', () => {
  const board = weeklyStandings([
    { a: { username: 'Old', avatar: 'old.png', total: 1, finished: true } },
    { a: { username: 'New', avatar: 'new.png', total: 1, finished: true } },
  ]);
  assert.deepEqual([board[0].username, board[0].avatar], ['New', 'new.png']);
});

test('weeklyStandings: nobody played', () => {
  assert.deepEqual(weeklyStandings([{}, {}]), []);
});
