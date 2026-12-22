import { isAuthRetryableFetchError, isAuthSessionMissingError, type AuthError } from '@supabase/supabase-js'

export const MIN_PASSWORD_LENGTH = 8

/** Why Supabase refused a new password, as a key of the `auth` messages. */
export function passwordFailure(error: AuthError, sessionGone: string): string {
  if (isAuthSessionMissingError(error) || error.status === 401 || error.status === 403) return sessionGone
  if (isAuthRetryableFetchError(error)) return 'cannotConnect'
  if (error.status === 429) return 'tooManyRequests'
  if (error.code === 'same_password') return 'passwordSameAsOld'
  if (error.code === 'weak_password') return 'passwordTooWeak'
  return 'cannotUpdatePassword'
}
