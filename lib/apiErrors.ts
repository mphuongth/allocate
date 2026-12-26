/**
 * The routes answer a refused date in English. Vietnamese screens say it in
 * Vietnamese; any other text comes back as it is.
 */
export function apiErrorText(error: string | null | undefined, isVi: boolean): string | undefined {
  if (isVi && isFutureDateError(error)) return 'Ngày giao dịch không được ở tương lai.'
  return error ?? undefined
}

/** True for the route's own sentence and for what apiErrorText made of it. */
export const isFutureDateError = (error: string | null | undefined) => /\bdate cannot be in the future|Ngày giao dịch không được ở tương lai/.test(error ?? '')
