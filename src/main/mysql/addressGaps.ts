import type { Pool, RowDataPacket } from 'mysql2/promise'
import type { AddressVessel } from '../../shared/policyAddresses'

/** The companies without an address, under each vessel with an active policy they are an
 *  assured of (as it is now, or on that policy) */
export async function vesselsToReadAddresses(pool: Pool): Promise<AddressVessel[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT DISTINCT v.id AS vesselId, v.name AS vesselName, e.id, e.name
       FROM (SELECT va.vessel_id, va.entity_id
               FROM vessel_assureds va
               JOIN vessel_dynamic_policies p ON p.vessel_id = va.vessel_id AND p.status = 'active'
              UNION
             SELECT p.vessel_id, pa.entity_id
               FROM vessel_policy_assureds pa
               JOIN vessel_dynamic_policies p ON p.id = pa.policy_id AND p.status = 'active') insured
       JOIN vessels v ON v.id = insured.vessel_id
       JOIN entities e ON e.id = insured.entity_id
      WHERE e.type <> 'person'
        AND NOT EXISTS (SELECT 1 FROM entity_addresses a WHERE a.entity_id = e.id)
      ORDER BY v.name, e.name`
  )
  const out = new Map<string, AddressVessel>()
  for (const r of rows) {
    const v: AddressVessel = out.get(r.vesselId) || {
      vesselId: r.vesselId,
      vesselName: r.vesselName,
      companies: []
    }
    v.companies.push({ id: r.id, name: r.name })
    out.set(r.vesselId, v)
  }
  return [...out.values()]
}
