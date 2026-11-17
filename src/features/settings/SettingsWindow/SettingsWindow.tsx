import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { greyed } from '@/components/fieldDisabled'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { WindowChip } from '@/components/WindowChip'
import { WindowNav } from '@/components/WindowNav/WindowNav'
import { WindowNote } from '@/components/WindowNote'
import { WindowSearch } from '@/components/WindowSearch'
import { WINDOW_CAPTION } from '@/components/windowStyles'
import { useProjectModules } from '@/engine/openProjectModules'
import { ModuleOffNote } from '@/features/modules/ModuleOffNote'
import { askConfirm } from '@/features/shell/dialogStore'
import { CLICKABLE } from '@/helpers/appRegion'
import { cn } from '@/helpers/cn'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useLatest } from '@/hooks/useLatest'
import { useProjectStore } from '@/stores/project'
import { isSettingsDraftDirty, useSettingsDraft } from '@/stores/settingsDraft'
import { GateProvider } from '../gates/GateProvider'
import { descriptorsIn } from '../registry'
import { indexFields, matchSettings, shownHits } from '../search'
import {
  DEFAULT_SETTINGS_SECTION,
  findSection,
  sectionModuleOff,
  shownSections,
  type SettingsSectionId,
} from '../sections'
import { useSceneRefusal } from '@/features/sequenceEditor/workingScene'
import { Scope } from '../scope'
import { SettingActions } from '../Setting/SettingActions'
import { SettingList } from '../Setting/SettingList'
import { SettingsWindowDraftBar } from './SettingsWindowDraftBar'
import { SettingsWindowNavigationEntry } from './SettingsWindowNavigationEntry'
import { SettingsWindowSearchResults } from './SettingsWindowSearchResults'

/** AI Desktop Studio's `openSettingsWindow`. */
const SIZE: WindowSize = { width: 760, height: 540, minWidth: 560, minHeight: 420 }

type Props = {
  section?: SettingsSectionId
  /** Bumped each time the window is asked for: asked again while open, it moves to `section`. */
  asked: number
  onClose: () => void
}

/**
 * The settings window — AI Desktop Studio's: sections on the left, the selected one on the
 * right, a search over every page pinned above them, and nothing written until Apply or OK: an
 * editing buffer holds the changes, and Cancel drops them. Writing on the spot left no way back
 * from a settings session — the per-row ↺ restores the FACTORY value, not the one held before the
 * window opened.
 *
 * The editor's pages sit in it beside ADS's: the project, the engine (its quality, its rendering
 * families, its world, its physics, its debug views) and its compiler. The engine's are written at
 * the whole project or, over it, at the open level, chosen in the title bar as ADS's usage window
 * chooses its period.
 */
