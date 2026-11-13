import { useTranslation } from 'react-i18next'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { Radio } from '@/components/Radio'
import { SelectField } from '@/components/SelectField'
import { HINT_LEFT } from '@/helpers/tooltip'
import type { CollisionProfile, CollisionSchema } from '@/engine/engineSchema'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { meshBodyShapes, PARTS_SHAPE } from '@/model/engineFields'
import type { ActorOf, JsonValue } from '@/model/level'
import { isPlainRecord } from '@shared/guards'
import { useEngineWrite, useKindPeers } from './detailsTargets'
import { EngineFields } from './EngineSections'
import { ChoiceRow, NumberRow, Vec3Field } from '@/components/rows'
import { choicesOf } from '@/components/unionChoices'

/**
 * The Collision category for a mesh actor with a body: the preset, what the body is (its
 * channel, query and/or physics), its answer to each of the engine's channels, and its shape —
 * written to the engine's own body options (`actor.engine.physics.collision` and `.shape`).
 */

type Collision = CollisionProfile & { profile?: string }

/** The editor's word for "no shape set": the engine infers one from the geometry. */
const AUTO = 'auto'

/** The body that takes part in neither the simulation nor the queries. */
const NO_COLLISION = 'noCollision'

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

function collisionOf(value: JsonValue | undefined): Collision {
  if (!isPlainRecord(value)) return {}
  const responses = isPlainRecord(value.responses) ? value.responses : {}
  return {
    profile: text(value.profile),
    objectType: text(value.objectType),
    enabled: text(value.enabled),
    responses: Object.fromEntries(
      Object.entries(responses).flatMap(([channel, answer]) =>
        typeof answer === 'string' ? [[channel, answer]] : [],
      ),
    ),
  }
}

/** What one actor's collision reads as, every field resolved the way its rows show it. */
function readCollision(table: CollisionSchema, actor: ActorOf<'mesh'>) {
  const body = actor.engine?.physics ?? {}
  const collision = collisionOf(body.collision)
  const kind = body.sensor === true ? 'sensor' : actor.physics
  // A body-less actor among several edited together has no profile of its own to fall back on.
  const fallback = kind === 'none' ? '' : table.defaultProfiles[kind]
  const base = table.profiles[collision.profile ?? fallback] ?? {}
  return {
    body,
    collision,
    fallback,
    base,
    // The engine's rule: a profile's channels not named answer `block`.
    response: (channel: string) =>
      collision.responses?.[channel] ?? base.responses?.[channel] ?? 'block',
    enabled: collision.enabled ?? base.enabled ?? 'queryAndPhysics',
    // With no channel listed, the body is none: the row reads « — », as it reads any value it does
    // not list, and stays where a person looks for it.
    objectType: collision.objectType ?? base.objectType ?? table.engineChannels.at(0) ?? '',
    shape: text(isPlainRecord(body.shape) ? body.shape.type : undefined) ?? AUTO,
  }
}

type CollisionRead = ReturnType<typeof readCollision>

export function CollisionSection({ actor }: { actor: ActorOf<'mesh'> }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  // Each body given the keys touched, laid into its own collision and shape: what differed stays.
  const write = useEngineWrite(actor, 'physics')
  const peers = useKindPeers(actor)
  if (!schema || actor.physics === 'none') return null
  const { collision: table } = schema
  const own = readCollision(table, actor)
  const theirs = peers.map(peer => readCollision(table, peer))
  // « Multiple Values »: where one of the actors edited together reads otherwise.
  const differ = (pick: (read: CollisionRead) => unknown) =>
    theirs.some(read => pick(read) !== pick(own))
  const enabledDiffers = differ(read => read.enabled)
  const objectTypeDiffers = differ(read => read.objectType)
  const shapeDiffers = differ(read => read.shape)
  const { body, collision, fallback, response } = own
  const shape = isPlainRecord(body.shape) ? body.shape : null

  // One key of the collision picked: set on every body, each one's other keys its own.
  const editCollision = (keys: Collision) => write.edit({ collision: keys })

  return (
    <PropertySection title={t('details.collision.title')} scId="details.collision">
      <SelectField<string>
        label={t('details.collision.preset')}
        value={differ(read => read.collision.profile ?? '') ? null : (collision.profile ?? '')}
        unnamedLabel={t('details.multipleValues')}
        options={[
          {
            value: '',
            label: t('details.collision.byBody', {
              profile: t(`details.collision.profiles.${fallback}`),
            }),
          },
          ...choicesOf(Object.keys(table.profiles), 'details.collision.profiles.', t).options,
        ]}
        hint={HINT_LEFT(t('details.collision.presetHint'))}
        scId="details.collision.preset"
        // A preset is the whole collision: every body takes it and nothing else.
        onChange={profile => write.set({ collision: profile ? { profile } : null })}
      />
      <ChoiceRow
        label={t('details.collision.enabled')}
        value={own.enabled}
        mixed={enabledDiffers}
        options={table.enabled}
        prefix="details.collision.enabledModes."
        hint={t('details.collision.enabledHint')}
        scId="details.collision.enabled"
        onChange={enabled => editCollision({ enabled })}
      />
      {/* Neither simulated nor queried, a body meets nothing to answer (`collisionChannels.ts`). */}
      {(own.enabled !== NO_COLLISION || enabledDiffers) && (
        <>
          <ChoiceRow
            label={t('details.collision.objectType')}
            value={own.objectType}
            mixed={objectTypeDiffers}
            options={table.engineChannels}
            prefix="details.collision.channels."
            hint={t('details.collision.objectTypeHint')}
            scId="details.collision.objectType"
            onChange={objectType => editCollision({ objectType })}
          />
          <ResponseGrid
            table={table}
            response={response}
            mixed={channel => differ(read => read.response(channel))}
            onChange={(channels, answer) =>
              editCollision({
                responses: Object.fromEntries(channels.map(channel => [channel, answer])),
              })
            }
          />
        </>
      )}
      <ChoiceRow
        label={t('details.collision.shape')}
        value={own.shape}
        mixed={shapeDiffers}
        // The terrain's, from an older file, is kept and named by nothing; a compound is its parts,
        // which no row lists: an agent gives them.
        options={[AUTO, ...meshBodyShapes(table.shapes)]}
        waiting={[PARTS_SHAPE]}
        prefix="details.collision.shapes."
        hint={t('details.collision.shapeHint')}
        scId="details.collision.shape"
        // Each body's new shape sized from its own geometry by the action, as one alone would be.
        onChange={type =>
          type === AUTO ? write.set({ shape: null }) : write.edit({ shape: { type } })
        }
      />
      {/* Sizes of one shape: bodies holding different ones share no field to write. */}
      {shape && !shapeDiffers && (
        <ShapeSizes shape={shape} onChange={size => write.edit({ shape: size })} />
      )}
      <EngineFields actor={actor} place="collision" />
    </PropertySection>
  )
}

