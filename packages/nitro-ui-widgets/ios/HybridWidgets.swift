import Foundation
import WidgetKit
internal import NitroModules

final class HybridWidgets: HybridWidgetsSpec {
  static func reloadTimelines(kind: String) throws {
    WidgetCenter.shared.reloadTimelines(ofKind: kind)
  }

  static func reloadAllTimelines() throws {
    WidgetCenter.shared.reloadAllTimelines()
  }

  static func saveTimeline(kind: String, family: WidgetFamily, json: String) throws {
    try SavedTimelines.save(json, kind: kind, family: family)
  }

  static func getSavedTimeline(kind: String, family: WidgetFamily) throws -> String? {
    return try SavedTimelines.read(kind: kind, family: family)
  }
}
