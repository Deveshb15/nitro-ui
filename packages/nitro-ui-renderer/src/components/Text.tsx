import { Fragment, type ReactElement } from "react";
import { Label } from "../hybrids";
import { registerView } from "../ViewRegistry";
import { viewPropsSetters } from "../ViewPropSetters";
import type { FontAsset } from "../types/FontAsset";
import type { SharedViewProps } from "./View";
import { processColor, type ColorValue } from "../ColorValue";
import type { TextRun } from "../specs/Label.nitro";
import type { View } from "../specs/View.nitro";

/** A string, a nested {@linkcode Text}, a Fragment of these, or nothing. */
export type TextChild = string | ReactElement<TextProps> | boolean | null | undefined;
/** Text content: a child or a nested list of children, such as the result of `map`. */
export type TextChildren = TextChild | TextChildren[];

/** Line limit and iOS renderer of a {@linkcode Text} that can wrap. */
type LabelRendererProps = {
  /**
   * How iOS measures and draws the text. `label` is the default and supports every prop.
   * Android ignores it.
   * @platform iOS
   */
  iosRenderer?: "label";
  /** Maximum number of lines. Zero allows unlimited lines. Defaults to zero. */
  numberOfLines?: number;
};

/** Line limit and iOS renderer of a {@linkcode Text} drawn as a single line. */
type CoreTextRendererProps = {
  /**
   * Draws the text as one line in one style on iOS. It costs less to measure and draw than
   * `label`, most of all when the text changes often. Android ignores it.
   * @platform iOS
   */
  iosRenderer: "core-text";
  /** This renderer draws a single line, so the line limit must be 1. */
  numberOfLines: 1;
  /** This renderer draws a single style, so it takes no nested `Text`. */
  children?: string | string[];
  /** Not supported by this renderer. */
  textDecorationLine?: undefined;
  /** Not supported by this renderer. */
  onPress?: undefined;
};

/** Content and typography options for {@linkcode Text}. */
export type TextProps = Omit<SharedViewProps, "children"> &
  Partial<Pick<Label,
    "text" | "fontSize" | "fontWeight" |
    "lineHeight" | "textAlign" | "ellipsizeMode" | "textDecorationLine"
  >> & {
    /** Text color. Defaults to opaque black. */
    color?: ColorValue;
    /**
     * Label content. Nested `Text` elements become styled parts of this label and use
     * only their `color`, `fontWeight`, `textDecorationLine`, `onPress` and content.
     */
    children?: TextChildren;
    /** Called when this text is tapped. A nested `Text` responds only to taps on its own part. */
    onPress?: () => void;
    /** Font face imported from a .ttf or .otf file. Omit to use the system font. */
    font?: FontAsset;
  } & (LabelRendererProps | CoreTextRendererProps);

interface TextInteraction {
  /** The `isUserInteractionEnabled` prop, if set. */
  explicit: boolean | undefined;
  hasGestures: boolean;
  isPressable: boolean;
}

const textInteractions = new WeakMap<Label, TextInteraction>();

// UILabel ignores touches unless user interaction is enabled, so a Text with gestures or onPress enables it.
// An explicit isUserInteractionEnabled wins, in whichever order the props are applied.
function updateInteraction(view: Label, change: Partial<TextInteraction>) {
  const current = textInteractions.get(view) ?? { explicit: undefined, hasGestures: false, isPressable: false };
  const next: TextInteraction = { ...current, ...change };
  textInteractions.set(view, next);
  view.isUserInteractionEnabled = next.explicit ?? (next.hasGestures || next.isPressable);
}

interface StyledText {
  label: Label;
  content: TextChildren;
  onPress: (() => void) | undefined;
  /** The runs the label shows, or undefined while it shows plain text. */
  runs: TextRun[] | undefined;
}

// Only labels with nested Text or onPress are in here. Every other label just sets its text.
const styledTexts = new WeakMap<View, StyledText>();

function updateContent(label: Label, content: TextChildren, onPress: (() => void) | undefined): void {
  const previousRuns = styledTexts.get(label)?.runs;
  const parts: TextRun[] = [];
  collectRuns(content, { onPress: onPress }, parts);
  const runs = parts.some(isStyled) ? parts : undefined;
  if (runs === undefined) {
    label.text = parts.map((part) => part.text).join("");
    if (previousRuns !== undefined) label.runs = undefined;
  } else if (previousRuns === undefined || !areRunsEqual(runs, previousRuns)) {
    // Elements are new on every render. Equal runs would only rebuild the same native text.
    label.runs = runs;
  }
  if (runs === undefined && onPress === undefined) styledTexts.delete(label);
  else styledTexts.set(label, { label: label, content: content, onPress: onPress, runs: runs });
  if (runs !== undefined || previousRuns !== undefined) {
    updateInteraction(label, { isPressable: runs !== undefined && runs.some((run) => run.onPress !== undefined) });
  }
}

