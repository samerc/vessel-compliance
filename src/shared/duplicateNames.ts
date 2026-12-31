// The duplicate finder of the Directory: names that are the same, as opposed to look-alikes

const SHORT: Record<string, string> = {
  limited: 'ltd',
  company: 'co',
  corporation: 'corp',
  incorporated: 'inc'
}

/** The whole name without accents, capitals, punctuation and spaces: "Co. Limited" = "CO LTD" */
export function wholeNameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0600-\u06ff\s]/g, ' ')
    .replace(/[a-z]+/g, (w) => SHORT[w] || w)
    .replace(/\s+/g, '')
}
