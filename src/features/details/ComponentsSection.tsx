import { mdiPuzzleOutline, mdiPuzzlePlusOutline, mdiTrashCanOutline } from '@mdi/js'
import { Fragment, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { ToggleField } from '@/components/ToggleField'
import { ToolButton } from '@/components/ToolButton'
import { TypeAddMenu } from '@/components/TypeAddMenu'
import { PANEL_GROUP_LABEL_WIDE } from '@/components/styles'
import { act } from '@/core/actions/registry'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { assetFromDrag, carriesAsset } from '@/features/content/assetDrag'
import { useSettingChange } from '@/features/compile/compilerItems'
import { fieldWords } from '@/features/settings/fieldWords'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import type { EngineObjectClass } from '@/engine/engineSchema'
import { COMPONENT_OBJECTS } from '@/features/level/componentObjects'
import { COMPONENT_DEFAULTS } from '@/model/factory'
import { COMPONENTS, type Actor, type Component, type JsonValue } from '@/model/level'
import { SCRIPT_SOURCE } from '@/runtime/scriptProps'
import type { NumericBounds } from '@shared/numeric'
import { ComponentField, propReset } from './ComponentField'
import { componentBlocked } from './componentNeeds'
import { ScriptField } from './ScriptField'
import { ScriptProps } from './ScriptProps'

/**
 * What the selected actor DOES while the game runs, as opposed to what it draws — the studio's
 * `ComponentsSection`: the add menu in the section's head, then per component a title line with
 * its detach button where every other line keeps its reset, and its fields under it.
 *
 * Unlike the studio, a type may be added twice (two scripts on one actor is the editor's rule),
 * and each component carries an on/off switch.
 */
export function ComponentsSection({ actor }: { actor: Actor }) {
  const { t } = useTranslation()
  const held = actor.components

  return (
    // A script dropped from the Content Browser is a script component on this actor.
    <div
      onDragOver={event => carriesAsset(event) && event.preventDefault()}
      onDrop={event => {
        const asset = assetFromDrag(event)
        if (asset?.kind !== 'script') return
        event.preventDefault()
        act(
          'level.addComponent',
          { id: actor.id, type: 'script', props: { [SCRIPT_SOURCE]: asset.path } },
          'ui',
        )
      }}
    >
      <PropertySection
        title={t('game.section.title')}
        scId="components"
        actions={
          <TypeAddMenu
            icon={mdiPuzzlePlusOutline}
            label={t('game.section.add')}
            description={t('game.section.addHint')}
            types={COMPONENTS}
            rowLabel={type => t(`game.components.${type}.title`)}
            rowHint={type => t(`game.components.${type}.description`)}
            rowIcon={mdiPuzzleOutline}
            onAdd={type => act('level.addComponent', { id: actor.id, type }, 'ui')}
          />
        }
      >
        {held.length === 0 && (
          <>
            <QuietNote>{t('game.section.empty')}</QuietNote>
            <QuietNote>{t('game.section.emptyHint')}</QuietNote>
          </>
        )}

        {held.map(component => (
          <ComponentRows key={component.id} actor={actor} component={component} />
        ))}
      </PropertySection>
    </div>
  )
}

function ComponentRows({ actor, component }: { actor: Actor; component: Component }) {
  const { t } = useTranslation()
  const title = t(`game.components.${component.type}.title`)
  const update = (fields: { enabled?: boolean; props?: Record<string, JsonValue> }) =>
    act('level.updateComponent', { id: actor.id, componentId: component.id, ...fields }, 'ui')
  const setProp = (key: string, value: JsonValue) => update({ props: { [key]: value } })
  const scId = `components.${component.id}`
  const object = COMPONENT_OBJECTS[component.type]

  return (
    <Fragment>
      {/* The end column every other line of the panel keeps, so the detach button stands where a
          reset stands rather than wherever the name happens to end. */}
      <PropertyLine
        label={title}
        root="div"
        name="none"
        className="mt-1"
        hint={HINT_LEFT(t(`game.components.${component.type}.description`))}
        actions={
          <ToolButton
            icon={mdiTrashCanOutline}
            label={t('game.section.remove')}
            description={t('game.section.removeHint')}
            tooltip={TIP_LEFT}
            variant="row"
            onClick={() =>
              act('level.removeComponent', { id: actor.id, componentId: component.id }, 'ui')
            }
          />
        }
      >
        <span className={PANEL_GROUP_LABEL_WIDE}>{title}</span>
      </PropertyLine>

      <ToggleField
        label={t('game.fields.enabled')}
        value={component.enabled}
        hint={HINT_LEFT(t('game.fieldHints.enabled'))}
        scId={`${scId}.enabled`}
        onChange={enabled => update({ enabled })}
      />

      {component.type === 'script' ? (
        <>
          <ScriptField
            label={t('game.fields.script')}
            value={
              typeof component.props[SCRIPT_SOURCE] === 'string'
                ? component.props[SCRIPT_SOURCE]
                : ''
            }
            scId={`${scId}.source`}
            blocked={componentBlocked(t, component, SCRIPT_SOURCE)}
            onChange={source => setProp(SCRIPT_SOURCE, source)}
          />
          <ScriptProps component={component} onChange={setProp} />
        </>
      ) : object ? (
        <EngineObjectFields object={object} component={component} scId={scId} onChange={setProp} />
      ) : (
        <BuiltInFields component={component} scId={scId} onChange={setProp} />
      )}
    </Fragment>
  )
}

/**
 * What the runtime honours of a built-in field. A period of 0 or less falls back to 2 s
 * (`oscillatorOf`), so it stops above zero; a speed and an offset have no limit.
 */
const FIELD_BOUNDS: Record<string, NumericBounds> = { period: { min: 0.05, step: 0.05 } }

/** A rotator's or an oscillator's own fields, by the names the runtime reads. */
function BuiltInFields({
  component,
  scId,
  onChange,
}: {
  component: Component
  scId: string
  onChange: (key: string, value: JsonValue) => void
}) {
  const { t } = useTranslation()
  const defaults = COMPONENT_DEFAULTS[component.type]
  // Only what the runtime reads (`rotatorSpeed`, `oscillatorOf`): a value the component carries
  // without reading it (a speed on an oscillator) is hidden, and kept in the level.
  const keys = Object.keys(defaults)
  return (
    <>
      {keys.map(key => {
        const fallback = defaults[key]
        const value = component.props[key] ?? fallback ?? null
        return (
          <ComponentField
            key={key}
            value={value}
            label={t(`game.fields.${key}`, key)}
            hint={t(`game.fieldHints.${component.type}.${key}`)}
            scId={`${scId}.${key}`}
            bounds={FIELD_BOUNDS[key]}
            fallback={fallback}
            blocked={componentBlocked(t, component, key)}
            onReset={propReset(value, fallback, next => onChange(key, next))}
            onChange={next => onChange(key, next)}
          />
        )
      })}
    </>
  )
}

/**
 * The settings of a component whose props are an engine object's (`COMPONENT_OBJECTS`), drawn from
 * the engine's schema (`objects.<object>`) with its words: what the component holds, else the
 * engine's default, which a reset (`null`, taken out of the props) gives back.
 */
function EngineObjectFields({
  object,
  component,
  scId,
  onChange,
}: {
  object: EngineObjectClass
  component: Component
  scId: string
  onChange: (key: string, value: JsonValue) => void
}) {
  const { t } = useTranslation()
  const fields = useEngineSchema()?.objects[object]
  const change = useSettingChange(onChange)
  // Held across renders, as the props are: an edit redraws its own row of the memoised form.
  const blocked = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(fields ?? {}).flatMap(key => {
          const why = componentBlocked(t, component, key)
          return why === undefined ? [] : [[key, why]]
        }),
      ),
    [t, fields, component],
  )
  if (!fields) return null
  return (
    <SchemaForm
      fields={fields}
      values={component.props}
      scId={scId}
      words={fieldWords(`objects.${object}`)}
      blocked={blocked}
      onChange={change}
    />
  )
}
