/** December, and the year a policy starts in has no folder yet: the user says where it goes */
export default function YearFolderChoice({
  name,
  startYear,
  years,
  value,
  onChange
}: {
  name: string
  startYear: number
  years: number[]
  value: number | undefined
  onChange: (year: number) => void
}): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={`Year folder of the policy starting in ${startYear}`}
      style={{ display: 'flex', gap: '18px', flexWrap: 'wrap', marginTop: '6px' }}
    >
      <span style={{ fontSize: '0.85rem' }}>
        The policy starts in {startYear} and there is no {startYear} folder yet. Save in:
      </span>
      {years.map((y) => (
        <label key={y} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <input type="radio" name={name} checked={value === y} onChange={() => onChange(y)} />
          {y}
        </label>
      ))}
    </div>
  )
}
