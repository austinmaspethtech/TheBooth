// Serves the trimmed PIT at JAX fixture in ESPN's JSON shape, for offline testing.
// ESPN_BASE=http://localhost:4001 npm start
import http from 'node:http';
import { readFileSync } from 'node:fs';
const fx = JSON.parse(readFileSync(new URL('./pit-jax-sample.json', import.meta.url)));
const ids = { JAX: '30', PIT: '23' };
const LIVE_UNTIL = Number(process.env.MOCK_LIVE_UNTIL || 0); // >0: pretend the game is live, revealing plays over time
const started = Date.now();
const team = (t, ha, score) => ({ id: ids[t.abbr], homeAway: ha, score: String(score), record: [{ summary: t.record }],
  team: { abbreviation: t.abbr, displayName: t.name, name: t.nick, location: t.name.replace(' ' + t.nick, ''), color: t.abbr === 'JAX' ? '007487' : '000000', alternateColor: 'ffb612', logos: [{ href: `https://a.espncdn.com/i/teamlogos/nfl/500/${t.abbr.toLowerCase()}.png` }] } });
function visibleRows() {
  if (!LIVE_UNTIL) return fx.rows;
  const n = Math.min(fx.rows.length, LIVE_UNTIL + Math.floor((Date.now() - started) / 5000));
  return fx.rows.slice(0, n);
}
function summary() {
  const rows = visibleRows();
  const lastRow = rows[rows.length - 1];
  const live = rows.length < fx.rows.length;
  const plays = rows.map((r) => ({ id: '4018731' + r[0], sequenceNumber: r[0], period: { number: r[1] }, clock: { displayValue: r[2] }, type: { text: r[3] }, text: r[4],
    start: { down: r[6], distance: r[7], yardsToEndzone: r[8], team: { id: ids[r[5]] } }, end: { down: r[9], distance: r[10], yardsToEndzone: r[11] },
    statYardage: r[12], scoringPlay: !!r[13], isTurnover: !!r[14], isPenalty: !!r[15], homeScore: r[16], awayScore: r[17] }));
  return {
    header: { competitions: [{ status: { period: lastRow[1], displayClock: lastRow[2], type: live ? { state: 'in', shortDetail: `${lastRow[2]} - Q${lastRow[1]}` } : { state: 'post', shortDetail: 'Final' } },
      competitors: [team(fx.game.teams.home, 'home', lastRow[16]), team(fx.game.teams.away, 'away', lastRow[17])] }] },
    gameInfo: { venue: { fullName: fx.game.venue } },
    drives: { previous: [{ team: { id: '30' }, plays }] },
  };
}
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  res.setHeader('Content-Type', 'application/json');
  if (u.pathname.endsWith('/scoreboard')) {
    const s = summary();
    const c = s.header.competitions[0];
    return res.end(JSON.stringify({ events: [{ id: '401873123', shortName: 'PIT @ JAX', date: '2026-12-15T01:15Z', status: { type: c.status.type }, competitions: [{ competitors: c.competitors.map((x) => ({ ...x, team: { ...x.team, logo: x.team.logos[0].href } })) }] }] }));
  }
  if (u.pathname.endsWith('/summary')) return res.end(JSON.stringify(summary()));
  res.statusCode = 404; res.end('{}');
}).listen(Number(process.env.MOCK_PORT || 4001), () => console.log('mock ESPN on', process.env.MOCK_PORT || 4001));
