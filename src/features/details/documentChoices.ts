import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssetType } from '@shared/domain/asset'
import type { SelectOption } from '@/components/SelectField'
import { useProjectAssets } from '@/hooks/useProjectAssets'
import { documentStemOf } from '@/model/project'

type DocumentKind = Extract<AssetType, 'gui' | 'inputMap' | 'level'>

/** The choice standing for « no file »: a scene's « none », an editor's « last opened ». */
export const NO_FILE = ''

/** A file chosen, or none: what a row writes. */
export const fileOrNone = (choice: string): string | null => (choice === NO_FILE ? null : choice)

/**
 * One of the project's documents as a choice of a select: the files of the kind named by their
 * stem, as the Content Browser names them (`HUD` for `GUI/HUD.ui.json`), `none` first where the
 * row may hold nothing, and a file held but gone named as such rather than shown blank.
 */
export function useDocumentChoices(
  kind: DocumentKind,
  held: string | null,
  none?: string,
): SelectOption<string>[] {
  const { t } = useTranslation()
  const paths = useProjectAssets(kind)
  return useMemo(
    () => [
      ...(none === undefined ? [] : [{ value: NO_FILE, label: none }]),
      ...paths.map(path => ({ value: path, label: documentStemOf(path) })),
      ...(held && !paths.includes(held)
        ? [
            {
              value: held,
              label: t('details.fileMissing', { name: documentStemOf(held) }),
              disabled: true,
            },
          ]
        : []),
    ],
    [paths, held, none, t],
  )
}
