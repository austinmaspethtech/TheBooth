// Offline checks for the chat rules and Pat's callout writer.  node test/chat-test.js
import assert from 'node:assert/strict';
import { checkMessage, checkName, createSlowMode } from '../docs/moderation.js';
import { patCallout, spokenName } from '../docs/callout.js';

const ok = (t, kind) => assert.equal(checkMessage(t, { kind }).ok, true, `should allow: ${t}`);
const bad = (t, rule) => { const r = checkMessage(t); assert.equal(r.ok, false, `should block: ${t}`); if (rule) assert.equal(r.rule, rule, t); };

// fine
['Lets go Steelers!', 'That ref is BLIND, holding all day', 'Turducken time', 'Happy birthday Dad, 40 years a fan',
 'Watch the left guard', 'I predict a pick six', 'Spice up that offense', 'cocoon defense lol', 'Scunthorpe', 'Go Bills 2024'].forEach((t) => ok(t));
ok('Happy birthday to my dad Frank, 40 years a fan!', 'callout');

// blocked
bad('kys', 'threat');
bad('go kill yourself', 'threat');
bad("I'm gonna find you", 'threat');
bad('call me 555-123-4567', 'personal');
bad('email me at a@b.com', 'personal');
bad('he lives at 42 Maple Street', 'personal');
bad('free picks at bestbets.com', 'link');
bad('check https://x.y', 'link');
bad('THIS GAME IS RIGGED TOTALLY', 'caps');
bad('aaaaaaaaaaaaaaaaaa', 'spam');
bad('send nudes', 'sexual');
bad('f a g g o t', 'hate');
bad('r3tard', 'hate');
bad('x'.repeat(301), 'length');
assert.equal(checkMessage('x'.repeat(161), { kind: 'callout' }).ok, false);

// names
assert.equal(checkName('Big_Dave_75').ok, true);
assert.equal(checkName('Patriots_Fan').ok, true);
assert.equal(checkName('Johnny_B').ok, true);
['PatSummerall', 'Pat_99', 'TheBooth', 'JohnMadden', 'admin1', 'Madden_fan', 'BoothMod', 'ab', 'has space', 'x'.repeat(21)].forEach((n) => assert.equal(checkName(n).ok, false, n));

// slow mode
const slow = createSlowMode();
assert.equal(slow('hi', 0).ok, true);
assert.equal(slow('again', 500).ok, false);
assert.equal(slow('hi', 5000).ok, false); // same text again
assert.equal(slow('new thing', 9000).ok, true);

// Pat
assert.equal(spokenName('Big_Dave_75'), 'Big Dave');
const lines = patCallout({ name: 'Big_Dave_75', text: 'Happy birthday Dad', id: 1 });
assert.equal(lines.length, 2);
assert.ok(lines.every((l) => l.who === 'PAT' && l.text));
assert.match(lines[0].text, /Big Dave/);
assert.match(lines[0].text, /Happy birthday Dad\./);
assert.match(lines[1].text, /birthday/i);
console.log('chat rules and callout writer: all checks passed');
console.log(' sample:', lines.map((l) => l.text).join(' / '));

// emotes
const em = await import('../docs/emotes.js');
assert.match(em.renderText(':rabbitears: <script>'), /class="emote"/);
assert.ok(!em.renderText('<script>').includes('<script>'), 'escapes html');
assert.equal(em.renderText(':nothere:'), ':nothere:');
assert.equal(em.onlyEmotes(':boom: :turducken:'), true);
assert.equal(em.onlyEmotes('go :boom:'), false);
assert.ok(em.REACTIONS.every((c) => em.EMOTES[c]));
assert.equal(checkMessage(':boom: :boom: what a hit :telestrator:').ok, true);
console.log('emotes: all checks passed');
