// The folders of all vessels set in one go: what the window shows for each

export interface FolderOption {
  /** As stored: the path the office PC has */
  folder: string
  /** Documents of the vessel in it */
  files: number
  /** Its newest year folder */
  year: number | null
  /** `named` = it has the vessel's name; `other` = its documents are there, under another name */
  kind: 'named' | 'other'
  /** The number of its policy of today is in a file name there */
  proven: boolean
}
export interface VesselFolderRow {
  vesselId: string
  vesselName: string
  imo: string
  /** Has an active policy */
  insured: boolean
  options: FolderOption[]
  /** One folder, and its policy is in it: ticked in advance */
  sure: boolean
  /** Why it has to be looked at */
  note?: string
}
export interface VesselFolderList {
  rows: VesselFolderRow[]
  /** Vessels that have both folders already */
  done: number
  /** The server gives no answer: nothing can be found or set */
  away?: boolean
}
