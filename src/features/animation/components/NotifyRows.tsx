import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { NumberField } from '@/components/NumberField'
import { TextField } from '@/components/TextField'
import { ToolButton } from '@/components/ToolButton'
import { EDIT_GESTURE } from '@/core/gesture'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { withItemAt } from '@shared/collections'

type Notify = { name: string; at: number }

type Props<T extends Notify> = {
  /** The whole list: what every change writes back. */
  notifies: readonly T[]
  /** The rows drawn, the others kept as they are; all of them when omitted. */
  shows?: (notify: T) => boolean
  /** What names a row in the React tree and in its fields' ids. */
  keyOf: (notify: T, index: number) => string
  /** The fields' id prefix: `${scope}.${key}.name`. */
  scope: string
  /** Where a notify stands: its label, its hint and its bounds. */
  at: { label: string; hint: string; max?: number }
  /** The notify « Add » puts at the end. */
  added: () => T
  onChange: (next: T[]) => void
}

/**
 * The notifies of a clip or of a graph's state, one name and one time each: renamed, moved,
 * removed, and one added at the end. Each change hands the whole list back.
 */
export function NotifyRows<T extends Notify>({
  notifies,
  shows,
  keyOf,
  scope,
  at,
  added,
  onChange,
}: Props<T>) {
  const { t } = useTranslation()
  const write = (index: number, notify: T | null) => onChange(withItemAt(notifies, index, notify))
  return (
    <>
      {notifies.map((notify, index) => {
        if (shows && !shows(notify)) return null
        const key = keyOf(notify, index)
        return (
          <div key={key} className="contents">
            <TextField
              {...EDIT_GESTURE}
              label={t('character.actor.notify')}
              hint={HINT_LEFT(t('character.actor.notifyHint'))}
              value={notify.name}
              onChange={name => name.trim() && write(index, { ...notify, name })}
              scId={`${scope}.${key}.name`}
              actions={
                <ToolButton
                  icon={mdiClose}
                  label={t('character.actor.removeNotify')}
                  tooltip={TIP_LEFT}
                  variant="header"
                  onClick={() => write(index, null)}
                />
              }
            />
            <NumberField
              {...EDIT_GESTURE}
              label={at.label}
              hint={HINT_LEFT(at.hint)}
              value={notify.at}
              min={0}
              max={at.max}
              step={0.01}
              onChange={value => write(index, { ...notify, at: value })}
              scId={`${scope}.${key}.at`}
            />
          </div>
        )
      })}
      <div className="flex justify-end">
        <Button onClick={() => onChange([...notifies, added()])}>
          {t('character.actor.addNotify')}
        </Button>
      </div>
    </>
  )
}
