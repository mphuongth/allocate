'use client'

// The month's savings challenge, in full — the step picker before one is
// chosen, and the day grid afterwards.
//
// Which of the two is showing follows `state.unitVnd`, NOT `state.challenge`.
// The step is known the instant it is pressed and the schedule is a pure
// function of it and the calendar, so the month is drawn before the POST
// answers. Keying off the server row instead is what made pressing a step feel
// like a dead button. The row still gates everything that needs its id: until it
// arrives, no day is tickable and neither the re-price nor the cancel is
// offered.
//
// The grid is the feature: thirty-odd cells, heaviest first, each one a button
// that says what that day asks for and whether it has been set aside. Showing
// the amount ON the cell rather than only the day number is what makes the
// schedule legible at a glance — the whole point of the picture this came from
// is that you can see the number shrinking.
//
// Every disabled state is derived from `view`, which mirrors the database's own
// rules (lib/savingsChallenge). A control the server would refuse is greyed out
// here instead, so the user meets the rule as a shape on screen rather than as
// an error toast.

import { useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, Lock } from 'lucide-react'
import { fmt, fmtCompact, fmtCompactNumber } from '@/lib/formatters'
import { CHALLENGE_GRACE_DAYS, CHALLENGE_UNITS_VND, challengeSchedule, challengeTotalVnd } from '@/lib/savingsChallenge'
import DeleteConfirm from '@/components/ui/DeleteConfirm'
import type { SavingsChallengeState } from '@/features/challenge/useSavingsChallenge'

const cardStyle: React.CSSProperties = {
  background: 'var(--c-card)',
  border: '1px solid var(--c-line)',
  borderRadius: 16,
  padding: 18,
}

