import { PERMISSION_CATEGORIES } from './types'

/** Setting: the user who signs the documents (Policy Settings > Signatures) */
export const SIGNER_KEY = 'document_signer_user_id'
export interface DocumentSigner {
  id: string
  name: string
}

/** How a register problem begins when a quotation is approved: the user is offered another way */
export const REGISTER_PROBLEM = 'The register of quotations could not be used'
/** Approve a quotation that has its number already without touching its row in the register */
export const KEEP_REGISTER_ROW = 'keep'
/** A number of the register: Q, new or renewal, the type, the year, the serial */
export const QUOTATION_NUMBER = /^Q\/[NR]\/[A-Z]+\/(\d{2})\/(\d{1,6})$/

const LABELS = new Map<string, string>(
  PERMISSION_CATEGORIES.flatMap((c) => c.permissions.map((p) => [p.key, p.label] as const))
)
export const permissionLabel = (key: string): string => LABELS.get(key) || key

/** Why a button is off for this user; the click on it offers to ask for the permission */
export const needsPermission = (key: string): string =>
  `You need the permission "${permissionLabel(key)}"`

/** What the user asks someone who can do it */
export interface HelpRequest {
  /** "unlock policy P26210001" */
  what: string
  /** Who can do it: everyone with this permission. None = the administrators */
  permission?: string
  /** To sign: goes to the person who signs (setting), else to those with `permission` */
  toSigner?: boolean
  note?: string
  linkType?: string
  linkId?: string
}
