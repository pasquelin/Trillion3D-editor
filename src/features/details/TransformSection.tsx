import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { TextField } from '@/components/TextField'
import { VectorField, type AxisValue } from '@/components/VectorField'
import { act } from '@/core/actions/registry'
import { transformKeys } from '@/features/sequenceEditor/components/FieldKeyButton'
import { HINT_LEFT } from '@/helpers/tooltip'
import { AXES, heldAxesOf, type Axis, type AxisLock, type Channel } from '@/model/axisLocks'
import { IDENTITY } from '@/model/factory'
import { actorsById } from '@/model/hierarchy'
import type { Actor, Vec3 } from '@/model/level'
import { useLevelStore } from '@/stores/level'
import { mixedTransformAxes } from './detailsTargets'
import { EDIT_GESTURE } from '@/core/gesture'

export type TransformSectionProps = {
  /** The anchor: what the fields read out, and the only actor the name applies to. */
  actor: Actor
  /** What a moved axis writes to — the anchor included. */
  selection: readonly string[]
  /** The axes held still, across the level; the rows read the anchor's out of it. */
  lockedAxes: readonly AxisLock[]
}

const axesOf = ([x, y, z]: Vec3): AxisValue => ({ x, y, z })

/**
 * Where the actor is, how it is turned and how big it is — the studio's `TransformSection`.
 *
 * A typed value is absolute and lands on every selected actor, but only on the axis touched:
 * three crates given a height keep the columns they stand in. Each axis can be held still, and a
 * held axis keeps its value against the fields, the viewport handles and the agents alike — the
 * action refuses it, and the handles put it back as they drag (`engine/viewport.ts`).
 */
export function TransformSection({ actor, selection, lockedAxes }: TransformSectionProps) {
  const { t } = useTranslation()
  const { transform } = actor

  const heldOn = (channel: Channel): Axis[] => heldAxesOf(lockedAxes, actor.id, channel)
  // Live, unlike the sections below: a drag of the other actors changes where they agree.
  const mixed = useLevelStore(state => {
    const level = state.level
    if (!level || selection.length < 2) return ''
    const byId = actorsById(level)
    return mixedTransformAxes(selection.flatMap(id => byId.get(id) ?? []))
  })
  const mixedOn = (channel: Channel): Axis[] =>
    AXES.filter(axis => mixed.split(' ').includes(`${channel}.${axis}`))

  const holdOn =
    (channel: Channel) =>
    (axis: keyof AxisValue, held: boolean): void =>
      act('level.holdAxis', { id: actor.id, channel, axis, held }, 'ui')

  /**
   * Only the axes that moved, the others `null`: each selected actor keeps its own there. The axis
   * a hand set lands even at the anchor's own value — typed on « Multiple Values », it is what
   * lines the others up.
   */
  const move = (channel: Channel, next: AxisValue, touched?: keyof AxisValue): void => {
    const shown = transform[channel]
    const axes = AXES.map((axis, index) => {
      const value = next[axis] ?? shown[index]
      return value === shown[index] && axis !== touched ? null : value
    })
    if (axes.every(value => value === null)) return
    act('level.setTransform', { ids: selection, [channel]: axes }, 'ui')
  }

  return (
    <PropertySection title={t('inspector.transform')} scId="transform">
      {/* One actor's name: several given one name would be told apart by nothing. */}
      {selection.length < 2 && (
        <TextField
          {...EDIT_GESTURE}
          label={t('inspector.name')}
          value={actor.name}
          hint={HINT_LEFT(t('inspector.fieldHints.name'))}
          onChange={name => act('level.updateActor', { id: actor.id, patch: { name } }, 'ui')}
          scId="transform.name"
        />
      )}

      {/* The one field holding a LENGTH, so the unit rides in its label, as in the studio. */}
      <VectorField
        {...EDIT_GESTURE}
        label={t('inspector.position', { unit: t('inspector.unit_m') })}
        value={axesOf(transform.position)}
        step={0.1}
        hint={HINT_LEFT(t('inspector.fieldHints.position'))}
        onChange={(next, touched) => move('position', next, touched)}
        scId="transform.position"
        defaults={axesOf(IDENTITY.position)}
        heldAxes={heldOn('position')}
        mixedAxes={mixedOn('position')}
        onHoldAxis={holdOn('position')}
        actions={transformKeys.position}
      />

      <VectorField
        {...EDIT_GESTURE}
        label={t('inspector.rotation')}
        value={axesOf(transform.rotation)}
        step={1}
        hint={HINT_LEFT(t('inspector.fieldHints.rotation'))}
        onChange={(next, touched) => move('rotation', next, touched)}
        scId="transform.rotation"
        defaults={axesOf(IDENTITY.rotation)}
        heldAxes={heldOn('rotation')}
        mixedAxes={mixedOn('rotation')}
        onHoldAxis={holdOn('rotation')}
        actions={transformKeys.rotation}
      />

      <VectorField
        {...EDIT_GESTURE}
        label={t('inspector.scale')}
        value={axesOf(transform.scale)}
        step={0.1}
        hint={HINT_LEFT(t('inspector.fieldHints.scale'))}
        onChange={(next, touched) => move('scale', next, touched)}
        scId="transform.scale"
        defaults={axesOf(IDENTITY.scale)}
        heldAxes={heldOn('scale')}
        mixedAxes={mixedOn('scale')}
        onHoldAxis={holdOn('scale')}
        // The one row a padlock belongs on: locking a position would drag the actor along a
        // diagonal through the origin, which is not a gesture anyone reaches for.
        lockable
      />
    </PropertySection>
  )
}
