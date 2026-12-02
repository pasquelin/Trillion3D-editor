import { mdiArrowLeft, mdiDotsHorizontal, mdiMagnify, mdiOpenInNew } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { useContentStore } from '@/features/content/contentStore'
import { TIP_LEFT } from '@/helpers/tooltip'
import { toolRow, type BarTool } from '../CollectionBar/barTools'
import { MenuButton } from '../MenuButton'
import { renderMenuRows } from '../menuRows'
import { FIELD_TOOLS_FOLDED, FIELD_TOOLS_SPREAD, RTL_MIRRORED } from '../panelStyles'
import { ToolButton } from '../ToolButton'
import type { AssetPress } from './assetPress'

/** A button of the field: what it does, or why it cannot. */
export type AssetAction = AssetPress & { refusal?: string }

/** What ← reads of the field: what it would hold of a pick, what it holds, how it changes. */
export type AssetTake = {
  /** The file a Content Browser pick is to the field, null when it offers none (`takenOf`). */
  takenOf: (picked: string) => string | null
  value: string | null
  choose: (path: string) => void
}

type AssetFieldActionsProps = {
  /** ← The file picked in the Content Browser put in the field; absent, ← is drawn inert. */
  take?: AssetTake
  /** 🔍 The file held shown in the Content Browser. */
  reveal: AssetAction
  /** ↗ The file held opened in its tab. */
  open: AssetAction
}

/** One of the field's tools, declared once for its button and for its row of « ⋯ ». */
type FieldTool = { key: string; icon: string; action: AssetAction; mirrored?: boolean }

/** Greyed, a command says first what to do, then what it would do (rule 9). */
const said = (action: AssetAction) =>
  action.refusal ? `${action.refusal} ${action.hint}` : action.hint

function actionButton({ key, icon, action, mirrored }: FieldTool) {
  return (
    <ToolButton
      key={key}
      icon={icon}
      label={action.label}
      description={said(action)}
      tooltip={TIP_LEFT}
      variant="header"
      disabled={action.refusal !== undefined}
      className={mirrored ? RTL_MIRRORED : undefined}
      onClick={action.run}
    />
  )
}

/** The same tool as a row of « ⋯ » (`toolRow`), named, explained and greyed as its button. */
const barToolOf = ({ key, icon, action, mirrored }: FieldTool): BarTool => ({
  key,
  icon,
  mirrored,
  label: action.label,
  hint: said(action),
  disabled: action.refusal !== undefined,
  run: action.run,
})

// The arrow points at the field: to the start, whichever way the language reads.
const takeTool = (action: AssetAction): FieldTool => ({
  key: 'take',
  icon: mdiArrowLeft,
  action,
  mirrored: true,
})

/**
 * ← The Content Browser's pick put in the field: the one part of a field that follows the
 * browser's selection, so a click there redraws ← and « ⋯ » alone, never every field. On a
 * field that only shows what it holds (`take` absent), drawn all the same, greyed, saying why.
 */
function useTake(take: AssetTake | undefined): AssetAction {
  const { t } = useTranslation()
  const picked = useContentStore(state => (take ? state.selection.at(-1) : undefined))
  const words = { label: t('assets.field.take'), hint: t('assets.field.takeHint') }
  if (!take) return { ...words, refusal: t('assets.field.takeReadOnly'), run: () => {} }
  const { takenOf, value, choose } = take
  const taken = picked === undefined ? undefined : takenOf(picked)
  return {
    ...words,
    refusal:
      taken === undefined
        ? t('assets.field.takeNothing')
        : taken === null
          ? t('assets.field.takeRefused')
          : taken === value
            ? t('assets.field.takeHeld')
            : undefined,
    run: () => taken && choose(taken),
  }
}

/**
 * The field's own buttons, beside the list it opens: ← takes what the Content Browser has picked,
 * 🔍 shows what it holds there, ↗ opens it in its tab. Always drawn — ← too, on a field that only
 * shows —, greyed with their reason, so the list keeps its width whatever the field holds or
 * allows, as many as `--sc-field-tool-count` keeps room for.
 *
 * Drawn twice, and the stylesheet shows one: as buttons, and folded into one « ⋯ » that lists the
 * same commands, the bars' folded tools (`BarTool`, `toolRow`), while the section is too narrow
 * for three (`FIELD_SECTION`). No measure in script: the section's width decides, the same for
 * every row of it.
 */
export function AssetFieldActions({ take, reveal, open }: AssetFieldActionsProps) {
  const held = [
    { key: 'reveal', icon: mdiMagnify, action: reveal },
    { key: 'open', icon: mdiOpenInNew, action: open },
  ]
  return (
    <>
      <span className={FIELD_TOOLS_SPREAD} data-field-tools-set="spread">
        <TakeButton take={take} />
        {held.map(actionButton)}
      </span>
      <span className={FIELD_TOOLS_FOLDED} data-field-tools-set="folded">
        <FoldedTools take={take} held={held} />
      </span>
    </>
  )
}

/** ← as a button: the leaf a pick in the Content Browser redraws (`useTake`). */
function TakeButton({ take }: { take: AssetTake | undefined }) {
  return actionButton(takeTool(useTake(take)))
}

/** The three as one « ⋯ »: the other leaf a pick redraws, its rows built only while open. */
function FoldedTools({ take, held }: { take: AssetTake | undefined; held: FieldTool[] }) {
  const { t } = useTranslation()
  const taking = useTake(take)
  return (
    <MenuButton
      icon={mdiDotsHorizontal}
      label={t('collection.overflow')}
      description={t('assets.field.toolsHint')}
      tooltip={TIP_LEFT}
      variant="header"
      rowCount={held.length + 1}
      opensOnClick
      // One per row down a panel: going down the column must not raise a menu over each.
      opensOnHover={false}
      rows={close => renderMenuRows([takeTool(taking), ...held].map(barToolOf).map(toolRow), close)}
    />
  )
}
