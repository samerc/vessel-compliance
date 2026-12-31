import { useEffect, useState } from 'react'
import {
  declarationFor,
  waitsForDeclaration,
  type WarDeclaration
} from '../../../shared/warDeclaration'
import { isIpcError } from './ipc'
import { useWarDeclarations } from './useWarDeclarations'

export interface PolicyDeclaration {
  loaded: boolean
  declaration: WarDeclaration | null
  /** No number and no signature before the reinsurer's approval (a setting) */
  waiting: boolean
  reload: () => Promise<void>
}

/** The war declaration of a policy of the app, and whether the policy waits for it */
export function usePolicyDeclaration(
  policy: {
    policyNumber?: string | null
    quotationId: string
    quotationTypeCode?: string | null
    vesselId: string
    inceptionDate?: string | null
    status: string
  } | null
): PolicyDeclaration {
  const war = policy?.quotationTypeCode === 'W' ? policy : null
  const { list, first, reload } = useWarDeclarations(war ? [war.vesselId] : [])
  const [group, setGroup] = useState<{ of: string; id: string } | null>(null)
  const quotationId = war?.quotationId
  useEffect(() => {
    if (!quotationId) return
    let live = true
    window.api
      .getQuotation(quotationId)
      .then((q) => {
        if (live && q && !isIpcError(q))
          setGroup({ of: quotationId, id: q.revisionGroupId || q.id })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [quotationId])
  const loaded = !!war && !!list && group?.of === quotationId
  const declaration = loaded
    ? declarationFor(list, war.vesselId, group!.id, war.inceptionDate?.slice(0, 10))
    : null
  return {
    loaded,
    declaration,
    waiting:
      loaded &&
      first &&
      war.status === 'active' &&
      waitsForDeclaration(war.policyNumber, declaration),
    reload
  }
}
