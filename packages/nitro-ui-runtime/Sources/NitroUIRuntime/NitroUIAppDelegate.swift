public import NitroUIRenderer
public import UIKit

/// Runs the app's JavaScript and reloads it in a new runtime.
open class NitroUIAppDelegate: UIResponder, UIApplicationDelegate, @MainActor RuntimeReloadableAppDelegate {
  public static var devLoader: (any DevLoader)?

  /// The native code the app's JavaScript can use. Override it to add your own:
  /// `.app + .installed` has NitroUI's modules and every native library the CLI found.
  open var runtimeModules: [RuntimeModule] {
    return .app
  }

  private lazy var runtime = JSRuntime(modules: runtimeModules)

  open func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    if let devLoader = Self.devLoader {
      devLoader.showLauncher(modules: runtimeModules) { [weak self] in self?.mountRoots() }
    } else {
      runJavaScript()
    }
    return true
  }

  open func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    return UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
  }

  open func applicationDidReceiveMemoryWarning(_ application: UIApplication) {
    if let devLoader = Self.devLoader {
      devLoader.handleMemoryPressure()
    } else {
      runtime.handleMemoryPressure()
    }
  }

  public func reloadRuntime() {
    // JavaScript calls this, so the old runtime is replaced after the call returns.
    DispatchQueue.main.async {
      if let devLoader = Self.devLoader {
        devLoader.showLauncher(modules: self.runtimeModules) { [weak self] in self?.mountRoots() }
        return
      }
      self.runtime = JSRuntime(modules: self.runtimeModules)
      self.runJavaScript()
      self.mountRoots()
    }
  }

  private func mountRoots() {
    for scene in UIApplication.shared.connectedScenes {
      guard let windowScene = scene as? UIWindowScene, let delegate = scene.delegate as? NitroUISceneDelegate else {
        continue
      }
      delegate.mountRoot(in: windowScene)
    }
  }

  private func runJavaScript() {
    #if DEBUG
    let file = "main.js"
    #else
    let file = "main.hbc"
    #endif
    let url = Bundle.main.bundleURL.appendingPathComponent(file)
    do {
      _ = try runtime.runJavaScript(fromFileURL: url, sourceURL: url)
    } catch {
      fatalError("Could not start NitroUI: \(error)")
    }
  }
}
