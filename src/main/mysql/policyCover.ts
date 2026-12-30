import type { RowDataPacket } from 'mysql2/promise'
import { createHash, randomUUID } from 'crypto'
import type { PolicyCoverInfo, PolicyReview } from '../../shared/types'
import type { MySQLAdapter } from './adapter'
import { QUOTATION_CONTENT_COLS } from './adapter'
import {
  compareFacts,
  quotationFacts,
  takenFigures,
  takenSurveys,
  type Fact,
  type TakenChoice
} from './quotationChanges'

// A policy's own cover: a hidden copy of its quotation (quotations.policy_cover = 1), made the
// first time its cover is changed on the policy. policy_documents.quotation_id stays on the
// quotation the client received (accepted, converted, renewals, numbers); everything that reads
// CONTENT for the policy uses cover_quotation_id first (shared/policyCover.ts).
// The copy carries a deleted_at, so every list, count and search leaves it out by itself; the
// recycle bin and the vessel's quotations leave it out by policy_cover.

type Row = RowDataPacket

const POLICY_COLS = `id, quotation_id, cover_quotation_id, status, signed_at, selected_alternative_id,
  selected_lol_option_id, selected_agreed_value_option_id, selected_subjectivity_ids,
  survey_warranty_texts, section_order`

const ids = (raw: unknown): string[] | null => {
  if (!raw) return null
  try {
    const v = JSON.parse(String(raw))
    return Array.isArray(v) ? v.map(String) : null
  } catch {
    return null
  }
}

async function policyRow(db: MySQLAdapter, policyId: string): Promise<Row> {
  const [[p]] = await db.pool!.query<Row[]>(
    `SELECT ${POLICY_COLS} FROM policy_documents WHERE id = ?`,
    [policyId]
  )
  if (!p) throw new Error('Policy not found')
  return p
}

function assertOpen(p: Row): void {
  if (p.status !== 'active') throw new Error('Only an active policy can be changed')
  if (p.signed_at)
    throw new Error(
      'This policy is signed and locked. Change it with an endorsement or a new revision.'
    )
}

const surveyTexts = (p: Row): { id: string; text: string }[] | null => {
  try {
    const v = p.survey_warranty_texts && JSON.parse(p.survey_warranty_texts)
    return Array.isArray(v)
      ? v.map((w) => ({ id: String(w.id), text: String(w.text || '') }))
      : null
  } catch {
    return null
  }
}

/** The subjectivities the policy keeps, null = all of its cover's. An own cover holds only those
 *  it keeps: [] then says "NIL when there are none" (see bakeChoices) */
const keptSubjectivities = (p: Row): string[] | null => {
  const kept = ids(p.selected_subjectivity_ids)
  return p.cover_quotation_id && kept?.length === 0 ? null : kept
}

const choiceOf = (p: Row): TakenChoice => ({
  alternativeId: p.selected_alternative_id,
  lolOptionId: p.selected_lol_option_id,
  agreedValueOptionId: p.selected_agreed_value_option_id,
  subjectivities: keptSubjectivities(p),
  surveys: surveyTexts(p)
})

const SCOPED_TABLES: [string, string | null][] = [
  ['quotation_clauses', 'pi_clause_id'],
  ['quotation_warranties', 'pi_warranty_id'],
  ['quotation_exclusions', 'pi_exclusion_id'],
  ['quotation_additional_clauses', 'pi_additional_clause_id'],
  ['quotation_custom_warranties', null],
  ['quotation_custom_exclusions', null],
  ['quotation_deductibles', null],
  ['quotation_text_deductibles', null],
  ['quotation_survey_warranties', null],
  ['quotation_hull_conditions', null],
  ['quotation_hull_additional_conditions', null],
  ['quotation_hull_custom_conditions', null]
]

/**
 * A policy has one cover: its copy keeps the alternative and options it took, as the quotation's
 * own figures and items, and loses the others. The row of the alternative stays (its id is the way
 * back to the quotation). Nothing is done when it is settled already. quotationFacts with `taken`
 * reads the quotation the same way, so the review compares like with like.
 */
