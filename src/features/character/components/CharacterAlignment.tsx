import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { snap } from '@shared/numeric'
import type { Vector3 } from '@shared/domain/transform'
import { TO_DEGREES } from '@shared/vec3'
import { Button } from '@/components/Button'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { VectorField } from '@/components/VectorField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import { HINT_LEFT } from '@/helpers/tooltip'
import { eulerOfQuat } from '@/runtime/animation/euler'
import { alignPoseWaitsOn, resetPoseWaitsOn, waitingButton } from '../characterNeeds'
import type { RetargetMappingSide } from '../retargetMappingSide'

/** ADS rounds the turn it shows to a hundredth of a degree: a field of float noise reads as edited. */
const roundedDegrees = ({ x, y, z }: Vector3): Vector3 => ({
  x: snap(x * TO_DEGREES, 0.01),
  y: snap(y * TO_DEGREES, 0.01),
  z: snap(z * TO_DEGREES, 0.01),
})

/**
 * AI Desktop Studio's `RetargetAlignment`: one side's reference pose — the A / T alignment the
 * transfer measures turns from, a bone at a time, the file's skeleton left as it is — with
 * the automatic alignment of the limbs and the way back to the file's rest beside it.
 */
export function CharacterAlignment({
  path,
  side,
  other,
}: {
  path: string
  side: RetargetMappingSide
  /** The skeleton « Aligner les membres » points this one's limbs like. */
  other: RetargetMappingSide
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState('')
  const aligned = useMemo(() => alignPoseWaitsOn(side, other), [side, other])
  const named = side.bones.filter(one => side.choices.includes(one.name))
  const bone = named.find(one => one.name === selected) ?? named[0]
  if (!bone) return null
  const original = roundedDegrees(eulerOfQuat(bone.q))
  const rest = side.profile.restPose?.[bone.name]
  const shown = rest ? roundedDegrees(rest.rotation) : original
  // Only the axes the field changed are sent: the others keep their exact radians, as in ADS.
  const turn = (next: Vector3) => {
    const rotation = Object.fromEntries(
      (['x', 'y', 'z'] satisfies (keyof Vector3)[]).flatMap(axis =>
        next[axis] === shown[axis] ? [] : [[axis, next[axis]]],
      ),
    )
    act(
      'character.setReferencePose',
      { model: path, side: side.id, bone: bone.name, rotation },
      'ui',
    )
  }
  return (
    <PropertySection
      title={t(`character.retarget.${side.id}Alignment`)}
      description={t('character.retarget.alignmentHint')}
      scId={`retarget.${side.id}.alignment`}
      defaultOpen={false}
    >
      <SelectField
        scId={`retarget.${side.id}.alignmentBone`}
        label={t('character.retarget.bone')}
        hint={HINT_LEFT(t('character.retarget.boneHint'))}
        value={bone.name}
        options={named.map(one => ({ value: one.name, label: one.name }))}
        onChange={setSelected}
      />
      <VectorField
        {...EDIT_GESTURE}
        scId={`retarget.${side.id}.alignmentTurn`}
        label={t('character.retarget.rotation')}
        hint={HINT_LEFT(t('character.retarget.rotationHint'))}
        value={shown}
        defaults={original}
        step={1}
        onChange={turn}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          {...waitingButton(t, t('character.retarget.resetPoseHint'), resetPoseWaitsOn(side), () =>
            act('character.resetPose', { model: path, side: side.id }),
          )}
        >
          {t('character.retarget.resetPose')}
        </Button>
        <Button
          {...waitingButton(t, t('character.retarget.alignAutoHint'), aligned, () =>
            act('character.alignPose', { model: path, side: side.id }),
          )}
        >
          {t('character.retarget.alignAuto')}
        </Button>
      </div>
    </PropertySection>
  )
}
