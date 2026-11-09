import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@/helpers/cn'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE, ownGesture } from '@/core/gesture'
import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { PostMaterialsSection } from '@/features/material/components/PostMaterialsSection'
import { useSkyDocument } from '@/features/skybox/useSkyDocument'
import { useLevelSkyOptions } from '@/features/skybox/useSkyOptions'
import { fieldWords } from '@/features/settings/fieldWords'
import { HINT_LEFT } from '@/helpers/tooltip'
import { withField } from '@shared/collections'
import { SchemaForm } from '@/features/settings/SchemaForm'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import {
  DEFAULT_SETTINGS,
  SKY_PARTS,
  type Actor,
  type JsonValue,
  type LevelSettings,
  type Sky,
  type SkyPartName,
} from '@/model/level'
import { skyPartWaitsOn } from '@/model/skyDrawn'
import { fieldsOf, isOn, partsOf, type SkyPart } from '@/model/skyParts'
import { editsModel, useLevelStore } from '@/stores/level'
import { ScenePartitionSection } from './ScenePartitionSection'
import { backdropOf, backdropPatch, BACKDROPS, skyboxHidesColor, type Backdrop } from './backdrop'
import { useWorldFacts } from './engineWorld'
import { ColorRow, ChoiceRow, NumberRow } from './fields'
import { LevelSkyRow } from './LevelSkyRow'
import { PostSettingsSection } from './PostSettingsSection'
import { needSentence } from './fieldNeeds'
import { skyLayout } from './skyRows'

const set = (patch: Partial<LevelSettings>) => act('level.updateSettings', patch, 'ui')

const lightCounts = new WeakMap<readonly Actor[], number>()

/** How many lights the actors hold, counted once per version of them and without an array. */
function lightsIn(actors: readonly Actor[] | undefined): number {
  if (!actors) return 0
  let count = lightCounts.get(actors)
  if (count === undefined) {
    count = 0
    for (const actor of actors) if (actor.kind === 'light') count += 1
    lightCounts.set(actors, count)
  }
  return count
}

/**
 * What the scene is — or the model open as one —, to read. Its own component: the counts follow
 * the actors, and the sky's hundred-odd rows below have no reason to.
 */
function SceneSummary() {
  const { t } = useTranslation()
  const { name, path, actors, lights, scene } = useLevelStore(
    useShallow(state => ({
      name: state.level?.name,
      path: state.path,
      actors: state.level?.actors.length ?? 0,
      lights: lightsIn(state.level?.actors),
      scene: !editsModel(state),
    })),
  )
  return (
    <PropertySection
      title={t(scene ? 'details.settings.title' : 'details.kinds.model')}
      scId="world.scene"
    >
      <PropertyRow label={t('details.settings.sceneName')}>{name}</PropertyRow>
      {path && (
        <PropertyRow label={t('details.settings.sceneFile')} shape="path">
          {path}
        </PropertyRow>
      )}
      <PropertyRow label={t('details.settings.sceneActors')}>{actors}</PropertyRow>
      <PropertyRow label={t('details.settings.sceneLights')}>{lights}</PropertyRow>
    </PropertySection>
  )
}

/**
 * One part of the sky: the rows people touch first, then its rare ones folded by what they are for,
 * each row only while it changes the image (`skyRows.ts`).
 */
