import type {
  Entity,
  EntityAddress,
  FlagState,
  FlagStatePort,
  PolicyBlueCard,
  PolicyEndorsement
} from '../../../shared/types'
import {
  BLUE_CARD_TYPES,
  blueCardNumber,
  blueCardSuffix,
  type BlueCardVessel
} from '../../../shared/blueCards'
import { lastWordCards, type WordCard } from '../../../shared/wordCard'
import { plain, sameName, type WordFile } from '../../../shared/wordPolicy'
import type { BlueCardType } from '../services/PolicyExportService'
import { cardOwners, type CardOwner } from './blueCards'
import { loadEndorsementContext } from './issueEndorsement'
import { localTodayISO } from '../../../shared/renewal'
import { asArray, ok } from './ipc'
import { loadVesselRecord } from './scanVessel'

/** A policy typed in Word, by its record on the vessel */
export interface CardRecord {
  id: string
  vesselId: string
}

/** A card a new one can replace, or a type the policy has no card of yet */
export interface CardToRenew {
  key: string
  /** Of a type without a card: only the type and the end of the policy */
  card: PolicyBlueCard
  /** word = typed in Word; none = not found */
  source: 'app' | 'word' | 'none'
  /** The Word file it was read from */
  file?: WordCard
  /** The one in the app that is not valid any more either */
  alsoReplaces?: string
}

export interface CardsToRenew {
  number: string
  vesselId: string
  now: Required<Pick<BlueCardVessel, 'name' | 'flag' | 'callSign'>>
  flagStateId: string
  /** Of the policy, for a first card; '' = not known */
  from: string
  to: string
  /** The hour the period starts and ends at, for a policy typed in Word */
  time: string
  cards: CardToRenew[]
  /** Numbers there were, by type */
  used: { type: string; suffix: number }[]
  endorsements: PolicyEndorsement[]
  /** Why the Word cards could not all be read */
  notice: string
  flags: FlagState[]
  ports: FlagStatePort[]
  /** The vessel's assureds, the registered owner first */
  owners: CardOwner[]
  /** Those, then the rest of the Directory */
  companies: CardOwner[]
}

const EMPTY: Omit<PolicyBlueCard, 'cardType'> = {
  id: '',
  policyDocId: '',
  cardNumber: '',
  inceptionDate: '',
  expiryDate: '',
  revisionNumber: 0,
  issuedDate: '',
  status: '',
  ownerEntityId: null,
  ownerName: null,
  ownerAddress: null,
  additionalOwners: [],
  portOfRegistry: null,
  addressedToFlagId: null,
  addressedToName: null,
  addressedToAddress: null,
  cancelReplaceText: null,
  issuedVessel: null,
  printedOn: null
}

/** The card as one of the app, its companies and states found in the lists */
function cardOfWord(
  w: WordCard,
  number: string,
  end: string,
  companies: CardOwner[],
  flags: FlagState[]
): PolicyBlueCard {
  const owner = companies.find((c) => sameName(c.name, w.ownerName))
  const flag = flags.find((f) => plain(f.name) === plain(w.country))
  const named = flags.filter(
    (f) => w.authorityName && plain(f.authorityName || '') === plain(w.authorityName)
  )
  const authority =
    named.find((f) => f.id === flag?.id) ||
    named.find((f) => plain(w.authorityAddress).includes(plain(f.name))) ||
    (w.authorityName ? flag : undefined)
  return {
    ...EMPTY,
    cardType: w.cardType,
    cardNumber: blueCardNumber(number, w.suffix, w.cardType),
    inceptionDate: w.from,
    expiryDate: w.to || end,
    issuedDate: w.issuedOn,
    ownerEntityId: owner?.id || null,
    ownerName: owner?.name || w.ownerName || null,
    ownerAddress: w.ownerAddress || owner?.address || null,
    portOfRegistry: w.port || null,
    addressedToFlagId: authority?.id || null,
    addressedToName: w.authorityName || null,
    addressedToAddress: w.authorityAddress || null,
    issuedVessel: {
      name: w.vessel,
      flag: flag?.name,
      callSign: w.callSign,
      grossTonnage: w.grossTonnage
    }
  }
}

const messageOf = (e: unknown): string => (e instanceof Error && e.message) || ''

async function wordCardsOf(
  vesselId: string,
  number: string
): Promise<{ cards: WordCard[]; notice: string }> {
  try {
    const read = ok(await window.api.wordPolicyRead(vesselId, number)) as {
      files: WordFile[]
      failed: string[]
    }
    return {
      cards: lastWordCards(read.files),
      notice: read.failed.length ? `Could not be read: ${read.failed.join(', ')}.` : ''
    }
  } catch (e) {
    return { cards: [], notice: messageOf(e) || 'The folder of the vessel could not be read' }
  }
}