export default function SavingsChallengeCard({
  year, month, state, folded = false,
}: {
  year: number
  month: number
  state: SavingsChallengeState
  /** Starts as its figures alone, with the calendar behind a button. */
  folded?: boolean
}) {
  const t = useTranslations('challenge')
  const locale = useLocale()
  const { challenge, unitVnd, view, loading, error, busy } = state
  const [open, setOpen] = useState(!folded)
  const [picking, setPicking] = useState(false)
  const [confirmingCancel, setConfirmingCancel] = useState(false)

  if (loading) {
    return (
      <section style={cardStyle} aria-busy="true">
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{t('title')}</h2>
        <div
          data-testid="challenge-skeleton"
          style={{ marginTop: 12, height: 96, borderRadius: 12, background: 'var(--c-card-2)' }}
        />
      </section>
    )
  }

  if (error) {
    return (
      <section style={cardStyle}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{t('title')}</h2>
        <p style={{ margin: '10px 0 12px', fontSize: 13, color: 'var(--c-muted)' }}>{t('loadError')}</p>
        <button onClick={state.reload} style={ghost}>{t('retry')}</button>
      </section>
    )
  }

  // ── nothing chosen yet ────────────────────────────────────────────────────
  //
  // A month that has already ended never gets the picker: starting a challenge
  // for a month you cannot tick a single day of would only create history that
  // did not happen.
  if (unitVnd === null) {
    return (
      <section style={cardStyle}>
        <Header title={t('title')} subtitle={view.isCurrentMonth ? t('pickPrompt') : t('monthClosedEmpty')} />
        {view.isCurrentMonth && !open && <FoldButton open={false} label={t('openSteps')} onClick={() => setOpen(true)} />}
        {view.isCurrentMonth && open && (
          <StepChoices busy={busy} onPick={next => state.start(next)} year={year} month={month} fromDay={view.today ?? 1} t={t} />
        )}
        {view.isCurrentMonth && <TrackerNote t={t} />}
      </section>
    )
  }

  // Everything that needs the row's id waits for the row. The gap is one round
  // trip on a month with nothing ticked in it yet, so the only controls it
  // withholds are ones that would have nothing to act on.
  const confirmed = challenge !== null
  const canEditStep = confirmed && view.isCurrentMonth && !view.locked

  return (
    <section style={cardStyle}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px 12px' }}>
        <Header
          title={t('title')}
          subtitle={view.startDay > 1
            ? t('stepOfFrom', { step: fmt(unitVnd), day: view.startDay })
            : t('stepOf', { step: fmt(unitVnd), total: fmt(view.targetVnd) })}
        />
        {open && confirmed && view.isCurrentMonth && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {canEditStep ? (
              <button onClick={() => setPicking(p => !p)} disabled={busy} style={ghost}>
                {t('changeStep')}
              </button>
            ) : (
              // The lock is the feature, so it is stated rather than implied by a
              // missing button.
              <span
                data-testid="challenge-lock"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
                  fontSize: 11.5, color: 'var(--c-muted)', border: '1px solid var(--c-line)',
                  borderRadius: 999, padding: '4px 9px',
                }}
              >
                <Lock size={11} strokeWidth={2.2} />
                {t('locked')}
              </span>
            )}
            <button onClick={() => setConfirmingCancel(true)} disabled={busy} style={ghost}>
              {t('cancelChallenge')}
            </button>
          </div>
        )}
      </div>

      {picking && canEditStep && (
        <StepChoices
          busy={busy}
          current={unitVnd}
          year={year}
          month={month}
          fromDay={view.startDay}
          t={t}
          // Closed on the press, not on the answer: the new step is already on
          // screen by then, and holding the picker open over a round trip is
          // the same stall the start path had.
          onPick={next => { setPicking(false); void state.restep(next) }}
        />
      )}

      {confirmingCancel && confirmed && view.isCurrentMonth && (
        <DeleteConfirm
          variant="modal"
          testIdPrefix="challenge"
          title={t('confirmCancelTitle')}
          description={view.checkedCount > 0
            ? t('confirmCancelTicked', { count: view.checkedCount, amount: fmt(view.savedVnd) })
            : t('confirmCancel')}
          cancelLabel={t('keep')}
          confirmLabel={t('cancelChallenge')}
          deletingLabel={t('cancelling')}
          deleting={busy}
          onCancel={() => setConfirmingCancel(false)}
          // Closed on a failure too: the hook reports it and reads the month again.
          onConfirm={async () => { await state.abandon(); setConfirmingCancel(false); setPicking(false) }}
        />
      )}

      <Progress view={view} t={t} />
      <TrackerNote t={t} />
      {folded && <FoldButton open={open} label={t(open ? 'closeCalendar' : 'openCalendar')} onClick={() => { setOpen(!open); setPicking(false) }} />}

      {open && view.startDay > 1 && (
        <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
          {t('startNote', { day: view.startDay })}
        </p>
      )}

      {/* Last month, still open for a few days: say until when, so the grace
          reads as a deadline to catch up by rather than as the month never
          having closed. */}
      {confirmed && view.inGrace && (
        <p data-testid="challenge-grace" style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>
          {t('graceNote', { day: CHALLENGE_GRACE_DAYS, month: (month % 12) + 1 })}
        </p>
      )}

      {open && <div
        role="group"
        aria-label={t('daysLabel')}
        style={{
          marginTop: 14,
          display: 'grid',
          // Cells size themselves, so one rule serves the narrow phone column
          // and the wide desktop panel without a viewport branch.
          gridTemplateColumns: 'repeat(auto-fill, minmax(66px, 1fr))',
          gap: 6,
        }}
      >
        {view.schedule.map(({ day, amountVnd }) => {
          const ticked = state.days.includes(day)
          // A ticked day stays pressable all month (and through last month's
          // grace days) so a mistake can be undone; an unticked one waits for
          // its turn.
          const open = view.isCurrentMonth || view.inGrace
          const enabled = confirmed && open && (ticked || view.canTick(day))
          // Before the user joined: neither owed nor missed, only extra if ticked.
          const extra = day < view.startDay
          return (
            <button
              key={day}
              type="button"
              aria-pressed={ticked}
              aria-label={t(extra ? 'extraDayLabel' : 'dayLabel', { day, amount: fmt(amountVnd) })}
              disabled={!enabled}
              onClick={() => state.toggleDay(day)}
              style={{
                position: 'relative',
                padding: '7px 4px 6px',
                borderRadius: 10,
                border: `1px ${extra && !ticked ? 'dashed' : 'solid'} ${ticked ? 'var(--c-accent, #10B981)' : 'var(--c-line)'}`,
                background: ticked ? 'var(--c-accent-soft, rgba(16,185,129,0.12))' : 'var(--c-card-2)',
                color: enabled || ticked ? 'var(--c-ink)' : 'var(--c-muted)',
                opacity: enabled || ticked ? 1 : 0.55,
                cursor: enabled ? 'pointer' : 'default',
                fontFamily: 'inherit',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
              }}
            >
              <span style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1 }}>{day}</span>
              <span style={{ fontSize: 12, fontWeight: 600, lineHeight: 1.1 }}>{fmtCompactNumber(amountVnd, locale)}</span>
              {extra && <span style={{ fontSize: 11, color: 'var(--c-muted)', lineHeight: 1.1 }}>{t('extraDay')}</span>}
              {ticked && (
                <Check
                  size={11}
                  strokeWidth={3}
                  aria-hidden
                  style={{ position: 'absolute', top: 3, right: 3, color: 'var(--c-accent, #10B981)' }}
                />
              )}
            </button>
          )
        })}
      </div>}
    </section>
  )
}

function FoldButton({ open, label, onClick }: { open: boolean; label: string; onClick: () => void }) {
  return <button type="button" aria-expanded={open} onClick={onClick} style={{ ...ghost, marginTop: 12, minHeight: 44, width: '100%', justifyContent: 'center' }}>{label}</button>
}

function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div style={{ minWidth: 0 }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</h2>
      <p style={{ margin: '3px 0 0', fontSize: 12.5, color: 'var(--c-muted)' }}>{subtitle}</p>
    </div>
  )
}

