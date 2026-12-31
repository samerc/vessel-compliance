import { askedForVessel } from '../../../shared/entityTypes'
import { useState, useEffect, useMemo } from 'react'
import type { jsPDF } from 'jspdf'
import type { RowInput } from 'jspdf-autotable'
import {
  Download,
  FileText,
  Users,
  AlertCircle,
  CheckCircle,
  Briefcase,
  Copy,
  Search,
  Archive
} from 'lucide-react'
import { Badge, EmptyState, Field, Modal } from './ui'
import { useToast } from '../contexts/ToastContext'
import { getReportSettings, tintColor } from '../services/ReportSettingsService'
import { formatDate } from '../utils/dateUtils'
import type { VesselDocument } from '../../../shared/types'
import { buildVesselRow, type CustomerGroup } from '../services/customerComplianceRows'

type DocWithAutoTable = jsPDF & { lastAutoTable: { finalY: number } }

export default function CustomerComplianceReport(): React.JSX.Element {
  const { showSuccess, showError } = useToast()

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('all')
  const [copyingMissing, setCopyingMissing] = useState(false)
  const [customers, setCustomers] = useState<{ id: string; name: string }[]>([])

  // Batch ZIP export
  const [showZipModal, setShowZipModal] = useState(false)
  const [zipSelectedIds, setZipSelectedIds] = useState<Set<string>>(new Set())
  const [zipSearch, setZipSearch] = useState('')
  const [exportingZip, setExportingZip] = useState(false)
  const [zipProgress, setZipProgress] = useState<{ current: number; total: number } | null>(null)
  const [groups, setGroups] = useState<CustomerGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportingPortfolio, setExportingPortfolio] = useState<string | null>(null)

  useEffect(() => {
    const loadCustomers = async (): Promise<void> => {
      const [entitiesRaw, policiesRaw] = await Promise.all([
        window.api.getEntities(),
        window.api.getAllVesselDynamicPolicies()
      ])
      const entities = Array.isArray(entitiesRaw) ? entitiesRaw : []
      const policies = Array.isArray(policiesRaw) ? policiesRaw : []
      const customerIds = new Set(
        policies
          .filter((p) => p.status === 'active' && p.customerEntityId)
          .map((p) => p.customerEntityId!)
      )
      const list = entities
        .filter((e) => customerIds.has(e.id))
        .sort((a, b) => a.name.localeCompare(b.name))
      setCustomers(list)
    }
    loadCustomers()
  }, [])

  const loadReport = async (): Promise<void> => {
    setLoading(true)
    try {
      const [vesselsRaw, entitiesRaw, docTypesRaw, allVesselDocsRaw, allAssuredsRaw, policiesRaw] =
        await Promise.all([
          window.api.getVessels(),
          window.api.getEntities(),
          window.api.getDocumentTypes(),
          window.api.getVesselDocuments(),
          window.api.getVesselAssureds(),
          window.api.getAllVesselDynamicPolicies()
        ])
      const vessels = Array.isArray(vesselsRaw) ? vesselsRaw : []
      const entities = Array.isArray(entitiesRaw) ? entitiesRaw : []
      const docTypes = Array.isArray(docTypesRaw) ? docTypesRaw : []
      const allVesselDocs = Array.isArray(allVesselDocsRaw) ? allVesselDocsRaw : []
      const allAssureds = Array.isArray(allAssuredsRaw) ? allAssuredsRaw : []
      const policies = Array.isArray(policiesRaw) ? policiesRaw : []

      // Build vessel → customers mapping from active policies (a vessel can have multiple customers)
      const vesselCustomersMap = new Map<
        string,
        { customerId: string; customerType: string | null }[]
      >()
      for (const p of policies) {
        if (p.status === 'active' && p.customerEntityId) {
          const existing = vesselCustomersMap.get(p.vesselId) || []
          if (!existing.some((c) => c.customerId === p.customerEntityId)) {
            existing.push({ customerId: p.customerEntityId, customerType: p.customerType || null })
            vesselCustomersMap.set(p.vesselId, existing)
          }
        }
      }

      const activeVessels = vessels.filter((v) => v.isActive)
      const filtered =
        selectedCustomerId === 'all'
          ? activeVessels
          : activeVessels.filter((v) => {
              const vcs = vesselCustomersMap.get(v.id) || []
              return vcs.some((vc) => vc.customerId === selectedCustomerId)
            })

      const customDocResults = await Promise.all(
        filtered.map((v) => window.api.getVesselCustomDocTypes(v.id))
      )
      const allCustomDocTypes = customDocResults.filter(Array.isArray).flat()

      const customerMap = new Map<string, CustomerGroup>()

      for (const vessel of filtered) {
        const vcs = vesselCustomersMap.get(vessel.id) || []
        // If filtering by specific customer, use that; otherwise use first customer or unassigned
        const relevantCustomers =
          selectedCustomerId !== 'all'
            ? vcs.filter((vc) => vc.customerId === selectedCustomerId)
            : vcs.length > 0
              ? vcs
              : [{ customerId: null as string | null, customerType: null }]

        for (const vc of relevantCustomers) {
          const customerId = vc?.customerId || null
          const entity = customerId ? entities.find((e) => e.id === customerId) : null
          const groupKey = customerId || '__unassigned__'

          if (!customerMap.has(groupKey)) {
            customerMap.set(groupKey, {
              customerId,
              customerName: entity ? entity.name : '(No Customer)',
              customerType: vc?.customerType || null,
              vessels: []
            })
          }

          // Get policy types this customer covers for this vessel
          const relevantPtIds = customerId
            ? policies
                .filter(
                  (p) =>
                    p.status === 'active' &&
                    p.customerEntityId === customerId &&
                    p.vesselId === vessel.id &&
                    p.policyTypeId
                )
                .map((p) => p.policyTypeId)
            : undefined
          const row = buildVesselRow(
            vessel,
            docTypes,
            allVesselDocs,
            allAssureds,
            allCustomDocTypes,
            relevantPtIds as string[] | undefined
          )
          customerMap.get(groupKey)!.vessels.push(row)
        }
      }

      const sortedGroups = [...customerMap.values()].sort((a, b) =>
        a.customerName.localeCompare(b.customerName)
      )
      for (const g of sortedGroups)
        g.vessels.sort((a, b) => (a.vesselName || '').localeCompare(b.vesselName || ''))
      setGroups(sortedGroups)
    } finally {
      setLoading(false)
    }
  }

  const exportToPDF = async (): Promise<void> => {
    if (groups.length === 0) return
    setExporting(true)
    try {
      const s = await getReportSettings()
      const primary = s.primaryColor
      const vesselBg = tintColor(primary, 0.93)
      const { jsPDF } = await import('jspdf')
      const autoTable = (await import('jspdf-autotable')).default
      const doc = new jsPDF()

      // Header band
      doc.setFillColor(15, 18, 24)
      doc.rect(0, 5, 210, s.companySubtitle ? 50 : 46, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFontSize(11)
      doc.setFont('helvetica', 'bold')
      doc.text(s.companyName, 14, 20)
      if (s.companySubtitle) {
        doc.setFontSize(9)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(190, 190, 190)
        doc.text(s.companySubtitle, 14, 28)
      }
      const titleY = s.companySubtitle ? 40 : 34
      doc.setFontSize(18)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(255, 255, 255)
      doc.text('Customer Compliance Report', 14, titleY)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
      doc.setTextColor(190, 190, 190)
      doc.text(`Date: ${formatDate(new Date())}`, 14, titleY + 9)

      let startY = s.companySubtitle ? 64 : 60

      for (const group of groups) {
        const bodyRows: RowInput[] = []

        // Customer header row (colSpan all 7 columns)
        bodyRows.push([
          {
            content: `${group.customerName}${group.customerType ? `  ·  ${group.customerType.toUpperCase()}` : ''}`,
            colSpan: 7,
            styles: {
              fillColor: primary,
              textColor: [255, 255, 255] as [number, number, number],
              fontStyle: 'bold' as const,
              fontSize: 9.5
            }
          }
        ])

        for (const v of group.vessels) {
          const pctColor: [number, number, number] =
            v.pct === 100 ? [0, 140, 70] : v.missing > 0 ? [192, 0, 0] : [180, 83, 9]
          bodyRows.push([
            { content: v.vesselName, styles: { fillColor: vesselBg, fontStyle: 'bold' as const } },
            { content: v.imoNumber, styles: { fillColor: vesselBg } },
            { content: v.assured, styles: { fillColor: vesselBg } },
            {
              content: `${v.compliant}/${v.totalRequired}`,
              styles: { fillColor: vesselBg, halign: 'center' as const }
            },
            {
              content: v.missing > 0 ? String(v.missing) : '—',
              styles: {
                fillColor: vesselBg,
                halign: 'center' as const,
                textColor:
                  v.missing > 0
                    ? ([192, 0, 0] as [number, number, number])
                    : ([160, 160, 160] as [number, number, number]),
                fontStyle: v.missing > 0 ? ('bold' as const) : ('normal' as const)
              }
            },
            {
              content: v.expiringSoon > 0 ? String(v.expiringSoon) : '—',
              styles: {
                fillColor: vesselBg,
                halign: 'center' as const,
                textColor:
                  v.expiringSoon > 0
                    ? ([180, 83, 9] as [number, number, number])
                    : ([160, 160, 160] as [number, number, number])
              }
            },
            {
              content: `${v.pct}%`,
              styles: {
                fillColor: vesselBg,
                halign: 'center' as const,
                fontStyle: 'bold' as const,
                textColor: pctColor
              }
            }
          ])
        }

        autoTable(doc, {
          startY,
          margin: { top: 14, right: 14, bottom: 42, left: 14 },
          head: [['', 'IMO', 'Assured', 'Docs', 'Missing', 'Expiring', '%']],
          body: bodyRows,
          theme: 'grid',
          headStyles: {
            fillColor: primary,
            textColor: [255, 255, 255],
            fontSize: 7.5,
            fontStyle: 'bold',
            cellPadding: { top: 3, right: 3, bottom: 3, left: 3 }
          },
          columnStyles: {
            0: { cellWidth: 46 },
            1: { cellWidth: 22 },
            2: { cellWidth: 46 },
            3: { cellWidth: 18, halign: 'center' },
            4: { cellWidth: 18, halign: 'center' },
            5: { cellWidth: 18, halign: 'center' },
            6: { cellWidth: 14, halign: 'center' }
          },
          styles: {
            fontSize: 8,
            cellPadding: { top: 2.5, right: 3, bottom: 2.5, left: 3 },
            overflow: 'linebreak',
            lineColor: [210, 215, 220],
            lineWidth: 0.3
          },
          alternateRowStyles: { fillColor: [250, 251, 252] }
        })

        startY = (doc as DocWithAutoTable).lastAutoTable.finalY + 12
      }

      // Page footers
      const pageCount = doc.getNumberOfPages()
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i)
        doc.setDrawColor(200, 200, 200)
        doc.setLineWidth(0.3)
        doc.line(14, 270, 196, 270)
        doc.setFontSize(8)
        doc.setFont('helvetica', 'normal')
        doc.setTextColor(100, 100, 100)
        doc.text(s.footerText, 14, 274)
        doc.text(`Page ${i} of ${pageCount}`, 196, 274, { align: 'right' })
      }

      doc.save(`Customer_Compliance_${new Date().toISOString().split('T')[0]}.pdf`)
    } finally {
      setExporting(false)
    }
  }

  const exportToExcel = async (): Promise<void> => {
    const XLSX = (await import('xlsx-js-style')).default
    const rows: Record<string, string | number>[] = []
    for (const group of groups) {
      rows.push({
        Customer: group.customerName,
        Type: group.customerType || '',
        Vessel: '',
        IMO: '',
        Assured: '',
        'Total Docs': '',
        Compliant: '',
        Missing: '',
        'Expiring Soon': '',
        Expired: '',
        'Compliance %': ''
      })
      for (const v of group.vessels) {
        rows.push({
          Customer: '',
          Type: '',
          Vessel: v.vesselName,
          IMO: v.imoNumber,
          Assured: v.assured,
          'Total Docs': v.totalRequired,
          Compliant: v.compliant,
          Missing: v.missing,
          'Expiring Soon': v.expiringSoon,
          Expired: v.expired,
          'Compliance %': `${v.pct}%`
        })
      }
    }
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Customer Compliance')
    XLSX.writeFile(wb, `Customer_Compliance_${new Date().toISOString().split('T')[0]}.xlsx`)
  }

  const handlePortfolioPDF = async (
    custId: string,
    custName: string,
    custType: string | null
  ): Promise<void> => {
    setExportingPortfolio(custId)
    try {
      const { exportCustomerPortfolioPDF } = await import('../services/CustomerPortfolioService')
      const exported = await exportCustomerPortfolioPDF(custId, custName, custType)
      if (!exported) showError(`${custName} has no active vessels to put in a portfolio`)
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to export the portfolio')
    } finally {
      setExportingPortfolio(null)
    }
  }

  // All vessel IDs from the report
  const reportVesselIds = useMemo(
    () => groups.flatMap((g) => g.vessels.map((v) => v.vesselId)),
    [groups]
  )

  const handleOpenZipModal = (): void => {
    if (reportVesselIds.length === 0) return
    setZipSelectedIds(new Set(reportVesselIds))
    setZipSearch('')
    setShowZipModal(true)
  }

  const zipFilteredVessels = useMemo(() => {
    const allVessels = groups.flatMap((g) => g.vessels)
    if (!zipSearch.trim()) return allVessels
    const q = zipSearch.toLowerCase()
    return allVessels.filter(
      (v) => v.vesselName.toLowerCase().includes(q) || v.imoNumber?.toLowerCase().includes(q)
    )
  }, [groups, zipSearch])

  const handleExportZip = async (): Promise<void> => {
    // A vessel with several customers is listed once per customer: zip it once
    const seen = new Set<string>()
    const selected = groups
      .flatMap((g) => g.vessels)
      .filter(
        (v) => zipSelectedIds.has(v.vesselId) && !seen.has(v.vesselId) && seen.add(v.vesselId)
      )
    if (selected.length === 0) return
    setShowZipModal(false)
    setExportingZip(true)
    setZipProgress({ current: 0, total: selected.length })
    try {
      const JSZip = (await import('jszip')).default
      const { ReportService } = await import('../services/ReportService')
      const zip = new JSZip()
      const vessels = await window.api.getVessels()
      const docTypesRaw = await window.api.getDocumentTypes()
      const safeDocTypes = Array.isArray(docTypesRaw) ? docTypesRaw : []
      const policiesRaw = await window.api.getAllVesselDynamicPolicies()
      const allPolicies = Array.isArray(policiesRaw) ? policiesRaw : []
      let failed = 0
      for (let i = 0; i < selected.length; i++) {
        const sv = selected[i]
        setZipProgress({ current: i + 1, total: selected.length })
        try {
          const vessel = (Array.isArray(vessels) ? vessels : []).find((v) => v.id === sv.vesselId)
          if (!vessel) {
            failed++
            continue
          }
          // Filter doc types by customer's policy types for this vessel
          let filteredDocTypes = safeDocTypes
          if (selectedCustomerId && selectedCustomerId !== 'all') {
            const vesselPtIds = allPolicies
              .filter(
                (p) =>
                  p.status === 'active' &&
                  p.customerEntityId === selectedCustomerId &&
                  p.vesselId === vessel.id &&
                  p.policyTypeId
              )
              .map((p) => p.policyTypeId)
            if (vesselPtIds.length > 0) {
              filteredDocTypes = safeDocTypes.filter(
                (dt) =>
                  !dt.policyTypeIds ||
                  dt.policyTypeIds.length === 0 ||
                  dt.policyTypeIds.some((ptId: string) => vesselPtIds.includes(ptId))
              )
            }
          }
          const vDocs = await window.api.getVesselDocuments(vessel.id)
          const bytes = await ReportService.exportVesselToPDF(
            vessel,
            filteredDocTypes,
            Array.isArray(vDocs) ? vDocs : [],
            { returnBytes: true }
          )
          // Two vessels can share a name: the IMO (or a counter) keeps one from replacing the other
          const safeName = vessel.name.replace(/[\\/:*?"<>|]/g, '_')
          let fileName = `${safeName}_Compliance_Report.pdf`
          if (zip.file(fileName))
            fileName = `${safeName} (${vessel.imoNumber || i + 1})_Compliance_Report.pdf`
          zip.file(fileName, bytes as Uint8Array, { date: new Date() })
        } catch {
          failed++
        }
      }
      const blob = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const customerName =
        selectedCustomerId === 'all'
          ? 'All_Customers'
          : (customers.find((c) => c.id === selectedCustomerId)?.name || 'Customer').replace(
              /[^a-zA-Z0-9]/g,
              '_'
            )
      a.download = `${customerName}_Compliance_Reports.zip`
      a.click()
      URL.revokeObjectURL(url)
      if (failed > 0) showError(`${failed} PDF(s) failed to generate`)
      else showSuccess(`${selected.length} PDFs zipped and downloaded`)
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to export')
    } finally {
      setExportingZip(false)
      setZipProgress(null)
    }
  }

  const copyMissingDocuments = async (): Promise<void> => {
    setCopyingMissing(true)
    try {
      const allVessels = await window.api.getVessels()
      const allEntities = await window.api.getEntities()
      const docTypesRaw = await window.api.getDocumentTypes()
      const safeDocTypes = Array.isArray(docTypesRaw) ? docTypesRaw : []
      const safeVessels = Array.isArray(allVessels) ? allVessels : []
      const safeEntities = Array.isArray(allEntities) ? allEntities : []
      const fleets = await window.api.getFleets()
      const safeFleets = Array.isArray(fleets) ? fleets : []
      const edTypes = await window.api.getEntityDocumentTypes()
      const safeEdTypes = (Array.isArray(edTypes) ? edTypes : []).filter(
        (t) => t.isActive && t.isRequired
      )
      const edDocs = await window.api.getEntityDocuments()
      const safeEdDocs = Array.isArray(edDocs) ? edDocs : []

      // Get vessel IDs from current report groups
      const vesselIds = groups.flatMap((g) => g.vessels.map((v) => v.vesselId))
      const reportVessels = safeVessels.filter((v) => vesselIds.includes(v.id) && v.isActive)

      // Group by fleet
      const byFleet = new Map<string, typeof reportVessels>()
      const standalone: typeof reportVessels = []
      for (const v of reportVessels) {
        if (v.fleetId) {
          const existing = byFleet.get(v.fleetId) || []
          existing.push(v)
          byFleet.set(v.fleetId, existing)
        } else {
          standalone.push(v)
        }
      }

      const customerName =
        selectedCustomerId === 'all'
          ? 'All Customers'
          : customers.find((c) => c.id === selectedCustomerId)?.name || 'Customer'
      const lines: string[] = [`${customerName} — Missing Documents`, '']

      // Load policies for policy-type filtering
      const copyPoliciesRaw = await window.api.getAllVesselDynamicPolicies()
      const copyPolicies = Array.isArray(copyPoliciesRaw) ? copyPoliciesRaw : []

      const { resolveEffectivePolicyExpiry } = await import('../utils/policyUtils')
      const graceSetting = await window.api.getSetting('annual_grace_days')
      const graceDays = graceSetting ? parseInt(graceSetting) || 90 : 90
      const shortCycle = (
        expiry: string | null | undefined,
        received: string | null | undefined
      ): boolean => {
        if (!expiry || !received) return false
        const e = new Date(expiry + 'T00:00:00')
        const r = new Date(received.split('T')[0] + 'T00:00:00')
        const days = Math.floor((e.getTime() - r.getTime()) / 86400000)
        return days >= 0 && days < graceDays
      }
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const threshold = new Date(today)
      threshold.setDate(today.getDate() + 30)

      // All vessel documents once (was one IPC round-trip per vessel)
      const allDocsRaw = await window.api.getVesselDocuments()
      const docsByVessel = new Map<string, VesselDocument[]>()
      for (const d of Array.isArray(allDocsRaw) ? allDocsRaw : []) {
        const list = docsByVessel.get(d.vesselId) || []
        list.push(d)
        docsByVessel.set(d.vesselId, list)
      }

      const buildVesselMissing = async (v: (typeof reportVessels)[0]): Promise<string[]> => {
        const vLines: string[] = []
        // Resolve P&I expiry for annual docs — from the policies already loaded in bulk (with values)
        const effectiveExpiry = resolveEffectivePolicyExpiry(
          copyPolicies.filter((p) => p.vesselId === v.id)
        )
        // Vessel docs
        const vDocs = docsByVessel.get(v.id) || []
        const customTypes = await window.api.getVesselCustomDocTypes(v.id)
        // Filter doc types by customer's policy types for this vessel
        let relevantDocTypes = safeDocTypes
        if (selectedCustomerId && selectedCustomerId !== 'all') {
          const ptIds = copyPolicies
            .filter(
              (p) =>
                p.status === 'active' &&
                p.customerEntityId === selectedCustomerId &&
                p.vesselId === v.id &&
                p.policyTypeId
            )
            .map((p) => p.policyTypeId)
          if (ptIds.length > 0) {
            relevantDocTypes = safeDocTypes.filter(
              (dt) =>
                !dt.policyTypeIds ||
                dt.policyTypeIds.length === 0 ||
                dt.policyTypeIds.some((ptId: string) => ptIds.includes(ptId))
            )
          }
        }
        const allTypes = [
          ...relevantDocTypes,
          ...(Array.isArray(customTypes) ? customTypes : []).map((c) => ({
            id: c.id,
            name: c.name,
            annualRenewal: false
          }))
        ]
        const safeVDocs = Array.isArray(vDocs) ? vDocs : []
        const issues: string[] = []
        for (const dt of allTypes) {
          if (!('required' in dt && dt.required)) continue // skip optional documents
          const doc = safeVDocs.find((d) => d.documentTypeId === dt.id)
          if (!doc?.filePath) {
            issues.push(`${dt.name} — MISSING`)
            continue
          }
          let expiryDate = doc.expiryDate || null
          if (dt.annualRenewal && effectiveExpiry) expiryDate = effectiveExpiry
          if (expiryDate) {
            const docReceived = doc.receivedDate || doc.uploadedDate?.split('T')[0]
            if (dt.annualRenewal && docReceived && shortCycle(expiryDate, docReceived)) continue
            const exp = new Date(expiryDate + 'T00:00:00')
            if (exp < today) issues.push(`${dt.name} — EXPIRED (${formatDate(expiryDate)})`)
            else if (exp <= threshold)
              issues.push(`${dt.name} — EXPIRING SOON (${formatDate(expiryDate)})`)
          }
        }
        if (issues.length > 0) {
          vLines.push('  Vessel Documents:')
          for (const issue of issues) vLines.push(`    - ${issue}`)
        }
        // Entity docs
        const assureds = await window.api.getVesselAssureds(v.id)
        for (const va of Array.isArray(assureds) ? assureds : []) {
          const entity = safeEntities.find((e) => e.id === va.entityId)
          if (!entity) continue
          const missing: string[] = []
          const applicable = safeEdTypes.filter((t) => askedForVessel(t.entityScope, entity.type))
          const docsForEnt = safeEdDocs.filter((d) => d.entityId === entity.id)
          for (const t of applicable) {
            if (!docsForEnt.some((d) => d.documentTypeId === t.id && d.filePath))
              missing.push(t.name)
          }
          if (missing.length > 0) {
            vLines.push(`  ${entity.name}${va.role ? ` (${va.role})` : ''}:`)
            for (const m of missing) vLines.push(`    - ${m}`)
          }
        }
        return vLines
      }

      // By fleet
      const sortedFleetIds = [...byFleet.keys()].sort((a, b) => {
        const fa = safeFleets.find((f) => f.id === a)
        const fb = safeFleets.find((f) => f.id === b)
        return (fa?.name || '').localeCompare(fb?.name || '')
      })
      for (const fId of sortedFleetIds) {
        const fleet = safeFleets.find((f) => f.id === fId)
        const fleetVessels = byFleet.get(fId) || []
        lines.push(`${fleet?.name || 'Fleet'}:`)
        for (const v of fleetVessels.sort((a, b) => a.name.localeCompare(b.name))) {
          const vMissing = await buildVesselMissing(v)
          if (vMissing.length > 0) {
            lines.push(`  ${v.name}:`)
            lines.push(...vMissing)
            lines.push('')
          }
        }
      }

      // Standalone
      if (standalone.length > 0) {
        if (byFleet.size > 0) lines.push('Standalone Vessels:')
        for (const v of standalone.sort((a, b) => a.name.localeCompare(b.name))) {
          const vMissing = await buildVesselMissing(v)
          if (vMissing.length > 0) {
            lines.push(`  ${v.name}:`)
            lines.push(...vMissing)
            lines.push('')
          }
        }
      }

      if (lines.length <= 2) {
        showSuccess('No missing documents found')
      } else {
        await navigator.clipboard.writeText(lines.join('\n'))
        showSuccess('Missing documents copied to clipboard')
      }
    } catch (err) {
      showError((err instanceof Error ? err.message : '') || 'Failed to copy missing documents')
    } finally {
      setCopyingMissing(false)
    }
  }

  const totalVessels = groups.reduce((s, g) => s + g.vessels.length, 0)
  const totalMissing = groups.reduce((s, g) => g.vessels.reduce((sv, v) => sv + v.missing, s), 0)
  const avgPct =
    totalVessels > 0
      ? Math.round(
          groups.reduce((s, g) => g.vessels.reduce((sv, v) => sv + v.pct, s), 0) / totalVessels
        )
      : 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Controls */}
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Field label="Customer">
          <select
            value={selectedCustomerId}
            onChange={(e) => {
              // The exports and Copy Missing use the selection: never pair it with the report
              // of another customer still on screen
              setSelectedCustomerId(e.target.value)
              setGroups([])
            }}
            style={{ minWidth: '220px' }}
          >
            <option value="all">All Customers</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <button onClick={loadReport} disabled={loading} className="btn-primary">
          {loading ? 'Loading...' : 'Generate Report'}
        </button>
        {groups.length > 0 && (
          <>
            <button onClick={exportToPDF} disabled={exporting} className="btn-secondary">
              <FileText size={16} /> {exporting ? 'Exporting...' : 'Export PDF'}
            </button>
            <button onClick={exportToExcel} className="btn-secondary">
              <Download size={16} /> Export Excel
            </button>
            <button
              onClick={copyMissingDocuments}
              disabled={copyingMissing}
              className="btn-secondary"
            >
              <Copy size={16} /> {copyingMissing ? 'Copying...' : 'Copy Missing'}
            </button>
            <button onClick={handleOpenZipModal} disabled={exportingZip} className="btn-secondary">
              <Archive size={16} />{' '}
              {exportingZip
                ? `Exporting ${zipProgress ? `${zipProgress.current}/${zipProgress.total}` : '...'}`
                : 'Export PDFs (ZIP)'}
            </button>
          </>
        )}
      </div>

      {/* Stats */}
      {groups.length > 0 && (
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          {[
            { label: 'Customers', value: groups.length, icon: <Users size={18} /> },
            { label: 'Vessels', value: totalVessels, icon: <FileText size={18} /> },
            {
              label: 'Missing Docs',
              value: totalMissing,
              icon: <AlertCircle size={18} />,
              color: totalMissing > 0 ? 'var(--danger)' : undefined
            },
            {
              label: 'Avg. Compliance',
              value: `${avgPct}%`,
              icon: <CheckCircle size={18} />,
              color:
                avgPct === 100
                  ? 'var(--success)'
                  : avgPct >= 70
                    ? 'var(--warning)'
                    : 'var(--danger)'
            }
          ].map((s) => (
            <div
              key={s.label}
              style={{
                padding: '14px 20px',
                background: 'var(--bg-card)',
                borderRadius: '10px',
                border: 'var(--glass-border)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px'
              }}
            >
              <span style={{ color: s.color || 'var(--accent-primary)' }}>{s.icon}</span>
              <div>
                <div
                  style={{
                    fontSize: '1.4rem',
                    fontWeight: '700',
                    color: s.color || 'var(--text-primary)'
                  }}
                >
                  {s.value}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{s.label}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Customer groups */}
      {groups.map((group) => (
        <div key={group.customerId || '__unassigned__'} className="table-wrap">
          {/* Customer header */}
          <div
            style={{
              padding: '12px 18px',
              background: 'var(--table-header-bg)',
              borderBottom: '1px solid var(--table-border)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px'
            }}
          >
            <Users size={16} color="var(--accent-primary)" />
            <span style={{ fontWeight: '700', fontSize: '1rem', color: 'var(--text-primary)' }}>
              {group.customerName}
            </span>
            {group.customerType && (
              <Badge tone="violet" style={{ textTransform: 'uppercase' }}>
                {group.customerType}
              </Badge>
            )}
            <span
              style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '10px' }}
            >
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {group.vessels.length} vessel{group.vessels.length !== 1 ? 's' : ''}
              </span>
              {group.customerId && (
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    handlePortfolioPDF(group.customerId!, group.customerName, group.customerType)
                  }}
                  disabled={exportingPortfolio === group.customerId}
                  className="btn-secondary btn-sm"
                >
                  <Briefcase size={13} />
                  {exportingPortfolio === group.customerId ? 'Exporting...' : 'Portfolio PDF'}
                </button>
              )}
            </span>
          </div>

          {/* Vessel table */}
          <table className="data-table">
            <thead>
              <tr>
                {['Vessel', 'IMO', 'Assured', 'Docs', 'Missing', 'Expiring', '%'].map((h) => (
                  <th
                    key={h}
                    style={{
                      textAlign: ['Docs', 'Missing', 'Expiring', '%'].includes(h)
                        ? 'center'
                        : 'left'
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {group.vessels.map((v) => {
                const pctColor =
                  v.pct === 100
                    ? 'var(--success)'
                    : v.missing > 0
                      ? 'var(--danger)'
                      : 'var(--warning)'
                return (
                  <tr key={v.vesselId}>
                    <td style={{ fontWeight: '600' }}>{v.vesselName}</td>
                    <td className="muted">
                      <span className="mono">{v.imoNumber}</span>
                    </td>
                    <td className="muted">{v.assured}</td>
                    <td style={{ textAlign: 'center' }}>
                      {v.compliant}/{v.totalRequired}
                    </td>
                    <td
                      style={{
                        textAlign: 'center',
                        fontWeight: v.missing > 0 ? '700' : '400',
                        color: v.missing > 0 ? 'var(--danger)' : 'var(--text-secondary)'
                      }}
                    >
                      {v.missing > 0 ? v.missing : '—'}
                    </td>
                    <td
                      style={{
                        textAlign: 'center',
                        fontWeight: v.expiringSoon > 0 ? '600' : '400',
                        color: v.expiringSoon > 0 ? 'var(--warning)' : 'var(--text-secondary)'
                      }}
                    >
                      {v.expiringSoon > 0 ? v.expiringSoon : '—'}
                    </td>
                    <td style={{ textAlign: 'center', fontWeight: '700', color: pctColor }}>
                      {v.pct}%
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ))}

      {groups.length === 0 && !loading && (
        <div className="table-wrap">
          <EmptyState
            icon={<Users size={40} />}
            title="No report generated yet"
            text="Select a customer and click Generate Report."
          />
        </div>
      )}
      {/* ZIP Export Modal */}
      {showZipModal && (
        <Modal
          title="Export Compliance PDFs"
          icon={<Archive size={18} />}
          onClose={() => setShowZipModal(false)}
          width={500}
          guard
          footer={
            <>
              <button onClick={() => setShowZipModal(false)} className="btn-secondary">
                Cancel
              </button>
              <button
                onClick={handleExportZip}
                disabled={zipSelectedIds.size === 0}
                title={zipSelectedIds.size === 0 ? 'Tick at least one vessel first' : undefined}
                className="btn-primary"
              >
                <Archive size={15} /> Export {zipSelectedIds.size} PDF
                {zipSelectedIds.size !== 1 ? 's' : ''} as ZIP
              </button>
            </>
          }
        >
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0 0 14px' }}>
            Select vessels to include. Each gets its own PDF, all bundled in a ZIP file.
          </p>
          <div style={{ position: 'relative', marginBottom: '10px' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-secondary)'
              }}
            />
            <input
              value={zipSearch}
              onChange={(e) => setZipSearch(e.target.value)}
              placeholder="Filter vessels..."
              style={{ width: '100%', paddingLeft: '32px' }}
            />
          </div>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
            <button
              onClick={() => setZipSelectedIds(new Set(zipFilteredVessels.map((v) => v.vesselId)))}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--accent-primary)',
                fontSize: '0.78rem',
                padding: 0
              }}
            >
              Select All
            </button>
            <button
              onClick={() => setZipSelectedIds(new Set())}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--accent-primary)',
                fontSize: '0.78rem',
                padding: 0
              }}
            >
              Select None
            </button>
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {zipSelectedIds.size} selected
            </span>
          </div>
          <div
            style={{
              maxHeight: '45vh',
              overflowY: 'auto',
              border: '1px solid var(--table-border)',
              borderRadius: '8px'
            }}
          >
            {zipFilteredVessels.map((v) => (
              <label
                key={v.vesselId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 12px',
                  cursor: 'pointer',
                  borderBottom: '1px solid var(--table-border)',
                  fontSize: '0.85rem'
                }}
              >
                <input
                  type="checkbox"
                  checked={zipSelectedIds.has(v.vesselId)}
                  onChange={() => {
                    setZipSelectedIds((prev) => {
                      const n = new Set(prev)
                      n.has(v.vesselId) ? n.delete(v.vesselId) : n.add(v.vesselId)
                      return n
                    })
                  }}
                />
                <span style={{ fontWeight: 600 }}>{v.vesselName}</span>
                {v.imoNumber && (
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>
                    IMO: {v.imoNumber}
                  </span>
                )}
                <span style={{ flex: 1 }} />
                <span
                  style={{
                    fontSize: '0.75rem',
                    color:
                      v.pct === 100
                        ? 'var(--success)'
                        : v.missing > 0
                          ? 'var(--danger)'
                          : 'var(--text-secondary)'
                  }}
                >
                  {v.pct}%
                </span>
              </label>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
