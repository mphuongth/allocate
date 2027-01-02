'use client'

import { createContext, useContext } from 'react'

/** Every input of the transaction form that a refused save can point at. */
export type TxField =
  | 'fund' | 'fundCode' | 'fundType' | 'nav' | 'amount' | 'bank' | 'rate' | 'maturity' | 'goldQty' | 'goldPrice'
  | 'holding' | 'sellAmount' | 'received' | 'date'
  | 'sellUnits' | 'fee' | 'tax' | 'interest' | 'units' | 'goldKind' | 'goldProvider' | 'destType' | 'openingBalance' | 'bonusPart'

interface FormError { idPrefix: string; field: TxField | null; message: string }

const FormErrorContext = createContext<FormError>({ idPrefix: 'tx', field: null, message: '' })
export const FormErrorProvider = FormErrorContext.Provider

/** Ties an input, its label and its error together, so the message sits beside the field it is about (#880). */
export function useFormField(field: TxField) {
  const { idPrefix, field: wrong, message } = useContext(FormErrorContext)
  const id = `${idPrefix}-${field}`
  const invalid = wrong === field && message !== ''
  return {
    id,
    invalid,
    input: { id, ...(invalid ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` } : null) },
    error: invalid
      ? <div id={`${id}-error`} role="alert" data-testid={`field-error-${field}`} style={{ fontSize: 12, color: 'var(--c-neg)', marginTop: 5 }}>{message}</div>
      : null,
  }
}