// Said on the card because the total looks like a balance, and is not one.
function TrackerNote({ t }: { t: ReturnType<typeof useTranslations<'challenge'>> }) {
  return <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>{t('trackerNote')}</p>
}

function Progress({
  view, t,
}: {
  view: SavingsChallengeState['view']
  t: ReturnType<typeof useTranslations<'challenge'>>
}) {
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <strong style={{ fontSize: 17, fontWeight: 700 }}>{fmt(view.savedVnd)}</strong>
        <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>
          {t('ofTarget', { target: fmt(view.targetVnd), done: view.checkedCount, days: view.totalDays })}
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={Math.round(view.pct)}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{ marginTop: 7, height: 7, borderRadius: 999, background: 'var(--c-card-2)', overflow: 'hidden' }}
      >
        <div
          style={{
            width: `${Math.min(100, view.pct)}%`, height: '100%',
            background: 'var(--c-accent, #10B981)', borderRadius: 999,
          }}
        />
      </div>
      {/* Measured against the days that have PASSED, not the whole month — see
          challengeMonthState. Telling someone on the 2nd that they are 400k
          behind is both untrue and the fastest way to make them stop. */}
      <p style={{ margin: '7px 0 0', fontSize: 12, color: view.behindVnd > 0 ? 'var(--c-warn, #b7791f)' : 'var(--c-muted)' }}>
        {view.behindVnd > 0 ? t('behind', { amount: fmt(view.behindVnd) }) : t('onTrack')}
      </p>
    </div>
  )
}

function StepChoices({
  busy, current, year, month, fromDay, t, onPick,
}: {
  busy: boolean
  current?: number
  year: number
  month: number
  /** The first day the pick counts from — a month joined late is worth less. */
  fromDay: number
  t: ReturnType<typeof useTranslations<'challenge'>>
  onPick: (unitVnd: number) => void
}) {
  const locale = useLocale()
  const id = useId()
  return (
    <>
      <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--c-muted)' }}>{t('stepExplain')}<span className="hidden md:inline"> {t('stepExplainDays')}</span></p>
      <div
        role="group"
        aria-label={t('pickPrompt')}
        style={{
          marginTop: 12,
          display: 'grid',
          // Ten options rather than three, so they size themselves the way the day
          // grid does — two or three to a row on a phone, more on a desktop panel —
          // instead of a fixed column count that would squeeze the month total out
          // of the narrow case.
          gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))',
          gap: 8,
        }}
      >
        {CHALLENGE_UNITS_VND.map(unitVnd => {
          // The month's real total, not a generic one: it is what actually differs
          // between a 28-day February and a 31-day October, and it is the figure
          // the choice really turns on — 1,000 a step and 10,000 a step are two
          // orders of magnitude apart by the end of the month.
          const total = challengeTotalVnd(year, month, unitVnd, fromDay)
          const chosen = unitVnd === current
          const firstDays = challengeSchedule(year, month, unitVnd).slice(fromDay - 1, fromDay + 2)
          const lastDay = firstDays[firstDays.length - 1].day
          const firstDaysText = t('stepFirstDays', {
            days: lastDay > fromDay ? `${fromDay}–${lastDay}` : fromDay,
            amounts: firstDays.map(d => fmtCompactNumber(d.amountVnd, locale)).join(', '),
          })
          return (
            <button
              key={unitVnd}
              type="button"
              disabled={busy || chosen}
              aria-current={chosen}
              aria-describedby={`${id}-${unitVnd}`}
              aria-label={t(fromDay > 1 ? 'stepLabelFrom' : 'stepLabel', { step: fmt(unitVnd), total: fmt(total), day: fromDay })}
              onClick={() => onPick(unitVnd)}
              style={{
                padding: '10px 6px', borderRadius: 12, cursor: busy ? 'default' : 'pointer',
                border: `1px solid ${chosen ? 'var(--c-accent, #10B981)' : 'var(--c-line)'}`,
                background: chosen ? 'var(--c-accent-soft, rgba(16,185,129,0.12))' : 'var(--c-card-2)',
                color: 'var(--c-ink)', fontFamily: 'inherit',
              }}
            >
              <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700 }}>{fmt(unitVnd)}</span>
              <span style={{ display: 'block', marginTop: 3, fontSize: 11, color: 'var(--c-muted)' }}>
                {t(fromDay > 1 ? 'stepTotalFrom' : 'stepTotal', { total: fmtCompact(total, locale), day: fromDay })}
              </span>
              {/* On a phone ten of these made the picker a screen and a half tall (screen readers still get it). */}
              <span id={`${id}-${unitVnd}`} className="hidden md:block" style={{ marginTop: 3, fontSize: 11, color: 'var(--c-muted)' }}>
                {firstDaysText}
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}

const ghost: React.CSSProperties = {
  padding: '6px 10px', borderRadius: 9, border: '1px solid var(--c-line)',
  background: 'var(--c-card)', color: 'var(--c-ink)', fontSize: 12, fontWeight: 500,
  cursor: 'pointer', fontFamily: 'inherit',
}
