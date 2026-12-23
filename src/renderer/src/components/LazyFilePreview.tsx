import { Suspense, lazy } from 'react'
import type { ComponentProps } from 'react'

const FilePreview = lazy(() => import('./FilePreview'))

/** FilePreview, its PDF viewer loaded only when a file is shown */
export default function LazyFilePreview(
  props: ComponentProps<typeof FilePreview>
): React.JSX.Element {
  return (
    <Suspense fallback={null}>
      <FilePreview {...props} />
    </Suspense>
  )
}
