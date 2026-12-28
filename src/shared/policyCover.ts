/** Where a policy's cover is read from: its own copy once the cover was changed on the policy,
 *  else its quotation. `quotationId` stays the quotation the client received */
export const policyCoverId = (p: {
  quotationId: string
  coverQuotationId?: string | null
}): string => p.coverQuotationId || p.quotationId
