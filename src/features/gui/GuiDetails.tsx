import { mdiLinkVariantOff, mdiPlus } from '@mdi/js'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EMBEDDED_FONTS } from '@shared/domain/font'
import {
  DEFAULT_GRID,
  DEFAULT_INPUT,
  DEFAULT_PLACEMENT,
  DEFAULT_PROGRESS,
  DEFAULT_SLIDER,
  DEFAULT_STACK,
  DEFAULT_STYLE,
  DEFAULT_TEXT,
  UiAlign,
  UiAnchor,
  UiCursor,
  UiFit,
  UiJustify,
  UiTextAlign,
  UiStackDirection,
  type UiBinding,
  type UiElement,
  type UiFill,
  type UiText,
} from '@shared/domain/ui'
import {
  UI_RESOLUTION_IDS,
  isUiResolutionPreset,
  uiResolutionOf,
} from '@shared/domain/uiResolution'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { PropertyLine } from '@/components/PropertyLine'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToolButton } from '@/components/ToolButton'
import { VectorField } from '@/components/VectorField'
import { rowState } from '@/components/fieldDisabled'
import { act } from '@/core/actions/registry'
import { ChoiceRow, ColorRow, NumberRow, TextRow, ToggleRow } from '@/components/rows'
import { needSentence } from '@/features/details/fieldNeeds'
import { PictureField } from '@/features/details/PictureField'
import { cn } from '@/helpers/cn'
import { HINT_LEFT, TIP_BOTTOM } from '@/helpers/tooltip'
import { elementById, parentOf } from '@/runtime/ui/uiTree'
import { guiOf, useGuis } from '@/stores/gui'
import { useLevelStore } from '@/stores/level'
import { gameModeOf } from '@/model/gameMode'
import { useOpenGameMode } from '@/stores/project'
import { guiBoxOf } from './guiBoxes'
import { GuiClickRows } from './GuiClickRows'
import {
  bindableOf,
  bindingWaitsOn,
  guiRowWaitsOn,
  hangsFreely,
  takesStackShare,
  type GuiRow,
} from './guiFieldRules'
import { EdgesRow, SizeRow, SizingRow } from './GuiFields'
import { EDIT_GESTURE } from '@/core/gesture'

type Patch = (fields: Record<string, unknown>) => void

/** The sentence of a row that waits, or nothing for a row that acts. */
type Waits = (row: GuiRow) => string | undefined

/** What a slider's reset is: nothing to do while the value already stands at its default. */
const resetTo = (value: number, fallback: number, change: (next: number) => void) =>
  value === fallback ? undefined : () => change(fallback)

/**
 * The Details panel while an interface is in front: what the selected element IS, each change a
 * `gui.updateElement` (one ⌘Z per field edited in a row). An option that waits on something the
 * person can set is greyed and says what (`guiFieldRules.ts`), one the element's kind never reads
 * is left out; two fields of the format no running code reads, `focusable` and a scroll's `axis`,
 * stay out of it and remain open to agents and to the file.
 * Nothing selected shows the interface itself: its resolution and whether the level shows it.
 *
 * ADS has no inspector for interfaces yet; this one is drawn from the format, in the Details
 * panel's own rows.
 */
