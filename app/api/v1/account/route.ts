import { NextResponse, type NextRequest } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { createSupabaseAdminClient } from '@/lib/supabase-admin'
import { readJsonBody } from '@/lib/apiBody'

const normalize = (email: unknown) => (typeof email === 'string' ? email.trim().toLowerCase() : '')

// Deletes the caller's own account, at once and for good. Removing the auth user
// takes every row with it by foreign-key cascade (delete_account.test.sql).
//
// Whose account comes from getUser(), which asks Supabase Auth, so a session that
// was ended elsewhere cannot do this on the strength of an unexpired token. The
// typed email only has to match it: a tab still showing one account must not
// delete another that has signed in since.
//
// Another site cannot send this: the session cookie is SameSite=Lax, and a
// cross-origin DELETE needs a CORS preflight this app never grants.
export async function DELETE(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response

  const typed = normalize(parsed.body.confirm)
  if (!typed || typed !== normalize(user.email)) {
    return NextResponse.json({ error: 'The confirmation does not match this account' }, { status: 400 })
  }

  const admin = createSupabaseAdminClient()
  if (!admin) return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 })

  const { error } = await admin.auth.admin.deleteUser(user.id)
  if (error) {
    console.error('account: failed to delete account', error.message)
    return NextResponse.json({ error: 'Failed to delete account' }, { status: 500 })
  }

  // The account is gone either way; this only clears its cookies.
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  return new NextResponse(null, { status: 204 })
}
