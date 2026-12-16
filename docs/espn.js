// ESPN's public NFL feed (the same JSON espn.com's own gamecast reads).
// No key needed. We normalize it into a small shape the booth understands.

const BASE = (typeof process !== 'undefined' && process.env?.ESPN_BASE) || 'https://site.api.espn.com/apis/site/v2/sports/football/nfl';

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ESPN ${res.status} for ${url}`);
  return res.json();
}

/** List of games for a date (YYYYMMDD) or, with no date, the current week. */
export async function listGames(date) {
  const url = date ? `${BASE}/scoreboard?dates=${encodeURIComponent(date)}` : `${BASE}/scoreboard`;
  const d = await getJSON(url);
  return (d.events || []).map((e) => {
    const comp = e.competitions?.[0] || {};
    const team = (ha) => {
      const c = (comp.competitors || []).find((x) => x.homeAway === ha) || {};
      return { abbr: c.team?.abbreviation, name: c.team?.displayName, nick: c.team?.name, score: c.score, logo: c.team?.logo, color: c.team?.color };
    };
    return {
      id: e.id,
      name: e.shortName,
      date: e.date,
      state: e.status?.type?.state, // pre | in | post
      detail: e.status?.type?.shortDetail,
      home: team('home'),
      away: team('away'),
    };
  });
}

const lastName = (n) => (n ? n.split('.').pop().replace(/[^A-Za-z'\- ]/g, '') : n);

/** Full game: teams, status and every play so far, oldest first. */
export async function getGame(id) {
  const d = await getJSON(`${BASE}/summary?event=${encodeURIComponent(id)}`);
  const comp = d.header?.competitions?.[0] || {};
  const teams = {};
  const byId = {};
  for (const c of comp.competitors || []) {
    const t = {
      id: c.id,
      abbr: c.team?.abbreviation,
      name: c.team?.displayName,
      nick: c.team?.name,
      location: c.team?.location,
      color: c.team?.color ? `#${c.team.color}` : '#333',
      alt: c.team?.alternateColor ? `#${c.team.alternateColor}` : '#ccc',
      logo: c.team?.logos?.[0]?.href,
      score: Number(c.score || 0),
      record: c.record?.[0]?.summary,
    };
    teams[c.homeAway] = t;
    byId[c.id] = t;
  }

  const drives = [...(d.drives?.previous || [])];
  if (d.drives?.current) drives.push(d.drives.current);
  const seen = new Set();
  const plays = [];
  for (const dr of drives) {
    for (const p of dr.plays || []) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      const offId = p.start?.team?.id || dr.team?.id;
      plays.push({
        id: p.id,
        seq: Number(p.sequenceNumber || 0),
        period: p.period?.number,
        clock: p.clock?.displayValue,
        type: p.type?.text || '',
        text: (p.text || '').replace(/\s+/g, ' ').trim(),
        offense: byId[offId]?.abbr,
        start: spot(p.start),
        end: spot(p.end),
        yards: p.statYardage ?? 0,
        scoring: !!p.scoringPlay,
        turnover: !!p.isTurnover,
        penalty: !!p.isPenalty,
        homeScore: p.homeScore,
        awayScore: p.awayScore,
        driveResult: dr.displayResult,
      });
    }
  }
  plays.sort((a, b) => a.seq - b.seq || Number(a.id) - Number(b.id));

  const status = comp.status || {};
  return {
    id,
    state: status.type?.state,
    detail: status.type?.shortDetail || status.type?.detail,
    period: status.period,
    clock: status.displayClock,
    venue: d.gameInfo?.venue?.fullName,
    city: d.gameInfo?.venue?.address?.city,
    weather: d.gameInfo?.weather ? { temp: d.gameInfo.weather.temperature, text: d.gameInfo.weather.displayValue } : null,
    teams,
    plays,
  };
}

function spot(s) {
  if (!s) return null;
  return {
    down: s.down,
    distance: s.distance,
    yardLine: s.yardLine,
    yardsToEndzone: s.yardsToEndzone,
    text: s.downDistanceText || s.possessionText,
    short: s.shortDownDistanceText,
    possession: s.possessionText,
  };
}

export { lastName };