export function GuiDetails({ documentId }: { documentId: string }) {
  const { t } = useTranslation()
  const element = useGuis(state => {
    const gui = guiOf(state, documentId)
    const id = gui.selectedIds.at(-1)
    return id ? elementById(gui.document.root, id) : null
  })
  const parent = useGuis(state => {
    const gui = guiOf(state, documentId)
    const id = gui.selectedIds.at(-1)
    return id ? parentOf(gui.document.root, id) : null
  })

  if (!element || element.type === 'screen') return <DocumentSections documentId={documentId} />

  const patch: Patch = fields =>
    act('gui.updateElement', { path: documentId, id: element.id, patch: fields }, 'ui')
  const waits: Waits = row => {
    const wait = guiRowWaitsOn(row, element, parent)
    return wait && needSentence(t, wait, null)
  }

  // The studio's own scroller, sections only — as the level's Details: duplicating and deleting
  // are the bar's, and the Outliner already names what is selected.
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <PropertySection title={t('gui.sections.element')} scId="gui.element">
        <TextRow
          label={t('gui.fields.name')}
          hint={t('gui.hints.name')}
          value={element.name}
          scId="gui.name"
          onChange={name => patch({ name })}
        />
        <ToggleRow
          label={t('gui.fields.visible')}
          hint={t('gui.hints.visible')}
          value={element.visible}
          scId="gui.visible"
          onChange={visible => patch({ visible })}
        />
        <ToggleRow
          label={t('gui.fields.enabled')}
          hint={t('gui.hints.enabled')}
          blocked={waits('enabled')}
          value={element.enabled}
          scId="gui.enabled"
          onChange={enabled => patch({ enabled })}
        />
        <ToggleRow
          label={t('gui.fields.locked')}
          hint={t('gui.hints.locked')}
          value={element.locked}
          scId="gui.locked"
          onChange={locked => patch({ locked })}
        />
      </PropertySection>
      <TypeSection element={element} patch={patch} waits={waits} />
      <PlacementSection
        documentId={documentId}
        element={element}
        parent={parent}
        patch={patch}
        waits={waits}
      />
      <LimitsSection element={element} patch={patch} waits={waits} />
      <StyleSection element={element} patch={patch} waits={waits} />
      <InteractionSection element={element} patch={patch} waits={waits} />
      <BindingsSection documentId={documentId} element={element} />
    </div>
  )
}

function PlacementSection({
  documentId,
  element,
  parent,
  patch,
  waits,
}: {
  documentId: string
  element: UiElement
  parent: UiElement | null
  patch: Patch
  waits: Waits
}) {
  const { t } = useTranslation()
  const place = element.place
  const box = guiBoxOf(documentId, element.id)
  const set = (fields: Partial<UiElement['place']>) => patch({ place: fields })
  // Said under the heading: a dragged child stays put and its anchor is gone, and that needs a why.
  const arranged =
    parent?.type === 'stack'
      ? t('gui.placedByStack')
      : parent?.type === 'grid'
        ? t('gui.placedByGrid')
        : undefined
  return (
    <PropertySection
      title={t('gui.sections.placement')}
      description={arranged}
      scId="gui.placement"
    >
      {hangsFreely(parent) && (
        <>
          <ChoiceRow
            label={t('gui.fields.anchor')}
            hint={t('gui.hints.anchor')}
            value={place.anchor}
            options={UiAnchor.options}
            prefix="gui.anchors."
            scId="gui.anchor"
            onChange={anchor => set({ anchor })}
          />
          <ChoiceRow
            label={t('gui.fields.pivot')}
            hint={t('gui.hints.pivot')}
            value={place.pivot}
            options={UiAnchor.options}
            prefix="gui.anchors."
            scId="gui.pivot"
            onChange={pivot => set({ pivot })}
          />
          <VectorField
            {...EDIT_GESTURE}
            label={t('gui.fields.offset')}
            hint={HINT_LEFT(t('gui.hints.offset'))}
            value={place.offset}
            defaults={DEFAULT_PLACEMENT.offset}
            step={1}
            scId="gui.offset"
            onChange={offset => set({ offset: { x: offset.x, y: offset.y } })}
          />
        </>
      )}
      <SizingRow
        label={t('gui.fields.width')}
        hint={t('gui.hints.width')}
        blocked={waits('width')}
        value={place.size.width}
        room={box?.width ?? 0}
        scId="gui.width"
        onChange={width => set({ size: { ...place.size, width } })}
      />
      <SizingRow
        label={t('gui.fields.height')}
        hint={t('gui.hints.height')}
        blocked={waits('height')}
        value={place.size.height}
        room={box?.height ?? 0}
        scId="gui.height"
        onChange={height => set({ size: { ...place.size, height } })}
      />
      {takesStackShare(parent) && (
        <NumberRow
          label={t('gui.fields.grow')}
          hint={t('gui.hints.grow')}
          value={place.grow}
          fallback={DEFAULT_PLACEMENT.grow}
          min={0}
          step={1}
          scId="gui.grow"
          onChange={grow => set({ grow })}
        />
      )}
      <EdgesRow
        label={t('gui.fields.margin')}
        hint={t('gui.hints.margin')}
        value={place.margin}
        scId="gui.margin"
        onChange={margin => set({ margin })}
      />
      <EdgesRow
        label={t('gui.fields.padding')}
        hint={t('gui.hints.padding')}
        blocked={waits('padding')}
        value={element.style.padding}
        min={0}
        scId="gui.padding"
        onChange={padding => patch({ style: { padding } })}
      />
    </PropertySection>
  )
}

