import { describe, it, expect } from 'vitest'
import { convertGold, type GoldEntry } from '../addTransactionModel'

const total = (g: GoldEntry) => Math.round(Number(g.qty) * Number(g.price))

describe('convertGold — quantity and price change together', () => {
  it('1 chỉ at 14.4m is 0.1 lượng at 144m, for the same total', () => {
    const luong = convertGold({ qty: '1', price: '14400000' }, 'luong')
    expect(luong).toEqual({ qty: '0.1', price: '144000000' })
    expect(total(luong)).toBe(14_400_000)
  })
  it.each(['1', '2.5', '0.3', '10', '12.34', '7'])('comes back to %s chỉ after ten switches', (qty) => {
    let g: GoldEntry = { qty, price: '9213457' }
    for (let i = 0; i < 5; i++) g = convertGold(convertGold(g, 'luong'), 'chi')
    expect(g).toEqual({ qty, price: '9213457' })
  })
  it('leaves an empty field empty', () => {
    expect(convertGold({ qty: '', price: '' }, 'luong')).toEqual({ qty: '', price: '' })
    expect(convertGold({ qty: '2', price: '' }, 'chi')).toEqual({ qty: '20', price: '' })
  })
})
