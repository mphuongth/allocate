import { Document, Page, View, Text, StyleSheet, Font } from '@react-pdf/renderer'
import { Fragment } from 'react'
import path from 'path'
import enMessages from '@/messages/en.json'
import viMessages from '@/messages/vi.json'
import type { DashboardData, DebtData } from '@/features/dashboard/contracts'
import { fmt, fmtNav, fmtPct } from '@/lib/formatters'
import { formatBusinessDate } from '@/lib/dates'
import { goalCompletion } from '@/lib/finishGoal'
import type { Profit } from '@/lib/profit'
import { lifetimeGainLabel } from '@/lib/profitLabels'
import { fmtProgressPct } from '@/lib/goalProgress'
import { assetTypeName } from '@/lib/assetTypeName'
import { unallocatedSummary, type UnallocatedHolding } from '@/lib/unallocatedSummary'
import { goalHoldingsSummary } from '@/lib/goalHoldingsSummary'
import type { ReportTransactions } from '@/lib/reportTransactions'
import { reportAllocation, type AllocationKind } from '@/lib/reportAllocation'
import { fmtFundUnits, fundUnitRule } from '@/lib/fundUnits'

Font.register({
  family: 'Roboto',
  fonts: [
    { src: path.join(process.cwd(), 'public/fonts/Roboto-Regular.woff'), fontWeight: 'normal' },
    { src: path.join(process.cwd(), 'public/fonts/Roboto-Bold.woff'), fontWeight: 'bold' },
  ],
})

/**
 * Await this before rendering. The font library remembers each glyph the first
 * time it meets it. One it meets as a part of another (the d in ₫, the e in ế) is
 * remembered without its letter, and is then left out of every later report this
 * server process prints. Asking for every letter by its code first avoids that.
 */
export async function loadReportFonts(): Promise<void> {
  for (const fontWeight of [400, 700]) {
    const descriptor = { fontFamily: 'Roboto', fontWeight }
    await Font.load(descriptor)
    const font = Font.getFont(descriptor).data
    if (font && 'characterSet' in font) font.characterSet.forEach((code: number) => font.glyphForCodePoint(code))
  }
}

