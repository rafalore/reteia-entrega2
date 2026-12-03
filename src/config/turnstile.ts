/**
 * Cloudflare Turnstile — sitekey público compartido (válido para
 * comway.com.ar y comway.com.py). Es PÚBLICO por diseño: va en HTML.
 * El secret correspondiente vive server-side en ~/.env como TURNSTILE_SECRET_KEY.
 */
export const TURNSTILE_SITEKEY = '0x4AAAAAABxiX_oeSzZK0pdi';
export const TURNSTILE_API_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
/** SHA-384 del bundle de Turnstile. Regenerar con scripts/update-sri.sh cuando Cloudflare actualice. */
export const TURNSTILE_SCRIPT_SRI = 'sha384-Q2R+srGBPxYVZ2inw+3Cv1GgeO0iAfvz3Z++eFytIgfjvEu+C8QBPTIvi9iKoxwm';
