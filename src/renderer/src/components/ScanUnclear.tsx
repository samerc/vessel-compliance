import { TriangleAlert } from 'lucide-react'

/** What a scan shows of the assureds but could not be read for certain: nothing is left out silently */
export default function ScanUnclear({ notes }: { notes: string[] }): React.JSX.Element | null {
  if (!notes.length) return null
  return (
    <p className="scan-warning" role="alert" style={{ marginBottom: 14 }}>
      <TriangleAlert size={16} /> {notes.join(' ')} Look at the page and complete it.
    </p>
  )
}
