import type { Entity } from './types'

// The Brokers of the Directory (main/mysql/brokers.ts and the Brokers tab)

export interface BrokerDocProblem {
  name: string
  state: 'missing' | 'expired' | 'expiring'
  /** yyyy-mm-dd */
  expiry?: string
}

export interface BrokerRow {
  id: string
  name: string
  identifier: string | null
  ofacStatus: Entity['ofacStatus']
  /** Vessels with an active policy through it, and the others */
  vessels: number
  pastVessels: number
  policies: number
  /** The next active policy to end */
  nextEnd: string | null
  docProblems: BrokerDocProblem[]
}

/** One policy placed through a broker, or by a company that is the client */
export interface PlacedPolicy {
  id: string
  vesselId: string
  vesselName: string
  imoNumber: string
  fleetName: string | null
  typeName: string
  number: string | null
  status: string
  start: string | null
  end: string | null
}

export interface ManagedVessel {
  vesselId: string
  vesselName: string
  imoNumber: string
  fleetName: string | null
  roles: string[]
  active: boolean
}

export interface EntityVessels {
  placed: PlacedPolicy[]
  /** Vessels it is an assured of (c/o is not a role) */
  managed: ManagedVessel[]
}

/** A company used as broker on a policy or a quotation, or c/o on a vessel */
export interface BrokerCandidate {
  id: string
  name: string
  isBroker: boolean
  /** Its policies as broker, those of today, and those where it is the client itself */
  asBroker: number
  active: number
  direct: number
  /** Its roles on vessels, c/o aside */
  roles: string[]
}

/** Most of its policies are through it, and it is an assured nowhere */
export const looksLikeBroker = (c: BrokerCandidate): boolean =>
  !c.roles.length && c.asBroker > 0 && c.asBroker > c.direct

/** What says "broker" of a company that is not one */
export interface BrokerMistake {
  kind: 'policy' | 'quotation'
  id: string
  entityId: string
  entityName: string
  vesselId: string | null
  vesselName: string
  /** "Hull P2621..." or the reference of the quotation */
  label: string
  end: string | null
  /** An active policy, or a quotation not decided yet */
  current: boolean
  /** Not changed from the list: why, and the record to open */
  fixed: string | null
  open: { type: 'policy' | 'quotation' | 'vessel'; id: string }
}

export interface CustomerTypeChange {
  kind: 'policy' | 'quotation'
  id: string
  customerType: 'broker' | 'direct'
  /** Policies: what the record held before (Undo) */
  brokerEntityId?: string | null
  /** Undo: false when the papers of the policy did not change with it */
  papers?: boolean
}

/** The quotation of a policy prints this customer as c/o (see careOfName: no type counts as one) */
export const papersNameAsBroker = (
  q: { customerId: string | null; coName: string | null; type: string | null },
  customer: { id: string; name: string }
): boolean => q.type !== 'direct' && isCustomerOf(q, customer)

export const isCustomerOf = (
  q: { customerId: string | null; coName: string | null },
  customer: { id: string; name: string }
): boolean =>
  q.customerId
    ? q.customerId === customer.id
    : !(q.coName || '').trim() ||
      (q.coName || '').trim().toLowerCase() === customer.name.trim().toLowerCase()
