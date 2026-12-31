// A broker is a company in every rule (screening, address, UBOs) except its papers: it has a set
// of its own, and a vessel it is c/o on never asks for them.

export type EntityType = 'company' | 'person' | 'broker'
/** 'both' = companies and persons, not brokers */
export type EntityDocScope = EntityType | 'both'

export const ENTITY_TYPE_LABEL: Record<EntityType, string> = {
  company: 'Company',
  person: 'Person',
  broker: 'Broker'
}

export const DOC_SCOPE_LABEL: Record<EntityDocScope, string> = {
  ...ENTITY_TYPE_LABEL,
  both: 'Company and person'
}

export const docTypeApplies = (scope: string, type: string | null | undefined): boolean =>
  scope === (type || 'company') || (scope === 'both' && type !== 'broker')

/** The papers asked for because the company or person is an assured of a vessel */
export const askedForVessel = (scope: string, type: string | null | undefined): boolean =>
  type !== 'broker' && docTypeApplies(scope, type)
