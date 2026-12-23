import { useState } from 'react'
import { canPreview } from '../../../shared/documentFiling'
import { useToast } from '../contexts/ToastContext'
import LazyFilePreview from './LazyFilePreview'

/** `showFile` shows a PDF or picture in the app (put `preview` in the page) and opens other files
 *  in their own program */
export function useFilePreview(): {
  showFile: (f: { path: string; name: string }) => void
  preview: React.JSX.Element | null
} {
  const { showError } = useToast()
  const [shown, setShown] = useState<{ path: string; name: string } | null>(null)
  const openFile = async (path: string): Promise<void> => {
    try {
      const res: unknown = await window.api.fsOpen(path)
      if (typeof res === 'string' && res) showError(res)
      else if (res && typeof res === 'object' && 'error' in res && res.error)
        showError('The file could not be opened')
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The file could not be opened')
    }
  }
  return {
    showFile: (f) => {
      if (canPreview(f.path)) setShown({ path: f.path, name: f.name })
      else void openFile(f.path)
    },
    preview: shown && (
      <LazyFilePreview
        key={shown.path}
        path={shown.path}
        name={shown.name}
        onOpen={() => void openFile(shown.path)}
        onClose={() => setShown(null)}
      />
    )
  }
}
