// Weekly standings: pure date and scoring logic shared by the in-app weekly leaderboard and the
// Monday "MapTap God" cron. A week runs Monday–Sunday in UTC, the same clock as the daily puzzle.
import { shiftDate } from './game.js';

const weekday = (dateKey) => { // 0 = Monday … 6 = Sunday
  const [y, m, d] = dateKey.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
};
const span = (start) => { const days = []; for (let i = 0; i < 7; i++) days.push(shiftDate(start, -i)); return { start, end: days[6], days }; };

/** The Monday–Sunday week containing `today`. */
export function weekOf(today) { return span(shiftDate(today, weekday(today))); }

/** The most recent week that has fully ended (the one before `weekOf(today)`). */
export function lastFullWeek(today) { return span(shiftDate(today, weekday(today) + 7)); }

/**
 * Ranks players over a set of days. `dayRecords` is one store record per day
 * ({ [userId]: { username, avatar, total, finished } }). Only finished days count, so a
 * half-played puzzle can't be banked. Highest total first; ties go to whoever played more days.
 */
export function weeklyStandings(dayRecords) {
  const totals = new Map();
  for (const day of dayRecords) {
    for (const [userId, p] of Object.entries(day || {})) {
      if (!p.finished) continue;
      const row = totals.get(userId) || { userId, username: p.username, avatar: p.avatar ?? null, total: 0, days: 0 };
      row.total += p.total;
      row.days += 1;
      row.username = p.username; // latest name and avatar win
      row.avatar = p.avatar ?? row.avatar;
      totals.set(userId, row);
    }
  }
  return [...totals.values()].sort((a, b) => b.total - a.total || b.days - a.days);
}

const MEDALS = ['🥇', '🥈', '🥉'];
const shortDate = (key) => new Date(key + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const plain = (name) => String(name).replace(/[\\*_~`|>@#]/g, '\\$&'); // usernames must not format or mention

/** The `/maptap weekly` chat message: top 10 of `board` (from weeklyStandings) for `week`. */
export function formatWeeklyBoard(week, board, daysSoFar) {
  const head = `🏆 **MapTap this week** (${shortDate(week.start)} – ${shortDate(week.end)}, day ${daysSoFar} of 7)`;
  if (!board.length) return `${head}\nNobody has finished a puzzle this week yet. Play with \`/maptap\`.`;
  const rows = board.slice(0, 10).map((p, i) =>
    `${MEDALS[i] || `${i + 1}.`} ${plain(p.username)} — **${p.total.toLocaleString('en-US')}** (${p.days} day${p.days === 1 ? '' : 's'})`);
  const more = board.length > 10 ? [`…and ${board.length - 10} more`] : [];
  return [head, ...rows, ...more].join('\n');
}
