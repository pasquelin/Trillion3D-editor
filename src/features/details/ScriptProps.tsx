import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { scriptPropsOf } from '@/features/code/projectScripts'
import type { Component, JsonValue } from '@/model/level'
import { SCRIPT_SOURCE } from '@/runtime/scriptProps'
import { ComponentField, propReset } from './ComponentField'
import { componentBlocked } from './componentNeeds'

export type ScriptPropsProps = {
  component: Component
  onChange: (key: string, value: JsonValue) => void
}

type Declared = { source: string; props: Record<string, JsonValue> }

/**
 * The settings a script declares in `defineScript({ props })` — the studio's `ScriptProps`: the
 * rows come from the FILE, the component carries only the values. A value the component holds
 * that the file no longer declares is still drawn after them: an agent's setting is never hidden.
 */
export function ScriptProps({ component, onChange }: ScriptPropsProps) {
  const { t } = useTranslation()
  const source =
    typeof component.props[SCRIPT_SOURCE] === 'string' ? component.props[SCRIPT_SOURCE] : ''
  const [declared, setDeclared] = useState<Declared>({ source: '', props: {} })

  useEffect(() => {
    if (source === '') return
    let live = true
    void scriptPropsOf(source).then(props => {
      if (live) setDeclared({ source, props })
    })
    return () => {
      live = false
    }
  }, [source])

  // What was read for ANOTHER file is not this one's: a swapped script shows only its values
  // until its own declaration arrives.
  const defaults = declared.source === source ? declared.props : {}
  const keys = [
    ...Object.keys(defaults),
    ...Object.keys(component.props).filter(key => key !== SCRIPT_SOURCE && !(key in defaults)),
  ]

  return (
    <>
      {keys.map(key => {
        const fallback = defaults[key]
        const value = component.props[key] ?? fallback ?? null
        return (
          <ComponentField
            key={key}
            value={value}
            label={key}
            hint={
              fallback === undefined
                ? t('game.fieldHints.script.undeclared')
                : t('game.fieldHints.script.prop', { name: key, value: JSON.stringify(fallback) })
            }
            scId={`components.${component.id}.props.${key}`}
            fallback={fallback}
            blocked={componentBlocked(t, component, key)}
            onReset={propReset(value, fallback, next => onChange(key, next))}
            onChange={next => onChange(key, next)}
          />
        )
      })}
    </>
  )
}
