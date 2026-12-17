import NitroUIRuntimeCore
import RuntimeTestSupport
import XCTest

@MainActor
final class CoreTests: XCTestCase {
  func testRunsCoreGlobalsWithoutModules() async throws {
    let result = try await runBundle("core", in: JSRuntime(modules: []))
    XCTAssertEqual(result, "https://example.com/path fetch: false animation frames: false")
  }

  func testFetchFailsWithoutTheNetworkingModule() async throws {
    let result = try await runBundle("networking", in: JSRuntime(modules: []))
    XCTAssertTrue(result.contains("\"networking.Networking\" is not registered"), result)
  }

  func testRegistersCustomModulesForEachRuntime() {
    var registrations = 0
    let module = RuntimeModule { registrations += 1 }
    _ = JSRuntime(modules: [module])
    _ = JSRuntime(modules: [module])
    XCTAssertEqual(registrations, 2)
  }
}