/** The bounds of a size, rarely touched: folded until a search or a hand opens them. */
function LimitsSection({
  element,
  patch,
  waits,
}: {
  element: UiElement
  patch: Patch
  waits: Waits
}) {
  const { t } = useTranslation()
  const place = element.place
  const set = (fields: Partial<UiElement['place']>) => patch({ place: fields })
  const axes = { width: waits('limitWidth'), height: waits('limitHeight') }
  return (
    <PropertySection
      title={t('gui.sections.limits')}
      description={t('gui.limitsHint')}
      scId="gui.limits"
      defaultOpen={false}
    >
      <SizeRow
        label={t('gui.fields.minSize')}
        hint={t('gui.hints.minSize')}
        blocked={axes}
        value={place.min}
        scId="gui.min"
        onChange={min => set({ min })}
      />
      <SizeRow
        label={t('gui.fields.maxSize')}
        hint={t('gui.hints.maxSize')}
        blocked={axes}
        value={place.max}
        scId="gui.max"
        onChange={max => set({ max })}
      />
      <NumberRow
        label={t('gui.fields.aspect')}
        hint={t('gui.hints.aspect')}
        blocked={waits('aspect')}
        value={place.aspect}
        fallback={DEFAULT_PLACEMENT.aspect}
        min={0}
        step={0.01}
        scId="gui.aspect"
        onChange={aspect => set({ aspect })}
      />
    </PropertySection>
  )
}

const FILLS = ['none', 'color', 'image'] satisfies UiFill['kind'][]

function fillOfKind(kind: UiFill['kind'], current: UiFill): UiFill {
  if (kind === 'color') return { kind, color: current.kind === 'color' ? current.color : '#2a2a2a' }
  if (kind === 'image')
    return current.kind === 'image' ? current : { kind, assetId: '', fit: 'cover' }
  return { kind: 'none' }
}