const labels = {
  vi: {
    title: 'Cairn — Báo cáo danh mục',
    owner: 'Chủ tài khoản',
    exportedAt: 'Xuất lúc',
    timezone: 'giờ Việt Nam',
    page: 'Trang',
    scopeNote: 'Báo cáo này chỉ gồm tài sản và nợ, không gồm bảo hiểm và kế hoạch tháng.',
    netWorthSection: 'Tổng quan tài sản',
    contributed: 'Vốn góp thực tế',
    goalContributed: 'Vốn đưa vào mục tiêu',
    withdrawn: 'Số tiền đã rút khỏi danh mục',
    goalWithdrawn: 'Đã chuyển ra khỏi mục tiêu',
    costHeld: 'Giá vốn còn nắm giữ',
    realized: 'Trong đó, lãi/lỗ đã thực hiện',
    unrealized: 'Lãi/lỗ đang giữ (chưa thực hiện)',
    totalProfit: lifetimeGainLabel(true),
    profitNote: 'Tỷ lệ = lãi/lỗ từ trước đến nay chia cho vốn góp, không phải lãi suất theo năm. Bán một khoản để mua khoản khác không tính là vốn mới. Lãi/lỗ của từng tài sản bên dưới chỉ tính trên phần đang giữ.',
    totalInvested: 'Tổng đầu tư',
    currentValue: 'Giá trị hiện tại',
    profitLoss: 'Lãi / Lỗ',
    liabilities: 'Nợ',
    lentOut: 'Đang cho vay',
    netWorth: 'Tài sản ròng',
    assetSection: 'Phân bổ tài sản',
    units: 'CCQ',
    rate: 'Lãi suất',
    perYear: 'năm',
    matures: 'Đáo hạn',
    deadline: 'Hạn',
    noAssets: 'Không có tài sản đang theo dõi',
    goalsSection: 'Mục tiêu tiết kiệm',
    invested: 'Vốn đã góp',
    target: 'Mục tiêu',
    complete: 'hoàn thành',
    noTarget: 'Không có mục tiêu',
    completed: 'Đã hoàn thành',
    completionValue: 'Giá trị khi hoàn thành',
    spentForGoal: 'Đã chi cho mục tiêu',
    progressValue: 'Giá trị tính tiến độ',
    holdings: 'Tài sản trong mục tiêu',
    recurringSavings: 'Tiết kiệm định kỳ',
    unallocatedSection: 'Đầu tư chưa phân bổ',
    name: 'Tên',
    term: 'Kỳ hạn',
    months: 'tháng',
    paid: 'Đã trả',
    loanInterestNote: 'Số còn phải thu gồm cả lãi. Tài sản ở trên chỉ tính phần gốc chưa thu.',
    historySection: 'Lịch sử giao dịch',
    holdingName: 'Tên khoản',
    total: 'Tổng cộng',
    footer: 'Báo cáo được tạo bởi Cairn',
  },
  en: {
    title: 'Cairn — Portfolio Report',
    owner: 'Account holder',
    exportedAt: 'Exported at',
    timezone: 'Vietnam time',
    page: 'Page',
    scopeNote: 'This report covers assets and debts only. It does not include insurance or the monthly plan.',
    netWorthSection: 'Net Worth Overview',
    contributed: 'Money put in',
    goalContributed: 'Money put into this goal',
    withdrawn: 'Taken out of the portfolio',
    goalWithdrawn: 'Taken out of this goal',
    costHeld: 'Cost of what is held',
    realized: 'Of which realised gain/loss',
    unrealized: 'Gain/loss on what is held (unrealised)',
    totalProfit: lifetimeGainLabel(false),
    profitNote: 'Percentage = gain/loss since the start divided by money put in, not a yearly rate. Selling one asset to buy another is not new money. The gain or loss of each asset below is on what is still held.',
    totalInvested: 'Total Invested',
    currentValue: 'Current Value',
    profitLoss: 'Profit / Loss',
    liabilities: 'Liabilities',
    lentOut: 'Lent out',
    netWorth: 'Net Worth',
    assetSection: 'Asset Allocation',
    units: 'units',
    rate: 'Interest',
    perYear: 'year',
    matures: 'Matures',
    deadline: 'Deadline',
    noAssets: 'No tracked assets',
    goalsSection: 'Savings Goals',
    invested: 'Invested',
    target: 'Target',
    complete: 'complete',
    noTarget: 'No target set',
    completed: 'Completed',
    completionValue: 'Value at completion',
    spentForGoal: 'Spent for this goal',
    progressValue: 'Value counted toward progress',
    holdings: 'Holdings in this goal',
    recurringSavings: 'Recurring savings',
    unallocatedSection: 'Unallocated Investments',
    name: 'Name',
    term: 'Term',
    months: 'months',
    paid: 'Paid',
    loanInterestNote: 'What is still to receive includes interest. The assets above count only the principal not yet back.',
    historySection: 'Transaction history',
    holdingName: 'Holding',
    total: 'Total',
    footer: 'Report generated by Cairn',
  },
} as const

type Locale = keyof typeof labels

