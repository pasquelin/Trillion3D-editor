import { mdiTrashCanOutline } from '@mdi/js'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { QuietNote } from '@/components/QuietNote'
import { ToolButton } from '@/components/ToolButton'
import { WindowButton } from '@/components/WindowButton'
import { WindowIconButton } from '@/components/WindowIconButton'
import { WindowNote } from '@/components/WindowNote'
import { HINT_BOTTOM, HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'

/**
 * Where the loading and HLOD forms stand: a window (a model's compile settings), or a dock (the
 * Details panel, a layer's tab). Each draws its notes and buttons with its own surface's pieces —
 * `WindowNote` beside `QuietNote`, as `windowStyles.ts` keeps them apart.
 */
export type Surface = 'window' | 'panel'

export function SurfaceNote({ surface, children }: { surface: Surface; children: ReactNode }) {
  return surface === 'window' ? (
    <WindowNote>{children}</WindowNote>
  ) : (
    <QuietNote>{children}</QuietNote>
  )
}

type ButtonProps = { label: string; hint: string; onClick: () => void }

/** A worded button: in a window's section title (« add ») or body, or in a dock's body. */
export function BodyButton({ surface, label, hint, onClick }: ButtonProps & { surface: Surface }) {
  return surface === 'window' ? (
    <WindowButton variant="secondary" size="row" {...HINT_BOTTOM(hint)} onClick={onClick}>
      {label}
    </WindowButton>
  ) : (
    <Button {...HINT_LEFT(hint)} onClick={onClick}>
      {label}
    </Button>
  )
}

/** Loading by zones off, said with the way back: the one default grid (`onRestore`). */
export function StreamingOffNote({
  surface,
  onRestore,
}: {
  surface: Surface
  onRestore: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <SurfaceNote surface={surface}>{t('compile.inspector.streamingOff')}</SurfaceNote>
      <div>
        <BodyButton
          surface={surface}
          label={t('compile.inspector.restoreStreaming')}
          hint={t('compile.inspector.restoreStreamingHint')}
          onClick={onRestore}
        />
      </div>
    </>
  )
}

/** A section's « remove », in its title row. */
export function RemoveButton({
  surface,
  label,
  hint,
  onClick,
}: ButtonProps & { surface: Surface }) {
  return surface === 'window' ? (
    <WindowIconButton
      path={mdiTrashCanOutline}
      label={label}
      tooltip={HINT_LEFT(hint)}
      onClick={onClick}
    />
  ) : (
    <ToolButton
      icon={mdiTrashCanOutline}
      label={label}
      description={hint}
      tooltip={TIP_LEFT}
      variant="header"
      acts
      onClick={onClick}
    />
  )
}
