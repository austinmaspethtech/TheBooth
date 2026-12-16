// Runs the built-in booth over a real (trimmed) game: PIT at JAX, Dec 14 2026.
// Usage: node test/replay-test.js [seed]
import { readFileSync } from 'node:fs';
import { createBooth, parsePlay } from '../docs/booth.js';

const fx = JSON.parse(readFileSync(new URL('./pit-jax-sample.json', import.meta.url)));
const plays = fx.rows.map((r) => ({
  seq: Number(r[0]), period: r[1], clock: r[2], type: r[3], text: r[4].trim(), offense: r[5],
  start: { down: r[6], distance: r[7], yardsToEndzone: r[8] },
  end: { down: r[9], distance: r[10], yardsToEndzone: r[11] },
  yards: r[12], scoring: !!r[13], turnover: !!r[14], penalty: !!r[15], homeScore: r[16], awayScore: r[17],
}));
const booth = createBooth(fx.game, { seed: Number(process.argv[2] || 7) });
let problems = 0;
const show = (ls) => ls.forEach((l) => {
  if (l.who === 'PAUSE') return console.log('            ...');
  if (/undefined|null|NaN/.test(l.text)) { problems++; console.log('  !! BAD LINE'); }
  if (l.who === 'PAT' && l.text.split(/\s+/).length > 14) console.log('  (long Pat line)');
  console.log(`  ${l.who.padEnd(5)} ${l.text}`);
});
show(booth.intro());
plays.forEach((p, i) => {
  const kind = parsePlay(p).kind;
  console.log(`\n[Q${p.period} ${p.clock}] (${kind}) ${p.text}`);
  const ls = booth.call(p, plays[i + 1]);
  if (!ls.length) console.log('  (silence)');
  show(ls);
  if (i % 3 === 2) { const f = booth.filler(plays[i + 1]); if (f.length) { console.log('  -- between plays --'); show(f); } }
});
console.log(`\n${problems ? problems + ' bad lines' : 'No bad lines.'}`);
process.exit(problems ? 1 : 0);
