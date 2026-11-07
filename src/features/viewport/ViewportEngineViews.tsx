import { mdiLayersSearchOutline } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { Separator } from '@/components/Separator'
import { SubmenuRow } from '@/components/SubmenuRow'
import { act } from '@/core/actions/registry'
import { settingField, type EngineSchema } from '@/engine/engineSchema'
import { mergedSettings } from '@/engine/engineSettings'
import { HINT_RIGHT, tipFor } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useSubmenus } from '@/hooks/useSubmenus'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { engineViewWait, type SettingReading } from './engineViewWaits'

type EngineView = EngineSchema['diagnostics'][number]

export type ViewGroup = { group: string; views: EngineView[] }

/** The engine's views by family, in the order its own table declares them. */
function groupsOf(views: readonly EngineView[]): ViewGroup[] {
  const groups: ViewGroup[] = []
  for (const view of views) {
    const held = groups.find(one => one.group === view.group)
    if (held) held.views.push(view)
    else groups.push({ group: view.group, views: [view] })
  }
  return groups
}

const pick = (mode: string) => act('engine.debug', { view: mode }, 'ui')

type ViewRowProps = {
  view: EngineView
  current: string
  setting: SettingReading
  close: () => void
}

/**
 * One view: ticked when drawn, greyed when it cannot be: with the engine's reason, or with what to
 * turn on first.
 */
function ViewRow({ view, current, setting, close }: ViewRowProps) {
  const { t } = useTranslation()
  const waits = view.available ? engineViewWait(view.mode, setting) : null
  return (
    <MenuRow
      label={t(`engineViews.modes.${view.mode}.label`)}
      checked={view.mode === current}
      tick="one-of"
      disabled={!view.available || waits !== null}
      tip={HINT_RIGHT(t(waits ?? `engineViews.modes.${view.mode}.hint`))}
      onSelect={() => {
        pick(view.mode)
        close()
      }}
    />
  )
}

export type EngineViewsMenuProps = {
  groups: readonly ViewGroup[]
  current: string
  setting: SettingReading
  /** Closes the whole menu, submenu with it. */
  close: () => void
}

/** The rows of the main menu: each family of views a submenu, one open at a time. */
export function EngineViewsMenu({ groups, current, setting, close }: EngineViewsMenuProps) {
  const { t } = useTranslation()
  const submenus = useSubmenus()

  return groups.map(({ group, views }) =>
    // A family of one is a row of its own: the final image, `beauty`, is how one leaves.
    views.length === 1 && views[0] ? (
      // Any other row the pointer comes onto closes the submenu open, as in a native menu.
      <div key={group} className="flex flex-col" onPointerEnter={() => submenus.hover(null, null)}>
        <ViewRow view={views[0]} current={current} setting={setting} close={close} />
      </div>
    ) : (
      <SubmenuRow
        key={group}
        id={group}
        label={t(`engineViews.groups.${group}`)}
        submenus={submenus}
      >
        {views.map(view => (
          <ViewRow key={view.mode} view={view} current={current} setting={setting} close={close} />
        ))}
      </SubmenuRow>
    ),
  )
}

/**
 * The engine's own debug views — which the studio has no equivalent of — at the foot of the tool
 * column, behind its own rule: every view of `schema.diagnostics`, by family, through
 * `engine.debug { view }`. Lit while one is drawn.
 */
export function ViewportEngineViews() {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const current = useEditorStore(state => state.diagnosticView ?? 'beauty')
  const groups = useMemo(() => groupsOf(schema?.diagnostics ?? []), [schema])
  const viewing = current !== 'beauty'
  const project = useProjectStore(state => state.project)
  const settings = useLevelStore(state => state.level?.settings)
  // No preset of the engine writes the settings these wait on: the project's and level's are all.
  const setting = useMemo<SettingReading>(() => {
    const values = mergedSettings(project, settings ? { settings } : null).values ?? {}
    return name => values[name] ?? (schema ? settingField(schema, name)?.default : undefined)
  }, [project, settings, schema])

  return (
    <>
      <Separator orientation="horizontal" />
      <MenuButton
        icon={mdiLayersSearchOutline}
        label={t('engineViews.title')}
        description={t('engineViews.hint')}
        tooltip={tipFor('vertical')}
        active={viewing}
        accented={viewing}
        acts
        disabled={groups.length === 0}
        rowCount={groups.length}
        opensOnClick
        rows={close => (
          <EngineViewsMenu groups={groups} current={current} setting={setting} close={close} />
        )}
      />
    </>
  )
}