function StyleSection({
  element,
  patch,
  waits,
}: {
  element: UiElement
  patch: Patch
  waits: Waits
}) {
  const { t } = useTranslation()
  const style = element.style
  const background = style.background
  const set = (fields: Partial<UiElement['style']>) => patch({ style: fields })
  return (
    <PropertySection title={t('gui.sections.style')} scId="gui.style">
      <ChoiceRow
        explained
        label={t('gui.fields.background')}
        hint={t('gui.hints.background')}
        value={background.kind}
        options={FILLS}
        prefix="gui.fills."
        scId="gui.background"
        onChange={kind => set({ background: fillOfKind(kind, background) })}
      />
      {background.kind === 'color' && (
        <ColorRow
          label={t('gui.fields.color')}
          hint={t('gui.hints.color')}
          blocked={waits('backgroundColor')}
          value={background.color}
          scId="gui.backgroundColor"
          onChange={color => set({ background: { kind: 'color', color } })}
        />
      )}
      {background.kind === 'image' && (
        <>
          <PictureField
            label={t('gui.fields.picture')}
            hint={t('gui.hints.backgroundPicture')}
            value={background.assetId || null}
            scId="gui.backgroundImage"
            onChange={path => set({ background: { ...background, assetId: path ?? '' } })}
          />
          <ChoiceRow
            explained
            label={t('gui.fields.fit')}
            hint={t('gui.hints.fit')}
            blocked={waits('backgroundFit')}
            value={background.fit}
            options={UiFit.options}
            prefix="gui.fits."
            scId="gui.backgroundFit"
            onChange={fit => set({ background: { ...background, fit } })}
          />
        </>
      )}
      <SliderField
        {...EDIT_GESTURE}
        label={t('gui.fields.opacity')}
        {...rowState(t('gui.hints.opacity'), waits('opacity'))}
        value={style.opacity}
        onReset={resetTo(style.opacity, DEFAULT_STYLE.opacity, opacity => set({ opacity }))}
        min={0}
        max={1}
        step={0.01}
        scId="gui.opacity"
        onChange={opacity => set({ opacity })}
      />
      <NumberRow
        label={t('gui.fields.borderWidth')}
        hint={t('gui.hints.borderWidth')}
        value={style.border.width}
        fallback={DEFAULT_STYLE.border.width}
        min={0}
        step={1}
        scId="gui.borderWidth"
        onChange={width => set({ border: { ...style.border, width } })}
      />
      <ColorRow
        label={t('gui.fields.borderColor')}
        hint={t('gui.hints.borderColor')}
        blocked={waits('borderColor')}
        value={style.border.color}
        scId="gui.borderColor"
        onChange={color => set({ border: { ...style.border, color } })}
      />
      <NumberRow
        label={t('gui.fields.radius')}
        hint={t('gui.hints.radius')}
        blocked={waits('radius')}
        value={style.border.radius}
        fallback={DEFAULT_STYLE.border.radius}
        min={0}
        step={1}
        scId="gui.radius"
        onChange={radius => set({ border: { ...style.border, radius } })}
      />
    </PropertySection>
  )
}

function InteractionSection({
  element,
  patch,
  waits,
}: {
  element: UiElement
  patch: Patch
  waits: Waits
}) {
  const { t } = useTranslation()
  const interaction = element.interaction
  const set = (fields: Partial<UiElement['interaction']>) => patch({ interaction: fields })
  return (
    <PropertySection title={t('gui.sections.interaction')} scId="gui.interaction">
      <TextRow
        label={t('gui.fields.action')}
        hint={t('gui.hints.action')}
        value={interaction.action}
        scId="gui.action"
        onChange={action => set({ action })}
      />
      <ChoiceRow
        label={t('gui.fields.cursor')}
        hint={t('gui.hints.cursor')}
        blocked={waits('cursor')}
        value={interaction.cursor}
        options={UiCursor.options}
        prefix="gui.cursors."
        scId="gui.cursor"
        onChange={cursor => set({ cursor })}
      />
      {element.type === 'button' && (
        <GuiClickRows
          elementId={element.id}
          click={element.onClick}
          onChange={onClick => patch({ onClick })}
        />
      )}
    </PropertySection>
  )
}

function TextFields({ text, patch }: { text: UiText; patch: Patch }) {
  const { t } = useTranslation()
  const set = (fields: Partial<UiText>) => patch({ text: fields })
  return (
    <>
      <TextRow
        label={t('gui.fields.words')}
        hint={t('gui.hints.words')}
        value={text.value}
        scId="gui.text"
        onChange={value => set({ value })}
      />
      <NumberRow
        label={t('gui.fields.size')}
        hint={t('gui.hints.size')}
        value={text.size}
        fallback={DEFAULT_TEXT.size}
        min={1}
        step={1}
        scId="gui.size"
        onChange={size => set({ size })}
      />
      <ColorRow
        label={t('gui.fields.textColor')}
        hint={t('gui.hints.textColor')}
        value={text.color}
        scId="gui.textColor"
        onChange={color => set({ color })}
      />
      <SelectField<string>
        label={t('gui.fields.font')}
        hint={HINT_LEFT(t('gui.hints.font'))}
        value={text.font.family}
        options={EMBEDDED_FONTS.map(font => ({ value: font.family, label: font.family }))}
        scId="gui.font"
        onChange={family => set({ font: { source: 'embedded', family } })}
      />
      <SliderField
        {...EDIT_GESTURE}
        label={t('gui.fields.weight')}
        hint={HINT_LEFT(t('gui.hints.weight'))}
        value={text.weight}
        onReset={resetTo(text.weight, DEFAULT_TEXT.weight, weight => set({ weight }))}
        min={100}
        max={900}
        step={100}
        scId="gui.weight"
        onChange={weight => set({ weight })}
      />
      <ChoiceRow
        label={t('gui.fields.align')}
        hint={t('gui.hints.align')}
        value={text.align}
        options={UiTextAlign.options}
        prefix="gui.textAligns."
        scId="gui.textAlign"
        onChange={align => set({ align })}
      />
      <ToggleRow
        label={t('gui.fields.wrap')}
        hint={t('gui.hints.wrap')}
        value={text.wrap}
        scId="gui.wrap"
        onChange={wrap => set({ wrap })}
      />
    </>
  )
}

