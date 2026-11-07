import { useTranslation } from 'react-i18next'
import { act } from '@/core/actions/registry'
import { WindowNote } from '@/components/WindowNote'
import { objectSettingsOf, type Options } from './hlodModel'
import { ObjectPartitionFields } from './ObjectPartitionFields'
import { objectKeyOf, type ModelObject } from './sourceObjects'

type ModelObjectDetailsProps = {
  model: string
  node: ModelObject
  effective: Options
}

/**
 * One object of a model: its fields, each change `compile.setObjectSettings`, or a word when it is
 * a group, which holds no mesh of its own.
 */
export function ModelObjectDetails({ model, node, effective }: ModelObjectDetailsProps) {
  const { t } = useTranslation()
  if (!node.mesh) return <WindowNote>{t('compile.inspector.group')}</WindowNote>
  const key = objectKeyOf(node)
  return (
    <>
      {'index' in key && (
        <WindowNote>{t('compile.inspector.byIndex', { index: key.index })}</WindowNote>
      )}
      <ObjectPartitionFields
        effective={effective}
        own={objectSettingsOf(effective, key)}
        id="compile.object"
        Note={WindowNote}
        set={patch => act('compile.setObjectSettings', { model, ...key, ...patch })}
      />
    </>
  )
}
