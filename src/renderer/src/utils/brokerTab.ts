export type BrokerTab = 'vessels' | 'business' | 'profile' | 'notes'

let asked: BrokerTab | null = null

/** The tab a broker's page opens on, once (Home asks for its documents) */
export const askBrokerTab = (tab: BrokerTab): void => {
  asked = tab
}
export const askedBrokerTab = (): BrokerTab => asked || 'vessels'
export const brokerTabShown = (): void => {
  asked = null
}
