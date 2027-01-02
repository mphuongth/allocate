import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getSessionUser } from '@/lib/sessionUser'
import { AuthLayout } from '../AuthLayout'
import { DEAD_LINK_PATH, RECOVERY_COOKIE } from '../recovery'
import { ResetPasswordForm } from './ResetPasswordForm'

export default async function ResetPasswordPage() {
  // The marker first: without one there is no reason to read the session, and
  // reading an expired one here would spend its refresh token on a page that
  // cannot store the replacement.
  const recoveringId = (await cookies()).get(RECOVERY_COOKIE)?.value
  if (!recoveringId) redirect(DEAD_LINK_PATH)

  const user = await getSessionUser(await createSupabaseServerClient()).catch(() => null)
  if (user?.id !== recoveringId) redirect(DEAD_LINK_PATH)

  return (
    <AuthLayout>
      <ResetPasswordForm userId={user.id} email={user.email} />
    </AuthLayout>
  )
}
