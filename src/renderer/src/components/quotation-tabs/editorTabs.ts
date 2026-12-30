import {
  AlertTriangle,
  Anchor,
  Ban,
  CheckSquare,
  ClipboardCheck,
  Clock,
  DollarSign,
  FileText,
  Globe,
  Info,
  Layers,
  Scale,
  Shield,
  Ship,
  StickyNote,
  Users
} from 'lucide-react'

export type EditorTab =
  | 'insured'
  | 'vessel'
  | 'liability'
  | 'conditions'
  | 'agreedValue'
  | 'hullConditions'
  | 'sumInsured'
  | 'warConditions'
  | 'warTrading'
  | 'period'
  | 'trading'
  | 'warranties'
  | 'surveyWarranties'
  | 'deductibles'
  | 'exclusions'
  | 'sanctions'
  | 'subjectivities'
  | 'premium'
  | 'information'
  | 'customSections'
  | 'notes'
  | 'insuredValue'
  | 'voyage'
  | 'subjectMatter'
  | 'cargoConditions'
  | 'cargoSpecial'
  | 'cargoLaw'

export type TabDef = { key: EditorTab; label: string; icon: typeof Ship; types?: string[] }

const allTabs: TabDef[] = [
  { key: 'vessel', label: 'Vessel', icon: Ship },
  { key: 'insured', label: 'Insured', icon: Users },
  { key: 'agreedValue', label: 'Agreed Value', icon: Shield, types: ['H'] },
  { key: 'sumInsured', label: 'Sum Insured', icon: Shield, types: ['W'] },
  { key: 'insuredValue', label: 'Insured Value', icon: Shield, types: ['C'] },
  { key: 'liability', label: 'Limit of Liability', icon: Shield, types: ['P', 'F'] },
  { key: 'hullConditions', label: 'Conditions', icon: FileText, types: ['H'] },
  { key: 'warConditions', label: 'Conditions', icon: FileText, types: ['W'] },
  { key: 'conditions', label: 'Conditions', icon: FileText, types: ['P', 'F'] },
  { key: 'cargoConditions', label: 'Conditions', icon: FileText, types: ['C'] },
  { key: 'subjectMatter', label: 'Subject Matter', icon: FileText, types: ['C'] },
  { key: 'voyage', label: 'Voyage', icon: Globe, types: ['C'] },
  { key: 'period', label: 'Period', icon: Clock, types: ['P', 'H', 'W', 'F', 'L'] },
  { key: 'trading', label: 'Trading', icon: Globe, types: ['P', 'F', 'H'] },
  { key: 'warTrading', label: 'Trading Warranty', icon: Globe, types: ['W'] },
  { key: 'warranties', label: 'Warranties', icon: CheckSquare, types: ['P', 'H', 'W', 'F', 'L'] },
  {
    key: 'surveyWarranties',
    label: 'Survey Warranties',
    icon: ClipboardCheck,
    types: ['P', 'H', 'F', 'L']
  },
  { key: 'deductibles', label: 'Deductibles', icon: Scale, types: ['P', 'F'] },
  { key: 'exclusions', label: 'Exclusions', icon: Ban, types: ['P', 'F'] },
  { key: 'cargoSpecial', label: 'Special Conditions', icon: FileText, types: ['C'] },
  { key: 'sanctions', label: 'Sanctions', icon: AlertTriangle, types: ['P', 'H', 'W', 'F', 'L'] },
  { key: 'subjectivities', label: 'Subjectivities', icon: Anchor },
  { key: 'cargoLaw', label: 'Law & Jurisdiction', icon: Scale, types: ['C'] },
  { key: 'premium', label: 'Premium', icon: DollarSign },
  { key: 'information', label: 'Information', icon: Info },
  { key: 'customSections', label: 'Custom Sections', icon: Layers },
  { key: 'notes', label: 'Notes', icon: StickyNote }
]

// Section groups of the editor's left list
export const TAB_GROUPS = ['Risk', 'Cover', 'Terms', 'Other'] as const
export const tabGroupOf = (k: EditorTab): (typeof TAB_GROUPS)[number] =>
  (
    ({
      vessel: 'Risk',
      insured: 'Risk',
      agreedValue: 'Risk',
      sumInsured: 'Risk',
      insuredValue: 'Risk',
      liability: 'Risk',
      subjectMatter: 'Risk',
      voyage: 'Risk',
      period: 'Risk',
      subjectivities: 'Terms',
      premium: 'Terms',
      information: 'Terms',
      customSections: 'Other',
      notes: 'Other'
    }) as Partial<Record<EditorTab, (typeof TAB_GROUPS)[number]>>
  )[k] || 'Cover'

// The cover of a policy: these are the policy's own, or belong to the quotation alone
const NOT_IN_COVER: EditorTab[] = ['vessel', 'insured', 'period', 'information', 'notes']

export function getTabsForType(typeCode?: string, policyCover = false): TabDef[] {
  const code = typeCode || 'P'
  return allTabs.filter(
    (t) => (!t.types || t.types.includes(code)) && !(policyCover && NOT_IN_COVER.includes(t.key))
  )
}
