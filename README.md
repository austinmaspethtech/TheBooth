# The Booth

A website that follows a live NFL game and calls it the way Pat Summerall and John Madden did:
Pat with short, flat calls and the clock, John breaking down the replay, watching the linemen,
drifting into tangents and changing his mind out loud. Lines are shown on screen and read aloud
in two different voices.

## Use it online

The `docs/` folder is a static site published with GitHub Pages. Online, your browser reads ESPN's feed
directly and the built-in writer does the commentary. Claude-written lines need the local server below.

## Run it on your computer

You need [Node.js](https://nodejs.org) 18 or newer.

```
npm install
npm start
```

Then open http://localhost:3000, pick a game, and press play.

- **Live game:** the booth opens, calls the most recent play, then calls every new play as soon as
  ESPN's feed has it (it checks every 7 seconds).
- **Finished game:** the whole game is replayed from kickoff with commentary. "Replay pace" speeds it up.
- **Game not started yet:** the page waits and opens the booth at kickoff.

Read-aloud uses your browser's built-in voices. Click **Voices** to choose who sounds like Pat and
who sounds like John (Chrome and Edge have the most voices).

## Live chat and "Ask Pat"

Beside the broadcast is **The Stands**, a live chat room for each game. Viewers sign in, make a profile
with a name, color and icon (or their own picture), and can send a note up to the booth that Pat reads
on the air. Notes are checked against the [stands rules](docs/community.html) before they air, and are
free for now with a payment hook ready for later. Without a chat server it runs in practice mode on your
own computer. Setup, costs and payments: [CHAT-SETUP.md](CHAT-SETUP.md).

## Two commentary writers

1. **Built-in (default, free):** a rule-based booth in `docs/booth.js` that reads each play and
   writes lines from the voice guide. No account needed.
2. **Claude (better):** fresh lines for every play, with memory of what the booth already said.
   Start the server with an Anthropic API key:

   ```
   # macOS / Linux
   ANTHROPIC_API_KEY=sk-ant-... npm start
   # Windows PowerShell
   $env:ANTHROPIC_API_KEY="sk-ant-..."; npm start
   ```

   Or sign in once with `ant auth login` and start with `BOOTH_ENGINE=claude npm start`.
   It uses `claude-opus-5-5` at low effort for speed; set `BOOTH_MODEL` to change it.
   If a Claude call fails, the page quietly switches to the built-in writer.

The top-right badge shows which writer is on.

## Where things live

| File | What it does |
| --- | --- |
| `server.js` | Serves the page, relays ESPN's feed, calls Claude |
| `docs/espn.js` | Reads ESPN's public scoreboard and play-by-play JSON |
| `lib/claude.js` | Prompt and request for Claude-written lines |
| `prompts/voice-guide.md` | The Pat and John voice guide both writers follow |
| `docs/booth.js` | Built-in writer: play parser and Pat/John lines |
| `docs/app.js` | Game picker, live polling, transcript, read-aloud |
| `test/` | A real (trimmed) game for offline testing |

## Testing offline

```
npm test                                  # built-in booth over the PIT at JAX sample game
node test/mock-espn.js &                  # fake ESPN feed with that game
ESPN_BASE=http://localhost:4001 npm start
MOCK_LIVE_UNTIL=10 node test/mock-espn.js # same, but "live": a new play every 5 seconds
```

## Notes

- The play-by-play comes from ESPN's public JSON feed (the one espn.com's gamecast uses). It is
  unofficial and has no key, so it could change without notice.
- All commentary is generated. It is written in the style of Summerall and Madden and is not real
  broadcast audio or real quotes.