async function settleCover(db: MySQLAdapter, coverId: string, taken: TakenChoice): Promise<void> {
  await db.inTransaction(async (conn) => {
    const rows = async (sql: string, args: string[] = [coverId]): Promise<Row[]> =>
      (await conn.query<Row[]>(sql, args))[0]
    const [q] = await rows('SELECT * FROM quotations WHERE id = ? AND policy_cover = 1 FOR UPDATE')
    if (!q) return
    const [vessels, hullAlts, piAlts, lols, values] = [
      await rows('SELECT * FROM quotation_vessels WHERE quotation_id = ?'),
      await rows('SELECT * FROM quotation_hull_alternatives WHERE quotation_id = ?'),
      await rows('SELECT * FROM quotation_pi_alternatives WHERE quotation_id = ?'),
      await rows('SELECT * FROM quotation_lol_options WHERE quotation_id = ?'),
      await rows('SELECT * FROM quotation_agreed_value_options WHERE quotation_id = ?')
    ]
    // Clauses of one vessel only are no alternatives
    const shared = hullAlts.filter((a) => !a.vessel_scope_id)
    const hullAlt = shared.length > 1 && shared.find((a) => a.id === taken.alternativeId)
    const piAlt = piAlts.length > 1 && piAlts.find((a) => a.id === taken.alternativeId)
    const alt = hullAlt || piAlt || undefined
    const lol = lols.find((o) => o.id === taken.lolOptionId)
    const agreed = values.find((o) => o.id === taken.agreedValueOptionId)
    if (!alt && !lol && !agreed) return

    const premiums = hullAlt
      ? 'quotation_hull_alt_vessel_premiums'
      : 'quotation_pi_alt_vessel_premiums'
    const figures = takenFigures(q, vessels, {
      alt,
      altPremiums: alt
        ? await rows(`SELECT * FROM ${premiums} WHERE alternative_id = ?`, [alt.id])
        : [],
      hull: !!hullAlt,
      lol,
      agreed
    })
    if (Object.keys(figures.quotation).length)
      await conn.query('UPDATE quotations SET ? WHERE id = ?', [figures.quotation, coverId])
    for (const [id, own] of Object.entries(figures.vessels))
      if (Object.keys(own).length)
        await conn.query('UPDATE quotation_vessels SET ? WHERE id = ?', [own, id])

    if (alt) {
      const table = hullAlt ? 'quotation_hull_alternatives' : 'quotation_pi_alternatives'
      const others = (hullAlt ? shared : piAlts).filter((a) => a.id !== alt.id).map((a) => a.id)
      for (const [t, item] of SCOPED_TABLES) {
        await conn.query(`DELETE FROM ${t} WHERE quotation_id = ? AND alternative_id IN (?)`, [
          coverId,
          others
        ])
        // The hull tab keeps the conditions under their alternative, also when there is one
        if (hullAlt) continue
        // Shared and its own: its own wording is the one that prints
        if (item)
          await conn.query(
            `DELETE s FROM ${t} s JOIN ${t} a ON a.quotation_id = s.quotation_id
                AND a.${item} = s.${item} AND a.vessel_scope <=> s.vessel_scope
              WHERE s.quotation_id = ? AND s.alternative_id IS NULL AND a.alternative_id = ?`,
            [coverId, alt.id]
          )
        await conn.query(
          `UPDATE ${t} SET alternative_id = NULL WHERE quotation_id = ? AND alternative_id = ?`,
          [coverId, alt.id]
        )
      }
      await conn.query(`DELETE FROM ${premiums} WHERE alternative_id IN (?)`, [[alt.id, ...others]])
      await conn.query(`DELETE FROM ${table} WHERE id IN (?)`, [others])
      const moved = hullAlt
        ? { premium_amount: null, ...(vessels.length <= 1 && { agreed_value: null }) }
        : { premium_amount: null, lol_amount: null, lol_currency: null }
      await conn.query(`UPDATE ${table} SET ? WHERE id = ?`, [moved, alt.id])
    }
    if (lol) await conn.query('DELETE FROM quotation_lol_options WHERE quotation_id = ?', [coverId])
    if (agreed)
      await conn.query('DELETE FROM quotation_agreed_value_options WHERE quotation_id = ?', [
        coverId
      ])
  })
}

