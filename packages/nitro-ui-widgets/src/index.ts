export { Box, Column, DateText, Icon, Row, Spacer, Text } from './components'
export type {
  BoxAlignment,
  BoxProps,
  ColumnProps,
  DateFormat,
  DateTextProps,
  FontWeight,
  HorizontalPosition,
  IconProps,
  LayoutProps,
  RowProps,
  SpacerProps,
  TextChild,
  TextProps,
  TextStyleProps,
  TextVariant,
  VerticalPosition,
  WidgetChild,
  WidgetColor,
  WidgetElement,
} from './components'
export { defineWidget } from './defineWidget'
export type { Timeline, TimelineEntry, Widget, WidgetDefinition } from './defineWidget'
export type { WidgetContext, WidgetFamily, WidgetSize } from './specs/WidgetProvider.nitro'
import { Platform } from 'nitro-ui-core'
import { Widgets as NativeWidgets } from './specs/WidgetProvider.nitro'

/** Asks WidgetKit to request new timelines, for example after the app changed the data widgets show. */
export const Widgets = {
  reloadTimelines(kind: string): void {
    if (Platform.OS !== 'ios') return
    NativeWidgets.reloadTimelines(kind)
  },
  reloadAllTimelines(): void {
    if (Platform.OS !== 'ios') return
    NativeWidgets.reloadAllTimelines()
  },
}
