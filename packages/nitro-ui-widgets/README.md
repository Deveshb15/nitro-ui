# NitroUI Widgets

Use `nitro-ui-widgets` to write home screen widgets in TypeScript and JSX. A widget is a function from data to a small tree of views. Widget files use JSX but don't run React: there is no state or effects, and each timeline entry renders once.

The views are platform neutral. On iOS they render through `nitro-ui-swiftui`, because WidgetKit only draws SwiftUI. Android will render the same views with Glance. Until then, rendering a widget on Android throws.

The widget extension runs your widgets in a Hermes runtime without the renderer or layout engine.

## Setup

```sh
bun add nitro-ui-widgets
```

Put widgets in a `widgets/` directory, one per `*.widget.tsx` file. Give the directory its own `tsconfig.json` so its JSX compiles against this package instead of React:

```json
{
  "extends": "nitro-ui-cli/tsconfig.json",
  "compilerOptions": { "jsxImportSource": "nitro-ui-widgets" },
  "include": ["."]
}
```

`bun run nitro-ui prepare` reads each widget's `kind`, name and sizes from its source without running it, so write those fields as literals. It generates the `NitroUIAppWidgets` Swift product. The Xcode project needs a widget extension target that:

- links `NitroUIAppWidgets` from the `.nitro/app` package,
- runs `"$NITRO_BUN_BINARY" "$NITRO_CLI_PATH" bundle --widgets --root "$NITRO_PROJECT_ROOT" --xcode` before compiling,
- contains this `WidgetBundle`:

```swift
import NitroUIAppWidgets
import SwiftUI
import WidgetKit

@main
struct AppWidgets: WidgetBundle {
  var body: some Widget {
    NitroUIAppWidgets.widgets
  }
}
```

## Writing a widget

```tsx
import { Column, DateText, defineWidget, Text } from 'nitro-ui-widgets'

export default defineWidget<{ title: string; start: Date }>({
  kind: 'next-event',
  displayName: 'Next event',
  description: 'Shows your next event.',
  families: ['small'],
  placeholder: { title: 'Event', start: new Date() },
  async timeline() {
    const event = { title: 'Standup', start: new Date(Date.now() + 15 * 60_000) }
    return { entries: [{ date: new Date(), data: event }], refresh: event.start }
  },
  render(event) {
    return (
      <Column alignment="start" spacing={4}>
        <Text variant="headline">{event.title}</Text>
        <DateText date={event.start} format="relative" color="secondary" />
      </Column>
    )
  },
})
```

`timeline()` returns every entry up front, and each entry is rendered before WidgetKit gets the timeline. `DateText` with the `relative` or `timer` format keeps counting on screen without new entries.

`timeline()` has 10 seconds to return, and 2 seconds when `context.isPreview` is true. The widget gallery shows the first entry of the timeline when it returns in time, and the placeholder otherwise. When a timeline throws or runs out of time, debug builds show the error on the widget, and release builds log it and keep showing the last timeline that succeeded, or the redacted placeholder if there is none. WidgetKit asks again 15 minutes later.

## Opening the app at a URL

Give an entry a `url` to open it when the widget is tapped while that entry shows. Without one, a tap opens the app. The URL must be absolute, with the app's scheme:

```ts
return { entries: [{ date: new Date(), data: event, url: `myapp://events/${event.id}` }], refresh: event.start }
```

## Views

| View | Props | iOS | Android (planned) |
|------|-------|-----|-------------------|
| `Column` | `alignment` start, center or end; `justify` top, center or bottom; `spacing` | `VStack` | `Column` |
| `Row` | `alignment` top, center or bottom; `justify` start, center or end; `spacing` | `HStack` | `Row` |
| `Box` | `alignment` such as `topStart` or `bottomEnd` | `ZStack` | `Box` |
| `Text` | `variant`, `size`, `weight`, `monospaced`, `color`, `maxLines`, `strikethrough` | `Text` | `Text` |
| `DateText` | `date`, `format` relative, timer, time, date or offset, and the text props | `Text(date, style:)` | `Text` or `Chronometer` |
| `Icon` | `image`, the same `{ sfSymbol }` or `{ materialSymbol }` source as `Image`; `size`, `color` | `Image(systemName:)` | A Material Symbol drawable |
| `Spacer` | `size`, the smallest space it leaves | `Spacer` | `Spacer` |

Every view except `Spacer` also takes `padding`, `width`, `height`, `fillWidth`, `fillHeight`, `background`, `cornerRadius` and `opacity`. `justify` matters when a stack fills more space than its content needs. Text `variant`s scale with the system text size; a fixed `size` doesn't.

## Reloading from the app

After the app changes data a widget shows, ask WidgetKit for new timelines:

```ts
import { Widgets } from 'nitro-ui-widgets'

Widgets.reloadTimelines('next-event')
```

## Limits

- iOS only for now. Android rendering through Glance is planned.
- Widgets are display-only. Buttons that run App Intents are not supported yet.
- The extension links only the Nitro modules your widgets import. Widgets get `console`, timers and `URL`, but not the `fetch` global: import `Networking` from `nitro-networking` instead, and the extension links networking only then.
