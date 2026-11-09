import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { compiledModelOf } from '@/features/compile/compiledModelOf'
import { isFinal, useNewestCompile, type CompileJobState } from '@/features/compile/compileStore'
import { stepProgress } from '@/features/compile/jobProgress'
import { KIND_ICON } from '@/features/content/kindStyle'
import { modelTabBecomesCharacter } from '@/features/shell/documents'

/**
 * What the tab says at each step of the compile it waits on, the steps of the Compilation window.
 * The others, and a compile not started yet, say it compiles.
 */
const STEP: Partial<Record<CompileJobState, string>> = {
  reading: 'documents.model.reading',
  uploading: 'documents.model.uploading',
  queued: 'documents.model.queued',
  writing: 'documents.model.writing',
}

/**
 * A 3D model opened by its source file, for as long as its compile lasts: the engine draws compiled
 * models only. The compile its download started is waited for, or one is started; then its tab
 * gives way to the character tab, where a model is looked at. Nothing joins the scene. Meanwhile it
 * shows how far that compile has gone, as the Compilation window does.
 */
export function ModelDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  const job = useNewestCompile(path)
  // One that has ended has nothing more to show: the tab gives way, or says it did not compile.
  const running = !failed && job && !isFinal(job) ? job : null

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

  const message = failed
    ? 'documents.model.notCompiled'
    : ((running && STEP[running.state]) ?? 'documents.model.compiling')
  return (
    <EmptyState
      icon={KIND_ICON.model}
      message={t(message)}
      progress={running ? stepProgress(running)?.ratio : undefined}
    />
  )
}
