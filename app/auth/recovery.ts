// The password-reset flow (#841): forgot-password → email → callback → reset-password.

/** What the email link comes back to. `flow` only decides where a dead link lands. */
export const RECOVERY_CALLBACK_PATH = '/auth/callback?flow=recovery'

/** The one place a dead link leads: it says so, and can send another. */
export const DEAD_LINK_PATH = '/auth/forgot-password?error=link'

export const RESET_PASSWORD_PATH = '/auth/reset-password'

/**
 * Marks that the current session came from a reset link, holding the id of the
 * account it was for. A signed-in session alone must not open the new-password
 * page: anyone at an unlocked screen has one of those.
 *
 * Not a secret and not HttpOnly — the page clears it once the password is saved.
 * It keeps the app's own flow honest; Supabase authorizes the change itself.
 */
export const RECOVERY_COOKIE = 'cairn-recovery'
export const RECOVERY_MAX_AGE_SECONDS = 30 * 60