/**
 * What the policy chose in the conversion (subjectivities kept, survey warranties worded) becomes
 * the content of its copy, so each is in one place and changed there.
 */
async function bakeChoices(db: MySQLAdapter, coverId: string, taken: TakenChoice): Promise<void> {
  if (!taken.subjectivities && !taken.surveys) return
  await db.inTransaction(async (conn) => {
    if (taken.subjectivities)
      await conn.query(
        `DELETE FROM quotation_subjectivities WHERE quotation_id = ?${
          taken.subjectivities.length ? ' AND id NOT IN (?)' : ''
        }`,
        [coverId, taken.subjectivities]
      )
    if (!taken.surveys) return
    const [rows] = await conn.query<Row[]>(
      'SELECT * FROM quotation_survey_warranties WHERE quotation_id = ?',
      [coverId]
    )
    const printed = takenSurveys(rows, taken.surveys)
    const kept = printed.flatMap((s) => (s.row ? [s.id] : []))
    await conn.query(
      `DELETE FROM quotation_survey_warranties WHERE quotation_id = ?${
        kept.length ? ' AND id NOT IN (?)' : ''
      }`,
      [coverId, kept]
    )
    for (const [i, { row, own }] of printed.entries())
      if (row)
        await conn.query('UPDATE quotation_survey_warranties SET ? WHERE id = ?', [
          { ...own, order_index: i },
          row.id
        ])
      else
        await conn.query('INSERT INTO quotation_survey_warranties SET ?', [
          { ...own, id: randomUUID(), quotation_id: coverId }
        ])
  })
}

/** After bakeChoices: the policies of the copy read it as it is */
async function readWhole(db: MySQLAdapter, coverId: string, policyIds: string[]): Promise<void> {
  await db.pool!.query(
    `UPDATE policy_documents SET survey_warranty_texts = NULL,
            selected_subjectivity_ids = IF(selected_subjectivity_ids IS NULL, NULL, '[]')
      WHERE cover_quotation_id = ? AND id IN (?) AND signed_at IS NULL`,
    [coverId, policyIds]
  )
}

/** The other active unsigned policies that read exactly the same cover as this one, and took the
 *  same alternative, subjectivities and survey warranties of it */
async function peersOf(db: MySQLAdapter, p: Row): Promise<Row[]> {
  const [rows] = await db.pool!.query<Row[]>(
    `SELECT pd.id, pd.policy_number AS policyNumber, v.name AS vesselName, pd.cover_quotation_id,
            pd.selected_subjectivity_ids, pd.survey_warranty_texts
       FROM policy_documents pd LEFT JOIN vessels v ON v.id = pd.vessel_id
      WHERE pd.id <> ? AND pd.status = 'active' AND pd.signed_at IS NULL
        AND ${p.cover_quotation_id ? 'pd.cover_quotation_id = ?' : 'pd.cover_quotation_id IS NULL AND pd.quotation_id = ?'}
        AND pd.selected_alternative_id <=> ? AND pd.selected_lol_option_id <=> ?
        AND pd.selected_agreed_value_option_id <=> ?
      ORDER BY v.name`,
    [
      p.id,
      p.cover_quotation_id || p.quotation_id,
      p.selected_alternative_id,
      p.selected_lol_option_id,
      p.selected_agreed_value_option_id
    ]
  )
  const prints = (r: Row): string =>
    JSON.stringify([
      keptSubjectivities(r)?.sort() ?? null,
      surveyTexts(r)?.map((w) => w.text.trim()) ?? null
    ])
  return rows.filter((r) => prints(r) === prints(p))
}

export async function getPolicyCover(db: MySQLAdapter, policyId: string): Promise<PolicyCoverInfo> {
  const p = await policyRow(db, policyId)
  const peers = await peersOf(db, p)
  return {
    own: !!p.cover_quotation_id,
    peers: peers.map((r) => ({
      id: r.id,
      policyNumber: r.policyNumber,
      vesselName: r.vesselName || null
    }))
  }
}

