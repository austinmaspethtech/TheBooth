// Payment hook for "Ask Pat" callouts. Free for now.
//
// The order is: moderate first, then pay, then air. A callout that breaks the rules is turned down
// before anyone is charged, so there is nothing to refund.
//
// To start charging later, set CALLOUT_PRICE_CENTS (here and on the server) and fill in
// startCheckout() with a payment provider. See CHAT-SETUP.md, "Turning on payments".
import { CALLOUT_PRICE_CENTS } from './chat-config.js';

export const priceCents = () => CALLOUT_PRICE_CENTS;
export const isFree = () => CALLOUT_PRICE_CENTS <= 0;
export const priceLabel = () => (isFree() ? 'Free during preseason' : `$${(CALLOUT_PRICE_CENTS / 100).toFixed(2)}`);

/**
 * Collect payment for a callout the server already approved and is holding.
 * @param {{calloutId: string|number, amountCents: number}} order
 * @returns {Promise<{ok: boolean, reference?: string, error?: string}>}
 */
export async function startCheckout(order) {
  if (isFree() || !order.amountCents) return { ok: true, reference: 'free' };
  // Not built yet. A provider (Stripe Checkout, or PayPal Checkout with its Venmo button) opens here,
  // and its webhook tells the callout server the payment cleared. The server, not this page,
  // flips the callout to approved.
  return { ok: false, error: 'Payments are not switched on yet.' };
}
