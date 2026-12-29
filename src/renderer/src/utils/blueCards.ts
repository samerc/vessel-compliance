import type {
  EntityAddress,
  FlagState,
  FlagStatePort,
  PolicyBlueCard,
  PolicyEndorsement,
  VesselAssured
} from '../../../shared/types'
import type { BlueCardVessel } from '../../../shared/blueCards'
import { confirmDialog } from '../components/DialogHost'
import { OfacService } from '../services/OfacService'

/** An assured of the vessel that can be the owner on a card */
export interface CardOwner {
  id: string
  name: string
  address?: string
  role?: string
}

/** The vessel's assureds with their addresses, the registered owner first */
export function cardOwners(
  assureds: Pick<VesselAssured, 'entityId' | 'role' | 'addressId'>[],
  entities: { id: string; name: string; address?: string }[],
  addresses: EntityAddress[]
): CardOwner[] {
  // Address as the conversion writes it: the assured's chosen address, else the entity's first
  const text = (a?: EntityAddress): string =>
    a
      ? [
          a.addressLine1,
          a.addressLine2,
          [a.city, a.postalCode].filter(Boolean).join(' '),
          a.country
        ]
          .map((x) => (x || '').trim())
          .filter(Boolean)
          .join('\n')
      : ''
  const rank = (o: CardOwner): number =>
    o.role?.toLowerCase().includes('registered owner') ? 0 : 1
  return assureds
    .flatMap((va): CardOwner[] => {
      const entity = entities.find((e) => e.id === va.entityId)
      if (!entity) return []
      const own =
        addresses.find((a) => a.id === va.addressId) ||
        addresses.find((a) => a.entityId === va.entityId)
      return [
        { id: entity.id, name: entity.name, address: text(own) || entity.address, role: va.role }
      ]
    })
    .sort((a, b) => rank(a) - rank(b))
}

export const defaultPort = (ports: FlagStatePort[]): string =>
  ports.length === 1 ? ports[0].name : ports.find((p) => p.isDefault)?.name || ''

/** Only BBC and WRC are addressed to an authority, one whose state ratified the convention */
export const needsAuthority = (cardType: string): boolean =>
  cardType === 'BBC' || cardType === 'WRC'
export const hasRatified = (flag: FlagState | null | undefined, cardType: string): boolean =>
  !!(cardType === 'BBC' ? flag?.ratifiedBunker : cardType === 'WRC' && flag?.ratifiedWreck)

const differs = (a?: string | null, b?: string | null): boolean =>
  !!a?.trim() && !!b?.trim() && a.trim().toLowerCase() !== b.trim().toLowerCase()

/** The port and the authority of the card that replaces `card`: those of the new flag */
export function placeOfNewCard(
  card: PolicyBlueCard,
  flag: FlagState | null | undefined,
  ports: FlagStatePort[],
  /** The flag before the change, for a card that did not keep it */
  oldFlag?: string | null
): { port: string; flagId: string; authority: string; address: string } {
  const was = card.issuedVessel?.flag || oldFlag
  const kept = {
    port: card.portOfRegistry || '',
    flagId: card.addressedToFlagId || '',
    authority: card.addressedToName || '',
    address: card.addressedToAddress || ''
  }
  const changed = was
    ? differs(was, flag?.name)
    : ports.length > 0 && !!kept.port && !ports.some((p) => !differs(p.name, kept.port))
  if (!changed) return kept
  const port = defaultPort(ports)
  if (needsAuthority(card.cardType) && flag && hasRatified(flag, card.cardType))
    return {
      port,
      flagId: flag.id,
      authority: flag.authorityName || '',
      address: flag.authorityAddress || ''
    }
  // The state it is addressed to has to be chosen: never the old flag by itself
  return { port, flagId: '', authority: '', address: '' }
}

/** What changed on the vessel since the card was issued: "Flag: Panama, now Togo" */
export function cardChanges(card: PolicyBlueCard, now: BlueCardVessel): string[] {
  const was = card.issuedVessel
  return [
    ...(differs(was?.name, now.name) ? [`Name: ${was?.name}, now ${now.name}`] : []),
    ...(differs(was?.flag, now.flag) ? [`Flag: ${was?.flag}, now ${now.flag}`] : [])
  ]
}

/** The company left the policy with one of its endorsements */
export const hasLeft = (
  company: { entityId?: string | null; name?: string | null },
  endorsements: PolicyEndorsement[]
): boolean =>
  endorsements.some((e) =>
    e.page?.ends.some((x) =>
      company.entityId && x.entityId
        ? x.entityId === company.entityId
        : !!company.name && !differs(x.name, company.name)
    )
  )

/** The day the vessel became what the cards do not show yet, from its latest endorsement for it */
export function dateOfChange(
  cards: PolicyBlueCard[],
  now: BlueCardVessel,
  endorsements: PolicyEndorsement[]
): string {
  const old = (key: 'flag' | 'name'): boolean =>
    cards.some((c) => differs(c.issuedVessel?.[key], now[key]))
  const left = cards.some((c) =>
    hasLeft({ entityId: c.ownerEntityId, name: c.ownerName }, endorsements)
  )
  for (const { page } of [...endorsements].sort(
    (a, b) => b.endorsementNumber - a.endorsementNumber
  )) {
    if (!page) continue
    const about =
      old('flag') && page.fields.flag && !differs(page.fields.flag, now.flag)
        ? /flag/i
        : old('name') && page.fields.name && !differs(page.fields.name, now.name)
          ? /name/i
          : left && page.ends.length
            ? /owner/i
            : null
    if (about) return (page.dates.find((d) => about.test(d.about)) || page.dates[0])?.date || ''
  }
  return ''
}

/** Companies new to the policy are checked against the sanctions lists before a card names them */
export async function newOwnersCleared(names: (string | null | undefined)[]): Promise<boolean> {
  for (const name of new Set(names.map((n) => n?.trim()).filter((n): n is string => !!n))) {
    const { result, warning } = await OfacService.checkNewRecord(name)
    if (result && !result.matchFound) continue
    const go = await confirmDialog(
      warning
        ? `The sanctions check of ${name} could not be made. Issue the blue card anyway?`
        : `Possible sanctions match for ${name}. Issue the blue card anyway?`,
      { title: 'Sanctions check', confirmLabel: 'Issue anyway' }
    )
    if (!go) return false
  }
  return true
}
