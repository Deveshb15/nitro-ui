import { Android, iOS } from 'nitro-core'
import type { View } from './View.nitro'

export * from '#nitro/Label'

/** System font weights accepted by {@linkcode Label.fontWeight}. */
export type FontWeight = 'regular' | 'medium' | 'semibold' | 'bold'
/** Line-limit truncation modes accepted by {@linkcode Label.ellipsizeMode}. */
export type EllipsizeMode = 'tail' | 'clip'
/** Horizontal alignment relative to the view's layout direction. */
export type TextAlignment = 'start' | 'center' | 'end' | 'justify'
/** A line drawn under or through text. */
export type TextDecorationLine = 'none' | 'underline' | 'strikethrough'

/** A styled range of a label's text. Unset fields use the label's values. */
export interface TextRun {
  text: string
  /** Text color as 0xRRGGBBAA. */
  color?: number
  /** System font weight. Ignored when the label uses a font asset. */
  fontWeight?: FontWeight
  textDecorationLine?: TextDecorationLine
  /** Called when this run is tapped. */
  onPress?: () => void
}

@Android({
  language: 'kotlin',
  implementation: { className: 'HybridLabel' },
})
@iOS({
  language: 'swift',
  implementation: {
    className: 'HybridLabel',
  },
})
export declare class Label extends View {
  public constructor()

  text?: string
  /** Text color as 0xRRGGBBAA. Defaults to opaque black. */
  color: number
  /** Positive text size, in points on iOS and scaled pixels on Android. Defaults to 17. */
  fontSize: number
  /** System font weight. Non-regular weights require Android 9+. Defaults to regular. */
  fontWeight: FontWeight
  /**
   * Resource identifier from an imported .ttf or .otf file.
   * The font file determines its weight. An unknown asset throws on update.
   * Removing this property selects the system font.
   */
  font?: string
  /** Positive line spacing in the same units as fontSize. Undefined uses the font's metrics. */
  lineHeight?: number
  /** Paragraph alignment inside the label. Undefined preserves native text alignment. */
  textAlign?: TextAlignment
  /** Maximum number of lines. Zero allows unlimited lines. Defaults to zero. */
  numberOfLines: number
  /** Truncation at the line limit. Defaults to tail. */
  ellipsizeMode: EllipsizeMode
  /** A line drawn under or through the text. Defaults to none. */
  textDecorationLine: TextDecorationLine
  /** Styled runs shown in order. When set, they replace {@linkcode Label.text}. */
  runs?: TextRun[]
}
