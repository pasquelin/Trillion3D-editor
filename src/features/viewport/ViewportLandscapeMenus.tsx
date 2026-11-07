import { mdiLayersMinus, mdiLayersPlus } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { renderMenuRows } from '@/components/menuRows'
import { Separator } from '@/components/Separator'
import { useLandscapeAddRows, useLandscapeRemoveRows } from '@/features/landscape/LandscapeMenus'
import { tipFor } from '@/helpers/tooltip'

/**
 * Add and Remove in Landscape mode, at the foot of the column's tools: two menus of actions, the
 * studio's `MenuButton`, whose rows the Landscape mode itself declares (`LandscapeMenus.tsx`).
 */
export function ViewportLandscapeMenus() {
  const { t } = useTranslation()
  const addRows = useLandscapeAddRows()
  const removeRows = useLandscapeRemoveRows()
  return (
    <>
      <Separator orientation="horizontal" />
      <MenuButton
        icon={mdiLayersPlus}
        label={t('world.add')}
        description={t('sceneTools.landscapeAddHint')}
        tooltip={tipFor('vertical')}
        acts
        rowCount={addRows.length}
        opensOnClick
        rows={close => renderMenuRows(addRows, close)}
      />
      <MenuButton
        icon={mdiLayersMinus}
        label={t('world.remove')}
        description={t('sceneTools.landscapeRemoveHint')}
        tooltip={tipFor('vertical')}
        acts
        rowCount={removeRows.length}
        opensOnClick
        rows={close => renderMenuRows(removeRows, close)}
      />
    </>
  )
}
