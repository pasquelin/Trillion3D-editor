import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { compiledModelOf } from '@/features/compile/compiledModelOf'
import { KIND_ICON } from '@/features/content/kindStyle'
import { modelTabBecomesCharacter } from '@/features/shell/documents'

/**
 * A 3D model opened by its source file, for as long as its compile lasts: the engine draws compiled
 * models only. The compile its download started is waited for, or one is started; then its tab
 * gives way to the character tab, where a model is looked at. Nothing joins the scene.
 */
export function ModelDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let gone = false
    void compiledModelOf(path)
      .catch(() => null)
      .then(manifest => {
        if (gone) return
        if (manifest) modelTabBecomesCharacter(path, manifest)
        else setFailed(true)
      })
    return () => {
      gone = true
    }
  }, [path])

  return (
    <EmptyState
      icon={KIND_ICON.model}
      message={t(failed ? 'documents.model.notCompiled' : 'documents.model.compiling')}
    />
  )
}
