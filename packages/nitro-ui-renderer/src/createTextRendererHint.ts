import { Platform } from "nitro-ui-core";
import type { View } from "./specs/View.nitro";
import type { ReconcilerProps } from "./types/NitroUIReconcilerHostConfig";

const KEEP_DEFAULT = 'Set iosRenderer="label" to keep the default renderer and silence this hint.';
const MAX_QUOTED_LENGTH = 40;

type HintKind = "renderer" | "single-line";

type TrackedText = {
  props: ReconcilerProps;
  kind: HintKind;
  owner: string | undefined;
  /** Hints with the same key are reported once. */
  key: string;
};

/**
 * Suggests the `core-text` iOS renderer for a `Text` that renders a single line with the default one.
 * Development builds on iOS only. Each owner component is reported once per kind of hint.
 */
export function createTextRendererHint() {
  if (!__DEV__ || Platform.OS !== "ios") {
    return undefined;
  }
  const tracked = new Map<View, TrackedText>();
  const reported = new Set<string>();

  /** Remembers a `Text` that this commit created or updated. `fiber` is React's handle for it. */
  function track(view: View, props: ReconcilerProps, fiber: unknown) {
    tracked.delete(view);
    const kind = getHintKind(props);
    if (kind === undefined) {
      return;
    }
    const owner = getOwnerName(fiber, props.children);
    const key = `${kind}:${owner ?? ""}`;
    if (reported.has(key)) {
      return;
    }
    tracked.set(view, { props: props, kind: kind, owner: owner, key: key });
  }

  /** Reports the tracked `Text` views. Call it after layout, when their frames are final. */
  function report() {
    for (const [view, text] of tracked) {
      if (reported.has(text.key)) {
        continue;
      }
      const message = getMessage(view, text);
      if (message === undefined) {
        continue;
      }
      reported.add(text.key);
      console.warn(message);
    }
    tracked.clear();
  }

  return { track: track, report: report };
}

/** The hint a `Text` with these props can get, before its size is known. */
function getHintKind(props: ReconcilerProps): HintKind | undefined {
  if (props.iosRenderer !== undefined) {
    // The app chose a renderer for this Text.
    return undefined;
  }
  if (props.textDecorationLine !== undefined || props.onPress !== undefined || !isPlainText(props.children)) {
    // `core-text` doesn't take these.
    return undefined;
  }
  const lines = props.numberOfLines;
  if (lines === 1) {
    return "renderer";
  }
  if (lines === undefined || lines === 0) {
    return "single-line";
  }
  // The app set a higher line limit, so it expects this text to wrap.
  return undefined;
}

function isPlainText(children: unknown): boolean {
  if (Array.isArray(children)) return children.every((child) => typeof child === "string");
  return children === undefined || typeof children === "string";
}

function getMessage(view: View, text: TrackedText): string | undefined {
  const subject = text.owner === undefined ? "A Text" : `A Text in ${text.owner}`;
  const content = getContent(text.props);
  if (text.kind === "renderer") {
    const quoted = content === undefined ? "" : ` (${quote(content)})`;
    return (
      `[Text] ${subject}${quoted} sets numberOfLines={1} with the default iOS renderer. ` +
      `Add iosRenderer="core-text" to measure and draw it faster on iOS. ${KEEP_DEFAULT}`
    );
  }
  if (content === undefined || getLineCount(view) !== 1) {
    return undefined;
  }
  return (
    `[Text] ${subject} fits on one line: ${quote(content)}. ` +
    `If it never needs to wrap, set numberOfLines={1} and iosRenderer="core-text" ` +
    `to measure and draw it faster on iOS. ${KEEP_DEFAULT}`
  );
}

function quote(content: string): string {
  if (content.length <= MAX_QUOTED_LENGTH) {
    return JSON.stringify(content);
  }
  const start = content.slice(0, MAX_QUOTED_LENGTH);
  return JSON.stringify(`${start}...`);
}

function getContent(props: ReconcilerProps): string | undefined {
  const children = props.children;
  if (typeof children === "string") {
    return children;
  }
  if (Array.isArray(children)) {
    const parts: unknown[] = children;
    return parts.join("");
  }
  const text = props.text;
  if (typeof text === "string") {
    return text;
  }
  return undefined;
}

/** Lines the native label laid the text out in, or undefined for a view that is not a label. */
function getLineCount(view: View): number | undefined {
  if (!("lineCount" in view)) {
    return undefined;
  }
  const lineCount = view.lineCount;
  return typeof lineCount === "number" ? lineCount : undefined;
}

// React only sets these fields in development builds.
function getOwnerName(fiber: unknown, children: unknown): string | undefined {
  let owner = getOwner(fiber);
  if (children !== undefined) {
    // A component that hands its own children to the Text is a wrapper around it.
    // The component that renders the wrapper is the one that can change the props.
    let next = getOwner(owner);
    while (next !== undefined && isRecord(owner) && isRecord(owner.memoizedProps) && owner.memoizedProps.children === children) {
      owner = next;
      next = getOwner(owner);
    }
  }
  if (owner === undefined) {
    return undefined;
  }
  return getComponentName(owner.type) ?? getNonEmptyString(owner.name);
}

function getOwner(fiber: unknown): Record<string, unknown> | undefined {
  if (!isRecord(fiber)) {
    return undefined;
  }
  const owner = fiber._debugOwner;
  return isRecord(owner) ? owner : undefined;
}

function getComponentName(type: unknown): string | undefined {
  if (typeof type === "function") {
    if ("displayName" in type) {
      const displayName = getNonEmptyString(type.displayName);
      if (displayName !== undefined) {
        return displayName;
      }
    }
    return getNonEmptyString(type.name);
  }
  if (!isRecord(type)) {
    return undefined;
  }
  // memo() and forwardRef() wrap the component function.
  return getNonEmptyString(type.displayName) ?? getComponentName(type.type) ?? getComponentName(type.render);
}

function getNonEmptyString(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
