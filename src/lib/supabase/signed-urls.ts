/**
 * How long signed Storage URLs stay valid, per audience. A page that is left open past
 * its lifetime shows broken images until the next refresh, so the lifetime follows how
 * long that audience keeps the page open, not how sensitive the media is (the buckets
 * stay private; every URL is still signed per request).
 */

/** Judges open their invite link briefly while scoring. */
export const JUDGE_SIGNED_URL_SECONDS = 60 * 60

/** The Host keeps the dashboard open for the whole event (Setup through Reveal). */
export const HOST_SIGNED_URL_SECONDS = 6 * 60 * 60

/** The Reveal player runs on a screen for the duration of the presentation. */
export const REVEAL_SIGNED_URL_SECONDS = 4 * 60 * 60