/** Removes a cover copy that no policy reads any more */
export async function purgeUnusedCover(db: MySQLAdapter, coverId: string | null): Promise<void> {
  if (!coverId || !db.pool) return
  const [[r]] = await db.pool.query<Row[]>(
    `SELECT (SELECT COUNT(*) FROM policy_documents WHERE cover_quotation_id = q.id OR quotation_id = q.id) AS n
       FROM quotations q WHERE q.id = ? AND q.policy_cover = 1`,
    [coverId]
  )
  if (r && Number(r.n) === 0) await db.purgeQuotationRows(coverId)
}

/** Points a policy at another copy of its cover, with the items it chose */
async function repoint(
  db: MySQLAdapter,
  p: Row,
  coverId: string | null,
  to: (id: string) => string | null
): Promise<void> {
  const one = (id: string | null): string | null => (id ? to(id) : null)
  const subj = ids(p.selected_subjectivity_ids)
  const order = ids(p.section_order)
  await db.pool!.execute(
    `UPDATE policy_documents SET cover_quotation_id = ?, selected_alternative_id = ?,
            selected_lol_option_id = ?, selected_agreed_value_option_id = ?,
            selected_subjectivity_ids = ?, section_order = ?, export_snapshot = NULL
      WHERE id = ? AND signed_at IS NULL`,
    [
      coverId,
      one(p.selected_alternative_id),
      one(p.selected_lol_option_id),
      one(p.selected_agreed_value_option_id),
      subj ? JSON.stringify(subj.map(to).filter(Boolean)) : (p.selected_subjectivity_ids ?? null),
      order ? JSON.stringify(remapSectionOrder(order, to)) : (p.section_order ?? null),
      p.id
    ]
  )
}

/** Custom sections stand in a section order as custom:<id> */
export function remapSectionOrder(order: string[], to: (id: string) => string | null): string[] {
  return order
    .map((k) => {
      if (!k.startsWith('custom:')) return k
      const id = to(k.slice(7))
      return id ? `custom:${id}` : null
    })
    .filter((k): k is string => !!k)
}

/**
 * Opens the cover of a policy for changes and returns the copy to edit. `withIds` = the other
 * policies the change is also for; they share the copy. A policy left out keeps the cover it had.
 */
export async function openPolicyCover(
  db: MySQLAdapter,
  policyId: string,
  withIds: string[],
  userId: string
): Promise<{ coverId: string; created: boolean; policies: string[] }> {
  return db.withNamedLock('vc_policy_cover', async () => {
    const pool = db.pool!
    const p = await policyRow(db, policyId)
    assertOpen(p)
    const peers = (await peersOf(db, p)).filter((r) => withIds.includes(r.id))
    if (peers.length !== new Set(withIds).size)
      throw new Error('One of the other policies has changed. Close this and try again.')
    const chosen = [policyId, ...peers.map((r) => r.id as string)]
    const old: string | null = p.cover_quotation_id
    if (old) {
      // Signed policies and earlier revisions count as readers: their cover is never changed
      const [readers] = await pool.query<Row[]>(
        'SELECT id FROM policy_documents WHERE cover_quotation_id = ?',
        [old]
      )
      if (readers.every((r) => chosen.includes(r.id))) {
        const taken = choiceOf(p)
        await settleCover(db, old, taken)
        // A copy made before 2026-12-30: the survey warranties still name the quotation's
        const copyOf = await coverMap(db, old)
        await bakeChoices(db, old, {
          ...taken,
          surveys: taken.surveys?.map((w) => ({ ...w, id: copyOf[w.id] || w.id }))
        })
        await readWhole(db, old, chosen)
        return { coverId: old, created: false, policies: chosen }
      }
    }
    const sourceId: string = old || p.quotation_id
    const coverId = randomUUID()
    const cols = QUOTATION_CONTENT_COLS.join(', ')
    let map: Record<string, string>
    try {
      const fk = await db.fkOff()
      try {
        await fk.execute(
          `INSERT INTO quotations (id, reference_number, quotation_date, status, title,
              revision_number, revision_group_id, is_locked, created_by, deleted_at, policy_cover, ${cols})
           SELECT ?, reference_number, quotation_date, 'cover', title, 0, ?, FALSE, ?, NOW(), 1, ${cols}
             FROM quotations WHERE id = ?`,
          [coverId, coverId, userId, sourceId]
        )
      } finally {
        await fk.done()
      }
      map = await db.cloneQuotationJunctions(sourceId, coverId)
      // From the quotation's own items to the copy's, to go back to the quotation later
      let fromQuotation = map
      if (old) {
        const before = await coverMap(db, old)
        fromQuotation = {}
        // An option taken over by the copy before has no row any more: its id stays as it is
        const took = Object.values(choiceOf(p))
        for (const [q, c] of Object.entries(before))
          if (map[c] || took.includes(c)) fromQuotation[q] = map[c] || c
      }
      const mine = (id: string | null): string | null => (id ? map[id] || id : null)
      await settleCover(db, coverId, {
        alternativeId: mine(p.selected_alternative_id),
        lolOptionId: mine(p.selected_lol_option_id),
        agreedValueOptionId: mine(p.selected_agreed_value_option_id)
      })
      const taken = choiceOf(p)
      await bakeChoices(db, coverId, {
        subjectivities: taken.subjectivities?.map((id) => map[id] || id),
        surveys: taken.surveys?.map((w) => ({ ...w, id: map[w.id] || fromQuotation[w.id] || w.id }))
      })
      await pool.execute('UPDATE quotations SET policy_cover_map = ? WHERE id = ?', [
        JSON.stringify(fromQuotation),
        coverId
      ])
      for (const id of chosen)
        await repoint(db, await policyRow(db, id), coverId, (x) => map[x] || x)
      await readWhole(db, coverId, chosen)
    } catch (e) {
      // Half a copy is worse than none. A policy already moved to it keeps it whole
      await purgeUnusedCover(db, coverId).catch(() => {})
      throw e
    }
    await purgeUnusedCover(db, old)
    return { coverId, created: true, policies: chosen }
  })
}