const styles = StyleSheet.create({
  page: { fontFamily: 'Roboto', fontWeight: 'normal', fontSize: 10, padding: 40, paddingBottom: 56, color: '#202a33' },
  header: { marginBottom: 24 },
  title: { fontSize: 18, fontWeight: 'bold', marginBottom: 4 },
  subtitle: { fontSize: 10, color: '#59636b' },
  note: { marginTop: 3 },
  section: { marginBottom: 20 },
  sectionTitle: { fontSize: 12, fontWeight: 'bold', marginBottom: 8, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: '#e3e1d9' },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
  label: { color: '#59636b' },
  value: { fontWeight: 'bold' },
  allocationLabel: { flex: 1 },
  allocationPercentage: { width: 60, textAlign: 'right', color: '#59636b' },
  allocationValue: { width: 140, textAlign: 'right', fontWeight: 'bold' },
  allocationTotal: { borderTopWidth: 1, borderTopColor: '#e3e1d9', paddingTop: 5 },
  positive: { color: '#08795b' },
  negative: { color: '#b42332' },
  goalCard: { padding: 10, marginBottom: 8, backgroundColor: '#f7f6f2', borderRadius: 4 },
  goalName: { fontSize: 11, fontWeight: 'bold', marginBottom: 6 },
  terms: { marginBottom: 5 },
  indent: { paddingLeft: 8 },
  holdingsTitle: { fontWeight: 'bold', marginTop: 6, marginBottom: 4 },
  holding: { marginBottom: 4 },
  holdingName: { flex: 1, paddingRight: 12 },
  tableHeader: { flexDirection: 'row', paddingBottom: 4, marginBottom: 5, borderBottomWidth: 1, borderBottomColor: '#e3e1d9' },
  tableRow: { flexDirection: 'row', marginBottom: 5 },
  nameCell: { flex: 1, paddingRight: 12 },
  right: { textAlign: 'right' },
  pageNumber: { textAlign: 'right' },
  footer: { position: 'absolute', bottom: 30, left: 40, right: 40, textAlign: 'center', color: '#59636b', fontSize: 8 },
})

// Card heights in points, from the styles above. The PDF engine CLIPS a block that
// may not wrap and is taller than the page, so a card is only kept whole when it
// surely fits: the estimate errs high, and a card it calls too tall may break
// between holdings instead.
const PAGE_ROOM = 740
const LINE = 12
const ROW = LINE + 5
// A name has some 370pt; 330 leaves room for lines that break early.
const NAME_WIDTH = 330

function nameHeight(name: string) {
  const width = [...name].reduce((sum, char) => sum + (/[a-ln-vx-zà-ỹđ0-9 .,]/.test(char) ? 6 : 9), 0)
  return Math.max(1, Math.ceil(width / NAME_WIDTH)) * LINE
}

function cardHeight(title: string, labelRows: number, holdingNames: string[]) {
  const holdings = holdingNames.reduce((sum, name) => sum + nameHeight(name) + 5 + ROW + 4, 0)
  return 28 + nameHeight(title) * 1.2 + 6 + labelRows * ROW + (holdingNames.length ? 22 : 0) + holdings
}

/** A percentage already written with a dot, as the report's language writes it. */
function localizePct(text: string, locale: Locale) {
  return locale === 'vi' ? text.replace('.', ',') : text
}

/** "+₫ 200.000 (+20,00%)" — the sign is on the amount, fmtPct carries its own. */
function profitText(profitLoss: number, percentage: number, locale: Locale) {
  return `${profitLoss >= 0 ? '+' : ''}${fmt(profitLoss)} (${localizePct(fmtPct(percentage), locale)})`
}

function ProfitText({ value, formatted }: { value: number; formatted: string }) {
  return <Text style={value >= 0 ? styles.positive : styles.negative}>{formatted}</Text>
}

/** "2027-04-01" → "01/04/2027", "2028-06" → "06/2028". */
const plainDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

/** "1.000 CCQ · NAV ₫ 30.000,00", or "Lãi suất 6%/năm · Đáo hạn 01/04/2027". */
function termsText({ fund, deposit }: UnallocatedHolding, locale: Locale) {
  const l = labels[locale]
  if (fund) return `${fmtFundUnits(fund.units, fundUnitRule(fund))} ${l.units} · NAV ${fmtNav(fund.nav)}`
  return [
    deposit?.interestRate != null && `${l.rate} ${localizePct(`${Number(deposit.interestRate.toFixed(2))}%`, locale)}/${l.perYear}`,
    deposit?.expiryDate && `${l.matures} ${plainDate(deposit.expiryDate)}`,
  ].filter(Boolean).join(' · ')
}

