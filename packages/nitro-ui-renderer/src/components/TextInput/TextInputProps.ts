import type { RefAttributes } from 'react'
import type { TextInput } from '../../specs/TextInput/TextInput.nitro'
import type { TextInputChange } from '../../specs/TextInput/TextInputChange'
import type { TextInputEdit } from '../../specs/TextInput/TextInputEdit'
import type { SharedViewProps } from '../View'

/** Props for the TextInput component. The ref exposes the native {@linkcode TextInput}. */
export type TextInputProps = Omit<SharedViewProps, 'children'> & RefAttributes<TextInput> & {
  /** Accepts newlines and scrolls vertically. Cannot change without a new React key. @default false */
  multiline?: boolean
  /** The text displayed while empty. */
  placeholder?: string
  /** Reports native text or marked-text changes, including provisional keyboard input. */
  onTextChanged?: (change: TextInputChange) => void
  /** Reports native selection or marked-text changes, including changes without a text edit. */
  onSelectionChanged?: (change: TextInputChange) => void
  /**
   * Focuses the input when it mounts, once it is in a window. Later changes are ignored.
   * @default false
   */
  autoFocus?: boolean
  /** The initial text. Later changes are ignored. @default '' */
  defaultValue?: string
  /**
   * Returns the accepted text synchronously: proposedText accepts, text rejects,
   * and another string transforms. Omission accepts native edits.
   * Provisional composition is left untouched; the completed text is evaluated on confirmation.
   * Programmatic setText calls bypass this callback. Do not mutate the input inside it.
   */
  onBeforeTextChange?: (edit: TextInputEdit) => string
}