async function coverMap(db: MySQLAdapter, coverId: string): Promise<Record<string, string>> {
  const [[r]] = await db.pool!.query<Row[]>(
    'SELECT policy_cover_map AS m FROM quotations WHERE id = ?',
    [coverId]
  )
  try {
    return (r?.m && JSON.parse(r.m)) || {}
  } catch {
    return {}
  }
}

/** The policy reads its quotation again; the changes made on its cover are dropped */
export async function dropPolicyCover(db: MySQLAdapter, policyId: string): Promise<void> {
  await db.withNamedLock('vc_policy_cover', async () => {
    const p = await policyRow(db, policyId)
    assertOpen(p)
    const cover: string | null = p.cover_quotation_id
    if (!cover) return
    const back = new Map(Object.entries(await coverMap(db, cover)).map(([q, c]) => [c, q]))
    await repoint(db, p, null, (id) => back.get(id) || null)
    // The copy held only the subjectivities it kept: the quotation's are all back
    if (!keptSubjectivities(p))
      await db.pool!.execute(
        'UPDATE policy_documents SET selected_subjectivity_ids = NULL WHERE id = ?',
        [policyId]
      )
    await purgeUnusedCover(db, cover)
  })
}

/** The quotation was revised and its policies moved to the revision: a policy with its own cover
 *  keeps it, only the way back to the quotation's items follows */
export async function remapCovers(
  db: MySQLAdapter,
  revisionId: string,
  itemIdMap: Record<string, string>
): Promise<void> {
  const [rows] = await db.pool!.query<Row[]>(
    `SELECT DISTINCT cover_quotation_id AS id FROM policy_documents
      WHERE quotation_id = ? AND cover_quotation_id IS NOT NULL`,
    [revisionId]
  )
  for (const r of rows) {
    const map = await coverMap(db, r.id)
    const next = Object.fromEntries(Object.entries(map).map(([q, c]) => [itemIdMap[q] || q, c]))
    await db.pool!.execute('UPDATE quotations SET policy_cover_map = ? WHERE id = ?', [
      JSON.stringify(next),
      r.id
    ])
  }
}

// ==================== Review ====================

const text = (v: unknown): string => (v == null ? '' : String(v).trim())
const day = (v: unknown): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(v))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : text(v)
}
const amount = (v: unknown): string =>
  v == null || v === ''
    ? ''
    : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const yes = (v: unknown): string => (v == null || !Number(v) ? '' : 'Yes')

