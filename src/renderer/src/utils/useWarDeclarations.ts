import { useCallback, useEffect, useState } from 'react'
import {
  DECLARATION_FIRST_KEY,
  declarationFirst,
  type WarDeclaration
} from '../../../shared/warDeclaration'
import { asArray } from './ipc'

/** The war declarations of these vessels, and whether a policy waits for them. null = loading */
export function useWarDeclarations(vesselIds: string[]): {
  list: WarDeclaration[] | null
  first: boolean
  reload: () => Promise<void>
} {
  const [state, setState] = useState<{ key: string; list: WarDeclaration[]; first: boolean }>()
  const key = [...new Set(vesselIds)].sort().join(',')
  const reload = useCallback(async () => {
    if (!key) return
    const [list, first] = await Promise.all([
      window.api.warDeclarations(key.split(',')),
      window.api.getSetting(DECLARATION_FIRST_KEY)
    ])
    setState({ key, list: asArray<WarDeclaration>(list), first: declarationFirst(first) })
  }, [key])
  useEffect(() => {
    void (async () => {
      await reload()
    })()
  }, [reload])
  return {
    list: !key ? [] : state?.key === key ? state.list : null,
    first: state?.first ?? true,
    reload
  }
}
