export const OPEN_VESSEL_FOLDERS_EVENT = 'vc-open-vessel-folders'

/** The window that sets the folders of all vessels in one go */
export const openAllVesselFolders = (): void =>
  void window.dispatchEvent(new Event(OPEN_VESSEL_FOLDERS_EVENT))