/** Everything a policy prints: its own fields, then its cover. The policy number, the export and
 *  the signing bookkeeping are left out: they change after the review without a change of content */
async function policyFacts(db: MySQLAdapter, policyId: string): Promise<Fact[]> {
  const pool = db.pool!
  const [[[p]], [instalments], [insured], [cards], [chosen]] = await Promise.all([
    pool.query<Row[]>(
      `SELECT pd.*, b.name AS bank, v.name AS v_name, v.imo_number AS v_imo, v.built_year AS v_built,
              v.rebuilt_year AS v_rebuilt, v.gross_tonnage AS v_gt, v.call_sign AS v_call,
              v.vessel_type AS v_type, v.classification_society AS v_class, fs.name AS v_flag
         FROM policy_documents pd
         LEFT JOIN banks b ON b.id = pd.bank_id
         LEFT JOIN vessels v ON v.id = pd.vessel_id
         LEFT JOIN flag_states fs ON fs.id = v.flag_state_id
        WHERE pd.id = ?`,
      [policyId]
    ),
    pool.query<Row[]>(
      'SELECT * FROM policy_doc_instalments WHERE policy_doc_id = ? ORDER BY instalment_number',
      [policyId]
    ),
    pool.query<Row[]>(
      `SELECT a.role, a.address_text, COALESCE(e.name, a.entity_name) AS name
         FROM policy_doc_addresses a LEFT JOIN entities e ON e.id = a.entity_id
        WHERE a.policy_doc_id = ? ORDER BY a.\`order\`, a.id`,
      [policyId]
    ),
    pool.query<Row[]>(
      `SELECT * FROM policy_blue_cards WHERE policy_doc_id = ? AND status = 'active'
        ORDER BY card_type, card_number`,
      [policyId]
    ),
    // What the policy chose of its cover, by name: a copy of the cover has other ids
    pool.query<Row[]>(
      `SELECT x.id, x.label FROM policy_documents pd JOIN (
          SELECT id, quotation_id AS q, title AS label FROM quotation_custom_sections
          UNION ALL SELECT id, quotation_id, label FROM quotation_pi_alternatives
          UNION ALL SELECT id, quotation_id, label FROM quotation_hull_alternatives
          UNION ALL SELECT id, quotation_id, CONCAT_WS(' ', label, currency, amount) FROM quotation_lol_options
          UNION ALL SELECT id, quotation_id, CONCAT_WS(' ', label, currency, amount) FROM quotation_agreed_value_options
        ) x ON x.q = COALESCE(pd.cover_quotation_id, pd.quotation_id)
        WHERE pd.id = ?`,
      [policyId]
    )
  ])
  if (!p) throw new Error('Policy not found')
  const labels = new Map(chosen.map((r) => [r.id as string, text(r.label)]))
  const named = (id: unknown): string => (id ? (labels.get(String(id)) ?? 'not on the cover') : '')
  const out: Fact[] = []
  const add = (section: string, name: string, value: string): void => {
    if (value) out.push({ section, name, values: { '': value } })
  }
  add('Policy', 'From', `${day(p.inception_date)} ${text(p.inception_time)}`.trim())
  add('Policy', 'To', `${day(p.expiry_date)} ${text(p.expiry_time)}`.trim())
  add('Policy', 'Time zone', text(p.timezone))
  add('Policy', 'Addresses shown', yes(p.show_addresses))
  add('Policy', 'Broker hidden', yes(p.hide_broker))
  add(
    'Policy',
    'A company with several roles',
    p.merge_roles == null ? '' : Number(p.merge_roles) ? 'Once' : 'A line for each role'
  )
  add('Policy', 'QR code', p.qr_enabled == null ? '' : Number(p.qr_enabled) ? 'Yes' : 'No')
  add('Policy', 'Our share', text(p.our_share))
  add('Policy', 'Days for the subjectivities', text(p.subjectivity_days))
  const wording = (name: string, v: unknown): void => {
    if (text(v)) out.push({ section: 'Policy', name, values: {}, text: text(v) })
  }
  wording('Opening clause', p.opening_clause)
  wording('Important notice', p.important_notice)
  wording('Closing city', p.closing_city)
  wording('Cancel and replace text', p.cancel_replace_text)
  wording(
    'Section order',
    ids(p.section_order)
      ?.map((k) => (k.startsWith('custom:') ? named(k.slice(7)) : k))
      .join('\n')
  )
  add('Policy', 'Alternative', named(p.selected_alternative_id))
  add('Policy premium', 'Premium', amount(p.premium_amount))
  add('Policy premium', 'Per annum', amount(p.per_annum_premium))
  add('Policy premium', 'Commission %', text(p.commission_percent))
  add('Policy premium', 'Exchange rate', text(p.exchange_rate))
  add('Policy premium', 'Bank', text(p.bank))
  add('Policy premium', 'UPCC title', text(p.upcc_title))
  add(
    'Policy premium',
    'Non-refundable',
    `${text(p.non_refundable_type)} ${text(p.non_refundable_percent)}`.trim()
  )
  if (Number(p.outstanding_premium_enabled))
    out.push({
      section: 'Policy premium',
      name: 'Outstanding premium notice',
      values: { '': 'Yes' },
      text: text(p.outstanding_premium_text)
    })
  for (const i of instalments)
    add(
      'Instalments',
      `Instalment ${i.instalment_number}`,
      `${day(i.due_date)}: ${amount(i.premium_amount)}${
        Number(i.commission_amount) ? `, commission ${amount(i.commission_amount)}` : ''
      }${Number(i.is_non_refundable) ? ', non-refundable' : ''}`
    )
  for (const a of insured)
    out.push({
      section: 'Insured',
      name: `${text(a.name)} (${text(a.role)})`,
      values: { address: text(a.address_text).replace(/\s+/g, ' ') }
    })
  add('Vessel', 'Name', text(p.v_name))
  add('Vessel', 'IMO', text(p.v_imo))
  add('Vessel', 'Flag', text(p.v_flag))
  add('Vessel', 'Class', text(p.v_class))
  add('Vessel', 'Type', text(p.v_type))
  add('Vessel', 'Built', [text(p.v_built), text(p.v_rebuilt)].filter(Boolean).join(' / '))
  add('Vessel', 'Gross tonnage', text(p.v_gt))
  add('Vessel', 'Call sign', text(p.v_call))
  for (const c of cards)
    out.push({
      section: 'Blue cards',
      name: text(c.card_type),
      values: {
        period: `${day(c.inception_date)} - ${day(c.expiry_date)}`,
        owner: [text(c.owner_name), text(c.owner_address)].filter(Boolean).join(', '),
        port: text(c.port_of_registry),
        'addressed to': [text(c.addressed_to_name), text(c.addressed_to_address)]
          .filter(Boolean)
          .join(', ')
      },
      text: [text(c.additional_owners), text(c.cancel_replace_text)].join('')
    })
  return [
    ...out,
    ...(await quotationFacts(pool, p.cover_quotation_id || p.quotation_id, choiceOf(p)))
  ]
}