// The engine prints a line break in a note as one, which the card heights do not count.
const oneLine = (text: string) => text.replace(/\s+/g, ' ')

// A word longer than a line is broken; the engine would run it off the page.
const hyphenate = (word: string | null) => word?.match(/.{1,30}/gu) ?? []

function HoldingRow({ name, terms, value, profitLoss, formattedProfit }: { name: string; terms: string; value: string; profitLoss: number; formattedProfit: string }) {
  return (
    <View style={styles.holding} wrap={false}>
      <View style={styles.row}>
        <Text style={styles.holdingName} hyphenationCallback={hyphenate}>{oneLine(name)}</Text>
        <Text style={styles.value}>{value}</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>{terms || ' '}</Text>
        <ProfitText value={profitLoss} formatted={formattedProfit} />
      </View>
    </View>
  )
}

function LabelRow({ label, value, profitValue }: { label: string; value: string; profitValue?: number }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      {profitValue !== undefined
        ? <ProfitText value={profitValue} formatted={value} />
        : <Text style={styles.value}>{value}</Text>
      }
    </View>
  )
}

const signedVnd = (value: number) => `${Math.round(value) > 0 ? '+' : ''}${fmt(value)}`

/** The total, taken apart: made already, on paper, and on how much money. */
function ProfitRows({ profit, total, percentage, locale, goal = false }: { profit?: Profit; total: number; percentage: number; locale: Locale; goal?: boolean }) {
  const l = labels[locale]
  if (!profit) return <LabelRow label={l.profitLoss} value={profitText(total, percentage, locale)} profitValue={total} />
  return (
    <>
      <LabelRow label={goal ? l.goalContributed : l.contributed} value={fmt(profit.contributed)} />
      {Math.round(profit.withdrawn) > 0 && <LabelRow label={goal ? l.goalWithdrawn : l.withdrawn} value={fmt(profit.withdrawn)} />}
      <LabelRow label={l.costHeld} value={fmt(profit.costHeld)} />
      <LabelRow label={l.totalProfit} value={profitText(total, percentage, locale)} profitValue={total} />
      <LabelRow label={l.realized} value={signedVnd(profit.realized)} profitValue={profit.realized} />
      <LabelRow label={l.unrealized} value={signedVnd(profit.unrealized)} profitValue={profit.unrealized} />
      {!goal && <Text style={styles.note}>{l.profitNote}</Text>}
    </>
  )
}

function AllocationLine({ label, percentage, value, isTotal = false }: { label: string; percentage: string; value: string; isTotal?: boolean }) {
  return (
    <View style={isTotal ? [styles.row, styles.allocationTotal] : styles.row}>
      <Text style={isTotal ? [styles.allocationLabel, styles.value] : [styles.allocationLabel, styles.label]}>{label}</Text>
      <Text style={styles.allocationPercentage}>{percentage}</Text>
      <Text style={styles.allocationValue}>{value}</Text>
    </View>
  )
}

interface PortfolioReportProps {
  data: DashboardData
  locale?: string
  /** The account's name, or its email when it has none. */
  ownerName?: string
  transactions?: ReportTransactions
}

type Column = { label: string; /** In points; the one column without a width takes the rest. */ width?: number; right?: boolean }

/** Column titles repeat on every page the table reaches; a row never splits. */
function Table({ columns, rows, total }: { columns: Column[]; rows: { id: string; cells: string[] }[]; total?: string[] }) {
  const cell = (c: Column) => [c.width ? { width: c.width } : styles.nameCell, ...(c.right ? [styles.right] : [])]
  const line = (cells: string[], extra: (typeof styles)[keyof typeof styles][] = []) => cells.map((text, i) => (
    <Text key={columns[i].label} style={[...cell(columns[i]), ...extra]} hyphenationCallback={hyphenate}>{oneLine(text)}</Text>
  ))
  return (
    <>
      <View style={styles.tableHeader} fixed>{line(columns.map((c) => c.label), [styles.label])}</View>
      {rows.map((row) => <View key={row.id} style={styles.tableRow} wrap={false}>{line(row.cells)}</View>)}
      {total && <View style={[styles.tableRow, styles.allocationTotal]} wrap={false}>{line(total, [styles.value])}</View>}
    </>
  )
}

