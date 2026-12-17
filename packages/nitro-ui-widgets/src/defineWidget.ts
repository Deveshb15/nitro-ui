import { createSwiftUITree, type SwiftUITree } from 'nitro-ui-swiftui'
import type { WidgetColor } from './components'
import type { JSXElement } from './jsx-runtime'
import type { WidgetContext, WidgetFamily, WidgetTimeline } from './specs/WidgetProvider.nitro'

export interface TimelineEntry<T> {
  date: Date
  data: T
  /**
   * The URL the app opens when the widget is tapped while this entry shows, such as `myapp://events/42`.
   * Without one, a tap opens the app.
   */
  url?: string
}

export interface Timeline<T> {
  entries: ReadonlyArray<TimelineEntry<T>>
  /** When WidgetKit should ask for the next timeline. */
  refresh: 'atEnd' | 'never' | Date
}

export interface WidgetDefinition<T> {
  /** A stable identifier. Changing it removes the widget from home screens. */
  kind: string
  displayName: string
  description: string
  families: ReadonlyArray<WidgetFamily>
  background?: WidgetColor
  /** Data for the redacted placeholder and the gallery. Must not need I/O. */
  placeholder: T
  timeline(context: WidgetContext): Timeline<T> | Promise<Timeline<T>>
  render(data: T, context: WidgetContext): JSXElement
}

/** A widget with its data type erased, so a bundle can hold widgets with different data. */
export interface Widget {
  kind: string
  displayName: string
  description: string
  families: ReadonlyArray<WidgetFamily>
  background: WidgetColor | undefined
  placeholder(context: WidgetContext): SwiftUITree
  timeline(context: WidgetContext): Promise<WidgetTimeline>
}

// TODO: Render Glance trees here once Android widgets exist.
function render(element: JSXElement): SwiftUITree {
  return createSwiftUITree(element)
}

const schemePattern = /^[A-Za-z][A-Za-z0-9+.-]*:/

// WidgetKit needs an absolute URL. Checking here names the widget instead of dropping the link on device.
function widgetURL(url: string, kind: string): string {
  if (!schemePattern.test(url)) {
    throw new Error(`The ${kind} timeline has the entry URL "${url}", which has no scheme. Use an absolute URL, such as myapp://path.`)
  }
  return url
}

/** Declares a widget. `nitro-ui prepare` reads the metadata, and the extension's JavaScript serves it. */
export function defineWidget<T>(definition: WidgetDefinition<T>): Widget {
  return {
    kind: definition.kind,
    displayName: definition.displayName,
    description: definition.description,
    families: definition.families,
    background: definition.background,
    placeholder(context) {
      return render(definition.render(definition.placeholder, context))
    },
    async timeline(context) {
      const timeline = await definition.timeline(context)
      const entries = timeline.entries.map((entry) => {
        let url: string | undefined
        if (entry.url !== undefined) {
          url = widgetURL(entry.url, definition.kind)
        }
        return {
          date: entry.date.getTime(),
          view: render(definition.render(entry.data, context)),
          url: url,
        }
      })
      if (timeline.refresh instanceof Date) {
        return { entries: entries, reloadPolicy: 'after', reloadDate: timeline.refresh.getTime() }
      }
      return { entries: entries, reloadPolicy: timeline.refresh }
    },
  }
}