export function SettingsWindow({ section, asked, onClose }: Props) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<SettingsSectionId>(section ?? DEFAULT_SETTINGS_SECTION)
  const [query, setQuery] = useState('')
  const [chosenScope, setScope] = useState<Scope>('project')
  const levelRefused = useSceneRefusal(t('common.needs.openScene'))
  const hasProject = useProjectStore(state => state.project !== null)
  const schema = useEngineSchema()
  // Asked for while already open: the window moves instead of reopening, which would throw away
  // a half-typed value. The search is dropped with it — results shown over a section the person
  // was just sent to would hide the very thing they were sent to see.
  const [seen, setSeen] = useState(asked)
  if (asked !== seen) {
    setSeen(asked)
    setQuery('')
    if (section) setSelected(section)
  }

  // A level closed under the window takes its scope with it, and so does a Level Sequence's stage
  // coming in front, which holds the level's writes.
  const scope = levelRefused === null ? chosenScope : 'project'

  // Searched over the translated title and description, so `t` has to be a dependency: the
  // same query finds different settings once the language changes. Folded when a search starts,
  // not when the window opens: some 1 800 fields, the bulk of what opening it cost.
  const searching = query.trim() !== ''
  const fields = useMemo(() => (searching ? indexFields(schema, t) : []), [searching, schema, t])
  const modules = useProjectModules()
  const found = useMemo(
    () =>
      shownHits(
        matchSettings(query, t, hasProject ? fields : [], schema?.quality.groups ?? []),
        hasProject,
        modules,
        schema,
      ),
    [query, t, fields, hasProject, schema, modules],
  )
  const sections = useMemo(() => shownSections(modules, schema), [modules, schema])

  const current = findSection(selected)
  // A page of a module switched off, asked for by name (a link, a section kept open): it says so.
  const off = current ? sectionModuleOff(current.id, modules, schema) : undefined
  const go = (id: SettingsSectionId) => {
    setQuery('')
    setSelected(id)
  }

  // One way out, one wait: the window's close and OK's both end here. `pending` holds the count
  // the window was asked at when a close was wanted (null: none); a close waits for a write to end
  // and, looking again after every wait, is dropped if the window was asked for since.
  const latest = useLatest(asked)
  const pending = useRef<number | null>(null)
  // Nothing is written until Apply, so closing on a pending buffer would throw the work away in
  // silence. Two answers, Cancel first and the default, as ADS asks it when its window closes.
  const close = async () => {
    const running = pending.current !== null
    pending.current = latest.current
    if (running) return
    try {
      // A write under way ends first: what it refuses is then asked about with the rest.
      await useSettingsDraft.getState().idle()
      if (pending.current !== latest.current) return
      if (isSettingsDraftDirty(useSettingsDraft.getState())) {
        const discard = await askConfirm(
          t('settings.discardTitle'),
          t('settings.discardBody'),
          t('settings.discard'),
          true,
        )
        if (pending.current !== latest.current || !discard) return
        useSettingsDraft.getState().cancel()
      }
      onClose()
    } finally {
      pending.current = null
    }
  }

  return (
    <GateProvider>
      <ModalWindow
        title={t('settings.title')}
        size={SIZE}
        onClose={() => void close()}
        navLabel={t('settings.sections')}
        footer={<SettingsWindowDraftBar onClose={close} />}
        headerActions={
          (searching || current?.scoped) &&
          hasProject && (
            // A dragged surface swallows clicks; every control inside has to switch back.
            <div
              style={CLICKABLE}
              role="group"
              aria-label={t('quality.scope')}
              className="ms-auto flex gap-0.5"
            >
              {Scope.options.map(id => {
                const refused = id === 'level' && levelRefused !== null
                const grey = greyed(refused)
                return (
                  <WindowChip
                    key={id}
                    label={t(`quality.scope_${id}`)}
                    hint={(refused ? levelRefused : null) ?? t(`quality.scope_${id}Hint`)}
                    selected={id === scope}
                    // Not `disabled`: a disabled button opens no tooltip.
                    {...grey}
                    className={cn(grey.className, refused && 'hover:bg-transparent')}
                    onClick={refused ? undefined : () => setScope(id)}
                  />
                )
              })}
            </div>
          )
        }
        nav={
          <>
            {/* Outside the scrolling part, deliberately — the component says why. */}
            <WindowSearch label={t('settings.search')} value={query} onChange={setQuery} />

            <WindowNav>
              {sections.map(entry => (
                <SettingsWindowNavigationEntry
                  key={entry.id}
                  section={entry}
                  depth={0}
                  selected={searching ? '' : selected}
                  onSelect={go}
                />
              ))}
            </WindowNav>
          </>
        }
      >
        {searching ? (
          <>
            <h2 className="mb-4 text-base font-semibold">{t('settings.results')}</h2>
            <SettingsWindowSearchResults found={found} scope={scope} onGo={go} />
          </>
        ) : (
          current && (
            <>
              <h2 className="mb-1 text-base font-semibold">{t(current.labelKey)}</h2>
              {current.descriptionKey && (
                <p className={cn(WINDOW_CAPTION, 'mb-4')}>{t(current.descriptionKey)}</p>
              )}
              {current.needsProject && !hasProject ? (
                <WindowNote>{t('common.noProject')}</WindowNote>
              ) : off !== undefined ? (
                <ModuleOffNote name={off} />
              ) : (
                <>
                  <SettingList descriptors={descriptorsIn(current.id)} />
                  <SettingActions section={current.id} />
                  {current.Content && <current.Content scope={scope} />}
                </>
              )}
            </>
          )
        )}
      </ModalWindow>
    </GateProvider>
  )
}
