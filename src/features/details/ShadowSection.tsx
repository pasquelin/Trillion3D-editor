import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { ToggleField } from '@/components/ToggleField'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { Actor } from '@/model/level'
import { useDetailsTargets, usePatch } from './detailsTargets'
import { EngineFields } from './EngineSections'
import { LightingChannelsRow } from './LightingChannelsRow'

/**
 * What an actor does with light that is not its own — the studio's `ShadowSection`. Only the
 * throwing half: the engine has no switch for catching shadows, every mesh catches them.
 */
export function ShadowSection({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  const patch = usePatch(actor)
  const { actors } = useDetailsTargets(actor)
  // An ambient or hemisphere light has no shadow camera; a camera or a group draws nothing.
  const casts =
    actor.kind === 'mesh' ||
    (actor.kind === 'light' && actor.light !== 'ambient' && actor.light !== 'hemisphere')
  if (!casts) return null

  return (
    <PropertySection title={t('inspector.shadows')} scId="shadows">
      <ToggleField
        label={t('inspector.castShadow')}
        value={actor.castShadow}
        mixed={actors.some(one => 'castShadow' in one && one.castShadow !== actor.castShadow)}
        hint={HINT_LEFT(
          t(actor.kind === 'light' ? 'inspector.castShadowLightHint' : 'inspector.castShadowHint'),
        )}
        scId="shadows.cast"
        onChange={castShadow => patch({ castShadow })}
      />
      <EngineFields actor={actor} place="shadows" />
      {actor.kind === 'mesh' && <LightingChannelsRow actor={actor} />}
    </PropertySection>
  )
}
