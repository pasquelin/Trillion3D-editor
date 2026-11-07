import { zodResolver } from '@hookform/resolvers/zod'
import { mdiCreationOutline } from '@mdi/js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import type { FieldDescriptor } from '@shared/domain/model'
import {
  buildBody,
  defaultValues,
  groupFields,
  presetTaken,
  type FormRebuild,
  type FormValues,
} from '@/helpers/dynamicForm'
import { buildSchema } from '@/helpers/dynamicFormSchema'
import { sameValues } from '@/helpers/objects'
import { ADVANCED_GROUP } from '@/services/provider/schema'
import { PANEL_FOOT } from '../styles'
import { useModelText } from '@/hooks/useModelText'
import { Button } from '../Button'
import { EmptyState } from '../EmptyState'
import { PropertySection } from '../PropertySection'
import { DynamicFormControl } from './DynamicFormControl'
import { HINT_TOP } from '@/helpers/tooltip'

export type DynamicFormProps = {
  fields: readonly FieldDescriptor[]
  /**
   * Absent where the form is not run but read into something — parameters kept for a caller that
   * submits later. The button then has nothing to say and is not drawn.
   */
  onSubmit?: (body: FormValues) => void
  submitLabel?: string
  /** What the submit label does not say. Required with it: a form's one action is the one
   * nobody should have to press to find out about. */
  submitHint?: string
  /** Beside the label on the button, for what the form costs. Absent draws nothing. */
  submitNote?: string
  /**
   * The body as it stands, on every edit. A subscription rather than a watched value: rendering
   * on each keystroke would redraw every field of the form.
   */
  onValuesChange?: (body: FormValues) => void
  busy?: boolean
  /**
   * Values to open on, over each field's own default. What "regenerate with these parameters"
   * hands in; keys the model never declared are ignored, since a set kept from another model
   * would reach fields that do not exist. Each value is taken once: a build of the form takes
   * again only what changed since the last one.
   */
  preset?: FormValues
  /**
   * The half of `preset` the CONTEXT fills and takes back — a picture selected in the Content
   * Browser. Kept apart because it is the half that may vanish under the person's hand: a value
   * it stopped naming is dropped rather than carried, so withdrawing a source really leaves the
   * form. The rest of the preset carries as § 22 asks.
   */
  sources?: FormValues
  /**
   * Moved by a caller that hands the preset over AGAIN on purpose — an agent preparing the form
   * once more: every preset value is then taken anew, the same as before or not. The sources are
   * no part of it: they follow what the workspace offers.
   */
  revision?: number
}

/** What the last build was handed, for the next one to tell typing from filling. */
type LastBuild = Omit<FormRebuild, 'carried'> & { revision?: number }

/**
 * Renders a form from the descriptors a model published, each field by the editor's own control
 * for its kind. Nothing about any particular model appears here: writing a form by hand for a
 * given model is a bug, not a shortcut.
 */