const tokenOf = (content: string): string => createHash('sha1').update(content).digest('hex')

export async function getPolicyReview(db: MySQLAdapter, policyId: string): Promise<PolicyReview> {
  const pool = db.pool!
  const [[p]] = await pool.query<Row[]>(
    `SELECT pd.quotation_id, pd.cover_quotation_id, pd.reviewed_at, pd.review_content, pd.created_at,
            pd.review_skip_by, pd.review_skip_at, pd.review_skip_reason, pd.review_skip_content,
            pd.signed_at, pd.selected_alternative_id, pd.selected_lol_option_id,
            pd.selected_agreed_value_option_id, pd.selected_subjectivity_ids,
            pd.survey_warranty_texts,
            COALESCE(NULLIF(c.full_name, ''), c.username) AS preparedBy,
            COALESCE(NULLIF(r.full_name, ''), r.username) AS reviewedBy
       FROM policy_documents pd
       LEFT JOIN users c ON c.id = pd.created_by
       LEFT JOIN users r ON r.id = pd.reviewed_by
      WHERE pd.id = ?`,
    [policyId]
  )
  if (!p) throw new Error('Policy not found')
  const back = p.cover_quotation_id
    ? new Map(
        Object.entries(await coverMap(db, p.cover_quotation_id)).map(([q, c]) => [c, q] as const)
      )
    : null
  const onQuotation = (id: string | null): string | null =>
    id ? (back ? back.get(id) || null : id) : null
  const [now, fromQuotation] = await Promise.all([
    policyFacts(db, policyId),
    p.cover_quotation_id
      ? Promise.all([
          quotationFacts(pool, p.quotation_id, {
            alternativeId: onQuotation(p.selected_alternative_id),
            lolOptionId: onQuotation(p.selected_lol_option_id),
            agreedValueOptionId: onQuotation(p.selected_agreed_value_option_id)
          }),
          quotationFacts(pool, p.cover_quotation_id, choiceOf(p))
        ]).then(([a, b]) => compareFacts(a, b))
      : []
  ])
  const content = JSON.stringify(now)
  // Signed after its review: what changes later (the vessel's flag...) is an endorsement
  const valid = !!p.reviewed_at && (!!p.signed_at || content === p.review_content)
  return {
    preparedBy: p.preparedBy || null,
    preparedAt: p.created_at ? new Date(p.created_at).toISOString() : null,
    reviewedBy: p.reviewedBy || null,
    reviewedAt: p.reviewed_at ? new Date(p.reviewed_at).toISOString() : null,
    valid,
    wentAhead:
      p.review_skip_at && (p.signed_at || content === p.review_skip_content)
        ? {
            by: p.review_skip_by || 'unknown',
            at: new Date(p.review_skip_at).toISOString(),
            reason: p.review_skip_reason || ''
          }
        : null,
    changedSince:
      p.reviewed_at && !valid
        ? compareFacts(JSON.parse(p.review_content || '[]') as Fact[], now)
        : [],
    coverChanges: fromQuotation,
    chosenOnQuotation: {
      alternativeId: onQuotation(p.selected_alternative_id),
      lolOptionId: onQuotation(p.selected_lol_option_id)
    },
    token: tokenOf(content)
  }
}

