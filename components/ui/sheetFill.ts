/**
 * Shadows that carry a sheet's own colour past its bottom edge. In an iPhone Home
 * Screen app a fixed overlay can end ~34pt above the bottom of the screen (the
 * home-indicator strip) while the tab bar is still drawn there, so the tab labels
 * showed under every open sheet. Where the sheet does reach the edge, this falls
 * off-screen. A shadow, because the panels clip their children.
 */
export const SHEET_FILL = '0 48px 0 var(--c-card)'
/** The same, for a full-screen page on the canvas colour. */
export const PAGE_FILL = '0 48px 0 var(--c-canvas,#faf9f7)'
