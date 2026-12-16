// Claude-powered booth: richer, less repetitive lines than the built-in templates.
// Used when ANTHROPIC_API_KEY (or an `ant auth login` profile) is available; otherwise the page
// falls back to the built-in booth in public/booth.js.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { readFileSync } from 'node:fs';

const MODEL = process.env.BOOTH_MODEL || 'claude-opus-5-5';
const EFFORT = process.env.BOOTH_EFFORT || 'low'; // short lines, fast turnaround for live play

const voiceGuide = readFileSync(new URL('../prompts/voice-guide.md', import.meta.url), 'utf8');

const SYSTEM = `You write live two-man TV booth commentary for an NFL game, in the style of Pat Summerall (play-by-play) and John Madden (color), as they called games together from 1981 to 2002.

${voiceGuide}

How you work:
- You receive the game situation, the booth's recent lines, and one or more new plays from the official play-by-play feed.
- Write what the booth says about the new plays, in order, as they happen. Pat calls each play first.
- Use only facts in the play text and game data (names, yards, score, clock, down and distance). Do not invent injuries, stats, quotes, jersey numbers or player backstories. John may point at positions (the left guard, the nose tackle) without naming them.
- Refer to players by last name. Say numbers the way a broadcaster would.
- After a touchdown, turnover or other huge play, put a PAUSE line right after Pat's call, then John.
- On timeouts, TV breaks and quarter breaks, John may drift into a tangent (food, the bus, a sight in the stadium, linemen). Keep tangents to at most two John lines and not more than about once a quarter.
- Keep continuity with the recent lines: don't repeat John's phrases or tangents, follow up on anything John predicted (and let him happily change his mind).
- Fresh lines only. Never quote real broadcasts.
- Routine plays: Pat 1 line, John 0 to 2 lines. Big plays: Pat's call, PAUSE, John 2 to 3 lines, then Pat with the score or situation.`;

const Lines = z.object({
  lines: z.array(
    z.object({
      who: z.enum(['PAT', 'JOHN', 'PAUSE']),
      text: z.string().describe('What is said. Empty for PAUSE.'),
    }),
  ),
});

let client;
export function claudeAvailable() {
  if (process.env.BOOTH_ENGINE === 'builtin') return false;
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE || process.env.BOOTH_ENGINE === 'claude');
}

/**
 * @param {object} ctx  { teams, venue, weather, situation, recent: [{who,text}], plays: [play], intro: bool }
 * @returns {Promise<Array<{who:string,text:string,ms?:number}>>}
 */
export async function claudeLines(ctx) {
  client ??= new Anthropic();
  const { teams, venue, weather, recent = [], plays = [], intro, timeouts } = ctx;
  const game = {
    away: `${teams.away.name} (${teams.away.abbr})${teams.away.record ? ', ' + teams.away.record : ''}`,
    home: `${teams.home.name} (${teams.home.abbr})${teams.home.record ? ', ' + teams.home.record : ''}`,
    venue,
    weather: weather ? `${weather.temp ?? ''} ${weather.text ?? ''}`.trim() : undefined,
    timeoutsLeft: timeouts,
  };
  const newPlays = plays.map((p) => ({
    quarter: p.period,
    clock: p.clock,
    offense: p.offense,
    before: p.start?.down > 0 ? `${p.start.down} & ${p.start.distance}, ${p.start.yardsToEndzone} yds to end zone` : undefined,
    after: p.end?.down > 0 ? `${p.end.down} & ${p.end.distance}, ${p.end.yardsToEndzone} yds to end zone` : undefined,
    type: p.type,
    text: p.text,
    score: `${teams.away.abbr} ${p.awayScore}, ${teams.home.abbr} ${p.homeScore}`,
  }));

  const user = [
    `GAME: ${JSON.stringify(game)}`,
    recent.length ? `RECENT BOOTH LINES (oldest first):\n${recent.map((l) => `${l.who}: ${l.text}`).join('\n')}` : 'The broadcast is just starting.',
    intro
      ? 'Open the broadcast: Pat welcomes viewers and sets up the game in two short lines, John gives one or two lines on what he is watching for. Then call the plays below, if any.'
      : '',
    newPlays.length ? `NEW PLAYS:\n${newPlays.map((p) => JSON.stringify(p)).join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: EFFORT, format: betaZodOutputFormat(Lines) },
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal' || !response.parsed_output) {
    throw new Error(`Claude returned no lines (stop_reason: ${response.stop_reason})`);
  }
  return response.parsed_output.lines
    .map((l) => (l.who === 'PAUSE' ? { who: 'PAUSE', ms: 1800 } : { who: l.who, text: l.text.trim() }))
    .filter((l) => l.who === 'PAUSE' || l.text);
}
