import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import { AssetField } from '@/components/AssetField/AssetField'
import { QuietNote } from '@/components/QuietNote'
import { HINT_LEFT } from '@/helpers/tooltip'
import { useProjectAssets } from '@/hooks/useProjectAssets'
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
 * A material file picked from the project's, on the editor's one asset field: only the files
 * holding what the slot takes (`useOfMaterialTypes`), a drop read for its type once it lands, and
 * a word when the project holds no function a call could name.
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
  const listed = useProjectAssets(...MATERIALS)
  const options = useMemo(() => listed.map(id => ({ id })), [listed])
  const { kept, reading } = useOfMaterialTypes(options, takes)
  // The file held keeps its name whatever it holds: « not found » of a file that is there would
  // be false, and its action refuses it if it is chosen again. Kept while the list and the value
  // hold: Details redraws on every frame a drag emits.
  const files = useMemo(() => {
    const taken = new Set(kept.map(option => option.id))
    return listed.filter(path => path === value || taken.has(path))
  }, [kept, listed, value])
  const left = useMemo(() => (without ? [without] : undefined), [without])
  const calls = takes.includes('function')
  // Said once every file is read: a function on its way is not « none ».
  const noFunction = calls && !reading && kept.every(option => option.id === without)

  // The drag names the kind only: what the file holds is read once it lands.
  const drop = async (path: string): Promise<void> => {
    if (path === without) return
    const type = await materialTypeAt(path)
    if (type && takes.includes(type)) onChange(path)
  }

  return (
    <>
      <AssetField
        label={label}
        scId={scId}
        hint={HINT_LEFT(hint)}
        accepts={MATERIALS}
        files={files}
        without={left}
        value={value}
        emptyLabel={calls ? t('material.noFunction') : t('material.noFile')}
        onChange={onChange}
        onDropAsset={asset => void drop(asset.id)}
      />
      {noFunction && <QuietNote>{t('material.noFunctionHint')}</QuietNote>}
    </>
  )
}
