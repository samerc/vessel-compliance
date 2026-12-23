import { useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { ok } from '../utils/ipc'
import { PageViewer } from './PdfPages'
import { Modal, Spinner } from './ui'

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

/** A PDF or a picture shown before it is filed. Other files open in their own program */
export default function FilePreview({
  path,
  name,
  onOpen,
  onClose
}: {
  path: string
  name: string
  /** Opens the file in its own program */
  onOpen: () => void
  onClose: () => void
}): React.JSX.Element {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [picture, setPicture] = useState<ImageBitmap | null>(null)
  const [page, setPage] = useState(0)
  const [error, setError] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let alive = true
    let task: ReturnType<typeof pdfjs.getDocument> | null = null
    void (async () => {
      try {
        const data = new Uint8Array(ok(await window.api.docFilingRead(path)))
        if (!alive) return
        if (/\.pdf$/i.test(path)) {
          task = pdfjs.getDocument({ data })
          const pdf = await task.promise
          if (alive) setDoc(pdf)
        } else {
          // Turned the way the phone held it
          const bitmap = await createImageBitmap(new Blob([data]))
          if (alive) setPicture(bitmap)
          else bitmap.close()
        }
      } catch (e) {
        if (!alive) return
        setError(
          (e as Error)?.name === 'PasswordException'
            ? 'This file is protected by a password.'
            : 'This file cannot be shown here.'
        )
      }
    })()
    return () => {
      alive = false
      void task?.destroy()
    }
  }, [path])

  useEffect(() => {
    const c = canvas.current
    if (!c || !picture) return
    c.width = picture.width
    c.height = picture.height
    c.getContext('2d')?.drawImage(picture, 0, 0)
  }, [picture])

  const openButton = (
    <button
      type="button"
      className="btn-secondary"
      style={{ marginRight: 'auto' }}
      onClick={onOpen}
    >
      <ExternalLink size={15} /> Open in its program
    </button>
  )
  if (doc)
    return (
      <PageViewer
        title={name}
        extra={openButton}
        doc={doc}
        page={page}
        onPage={setPage}
        onClose={onClose}
      />
    )
  return (
    <Modal title={name} onClose={onClose} width={860} footer={openButton}>
      {error ? (
        <p className="field-error">{error}</p>
      ) : picture ? (
        <canvas ref={canvas} style={{ maxWidth: '100%', display: 'block', margin: '0 auto' }} />
      ) : (
        <Spinner />
      )}
    </Modal>
  )
}
