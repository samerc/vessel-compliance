import { MySQLAdapter } from '../mysql/adapter'
import type { RowDataPacket } from 'mysql2/promise'

// Local calendar date (toISOString is UTC: between midnight and 03:00 in Beirut it gave yesterday)
const localISO = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export class DailyAlertScheduler {
  private db: MySQLAdapter
  private timer: NodeJS.Timeout | null = null
  private intervalTimer: NodeJS.Timeout | null = null
  private closeTimer: NodeJS.Timeout | null = null

  constructor(db: MySQLAdapter) {
    this.db = db
  }

  async start(): Promise<void> {
    // Records renewed by a policy close once their end date has passed: not an alert, so this
    // runs whatever the alert settings (at start, then every 6 hours)
    void this.closeRenewed()
    this.closeTimer = setInterval(() => void this.closeRenewed(), 6 * 60 * 60 * 1000)

    // Load settings
    const enabled = await this.db.getSetting('daily_alerts_enabled')
    if (enabled === 'false') return

    const timeStr = (await this.db.getSetting('daily_alerts_time')) || '08:00'

    // Calculate ms until next run
    const now = new Date()
    const [hours, minutes] = timeStr.split(':').map(Number)
    const next = new Date(now)
    next.setHours(hours, minutes, 0, 0)
    if (next <= now) next.setDate(next.getDate() + 1)

    const msUntilFirst = next.getTime() - now.getTime()
    const DAY_MS = 24 * 60 * 60 * 1000

    // Check if we missed today's run (app was closed)
    const lastRun = await this.db.getSetting('daily_alerts_last_run')
    const today = localISO(new Date())
    if (lastRun !== today) {
      console.log('[DailyAlerts] Missed run detected — running immediately')
      void this.run()
    }

    console.log(
      `[DailyAlerts] Next scheduled run at ${next.toLocaleString()} (in ${Math.round(msUntilFirst / 60000)} min)`
    )

    this.timer = setTimeout(() => {
      void this.run()
      this.intervalTimer = setInterval(() => void this.run(), DAY_MS)
    }, msUntilFirst)
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    if (this.intervalTimer) clearInterval(this.intervalTimer)
    if (this.closeTimer) clearInterval(this.closeTimer)
  }

  private async closeRenewed(): Promise<void> {
    try {
      const n = await this.db.closeRenewedVesselPolicies()
      if (n) console.log(`[DailyAlerts] ${n} renewed record(s) closed after their end date`)
    } catch (err) {
      console.error('[DailyAlerts] Closing renewed records failed:', err)
    }
  }

  async run(): Promise<void> {
    // Every open app has this scheduler: only one workstation runs it, once a day
    const release = await this.db.tryNamedLock('vc_daily_alerts').catch(() => null)
    if (!release) {
      console.log('[DailyAlerts] Running on another workstation, skipping')
      return
    }
    try {
      await this.runLocked()
    } finally {
      await release().catch(() => {})
    }
  }

  private async runLocked(): Promise<void> {
    console.log('[DailyAlerts] Running daily alert check...')

    // Check if already ran today
    const lastRun = await this.db.getSetting('daily_alerts_last_run')
    const today = localISO(new Date())
    if (lastRun === today) {
      console.log('[DailyAlerts] Already ran today, skipping')
      return
    }

    try {
      // Load thresholds
      const docExpiryDays = parseInt(
        (await this.db.getSetting('daily_alerts_doc_expiry_days')) || '30',
        10
      )
      const policyExpiryDays = parseInt(
        (await this.db.getSetting('daily_alerts_policy_expiry_days')) || '60',
        10
      )
      const warrantyDays = parseInt(
        (await this.db.getSetting('daily_alerts_warranty_days')) || '14',
        10
      )
      const blueCardDays = parseInt(
        (await this.db.getSetting('daily_alerts_blue_card_days')) || '30',
        10
      )

      await this.checkDocumentExpiry(docExpiryDays)
      await this.checkMissingDocuments()
      await this.checkPolicyExpiry(policyExpiryDays)
      await this.checkCoverEndedWithoutRenewal(lastRun)
      await this.checkBlueCardExpiry(blueCardDays)
      await this.checkWarrantyDeadlines(warrantyDays)
      await this.checkEndorsementReminders()

      await this.db.setSetting('daily_alerts_last_run', today)
      console.log('[DailyAlerts] Completed')
    } catch (err) {
      console.error('[DailyAlerts] Error:', err)
    }
  }

  private async checkDocumentExpiry(days: number): Promise<void> {
    if (!this.db.pool) return
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + days)
    const futureDateStr = localISO(futureDate)
    const todayStr = localISO(new Date())

    const [rows] = await this.db.pool.query(
      `SELECT vd.vessel_id, v.name as vesselName, COALESCE(dt.name, ct.name) as docTypeName, vd.expiry_date as expiryDate
       FROM vessel_documents vd
       JOIN vessels v ON vd.vessel_id = v.id
       LEFT JOIN document_types dt ON vd.document_type_id = dt.id
       LEFT JOIN vessel_custom_doc_types ct ON vd.document_type_id = ct.id
       WHERE v.is_active = TRUE
       AND vd.expiry_date IS NOT NULL
       AND vd.expiry_date > ?
       AND vd.expiry_date <= ?
       AND vd.file_path IS NOT NULL`,
      [todayStr, futureDateStr]
    )

    const items = rows as RowDataPacket[]
    if (items.length > 0) {
      const summary =
        items.length === 1
          ? `${items[0].docTypeName} for ${items[0].vesselName} expires ${items[0].expiryDate}`
          : `${items.length} documents expiring within ${days} days`
      await this.db.notifyGroupsForEvent(
        'document_expiring',
        'Documents expiring soon',
        summary,
        items.length === 1 ? 'vessel' : undefined,
        items.length === 1 ? items[0].vessel_id : undefined
      )
    }
  }

  private async checkMissingDocuments(): Promise<void> {
    if (!this.db.pool) return
    // Count active vessels with required docs that have no file uploaded
    const [rows] = await this.db.pool.query(
      `SELECT COUNT(DISTINCT v.id) as cnt
       FROM vessels v
       CROSS JOIN document_types dt
       LEFT JOIN vessel_documents vd ON vd.vessel_id = v.id AND vd.document_type_id = dt.id AND vd.file_path IS NOT NULL
       WHERE v.is_active = TRUE AND dt.required = TRUE AND vd.id IS NULL`
    )
    const count = (rows as RowDataPacket[])[0]?.cnt || 0
    if (count > 0) {
      await this.db.notifyGroupsForEvent(
        'document_missing',
        'Missing required documents',
        `${count} vessels have missing required documents`,
        undefined,
        undefined
      )
    }
  }

  private async checkPolicyExpiry(days: number): Promise<void> {
    if (!this.db.pool) return
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + days)
    const futureDateStr = localISO(futureDate)
    // From tomorrow: what ends today is told by checkCoverEndedWithoutRenewal
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)

    // The policy records of the vessels, so Word policies and those of the app alike
    const items = await this.db.getCoversEndedWithoutRenewal(localISO(tomorrow), futureDateStr)
    if (items.length > 0) {
      const summary =
        items.length === 1
          ? `${items[0].typeName} cover of ${items[0].vesselName} ends on ${items[0].endDate} and has no renewal`
          : `${items.length} policies end within ${days} days and have no renewal`
      await this.db.notifyGroupsForEvent(
        'policy_expiring',
        'Policies expiring soon',
        summary,
        items.length === 1 ? 'vessel' : undefined,
        items.length === 1 ? items[0].vesselId : undefined
      )
    }
  }

  /**
   * A vessel's cover that ends today (or on a day since the last run, at most a week back) with
   * no next record of the same cover: the office is told (user 2026-12-22)
   */
  private async checkCoverEndedWithoutRenewal(lastRun: string | null): Promise<void> {
    try {
      const today = localISO(new Date())
      const weekAgo = new Date()
      weekAgo.setDate(weekAgo.getDate() - 7)
      let from = localISO(weekAgo)
      if (lastRun && /^\d{4}-\d{2}-\d{2}$/.test(lastRun)) {
        const next = new Date(`${lastRun}T12:00`)
        next.setDate(next.getDate() + 1)
        if (localISO(next) > from) from = localISO(next)
      }
      if (from > today) from = today
      const items = await this.db.getCoversEndedWithoutRenewal(from, today)
      if (items.length === 0) return
      const one = items[0]
      const summary =
        items.length === 1
          ? `${one.typeName} cover of ${one.vesselName} ended on ${one.endDate} and has no renewal`
          : `${items.length} covers ended with no renewal: ` +
            items
              .slice(0, 5)
              .map((i) => `${i.vesselName} (${i.typeName}, ${i.endDate})`)
              .join(', ') +
            (items.length > 5 ? ', ...' : '')
      await this.db.notifyGroupsForEvent(
        'policy_expiring',
        'Cover ended with no renewal',
        summary,
        items.length === 1 ? 'vessel' : undefined,
        items.length === 1 ? one.vesselId : undefined
      )
    } catch (err) {
      console.error('[DailyAlerts] Cover-ended check error:', err)
    }
  }

  private async checkBlueCardExpiry(days: number): Promise<void> {
    if (!this.db.pool) return
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + days)
    const futureDateStr = localISO(futureDate)
    const todayStr = localISO(new Date())

    const [rows] = await this.db.pool.query(
      `SELECT bc.card_number as cardNumber, bc.card_type as cardType, bc.expiry_date as expiryDate
       FROM policy_blue_cards bc
       LEFT JOIN policy_documents pd ON bc.policy_doc_id = pd.id
       LEFT JOIN vessel_dynamic_policies vdp ON bc.vessel_policy_id = vdp.id
       WHERE bc.status = 'active'
       AND (pd.id IS NOT NULL OR vdp.status = 'active')
       AND bc.expiry_date IS NOT NULL
       AND bc.expiry_date > ?
       AND bc.expiry_date <= ?`,
      [todayStr, futureDateStr]
    )

    const items = rows as RowDataPacket[]
    if (items.length > 0) {
      const summary =
        items.length === 1
          ? `Blue card ${items[0].cardNumber} (${items[0].cardType}) expires ${items[0].expiryDate}`
          : `${items.length} blue cards expiring within ${days} days`
      await this.db.notifyGroupsForEvent(
        'blue_card_expiring',
        'Blue cards expiring soon',
        summary,
        undefined,
        undefined
      )
    }
  }

  private async checkWarrantyDeadlines(days: number): Promise<void> {
    if (!this.db.pool) return
    const futureDate = new Date()
    futureDate.setDate(futureDate.getDate() + days)
    const futureDateStr = localISO(futureDate)
    const todayStr = localISO(new Date())

    const [rows] = await this.db.pool.query(
      `SELECT sw.id, sw.description, sw.inception_date as inceptionDate,
              sw.deadline_days as deadlineDays,
              DATE_ADD(sw.inception_date, INTERVAL COALESCE(sw.deadline_days, 0) DAY) as deadlineDate,
              v.name as vesselName
       FROM survey_warranties sw
       JOIN vessels v ON sw.vessel_id = v.id
       WHERE sw.status IN ('pending', 'survey_done')
       AND sw.deadline_type = 'days'
       AND sw.deadline_days IS NOT NULL
       AND DATE_ADD(sw.inception_date, INTERVAL sw.deadline_days DAY) > ?
       AND DATE_ADD(sw.inception_date, INTERVAL sw.deadline_days DAY) <= ?`,
      [todayStr, futureDateStr]
    )

    const items = rows as RowDataPacket[]
    if (items.length > 0) {
      const summary =
        items.length === 1
          ? `Warranty for ${items[0].vesselName}: ${items[0].description} due ${items[0].deadlineDate}`
          : `${items.length} survey warranties due within ${days} days`
      await this.db.notifyGroupsForEvent(
        'survey_warranty_deadline',
        'Survey warranty deadlines approaching',
        summary,
        undefined,
        undefined
      )
    }
  }

  private async checkEndorsementReminders(): Promise<void> {
    if (!this.db.pool) return
    try {
      const due = await this.db.getEndorsementsDue()
      if (due.length > 0) {
        const summary =
          due.length === 1
            ? `Endorsement reminder for ${due[0].vesselName} (${due[0].surveyType || 'survey'} on ${due[0].surveyDate})`
            : `${due.length} endorsement reminders are due`
        await this.db.notifyGroupsForEvent(
          'endorsement_due',
          'Endorsement reminders due',
          summary,
          undefined,
          undefined
        )
      }
    } catch (err) {
      console.error('[DailyAlerts] Endorsement check error:', err)
    }
  }
}
