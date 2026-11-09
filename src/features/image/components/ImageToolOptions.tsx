import {
  mdiAutoFix,
  mdiTune,
  mdiVectorDifferenceAb,
  mdiVectorIntersection,
  mdiVectorRectangle,
  mdiVectorUnion,
} from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { PANE_TOOLBAR_ASIDE } from '@/components/styles'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { act } from '@/core/actions/registry'
import { runCommand } from '@/features/shell/commandRunner'
import { BRUSH_SETTINGS_BY_TOOL, BRUSH_SIZE, type BrushSetting } from '@/engines/canvas/brush'
import { selectsWith } from '@/engines/canvas/canvasTool'
import { isRetouch } from '@/engines/canvas/retouch'
import type { SelectionMode } from '@/engines/canvas/selectionOps'
import { MAX_SIDES, MIN_SIDES, takesSides } from '@/engines/canvas/shapeGeometry'
import { MAX_TOLERANCE } from '@/engines/canvas/wand'
import { formatPercent } from '@/helpers/format'
import { HINT_LEFT, tipFor } from '@/helpers/tooltip'
import { widestOf } from '@/helpers/widest'
import { useCommandKey } from '@/hooks/useShortcutLabel'
import { cropFrameOf, filteringOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { CROP_TOOLS, engineToolOf, FILTER_TOOLS } from '../imageTools'

/**
 * The brush settings the options bar offers, as a table — ADS's `BRUSH_FIELDS`, each with the
 * sentence its row explains itself by. The colour is not one: it is the column's pair.
 */
const BRUSH_FIELDS: readonly {
  of: BrushSetting
  labelKey: string
  hintKey: string
  min: number
  max: number
  step: number
}[] = [
  {
    of: 'size',
    labelKey: 'imageTools.size',
    hintKey: 'imageTools.sizeHint',
    min: BRUSH_SIZE.min,
    max: BRUSH_SIZE.max,
    step: 1,
  },
  // Twenty steps across the track: finer than that is a slider nobody can land on.
  {
    of: 'hardness',
    labelKey: 'imageTools.hardness',
    hintKey: 'imageTools.hardnessHint',
    min: 0,
    max: 1,
    step: 0.05,
  },
  {
    of: 'opacity',
    labelKey: 'imageTools.opacity',
    hintKey: 'imageTools.opacityHint',
    min: 0,
    max: 1,
    step: 0.05,
  },
]

/** How a new selection meets the one already drawn — the four buttons of the selection tools. */
const SELECTION_MODE_ITEMS: readonly (ToolbarItem & { id: SelectionMode })[] = [
  {
    id: 'replace',
    labelKey: 'imageTools.selectionReplace',
    descriptionKey: 'imageTools.selectionReplaceHint',
    icon: mdiVectorRectangle,
  },
  {
    id: 'add',
    labelKey: 'imageTools.selectionAdd',
    descriptionKey: 'imageTools.selectionAddHint',
    icon: mdiVectorUnion,
  },
  {
    id: 'subtract',
    labelKey: 'imageTools.selectionSubtract',
    descriptionKey: 'imageTools.selectionSubtractHint',
    icon: mdiVectorDifferenceAb,
  },
  {
    id: 'intersect',
    labelKey: 'imageTools.selectionIntersect',
    descriptionKey: 'imageTools.selectionIntersectHint',
    icon: mdiVectorIntersection,
  },
]

const isSelectionMode = (id: string): id is SelectionMode =>
  SELECTION_MODE_ITEMS.some(item => item.id === id)

type ImageToolOptionsProps = {
  path: string
  /** What the rulers take from the top and the left, so the bar starts past them. */
  inset: number
}

/**
 * The armed tool's options, in a bar beside the tool column as the viewport's snap bar sits beside
 * its own: how a selection meets the last one, the brush settings the armed tool reads
 * (`BRUSH_SETTINGS_BY_TOOL`, which the engine reads too), a ring's points, the blur and sharpen
 * brushes' strength, the magic wand's tolerance and contiguity, and Apply and Cancel while a crop
 * frame is drawn — or, alone, while a filter is being set, whatever the tool: the canvas only pans
 * then. A setting the tool ignores is not greyed, it is gone — and with none, so is the bar. The
 * colours are the column's (`ImageColors`). Each change is the action an agent calls.
 */
export function ImageToolOptions({ path, inset }: ImageToolOptionsProps) {
  const { t, i18n } = useTranslation()
  const { armed, brush, selectionMode, sides, tolerance, contiguous, strength } = useCanvasViews(
    state => toolOf(state, path),
  )
  const framed = useCanvasViews(state => cropFrameOf(state, path) !== null)
  const filtering = useCanvasViews(state => filteringOf(state, path) !== null)
  const keyOf = useCommandKey()
  const { tool, shape } = engineToolOf(armed)
  const reads = BRUSH_SETTINGS_BY_TOOL[tool]
  const fields = BRUSH_FIELDS.filter(field => reads.includes(field.of))
  // A polygon's corners and a star's points are set before it is drawn, beside its stroke.
  const ringed = shape !== null && takesSides(shape)
  // The blur and the sharpen work as hard as their strength, beside the disc they share.
  const retouching = isRetouch(tool)
  const rowCount = filtering ? 0 : fields.length + (ringed ? 1 : 0) + (retouching ? 1 : 0)
  const set = (patch: Record<string, number | string | boolean>) =>
    act('image.setTool', { path, ...patch }, 'ui')
  const size = (value: number) => t('imageTools.sizeValue', { value })
  const reading = (field: BrushSetting, value: number) =>
    field === 'size' ? size(value) : formatPercent(value, i18n.language)
  const selecting = !filtering && selectsWith(tool)
  const wandReading = (value: number, touching: boolean) =>
    [
      t('imageTools.toleranceValue', { value }),
      t(touching ? 'imageTools.contiguousValue' : 'imageTools.everywhereValue'),
    ].join(' · ')
  const answers = filtering ? FILTER_TOOLS : tool === 'crop' && framed ? CROP_TOOLS : []
  const tools = selecting
    ? [...SELECTION_MODE_ITEMS]
    : answers.map(entry => ({ ...entry, shortcut: keyOf(entry.command) }))
  // Apply and Cancel are their commands' menu rows, as their keys are.
  const press = (id: string): void => {
    const answer = answers.find(entry => entry.id === id)
    if (answer) runCommand(answer.command)
    else if (isSelectionMode(id)) set({ selectionMode: id })
  }

  if (tools.length === 0 && rowCount === 0) return null

  return (
    <Toolbar
      orientation="horizontal"
      label={t('imageTools.options')}
      className={PANE_TOOLBAR_ASIDE}
      style={{ marginTop: inset, marginLeft: inset }}
      tools={tools}
      activeTool={selecting ? selectionMode : undefined}
      onTool={press}
      extras={
        <>
          {rowCount > 0 && (
            <ToggleMenu
              icon={mdiTune}
              scId="image.brush"
              label={t('imageTools.brushSettings')}
              description={t('imageTools.brushSettingsHint')}
              tooltip={tipFor('horizontal')}
              value={[
                ...fields.map(field => reading(field.of, brush[field.of])),
                ...(ringed ? [t('imageTools.sidesValue', { value: sides })] : []),
                ...(retouching ? [formatPercent(strength, i18n.language)] : []),
              ].join(' · ')}
              widest={[
                ...fields.map(field => reading(field.of, field.max)),
                ...(ringed ? [t('imageTools.sidesValue', { value: MAX_SIDES })] : []),
                ...(retouching ? [formatPercent(1, i18n.language)] : []),
              ].join(' · ')}
              valueName={t('imageTools.brushSettings')}
              rowCount={rowCount}
              fields
              rows={() => (
                <div className="flex w-80 flex-col gap-2 p-1 pr-2">
                  {fields.map(field => (
                    <SliderField
                      key={field.of}
                      label={t(field.labelKey)}
                      scId={`image.${field.of}`}
                      hint={HINT_LEFT(t(field.hintKey))}
                      value={brush[field.of]}
                      min={field.min}
                      max={field.max}
                      step={field.step}
                      onChange={value => set({ [field.of]: value })}
                    />
                  ))}
                  {ringed && (
                    <SliderField
                      label={t('imageTools.sides')}
                      scId="image.sides"
                      hint={HINT_LEFT(t('imageTools.sidesHint'))}
                      value={sides}
                      min={MIN_SIDES}
                      max={MAX_SIDES}
                      step={1}
                      onChange={value => set({ sides: value })}
                    />
                  )}
                  {retouching && (
                    <SliderField
                      label={t('imageTools.strength')}
                      scId="image.strength"
                      hint={HINT_LEFT(t('imageTools.strengthHint'))}
                      value={strength}
                      min={0}
                      max={1}
                      step={0.05}
                      onChange={value => set({ strength: value })}
                    />
                  )}
                </div>
              )}
            />
          )}
          {tool === 'wand' && !filtering && (
            <ToggleMenu
              icon={mdiAutoFix}
              scId="image.wand"
              label={t('imageTools.wandSettings')}
              description={t('imageTools.wandSettingsHint')}
              tooltip={tipFor('horizontal')}
              value={wandReading(tolerance, contiguous)}
              widest={widestOf([true, false].map(one => wandReading(MAX_TOLERANCE, one)))}
              valueName={t('imageTools.wandSettings')}
              rowCount={2}
              fields
              rows={() => (
                <div className="flex w-80 flex-col gap-2 p-1 pr-2">
                  <SliderField
                    label={t('imageTools.tolerance')}
                    scId="image.tolerance"
                    hint={HINT_LEFT(t('imageTools.toleranceHint'))}
                    value={tolerance}
                    min={0}
                    max={MAX_TOLERANCE}
                    step={1}
                    onChange={value => set({ tolerance: value })}
                  />
                  <ToggleField
                    label={t('imageTools.contiguous')}
                    scId="image.contiguous"
                    hint={HINT_LEFT(t('imageTools.contiguousHint'))}
                    value={contiguous}
                    onChange={value => set({ contiguous: value })}
                  />
                </div>
              )}
            />
          )}
        </>
      }
    />
  )
}