/** The response matrix: a row per channel, Ignore / Overlap / Block; the head row sets them all. */
function ResponseGrid({
  table,
  response,
  mixed,
  onChange,
}: {
  table: CollisionSchema
  response: (channel: string) => string
  /** Whether the actors edited together answer this channel differently: no choice is ticked. */
  mixed: (channel: string) => boolean
  onChange: (channels: string[], answer: string) => void
}) {
  const { t } = useTranslation()
  const row = (label: string, channels: string[], scId: string, hint: string) => (
    <PropertyLine key={scId} label={label} root="div" hint={HINT_LEFT(hint)}>
      <div
        className="grid min-w-0 flex-1 grid-cols-3 justify-items-center"
        role="radiogroup"
        aria-label={label}
      >
        {table.responses.map(answer => (
          <Radio
            key={answer}
            name={scId}
            aria-label={`${label} : ${t(`details.collision.responses.${answer}`)}`}
            data-sc={`${scId}.${answer}`}
            checked={channels.every(channel => !mixed(channel) && response(channel) === answer)}
            onChange={() => onChange(channels, answer)}
          />
        ))}
      </div>
    </PropertyLine>
  )
  return (
    <>
      <PropertyLine
        label={t('details.collision.responsesTitle')}
        root="div"
        hint={HINT_LEFT(t('details.collision.responsesHint'))}
      >
        <div className="text-muted text-tiny grid min-w-0 flex-1 grid-cols-3 justify-items-center">
          {table.responses.map(answer => (
            <span key={answer} className="max-w-full min-w-0 truncate">
              {t(`details.collision.responses.${answer}`)}
            </span>
          ))}
        </div>
      </PropertyLine>
      {row(
        t('details.collision.allChannels'),
        table.engineChannels,
        'details.collision.all',
        t('details.collision.allChannelsHint'),
      )}
      {table.engineChannels.map(channel =>
        row(
          t(`details.collision.channels.${channel}`),
          [channel],
          `details.collision.${channel}`,
          t(`details.collision.channelHints.${channel}`),
        ),
      )}
    </>
  )
}

function ShapeSizes({
  shape,
  onChange,
}: {
  shape: Record<string, unknown>
  /** The one size touched: each body keeps its other sizes. */
  onChange: (size: Record<string, JsonValue>) => void
}) {
  const { t } = useTranslation()
  const set = (key: string, value: JsonValue) => onChange({ [key]: value })
  const half = shape.halfExtents
  return (
    <>
      {Array.isArray(half) && half.length === 3 && half.every(n => typeof n === 'number') && (
        <Vec3Field
          label={t('details.collision.halfExtents')}
          hint={t('details.collision.halfExtentsHint')}
          value={[half[0], half[1], half[2]]}
          scId="details.collision.halfExtents"
          onChange={value => set('halfExtents', value)}
        />
      )}
      {typeof shape.radius === 'number' && (
        <NumberRow
          label={t('details.collision.radius')}
          hint={t('details.collision.radiusHint')}
          value={shape.radius}
          min={0.001}
          step={0.05}
          scId="details.collision.radius"
          onChange={radius => set('radius', radius)}
        />
      )}
      {typeof shape.halfHeight === 'number' && (
        <NumberRow
          label={t('details.collision.halfHeight')}
          hint={t('details.collision.halfHeightHint')}
          value={shape.halfHeight}
          min={0}
          step={0.05}
          scId="details.collision.halfHeight"
          onChange={halfHeight => set('halfHeight', halfHeight)}
        />
      )}
    </>
  )
}
