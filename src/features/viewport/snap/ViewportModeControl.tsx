import { mdiSelectionDrag, mdiSprout, mdiTerrain } from '@mdi/js'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { MenuHeading } from '@/components/MenuHeading'
import { MenuRow } from '@/components/MenuRow'
import { Separator } from '@/components/Separator'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { shownSection } from '@/components/Toolbar/toolSections'
import { act } from '@/core/actions/registry'
import { HINT_RIGHT, tipFor } from '@/helpers/tooltip'
import { EDITOR_MODES, useEditorStore, type EditorMode } from '@/stores/editor'
import { useToolSections } from '@/stores/toolSections'
import { widestOf } from '@/helpers/widest'
import { MODE_SECTIONS } from '../modeSections'

const MODE_ICONS: Record<EditorMode, string> = {
  select: mdiSelectionDrag,
  landscape: mdiTerrain,
  foliage: mdiSprout,
}

/**
 * The editor mode dropdown (`editor.setMode`), which the studio has no equivalent of. Laid in the
 * snap bar's own vocabulary — a value that opens its menu, like the camera speed — and first: it
 * decides what every tool of the column does.
 *
 * One level. A mode whose column comes in sections (`MODE_SECTIONS`) is a heading over one row per
 * section, each entering the mode on it, then a rule; the value then names the mode and the
 * section. Any other mode is one row.
 */
export function ViewportModeControl() {
  const { t } = useTranslation()
  const mode = useEditorStore(state => state.mode)
  const sections = MODE_SECTIONS[mode]
  const current = useToolSections(
    state => sections && shownSection(sections, state.shown[sections.remember]),
  )
  const named = sections?.list.find(section => section.id === current)
  // A mode in sections reads with its section, both named: « Paysage · Gérer ».
  const reading = (one: EditorMode, labelKey: string): string =>
    t('viewport.modeSection', { mode: t(`viewport.editorModes.${one}`), section: t(labelKey) })
  // Every reading the value may take: each plain mode's name, each section's.
  const readings = EDITOR_MODES.flatMap(one => {
    const list = MODE_SECTIONS[one]?.list
    return list
      ? list.map(section => reading(one, section.labelKey))
      : [t(`viewport.editorModes.${one}`)]
  })

  return (
    <ToggleMenu
      icon={MODE_ICONS[mode]}
      scId="snapBar.mode"
      label={t('viewport.modeName')}
      description={t('viewport.mode')}
      tooltip={tipFor('horizontal')}
      value={named ? reading(mode, named.labelKey) : t(`viewport.editorModes.${mode}`)}
      widest={widestOf(readings)}
      valueName={t('viewport.modeName')}
      rowCount={readings.length}
      rows={close => (
        <div role="menu" aria-label={t('viewport.modeName')} className="flex flex-col">
          {EDITOR_MODES.map((one, at) => {
            const list = MODE_SECTIONS[one]?.list
            if (!list)
              return (
                <MenuRow
                  key={one}
                  label={t(`viewport.editorModes.${one}`)}
                  icon={MODE_ICONS[one]}
                  checked={one === mode}
                  tick="one-of"
                  tip={HINT_RIGHT(t(`viewport.editorModeHints.${one}`))}
                  onSelect={() => {
                    act('editor.setMode', { mode: one }, 'ui')
                    close()
                  }}
                />
              )
            return (
              <Fragment key={one}>
                <MenuHeading label={t(`viewport.editorModes.${one}`)} />
                {list.map(section => (
                  <MenuRow
                    key={section.id}
                    label={t(section.labelKey)}
                    icon={section.icon}
                    checked={one === mode && section.id === current}
                    tick="one-of"
                    tip={HINT_RIGHT(t(section.descriptionKey))}
                    onSelect={() => {
                      act('editor.setMode', { mode: one, section: section.id }, 'ui')
                      close()
                    }}
                  />
                ))}
                {at < EDITOR_MODES.length - 1 && (
                  <Separator orientation="horizontal" className="self-center" />
                )}
              </Fragment>
            )
          })}
        </div>
      )}
    />
  )
}
