import type { ComponentProps } from 'react'
import { cn } from '@/helpers/cn'
import { windowFieldHandle, type ScHandle } from './scHandle'
import { FIELD_BOX } from './styles'

export type InputProps = ComponentProps<'input'> & ScHandle

/**
 * A value one TYPES: a name, a path, a number, a search. Every text field of the studio and of
 * the windows goes through it, in the box a slider row wears too (`FIELD_BOX`). What a host adds
 * is the room INSIDE the field — the inset a magnifier takes, the coloured start border of an axis.
 */
export function Input({ className, ref, 'data-sc': sc, ...rest }: InputProps) {
  return (
    <input
      ref={ref}
      data-sc={windowFieldHandle(sc)}
      className={cn(FIELD_BOX, className)}
      {...rest}
    />
  )
}
