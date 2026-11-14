import { useTranslation } from 'react-i18next'
import { SEQUENCES } from '@shared/domain/asset'
import { UI_CLICK_KINDS, type UiClick } from '@shared/domain/ui'
import { AssetField } from '@/components/AssetField/AssetField'
import { ToggleRow } from '@/components/rows'
import { ownGesture } from '@/core/gesture'
import { ThenChoiceRows } from '@/features/details/ChangeSceneSection'
import {
  NEEDS_SEQUENCE,
  PlaySettingsSections,
  type PlaySettingsHost,
} from '@/features/details/SequencePlayerSection'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useLatest } from '@/hooks/useLatest'

/** The words a Sequence Player says: a button names its sequence as one does. */
const PLAYER = 'details.sequencePlayer.'

type PlayClick = Extract<UiClick, { kind: 'playSequence' }>

/**
 * A click as `gui.updateElement` takes it whole, unchecked until it does — a nested null, an
 * arrival's label, taken off there —; null takes it off.
 */
type ClickChange = (click: Record<string, unknown> | null) => void

/**
 * On click: what a button does itself, no script needed, besides telling the scripts its action —
 * nothing, take the player to a scene and a Player Start there, or play a sequence anew with a
 * Sequence Player's settings, each at its default until changed —, and whether its interface
 * closes once it has. Another choice starts with nothing named, its interface closing as it did.
 * Each edit writes the whole click, which `gui.updateElement` replaces.
 */
export function GuiClickRows({
  elementId,
  click,
  onChange,
}: {
  elementId: string
  click: UiClick | undefined
  onChange: ClickChange
}) {
  const { t } = useTranslation()
  return (
    <>
      <ThenChoiceRows
        value={click}
        kinds={UI_CLICK_KINDS}
        label={t('gui.fields.onClick')}
        hint={t('gui.hints.onClick')}
        prefix="gui.clicks."
        scId="gui.onClick"
        sceneHint={t('gui.hints.clickScene')}
        sceneScId="gui.onClick.scene"
        startScId="gui.onClick.start"
        // The button's own, not the choice's: another choice, another scene, keep it.
        onChange={next =>
          onChange(next && click?.closeInterface ? { ...next, closeInterface: true } : next)
        }
      />
      {click?.kind === 'openScene' && (
        <CloseRow
          value={click.closeInterface ?? false}
          onChange={closeInterface => onChange({ ...click, closeInterface })}
        />
      )}
      {click?.kind === 'playSequence' && (
        <PlayRows elementId={elementId} click={click} onChange={onChange} />
      )}
    </>
  )
}

/** Close this interface: once the click has run, as a script closes one, its menu leaves. */
function CloseRow({
  value,
  onChange,
}: {
  value: boolean
  onChange(close: true | undefined): void
}) {
  const { t } = useTranslation()
  return (
    <ToggleRow
      label={t('gui.fields.closeInterface')}
      hint={t('gui.hints.closeInterface')}
      value={value}
      scId="gui.onClick.closeInterface"
      // Off is left out of the file, as every setting at its default.
      onChange={close => onChange(close || undefined)}
    />
  )
}

/** The sequence a button plays, then a Sequence Player's settings, each waiting on a sequence. */
function PlayRows({
  elementId,
  click,
  onChange,
}: {
  elementId: string
  click: PlayClick
  onChange: ClickChange
}) {
  const { t } = useTranslation()
  // Read when written: an armed skip key's capture keeps the patch of the render that armed it,
  // and would write back the click as it stood then, a setting changed meanwhile lost. Kept as
  // written, so two edits before the panel draws again both stand.
  const latest = useLatest(click)
  const write = (next: PlayClick) => {
    latest.current = next
    onChange(next)
  }
  const host: PlaySettingsHost = {
    scope: 'gui.onClick',
    thenHint: 'gui.hints.clickThen',
    settings: click,
    patch: fields => write({ ...latest.current, ...fields }),
    // One button at a time: nothing edited with it reads otherwise.
    differ: () => false,
    rows: fieldsOf => fieldsOf(click),
    blocked: click.sequence ? undefined : NEEDS_SEQUENCE,
    targets: elementId,
  }
  return (
    <>
      <AssetField
        label={t(`${PLAYER}sequence`)}
        value={click.sequence || null}
        accepts={SEQUENCES}
        emptyLabel={t(`${PLAYER}noSequence`)}
        hint={HINT_LEFT(t('gui.hints.clickSequence'))}
        scId="gui.onClick.sequence"
        onChange={ownGesture((sequence: string | null) =>
          write({ ...latest.current, sequence: sequence ?? undefined }),
        )}
      />
      <CloseRow
        value={click.closeInterface ?? false}
        onChange={closeInterface => write({ ...latest.current, closeInterface })}
      />
      <PlaySettingsSections host={host} />
    </>
  )
}