function SkyPartRows({
  name,
  schema,
  sky,
  values,
  onChange,
}: {
  name: SkyPartName
  schema: EngineSchema
  sky: Sky
  values: Record<string, JsonValue>
  onChange: (values: Record<string, JsonValue>) => void
}) {
  const { t } = useTranslation()
  const world = useWorldFacts(schema)
  // Held across renders: `SchemaForm` and its rows are memoised, and a new layout, sentence set or
  // writer at each step of a scrub would redraw every row of the part (`EngineSections.tsx`).
  const layout = useMemo(
    () => (world ? skyLayout(schema, name, sky, world) : null),
    [schema, name, sky, world],
  )
  const blocked = useMemo(
    () =>
      layout &&
      Object.fromEntries(
        Object.entries(layout.blocked).map(([field, need]) => [
          field,
          needSentence(t, need, schema, true),
        ]),
      ),
    [layout, schema, t],
  )
  const words = useMemo(() => fieldWords(`sky.${name}`), [name])
  const latest = useLatest({ values, onChange })
  const write = useCallback(
    // The form gives each field its own kind, which is JSON.
    (field: string, value: unknown) =>
      latest.current.onChange(withField(latest.current.values, field, value as JsonValue | null)),
    [latest],
  )
  if (!layout || !blocked) return null
  const form = (fields: Record<string, FieldSchema>) => (
    <SchemaForm
      fields={fields}
      values={values}
      scId={`world.sky.${name}`}
      words={words}
      blocked={blocked}
      onChange={write}
    />
  )
  return (
    <>
      {form(layout.rows)}
      {layout.groups.map(group => (
        <PropertySection
          key={group.id}
          title={t(`details.settings.skyGroups.${name}.${group.id}`)}
          description={t(`details.settings.skyGroupHints.${name}.${group.id}`)}
          scId={`world.sky.${name}.${group.id}`}
          defaultOpen={false}
        >
          {form(group.fields)}
        </PropertySection>
      ))}
    </>
  )
}

/**
 * One part of the sky, its switch in its title row and its rows while it is on. Held by the file or
 * not, a part that lacks another draws nothing: it reads off and waits.
 */
function SkyPartSection({
  name,
  settings,
  schema,
}: {
  name: SkyPartName
  settings: LevelSettings
  schema: EngineSchema | null
}) {
  const { t } = useTranslation()
  const parts = partsOf(settings.sky)
  const blocked = skyPartWaitsOn(settings.sky, name) !== undefined
  const on = isOn(parts[name]) && !blocked
  const setPart = (value: SkyPart) => set({ sky: { ...parts, [name]: value } })
  return (
    <PropertySection
      title={t(`details.settings.skyParts.${name}`)}
      scId={`world.sky.${name}`}
      defaultOpen={false}
      enable={{
        on,
        hint: t(`details.settings.skyPartHints.${name}`),
        blocked: blocked ? t(`details.settings.skyPartNeeds.${name}`) : undefined,
        onChange: ownGesture(turned => setPart(turned ? fieldsOf(parts[name]) : false)),
      }}
    >
      {schema && (
        <SkyPartRows
          name={name}
          schema={schema}
          sky={settings.sky}
          values={fieldsOf(parts[name])}
          onChange={setPart}
        />
      )}
    </PropertySection>
  )
}

/**
 * The scene's face of the Details panel, what it shows with nothing selected, drawn as AI Desktop
 * Studio's Environment panel (`EnvironmentPanel.tsx`): flat sections, a choice of backdrop then
 * only the rows it means, and one section per part of the engine's sky module with every one of
 * its fields live. It follows the level's settings only, never its actors: a change to the scene
 * does not redraw the sky's rows.
 */
