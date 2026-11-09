import {
  mdiAxisZRotateCounterclockwise,
  mdiBlurRadial,
  mdiGradientHorizontal,
  mdiReflectHorizontal,
  mdiRhombusOutline,
  mdiSwapHorizontal,
  mdiTune,
  mdiVectorDifferenceAb,
  mdiVectorIntersection,
  mdiVectorRectangle,
  mdiVectorUnion,
} from '@mdi/js'
import type { TFunction } from 'i18next'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import type { CommandId } from '@shared/domain/command'
import { FLYOUT_FORM, PANE_TOOLBAR_ASIDE } from '@/components/styles'
import { readingOf } from '@/components/Readout'
import { Separator } from '@/components/Separator'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { besideColumn } from '@/components/Toolbar/paneColumn'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { runCommand } from '@/features/shell/commandRunner'
import { selectsWith } from '@/engines/canvas/canvasTool'
import type { GradientKind } from '@/engines/canvas/gradient'
import type { SelectionMode } from '@/engines/canvas/selectionOps'
import { cn } from '@/helpers/cn'
import { joinReadings } from '@/helpers/format'
import { tipFor } from '@/helpers/tooltip'
import { widestOf } from '@/helpers/widest'
import { useCommandKey } from '@/hooks/useShortcutLabel'
import {
  cropFrameOf,
  DEFAULT_TOOL,
  filteringOf,
  toolOf,
  useCanvasViews,
} from '@/stores/canvasViews'
import type { ToolOptionsPatch } from '../actions'
import { CROP_TOOLS, engineToolOf, FILTER_TOOLS } from '../imageTools'
import { optionsOf, setToolOptions, useOptionValues, valueOf, type NumberRow } from '../toolOptions'
import { ToolOptionRows } from './ToolOptionRows'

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

/**
 * The quick selection's two: a stroke adds or takes away — a new selection starts from a
 * deselection, the brush building one stroke after another.
 */
const QUICK_MODE_ITEMS: readonly (ToolbarItem & { id: SelectionMode })[] = [
  {
    id: 'add',
    labelKey: 'imageTools.selectionAdd',
    descriptionKey: 'imageTools.quickAddHint',
    icon: mdiVectorUnion,
  },
  {
    id: 'subtract',
    labelKey: 'imageTools.selectionSubtract',
    descriptionKey: 'imageTools.quickSubtractHint',
    icon: mdiVectorDifferenceAb,
  },
]

/** The five gradients the tool lays, as Photoshop's options bar offers them. */
const GRADIENT_ITEMS: readonly (ToolbarItem & { id: GradientKind })[] = [
  {
    id: 'linear',
    labelKey: 'imageTools.gradientLinear',
    descriptionKey: 'imageTools.gradientLinearHint',
    icon: mdiGradientHorizontal,
  },
  {
    id: 'radial',
    labelKey: 'imageTools.gradientRadial',
    descriptionKey: 'imageTools.gradientRadialHint',
    icon: mdiBlurRadial,
  },
  {
    id: 'angle',
    labelKey: 'imageTools.gradientAngle',
    descriptionKey: 'imageTools.gradientAngleHint',
    icon: mdiAxisZRotateCounterclockwise,
  },
  {
    id: 'reflected',
    labelKey: 'imageTools.gradientReflected',
    descriptionKey: 'imageTools.gradientReflectedHint',
    icon: mdiReflectHorizontal,
  },
  {
    id: 'diamond',
    labelKey: 'imageTools.gradientDiamond',
    descriptionKey: 'imageTools.gradientDiamondHint',
    icon: mdiRhombusOutline,
  },
]

const gradientKindOf = (id: string): GradientKind | undefined =>
  GRADIENT_ITEMS.find(item => item.id === id)?.id

/** The gradient run the other way: a switch of the bar, lit while it is on. */
const REVERSE_ITEM: ToolbarItem = {
  id: 'reverse',
  labelKey: 'imageTools.reverse',
  descriptionKey: 'imageTools.reverseHint',
  icon: mdiSwapHorizontal,
  separatorBefore: true,
}

/** No settings to read: the tool has none, or a filter is being set. */
const NO_ROWS: readonly NumberRow[] = []

/** No answer to give: none while neither a crop frame is drawn nor a filter being set. */
const NO_ANSWERS: readonly (ToolbarItem & { command: CommandId })[] = []

/** A row's value as the shared fields read a number: pixels and counts in words, else decimals. */
const readRow = (row: NumberRow, value: number, t: TFunction, language: string): string =>
  row.valueKey ? t(row.valueKey, { value }) : readingOf(value, language)

type ImageToolOptionsProps = {
  path: string
  /** What the rulers take from the top and the left, so the bar starts past them. */
  inset: number
  /** How wide the tool column is drawn, once measured: wrapped into two, the bar starts past it. */
  column?: number
}

/**
 * The armed tool's options, in a bar beside the tool column as the viewport's snap bar sits beside
 * its own: how a selection meets the last one, the gradient's kind and direction, then — behind a
 * rule — the menu of the settings the tool reads while working (`optionsOf`: the brush's, a ring's
 * points, the blur and sharpen brushes' strength, the magic wand's tolerance); and Apply and Cancel
 * while a crop frame is drawn — or, alone, while a filter is being set, whatever the tool: the
 * canvas only pans then. How a selection tool takes pixels is set in Details (`SelectionSection`).
 * A setting the tool ignores is not greyed, it is gone — and with none, so is the bar. The colours
 * are the column's (`ImageColors`). Each change is the action an agent calls.
 */
