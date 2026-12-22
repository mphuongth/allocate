import en from '@/messages/en.json'
import vi from '@/messages/vi.json'

/** What the app calls an asset type — the transaction list's names (#877). */
export function assetTypeName(type: string, isVi: boolean): string {
  const t = (isVi ? vi : en).transactions
  switch (type) {
    case 'fund': return t.assetFund
    case 'bank': return t.assetBank
    case 'gold': return t.assetGold
    case 'stock': return t.assetStock
    default: return type
  }
}
