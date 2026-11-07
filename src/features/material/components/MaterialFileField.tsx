import { mdiOpenInNew } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { LinkFieldActions } from '@/components/LinkField/LinkFieldActions'
import { LinkFieldSlot } from '@/components/LinkField/LinkFieldSlot'
import { QuietNote } from '@/components/QuietNote'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { fileChoice } from '@/features/content/FilePicture'
import { mountedAssetPicker } from '@/features/shell/assetPicker'
import { openDocument } from '@/features/shell/documents'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { useProjectPictures } from '@/hooks/useProjectPictures'
import { materialTypeAt, useOfMaterialTypes, type MaterialType } from '../useMaterialTypes'

const MATERIALS: readonly AssetType[] = ['material']

type MaterialFileFieldProps = {
  label: string
  /** What the slot does, in one sentence: the tooltip on its name. */
  hint: string
  /** The `.mtlx` it holds, or null. */
  value: string | null
  onChange: (path: string | null) => void
  /**
   * What the slot takes of what a `.mtlx` holds (`WEARABLE`, `CALLABLE`): nothing else is listed,
   * offered in the window or taken from a drop, since its action would refuse it.
   */
  takes: readonly MaterialType[]
  /** A file the list leaves out — an instance is never its own parent. */
  without?: string
  scId?: string
}

/**
 * A material file picked from the project's — the material slot of Details, built as
 * ADS's picture slot is: the list, the picker window, a drop from the Content Browser, a
 * double-click (or the button) that opens the chosen material in its editor.
 */
export function MaterialFileField({
  label,
  hint,
  value,
  onChange,
  takes,
  without,
  scId,
}: MaterialFileFieldProps) {
  const { t } = useTranslation()
  const listed = useProjectPictures(MATERIALS)
  const { kept, reading } = useOfMaterialTypes(listed, takes)
  const offered = useMemo(
    () => new Set(kept.map(option => option.id).filter(path => path !== without)),
    [kept, without],
  )
  const open = value ? () => openDocument('material', value) : undefined
  const calls = takes.includes('function')
  // Said once every file is read: a function on its way is not « none ».
  const noFunction = calls && !reading && offered.size === 0
  const noneLabel = calls ? t('material.noFunction') : t('material.noFile')
  const missingLabel = t('material.missingFile')
  // Kept while the list and the value hold: Details redraws on every frame a drag emits, and each
  // draw made a picture per material.
  const choices = useMemo(() => {
    // The file held keeps its name whatever it holds: « not found » of a file that is there would
    // be false, and its action refuses it if it is chosen again.
    const options = listed.filter(option => option.id === value || offered.has(option.id))
    const listedHeld = options.some(option => option.id === value)
    return [
      { value: '', label: noneLabel },
      ...(value !== null && !listedHeld ? [{ value, label: missingLabel, disabled: true }] : []),
      ...options.map(option => fileChoice(option.id, option.name)),
    ]
  }, [listed, offered, value, noneLabel, missingLabel])

  const browse = (): void => {
    const picker = mountedAssetPicker()
    if (!picker) return
    void picker({ accepts: MATERIALS, label, materialTypes: takes, without }).then(path => {
      if (path !== null) onChange(path)
    })
  }

  // The drag names the kind only: what the file holds is read once it lands.
  const drop = async (path: string): Promise<void> => {
    if (path === without) return
    const type = await materialTypeAt(path)
    if (type && takes.includes(type)) onChange(path)
  }

  return (
    <>
      <LinkFieldSlot accepts={MATERIALS} onDrop={asset => void drop(asset.id)} onDoubleClick={open}>
        <SelectField
          label={label}
          scId={scId}
          hint={HINT_LEFT(hint)}
          value={value ?? ''}
          options={choices}
          onChange={path => onChange(path === '' ? null : path)}
          actions={
            <>
              <ToolButton
                icon={mdiOpenInNew}
                label={t('material.openFile')}
                description={t('material.openFileHint')}
                tooltip={TIP_LEFT}
                variant="header"
                disabled={!open}
                onClick={() => open?.()}
              />
              <LinkFieldActions
                browse={{
                  label: t('material.browseFile'),
                  hint: t('material.browseFileHint'),
                  run: browse,
                }}
                clearLabel={t('material.clearFile')}
                emptyLabel={noneLabel}
                value={value}
                onClear={() => onChange(null)}
              />
            </>
          }
        />
      </LinkFieldSlot>
      {noFunction && <QuietNote>{t('material.noFunctionHint')}</QuietNote>}
    </>
  )
}
