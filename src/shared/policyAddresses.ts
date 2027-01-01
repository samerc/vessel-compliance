import { wholeNameKey } from './duplicateNames'
import { type WordFile, flat, insuredOf, isDraftNumber, partsOf, plain } from './wordPolicy'

// The addresses of the insured, read from the vessel's policies typed in Word, for the companies
// that have none in the Directory.

/** What the address of a company can hold (entity_addresses.address_line1) */
export const ADDRESS_MAX = 500

export interface AddressCompany {
  id: string
  name: string
}
export interface AddressVessel {
  vesselId: string
  vesselName: string
  companies: AddressCompany[]
}
export interface FoundAddress {
  entityId: string
  address: string
  /** The file it was read in */
  paper: string
}
export interface AddressReading {
  found: FoundAddress[]
  /** Why nothing could be read */
  problem?: 'no-folder' | 'no-policy' | 'unreadable'
  /** The server gives no answer: the other vessels would not be read either */
  away?: boolean
}

/** `files` the last saved first. Each other address of a company once, the newest paper's first */
export function addressesIn(
  files: WordFile[],
  vesselName: string,
  companies: AddressCompany[]
): FoundAddress[] {
  const out: FoundAddress[] = []
  for (const file of files)
    for (const part of partsOf(file)) {
      if (part.kind !== 'policy' || part.numbers.every(isDraftNumber)) continue
      if (!part.vessels.some((v) => plain(v) === plain(vesselName))) continue
      for (const a of insuredOf(part.text)) {
        const address = flat(a.address)
        // An address has more than a word; a longer one is not an address only
        if (address.length < 8 || address.length > ADDRESS_MAX) continue
        for (const c of companies)
          // The same name, never one that looks like it: the address prints on the papers
          if (
            wholeNameKey(c.name) === wholeNameKey(a.name) &&
            !out.some((x) => x.entityId === c.id && plain(x.address) === plain(address))
          )
            out.push({ entityId: c.id, address, paper: file.name })
      }
    }
  return out
}