/**
 * A value between two ends it holds. A slider while they make a range; the runtime reads ends that
 * do not as an empty bar, and a rail needs a span, so a number then, greyed until they do.
 */
function ValueRow({
  label,
  hint,
  value,
  min,
  max,
  step,
  scId,
  onChange,
  blocked,
}: {
  label: string
  hint: string
  value: number
  min: number
  max: number
  /** Zero for no steps of its own: a hundredth of the range, so the rail can still be walked. */
  step: number
  scId: string
  onChange: (value: number) => void
  blocked?: string
}) {
  if (max <= min)
    return (
      <NumberRow
        label={label}
        hint={hint}
        blocked={blocked}
        value={value}
        step={0.01}
        scId={scId}
        onChange={onChange}
      />
    )
  return (
    <SliderField
      {...EDIT_GESTURE}
      label={label}
      hint={HINT_LEFT(hint)}
      value={value}
      min={min}
      max={max}
      step={step > 0 ? step : (max - min) / 100}
      scId={scId}
      onChange={onChange}
    />
  )
}

/** The fields only some types have: a text's words, a stack's direction, a bar's value… */
function TypeSection({
  element,
  patch,
  waits,
}: {
  element: UiElement
  patch: Patch
  waits: Waits
}) {
  const { t } = useTranslation()
  const title = t(`guiTools.types.${element.type}`)
  const section = (body: ReactNode) => (
    <PropertySection title={title} scId={`gui.type.${element.type}`}>
      {body}
    </PropertySection>
  )
  switch (element.type) {
    case 'text':
    case 'button':
      return section(<TextFields text={element.text} patch={patch} />)
    case 'image': {
      const image = element.image
      const set = (fields: Partial<typeof image>) => patch({ image: fields })
      return section(
        <>
          <PictureField
            label={t('gui.fields.picture')}
            hint={t('gui.hints.picture')}
            value={image.assetId || null}
            scId="gui.image"
            onChange={path => set({ assetId: path ?? '' })}
          />
          <ChoiceRow
            explained
            label={t('gui.fields.fit')}
            hint={t('gui.hints.fit')}
            blocked={waits('fit')}
            value={image.fit}
            options={UiFit.options}
            prefix="gui.fits."
            scId="gui.fit"
            onChange={fit => set({ fit })}
          />
          <ColorRow
            label={t('gui.fields.tint')}
            hint={t('gui.hints.tint')}
            blocked={waits('tint')}
            value={image.tint}
            scId="gui.tint"
            onChange={tint => set({ tint })}
          />
        </>,
      )
    }
    case 'stack': {
      const stack = element.stack
      const set = (fields: Partial<typeof stack>) => patch({ stack: fields })
      return section(
        <>
          <ChoiceRow
            explained
            label={t('gui.fields.direction')}
            hint={t('gui.hints.direction')}
            blocked={waits('direction')}
            value={stack.direction}
            options={UiStackDirection.options}
            prefix="gui.directions."
            scId="gui.direction"
            onChange={direction => set({ direction })}
          />
          <NumberRow
            label={t('gui.fields.gap')}
            hint={t('gui.hints.stackGap')}
            blocked={waits('stackGap')}
            value={stack.gap}
            fallback={DEFAULT_STACK.gap}
            min={0}
            step={1}
            scId="gui.gap"
            onChange={gap => set({ gap })}
          />
          <ChoiceRow
            explained
            label={t('gui.fields.alignItems')}
            hint={t('gui.hints.stackAlign')}
            blocked={waits('stackAlign')}
            value={stack.align}
            options={UiAlign.options}
            prefix="gui.aligns."
            scId="gui.align"
            onChange={align => set({ align })}
          />
          <ChoiceRow
            explained
            label={t('gui.fields.justify')}
            hint={t('gui.hints.justify')}
            blocked={waits('justify')}
            value={stack.justify}
            options={UiJustify.options}
            prefix="gui.justifies."
            scId="gui.justify"
            onChange={justify => set({ justify })}
          />
          <ToggleRow
            label={t('gui.fields.wrapChildren')}
            hint={t('gui.hints.wrapChildren')}
            blocked={waits('wrapChildren')}
            value={stack.wrap}
            scId="gui.stackWrap"
            onChange={wrap => set({ wrap })}
          />
        </>,
      )
    }
    case 'grid': {
      const grid = element.grid
      const set = (fields: Partial<typeof grid>) => patch({ grid: fields })
      return section(
        <>
          <NumberRow
            label={t('gui.fields.columns')}
            hint={t('gui.hints.columns')}
            blocked={waits('columns')}
            value={grid.columns}
            fallback={DEFAULT_GRID.columns}
            min={1}
            step={1}
            scId="gui.columns"
            onChange={columns => set({ columns })}
          />
          <NumberRow
            label={t('gui.fields.gap')}
            hint={t('gui.hints.gridGap')}
            blocked={waits('gridGap')}
            value={grid.gap}
            fallback={DEFAULT_GRID.gap}
            min={0}
            step={1}
            scId="gui.gap"
            onChange={gap => set({ gap })}
          />
          <ChoiceRow
            explained
            label={t('gui.fields.alignItems')}
            hint={t('gui.hints.gridAlign')}
            blocked={waits('gridAlign')}
            value={grid.align}
            options={UiAlign.options}
            prefix="gui.aligns."
            scId="gui.align"
            onChange={align => set({ align })}
          />
        </>,
      )
    }
    case 'progress': {
      const progress = element.progress
      const set = (fields: Partial<typeof progress>) => patch({ progress: fields })
      return section(
        <>
          <ValueRow
            label={t('gui.fields.value')}
            hint={t('gui.hints.progressValue')}
            blocked={waits('value')}
            value={progress.value}
            min={progress.min}
            max={progress.max}
            step={0}
            scId="gui.value"
            onChange={value => set({ value })}
          />
          <NumberRow
            label={t('gui.fields.min')}
            hint={t('gui.hints.progressMin')}
            value={progress.min}
            fallback={DEFAULT_PROGRESS.min}
            step={0.01}
            scId="gui.rangeMin"
            onChange={min => set({ min })}
          />
          <NumberRow
            label={t('gui.fields.max')}
            hint={t('gui.hints.progressMax')}
            value={progress.max}
            fallback={DEFAULT_PROGRESS.max}
            step={0.01}
            scId="gui.rangeMax"
            onChange={max => set({ max })}
          />
          <ColorRow
            label={t('gui.fields.fill')}
            hint={t('gui.hints.fill')}
            blocked={waits('fill')}
            value={progress.fill}
            scId="gui.fill"
            onChange={fill => set({ fill })}
          />
          <ColorRow
            label={t('gui.fields.track')}
            hint={t('gui.hints.track')}
            blocked={waits('track')}
            value={progress.track}
            scId="gui.track"
            onChange={track => set({ track })}
          />
        </>,
      )
    }
    case 'slider': {
      const slider = element.slider
      const set = (fields: Partial<typeof slider>) => patch({ slider: fields })
      return section(
        <>
          <ValueRow
            label={t('gui.fields.value')}
            hint={t('gui.hints.sliderValue')}
            blocked={waits('value')}
            value={slider.value}
            min={slider.min}
            max={slider.max}
            step={slider.step}
            scId="gui.value"
            onChange={value => set({ value })}
          />
          <NumberRow
            label={t('gui.fields.min')}
            hint={t('gui.hints.sliderMin')}
            value={slider.min}
            fallback={DEFAULT_SLIDER.min}
            step={0.01}
            scId="gui.rangeMin"
            onChange={min => set({ min })}
          />
          <NumberRow
            label={t('gui.fields.max')}
            hint={t('gui.hints.sliderMax')}
            value={slider.max}
            fallback={DEFAULT_SLIDER.max}
            step={0.01}
            scId="gui.rangeMax"
            onChange={max => set({ max })}
          />
          <NumberRow
            label={t('gui.fields.step')}
            hint={t('gui.hints.step')}
            blocked={waits('step')}
            value={slider.step}
            fallback={DEFAULT_SLIDER.step}
            min={0}
            step={0.01}
            scId="gui.step"
            onChange={step => set({ step })}
          />
        </>,
      )
    }
    case 'input': {
      const input = element.input
      const set = (fields: Partial<typeof input>) => patch({ input: fields })
      return section(
        <>
          <TextRow
            label={t('gui.fields.startText')}
            hint={t('gui.hints.startText')}
            value={input.value}
            scId="gui.inputValue"
            onChange={value => set({ value })}
          />
          <TextRow
            label={t('gui.fields.placeholder')}
            hint={t('gui.hints.placeholder')}
            value={input.placeholder}
            scId="gui.placeholder"
            onChange={placeholder => set({ placeholder })}
          />
          <NumberRow
            label={t('gui.fields.maxLength')}
            hint={t('gui.hints.maxLength')}
            value={input.maxLength}
            fallback={DEFAULT_INPUT.maxLength}
            min={0}
            step={1}
            scId="gui.maxLength"
            onChange={maxLength => set({ maxLength })}
          />
          <ToggleRow
            label={t('gui.fields.secret')}
            hint={t('gui.hints.secret')}
            value={input.secret}
            scId="gui.secret"
            onChange={secret => set({ secret })}
          />
        </>,
      )
    }
    case 'checkbox':
      return section(
        <ToggleRow
          label={t('gui.fields.checked')}
          hint={t('gui.hints.checked')}
          value={element.checkbox.checked}
          scId="gui.checked"
          onChange={checked => patch({ checkbox: { checked } })}
        />,
      )
    // A panel and a spacer have no fields of their own, and a scroll's only one, its axis, nothing
    // reads: nothing scrolls yet.
    default:
      return null
  }
}

