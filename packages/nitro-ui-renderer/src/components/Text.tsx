import type { ReactElement, RefAttributes } from "react";
import { Label } from "../hybrids";
import { registerView } from "../ViewRegistry";
import { viewPropsSetters } from "../ViewPropSetters";
import type { FontAsset } from "../types/FontAsset";
import type { SharedViewProps } from "./View";
import { processColor, type ColorValue } from "../ColorValue";
import type { FontWeight, TextDecorationLine, TextRun } from "../specs/Label.nitro";
import type { View } from "../specs/View.nitro";

/** A string, a nested {@linkcode Text}, or nothing. Nested Text renders as a styled run. */
export type TextChild = string | ReactElement<TextProps> | false | null | undefined;
/** Text content: a child or a nested list of children, such as the result of `map`. */
export type TextChildren = TextChild | TextChildren[];

/** Content and typography options for {@linkcode Text}. */
export type TextProps = Omit<SharedViewProps, "children"> &
  RefAttributes<Label> &
  Partial<Pick<Label,
    "text" | "fontSize" | "fontWeight" |
    "lineHeight" | "textAlign" | "numberOfLines" | "ellipsizeMode" | "textDecorationLine"
  >> & {
    /** Text color. Defaults to opaque black. */
    color?: ColorValue;
    /**
     * Label content. Nested `Text` elements become styled runs inside this label and use
     * only their `color`, `fontWeight`, `textDecorationLine`, `onPress` and children.
     */
    children?: TextChildren;
    /** Font face imported from a .ttf or .otf file. Omit to use the system font. */
    font?: FontAsset;
    /** Called when this text is tapped. A nested `Text` passes it to its run. */
    onPress?: () => void;
  };

/** Props for the internal Text host. */
export type TextHostProps = Omit<TextProps, "children" | "onPress"> & {
  children?: string | string[];
  runs?: TextRun[];
};

const TextHost = registerView(
  "Text",
  () => new Label(),
  {
    ...viewPropsSetters,
    text: (view, newText) => {
      view.text = newText;
    },
    children: (view, childrenAsText) => {
      let text = childrenAsText;
      if (Array.isArray(text)) {
        text = text.join('');
      }
      view.text = text;
    },
    runs(view, value, previousValue) {
      if (value !== undefined && previousValue !== undefined && areRunsEqual(value, previousValue)) return;
      view.runs = value;
      if (value === undefined) labelsWithRuns.delete(view);
      else labelsWithRuns.set(view, view);
    },
    // UILabel ignores touches by default, so removing interaction restores that default.
    isUserInteractionEnabled(view, value) { view.isUserInteractionEnabled = value ?? false; },
    color(view, value) { view.color = value === undefined ? 0x000000ff : processColor(value); },
    fontSize(view, value) { view.fontSize = value ?? 17; },
    fontWeight(view, value) { view.fontWeight = value ?? "regular"; },
    font(view, value) { view.font = value; },
    textAlign(view, value) { view.textAlign = value; },
    lineHeight(view, value) { view.lineHeight = value; },
    numberOfLines(view, value) { view.numberOfLines = value ?? 0; },
    ellipsizeMode(view, value) { view.ellipsizeMode = value ?? "tail"; },
    textDecorationLine(view, value) { view.textDecorationLine = value ?? "none"; },
  },
);

// Run callbacks can capture their label, so deletion releases them like gesture callbacks.
const labelsWithRuns = new WeakMap<View, Label>();

/** Releases the run callbacks of a deleted Text. */
export function releaseTextRuns(view: View): void {
  const label = labelsWithRuns.get(view);
  if (label === undefined) return;
  label.runs = undefined;
  labelsWithRuns.delete(view);
}

// New run objects on every render would otherwise rebuild the native text each time.
function areRunsEqual(runs: TextRun[], previous: TextRun[]): boolean {
  if (runs.length !== previous.length) return false;
  return runs.every((run, index) => {
    const other = previous[index];
    return other !== undefined && run.text === other.text && run.color === other.color &&
      run.fontWeight === other.fontWeight && run.textDecorationLine === other.textDecorationLine &&
      run.onPress === other.onPress;
  });
}

type RunStyle = {
  color?: number;
  fontWeight?: FontWeight;
  textDecorationLine?: TextDecorationLine;
  onPress?: () => void;
};

function collectRuns(children: TextChildren, style: RunStyle, runs: TextRun[]): void {
  if (Array.isArray(children)) {
    for (const child of children) collectRuns(child, style, runs);
    return;
  }
  if (children === undefined || children === null || children === false) return;
  if (typeof children === "string") {
    if (children.length > 0) runs.push({ ...style, text: children });
    return;
  }
  if (children.type !== Text) {
    throw new Error("Text children must be strings or Text elements from nitro-ui-renderer. Components that wrap Text cannot be nested.");
  }
  const { color, fontWeight, textDecorationLine, onPress } = children.props;
  const nestedStyle: RunStyle = {
    color: color === undefined ? style.color : processColor(color),
    fontWeight: fontWeight ?? style.fontWeight,
    textDecorationLine: textDecorationLine ?? style.textDecorationLine,
    onPress: onPress ?? style.onPress,
  };
  collectRuns(children.props.children ?? children.props.text, nestedStyle, runs);
}

function isStyled(run: TextRun): boolean {
  return run.color !== undefined || run.fontWeight !== undefined ||
    run.textDecorationLine !== undefined || run.onPress !== undefined;
}

/**
 * A native label. Nested `Text` children render as styled runs in the same paragraph,
 * so they keep native line breaking and read as one element to screen readers.
 */
export function Text(props: TextProps) {
  const { children, onPress, isUserInteractionEnabled, ...hostProps } = props;
  const hasGestures = props.gestureRecognizers != null;
  if (onPress === undefined && (typeof children === "string" || children == null || children === false)) {
    const interactive = isUserInteractionEnabled ?? (hasGestures ? true : undefined);
    return <TextHost {...hostProps} isUserInteractionEnabled={interactive}>{children || undefined}</TextHost>;
  }
  const runs: TextRun[] = [];
  collectRuns(children ?? props.text, { onPress: onPress }, runs);
  if (!runs.some(isStyled)) {
    // Plain strings, including unstyled nested Text, stay a single string.
    const text = runs.map((run) => run.text).join("");
    const interactive = isUserInteractionEnabled ?? (hasGestures ? true : undefined);
    return <TextHost {...hostProps} isUserInteractionEnabled={interactive}>{text}</TextHost>;
  }
  const pressable = runs.some((run) => run.onPress !== undefined);
  // UILabel ignores touches unless user interaction is enabled.
  const interactive = isUserInteractionEnabled ?? (hasGestures || pressable ? true : undefined);
  return <TextHost {...hostProps} isUserInteractionEnabled={interactive} runs={runs} />;
}
