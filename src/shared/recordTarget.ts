// Where a record opens: used by the Activity Log and the notifications

/** What `app-open-record` needs to show a record */
export interface RecordTarget {
  type: 'vessel' | 'entity' | 'quotation' | 'policy' | 'wiki'
  id: string
  /** The tab of the vessel page */
  section?: 'documents' | 'assureds' | 'surveys' | 'policies'
  /** The policy record to show on the vessel page */
  recordId?: string
}

/**
 * The page of a notification that names no record: the daily alerts count several vessels, so
 * they open the list where those are. Null = nothing to open.
 */
export function notificationPage(type: string, title = ''): { tab: string; sub?: string } | null {
  switch (type) {
    case 'document_expiring':
    case 'document_missing':
      return { tab: 'compliance', sub: 'documents' }
    case 'compliance_match':
      return { tab: 'compliance', sub: 'sanctions' }
    case 'survey_warranty_deadline':
      return { tab: 'surveys', sub: 'due' }
    case 'endorsement_due':
      return { tab: 'surveys', sub: 'endorsements' }
    case 'policy_expiring':
      return { tab: 'renewals', sub: /ended/i.test(title) ? 'expired' : 'list' }
    case 'blue_card_expiring':
      return { tab: 'policies-list', sub: 'list' }
    default:
      return null
  }
}