/** `token` = what the reviewer had on the screen (getPolicyReview): a change since is refused */
export async function markPolicyReviewed(
  db: MySQLAdapter,
  policyId: string,
  userId: string,
  token: string
): Promise<void> {
  assertOpen(await policyRow(db, policyId))
  const content = JSON.stringify(await policyFacts(db, policyId))
  if (tokenOf(content) !== token)
    throw new Error('The policy was changed while you were reading it. Read it again.')
  await db.pool!.execute(
    `UPDATE policy_documents SET reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, review_content = ?,
            review_skip_by = NULL, review_skip_at = NULL, review_skip_reason = NULL,
            review_skip_content = NULL
      WHERE id = ?`,
    [userId, content, policyId]
  )
}

/** Signed or printed without a review, with the reason (user 2026-12-30). A change of the policy
 *  after it asks again */
export async function skipPolicyReview(
  db: MySQLAdapter,
  policyId: string,
  by: string,
  reason: string
): Promise<void> {
  assertOpen(await policyRow(db, policyId))
  await db.pool!.execute(
    `UPDATE policy_documents SET review_skip_by = ?, review_skip_at = CURRENT_TIMESTAMP,
            review_skip_reason = ?, review_skip_content = ? WHERE id = ?`,
    [by, reason, JSON.stringify(await policyFacts(db, policyId)), policyId]
  )
}

/** Before a policy is signed: reviewed, or gone ahead with a reason */
export async function assertPolicyReviewed(db: MySQLAdapter, policyId: string): Promise<void> {
  const [[p]] = await db.pool!.query<Row[]>(
    `SELECT reviewed_at, review_content, review_skip_at, review_skip_content
       FROM policy_documents WHERE id = ?`,
    [policyId]
  )
  if (!p) throw new Error('Policy not found')
  const content = JSON.stringify(await policyFacts(db, policyId))
  if (p.review_skip_at && p.review_skip_content === content) return
  if (!p.reviewed_at) throw new Error('Review the policy before it is signed')
  if (content !== p.review_content)
    throw new Error('The policy was changed after its review. Review it again before it is signed')
}
