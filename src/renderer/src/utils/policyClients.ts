export const OPEN_POLICY_CLIENTS_EVENT = 'vc-open-policy-clients'
/** A client was given to a policy, or taken off again */
export const POLICY_CLIENTS_CHANGED_EVENT = 'vc-policy-clients-changed'

/** The window with the active policies that have no broker or client */
export const openPolicyClients = (): void =>
  void window.dispatchEvent(new Event(OPEN_POLICY_CLIENTS_EVENT))
