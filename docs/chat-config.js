// Chat settings. Fill these in after creating the Supabase project (see CHAT-SETUP.md).
// Leave them empty and the chat runs in practice mode: it works, but only on this computer.
// The publishable (anon) key is safe to publish: the database's row rules decide what it can do.
export const SUPABASE_URL = 'https://whtjxglcazxzhspdepvn.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_hRrKTv7ZieAhpS2C4AGx5A_b8Z0dBCL';

// Sign-in methods shown on the login card. 'email' sends a one-tap sign-in link.
// Add 'google' after turning on the Google provider in Supabase.
export const SIGN_IN = ['email'];

// What an "Ask Pat" callout costs, in cents. 0 = free (preseason). The server has its own
// CALLOUT_PRICE_CENTS setting, and that one is what counts.
export const CALLOUT_PRICE_CENTS = 0;
