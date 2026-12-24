import type {
  ReportCompany,
  ReportData,
  ReportPolicy,
  ReportSubject,
  ReportVessel
} from '../../../shared/reportData'
import { vesselDocIssues } from '../utils/vesselDocCompliance'

// Every column and filter of the Report Builder. A field gives, for one row, a list of items: one
// for the row's own details, one per linked record (policy, vessel, company) for the others.
// Fields of the same `link` give their items in the same order, so "one line each" puts a
// company beside its own role and phone. `k` is the record an item comes from: totals count a
// record once, although a policy sits under its owner, its manager and its broker.

export type FieldType = 'text' | 'number' | 'year' | 'money' | 'date'
export type Value = string | number | null

export interface Item {
  k: string
  v: Value
  /** Currency of an amount */
  c?: string
}

export interface Field<R = unknown> {
  id: string
  group: string
  label: string
  type: FieldType
  /** Several items per row; the name of the linked records they come from */
  link?: string
  /** Shown as one added-up figure */
  sum?: boolean
  /** A figure that makes sense added up at the bottom */
  total?: boolean
  /** Counted by record, not by different value (names, policy numbers) */
  records?: boolean
  get: (row: R) => Item[]
}

export interface SubjectDef<R = { id: string }> {
  subject: ReportSubject
  rows: R[]
  /** Rows that are picked but outside the shown ones (a sold vessel) stay in the report */
  allRows: R[]
  fields: Map<string, Field>
  /** Name and small grey text of a row in the "choose" list */
  name: (r: R) => string
  detail: (r: R) => string
  /** The column everything is sorted by when nothing else is chosen */
  nameField: string
}

export type Subjects = Partial<Record<ReportSubject, SubjectDef>>

/** Which records are counted, see ReportSpec */
export interface Scope {
  policies: string
  vessels: 'active' | 'all'
}

const sanctionText = (s: string | null): string | null =>
  s ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ') : null
const capital = (s: string | null): string | null =>
  s ? s.charAt(0).toUpperCase() + s.slice(1) : s
/** Several addresses are often typed without a space, and one such text cannot wrap */
const emails = (s: string | null): string | null => s && s.replace(/([,;])\s*/g, '$1 ')
const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/**
 * In force today: active, not replaced, and today within its period. Last year's policy often
 * stays active beside its renewal, so "active" alone counts the premium twice.
 */
export function policyInScope(p: ReportPolicy, scope: string, today: string): boolean {
  if (scope === 'all') return true
  if (scope.startsWith('y:'))
    return p.status !== 'cancelled' && p.start?.slice(0, 4) === scope.slice(2)
  if (p.status !== 'active') return false
  if (scope === 'active') return true
  return !p.replaced && (!p.start || p.start <= today) && (!p.end || p.end >= today)
}

const by = <T, K>(rows: T[], key: (r: T) => K | null | undefined): Map<K, T[]> => {
  const m = new Map<K, T[]>()
  for (const r of rows) {
    const k = key(r)
    if (k == null) continue
    const list = m.get(k)
    if (list) list.push(r)
    else m.set(k, [r])
  }
  return m
}

/** A company with its role on the vessel or policy it is linked to */
interface Party {
  company: ReportCompany
  role: string
}

