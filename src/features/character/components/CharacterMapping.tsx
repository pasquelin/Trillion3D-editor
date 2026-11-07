import { mdiFilterVariant } from '@mdi/js'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  HUMANOID_BODY_ROLES,
  HUMANOID_FINGER_ROLES,
  type HumanoidRole,
} from '@shared/domain/humanoid'
import { Button } from '@/components/Button'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { SearchField } from '@/components/SearchField'
import type { SelectOption } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { autoMapWaitsOn, waitingButton } from '../characterNeeds'
import { boneFor, type RetargetMappingSide } from '../retargetMappingSide'
import { CharacterMappingRow } from './CharacterMappingRow'

/** AI Desktop Studio's groups of roles, in the order a body is read. */
const GROUPS = [
  {
    id: 'torso',
    roles: HUMANOID_BODY_ROLES.filter(
      role => !role.startsWith('Left') && !role.startsWith('Right'),
    ),
  },
  { id: 'arms', roles: HUMANOID_BODY_ROLES.filter(role => /Shoulder|Arm|Hand/.test(role)) },
  { id: 'legs', roles: HUMANOID_BODY_ROLES.filter(role => /Leg|Foot|Toes/.test(role)) },
  { id: 'fingers', roles: HUMANOID_FINGER_ROLES },
]

type Props = {
  path: string
  source: RetargetMappingSide
  target: RetargetMappingSide
  locked: readonly HumanoidRole[]
}

const choicesOf = (side: RetargetMappingSide, unmapped: string): SelectOption<string>[] => [
  { value: '', label: unmapped },
  ...side.choices.map(name => ({ value: name, label: name })),
]

/**
 * AI Desktop Studio's `RetargetMapping`: each humanoid role, the motion's bone and the character's
 * that play it, fixed by hand, « Auto », the roles left to correct and a search. Each gesture is a
 * `character.*` action, one undo step of the tab; the locks are the tab's, as ADS keeps them.
 */
export function CharacterMapping({ path, source, target, locked }: Props) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [missing, setMissing] = useState(false)
  const held = useMemo(() => new Set(locked), [locked])
  const mapped = useMemo(() => autoMapWaitsOn([source, target], locked), [source, target, locked])
  const visible = (role: HumanoidRole) => {
    const from = boneFor(source.profile, role)
    const to = boneFor(target.profile, role)
    return (
      (!missing || !from || !to) &&
      `${t(`character.retarget.roles.${role}`)} ${from} ${to}`
        .toLowerCase()
        .includes(query.toLowerCase())
    )
  }
  // 🛑 One list per SIDE, not one per row: the same seventy bones were spelled into `<option>`
  // objects fifty-two times over, for each of the two sides — see `CharacterMappingRow`.
  const unmapped = t('character.retarget.unmapped')
  const sourceBones = useMemo(() => choicesOf(source, unmapped), [source, unmapped])
  const targetBones = useMemo(() => choicesOf(target, unmapped), [target, unmapped])
  const lock = useCallback(
    (role: HumanoidRole) =>
      act('character.lockRole', { model: path, role, locked: !held.has(role) }),
    [held, path],
  )
  const choose = useCallback(
    (side: RetargetMappingSide, role: HumanoidRole, name: string) =>
      act('character.mapBone', { model: path, side: side.id, role, bone: name }),
    [path],
  )
  return (
    <PropertySection
      title={t('character.retarget.mapping')}
      description={t('character.retarget.mappingHint')}
      scId="retarget.mapping"
      defaultOpen={false}
    >
      {/* One line, as every bar of the editor: what acts on the list and its filter first, then
          the search taking the room. ADS stacks the search over the other two. */}
      <div className="flex items-center gap-2">
        <Button
          {...waitingButton(t, t('character.retarget.autoHint'), mapped, () =>
            act('character.autoMap', { model: path }),
          )}
        >
          {t('character.retarget.auto')}
        </Button>
        <ToolButton
          icon={mdiFilterVariant}
          active={missing}
          label={t('character.retarget.onlyMissing')}
          description={t('character.retarget.onlyMissingHint')}
          tooltip={TIP_LEFT}
          onClick={() => setMissing(value => !value)}
        />
        <SearchField
          scId="retarget.search"
          label={t('character.retarget.search')}
          hint={HINT_LEFT(t('character.retarget.searchHint'))}
          value={query}
          onChange={setQuery}
          className="min-w-16 flex-1"
        />
      </div>
      {GROUPS.map(group => {
        const roles = group.roles.filter(visible)
        if (roles.length === 0) return null
        return (
          <PropertySection
            key={`${group.id}:${Boolean(query || missing)}`}
            scId={`retarget.${group.id}`}
            title={t('character.retarget.groupCount', {
              name: t(`character.retarget.groups.${group.id}`),
              count: roles.length,
            })}
            defaultOpen={group.id === 'torso' || Boolean(query || missing)}
          >
            <QuietNote>
              {t('character.retarget.mappingDirection', {
                from: t('character.retarget.source'),
                to: t('character.retarget.target'),
              })}
            </QuietNote>
            {roles.map(role => (
              <CharacterMappingRow
                key={role}
                role={role}
                source={source}
                target={target}
                sourceBones={sourceBones}
                targetBones={targetBones}
                locked={held.has(role)}
                onChoose={choose}
                onLock={lock}
              />
            ))}
          </PropertySection>
        )
      })}
    </PropertySection>
  )
}
