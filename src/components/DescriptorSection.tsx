import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { fieldHintWord, type FieldWords } from '@/features/settings/fieldWords'
import type { FieldValue, PropertyField } from '@shared/domain/propertySpec'
import { PropertyClipboard, SectionClipboard } from './PropertyClipboard'
import { PropertyControl } from './PropertyControl'

export type DescriptorSectionProps = {
  title: string
  /** Handed to `PropertySection`: what this group of properties is for, under its heading. */
  description?: string
  fields: readonly PropertyField[]
  onChange: (name: string, value: FieldValue) => void
  /** Takes away the value of an `optional` field, which its reset asks for. */
  onClear?: (name: string) => void
  /** What this section is called in code, so each of its fields can be named from a script. */
  scId: string
  /** The rows read before the fields. */
  before?: ReactNode
  /** What the descriptor carries beyond its plain fields — a material's texture. */
  children?: ReactNode
  /** The bundle the labels are read from, completed by each field's own name. */
  labelPrefix?: string
  /** The bundle the explanations are read from, completed the same way. */
  hintPrefix?: string
  /** Where an explanation `hintPrefix` holds none of is read next: the engine field's own words. */
  engineWords?: FieldWords
  /** A button drawn at the end of one field's line. */
  actionFor?: (name: string) => ReactNode
  defaultOpen?: boolean
  /**
   * Several fields changed in one write — a section pasted whole, one undo step. Absent, the
   * section offers no Copy / Paste of its own: one paste field by field would be steps by the dozen.
   */
  onPatch?: (values: Record<string, FieldValue>) => void
}

/**
 * A descriptor, rendered — the studio's `DescriptorSection`: geometry, material, light and camera
 * differ only in which fields they list and which action they end up running. Each row carries
 * the sentence `hintPrefix` + its name explains it with, never its label again.
 */
export function DescriptorSection({
  title,
  description,
  fields,
  onChange,
  onClear,
  scId,
  before,
  children,
  labelPrefix = 'inspector.fields.',
  hintPrefix = 'inspector.fieldHints.',
  engineWords,
  actionFor,
  defaultOpen,
  onPatch,
}: DescriptorSectionProps) {
  const { t } = useTranslation()
  const section = (
    <PropertySection title={title} description={description} scId={scId} defaultOpen={defaultOpen}>
      {before}
      {fields.map(field => (
        <PropertyClipboard
          key={field.name}
          field={field}
          property={`${scId}.${field.name}`}
          onChange={value => {
            if (!field.blocked) onChange(field.name, value)
          }}
        >
          <PropertyControl
            field={field}
            // The name itself when no translation exists: a parameter under a raw key still says
            // more than one silently left out.
            label={t(`${labelPrefix}${field.words ?? field.name}`, field.name)}
            hint={
              t(`${hintPrefix}${field.words ?? field.name}`, { defaultValue: '' }) ||
              (engineWords && fieldHintWord(t, field.words ?? field.name, engineWords)) ||
              undefined
            }
            blocked={field.blocked && t(field.blocked)}
            onChange={value => onChange(field.name, value)}
            onClear={onClear && (() => onClear(field.name))}
            section={scId}
            action={actionFor?.(field.name)}
          />
        </PropertyClipboard>
      ))}
      {children}
    </PropertySection>
  )
  if (!onPatch) return section
  return (
    // A pasted section writes what it can: a row that waits takes no value, this way or another.
    <SectionClipboard fields={fields.filter(field => !field.blocked)} onPatch={onPatch}>
      {section}
    </SectionClipboard>
  )
}