export function PortfolioReport({ data, locale = 'vi', ownerName, transactions }: PortfolioReportProps) {
  const loc: Locale = (locale as Locale) in labels ? (locale as Locale) : 'vi'
  const l = labels[loc]
  const isVi = loc === 'vi'
  const { netWorth, goals, byType } = data
  // Rendered on the server (UTC), so the zone has to be explicit or the PDF prints
  // yesterday while its own filename says today (#591).
  const dateLocale = loc === 'vi' ? 'vi-VN' : 'en-GB'
  const generatedDate = formatBusinessDate(dateLocale)
  const exportedAt = formatBusinessDate(dateLocale, {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })

  const mutualFundsTotal = [
    ...data.goals.flatMap((g) => g.funds),
    ...data.unallocated.funds,
  ].reduce((sum, f) => sum + f.currentValue, 0)

  // Everything inside the current value, so the rows add up to it. Debts are not
  // part of it — they come off afterwards, in the overview above.
  const allocation = reportAllocation(
    { funds: mutualFundsTotal, bank: byType.bank, gold: byType.gold, stock: byType.stock, lent: netWorth.totalLent ?? 0 },
    netWorth.currentValue,
  )
  const allocationLabels: Record<AllocationKind, string> = {
    funds: assetTypeName('fund', isVi), bank: assetTypeName('bank', isVi), gold: assetTypeName('gold', isVi), stock: assetTypeName('stock', isVi), lent: l.lentOut,
  }

  const app = isVi ? viMessages : enMessages
  const debts = data.debts ?? []
  const loans = data.loansGiven ?? []
  const amountColumns = (paid: string, left: string): Column[] => [
    { label: l.name }, { label: l.term, width: 70 }, { label: paid, width: 110, right: true }, { label: left, width: 110, right: true },
  ]
  const debtPaid = (d: DebtData) => d.principalPaid + d.interestPaid
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

  const tx = app.transactions
  const printed = transactions?.rows.length ?? 0
  const total = transactions?.total ?? 0

  // Everything still outside a goal, holding by holding, with the combined
  // total underneath.
  const unallocated = unallocatedSummary(data.unallocated, isVi)

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>{l.title}</Text>
          {ownerName && <Text style={styles.subtitle}>{l.owner}: {ownerName}</Text>}
          <Text style={styles.subtitle}>{l.exportedAt}: {exportedAt} ({l.timezone})</Text>
          <Text style={[styles.subtitle, styles.note]}>{l.scopeNote}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{l.netWorthSection}</Text>
          {!netWorth.profit && <LabelRow label={l.totalInvested} value={fmt(netWorth.totalInvested)} />}
          <LabelRow label={l.currentValue} value={fmt(netWorth.currentValue)} />
          <ProfitRows profit={netWorth.profit} total={netWorth.overallProfitLoss} percentage={netWorth.overallProfitLossPercentage} locale={loc} />
          {/* Money lent out is inside the current value (lib/loansGiven) —
              named only when there is some. */}
          {(netWorth.totalLent ?? 0) > 0 && (
            <LabelRow label={l.lentOut} value={fmt(netWorth.totalLent ?? 0)} />
          )}
          {/* What is owed comes off the current value (lib/debts) — printed
              only when there is debt, so a debt-free report is unchanged. */}
          {netWorth.totalLiabilities > 0 && (
            <>
              <LabelRow label={l.liabilities} value={fmt(netWorth.totalLiabilities)} />
              <LabelRow label={l.netWorth} value={fmt(netWorth.netWorth)} />
            </>
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{l.assetSection}</Text>
          {allocation.rows.map((row) => (
            <AllocationLine
              key={row.kind}
              label={allocationLabels[row.kind]}
              percentage={localizePct(`${row.percentage.toFixed(1)}%`, loc)}
              value={fmt(row.value)}
            />
          ))}
          {allocation.rows.length > 0
            ? <AllocationLine label={l.total} percentage={localizePct('100.0%', loc)} value={fmt(allocation.total)} isTotal />
            : <Text style={styles.label}>{l.noAssets}</Text>
          }
        </View>

        {goals.length > 0 && (
          <View style={styles.section}>
            {goals.map((goal, i) => {
              // A finished goal was liquidated, so every live figure here reads
              // zero — the export would report a goal with years of history as
              // worth 0 and 0% complete. It reads its snapshot instead (#650),
              // the same rule the cards and the detail views follow.
              const completion = goalCompletion(goal)
              // Every holding under the goal, plus what was spent for it, so the
              // printed figures reconcile with the goal card's value and bar.
              const held = goalHoldingsSummary(goal, isVi)
              // The most label rows a goal prints, plus the recurring line.
              const height = cardHeight(goal.goalName, goal.profit ? 12 : 8, held.items.map((item) => item.name))
              return (
              <Fragment key={goal.goalId}>
              {i === 0 && <Text style={styles.sectionTitle} minPresenceAhead={Math.min(height, PAGE_ROOM / 2)}>{l.goalsSection}</Text>}
              <View style={styles.goalCard} wrap={height > PAGE_ROOM}>
                <Text style={styles.goalName} hyphenationCallback={hyphenate}>{oneLine(goal.goalName)}</Text>
                <View style={styles.indent}>
                  {completion ? (
                    <>
                      <LabelRow label={l.completionValue} value={fmt(completion.value)} />
                      <LabelRow
                        label={l.target}
                        value={goal.targetAmount != null
                          ? `${fmt(goal.targetAmount)} — ${l.completed} · ${fmtProgressPct(completion.percentage, isVi)}`
                          : `${l.completed} · ${fmtProgressPct(completion.percentage, isVi)}`}
                      />
                    </>
                  ) : (
                    <>
                      {!goal.profit && <LabelRow label={l.invested} value={fmt(goal.totalInvested)} />}
                      <LabelRow label={l.currentValue} value={fmt(goal.currentValue)} />
                      <ProfitRows profit={goal.profit} total={goal.profitLoss} percentage={goal.profitLossPercentage} locale={loc} goal />
                      {held.spentForGoal > 0 && (
                        <>
                          <LabelRow label={l.spentForGoal} value={fmt(held.spentForGoal)} />
                          <LabelRow label={l.progressValue} value={fmt(held.progressValue)} />
                        </>
                      )}
                      {goal.targetAmount != null && goal.progressPercentage != null ? (
                        <LabelRow label={l.target} value={`${fmt(goal.targetAmount)} — ${fmtProgressPct(goal.progressPercentage, isVi)} ${l.complete}`} />
                      ) : (
                        <LabelRow label={l.target} value={l.noTarget} />
                      )}
                    </>
                  )}
                  {goal.targetDate && <LabelRow label={l.deadline} value={plainDate(goal.targetDate)} />}
                  {(held.items.length > 0 || held.recurringValue > 0) && (
                    <>
                      <Text style={styles.holdingsTitle}>{l.holdings}</Text>
                      {held.items.map((item) => (
                        <HoldingRow
                          key={item.id}
                          name={item.name}
                          terms={termsText(item, loc)}
                          value={fmt(item.currentValue)}
                          profitLoss={item.profitLoss}
                          formattedProfit={profitText(item.profitLoss, item.profitLossPercentage, loc)}
                        />
                      ))}
                      {held.recurringValue > 0 && <LabelRow label={l.recurringSavings} value={fmt(held.recurringValue)} />}
                    </>
                  )}
                </View>
              </View>
              </Fragment>
              )
            })}
          </View>
        )}

        {unallocated.hasHoldings && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} minPresenceAhead={cardHeight(unallocated.items[0].name, 3, [])}>{l.unallocatedSection}</Text>
            {unallocated.items.map((item) => (
              <View key={item.id} style={styles.goalCard} wrap={false}>
                <Text style={styles.goalName} hyphenationCallback={hyphenate}>{oneLine(item.name)}</Text>
                <View style={styles.indent}>
                  {termsText(item, loc) !== '' && <Text style={[styles.label, styles.terms]}>{termsText(item, loc)}</Text>}
                  <LabelRow label={l.currentValue} value={fmt(item.currentValue)} />
                  <LabelRow
                    label={l.unrealized}
                    value={profitText(item.profitLoss, item.profitLossPercentage, loc)}
                    profitValue={item.profitLoss}
                  />
                </View>
              </View>
            ))}
            <LabelRow label={l.total} value={fmt(unallocated.currentValue)} />
            <LabelRow
              label={l.unrealized}
              value={profitText(unallocated.profitLoss, unallocated.profitLossPercentage, loc)}
              profitValue={unallocated.profitLoss}
            />
            {Math.round(data.unallocated.profit?.realized ?? 0) !== 0 && (
              <LabelRow label={l.realized} value={signedVnd(data.unallocated.profit!.realized)} profitValue={data.unallocated.profit!.realized} />
            )}
          </View>
        )}

        {debts.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} minPresenceAhead={60}>{app.debts.section}</Text>
            <Table
              columns={amountColumns(l.paid, app.debts.outstanding)}
              rows={debts.map((d) => ({
                id: d.debtId, cells: [d.debtName, `${d.termMonths} ${l.months}`, fmt(debtPaid(d)), fmt(d.outstanding)],
              }))}
              total={[l.total, '', fmt(sum(debts.map(debtPaid))), fmt(sum(debts.map((d) => d.outstanding)))]}
            />
          </View>
        )}

        {loans.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} minPresenceAhead={60}>{app.loansGiven.section}</Text>
            <Table
              columns={amountColumns(app.loansGiven.received, app.loansGiven.remaining)}
              rows={loans.map((loan) => ({
                id: loan.loanId, cells: [loan.borrowerName, `${loan.termMonths} ${l.months}`, fmt(loan.received), fmt(loan.remaining)],
              }))}
            />
            {loans.some((loan) => loan.remaining !== loan.principalOutstanding) && (
              <Text style={styles.label}>{l.loanInterestNote}</Text>
            )}
          </View>
        )}

        {transactions && printed > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle} minPresenceAhead={60}>{l.historySection}</Text>
            {total > printed && (
              <Text style={[styles.label, styles.terms]}>
                {isVi
                  ? `Chỉ in ${printed} giao dịch gần nhất trong tổng số ${total.toLocaleString('vi-VN')}. Xem đầy đủ trong app.`
                  : `Only the latest ${printed} of ${total.toLocaleString('en-US')} transactions are printed. See them all in the app.`}
              </Text>
            )}
            <Table
              columns={[
                { label: tx.colDate, width: 70 }, { label: tx.colType, width: 130 },
                { label: l.holdingName }, { label: tx.colAmount, width: 110, right: true },
              ]}
              rows={transactions.rows.map((row) => {
                const asset = row.assetType ? assetTypeName(row.assetType, isVi) : null
                return {
                  id: row.id,
                  cells: [
                    plainDate(row.date),
                    isVi ? row.label.vi : row.label.en,
                    row.name ?? asset ?? '—',
                    `${row.sign}${fmt(row.amount)}`,
                  ],
                }
              })}
            />
          </View>
        )}

        {/* The page number is its own fixed line: only the PDF engine knows it, and
            the rest of the footer stays plain text. */}
        <Text style={styles.footer} fixed>{l.footer} · {generatedDate}</Text>
        <Text
          style={[styles.footer, styles.pageNumber]}
          render={({ pageNumber, totalPages }) => `${l.page} ${pageNumber}/${totalPages}`}
          fixed
        />
      </Page>
    </Document>
  )
}