export function SceneDetails() {
  const { t } = useTranslation()
  const settings = useLevelStore(state => state.level?.settings)
  const model = useLevelStore(editsModel)
  const schema = useEngineSchema()
  const skyOptions = useLevelSkyOptions(settings?.skybox)
  const skyDocument = useSkyDocument(settings?.skybox)
  if (!settings) return null
  // A model open as a scene is a piece of a scene: the sky, the world, the player and the look of
  // the image are the main scene's, where it is placed.
  if (model)
    return (
      <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
        <SceneSummary />
      </div>
    )
  const player = (patch: Partial<LevelSettings['player']>) =>
    set({ player: { ...settings.player, ...patch } })
  const parts = partsOf(settings.sky)
  const backdrop = backdropOf(settings)
  // `character.ts:72`: a machine's rig takes the player's place, and reads none of these.
  const onFoot = settings.player.mode !== 'vehicle' && settings.player.mode !== 'aircraft'

  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <SceneSummary />
      <PropertySection title={t('details.settings.backdrop')} scId="world.backdrop">
        <ChoiceRow<Backdrop>
          label={t('details.settings.backdropKind')}
          value={backdrop}
          options={BACKDROPS}
          prefix="details.settings.backdrops"
          hint={t(`details.settings.backdropHints.${backdrop}`)}
          scId="world.backdropKind"
          onChange={kind => {
            const patch = backdropPatch(kind, settings, skyOptions[0]?.id)
            if (patch) set(patch)
          }}
        />
        <LevelSkyRow
          value={settings.skybox ?? null}
          options={skyOptions}
          picture={skyDocument?.source?.path}
          // Emptied, the action gives the sky back (`withSkyParts`), in the same step.
          onChange={skybox => set({ skybox })}
        />
        {/* `atmosphere.ts:17`: the air covers it; the sun or the clouds alone leave it drawn. A
            picture behind the scene covers it whatever the air. */}
        <ColorRow
          label={t('details.settings.background')}
          value={settings.background}
          hint={t('details.settings.backgroundHint')}
          blocked={
            skyboxHidesColor(settings.skybox, skyDocument)
              ? t('details.needs.say.pictureCoversColor')
              : isOn(parts.atmosphere)
                ? t('details.needs.say.airCoversColor')
                : undefined
          }
          scId="world.background"
          onChange={background => set({ background })}
        />
      </PropertySection>
      {backdrop !== 'color' &&
        SKY_PARTS.map(name => (
          <SkyPartSection key={name} name={name} settings={settings} schema={schema} />
        ))}
      <ScenePartitionSection />
      <PropertySection title={t('details.settings.world')} scId="world.level">
        <NumberRow
          label={t('details.settings.gravity')}
          value={settings.gravity}
          min={0}
          step={0.1}
          fallback={DEFAULT_SETTINGS.gravity}
          hint={t('details.settings.gravityHint')}
          scId="world.gravity"
          onChange={gravity => set({ gravity })}
        />
        <NumberRow
          label={t('details.settings.killZ')}
          value={settings.killZ}
          step={1}
          fallback={DEFAULT_SETTINGS.killZ}
          hint={t('details.settings.killZHint')}
          scId="world.killZ"
          onChange={killZ => set({ killZ })}
        />
      </PropertySection>
      {onFoot && (
        <PropertySection title={t('details.settings.player')} scId="world.player">
          <NumberRow
            label={t('details.settings.walkSpeed')}
            value={settings.player.walkSpeed}
            min={0.5}
            step={0.5}
            fallback={DEFAULT_SETTINGS.player.walkSpeed}
            hint={t('details.settings.walkSpeedHint')}
            scId="world.walkSpeed"
            onChange={walkSpeed => player({ walkSpeed })}
          />
          <NumberRow
            label={t('details.settings.jumpSpeed')}
            value={settings.player.jumpSpeed}
            min={0.5}
            step={0.1}
            fallback={DEFAULT_SETTINGS.player.jumpSpeed}
            hint={t('details.settings.jumpSpeedHint')}
            scId="world.jumpSpeed"
            onChange={jumpSpeed => player({ jumpSpeed })}
          />
          <SliderField
            {...EDIT_GESTURE}
            label={t('details.settings.jumps')}
            value={settings.player.jumps}
            min={1}
            max={5}
            step={1}
            hint={HINT_LEFT(t('details.settings.jumpsHint'))}
            scId="world.jumps"
            onReset={
              settings.player.jumps === DEFAULT_SETTINGS.player.jumps
                ? undefined
                : () => player({ jumps: DEFAULT_SETTINGS.player.jumps })
            }
            onChange={jumps => player({ jumps: Math.round(jumps) })}
          />
        </PropertySection>
      )}
      <PostSettingsSection />
      <PostMaterialsSection />
    </div>
  )
}
