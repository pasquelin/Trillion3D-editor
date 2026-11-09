import { mdiAutoFix, mdiTrashCanOutline } from '@mdi/js'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { BLEND_MODES } from '@shared/domain/canvasBlend'
import { colourOf } from '@shared/domain/color'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { fieldHandle } from '@/components/scHandle'
import { SliderField } from '@/components/SliderField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { EDIT_GESTURE } from '@/core/gesture'
import {
  holdsPixels,
  type Layer,
  type LayerStyle,
  type LayerStyleKind,
} from '@/engines/canvas/canvasState'
import {
  defaultStyle,
  GLOW_SOURCES,
  heldStyles,
  STROKE_POSITIONS,
  STYLE_FIELDS,
  STYLE_KINDS,
  styleRange,
  type StyleField,
  type StyleNumber,
} from '@/engines/canvas/layerStyles'
import { ChoiceRow, ColorRow } from '@/features/details/fields'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT, HINT_RIGHT, TIP_BOTTOM, TIP_LEFT } from '@/helpers/tooltip'
import { onPictureChange, refusalAt } from '../imageMenus'
import { pictureOperation, STYLE_OPERATIONS } from '../layerRules'
import { STYLE_WORDS, styleFieldWords } from './layerWords'

type StylesProps = { path: string; layer: Layer }

/** The step each number's slider takes. */
const STEPS: Record<StyleNumber, number> = {
  opacity: 0.01,
  angle: 1,
  distance: 1,
  spread: 0.01,
  size: 1,
}

/**
 * The armed layer's styles — Photoshop's « Styles de calque », in Details rather than a dialog:
 * the menu at the section's head adds one, each held one is a section of its own with its switch,
 * its settings and its bin, in Photoshop's list order. Every control is the `image.setLayerStyle`
 * or `image.removeLayerStyle` an agent calls; a slider dragged is one undo step. A layer with no
 * pixels of its own (a group, an adjustment) shows none of it.
 */
export function LayerStylesSection({ path, layer }: StylesProps) {
  const { t } = useTranslation()
  const missing = STYLE_KINDS.filter(kind => !layer.styles?.[kind])
  const [only] = missing
  // A style not held yet is refused for the layer alone, whichever it is; with all held, the
  // button says so rather than what one of them refuses.
  const refusal = useSyncExternalStore(onPictureChange, () =>
    only ? refusalAt(path, STYLE_OPERATIONS[only]) : null,
  )
  if (!holdsPixels(layer)) return null

  const add = (kind: LayerStyleKind) => {
    const { action, input } = pictureOperation(STYLE_OPERATIONS[kind])
    act(action, { path, layerId: layer.id, ...input }, 'ui')
  }
  const held = heldStyles(layer.styles)

  return (
    <PropertySection
      title={t('layerStyle.section')}
      scId="image.styles"
      actions={
        <MenuButton
          icon={mdiAutoFix}
          label={t('layerStyle.add')}
          description={
            refusal ?? t(missing.length > 0 ? 'layerStyle.addHint' : 'layerStyle.allTaken')
          }
          tooltip={TIP_BOTTOM}
          variant="header"
          acts
          disabled={refusal !== null || missing.length === 0}
          rowCount={missing.length}
          opensOnClick
          // The last style left needs no menu: the button adds it.
          onAct={only && missing.length === 1 ? () => add(only) : undefined}
          rows={close =>
            missing.map(kind => (
              <MenuRow
                key={kind}
                label={t(STYLE_WORDS[kind].label)}
                icon={STYLE_WORDS[kind].icon}
                tip={HINT_RIGHT(t(STYLE_WORDS[kind].hint))}
                onSelect={() => {
                  add(kind)
                  close()
                }}
              />
            ))
          }
        />
      }
    >
      {held.length === 0 && (
        <>
          <QuietNote>{t('layerStyle.empty')}</QuietNote>
          <QuietNote>{t('layerStyle.emptyHint')}</QuietNote>
        </>
      )}
      {held.map(([kind, style]) => (
        <StyleSection key={kind} path={path} layer={layer} kind={kind} style={style} />
      ))}
    </PropertySection>
  )
}

type StyleSectionProps = { path: string; layer: Layer; kind: LayerStyleKind; style: LayerStyle }

/** One style: its switch and bin in its title row, then the settings its kind reads. */
function StyleSection({ path, layer, kind, style }: StyleSectionProps) {
  const { t } = useTranslation()
  const on = { path, layerId: layer.id, style: kind }
  const set = (fields: Partial<Record<keyof LayerStyle, unknown>>) =>
    act('image.setLayerStyle', { ...on, ...fields }, 'ui')
  const neutral = defaultStyle(kind)
  const scId = `image.style.${kind}`

  const row = (field: StyleField) => {
    const words = styleFieldWords(kind, field)
    const label = t(words.label)
    const hint = t(words.hint)
    const handle = `${scId}.${field}`
    const choice = (value: string, options: readonly string[], prefix: string) => (
      <ChoiceRow<string>
        key={field}
        label={label}
        hint={hint}
        value={value}
        options={options}
        prefix={prefix}
        scId={handle}
        onChange={chosen => set({ [field]: chosen })}
      />
    )
    switch (field) {
      case 'color':
        return (
          <ColorRow
            key={field}
            label={label}
            hint={hint}
            value={colourOf(style.color)}
            scId={handle}
            onChange={color => set({ color })}
          />
        )
      case 'position':
        return choice(style.position, STROKE_POSITIONS, 'layerStyle.positions')
      case 'source':
        return choice(style.source, GLOW_SOURCES, 'layerStyle.sources')
      case 'blend':
        return choice(style.blend, BLEND_MODES, 'blend')
      default: {
        const range = styleRange(kind, field)
        return (
          <SliderField
            key={field}
            {...EDIT_GESTURE}
            label={label}
            hint={HINT_LEFT(hint)}
            value={style[field]}
            min={range.min}
            max={range.max}
            step={STEPS[field]}
            scId={handle}
            onChange={value => set({ [field]: value })}
            onReset={resetTo(style[field], neutral[field], value => set({ [field]: value }))}
          />
        )
      }
    }
  }

  return (
    <PropertySection
      title={t(STYLE_WORDS[kind].label)}
      description={t(STYLE_WORDS[kind].hint)}
      scId={scId}
      enable={{
        on: style.enabled,
        hint: t('layerStyle.onHint'),
        onChange: enabled => set({ enabled }),
      }}
      actions={
        <ToolButton
          icon={mdiTrashCanOutline}
          label={t('layerStyle.remove')}
          description={t('layerStyle.removeHint')}
          tooltip={TIP_LEFT}
          variant="header"
          data-sc={fieldHandle(`${scId}.remove`)}
          onClick={() => act('image.removeLayerStyle', on, 'ui')}
        />
      }
    >
      {STYLE_FIELDS[kind].map(row)}
    </PropertySection>
  )
}
