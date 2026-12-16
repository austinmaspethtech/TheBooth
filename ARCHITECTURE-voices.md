# Voicing each game once, for every viewer

## Today (testing)

Each viewer's browser writes the booth lines and, when studio voices are on, sends each line to
Azure or ElevenLabs with **that viewer's own key**. Fine for you trying voices. Not for the public:
every viewer would need a key, and a game voiced for 1,000 viewers would be billed 1,000 times.

## Target: one booth per game, broadcast to everyone

```
ESPN feed ──> Booth worker (one per live game) ──> lines + audio files ──> storage/CDN
                 │  writes Pat/John lines (Claude)                          │
                 │  voices each line once (Azure / ElevenLabs, key here)    │
                 └─ appends to the game's "call sheet" ─────────────────────┘
                                                                              │
Viewers' browsers  <── poll call sheet (JSON), play the same audio files ─────┘
```

1. **Booth worker.** A small scheduled job (Cloudflare Worker with a cron trigger, or any small
   server) wakes every ~5 seconds for each live game, reads ESPN, and for each new play:
   - writes the Pat/John lines (Claude, so the commentary is the same for everyone),
   - sends each line to the TTS service **once**, with the key kept on the worker,
   - stores the audio file (e.g. Cloudflare R2: `games/{id}/{seq}-{n}.mp3`) and appends
     `{seq, who, text, audio}` to `games/{id}/call.json`.
2. **Viewers.** The page polls `call.json` (cheap, cached at the edge) and plays the same mp3s
   through the 80s mic filter and crowd bed that already run in the browser. No keys in the page.
3. **Replays** of finished games play from the stored files, so replays cost nothing more.
4. **Live chat callouts** ("Ask Pat") are voiced the same way: one synthesis per approved message,
   shared with everyone watching.

## Cost under this design

Cost scales with **games voiced**, not viewers. One game is roughly 30,000 to 40,000 characters.

| Coverage | Games / month (season) | Characters / month | Azure | ElevenLabs (expressive) |
| --- | --- | --- | --- | --- |
| One featured game a week | ~4 | ~160K | free tier | ~$13 (Starter + a little) or Creator $22 |
| Prime-time games (Thu, Sun night, Mon) | ~13 | ~520K | about free tier | Creator/Pro, ~$40-50 |
| Every game | ~65-70 | ~2.6M | pay-as-you-go beyond 0.5M free | Pro/Scale, ~$200 |

Worker, storage and bandwidth for this size fit inside Cloudflare's free or $5/month tiers.
Prices are list prices as of Dec 2026; check the providers' pricing pages before committing.
