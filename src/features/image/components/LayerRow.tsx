import { mdiLockOpenVariantOutline, mdiLockOutline, mdiTune } from '@mdi/js'
import { memo, type MouseEvent, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { InlineRename } from '@/components/InlineRename'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { Row } from '@/components/Row'
import { ToolButton } from '@/components/ToolButton'
import {
  MEDIA_FRAME,
  ROW_MEDIA_CONTROL,
  ROW_QUIET,
  ROW_WRAPPER,
  TRANSPARENCY_CHECKER,
} from '@/components/styles'
import { cn } from '@/helpers/cn'
import { act, runAction } from '@/core/actions/registry'
import { LOCK_KEYS, type Layer } from '@/engines/canvas/canvasState'
import { actedOn } from '@/helpers/selection'
import { HINT_RIGHT, TIP_RIGHT } from '@/helpers/tooltip'
import { useCanvases } from '@/stores/canvases'
import { canvasViewOf, thumbnailsOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import type { LayerPart } from '../layerNodes'
import { ADJUSTMENT_WORDS, layerIcon, LOCK_WORDS, STYLE_WORDS } from './layerWords'

type LayerRowProps = {
  path: string
  layer: Layer
  /**
   * The layers picked, the active one last: a padlock on one of them locks them all. Stable while
   * the pick holds, so the memo below does too.
   */
  picked: readonly string[]
  /** The name is being typed over. Held by the list: its menu opens a rename too. */
  renaming: boolean
  /** Both stable across renders of the list, so the memo below holds — see `OutlinerRow`. */
  onRename: (id: string) => void
  onRenamed: () => void
}

const stop = (event: SyntheticEvent): void => event.stopPropagation()

type LayerThumbnailProps = {
  /** A data URL from the engine (`onThumbnails`); none until the first one arrives. */
  url: string | undefined
  label: string
  description: string
  /** What the brush paints now: outlined. */
  targeted: boolean
  /** A mask switched off: crossed out. */
  off?: boolean
  /** Absent, the picture only shows: the press goes to the row, which arms the layer. */
  onPress?: false | ((event: MouseEvent<HTMLButtonElement>) => void)
}

/**
 * A layer's pixels or its mask, small and whole on the checker — what every image editor's Layers
 * rows show in place of a glyph. Pressed, it says which of the two the brush paints. Not the shared
 * `Thumbnail`: that one crops a file's preview to its row, where this shows a layer's edges and
 * transparency, outlined while the brush paints it and crossed out when switched off.
 */
function LayerThumbnail({ url, label, description, targeted, off, onPress }: LayerThumbnailProps) {
  const picture = (
    <span
      className={cn(
        ROW_MEDIA_CONTROL,
        MEDIA_FRAME,
        TRANSPARENCY_CHECKER,
        'relative bg-[length:6px_6px]',
        targeted && 'ring-accent ring-2',
      )}
    >
      {url && <img src={url} alt="" draggable={false} className="size-full object-contain" />}
      {off && <span aria-hidden className={CROSSED} />}
    </span>
  )
  if (!onPress) return picture
  // The shared button for its name, its tooltip and its pressed state, at the picture's own size
  // rather than a gauge's: the outline says which surface the brush paints, and no fill of its own
  // shows behind a picture that covers it whole.
  return (
    <ToolButton
      label={label}
      description={description}
      tooltip={TIP_RIGHT}
      told={targeted}
      className="size-auto rounded-(--radius-sc-sm) p-0 hover:bg-transparent"
      onClick={event => {
        event.stopPropagation()
        onPress(event)
      }}
    >
      {picture}
    </ToolButton>
  )
}

/** The stroke across a mask switched off, as image editors draw it. */
const CROSSED =
  'absolute inset-0 bg-[linear-gradient(to_top_right,transparent_45%,var(--color-error)_45%,var(--color-error)_55%,transparent_55%)]'

/**
 * A layer as a line of the stack — its kind's glyph, its name, its padlocks. The chevron, the
 * indent and the eye belong to `Tree`, which pins the eye to the right edge.
 *
 * Memoized: a layer keeps its identity through every edit that does not touch it, so hiding one
 * re-renders one row instead of the whole stack.
 */
export const LayerRow = memo(function LayerRow({
  path,
  layer,
  picked,
  renaming,
  onRename,
  onRenamed,
}: LayerRowProps) {
  const { t } = useTranslation()
  const armed = useCanvases(state => state.entries[path]?.state.activeLayerId === layer.id)
  const paintsMask = useCanvasViews(state => toolOf(state, path).paintsMask)
  const maskAlone = useCanvasViews(state => canvasViewOf(state, path).maskAlone)
  const thumbnails = useCanvasViews(state => thumbnailsOf(state, path)[layer.id])

  if (renaming) {
    return (
      <InlineRename
        value={layer.name}
        label={t('layers.rename')}
        onCommit={name => {
          onRenamed()
          if (name !== layer.name) act('image.renameLayer', { path, layerId: layer.id, name }, 'ui')
        }}
      />
    )
  }

  const locked = LOCK_KEYS.some(key => layer.locked[key])
  const pixels = thumbnails?.pixels
  // The layer armed first: the brush and the view read the ACTIVE layer's mask.
  const onArmed = (run: () => void): void => {
    if (armed) return run()
    void runAction('image.selectLayers', { path, layerIds: [layer.id] }, 'ui').then(run)
  }

  return (
    // On the name alone: a double click meant for the chevron or the eye is not a rename.
    <div
      // Several picked, the armed one stands out: Details and the brush act on it alone.
      className={cn(ROW_WRAPPER, armed && picked.length > 1 && 'font-semibold')}
      onDoubleClick={event => {
        event.stopPropagation()
        onRename(layer.id)
      }}
    >
      <Row
        icon={pixels === undefined ? layerIcon(layer) : undefined}
        leading={
          pixels !== undefined && (
            <LayerThumbnail
              url={pixels}
              label={t('layers.pixels')}
              description={t('layers.pixelsHint')}
              targeted={layer.mask !== undefined && armed && !paintsMask}
              onPress={
                layer.mask &&
                (() => onArmed(() => act('image.setTool', { path, mask: false }, 'ui')))
              }
            />
          )
        }
        media={
          layer.mask && (
            <LayerThumbnail
              url={thumbnails?.mask}
              label={t('layers.mask')}
              description={t('layers.maskHint')}
              targeted={armed && paintsMask}
              off={!layer.mask.enabled}
              onPress={event => {
                const mask = layer.mask
                // ⇧ switches it off and on, ⌥ shows it alone — as in every image editor.
                if (event.shiftKey && mask)
                  act('image.setMask', { path, layerId: layer.id, enabled: !mask.enabled }, 'ui')
                else if (event.altKey)
                  onArmed(() => act('image.setView', { path, maskAlone: !(armed && maskAlone) }))
                else onArmed(() => act('image.setTool', { path, mask: true }, 'ui'))
              }}
            />
          )
        }
        title={layer.name}
        muted={!layer.visible}
        actions={
          // A quick second press on the padlocks is not a rename.
          <span className="contents" onDoubleClick={stop}>
            <MenuButton
              icon={locked ? mdiLockOutline : mdiLockOpenVariantOutline}
              label={t('layers.locks')}
              description={t('layers.locksHint')}
              tooltip={TIP_RIGHT}
              variant="row"
              active={locked}
              // One button rather than three on a line 24 px tall.
              rowCount={LOCK_KEYS.length}
              opensOnClick
              rows={() =>
                LOCK_KEYS.map(key => (
                  <MenuRow
                    key={key}
                    label={t(LOCK_WORDS[key].label)}
                    icon={layer.locked[key] ? mdiLockOutline : mdiLockOpenVariantOutline}
                    checked={layer.locked[key]}
                    tick="on-off"
                    tip={HINT_RIGHT(t(LOCK_WORDS[key].hint))}
                    onSelect={() =>
                      act(
                        'image.setLayer',
                        {
                          path,
                          layerIds: actedOn(picked, layer.id),
                          locked: { [key]: !layer.locked[key] },
                        },
                        'ui',
                      )
                    }
                  />
                ))
              }
            />
          </span>
        }
      />
    </div>
  )
})

/**
 * A part a layer carries, as a row under it — a style or an adjustment: its glyph and its name in
 * the quiet ink of a row that is read rather than a layer of the stack (`ROW_QUIET`), struck
 * through while it is switched off. `Tree` indents it under its layer, first under a group, before its layers,
 * and pins its eye at the end of the line; its tooltip says whom it belongs to and what a click
 * and a drag do.
 */
export const LayerPartRow = memo(function LayerPartRow({
  layer,
  part,
}: {
  layer: Layer
  part: LayerPart
}) {
  const { t } = useTranslation()
  const face =
    part.kind === 'style'
      ? {
          icon: STYLE_WORDS[part.style].icon,
          label: STYLE_WORDS[part.style].label,
          hint: 'layerStyle.rowHint',
          on: part.settings.enabled,
        }
      : {
          icon: mdiTune,
          label: ADJUSTMENT_WORDS[part.adjustment.kind].label,
          hint: 'adjustment.rowHint',
          on: part.adjustment.visible,
        }
  return (
    <div className={ROW_WRAPPER}>
      <Row
        icon={face.icon}
        iconInk={ROW_QUIET}
        title={t(face.label)}
        hint={t(face.hint, { layer: layer.name })}
        quiet
        muted={!face.on}
      />
    </div>
  )
})