export async function loadCardsToRenew(
  of: { policyId: string } | { record: CardRecord }
): Promise<CardsToRenew> {
  const [flagRows, entities, addresses] = await Promise.all([
    window.api.getFlagStates(),
    window.api.getEntities(),
    window.api.getEntityAddresses()
  ])
  const flags = asArray<FlagState>(flagRows)
  const books = [asArray<Entity>(entities), asArray<EntityAddress>(addresses)] as const
  const around = async (
    vesselId: string,
    flagStateId: string
  ): Promise<Pick<CardsToRenew, 'flags' | 'ports' | 'owners' | 'companies'>> => {
    const [assureds, portRows] = await Promise.all([
      window.api.getVesselAssureds(vesselId),
      flagStateId ? window.api.flagStateGetPorts(flagStateId) : []
    ])
    const owners = cardOwners(asArray(assureds), ...books)
    const others = books[0].filter((e) => !owners.some((o) => o.id === e.id))
    const directory = cardOwners(
      others.map((e) => ({ entityId: e.id, role: '' })),
      ...books
    ).sort((a, b) => a.name.localeCompare(b.name))
    return {
      flags,
      ports: asArray<FlagStatePort>(portRows),
      owners,
      companies: [
        ...owners.filter((o, i) => owners.findIndex((x) => x.id === o.id) === i),
        ...directory
      ]
    }
  }

  if ('policyId' in of) {
    const [policyRow, cards, endorsements] = await Promise.all([
      window.api.policyGetById(of.policyId),
      window.api.policyGetBlueCards(of.policyId),
      window.api.endorsementList(of.policyId)
    ])
    const policy = ok(policyRow)
    if (!policy) throw new Error('The policy was not found')
    const all = ok(cards)
    return {
      number: policy.policyNumber,
      vesselId: policy.vesselId,
      now: { name: policy.vesselName, flag: policy.flagStateName, callSign: policy.callSign },
      flagStateId: policy.flagStateId || '',
      from: policy.inceptionDate || '',
      to: policy.expiryDate || '',
      time: '',
      cards: all
        .filter((c) => c.status === 'active')
        .map((card) => ({ key: card.id, card, source: 'app' })),
      used: all.map((c) => ({
        type: c.cardType,
        suffix: blueCardSuffix(c.cardNumber, policy.policyNumber)
      })),
      endorsements: asArray<PolicyEndorsement>(endorsements),
      notice: '',
      ...(await around(policy.vesselId, policy.flagStateId || ''))
    }
  }

  const { record } = of
  const [ctx, stored] = await Promise.all([
    loadEndorsementContext(record.vesselId, [record.id]),
    window.api.blueCardsOfRecord(record.id)
  ])
  const policy = ctx.policies.find((p) => p.record.id === record.id)
  if (!policy) throw new Error('Enter the policy number on the vessel policy first')
  const { vessel } = ctx.vessel
  const { policyNumber: number, from, to } = policy.heading
  const all = ok(stored)
  const [lists, word] = await Promise.all([
    around(vessel.id, vessel.flagStateId || ''),
    wordCardsOf(vessel.id, number)
  ])
  const cards = BLUE_CARD_TYPES.flatMap((type): CardToRenew[] => {
    const valid = all.filter((c) => c.cardType === type && c.status === 'active')
    // Of short cards one after the other, those that ended are done with
    const own = valid.filter((c, i) => i === 0 || c.expiryDate > localTodayISO())
    const file = word.cards.find((w) => w.cardType === type)
    // One the office typed after those of the app
    if (file && !own.some((c) => c.revisionNumber + 1 >= file.suffix))
      return [
        {
          key: type,
          card: cardOfWord(file, number, to, lists.companies, flags),
          source: 'word',
          file,
          alsoReplaces: own[0]?.id
        }
      ]
    if (own.length) return own.map((card) => ({ key: card.id, card, source: 'app' }))
    return [{ key: type, card: { ...EMPTY, cardType: type, expiryDate: to }, source: 'none' }]
  })
  const time =
    word.cards.find((c) => c.time)?.time ||
    all.find((c) => c.periodTime)?.periodTime ||
    policy.heading.fromTime.replace(/^\S+/, 'Noon')
  return {
    number,
    vesselId: vessel.id,
    now: {
      name: vessel.name,
      flag: ctx.vessel.now.flag,
      callSign: vessel.callSign || ''
    },
    flagStateId: vessel.flagStateId || '',
    from,
    to,
    time,
    cards,
    used: all.map((c) => ({ type: c.cardType, suffix: c.revisionNumber + 1 })),
    endorsements: policy.endorsements,
    notice: word.notice,
    ...lists
  }
}

/** The Word files of cards issued for a policy typed in Word, in its folder. Gives their paths */
export async function makeCardFiles(
  record: CardRecord,
  ids: string[],
  chosen?: string | null,
  when?: Parameters<typeof window.api.blueCardWriteFiles>[2]
): Promise<string[]> {
  const [cards, vessel, { blueCardWordFile }] = await Promise.all([
    window.api.blueCardsOfRecord(record.id),
    loadVesselRecord(record.vesselId),
    import('../services/PolicyExportService')
  ])
  const files: { id: string; data: Uint8Array }[] = []
  for (const id of ids) {
    const card = ok(cards).find((c) => c.id === id)
    if (!card || !vessel) throw new Error('The blue card was deleted meanwhile')
    const was = card.issuedVessel
    const data = await blueCardWordFile(
      {
        policyNumber: card.cardNumber.replace(/(?:-\d+)?\/[^/]*$/, ''),
        cardNumber: card.cardNumber,
        vesselName: was?.name || vessel.vessel.name,
        flagState: was?.flag || '',
        callSign: was?.callSign || '',
        grossTonnage: was?.grossTonnage || 0,
        imoNumber: vessel.vessel.imoNumber || '',
        registryNumber: vessel.vessel.registryNumber || null,
        inceptionDate: card.inceptionDate,
        inceptionTime: card.periodTime || '',
        expiryDate: card.expiryDate,
        expiryTime: card.periodTime || '',
        timezone: '',
        portOfRegistry: card.portOfRegistry || '',
        ownerName: card.ownerName || '',
        ownerAddress: card.ownerAddress || '',
        additionalOwners: card.additionalOwners,
        flagAuthorityName: card.addressedToName || '',
        flagAuthorityAddress: card.addressedToAddress || '',
        cancelReplaceText: card.cancelReplaceText || '',
        // The next card says when this one was issued
        issuedOn: card.issuedDate
      },
      card.cardType as BlueCardType
    )
    files.push({ id, data })
  }
  return window.api.blueCardWriteFiles(files, chosen, when)
}