/** Releases the press callbacks of a deleted Text, which can capture the label that holds them. */
export function releaseTextRuns(view: View): void {
  const styled = styledTexts.get(view);
  if (styled === undefined) return;
  styled.label.runs = undefined;
  styledTexts.delete(view);
}

function areRunsEqual(runs: TextRun[], previous: TextRun[]): boolean {
  if (runs.length !== previous.length) return false;
  return runs.every((run, index) => {
    const other = previous[index];
    return other !== undefined && run.text === other.text && run.color === other.color &&
      run.fontWeight === other.fontWeight && run.textDecorationLine === other.textDecorationLine &&
      run.onPress === other.onPress;
  });
}

function collectRuns(content: TextChildren, style: Omit<TextRun, "text">, runs: TextRun[]): void {
  if (Array.isArray(content)) {
    for (const child of content) collectRuns(child, style, runs);
    return;
  }
  if (content === undefined || content === null || typeof content === "boolean") return;
  if (typeof content !== "object") {
    const text = String(content);
    if (text.length > 0) runs.push({ ...style, text: text });
    return;
  }
  if (content.type === Fragment) {
    collectRuns(content.props.children, style, runs);
    return;
  }
  if (content.type !== Text) {
    throw new Error("Text children must be strings, Fragments or Text elements from nitro-ui-renderer. A component that renders a Text cannot be nested.");
  }
  const { color, fontWeight, textDecorationLine, onPress, children, text } = content.props;
  const nestedStyle: Omit<TextRun, "text"> = {
    color: color === undefined ? style.color : processColor(color),
    fontWeight: fontWeight ?? style.fontWeight,
    textDecorationLine: textDecorationLine ?? style.textDecorationLine,
    onPress: onPress ?? style.onPress,
  };
  collectRuns(children ?? text, nestedStyle, runs);
}

function isStyled(run: TextRun): boolean {
  return run.color !== undefined || run.fontWeight !== undefined ||
    run.textDecorationLine !== undefined || run.onPress !== undefined;
}

function setContent(label: Label, content: TextChildren): void {
  const styled = styledTexts.get(label);
  if (styled === undefined && (content === undefined || typeof content === "string")) {
    label.text = content;
    return;
  }
  updateContent(label, content, styled?.onPress);
}

export const Text = registerView(
  "Text",
  (props) => new Label(props.iosRenderer),
  {
    ...viewPropsSetters,
    text: setContent,
    children: setContent,
    onPress(view, value) {
      updateContent(view, styledTexts.get(view)?.content ?? view.text, value);
    },
    color(view, value) { view.color = value === undefined ? 0x000000ff : processColor(value); },
    fontSize(view, value) { view.fontSize = value ?? 17; },
    fontWeight(view, value) { view.fontWeight = value ?? "regular"; },
    font(view, value) { view.font = value; },
    textAlign(view, value) { view.textAlign = value; },
    lineHeight(view, value) { view.lineHeight = value; },
    numberOfLines(view, value) { view.numberOfLines = value ?? 0; },
    ellipsizeMode(view, value) { view.ellipsizeMode = value ?? "tail"; },
    textDecorationLine(view, value) { view.textDecorationLine = value ?? "none"; },
    iosRenderer(view, value) {
      // The native label picks its renderer when it is created.
      if (__DEV__ && (value ?? "label") !== view.iosRenderer) {
        throw new Error(
          `Text cannot change iosRenderer from "${view.iosRenderer}" to "${value ?? "label"}" after it mounts. ` +
          "Give the Text a different key to create it again with the new renderer.",
        );
      }
    },
    isUserInteractionEnabled(view, value) {
      updateInteraction(view, { explicit: value });
    },
    gestureRecognizers(view, propValue) {
      updateInteraction(view, { hasGestures: propValue != null && propValue.length > 0 });
      // super:
      viewPropsSetters.gestureRecognizers?.(view, propValue)
    },
  },
);
