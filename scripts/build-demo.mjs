// Builds one self-contained HTML page that replays the sample game (for hosts that block outside data).
// node scripts/build-demo.mjs out.html
import { readFileSync, writeFileSync } from 'node:fs';
const r = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const fx = JSON.parse(r('test/pit-jax-sample.json'));
const logo = (a) => `https://a.espncdn.com/i/teamlogos/nfl/500/${a.toLowerCase()}.png`;
const teams = {
  home: { ...fx.game.teams.home, color: '#007487', alt: '#d7a22a', score: 27 },
  away: { ...fx.game.teams.away, color: '#101010', alt: '#ffb612', score: 9 },
};
const plays = fx.rows.map((x) => ({ id: x[0], seq: Number(x[0]), period: x[1], clock: x[2], type: x[3], text: x[4].trim(), offense: x[5],
  start: { down: x[6], distance: x[7], yardsToEndzone: x[8] }, end: { down: x[9], distance: x[10], yardsToEndzone: x[11] },
  yards: x[12], scoring: !!x[13], turnover: !!x[14], penalty: !!x[15], homeScore: x[16], awayScore: x[17] }));
const game = { id: fx.game.id, state: 'post', detail: 'Final', venue: fx.game.venue, date: '2026-12-15T01:15Z', teams, plays };
const listing = { id: fx.game.id, name: 'PIT @ JAX', date: game.date, state: 'post', detail: 'Final · Dec 14, 2026 (highlights cut)',
  home: { name: teams.home.name, score: 27 }, away: { name: teams.away.name, score: 9 } };
const strip = (js) => js.replace(/^import .*$/gm, '').replace(/^export (function|const|async)/gm, '$1').replace(/^export \{[^}]*\};?$/gm, '');
const html = r('docs/index.html')
  .replace('<link rel="stylesheet" href="style.css" />', `<style>\n${r('docs/style.css')}\n</style>`)
  .replace('<title>The Booth: Pat &amp; John call the game</title>', '<title>The Booth: demo replay</title>\n  <meta name="claude:search" content="A retro TV-booth page that replays a real NFL game play by play with generated two-man commentary in the style of Pat Summerall and John Madden, shown as a transcript under a score bug and read aloud. Football broadcast simulator, sports commentary generator.">')
  .replace('<script type="module" src="app.js"></script>', `<script>window.BOOTH_DEMO = ${JSON.stringify({ game, listing }).replace(/</g, '\\u003c')};</script>\n<script type="module">\n{\n${strip(r('docs/booth.js'))}\nconst espn = {};\nconst crowd = (() => {\n${strip(r('docs/audio.js'))}\nreturn { startCrowd, roar, mood, micClick, setOn, duck, playVoice, stopVoice, pauseAll };\n})();\nconst { studio } = (() => {\n${strip(r('docs/studio.js'))}\nreturn { studio };\n})();\nconst { drawPlay } = (() => {\n${strip(r('docs/chalk.js'))}\nreturn { drawPlay };\n})();\n${strip(r('docs/app.js'))}\n}\n</script>`);
writeFileSync(process.argv[2] || 'booth-demo.html', html);
console.log('wrote', process.argv[2]);