export function buildSubjects(data: ReportData, scope: Scope): Subjects {
  const { can } = data
  const vesselById = new Map(data.vessels.map((v) => [v.id, v]))
  const companyById = new Map(data.companies.map((c) => [c.id, c]))
  const fleetById = new Map(data.fleets.map((f) => [f.id, f]))
  const roleOrder = new Map(data.roles.map((r, i) => [r.toLowerCase(), i]))
  const rank = (role: string): number =>
    roleOrder.get(role.toLowerCase()) ??
    (/owner/i.test(role) ? 900 : /manag/i.test(role) ? 901 : 902)
  const isOwner = (p: Party): boolean => /owner/i.test(p.role)
  const isManager = (p: Party): boolean => /manag/i.test(p.role)
  const isCareOf = (role: string): boolean => role.toLowerCase().replace(/[^a-z]/g, '') === 'co'

  const policies = data.policies.filter((p) => policyInScope(p, scope.policies, data.today))
  const inVessels = (v: ReportVessel): boolean => scope.vessels === 'all' || v.active

  // Assured per vessel (today's) and per policy (its own, else the vessel's)
  const toParties = (links: { companyId: string; role: string }[]): Party[] =>
    links
      .map((l) => ({ company: companyById.get(l.companyId), role: l.role }))
      .filter((p): p is Party => !!p.company)
      .sort((a, b) => rank(a.role) - rank(b.role))
  const vesselLinks = by(data.vesselAssureds, (a) => a.vesselId)
  const policyLinks = by(data.policyAssureds, (a) => a.policyId)
  const partiesOfVessel = new Map(
    data.vessels.map((v) => [v.id, toParties(vesselLinks.get(v.id) || [])])
  )
  const partiesOfPolicy = new Map(
    data.policies.map((p) => [
      p.id,
      policyLinks.has(p.id)
        ? toParties(policyLinks.get(p.id) || [])
        : partiesOfVessel.get(p.vesselId) || []
    ])
  )

  const policiesOfVessel = by(policies, (p) => p.vesselId)
  const policiesOfCustomer = by(policies, (p) => p.customerId)
  const docs = can.documents
    ? vesselDocIssues(
        data.vessels,
        data.documents as never,
        data.documentTypes,
        data.policyExpiries
      )
    : new Map()
  const surveysOf = by(data.surveys, (s) => s.vesselId)

  // Covers, one entry per code: two policy types may share a code and a name
  const covers: { code: string; name: string }[] = []
  for (const d of [...data.details, ...data.policies])
    if (!covers.some((c) => c.code === d.code)) covers.push({ code: d.code, name: d.cover })

  // ── Field sets, reused wherever a record of that kind is linked ──

  type F<R> = Field<R>
  const one = (k: string, v: Value | undefined, c?: string): Item[] => [{ k, v: v ?? null, c }]

  /** The details of vessels. `link` set = several vessels per row */
  const vesselFields = <R>(
    o: { id: string; group: string; link?: string; nameLabel: string },
    get: (r: R) => ReportVessel[]
  ): F<R>[] => {
    const f = (
      id: string,
      label: string,
      type: FieldType,
      val: (v: ReportVessel) => Value,
      more: Partial<F<R>> = {}
    ): F<R> => ({
      id: o.id + id,
      group: o.group,
      label,
      type,
      link: o.link,
      get: (r) => get(r).map((v) => ({ k: v.id, v: val(v) })),
      ...more
    })
    const doc = (id: 'missing' | 'expired' | 'soon', label: string): F<R> => ({
      id: `${o.id}doc-${id}`,
      group: o.link ? o.group : `Documents of the vessel`,
      label,
      type: 'text',
      link: `${o.id}doc-${id}`,
      records: true,
      get: (r) =>
        get(r).flatMap((v) =>
          ((docs.get(v.id)?.[id] || []) as string[]).map((name) => ({
            k: `${v.id}:${name}`,
            v: o.link ? `${v.name}: ${name}` : name
          }))
        )
    })
    const out: F<R>[] = [
      f('name', o.nameLabel, 'text', (v) => v.name, { records: true }),
      f('imo', 'IMO', 'text', (v) => v.imo),
      f('type', 'Vessel type', 'text', (v) => v.type),
      f('flag', 'Flag', 'text', (v) => v.flag),
      f('built', 'Built', 'year', (v) => v.built),
      f('rebuilt', 'Rebuilt', 'year', (v) => v.rebuilt),
      f('gt', 'GT', 'number', (v) => v.gt, { total: true }),
      o.link
        ? f('class', 'Class', 'text', (v) => v.classes.join(', ') || null)
        : f('class', 'Class', 'text', () => null, {
            link: `${o.id}class`,
            get: (r) => get(r).flatMap((v) => v.classes.map((c) => ({ k: `${v.id}:${c}`, v: c })))
          }),
      f('call', 'Call sign', 'text', (v) => v.callSign),
      f('registry', 'Registry number', 'text', (v) => v.registry)
    ]
    if (can.fleets)
      out.push(
        f('fleet', 'Fleet', 'text', (v) => (v.fleetId && fleetById.get(v.fleetId)?.name) || null)
      )
    out.push(
      f('status', 'Vessel status', 'text', (v) => (v.active ? 'Active' : 'Inactive')),
      f('sanctions', 'Vessel sanctions status', 'text', (v) => sanctionText(v.sanctions))
    )
    if (!o.link) out.push(f('added', 'Vessel added on', 'date', (v) => v.added))
    if (can.documents)
      out.push(
        doc('missing', 'Missing documents'),
        doc('expired', 'Expired documents'),
        doc('soon', 'Documents expiring in 30 days')
      )
    if (can.surveys && !o.link) {
      // Newest first
      const last = (v: ReportVessel): ReportData['surveys'][number] | undefined =>
        surveysOf.get(v.id)?.[0]
      const more = { group: 'Surveys of the vessel' }
      out.push(
        f('survey-date', 'Last survey', 'date', (v) => last(v)?.date ?? null, more),
        f('survey-type', 'Last survey type', 'text', (v) => last(v)?.type ?? null, more),
        f('survey-by', 'Last surveyor', 'text', (v) => last(v)?.surveyor ?? null, more),
        f(
          'defects',
          'Open defects',
          'number',
          (v) => surveysOf.get(v.id)?.reduce((n, s) => n + s.open, 0) ?? null,
          { ...more, total: true }
        )
      )
    }
    return out
  }

  const customerOf = (p: ReportPolicy): ReportCompany | undefined =>
    p.customerId ? companyById.get(p.customerId) : undefined
  const kindOf = (p: ReportPolicy): string | null =>
    p.customerId ? (p.customerType === 'broker' ? 'Broker' : 'Direct client') : null

  /** A figure of each policy, added up per currency */
  const sumOf = <R>(
    id: string,
    group: string,
    label: string,
    get: (r: R) => ReportPolicy[],
    val: (p: ReportPolicy) => number | null = (p) => p.premium
  ): F<R> => ({
    id,
    group,
    label,
    type: 'money',
    sum: true,
    total: true,
    get: (r) => get(r).map((p) => ({ k: p.id, v: val(p), c: p.currency }))
  })

  /** The policies linked to a row, and their premium in all and per cover */
  const policyFields = <R>(
    o: {
      id: string
      group: string
      vessel?: boolean
      customer?: boolean
      /** Added to every heading, where a row has two sets of policies */
      suffix?: string
    },
    get: (r: R) => ReportPolicy[]
  ): F<R>[] => {
    const f = (
      id: string,
      label: string,
      type: FieldType,
      val: (p: ReportPolicy) => Value,
      more: Partial<F<R>> = {}
    ): F<R> => ({
      id: o.id + id,
      group: o.group,
      label,
      type,
      link: `${o.id}policies`,
      get: (r) =>
        get(r).map((p) => ({ k: p.id, v: val(p), c: type === 'money' ? p.currency : undefined })),
      ...more
    })
    const fields = [
      sumOf(o.id + 'total', o.group, 'Total premium', get),
      ...covers
        .filter((c) => data.policies.some((p) => p.code === c.code))
        .map((c) =>
          sumOf(`${o.id}total-${slug(c.code)}`, o.group, `${c.name} premium`, (r: R) =>
            get(r).filter((p) => p.code === c.code)
          )
        ),
      f('number', 'Policies', 'text', (p) => p.number || `${p.cover} (no number)`, {
        records: true
      }),
      f('cover', 'Covers', 'text', (p) => p.cover),
      ...(o.vessel
        ? [
            f(
              'vessel',
              'Vessel of each policy',
              'text',
              (p) => vesselById.get(p.vesselId)?.name ?? null
            )
          ]
        : []),
      ...(o.customer && can.companies
        ? [f('customer', 'Broker / client', 'text', (p) => customerOf(p)?.name ?? null)]
        : []),
      f('premium', 'Premium of each policy', 'money', (p) => p.premium, { total: true }),
      f('start', 'Start dates', 'date', (p) => p.start),
      f('end', 'End dates', 'date', (p) => p.end),
      f('status', 'Policy status', 'text', (p) => capital(p.status))
    ]
    return o.suffix ? fields.map((x) => ({ ...x, label: `${x.label} ${o.suffix}` })) : fields
  }

  const detailValue = (p: ReportPolicy, name: string): Value => p.values[name] ?? null
  const isTotalName = (name: string): boolean => /premium|value|sum insured/i.test(name)

  /** The policy of one cover on a vessel, with all its details (deductible, NCB, limit...) */
  const coverFields = (c: { code: string; name: string }): F<ReportVessel>[] => {
    const get = (v: ReportVessel): ReportPolicy[] =>
      (policiesOfVessel.get(v.id) || []).filter((p) => p.code === c.code)
    const id = `c-${slug(c.code)}-`
    const group = `${c.name} policy`
    const f = (
      key: string,
      label: string,
      type: FieldType,
      val: (p: ReportPolicy) => Value,
      more: Partial<F<ReportVessel>> = {}
    ): F<ReportVessel> => ({
      id: id + key,
      group,
      label: `${c.name} ${label}`,
      type,
      link: `${id}policies`,
      get: (v) =>
        get(v).map((p) => ({ k: p.id, v: val(p), c: type === 'money' ? p.currency : undefined })),
      ...more
    })
    return [
      f('number', 'policy number', 'text', (p) => p.number, { records: true }),
      f('start', 'start date', 'date', (p) => p.start),
      f('end', 'end date', 'date', (p) => p.end),
      ...(can.companies
        ? [f('customer', 'broker / client', 'text', (p) => customerOf(p)?.name ?? null)]
        : []),
      f('renewal', 'renewal status', 'text', (p) => p.renewalStatus),
      ...uniqueDetails(data.details.filter((d) => d.code === c.code))
        // One premium per policy is the "premium" column of the policies group
        .filter((d) => !/^(war )?premium$/i.test(d.name))
        .map((d) =>
          f(slug(d.name), d.name, d.money ? 'money' : 'text', (p) => detailValue(p, d.name), {
            total: d.money && isTotalName(d.name)
          })
        )
    ]
  }

  /** Companies linked to a row. `role` = also what they are there */
  const companyFields = <R>(
    o: { id: string; group: string; label: string; role?: string },
    get: (r: R) => Party[]
  ): F<R>[] => {
    // One company with two roles is one record here, with both roles
    const merged = (r: R): Party[] => {
      const m = new Map<string, Party>()
      for (const p of get(r)) {
        const had = m.get(p.company.id)
        m.set(p.company.id, had ? { ...had, role: `${had.role}, ${p.role}` } : p)
      }
      return [...m.values()]
    }
    const f = (
      id: string,
      label: string,
      val: (p: Party) => Value,
      more: Partial<F<R>> = {}
    ): F<R> => ({
      id: o.id + id,
      group: o.group,
      label,
      type: 'text',
      link: `${o.id}companies`,
      get: (r) => merged(r).map((p) => ({ k: p.company.id, v: val(p) })),
      ...more
    })
    return [
      f('name', o.label, (p) => p.company.name, { records: true }),
      ...(o.role ? [f('role', o.role, (p) => p.role)] : []),
      f('type', `${o.label}: company or person`, (p) => capital(p.company.type)),
      f('email', `${o.label} email`, (p) => emails(p.company.email)),
      f('phone', `${o.label} phone`, (p) => p.company.phone),
      f('address', `${o.label} address`, (p) => p.company.address)
    ]
  }

  const customersOf = (list: ReportPolicy[]): Party[] => {
    const seen = new Set<string>()
    return list.flatMap((p) => {
      const company = customerOf(p)
      const role = kindOf(p)
      if (!company || !role || seen.has(company.id + role)) return []
      seen.add(company.id + role)
      return [{ company, role }]
    })
  }

  const own =
    <R extends { id: string }>(group: string) =>
    (
      id: string,
      label: string,
      type: FieldType,
      val: (r: R) => Value,
      more: Partial<F<R>> = {}
    ): F<R> => ({ id, group, label, type, get: (r) => one(r.id, val(r)), ...more })

  const map = <R>(fields: F<R>[]): Map<string, Field> =>
    new Map(fields.map((f) => [f.id, f as unknown as Field]))
  const out: Subjects = {}

  // ── Vessels ──
  if (can.vessels) {
    const pol = (v: ReportVessel): ReportPolicy[] => policiesOfVessel.get(v.id) || []
    const fields: F<ReportVessel>[] = vesselFields(
      { id: '', group: 'Vessel', nameLabel: 'Vessel' },
      (v: ReportVessel) => [v]
    )
    if (can.policies)
      fields.push(
        ...policyFields<ReportVessel>({ id: 'p-', group: 'Policies of the vessel' }, pol),
        ...covers
          .filter((c) => data.policies.some((p) => p.code === c.code))
          .flatMap((c) => coverFields(c))
      )
    if (can.companies) {
      const parties = (v: ReportVessel): Party[] => partiesOfVessel.get(v.id) || []
      fields.push(
        ...companyFields({ id: 'o-', group: 'Owners', label: 'Owner' }, (v: ReportVessel) =>
          parties(v).filter(isOwner)
        ),
        ...companyFields({ id: 'm-', group: 'Managers', label: 'Manager' }, (v: ReportVessel) =>
          parties(v).filter(isManager)
        ),
        ...companyFields(
          { id: 'a-', group: 'All assureds', label: 'Assured', role: 'Role' },
          parties
        )
      )
      if (can.policies)
        fields.push(
          ...companyFields(
            {
              id: 'b-',
              group: 'Brokers and clients',
              label: 'Broker / client',
              role: 'Broker or direct'
            },
            (v: ReportVessel) => customersOf(pol(v))
          )
        )
    }
    out.vessels = {
      subject: 'vessels',
      rows: data.vessels.filter(inVessels),
      allRows: data.vessels,
      fields: map(fields),
      name: (r) => (r as ReportVessel).name,
      detail: (r) => (r as ReportVessel).imo || '',
      nameField: 'name'
    }
  }

  // ── Fleets ──
  if (can.fleets && can.vessels) {
    type Fleet = ReportData['fleets'][number]
    const all = by(data.vessels, (v) => v.fleetId)
    const ves = (f: Fleet): ReportVessel[] => (all.get(f.id) || []).filter(inVessels)
    const fields: F<Fleet>[] = [
      own<Fleet>('Fleet')('name', 'Fleet', 'text', (f) => f.name),
      {
        ...own<Fleet>('Fleet')('gt', 'Total GT', 'number', () => null),
        sum: true,
        total: true,
        get: (f) => ves(f).map((v) => ({ k: v.id, v: v.gt }))
      },
      ...vesselFields(
        { id: 'v-', group: 'Vessels of the fleet', link: 'v-vessels', nameLabel: 'Vessels' },
        ves
      ).filter((x) => x.id !== 'v-fleet')
    ]
    if (can.policies)
      fields.push(
        ...policyFields<Fleet>(
          { id: 'p-', group: 'Policies of the fleet', vessel: true, customer: true },
          (f) => ves(f).flatMap((v) => policiesOfVessel.get(v.id) || [])
        )
      )
    if (can.companies) {
      const parties = (f: Fleet): Party[] => {
        const seen = new Set<string>()
        return ves(f)
          .flatMap((v) => partiesOfVessel.get(v.id) || [])
          .filter((p) => {
            const k = p.company.id + p.role
            return seen.has(k) ? false : !!seen.add(k)
          })
      }
      fields.push(
        ...companyFields({ id: 'o-', group: 'Owners', label: 'Owner' }, (f: Fleet) =>
          parties(f).filter(isOwner)
        ),
        ...companyFields({ id: 'm-', group: 'Managers', label: 'Manager' }, (f: Fleet) =>
          parties(f).filter(isManager)
        )
      )
    }
    out.fleets = {
      subject: 'fleets',
      rows: data.fleets,
      allRows: data.fleets,
      fields: map(fields),
      name: (r) => (r as Fleet).name,
      detail: () => '',
      nameField: 'name'
    }
  }

  // ── Policies ──
  if (can.policies) {
    type P = ReportPolicy
    const f = own<P>('Policy')
    const money = (id: string, label: string, val: (p: P) => Value, total = true): F<P> =>
      f(id, label, 'money', val, { total, get: (p) => one(p.id, val(p), p.currency) })
    const vessel = (p: P): ReportVessel[] => {
      const v = vesselById.get(p.vesselId)
      return v ? [v] : []
    }
    const fields: F<P>[] = [
      f('number', 'Policy number', 'text', (p) => p.number),
      f('cover', 'Cover', 'text', (p) => p.cover),
      f('start', 'Start date', 'date', (p) => p.start),
      f('end', 'End date', 'date', (p) => p.end),
      money('premium', 'Premium', (p) => p.premium),
      money('annual', 'Annual premium', (p) => p.annualPremium),
      money('before', 'Premium before discount', (p) => p.beforeDiscount),
      f('currency', 'Currency', 'text', (p) => p.currency),
      f('status', 'Policy status', 'text', (p) => capital(p.status)),
      f('renewal', 'Renewal status', 'text', (p) => p.renewalStatus),
      ...uniqueDetails(data.details)
        .filter((d) => !/^(war )?premium$/i.test(d.name))
        .map((d) =>
          d.money
            ? money(`d-${slug(d.name)}`, d.name, (p) => detailValue(p, d.name), isTotalName(d.name))
            : f(`d-${slug(d.name)}`, d.name, 'text', (p) => detailValue(p, d.name))
        ),
      ...vesselFields({ id: 'v-', group: 'Vessel', nameLabel: 'Vessel' }, vessel)
    ]
    if (can.companies) {
      const parties = (p: P): Party[] => partiesOfPolicy.get(p.id) || []
      fields.push(
        ...companyFields(
          {
            id: 'b-',
            group: 'Broker or client',
            label: 'Broker / client',
            role: 'Broker or direct'
          },
          (p: P) => customersOf([p])
        ).map((x) => ({ ...x, link: undefined })),
        ...companyFields({ id: 'o-', group: 'Owners', label: 'Owner' }, (p: P) =>
          parties(p).filter(isOwner)
        ),
        ...companyFields({ id: 'm-', group: 'Managers', label: 'Manager' }, (p: P) =>
          parties(p).filter(isManager)
        ),
        ...companyFields(
          { id: 'a-', group: 'All assureds', label: 'Assured', role: 'Role' },
          parties
        )
      )
    }
    out.policies = {
      subject: 'policies',
      rows: policies,
      allRows: data.policies,
      fields: map(fields),
      name: (r) => (r as P).number || `${(r as P).cover} (no number)`,
      detail: (r) => vesselById.get((r as P).vesselId)?.name || '',
      nameField: 'number'
    }
  }

  // ── Companies ──
  if (can.companies) {
    type C = ReportCompany
    const f = own<C>('Company')
    const vesselsOf = by(data.vesselAssureds, (a) => a.companyId)
    const assuredIn = new Map<string, ReportPolicy[]>()
    for (const p of policies)
      // "c/o" is only the postal address of the assured, not a party of the policy
      for (const id of new Set(
        (partiesOfPolicy.get(p.id) || []).filter((x) => !isCareOf(x.role)).map((x) => x.company.id)
      ))
        assuredIn.set(id, [...(assuredIn.get(id) || []), p])
    // A broker stays a broker when its policies ended: every policy counts here
    const customerKinds = new Map<string, Set<string>>()
    for (const p of data.policies) {
      const kind = kindOf(p)
      if (p.customerId && kind && p.status !== 'cancelled')
        customerKinds.set(p.customerId, (customerKinds.get(p.customerId) || new Set()).add(kind))
    }
    const ves = (c: C): ReportVessel[] => {
      const seen = new Set<string>()
      return (vesselsOf.get(c.id) || [])
        .map((a) => vesselById.get(a.vesselId))
        .filter((v): v is ReportVessel => {
          if (!v || !inVessels(v) || seen.has(v.id)) return false
          return !!seen.add(v.id)
        })
        .sort((a, b) => a.name.localeCompare(b.name))
    }
    const fields: F<C>[] = [
      f('name', 'Company', 'text', (c) => c.name),
      f('type', 'Company or person', 'text', (c) => capital(c.type)),
      f('role', 'Roles', 'text', () => null, {
        link: 'roles',
        get: (c) =>
          [
            ...(customerKinds.get(c.id) || []),
            ...new Set((vesselsOf.get(c.id) || []).map((a) => a.role))
          ].map((r) => ({ k: `${c.id}:${r}`, v: r }))
      }),
      f('email', 'Email', 'text', (c) => emails(c.email)),
      f('phone', 'Phone', 'text', (c) => c.phone),
      f('address', 'Address', 'text', (c) => c.address),
      f('identifier', 'Registration number', 'text', (c) => c.identifier),
      f('ubos', 'Beneficial owners', 'text', () => null, {
        link: 'ubos',
        records: true,
        get: (c) => c.ubos.map((u, i) => ({ k: `${c.id}:${i}`, v: u }))
      }),
      f('sanctions', 'Sanctions status', 'text', (c) => sanctionText(c.sanctions)),
      f('added', 'Added on', 'date', (c) => c.added)
    ]
    if (can.policies)
      fields.push(
        ...policyFields<C>(
          { id: 'b-', group: 'Business they bring', vessel: true },
          (c) => policiesOfCustomer.get(c.id) || []
        )
      )
    if (can.vessels) {
      const roleOn = (c: C, v: ReportVessel): string =>
        (vesselsOf.get(c.id) || [])
          .filter((a) => a.vesselId === v.id)
          .map((a) => a.role)
          .join(', ')
      const vf = vesselFields(
        {
          id: 'v-',
          group: 'Their vessels',
          link: 'v-vessels',
          nameLabel: 'Vessels'
        },
        ves
      )
      vf.splice(1, 0, {
        id: 'v-role',
        group: vf[0].group,
        label: 'Role on the vessel',
        type: 'text',
        link: 'v-vessels',
        get: (c: C) => ves(c).map((v) => ({ k: v.id, v: roleOn(c, v) }))
      })
      fields.push(...vf)
    }
    if (can.policies)
      fields.push(
        ...policyFields<C>(
          {
            id: 'a-',
            group: 'Policies as assured',
            vessel: true,
            customer: true,
            suffix: '(as assured)'
          },
          (c) => assuredIn.get(c.id) || []
        )
      )
    out.companies = {
      subject: 'companies',
      rows: data.companies,
      allRows: data.companies,
      fields: map(fields),
      name: (r) => (r as C).name,
      detail: (r) => ((r as C).type === 'person' ? 'person' : ''),
      nameField: 'name'
    }
  }

  return out
}