export function DynamicForm({
  fields,
  onSubmit,
  submitLabel,
  submitHint,
  submitNote,
  onValuesChange,
  busy = false,
  preset,
  sources,
  revision,
}: DynamicFormProps) {
  const { t } = useTranslation()
  // How many times each group was refused, which is what draws it anew and open (see below).
  const [reopened, setReopened] = useState<Readonly<Record<string, number>>>({})
  const say = useModelText()
  const schema = useMemo(() => buildSchema(fields), [fields])
  // Read once, as the form is made: every later build goes through the effect below.
  const [initial] = useState(() => defaultValues(fields, preset, undefined, sources))
  // Not `useLatest`, which answers with the current render: this is read before it is written,
  // in the same effect, and a ref answering this render would compare it to itself.
  const last = useRef<LastBuild>({})
  // The knobs most generations never touch last, wherever the model declared them.
  const groups = useMemo(() => {
    const grouped = groupFields(fields)
    return [
      ...grouped.filter(([group]) => group !== ADVANCED_GROUP),
      ...grouped.filter(([group]) => group === ADVANCED_GROUP),
    ]
  }, [fields])

  const { control, handleSubmit, watch, getValues, reset } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: initial,
  })

  /**
   * § 22: switching model keeps what the two have in common and drops the rest. `getValues()` is
   * read INSIDE the effect, so it still answers with the form the previous descriptor built —
   * `initial` above cannot see it, being computed during the render that already has the new
   * fields.
   */
  useEffect(() => {
    const again = revision !== last.current.revision
    const taken = again ? undefined : last.current.taken
    const carried = getValues()
    const next = defaultValues(
      fields,
      preset,
      { carried, sources: last.current.sources, taken },
      sources,
    )
    // A click that changes nothing in this form is no reason to redraw every row.
    if (!sameValues(next, carried)) reset(next)
    // Kept across builds: another operation's form, and back, must not bring a taken value back.
    last.current = { sources, taken: { ...taken, ...presetTaken(fields, preset) }, revision }
  }, [fields, preset, sources, revision, getValues, reset])

  // Subscribed, not rendered: `watch(callback)` reports every edit without making this component
  // a listener of its own form. The body is built the same way submitting builds it, so what is
  // priced is what would be sent.
  useEffect(() => {
    if (!onValuesChange) return

    onValuesChange(buildBody(fields, getValues()))
    const subscription = watch(current => onValuesChange(buildBody(fields, current)))
    return () => subscription.unsubscribe()
  }, [fields, getValues, onValuesChange, watch])

  if (fields.length === 0) {
    return <EmptyState icon={mdiCreationOutline} message={t('generation.noParameter')} />
  }

  const titleOf = (group: string): string => {
    if (group === ADVANCED_GROUP) return t('generation.advanced')
    return group ? say(group) : t('generation.parameters')
  }

  return (
    <form
      onSubmit={event =>
        void handleSubmit(
          submitted => onSubmit?.(buildBody(fields, submitted)),
          // A refused value folded out of sight would leave the button doing nothing, unsaid.
          errors =>
            setReopened(held => {
              const next = { ...held }
              for (const [group, inGroup] of groups) {
                if (inGroup.some(({ key }) => key in errors)) next[group] = (held[group] ?? 0) + 1
              }
              return next
            }),
        )(event)
      }
    >
      {groups.map(([group, inGroup]) => {
        const refusals = reopened[group] ?? 0
        return (
          // Mounted afresh by a refusal: a section takes its `defaultOpen` once, and this is the
          // way the Details' search opens theirs. Folded by default — § 14: seed, steps, sides and
          // guidance are not what most generations are about, and a panel that shows everything
          // shows nothing.
          <PropertySection
            key={`${group}:${refusals}`}
            title={titleOf(group)}
            scId={`generation.${group || 'parameters'}`}
            defaultOpen={group !== ADVANCED_GROUP || refusals > 0}
          >
            {inGroup.map(field => (
              <DynamicFormControl key={field.key} field={field} control={control} />
            ))}
          </PropertySection>
        )
      })}

      {/* 🛑 STUCK to the foot of the scroller, never carried down the page by the fields above:
          a model declaring a dozen of them pushed the one button this form has out of sight, and
          a generation nobody can start is a panel that does nothing. */}
      {submitLabel !== undefined && (
        <div className={PANEL_FOOT}>
          <Button
            type="submit"
            variant="primary"
            className="w-full"
            {...(submitHint ? HINT_TOP(submitHint) : {})}
            disabled={busy}
          >
            {submitLabel}
            {/* Spaced here rather than by a gap on the button: every tool button is built on the
                same base, and most of them are an icon beside a word. Set apart by its SIZE
                alone — an `opacity-70` read 3.03:1 on the accent, and this is a price. */}
            {submitNote && <span className="text-tiny ms-1.5">{submitNote}</span>}
          </Button>
        </div>
      )}
    </form>
  )
}