const describeSource = (binding: UiBinding): string =>
  binding.source.kind === 'game'
    ? `game.state.${binding.source.path}`
    : `${binding.source.entity} › ${binding.source.component} › ${binding.source.field}`

/** What the running game shows in this element: `game.state` keys read every frame. */
function BindingsSection({ documentId, element }: { documentId: string; element: UiElement }) {
  const { t } = useTranslation()
  // The whole list from the store, filtered here: a filtered array is a new one at every read,
  // which a store selector would take for a change and re-render on for ever.
  const all = useGuis(state => guiOf(state, documentId).document.bindings)
  const bindings = useMemo(() => all.filter(one => one.element === element.id), [all, element.id])
  const [wanted, setWanted] = useState('value')
  const [key, setKey] = useState('')
  const offered = bindableOf(element)
  const waiting = offered.filter(one => bindingWaitsOn(one, element))
  // Held across selections, and `visible` is what every element answers.
  const property = offered.includes(wanted) && !waiting.includes(wanted) ? wanted : 'visible'
  const waitsSaid = waiting.map(one => {
    const wait = bindingWaitsOn(one, element)
    return wait && needSentence(t, wait, null)
  })
  const bind = () => {
    if (!key.trim()) return
    act(
      'gui.bind',
      {
        path: documentId,
        element: element.id,
        property,
        source: { kind: 'game', path: key.trim() },
      },
      'ui',
    )
    setKey('')
  }
  return (
    <PropertySection
      title={t('gui.sections.bindings')}
      description={t('gui.bindingsHint')}
      scId="gui.bindings"
      defaultOpen={bindings.length > 0}
    >
      {bindings.map(binding => (
        <PropertyLine
          key={binding.property}
          root="div"
          label={t(`gui.bindable.${binding.property}`, { defaultValue: binding.property })}
          // A property this build does not name is written as a value (`readBindings`).
          hint={HINT_LEFT(
            t(`gui.bindable.${binding.property}Hint`, {
              defaultValue: t('gui.bindable.valueHint'),
            }),
          )}
          actions={
            <ToolButton
              icon={mdiLinkVariantOff}
              label={t('gui.unbind')}
              description={t('gui.unbindHint')}
              tooltip={TIP_BOTTOM}
              variant="row"
              onClick={() =>
                act(
                  'gui.unbind',
                  { path: documentId, element: element.id, property: binding.property },
                  'ui',
                )
              }
            />
          }
        >
          <span className="text-tiny min-w-0 flex-1 truncate font-mono">
            {describeSource(binding)}
          </span>
        </PropertyLine>
      ))}
      <ChoiceRow
        explained
        label={t('gui.fields.property')}
        hint={[t('gui.hints.property'), ...waitsSaid].join(' ')}
        value={property}
        options={offered}
        waiting={waiting}
        prefix="gui.bindable."
        scId="gui.bindProperty"
        onChange={setWanted}
      />
      <TextRow
        label={t('gui.fields.stateKey')}
        hint={t('gui.hints.stateKey')}
        value={key}
        scId="gui.bindKey"
        onChange={setKey}
      />
      {/* Under the end column of the lines above: the body already insets them. */}
      <div className="flex justify-end">
        <ToolButton
          icon={mdiPlus}
          label={t('gui.bind')}
          description={
            key.trim() ? t('gui.bindHint') : `${t('gui.needs.stateKey')} ${t('gui.bindHint')}`
          }
          tooltip={TIP_BOTTOM}
          variant="row"
          disabled={!key.trim()}
          onClick={bind}
        />
      </div>
    </PropertySection>
  )
}