/** The same detail exists under several covers (NCB): one column by name */
function uniqueDetails<T extends { name: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  return list.filter((d) => {
    const k = slug(d.name)
    return seen.has(k) ? false : !!seen.add(k)
  })
}

/** Vessels with two policies of the same cover among those counted: their premium adds up twice */
export function doubledPolicies(
  data: ReportData,
  scope: string
): { vessel: string; cover: string; ids: string[] }[] {
  const names = new Map(data.vessels.map((v) => [v.id, v.name]))
  const ids = new Map<string, string[]>()
  for (const p of data.policies) {
    if (!policyInScope(p, scope, data.today)) continue
    const k = `${p.vesselId}:${p.code}`
    const had = ids.get(k)
    if (had) had.push(p.id)
    else ids.set(k, [p.id])
  }
  const policies = new Map(data.policies.map((p) => [p.id, p]))
  return [...ids.values()].flatMap((list) => {
    const p = list.length > 1 && policies.get(list[0])
    return p ? [{ vessel: names.get(p.vesselId) || '', cover: p.cover, ids: list }] : []
  })
}

/** Policies counted whose broker or client is not recorded, or was deleted from the Directory */
export function policiesWithoutClient(data: ReportData, scope: string): string[] {
  const names = new Map(data.vessels.map((v) => [v.id, v.name]))
  const known = new Set(data.companies.map((c) => c.id))
  return data.policies
    .filter(
      (p) => policyInScope(p, scope, data.today) && !(p.customerId && known.has(p.customerId))
    )
    .map((p) => `${names.get(p.vesselId) || p.number || ''} (${p.cover})`)
}
