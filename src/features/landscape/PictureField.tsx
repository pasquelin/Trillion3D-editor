import { TextField } from '@/components/TextField'
import { HINT_LEFT } from '@/helpers/tooltip'
import { carriesAsset } from '@/features/content/assetDrag'
import { draggedAssetType, droppedAsset } from '@/helpers/assetDrag'

/**
 * The editor's stand-in for AI Desktop Studio's `PictureField`: the studio picks from its asset
 * library, the editor names project files. A texture's path, typed or dropped from the Content
 * Browser, as the Details panel's texture row takes it (`KindSections.tsx`).
 */
export function PictureField({
  label,
  value,
  hint,
  scId,
  disabled,
  onChange,
}: {
  label: string
  value: string | null
  /** What it is for, or while `disabled` what to do first. */
  hint: string
  scId: string
  disabled?: boolean
  onChange: (path: string | null) => void
}) {
  return (
    <div
      onDragOver={event => carriesAsset(event) && event.preventDefault()}
      onDrop={event => {
        if (disabled || draggedAssetType(event) !== 'texture') return
        event.preventDefault()
        // Read now, awaited after: a picture of the account's library comes down first.
        void droppedAsset(event).then(asset => asset && onChange(asset.id))
      }}
    >
      <TextField
        label={label}
        value={value ?? ''}
        hint={HINT_LEFT(hint)}
        scId={scId}
        disabled={disabled}
        onChange={path => onChange(path.trim() || null)}
      />
    </div>
  )
}