/** The interface itself, while nothing (or its screen) is selected. */
function DocumentSections({ documentId }: { documentId: string }) {
  const { t } = useTranslation()
  const design = useGuis(state => guiOf(state, documentId).document.design)
  const game = useOpenGameMode()
  // What the game shows: the scene's own interfaces, else its project's.
  const shown = useLevelStore(
    state => !!state.level && gameModeOf(game, state.level.settings).gui.includes(documentId),
  )
  const hasLevel = useLevelStore(state => state.level !== null)
  const resolution = uiResolutionOf(design)
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <PropertySection title={t('gui.sections.document')} scId="gui.document">
        <SelectField
          label={t('guiTools.resolution')}
          hint={HINT_LEFT(
            `${t('gui.hints.resolution')} ${t(`guiTools.resolutionHints.${resolution}`)}`,
          )}
          value={resolution}
          options={UI_RESOLUTION_IDS.map(id => ({
            value: id,
            label: t(`guiTools.resolutions.${id}`),
            disabled: !isUiResolutionPreset(id),
          }))}
          scId="gui.resolution"
          onChange={preset =>
            isUiResolutionPreset(preset) &&
            act('gui.setResolution', { path: documentId, preset }, 'ui')
          }
        />
        <SizeRow
          label={t('gui.fields.design')}
          hint={t('gui.hints.design')}
          value={design}
          scId="gui.design"
          onChange={size =>
            act(
              'gui.setResolution',
              {
                path: documentId,
                width: Math.max(1, size.width),
                height: Math.max(1, size.height),
              },
              'ui',
            )
          }
        />
        {hasLevel && (
          <ToggleRow
            label={t('gui.fields.shownInLevel')}
            hint={t('gui.hints.shownInLevel')}
            value={shown}
            scId="gui.shownInLevel"
            onChange={value => act('gui.showInLevel', { path: documentId, shown: value }, 'ui')}
          />
        )}
      </PropertySection>
    </div>
  )
}
