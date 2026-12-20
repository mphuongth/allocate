import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { ValidationError, validateAmount, validateDate, validateText } from '@/lib/validation'
import { readJsonBody } from '@/lib/apiBody'
import { addMonths, todayIso } from '@/lib/dates'

export async function GET() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: members, error } = await supabase
    .from('insurance_members')
    .select('member_id, member_name, relationship, annual_payment_vnd, monthly_premium_vnd, payment_date, coverage_type, last_payment_date, amount_saved_vnd, version, created_at, updated_at, insurance_savings(id, amount_saved_vnd, saved_date, created_at)')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: 'Failed to fetch members' }, { status: 500 })

  const membersWithTotals = (members ?? []).map((m) => {
    const savings = Array.isArray(m.insurance_savings) ? m.insurance_savings : []
    const total_saved_vnd = savings.reduce((sum: number, s: { amount_saved_vnd: number }) => sum + (s.amount_saved_vnd ?? 0), 0)
    return { ...m, total_saved_vnd }
  })

  return NextResponse.json({ members: membersWithTotals })
}

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await readJsonBody(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { member_name, relationship, annual_payment_vnd, payment_date, already_paid } = body

  let cleanName: string
  let cleanRelationship: string
  let cleanAnnual: number
  let cleanPaymentDate: string | null = null

  try {
    cleanName = validateText(member_name, 'member_name')
    cleanRelationship = validateText(relationship, 'relationship')
    cleanAnnual = validateAmount(annual_payment_vnd, 'annual_payment_vnd')
    if (cleanAnnual <= 0) throw new ValidationError('Annual payment must be greater than 0.')
    if (payment_date) cleanPaymentDate = validateDate(payment_date, 'payment_date')
    if (already_paid === true) {
      if (!cleanPaymentDate) throw new ValidationError('A payment date is required when the premium is already paid.')
      if (cleanPaymentDate > todayIso()) throw new ValidationError('A premium due in the future cannot be already paid.')
    }
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    throw e
  }

  // payment_date is the premium's DUE date. "Already paid" stores the member as
  // mark-paid would leave it: the payment on that date, the due date a year on.
  const dates = already_paid === true && cleanPaymentDate
    ? { payment_date: addMonths(cleanPaymentDate, 12), last_payment_date: cleanPaymentDate }
    : { payment_date: cleanPaymentDate }

  const { data: member, error } = await supabase
    .from('insurance_members')
    .insert({
      user_id: user.id,
      member_name: cleanName,
      relationship: cleanRelationship,
      annual_payment_vnd: cleanAnnual,
      ...dates,
    })
    .select()
    .single()

  if (error) return NextResponse.json({ error: 'Failed to create member' }, { status: 500 })
  return NextResponse.json(member, { status: 201 })
}
