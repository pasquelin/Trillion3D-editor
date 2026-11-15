import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { SearchField } from '@/components/SearchField'
import { Toggle } from '@/components/Toggle'
import { WindowNote } from '@/components/WindowNote'
import { WINDOW_CAPTION, WINDOW_HELP, WINDOW_ROW } from '@/components/windowStyles'
import { act } from '@/core/actions/registry'
import type { EngineModule } from '@/engine/engineSchema'
import { useProjectModules } from '@/engine/openProjectModules'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'
import { askConfirm } from '@/features/shell/dialogStore'
import { cn } from '@/helpers/cn'
import { formatList } from '@/helpers/format'
import { HINT_BOTTOM, HINT_LEFT } from '@/helpers/tooltip'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { i18n } from '@/i18n/i18n'
import { matchesWords, searchWords } from '@shared/text'
import { moduleNameOf } from './moduleOff'
import { moduleSwitch } from './moduleSwitch'
import { unsavedModuleTabs } from './moduleTabs'
import { projectContents, usedFor } from './moduleUsage'

const SIZE: WindowSize = { width: 640, height: 560, minWidth: 420, minHeight: 320 }

/**
 * A module's sentence in the reader's words, else the engine's own: a module the engine adds
 * tomorrow is listed with no word of the editor's.
 */
const summaryOf = (t: TFunction, { name, summary }: EngineModule): string =>
  t(`modules.summaries.${name}`, { defaultValue: summary })

/** Modules by their names in the reader's words, as one list. */
const namesOf = (t: TFunction, names: readonly string[]): string =>
  formatList(
    names.map(name => moduleNameOf(t, name)),
    i18n.language,
    'conjunction',
  )

/**
 * Switching module `name` off, asked first: the modules on that need it, which go with it, then
 * what the project holds of them, which stays saved, and the tabs of theirs holding unsaved work,
 * saved before they close. False when the person kept them on.
 */
async function offConfirmed(
  t: TFunction,
  modules: readonly EngineModule[],
  project: ProjectModules,
  name: string,
): Promise<boolean> {
  const { words, dependents } = moduleSwitch(modules, project, name, false)
  const module = moduleNameOf(t, name)
  if (dependents.length > 0) {
    const along = await askConfirm(
      t('modules.dependents.title', { name: module }),
      t('modules.dependents.message', { names: namesOf(t, dependents) }),
      t('modules.dependents.confirm'),
    )
    if (!along) return false
  }
  const names = Object.keys(words)
  const used = usedFor(names, await projectContents())
  const unsaved = unsavedModuleTabs(names)
  if (used.length === 0 && unsaved.length === 0) return true
  const lines = used.map(({ name: one, uses }) =>
    t('modules.used.line', {
      name: moduleNameOf(t, one),
      uses: formatList(
        uses.map(({ use, count }) => t(`modules.uses.${use}`, { count })),
        i18n.language,
        'conjunction',
      ),
    }),
  )
  if (unsaved.length > 0)
    lines.push(
      t('modules.used.unsaved', {
        count: unsaved.length,
        names: formatList(unsaved, i18n.language, 'conjunction'),
      }),
    )
  return askConfirm(
    t('modules.used.title', { name: module }),
    t('modules.used.message', { uses: lines.join(' ') }),
    t('modules.used.confirm'),
  )
}

/**
 * Edit › Modules: the engine's whole features, each switched on or off for the whole project, as
 * the engine lists them (`schema.modules`) — its name, its sentence, what it requires and what
 * requires it. The switch runs `modules.set`, as an agent's call does.
 */
export function ModulesWindow({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const schema = useEngineSchema()
  const project = useProjectModules()
  const [search, setSearch] = useState('')
  const modules = schema?.modules ?? []
  const words = searchWords(search)
  const shown =
    words.length === 0
      ? modules
      : modules.filter(module =>
          matchesWords(`${moduleNameOf(t, module.name)} ${summaryOf(t, module)}`, words),
        )

  const flip = async (name: string, enabled: boolean) => {
    if (!enabled && !(await offConfirmed(t, modules, project, name))) return
    // Off once asked: the modules that need it, what the project holds of it and the tabs of its
    // that hold unsaved work, saved as they close, were said.
    const asked = enabled ? {} : { withDependents: true, acknowledgeUse: true, saveFirst: true }
    act('modules.set', { name, enabled, ...asked })
  }

  return (
    <ModalWindow title={t('modules.title')} size={SIZE} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className={WINDOW_HELP}>{t('modules.intro')}</p>
        <p className={WINDOW_HELP}>{t('modules.keeps')}</p>
        <SearchField
          label={t('modules.search')}
          value={search}
          onChange={setSearch}
          scId="modules.search"
          hint={HINT_BOTTOM(t('modules.searchHint'))}
        />
        {shown.length === 0 && schema && <WindowNote>{t('modules.none')}</WindowNote>}
        <ul>
          {shown.map(module => {
            const name = moduleNameOf(t, module.name)
            const requiredBy = modules
              .filter(one => one.requires.includes(module.name))
              .map(one => one.name)
            return (
              <li key={module.name} className={cn(WINDOW_ROW, 'items-start')}>
                <div className="min-w-0 flex-1">
                  <p className="text-body font-semibold">{name}</p>
                  <p className={WINDOW_HELP}>{summaryOf(t, module)}</p>
                  {module.requires.length > 0 && (
                    <p className={WINDOW_CAPTION}>
                      {t('modules.requires', { names: namesOf(t, module.requires) })}
                    </p>
                  )}
                  {requiredBy.length > 0 && (
                    <p className={WINDOW_CAPTION}>
                      {t('modules.requiredBy', { names: namesOf(t, requiredBy) })}
                    </p>
                  )}
                </div>
                <Toggle
                  aria-label={name}
                  data-sc={`modules.${module.name}`}
                  checked={moduleOn(project, module.name)}
                  onChange={event => void flip(module.name, event.target.checked)}
                  {...HINT_LEFT(t('modules.switchHint'))}
                />
              </li>
            )
          })}
        </ul>
      </div>
    </ModalWindow>
  )
}
