import { useState } from 'react'
import { Pencil } from 'lucide-react'
import type { VesselDynamicPolicy } from '../../../shared/types'
import { useToast } from '../contexts/ToastContext'
import { confirmDoubleCover } from '../utils/doubleCover'
import { ok } from '../utils/ipc'
import { invertedAssuredDates } from '../utils/policyAssureds'
import { PolicyAssuredsEditor } from './PolicyAssureds'
import { Combobox, DateInput, Field, Modal } from './ui'

/**
 * What an endorsement prints of a policy filled in on the vessel (period, customer, insured),
 * changed on the policy itself without leaving the endorsement.
 */
export default function PolicyRecordFix({
  record,
  label,
  vesselName,
  entities,
  onSaved,
  onClose
}: {
  record: VesselDynamicPolicy
  label: string
  vesselName: string
  entities: { id: string; name: string }[]
  onSaved: () => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const { showError, showSuccess } = useToast()
  const dated = (re: RegExp): NonNullable<VesselDynamicPolicy['values']>[number] | undefined =>
    record.values?.find((v) => v.fieldType === 'date' && re.test(v.characteristicName || ''))
  const start = dated(/inception|start/i)
  const end = dated(/end|expir/i)
  const [from, setFrom] = useState((start?.valueDate || '').slice(0, 10))
  const [to, setTo] = useState((end?.valueDate || '').slice(0, 10))
  const [type, setType] = useState(record.customerType || 'broker')
  const [customer, setCustomer] = useState({
    id: record.customerEntityId || '',
    name: record.customerName || ''
  })
  const [assureds, setAssureds] = useState(record.assureds || [])
  const [saving, setSaving] = useState(false)
  const unknown = !!customer.name.trim() && !customer.id

  const save = async (): Promise<void> => {
    const inverted = invertedAssuredDates(assureds)
    if (inverted)
      return showError(`${inverted.entityName}: the To date cannot be before the From date`)
    if (from && to && to < from) return showError('The end date cannot be before the start date')
    const was = {
      from: (start?.valueDate || '').slice(0, 10),
      to: (end?.valueDate || '').slice(0, 10)
    }
    const newDates = was.from !== from || was.to !== to
    setSaving(true)
    try {
      if (
        newDates &&
        record.status === 'active' &&
        !(await confirmDoubleCover(record.vesselId, vesselName, record.policyTypeName || '', {
          from,
          to,
          typeId: record.policyTypeId,
          exceptId: record.id
        }))
      )
        return
      // Moved later: the end first, so it is never before the start on the way
      const dates = [
        { v: start, was: was.from, now: from },
        { v: end, was: was.to, now: to }
      ]
      if (from > was.from) dates.reverse()
      for (const d of dates)
        if (d.v && d.was !== d.now)
          await window.api.setVesselPolicyField(
            record.id,
            d.v.characteristicId,
            d.was || null,
            d.now || null
          )
      if (
        customer.id !== (record.customerEntityId || '') ||
        (customer.id && type !== record.customerType)
      )
        await window.api.updateVesselDynamicPolicy(record.id, {
          customerEntityId: customer.id,
          customerType: type as VesselDynamicPolicy['customerType'],
          brokerEntityId: type === 'broker' ? customer.id : ''
        })
      if (JSON.stringify(assureds) !== JSON.stringify(record.assureds || []))
        ok(await window.api.setVesselPolicyAssureds(record.id, assureds))
      await onSaved()
      showSuccess('The policy was changed')
      onClose()
    } catch (e) {
      showError((e instanceof Error && e.message) || 'The policy was not changed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={`Change on the policy: ${label}`}
      icon={<Pencil size={18} />}
      onClose={onClose}
      width={820}
      guard
      footer={
        <>
          <button className="btn-secondary" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={saving || unknown}
            title={unknown ? 'Choose the customer from the list, or leave it empty' : undefined}
            onClick={() => void save()}
          >
            {saving ? 'Saving...' : 'Save on the policy'}
          </button>
        </>
      }
    >
      <p className="field-hint" style={{ margin: '0 0 12px' }}>
        This changes the policy on the vessel. The endorsement then prints it.
      </p>
      <div className="form-grid cols-2">
        {start && (
          <Field label={start.characteristicName || 'From'}>
            <DateInput value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
        )}
        {end && (
          <Field label={end.characteristicName || 'To'}>
            <DateInput value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        )}
        <Field label="Customer">
          <Combobox
            options={entities}
            getKey={(e) => e.id}
            getLabel={(e) => e.name}
            value={customer.name}
            onInputChange={(name) => setCustomer({ id: '', name })}
            onSelect={(e) => setCustomer({ id: e.id, name: e.name })}
            placeholder="Search company..."
            aria-label="Customer"
          />
        </Field>
        <Field label="The customer is">
          <select value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="broker">A broker (printed as c/o)</option>
            <option value="direct">The client itself</option>
          </select>
        </Field>
      </div>
      <PolicyAssuredsEditor
        vesselId={record.vesselId}
        policyId={record.id}
        rows={assureds}
        onChange={setAssureds}
        entities={entities}
      />
    </Modal>
  )
}
