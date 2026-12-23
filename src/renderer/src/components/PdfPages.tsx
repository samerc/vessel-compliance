import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Modal } from './ui'

/** One page drawn on a canvas; `width` in CSS pixels */
export function PdfPage({
  doc,
  page,
  width
}: {
  doc: PDFDocumentProxy
  page: number
  width: number
}): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let task: { cancel: () => void; promise: Promise<void> } | null = null
    let alive = true
    void (async () => {
      try {
        const p = await doc.getPage(page + 1)
        const canvas = ref.current
        if (!alive || !canvas) return
        const scale =
          (width * Math.min(window.devicePixelRatio || 1, 2)) / p.getViewport({ scale: 1 }).width
        const viewport = p.getViewport({ scale })
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        task = p.render({ canvas, viewport })
        await task.promise
      } catch (e) {
        if (alive && (e as Error)?.name !== 'RenderingCancelledException') setFailed(true)
      }
    })()
    return () => {
      alive = false
      task?.cancel()
    }
  }, [doc, page, width])
  return (
    <>
      <canvas ref={ref} style={{ width, display: 'block', background: '#fff' }} />
      {failed && <span className="field-hint">No preview</span>}
    </>
  )
}

/** The enlarged page, with the arrows (buttons or keys) for the next ones */
export function PageViewer({
  title,
  extra,
  doc,
  page,
  onPage,
  onClose
}: {
  /** Before "Page 1 of 4" */
  title?: string
  /** First in the footer */
  extra?: ReactNode
  doc: PDFDocumentProxy
  page: number
  onPage: (page: number) => void
  onClose: () => void
}): React.JSX.Element {
  const last = doc.numPages - 1
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowLeft' && page > 0) onPage(page - 1)
      if (e.key === 'ArrowRight' && page < last) onPage(page + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page, last, onPage])
  return (
    <Modal
      title={`${title ? `${title} · ` : ''}Page ${page + 1} of ${last + 1}`}
      onClose={onClose}
      width={860}
      footer={
        <>
          {extra}
          <button
            type="button"
            className="btn-secondary"
            disabled={page === 0}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft size={16} /> Previous
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={page === last}
            onClick={() => onPage(page + 1)}
          >
            Next <ChevronRight size={16} />
          </button>
        </>
      }
    >
      <PdfPage key={page} doc={doc} page={page} width={800} />
    </Modal>
  )
}
