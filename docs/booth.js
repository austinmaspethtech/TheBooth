// The built-in booth: turns one play into a short Pat / John exchange.
// Works with no API key. Follows prompts/voice-guide.md:
//  - Pat: 4-8 word calls, present tense, owns down/distance/clock/timeouts, silent after big plays.
//  - John: explains on the replay, watches the linemen, repeats himself, tangents, changes his mind.
// Runs in the browser and in Node (no dependencies).

// ---------- small helpers ----------
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const ord = ['', 'First', 'Second', 'Third', 'Fourth'];
const ordLower = ['', 'first', 'second', 'third', 'fourth'];
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const words = (n) => (n >= 0 && n <= 20 ? NUM[n] : String(n));
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const last = (n) => (n ? n.split('.').pop().replace(/[^A-Za-z'\- ]/g, '').trim() : null);
const clockSecs = (c) => {
  if (!c) return null;
  const [m, s] = c.split(':').map(Number);
  return m * 60 + (s || 0);
};
const sayClock = (c) => {
  const s = clockSecs(c);
  if (s == null) return null;
  if (s === 1) return 'One second';
  if (s < 60) return `${cap(words(s))} seconds`;
  return c.replace(/^0/, '');
};
const downText = (sp) => {
  if (!sp || !sp.down) return null;
  const dist = sp.yardsToEndzone != null && sp.distance >= sp.yardsToEndzone ? 'goal' : words(sp.distance);
  return `${ord[sp.down]} and ${dist}`;
};

// ---------- play-text parser ----------
// ESPN text looks like: "(Shotgun) T.Lawrence pass short left to J.Meyers to PIT 45 for 8 yards (D.Everette)."
const NAME = "[A-Z][A-Za-z]*\\.\\s?[A-Z][A-Za-z'\\-]+";
const N = (re) => new RegExp(re.replace(/NAME/g, NAME));

export function parsePlay(play) {
  const raw = play.text || '';
  const t = raw
    .replace(/\b\S+ reported in as eligible\.\s*/g, '')
    .replace(/Direct snap to \S+\.\s*/g, '')
    .replace(/^\s*\([^)]*\)\s*/, '') // drop (Shotgun) etc.
    .trim();
  const shotgun = /Shotgun/i.test(raw);
  const noHuddle = /No Huddle/i.test(raw);
  const type = (play.type || '').toLowerCase();
  const out = { kind: 'other', shotgun, noHuddle, raw };

  const tacklerMatch = t.match(/\(([^()]+)\)\.?\s*(?:PENALTY|Penalty|$)/) || t.match(/\(([^()]+)\)\.?$/);
  if (tacklerMatch && !/Center-|Holder-|kicked/i.test(tacklerMatch[1])) {
    out.tacklers = tacklerMatch[1].split(/;|,/).map((s) => last(s.trim())).filter(Boolean);
  }
  const yardsM = t.match(/for (-?\d+) yards?/);
  out.yards = yardsM ? Number(yardsM[1]) : /for no gain/.test(t) ? 0 : play.yards ?? 0;

  const pen = t.match(/PENALTY on ([A-Z]{2,3})-?([A-Za-z.'\- ]*?),\s*([^,]+?),\s*(\d+) yards?/i);
  if (pen) out.penaltyInfo = { team: pen[1], player: last(pen[2]), foul: pen[3].trim(), yards: Number(pen[4]) };
  out.noPlay = /No Play/i.test(t);
  out.declined = /declined/i.test(t) && !/No Play/i.test(t);

  if (/kneels/i.test(t)) {
    out.kind = 'kneel';
    out.qb = last(t.match(/^(\S+) kneels/)?.[1]);
  } else if (/spiked/i.test(t)) {
    out.kind = 'spike';
    out.qb = last(t.match(/^(\S+) spiked/)?.[1]);
  } else if (/sacked/i.test(t)) {
    out.kind = 'sack';
    out.qb = last(t.match(/^(\S+) sacked/)?.[1]);
    const by = t.match(/sacked .*?\(([^)]+)\)/);
    out.sackers = by ? by[1].split(/;|,/).map((s) => last(s)) : out.tacklers;
  } else if (N('^NAME pass\\b').test(t)) {
    const m = t.match(N('^(NAME) pass (incomplete )?(short|deep)? ?(left|middle|right)?(?: (?:to|intended for) (NAME))?'));
    out.kind = 'pass';
    out.qb = last(m?.[1]);
    out.complete = !/incomplete/i.test(t) && !/INTERCEPTED/i.test(t);
    out.depth = m?.[3];
    out.side = m?.[4];
    out.target = last(m?.[5]);
    if (/INTERCEPTED/i.test(t)) {
      out.kind = 'int';
      out.picker = last(t.match(N('INTERCEPTED by (NAME)'))?.[1]);
    }
    const defended = t.match(/incomplete[^(]*\(([^)]+)\)/);
    if (defended) out.defender = last(defended[1]);
  } else if (/ punts /.test(t) || type.includes('punt')) {
    out.kind = 'punt';
    out.punter = last(t.match(/^(\S+) punts/)?.[1]);
    out.puntYards = Number(t.match(/punts (\d+) yards/)?.[1] || 0);
    out.fairCatch = /fair catch/i.test(t);
    out.touchback = /touchback/i.test(t);
    out.returner = last(t.match(/\. (\S+) to [A-Z]{2,3} \d+ for/)?.[1]);
  } else if (/ kicks /.test(t) || type.includes('kickoff')) {
    out.kind = 'kickoff';
    out.kicker = last(t.match(/^(\S+) kicks/)?.[1]);
    out.touchback = /touchback/i.test(t);
    out.returner = last(t.match(/\. (\S+) (?:to|pushed|ran)/)?.[1]);
    out.returnYards = Number(t.match(/\. \S+ .*?for (-?\d+) yards/)?.[1] || 0);
  } else if (/field goal/i.test(t)) {
    out.kind = 'fg';
    out.kicker = last(t.match(/^(\S+) \d+ yard field goal/)?.[1]);
    out.distance = Number(t.match(/(\d+) yard field goal/)?.[1] || 0);
    out.good = /is GOOD/i.test(t);
    out.blocked = /BLOCKED/i.test(t);
  } else if (/extra point/i.test(t) && !/TOUCHDOWN/i.test(t)) {
    out.kind = 'xp';
    out.good = /is GOOD/i.test(t);
  } else if (/two-point|TWO-POINT/i.test(t) && !/TOUCHDOWN/i.test(t)) {
    out.kind = 'twopoint';
    out.good = /ATTEMPT SUCCEEDS/i.test(t);
  } else if (/^Timeout #(\d) by ([A-Z]{2,3})/i.test(t)) {
    const m = t.match(/^Timeout #(\d) by ([A-Z]{2,3})/i);
    out.kind = 'timeout';
    out.number = Number(m[1]);
    out.team = m[2];
  } else if (type.includes('official timeout') || /Official Timeout/i.test(t)) {
    out.kind = 'tv';
  } else if (type.includes('two-minute')) {
    out.kind = 'twomin';
  } else if (type.includes('end period') || /END QUARTER/i.test(t)) {
    out.kind = 'endq';
  } else if (type.includes('end of half') || /END (GAME|HALF)/i.test(t) && type.includes('half')) {
    out.kind = 'half';
  } else if (type.includes('end of game') || /END GAME/i.test(t)) {
    out.kind = 'final';
  } else {
    const m = t.match(N('^(NAME) (up the middle|left guard|right guard|left tackle|right tackle|left end|right end|scrambles|to [A-Z]{2,3} \\d+|to 50|ran ob|for)'));
    if (m || type === 'rush' || type.includes('rushing')) {
      out.kind = 'rush';
      out.runner = last(m?.[1] || t.split(' ')[0]);
      out.hole = HOLE_BLOCKERS[m?.[2]] ? m[2] : (t.match(/scrambles (up the middle|left end|right end|left tackle|right tackle)/)?.[1] || null);
      out.scramble = /scrambles/.test(t);
    }
  }
  if (/FUMBLES/i.test(t)) {
    out.fumble = true;
    out.recoveredBy = t.match(N('(?:RECOVERED|recovered) by ([A-Z]{2,3})-(NAME)'));
    out.recoveredBy = out.recoveredBy ? { team: out.recoveredBy[1], player: last(out.recoveredBy[2]) } : null;
  }
  out.td = /TOUCHDOWN/i.test(t) || /Touchdown/i.test(play.type || '');
  out.safety = /SAFETY/i.test(t);
  return out;
}

/** True for plays that start from scrimmage (not timeouts, end of quarter, etc.). */
export function isScrimmage(play) {
  return ['rush', 'pass', 'sack', 'int', 'kneel', 'spike', 'punt', 'fg'].includes(parsePlay(play).kind) || (play.penalty && play.start?.down > 0);
}

// ---------- John's material ----------
// Linemen John points at, by where the run went.
const HOLE_BLOCKERS = {
  'up the middle': ['the center', 'the left guard', 'the right guard'],
  'left guard': ['the left guard', 'the center', 'the fullback'],
  'right guard': ['the right guard', 'the center', 'the right tackle'],
  'left tackle': ['the left tackle', 'the left guard', 'the tight end'],
  'right tackle': ['the right tackle', 'the right guard', 'the tight end'],
  'left end': ['the tight end', 'the left tackle', 'the pulling guard'],
  'right end': ['the tight end', 'the right tackle', 'the pulling guard'],
};

const TANGENTS = [
  [
    "You know what I was thinking about on the bus coming in? Turkey. A big turkey. You put the legs on it, and then you put more legs on it.",
    "And I'm not saying everybody needs six legs on a turkey. I'm just saying if you're feeding offensive linemen, you better have the legs.",
  ],
  [
    "See that guy on the sideline with the parka? He's been standing in that same spot all day. Same spot. He hasn't moved.",
    "I'd like to know what he's eating, because whatever it is, it's keeping him warm, and I want some of it.",
  ],
  [
    "We drove in on the bus last night and there was a diner, right off the highway, and they had a meatloaf. Now, I'm not a meatloaf guy.",
    "But this was a meatloaf. This was the kind of meatloaf you think about. I'm thinking about it right now.",
  ],
  [
    "You know who I'd put on the All-Madden team? Every guy in that huddle with grass stains on his pants. Every one of them.",
    "If your uniform's clean at the end of the game, I don't know what you were doing out there. You were somewhere else.",
  ],
  [
    "There's a bird up there on the goalpost. Look at him. He's got the best seat in the house and he didn't pay a dime.",
    "Now how does a bird get in here? They got security at every gate. He must've come in with the band.",
  ],
  [
    "I'll tell you about offensive linemen. Nobody ever buys a jersey with a lineman's number on it. Nobody.",
    "But you ask any running back who his best friend is, and he'll point at a big guy. Every time. Every time.",
  ],
];

// Pat tees up a tangent sometimes (the straight man).
const PAT_TEES = [
  'John, you were telling me something about the bus.',
  'John, what are you looking at down there?',
  'John, you had dinner somewhere last night.',
  'Who goes on your All-Madden team from this one, John?',
];

// ---------- booth factory ----------
export function createBooth(game, opts = {}) {
  let seed = opts.seed ?? Math.floor(Math.random() * 1e9);
  const rng = () => {
    // mulberry32: deterministic when a seed is given (handy for tests)
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const used = new Map(); // avoid repeating the same line too soon
  const choose = (key, options) => {
    const recent = used.get(key) || [];
    const fresh = options.filter((o) => !recent.includes(o));
    const choice = pick(fresh.length ? fresh : options, rng);
    used.set(key, [...recent, choice].slice(-Math.max(1, Math.floor(options.length / 2))));
    return choice;
  };

  const teams = game.teams;
  const byAbbr = { [teams.home.abbr]: teams.home, [teams.away.abbr]: teams.away };
  const nick = (abbr) => byAbbr[abbr]?.nick || abbr;
  const other = (abbr) => (abbr === teams.home.abbr ? teams.away.abbr : teams.home.abbr);
  const timeouts = { [teams.home.abbr]: 3, [teams.away.abbr]: 3 };
  let half = 1;
  let opinion = null; // John's standing call, e.g. {kind:'kick', team, down}
  let tangentIdx = Math.floor(rng() * TANGENTS.length);
  let playsSinceTangent = 0;
  let homeScore = 0;
  let awayScore = 0;

  const scoreLine = () => {
    const h = teams.home, a = teams.away;
    if (homeScore === awayScore) return `All tied up, ${homeScore} apiece.`;
    const [lead, trail, ls, ts] = homeScore > awayScore ? [h, a, homeScore, awayScore] : [a, h, awayScore, homeScore];
    return `${lead.nick} ${ls}, ${trail.nick} ${ts}.`;
  };
  const late = (play) => (play.period === 2 || play.period >= 4) && clockSecs(play.clock) != null && clockSecs(play.clock) <= 150;

  function greeting() {
    const h = game.date ? new Date(game.date).getHours() : new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }

  function intro() {
    const loc = game.venue ? ` at ${game.venue}` : '';
    const wx = game.weather?.temp ? ` ${game.weather.temp} degrees${game.weather.text ? ', ' + game.weather.text.toLowerCase() : ''}.` : '';
    return [
      { who: 'PAT', text: `${greeting()}, everybody. Pat Summerall, with John Madden,${loc}.${wx}` },
      { who: 'PAT', text: `The ${teams.away.name}${teams.away.record ? ', ' + teams.away.record : ''}, against the ${teams.home.name}${teams.home.record ? ', ' + teams.home.record : ''}.` },
      { who: 'JOHN', text: choose('intro', [
        `You know, I've been looking forward to this one all week. All week. These are two teams that line up and hit you, and that's what I like.`,
        `I'll tell you what this game comes down to. It comes down to the big guys up front. It always does. Whoever wins in there wins the game.`,
        `I was down on the field before the game and you could hear the pads popping in warmups. In warmups! That tells you something.`,
      ]) },
      { who: 'JOHN', text: `Watch the ${teams.home.nick} up front. And watch the ${teams.away.nick} up front. That's where it is.` },
    ];
  }

  /** Lines for one play. `next` (the following play) is optional and only used for down & distance. */
  function call(play, next) {
    const p = parsePlay(play);
    const off = play.offense;
    const lines = [];
    track(play, p);
    const PAT = (text) => text && lines.push({ who: 'PAT', text });
    const JOHN = (text) => text && lines.push({ who: 'JOHN', text });
    const PAUSE = (ms = 1600) => lines.push({ who: 'PAUSE', ms });
    const prevHome = homeScore, prevAway = awayScore;
    if (play.homeScore != null) homeScore = play.homeScore;
    if (play.awayScore != null) awayScore = play.awayScore;
    const scored = homeScore !== prevHome || awayScore !== prevAway;
    if (play.period >= 3 && half === 1) { half = 2; timeouts[teams.home.abbr] = 3; timeouts[teams.away.abbr] = 3; }
    playsSinceTangent++;
    // Situation after this play. ESPN's end-of-play spot is reliable; `next` is the next scrimmage play, if known.
    const after = play.end && play.end.down > 0 ? play.end : next?.start;
    const nextOff = next?.offense ?? (play.turnover || (play.start?.down === 4 && (play.yards ?? 0) < (play.start?.distance ?? 99)) ? other(off) : off);
    const keeps = nextOff === off;
    const firstDown = keeps && after?.down === 1 && play.start?.down > 0 && (play.start.down !== 1 || (p.yards ?? 0) >= play.start.distance) && !scored;
    const tackler = p.tacklers?.[0];

    // John's earlier opinion gets resolved before anything else.
    let revisitAt = -1, revisitEnd = -1;
    const revisit = () => {
      revisitAt = lines.length;
      revisitEnd = lines.length;
      if (!opinion) return;
      const o = opinion;
      opinion = null;
      const made = keeps && (play.end?.down === 1 || p.td) && p.kind !== 'sack';
      if (o.kind === 'go' && off === o.team && ['pass', 'rush', 'sack', 'int'].includes(p.kind)) {
        if (made) JOHN(`See? A yard. That's all it was. You line up, and you go get it.`);
        else {
          JOHN(`Well. I said go for it. And they went for it. And now, I'll tell you, I'm sitting here thinking, maybe you kick it there.`);
          JOHN(`No, I still go for it. I do. You just gotta make it. That's the whole thing. You gotta make it.`);
        }
      } else if (o.kind === 'kick' && off === o.team && ['pass', 'rush', 'sack', 'int'].includes(p.kind)) {
        if (made) {
          JOHN(`Now I said kick it. I said it right there, fourth down, kick the ball. And they didn't listen to me, and I'll tell you what, I kind of like it. I kind of like it.`);
          JOHN(`See, that's what happens when you believe in your big guys. They believed in 'em.`);
        } else {
          JOHN(`And that's why you kick it. That's why. You go for it there, you give it right back to 'em.`);
        }
      } else if (o.kind === 'kick' && (p.kind === 'punt' || p.kind === 'fg')) {
        if (rng() < 0.4) JOHN(`Yeah. That's the right call. You take what they give you.`);
      }
      revisitEnd = lines.length;
    };

    switch (p.kind) {
      case 'rush': {
        revisit();
        if (p.td) {
          PAT(`${p.runner}${p.hole ? ', ' + p.hole : ''}... touchdown.`);
          PAUSE(2200);
          JOHN(choose('rushTD', [
            `Now look at this. Look at the hole. You could drive the bus through that hole. ${cap(HOLE_BLOCKERS[p.hole]?.[0] || 'the left guard')} gets his man, and the guy's gone. He's just gone.`,
            `Boom! Now watch it again. Everybody's looking at ${p.runner}. Don't look at ${p.runner}. Look at ${HOLE_BLOCKERS[p.hole]?.[0] || 'the center'}. He just takes his man and moves him. Moves him. Moves him right out of the picture.`,
            `That's a lineman's touchdown. ${p.runner} carries it in, but the big guys, they did it. They did it. They're the ones that ought to be spiking the ball.`,
          ]));
          PAT(scoreLine());
          break;
        }
        const yd = p.yards;
        const hole = p.hole ? `, ${p.hole}` : '';
        const gain = yd === 0 ? 'No gain.' : yd < 0 ? `Dropped for a loss of ${words(-yd)}.` : yd >= 20 ? `Out to the ${after?.possession?.split(' ').pop() ?? ''}... ${words(yd)} yards.` : yd <= 2 ? 'A yard or two.' : `${cap(words(yd))}.`;
        PAT(p.scramble ? `${p.runner} scrambles. ${gain}` : `${p.runner}${hole}. ${gain}`);
        const blocker = HOLE_BLOCKERS[p.hole] ? choose('blocker', HOLE_BLOCKERS[p.hole]) : 'the center';
        if (yd >= 10) {
          JOHN(choose('bigRun', [
            `Now here, watch ${blocker}. He gets his hands on him, and he just keeps him going. Keeps him going. Keeps him going. And ${p.runner} goes right by.`,
            `See, this is what I'm talking about. ${cap(blocker)} pulls, and he gets out in front, and when a big man gets out in front, look out. Whap! There's the daylight.`,
            `That's a big-boy run. You don't get that unless the big boys do their job, and look at 'em. Look at 'em. They're all still on their feet, pushing.`,
          ]));
          if (rng() < 0.5) JOHN(`And ${p.runner} runs like he's late for dinner. I like a guy who runs like that.`);
        } else if (yd <= 0) {
          JOHN(choose('stuff', [
            `There was nowhere to go. Nowhere. ${tackler ? tackler + ' comes' : 'The linebacker comes'} right down and fills that hole. He filled it right up.`,
            `See, ${blocker} never got there. He's a half step late, and in there a half step is a mile. ${tackler ? tackler + ' is' : 'The defense is'} waiting on him.`,
            `That's a tough one. They ran it right at ${tackler || 'the strength of the defense'}, and ${tackler ? 'he' : 'they'} said, no, not today.`,
          ]));
        } else if (rng() < 0.7) {
          JOHN(choose('shortRun', [
            `That's good, hard football. ${cap(blocker)} gets a little push, and you get ${words(yd)}. You do that all day, you're gonna win.`,
            `Now watch ${blocker} on this. He doesn't get a great block, but he gets in the way. Sometimes that's all you need. Just get in the way.`,
            tackler ? `And ${tackler}, look at the uniform on ${tackler}. He's got grass all over him. That's a guy who's been working.` : `Nothing fancy. Just line up and run it at 'em. I like that.`,
            `You know, people think the running back makes that play. The running back's just following the big guys. He's following the bus.`,
          ]));
        }
        break;
      }
      case 'pass': {
        revisit();
        const dir = [p.depth, p.side].filter(Boolean).join(' ');
        if (p.td) {
          PAT(`${p.qb}, back to throw... ${p.target ? p.target + '... ' : ''}touchdown.`);
          PAUSE(2400);
          JOHN(choose('passTD', [
            `Now watch the protection here. Watch it. Nobody touches ${p.qb}. He could've ordered a sandwich back there. And then, boom, he puts it right on him.`,
            `That's a throw. That's a throw and a catch. And ${p.target || 'the receiver'}, he knew where the line was. He knew where he was the whole time.`,
            `See, they ran that same look twice in the first half and didn't throw it. They were saving it. They were saving it for right here.`,
          ]));
          PAT(scoreLine());
          break;
        }
        if (p.complete) {
          const yd = p.yards;
          PAT(`${p.qb}, ${p.shotgun ? 'in the gun' : 'back to throw'}. ${p.target ? p.target + ' has it' : 'Caught'}${yd >= 15 ? `, ${words(yd)} yards` : ''}.`);
          if (yd >= 15) {
            JOHN(choose('bigPass', [
              `Now look at ${p.target || 'the receiver'} here. He runs right by the guy. He gives him a little shake, and he's gone, and ${p.qb} lays it right in there.`,
              `That's a big play. And you know why it's a big play? Look at the pocket. Look at it. It's like a living room in there. ${p.qb} had all day.`,
              `Boom. I'll tell you, ${p.qb} looks cool. He's not nervous at all. He just stands in there and throws it.`,
            ]));
          } else if (rng() < 0.65) {
            JOHN(choose('shortPass', [
              `See, they're just taking what the defense gives 'em. ${p.target || 'The receiver'} sits down in the hole, and there it is.`,
              `Now watch the center on this one. Everybody's watching the ball. The center's got the nose tackle, and he just turns him. Just turns him.`,
              tackler ? `And ${tackler} comes up and wraps him up. That's a good tackle. You don't see enough of those. Wrap up, wrap up.` : `Quick throw, quick catch. That's like a handoff, only you throw it.`,
              `They're nickel-and-diming down the field now. And you know what, the clock doesn't care how pretty it is.`,
            ]));
          }
        } else {
          PAT(`${p.qb}${dir ? `, throws ${dir}` : ', throws'}. Incomplete.`);
          if (rng() < 0.55) {
            JOHN(choose('incomplete', [
              p.defender ? `And ${p.defender} gets a hand in there. Look at that. Right at the last second. He's draped all over him.` : `He just missed him. Just missed him. That's a little bit high, and on that throw a little bit is a lot.`,
              `Now watch the right tackle. He's got his hands full, and he's leaning, and ${p.qb} feels that. He feels that, and he gets rid of it early.`,
              `I don't know who he was throwing that one to. I don't think he knew either.`,
            ]));
          }
        }
        break;
      }
      case 'sack': {
        revisit();
        const who = p.sackers?.[0];
        PAT(`${p.qb}, back to throw... and he's down.${who ? ' ' + who + '.' : ''}`);
        JOHN(choose('sack', [
          `Now watch ${who || 'the defensive end'}. He beats the tackle with the first step. Whap! Then he's around the corner and there's nobody there. There's nobody home.`,
          `That's a sack where the quarterback didn't have a chance. Not a chance. ${who || 'That end'} was in the backfield before he finished his drop.`,
          `See, you gotta block that guy. You gotta block him. You can't let ${who || 'him'} come free like that. If I'm the line coach, they're watching this tape on Monday, and they're watching it again on Tuesday.`,
        ]));
        break;
      }
      case 'int': {
        revisit();
        PAT(`${p.qb}, throws... intercepted.${p.picker ? ' ' + p.picker + '.' : ''}`);
        PAUSE(1800);
        JOHN(choose('int', [
          `Now ${p.picker || 'the defender'} reads it all the way. He's watching ${p.qb}'s eyes, and ${p.qb} stares right at his receiver, and ${p.picker || 'he'} says thank you very much.`,
          `That's a gift. That's a gift. You can't throw it in there. I don't care who you are, you can't throw it in there.`,
        ]));
        PAT(`${nick(other(off))} ball.`);
        break;
      }
      case 'punt': {
        revisit();
        PAT(p.touchback ? `${p.punter || 'The punt'}... into the end zone. Touchback.` : p.fairCatch ? `${p.punter || 'Punt'} away. Fair catch.` : `${p.punter || 'Punt'} away${p.puntYards ? ', ' + words(p.puntYards) + ' yards' : ''}.`);
        if (rng() < 0.3) JOHN(`Nobody ever talks about the punt team. But you look at the gunners, they're running down there like somebody's chasing 'em.`);
        break;
      }
      case 'kickoff': {
        PAT(p.touchback ? `${p.kicker || 'The kick'}... touchback.` : `Kickoff. ${p.returner ? p.returner + ' brings it out' : 'Returned'}${p.returnYards >= 30 ? ', a good return' : ''}.`);
        if (p.returnYards >= 30) JOHN(`Now there's a return. Look at the wedge. They set it up, and he runs right up behind 'em. That's what you're supposed to do.`);
        break;
      }
      case 'fg': {
        revisit();
        PAT(`${p.distance ? cap(words(p.distance)) + '-yard try. ' : ''}${p.blocked ? 'Blocked!' : p.good ? "It's good." : 'No good.'}`);
        if (p.good && scored) PAT(scoreLine());
        if (rng() < 0.45) JOHN(p.good
          ? choose('fgGood', [
              `Kickers. You know, kickers are different. They stand over there by themselves all game, and then they come in and do that. I don't know what they're thinking about over there.`,
              `Now watch the snap and the hold. Snap, hold, kick. Nobody ever thinks about the snap until it's bad.`,
            ])
          : `Oh. You never want to come away with nothing down there. Never. That's a long walk back to the sideline.`);
        break;
      }
      case 'xp': {
        if (!p.good) PAT('Extra point... no good.');
        else if (rng() < 0.4) PAT('Extra point is good.');
        break;
      }
      case 'twopoint': {
        PAT(`Going for two. ${p.good ? 'And they get it.' : "And they don't."}`);
        if (scored) PAT(scoreLine());
        break;
      }
      case 'kneel': {
        PAT(`${p.qb || 'And'} takes a knee.`);
        break;
      }
      case 'spike': {
        PAT(`Spike. ${sayClock(play.clock) ? sayClock(play.clock) + ' left.' : 'Clock stops.'}`);
        break;
      }
      case 'timeout': {
        if (timeouts[p.team] != null) timeouts[p.team] = Math.max(0, 3 - p.number);
        const left = timeouts[p.team];
        PAT(`Timeout, ${nick(p.team)}. ${left === 0 ? "That's their last one." : `They have ${words(left)} left.`}`);
        if (late(play)) {
          JOHN(`Now this is where it gets good. You gotta think about everything here. The clock, the timeouts, the field, everything. And you gotta think about it fast.`);
        } else if (playsSinceTangent > 10 && rng() < 0.6) {
          tangent(lines);
        }
        break;
      }
      case 'tv': {
        if (playsSinceTangent > 8 && rng() < 0.5) tangent(lines);
        else if (rng() < 0.5) PAT("We'll be right back.");
        break;
      }
      case 'twomin': {
        PAT(`Two-minute warning. ${scoreLine()}`);
        JOHN(`This is where you find out about guys. Two minutes left. You find out who wants the ball.`);
        break;
      }
      case 'endq': {
        PAT(`That'll end the ${ordLower[play.period] || ''} quarter. ${scoreLine()}`.replace('  ', ' '));
        if (rng() < 0.6) tangent(lines);
        break;
      }
      case 'half': {
        PAT(`And that will do it for the half. ${scoreLine()}`);
        JOHN(`I'll tell you what, if I'm in that locker room, I'm not saying much. You don't need to say much. They know.`);
        PAT('Halftime, right after this.');
        break;
      }
      case 'final': {
        PAT(`And that's the ballgame. Final score: ${scoreLine()}`);
        JOHN(`That was a football game. That's what football's supposed to be. Guys hitting guys, and at the end of it, everybody's tired, and everybody's dirty.`);
        PAT("For John Madden, I'm Pat Summerall. So long, everybody.");
        break;
      }
      default: {
        if (play.penalty || p.penaltyInfo) break; // handled below
        if (play.text && rng() < 0.5) PAT(play.text.replace(/\(.*?\)/g, '').split('.')[0] + '.');
      }
    }

    // John's revisited opinion was written before Pat's call; move it after the call.
    if (revisitEnd > revisitAt) {
      const own = lines.splice(revisitAt, revisitEnd - revisitAt);
      const firstPat = lines.findIndex((l, i) => i >= revisitAt && l.who === 'PAT');
      lines.splice(firstPat >= 0 ? firstPat + 1 : lines.length, 0, ...own);
    }

    // Penalties: Pat states it flat, John loves defending linemen on holding.
    if (p.penaltyInfo && !p.declined) {
      const f = p.penaltyInfo;
      PAT(`Flag on the play. ${f.foul}, ${nick(f.team)}${f.player ? ', ' + f.player : ''}.${p.noPlay ? ' No play.' : ''}`);
      if (/holding/i.test(f.foul) && rng() < 0.7) {
        JOHN(`Now, holding. You could call holding on every play. Every play! There's holding on every play in there, it's just a matter of who's looking.`);
      } else if (/false start/i.test(f.foul) && rng() < 0.5) {
        JOHN(`He just couldn't wait. He's sitting there, he's sitting there, and he just couldn't wait any more.`);
      }
    }

    // Fumble footnote.
    if (p.fumble && p.recoveredBy) {
      const kept = p.recoveredBy.team === off;
      PAT(`Fumble... and ${kept ? `the ${nick(off)} keep it` : `the ${nick(p.recoveredBy.team)} have it`}.`);
      if (!kept) JOHN(`You gotta hold onto that ball. High and tight. That's the first thing they teach you, and it's the last thing you should ever forget.`);
    }

    if (p.td && /extra point is no good|extra point.*BLOCKED/i.test(p.raw)) PAT('Extra point... no good.');
    if (p.td && /TWO-POINT CONVERSION ATTEMPT/i.test(p.raw)) PAT(`Going for two... ${/ATTEMPT SUCCEEDS/i.test(p.raw) ? 'and they get it.' : "and they don't."}`);

    // Scores Pat hasn't announced yet.
    if (scored && !lines.some((l) => l.who === 'PAT' && l.text === scoreLine()) && !['xp'].includes(p.kind)) {
      if (p.td) PAT(scoreLine());
    }

    // Situation through Pat: first downs, then down & distance, then the clock when it matters.
    const live = ['rush', 'pass', 'sack', 'int'].includes(p.kind) || (p.penaltyInfo && !p.declined);
    if (live && !p.td && !scored && after?.down && keeps) {
      if (firstDown) PAT(`First down, ${nick(off)}.`);
      else if (after.down >= 3 && rng() < 0.85) PAT(`${downText(after)}.`);
      // Fourth down: John takes a position, and may have to walk it back.
      if (after.down === 4 && !opinion) {
        const goFor = after.distance <= 1 && (after.yardsToEndzone ?? 99) < 55;
        if (rng() < 0.6) {
          opinion = { kind: goFor ? 'go' : 'kick', team: off };
          JOHN(goFor
            ? `Now this is a yard. A yard! I go for it here. You line up and you run it right at 'em. If you can't make a yard, you don't deserve it.`
            : (after.yardsToEndzone ?? 99) <= 35
              ? `Fourth and ${words(after.distance)}. Take the points. You come all the way down here, you don't walk away with nothing. Take the points.`
              : `Fourth and ${words(after.distance)}. I'd kick it. You don't get cute there. You kick the ball and you play defense.`);
        }
      }
    }
    if (live && late(play) && next && !scored) {
      const c = sayClock(next.clock);
      const tos = timeouts[off];
      if (c) PAT(`${c}.${tos != null && clockSecs(next.clock) < 120 ? ` ${tos === 0 ? 'No timeouts left.' : `${cap(words(tos))} timeout${tos === 1 ? '' : 's'} left.`}` : ''}`);
    }
    if (live && !scored && p.kind !== 'int' && !keeps && !p.fumble) {
      PAT(`${nick(nextOff)} ball.`);
    }
    return lines;
  }

  // ---------- running game numbers (all from the play-by-play) ----------
  const st = {};
  const T = (abbr) => (st[abbr] ??= { rushYds: 0, rushes: 0, passYds: 0, comp: 0, att: 0, sacks: 0, firsts: 0, qb: null, back: null, backYds: {}, catches: {}, tacklers: {} });
  let drive = { team: null, plays: 0, yards: 0, start: null };
  let longest = null;
  let sinceFiller = 0;
  const said = new Set();
  let recentCats = [];
  function track(play, p) {
    const off = play.offense;
    if (!off || !byAbbr[off]) return;
    const t = T(off), d = T(other(off));
    const scrimmage = ['rush', 'pass', 'sack', 'int'].includes(p.kind) && !p.noPlay;
    if (scrimmage) {
      if (drive.team !== off) drive = { team: off, plays: 0, yards: 0, start: play.start?.yardsToEndzone };
      drive.plays++; drive.yards += p.yards || 0;
      sinceFiller++;
    }
    if (p.kind === 'rush' && !p.noPlay) {
      t.rushes++; t.rushYds += p.yards || 0;
      if (p.runner && p.runner !== t.qb) { t.backYds[p.runner] = (t.backYds[p.runner] || 0) + (p.yards || 0); }
    }
    if (p.kind === 'pass' || p.kind === 'int') {
      t.att++; t.qb = p.qb || t.qb;
      if (p.complete) { t.comp++; t.passYds += p.yards || 0; if (p.target) t.catches[p.target] = (t.catches[p.target] || 0) + 1; }
    }
    if (p.kind === 'sack') { d.sacks++; for (const s of p.sackers || []) d.tacklers[s] = (d.tacklers[s] || 0) + 1; }
    for (const k of p.tacklers || []) d.tacklers[k] = (d.tacklers[k] || 0) + 1;
    if (scrimmage && (p.yards || 0) > (longest?.yards || 0)) longest = { yards: p.yards, team: off, who: p.target || p.runner, kind: p.kind, q: play.period };
  }
  const top = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1])[0];

  /**
   * Booth talk for the gap between plays, built from what has actually happened in this game.
   * Returns [] when there's nothing worth saying yet.
   */
  function filler(nextPlay) {
    if (sinceFiller < 4) return [];
    sinceFiller = 0;
    const out = [];
    const PAT = (text) => out.push({ who: 'PAT', text, filler: true });
    const JOHN = (text) => out.push({ who: 'JOHN', text, filler: true });
    const ideas = [];
    const idea = (k, f) => { if (!said.has(k) && !recentCats.includes(k.split(':')[0])) ideas.push({ k, f }); };
    const d = drive;
    if (d.team && d.plays >= 4) idea(`drive:${d.team}:${d.start}:${Math.floor(d.plays / 4)}`, () => {
      PAT(`${cap(words(d.plays))} plays, ${d.yards} yards on this drive for the ${nick(d.team)}.`);
      JOHN(choose('driveTalk', [
        `And that's how you do it. You don't need the big play. You just keep moving the sticks, keep moving the sticks, and pretty soon the other guys are standing there with their hands on their hips.`,
        `You know what a drive like this does? It wears on a defense. Those big guys up front, they're breathing heavy now. You can see it. Every play, a little heavier.`,
        `This is grown-up football right here. Nothing fancy. Line up, hit 'em, do it again.`,
      ]));
    });
    for (const abbr of [teams.home.abbr, teams.away.abbr]) {
      const t = T(abbr);
      const back = top(t.backYds);
      if (back && back[1] >= 40) idea(`back:${back[0]}:${Math.floor(back[1] / 40)}`, () => {
        PAT(`${back[0]} has ${back[1]} yards on the ground today.`);
        JOHN(`And I'll tell you something about ${back[0]}. Every one of those yards, he's falling forward. He doesn't go down going backward. That's a guy who wants to be out there.`);
      });
      if (t.att >= 8) idea(`qb:${abbr}:${Math.floor(t.att / 8)}`, () => {
        PAT(`${t.qb || nick(abbr)}: ${t.comp} of ${t.att}, ${t.passYds} yards.`);
        JOHN(t.comp / t.att >= 0.65
          ? `He's been sharp. He's putting it right on 'em. And you look at the protection, they're giving him time, so he's not hurrying anything.`
          : `He's been under some pressure today. You can see it, he's getting rid of it a little early. You can't blame him. You get hit a few times, you start hearing footsteps.`);
      });
      const tk = top(t.tacklers);
      if (tk && tk[1] >= 4) idea(`tackler:${tk[0]}:${Math.floor(tk[1] / 4)}`, () => {
        PAT(`${tk[0]} has been in on ${words(tk[1])} tackles.`);
        JOHN(`${tk[0]}! Every time I look up, there's ${tk[0]}. He's around the ball all day. If I had a turkey leg right now, I'd give it to ${tk[0]}.`);
      });
      if (t.sacks >= 2) idea(`sacks:${abbr}:${t.sacks}`, () => {
        PAT(`The ${nick(abbr)} have ${words(t.sacks)} sacks.`);
        JOHN(`That's the front four doing that. When you can get there with four guys, boy, that changes everything. Now everybody else can drop back and cover.`);
      });
      const rec = top(t.catches);
      if (rec && rec[1] >= 4) idea(`rec:${rec[0]}:${Math.floor(rec[1] / 4)}`, () => {
        PAT(`${rec[0]} has ${words(rec[1])} catches.`);
        JOHN(`He's their go-to guy today. When they need it, they look for ${rec[0]}. Everybody in the building knows it, and they still can't stop it.`);
      });
    }
    if (longest && longest.yards >= 20) idea(`long:${longest.yards}`, () => {
      PAT(`The longest play so far: ${longest.who || 'that one'}, ${longest.yards} yards.`);
      JOHN(`I'm still thinking about that one. You go back and watch it, and it's the blocking. It's always the blocking.`);
    });
    if (homeScore !== awayScore && Math.abs(homeScore - awayScore) <= 8) idea(`close:${homeScore}-${awayScore}`, () => {
      PAT(`${scoreLine()} A one-score game.`);
      JOHN(`And that's what you want. You want it close. You want every play to matter. That's football.`);
    });
    if (game.weather?.temp) idea('weather', () => {
      PAT(`${game.weather.temp} degrees here${game.venue ? ' at ' + game.venue : ''}.`);
      JOHN(game.weather.temp < 45
        ? `And the linemen don't wear sleeves. Look at 'em. Arms out. It's cold and they don't care. That's a lineman for you.`
        : `Good football weather. You can smell the grass. I love that. I love that smell.`);
    });
    if (playsSinceTangent > 14) idea(`tangent:${tangentIdx}`, () => { tangent(out); });
    if (!ideas.length) return [];
    const it = ideas[Math.floor(rng() * ideas.length)];
    said.add(it.k);
    recentCats = [...recentCats, it.k.split(':')[0]].slice(-3);
    it.f();
    return out;
  }

  function tangent(lines) {
    playsSinceTangent = 0;
    const t = TANGENTS[tangentIdx++ % TANGENTS.length];
    if (rng() < 0.5) lines.push({ who: 'PAT', text: choose('tee', PAT_TEES) });
    for (const l of t) lines.push({ who: 'JOHN', text: l, tangent: true });
  }

  return { intro, call, filler, stats: () => ({ st, drive, longest }) };
}
