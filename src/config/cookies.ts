/**
 * cookies.ts — Build-time flag for the site cookie-consent banner.
 *
 * `PUBLIC_COOKIES_BANNER_ENABLED` (default OFF) controls whether
 * <CookiesBanner /> mounts at all. Argentina's Ley 25.326 does not mandate
 * an explicit opt-in banner for first-party / strictly-necessary cookies,
 * so the banner ships OFF and the owner turns it on when analytics or
 * marketing pixels enter the mix (it wires GA4 Consent Mode v2).
 *
 * OFF = zero banner markup, zero consent JS, zero gtag stub in the page.
 */

export const COOKIES_BANNER_ENABLED = ['1', 'true', 'yes', 'on'].includes(
  String(import.meta.env.PUBLIC_COOKIES_BANNER_ENABLED ?? '')
    .trim()
    .toLowerCase(),
);
