/** "TBA", "T.B.A.", "to be advised"...: a party not known yet, never a company */
export const isTba = (name?: string | null): boolean =>
  /^(?:t\.?\s?b\.?\s?[acn]\.?|to be (?:advised|announced|confirmed|named|nominated))$/i.test(
    (name || '').trim()
  )