export function ImageToolOptions({ path, inset, column }: ImageToolOptionsProps) {
  const { t, i18n } = useTranslation()
  // What the bar draws from the hand, and nothing more: a colour dragged, a slider of Details or
  // of the menu change the hand too, and the bar has nothing new to draw for them.
  const { armed, selectionMode, gradient, reverse } = useCanvasViews(
    useShallow(state => {
      const held = toolOf(state, path)
      return {
        armed: held.armed,
        selectionMode: held.selectionMode,
        gradient: held.gradient,
        reverse: held.reverse,
      }
    }),
  )
  const framed = useCanvasViews(state => cropFrameOf(state, path) !== null)
  const filtering = useCanvasViews(state => filteringOf(state, path) !== null)
  const keyOf = useCommandKey()
  const { tool, shape } = engineToolOf(armed)
  // A filter being set leaves the canvas to the hand: none of the tool's settings then.
  const bar = useMemo(
    () => (filtering ? null : optionsOf(tool, shape).bar),
    [filtering, tool, shape],
  )
  const rows = bar?.rows ?? NO_ROWS
  // The numbers the menu reads, raw: the bar draws again when one of them moves, never on a pan or
  // a zoom of the canvas, and the words are made only then.
  const values = useOptionValues(path, rows)
  const value = joinReadings(
    rows.map((row, at) => readRow(row, values[at] ?? valueOf(DEFAULT_TOOL, row), t, i18n.language)),
  )
  // The longest a row can read: its ends, and a step short of its top, which can carry more digits.
  const widest = useMemo(
    () =>
      joinReadings(
        rows.map(row =>
          widestOf(
            [row.min, row.max, row.max - row.step].map(one => readRow(row, one, t, i18n.language)),
          ),
        ),
      ),
    [rows, t, i18n.language],
  )
  const answers = filtering ? FILTER_TOOLS : tool === 'crop' && framed ? CROP_TOOLS : NO_ANSWERS
  // Held across renders, as the items are: `Toolbar` works out what it shows once per list.
  const gradientTools = useMemo(
    () => [...GRADIENT_ITEMS, { ...REVERSE_ITEM, pressed: reverse }],
    [reverse],
  )
  const answerTools = useMemo(
    () => answers.map(entry => ({ ...entry, shortcut: keyOf(entry.command) })),
    [answers, keyOf],
  )
  const quick = !filtering && tool === 'quickSelect'
  const set = (patch: ToolOptionsPatch) => setToolOptions(path, patch)
  /** The tool's own buttons, and the one lit among them. */
  function modesOf(): { tools: readonly ToolbarItem[]; lit?: string } {
    // A filter being set leaves the bar its Apply and Cancel, whatever the tool.
    if (filtering) return { tools: answerTools }
    // The quick selection adds unless it subtracts: what the bar lights is what a stroke does.
    if (quick)
      return { tools: QUICK_MODE_ITEMS, lit: selectionMode === 'subtract' ? 'subtract' : 'add' }
    if (selectsWith(tool)) return { tools: SELECTION_MODE_ITEMS, lit: selectionMode }
    // The gradient runs one way or the other, beside the kind it is laid in.
    if (tool === 'gradient') return { tools: gradientTools, lit: gradient }
    return { tools: answerTools }
  }
  const { tools, lit } = modesOf()
  // Apply and Cancel are their commands' menu rows, as their keys are.
  const press = (id: string): void => {
    const answer = answers.find(entry => entry.id === id)
    const kind = gradientKindOf(id)
    if (answer) runCommand(answer.command)
    // The quick selection adds under every mode but subtract: its Add gives the marquees back
    // the new selection they draw by default, rather than leaving them adding.
    else if (quick && id === 'add') set({ selectionMode: 'replace' })
    else if (isSelectionMode(id)) set({ selectionMode: id })
    else if (id === REVERSE_ITEM.id) set({ reverse: !reverse })
    else if (kind) set({ gradient: kind })
  }

  if (tools.length === 0 && !bar) return null

  return (
    <Toolbar
      orientation="horizontal"
      label={t('imageTools.options')}
      className={PANE_TOOLBAR_ASIDE}
      // The ruler's margin is the left one in every language, as the column's (`ImageStage`).
      style={{ ...besideColumn(column, inset), marginTop: inset, marginLeft: inset }}
      tools={tools}
      activeTool={lit}
      onTool={press}
      extras={
        bar && (
          <>
            {/* Behind a rule, as the snap bar parts its groups: what the tool does, then how. */}
            {tools.length > 0 && <Separator />}
            <ToggleMenu
              icon={mdiTune}
              scId="image.toolSettings"
              label={t('imageTools.toolSettings')}
              description={t(bar.hintKey)}
              tooltip={tipFor('horizontal')}
              value={value}
              widest={widest}
              valueName={t('imageTools.toolSettings')}
              rowCount={bar.rows.length}
              fields
              rows={() => (
                <div className={cn(FLYOUT_FORM, 'w-80')}>
                  <ToolOptionRows path={path} rows={bar.rows} />
                </div>
              )}
            />
          </>
        )
      }
    />
  )
}
