// Copies the chat rules and Pat's callout writer from the site into the callout server,
// so the browser and the server always check messages the same way. Run before deploying:
//   npm run sync:supabase
import { copyFileSync } from 'node:fs';
for (const f of ['moderation.js', 'callout.js']) {
  copyFileSync(new URL(`../docs/${f}`, import.meta.url), new URL(`../supabase/functions/_shared/${f}`, import.meta.url));
  console.log(`copied docs/${f} -> supabase/functions/_shared/${f}`);
}
