import { useTranslation } from 'react-i18next'
import { Checkbox } from '@/components/Checkbox'
import { PropertyLine } from '@/components/PropertyLine'
import { HINT_LEFT } from '@/helpers/tooltip'
import { DEFAULT_LIGHTING_CHANNELS, LIGHTING_CHANNELS } from '@/model/engineFields'
import type { Actor } from '@/model/level'
import { useDetailsTargets, useEngineWrite } from './detailsTargets'
import { isPlainRecord } from '@shared/guards'

/** The channels an actor's engine fields set, the default where they set none. */
function channelsOf(set: unknown): Record<string, boolean> {
  if (!isPlainRecord(set)) return DEFAULT_LIGHTING_CHANNELS
  return Object.fromEntries(
    LIGHTING_CHANNELS.map(name => {
      const on = set[name]
      return [name, typeof on === 'boolean' ? on : (DEFAULT_LIGHTING_CHANNELS[name] ?? false)]
    }),
  )
}

/**
 * The lighting channels: three boxes on one line, on a mesh (its Lighting category) and on a
 * light. A light lights an object, and casts its shadow, only where they share a channel. Three
 * flags in one object, which the schema cannot list: drawn here, and written whole.
 */
export function LightingChannelsRow({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  const { actors, spawn } = useDetailsTargets(actor)
  const target = actor.kind === 'light' ? 'light' : 'object'
  // The action gives each actor the channel touched, its other channels its own.
  const write = useEngineWrite(actor, target)
  // An engine field, which a sequence's own actor's template takes none of.
  if ((actor.kind !== 'light' && actor.kind !== 'mesh') || spawn) return null
  const channels = channelsOf(actor.engine?.[target]?.lightingChannels)
  const label = t('details.lightingChannels.label')
  return (
    <PropertyLine
      label={label}
      root="div"
      hint={HINT_LEFT(t(`details.lightingChannels.${target}Hint`))}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3" role="group" aria-label={label}>
        {LIGHTING_CHANNELS.map((name, index) => (
          <label key={name} className="text-muted text-tiny flex items-center gap-1">
            <Checkbox
              data-sc={`details.lightingChannels.${name}`}
              checked={channels[name] === true}
              ref={box => {
                // The undetermined box: the actors edited together disagree on this channel.
                if (box)
                  box.indeterminate = actors.some(
                    one =>
                      channelsOf(one.engine?.[target]?.lightingChannels)[name] !== channels[name],
                  )
              }}
              onChange={event => write.edit({ lightingChannels: { [name]: event.target.checked } })}
            />
            {index}
          </label>
        ))}
      </div>
    </PropertyLine>
  )
}
