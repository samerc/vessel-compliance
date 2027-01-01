// Active policies whose customer was never entered (main/mysql/policyClients.ts and its window)

export interface PolicyClient {
  entityId: string
  name: string
  type: 'broker' | 'direct'
}

export interface ClientSuggestion extends PolicyClient {
  /** Where it comes from, said beside its name */
  why: string
}

export interface PolicyWithoutClient {
  id: string
  vesselId: string
  vesselName: string
  typeName: string
  number: string | null
  end: string | null
  /** Made in the app: its papers name the customer, so it is set on the policy itself */
  docId: string | null
  /** The folder above the vessel's: how the office files its client */
  clientFolder: string | null
  suggestions: ClientSuggestion[]
}

export interface PolicyClientChange {
  policyId: string
  /** null = none again (Undo) */
  client: PolicyClient | null
}

/** A company's name without its punctuation */
export const plainName = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** The clients' folders a vessel's folder is in, the nearest first. Year folders are not one */
export function clientFolderNames(vesselFolder: string | null, root: string | null): string[] {
  const parts = (p: string): string[] => p.split(/[\\/]+/).filter(Boolean)
  const top = root ? parts(root) : []
  const all = parts(vesselFolder || '')
  if (!top.length || !top.every((t, i) => all[i]?.toLowerCase() === t.toLowerCase())) return []
  return all
    .slice(top.length, -1)
    .filter((d) => !/^(?:19|20)\d\d\b/.test(d))
    .reverse()
}

/** One line per company, the first reason kept */
export function firstOfEach(list: ClientSuggestion[], most = 3): ClientSuggestion[] {
  const seen = new Set<string>()
  return list.filter((s) => !seen.has(s.entityId) && seen.add(s.entityId)).slice(0, most)
}
