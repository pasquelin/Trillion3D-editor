import { useEffect, useRef, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import type { JobFailure } from '@shared/domain/failure'
import { DynamicForm } from '@/components/DynamicForm/DynamicForm'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Failure } from '@/components/Failure'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { PANEL_SCROLL } from '@/components/styles'
import { cn } from '@/helpers/cn'
import { failureMessageKey } from '@/services/failureMessage'
import { GeneratorFamily } from './GeneratorFamily'
import { GeneratorModel } from './GeneratorModel'
import { GeneratorOperation } from './GeneratorOperation'
import { GeneratorRun } from './GeneratorRun'
import { GeneratorSources } from './GeneratorSources'

type FormProps = ComponentProps<typeof DynamicForm>

type GeneratorFormProps = {
  capability: ComponentProps<typeof GeneratorOperation>['capability']
  onForce: ComponentProps<typeof GeneratorOperation>['onForce']
  model: ComponentProps<typeof GeneratorModel> | null
  descriptor: { pending: boolean; error: JobFailure | null; ready: boolean }
  sourcesInput: ComponentProps<typeof GeneratorSources>
  /** The generation this panel launched, followed by its own row. */
  runningId: string | null
  refusal?: string
  submitNote: FormProps['submitNote']
  /** Told when the form fails to draw, and when it is drawn again. */
  onFormFailed: (failed: boolean) => void
  /** Absent until a first model is read; kept, hidden, while the next one is. */
  form:
    | (Pick<FormProps, 'fields' | 'preset' | 'sources' | 'revision' | 'onValuesChange'> & {
        onSubmit: () => void
        busy: boolean
      })
    | undefined
}

/**
 * The panel's column in sections, top to bottom as AI Desktop Studio lays it: what, with what, then
 * run. Clipped sideways as every panel of property lines is: their end column bleeds into the room
 * kept for the scrollbar, and the panel must never scroll sideways.
 */
export function GeneratorForm(props: GeneratorFormProps) {
  const { t } = useTranslation()
  const modelId = props.model?.modelId ?? null
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <PropertySection title={t('generation.model')} scId="generation.model">
        <GeneratorFamily />
        <GeneratorOperation capability={props.capability} onForce={props.onForce} />
        {props.model && <GeneratorModel {...props.model} />}
        {/* Under the model they are about: the panel is not empty, the form is only not drawn. */}
        {modelId !== null && props.descriptor.pending && (
          <QuietNote>{t('collection.loading')}</QuietNote>
        )}
        {modelId !== null && props.descriptor.error !== null && (
          <QuietNote>{t(failureMessageKey(props.descriptor.error))}</QuietNote>
        )}
        {props.refusal && <QuietNote>{props.refusal}</QuietNote>}
      </PropertySection>
      <GeneratorSources {...props.sourcesInput} />
      <GeneratorRun jobId={props.runningId} />
      {/* 🛑 Hidden rather than unmounted while the next model is read: a form taken down lost
          what was typed, and the carry-over of what both models declare never ran. */}
      {props.form && (
        <div hidden={!props.descriptor.ready} className="contents">
          <ErrorBoundary
            fallback={retry => (
              <FormFailed
                fields={props.form?.fields}
                onRetry={retry}
                onFailed={props.onFormFailed}
              />
            )}
          >
            <DynamicForm
              {...props.form}
              submitNote={props.submitNote}
              submitLabel={t('actions.generate')}
              submitHint={t('actions.generateHint')}
            />
          </ErrorBoundary>
        </div>
      )}
    </div>
  )
}

/** The panel's own failure notice, told to the panel too: an agent waiting on the form is answered. */
function FormFailed({
  fields,
  onRetry,
  onFailed,
}: {
  fields: unknown
  onRetry: () => void
  onFailed: (failed: boolean) => void
}) {
  useEffect(() => {
    onFailed(true)
    return () => onFailed(false)
  }, [onFailed])
  // One model's crash is not the next one's: another model's fields draw the form again.
  const failedOn = useRef(fields)
  useEffect(() => {
    if (fields !== failedOn.current) onRetry()
  }, [fields, onRetry])
  return <Failure scope="panel" onRetry={onRetry} />
}
