import { useTranslation } from 'react-i18next'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { DEFAULT_TOOL } from '@/stores/canvasViews'
import { setToolOptions, useOptionValues, valueOf, type OptionRow } from '../toolOptions'

/**
 * The rows of the picture's tool options, drawn from their table (`toolOptions.ts`): a slider for a
 * number, a switch for the rest, each explained by its own sentence and put back by its reset as a
 * Details row is. The options bar's menu and Details' Selection section both draw theirs here. Each
 * change is `image.setTool`, the action an agent calls.
 */
export function ToolOptionRows({ path, rows }: { path: string; rows: readonly OptionRow[] }) {
  const { t } = useTranslation()
  const values = useOptionValues(path, rows)

  return rows.map((row, at) => {
    const hint = HINT_LEFT(t(row.hintKey))
    const scId = `image.${row.of}`
    const held = values[at]
    if (row.kind === 'switch') {
      const fresh = valueOf(DEFAULT_TOOL, row)
      const value = typeof held === 'boolean' ? held : fresh
      return (
        <ToggleField
          key={row.of}
          label={t(row.labelKey)}
          scId={scId}
          hint={hint}
          value={value}
          onChange={next => setToolOptions(path, row.patch(next))}
          onReset={resetTo(value, fresh, back => setToolOptions(path, row.patch(back)))}
        />
      )
    }
    const fresh = valueOf(DEFAULT_TOOL, row)
    const value = typeof held === 'number' ? held : fresh
    return (
      <SliderField
        key={row.of}
        label={t(row.labelKey)}
        scId={scId}
        hint={hint}
        value={value}
        min={row.min}
        max={row.max}
        step={row.step}
        onChange={next => setToolOptions(path, row.patch(next))}
        onReset={resetTo(value, fresh, back => setToolOptions(path, row.patch(back)))}
      />
    )
  })
}
