import { useEffect, useState } from 'react'
import { cancelReasons } from '../../../shared/cancellation'
import { asArray } from '../utils/ipc'
import { Combobox, Field } from './ui'

/** Why a policy is cancelled: from the list or typed. One typed is offered the next time */
export default function CancelReason({
  value,
  onChange
}: {
  value: string
  onChange: (reason: string) => void
}): React.JSX.Element {
  const [reasons, setReasons] = useState(() => cancelReasons([]))
  useEffect(() => {
    let live = true
    window.api
      .getCancelReasons()
      .then((used) => {
        if (live) setReasons(cancelReasons(asArray<string>(used)))
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return (
    <Field label="Reason" required hint="Choose one, or type your own. Not printed">
      <Combobox
        options={reasons}
        getKey={(r) => r}
        getLabel={(r) => r}
        value={value}
        onInputChange={onChange}
        onSelect={onChange}
        // The one chosen still shows the whole list
        filter={(all, q) =>
          all.includes(q) ? all : all.filter((r) => r.toLowerCase().includes(q.toLowerCase()))
        }
        autoHighlight={false}
        hideWhenEmpty
        maxLength={255}
        aria-label="Reason of the cancellation"
      />
    </Field>
  )
}
