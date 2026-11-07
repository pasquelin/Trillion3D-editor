import { mdiLock, mdiLockOpenVariant } from '@mdi/js'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import type { HumanoidRole } from '@shared/domain/humanoid'
import { PropertyRow } from '@/components/PropertyRow'
import { SelectField, type SelectOption } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { boneFor, type RetargetMappingSide } from '../retargetMappingSide'

/**
 * AI Desktop Studio's `RetargetMappingRow`: one role, the source bone and the character's bone
 * that play it, and the padlock that keeps « Auto » off it.
 *
 * 🛑 Memoised, and its options RECEIVED: a humanoid has fifty-two roles and a rig some seventy
 * bones, so redrawing this section rebuilt around 7 400 `<option>` — on every letter typed into a
 * field three components away, the workspace passing its props whole.
 */
export const CharacterMappingRow = memo(function CharacterMappingRow({
  role,
  source,
  target,
  sourceBones,
  targetBones,
  locked,
  onLock,
  onChoose,
}: {
  role: HumanoidRole
  source: RetargetMappingSide
  target: RetargetMappingSide
  sourceBones: readonly SelectOption<string>[]
  targetBones: readonly SelectOption<string>[]
  locked: boolean
  onLock: (role: HumanoidRole) => void
  onChoose: (side: RetargetMappingSide, role: HumanoidRole, name: string) => void
}) {
  const { t } = useTranslation()
  return (
    <PropertyRow shape="stacked" label={t(`character.retarget.roles.${role}`)}>
      <div className="flex min-w-0 items-center gap-(--sc-gutter)">
        {(
          [
            [source, sourceBones],
            [target, targetBones],
          ] satisfies [RetargetMappingSide, readonly SelectOption<string>[]][]
        ).map(([side, bones]) => (
          <SelectField
            key={side.id}
            className="min-w-0 flex-1"
            layout="inline"
            label={t('character.retarget.mappingField', {
              side: t(`character.retarget.${side.id}`),
              role: t(`character.retarget.roles.${role}`),
            })}
            hint={HINT_LEFT(t(`character.retarget.${side.id}BoneHint`))}
            scId={`retarget.${side.id}.${role}`}
            value={boneFor(side.profile, role)}
            options={bones}
            onChange={name => onChoose(side, role, name)}
          />
        ))}
        <ToolButton
          icon={locked ? mdiLock : mdiLockOpenVariant}
          variant="row"
          active={locked}
          label={t('character.retarget.lockRole', {
            lock: t('character.retarget.lock'),
            role: t(`character.retarget.roles.${role}`),
          })}
          description={t('character.retarget.lockHint')}
          tooltip={TIP_LEFT}
          onClick={() => onLock(role)}
          data-sc={`field:retarget.lock.${role}`}
        />
      </div>
    </PropertyRow>
  )
})
