// Studio voices: text-to-speech services that return audio, so the voice can go through
// the 80s booth mic in audio.js. Keys are kept only in this browser (localStorage) and sent
// only to the service itself.
//
// Providers:
//   azure       Microsoft Azure Speech (needs a Speech key + region)
//   elevenlabs  ElevenLabs (needs an API key)
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} },
};
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

// ---------------- Azure ----------------
// Pat: a deep, steady US baritone, slowed and lowered a touch. John: an excitable voice, a bit quicker.
const AZ_PAT = ['en-US-DavisNeural', 'en-US-GuyNeural', 'en-US-BrandonNeural', 'en-US-AndrewNeural', 'en-US-ChristopherNeural'];
const AZ_JOHN = ['en-US-TonyNeural', 'en-US-JasonNeural', 'en-US-SteffanNeural', 'en-US-EricNeural', 'en-US-RogerNeural'];
const AZ_STYLE = { PAT: ['newscast', 'calm', 'serious'], JOHN: ['excited', 'cheerful', 'shouting'] };
const AZ_PROSODY = { PAT: { rate: '-10%', pitch: '-9%' }, JOHN: { rate: '+6%', pitch: '-3%' } };

const azure = {
  label: 'Microsoft Azure',
  base: () => `https://${store.get('az-region') || 'eastus'}.tts.speech.microsoft.com/cognitiveservices`,
  headers: () => ({ 'Ocp-Apim-Subscription-Key': store.get('az-key') }),
  ready: () => !!store.get('az-key') && !!store.get('az-region'),
  styles: {},
  async voices() {
    const r = await fetch(`${this.base()}/voices/list`, { headers: this.headers() });
    if (!r.ok) throw new Error(r.status === 401 ? 'Azure did not accept that key and region.' : `Azure error ${r.status}`);
    const list = (await r.json()).filter((v) => v.Locale?.startsWith('en-'));
    for (const v of list) this.styles[v.ShortName] = v.StyleList || [];
    const pick = (names) => names.find((n) => list.some((v) => v.ShortName === n)) || list[0]?.ShortName;
    if (!store.get('az-voice-PAT')) store.set('az-voice-PAT', pick(AZ_PAT));
    if (!store.get('az-voice-JOHN')) store.set('az-voice-JOHN', pick(AZ_JOHN));
    return list.map((v) => ({ id: v.ShortName, name: `${v.DisplayName} (${v.Locale}, ${v.Gender})${v.StyleList?.length ? ' · styles' : ''}` }));
  },
  async synth(line) {
    const voice = store.get(`az-voice-${line.who}`);
    const style = (AZ_STYLE[line.who] || []).find((s) => (this.styles[voice] || []).includes(s));
    const p = AZ_PROSODY[line.who] || AZ_PROSODY.PAT;
    let inner = `<prosody rate="${p.rate}" pitch="${p.pitch}">${esc(line.text)}</prosody>`;
    if (style) inner = `<mstts:express-as style="${style}">${inner}</mstts:express-as>`;
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="en-US"><voice name="${esc(voice)}">${inner}</voice></speak>`;
    const r = await fetch(`${this.base()}/v1`, {
      method: 'POST',
      headers: { ...this.headers(), 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3' },
      body: ssml,
    });
    if (!r.ok) throw new Error(`Azure ${r.status}`);
    return r.arrayBuffer();
  },
};

// ---------------- ElevenLabs ----------------
const EL_PAT = ['Bill', 'Brian', 'George', 'Daniel', 'Adam'];
const EL_JOHN = ['Clyde', 'Arnold', 'Patrick', 'Callum', 'Josh'];
const EL_SETTINGS = {
  PAT: { stability: 0.72, similarity_boost: 0.8, style: 0.1, use_speaker_boost: true, speed: 0.9 },
  JOHN: { stability: 0.3, similarity_boost: 0.75, style: 0.55, use_speaker_boost: true, speed: 1.08 },
};
const elevenlabs = {
  label: 'ElevenLabs',
  ready: () => !!store.get('el-key'),
  async voices() {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': store.get('el-key') } });
    if (!r.ok) throw new Error(r.status === 401 ? 'ElevenLabs did not accept that key.' : `ElevenLabs error ${r.status}`);
    const { voices = [] } = await r.json();
    const pick = (names) => voices.find((v) => names.some((n) => v.name?.toLowerCase().startsWith(n.toLowerCase())))?.voice_id;
    if (!store.get('el-voice-PAT')) store.set('el-voice-PAT', pick(EL_PAT) || voices[0]?.voice_id);
    if (!store.get('el-voice-JOHN')) store.set('el-voice-JOHN', pick(EL_JOHN) || voices[1]?.voice_id);
    return voices.map((v) => ({ id: v.voice_id, name: [v.name, v.labels?.age, v.labels?.description].filter(Boolean).join(' · ') }));
  },
  async synth(line) {
    const voice = store.get(`el-voice-${line.who}`);
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': store.get('el-key'), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({ text: line.text, model_id: store.get('el-model') || 'eleven_multilingual_v2', voice_settings: EL_SETTINGS[line.who] || EL_SETTINGS.PAT }),
    });
    if (!r.ok) throw new Error(`ElevenLabs ${r.status}`);
    return r.arrayBuffer();
  },
};

const PROVIDERS = { azure, elevenlabs };
const prefix = { azure: 'az', elevenlabs: 'el' };

export const studio = {
  providers: PROVIDERS,
  provider: () => store.get('studio-provider'), // '' = browser voices
  setProvider: (p) => store.set('studio-provider', p),
  get: (k) => store.get(k),
  set: (k, v) => store.set(k, v),
  voiceKey: (who) => `${prefix[store.get('studio-provider')]}-voice-${who}`,
  active() { const p = PROVIDERS[this.provider()]; return p && p.ready() ? p : null; },
  chars: 0, // characters sent this session (what the services bill on)

  cache: new Map(),
  /** Audio for one line, as a cached promise so the next line can be fetched while this one plays. */
  audio(line) {
    const p = this.active();
    if (!p) return null;
    const k = `${this.provider()}|${store.get(this.voiceKey(line.who))}|${line.text}`;
    if (!this.cache.has(k)) {
      this.chars += line.text.length;
      const pr = p.synth(line);
      pr.catch(() => this.cache.delete(k));
      this.cache.set(k, pr);
      if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(k);
  },
};
