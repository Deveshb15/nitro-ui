package com.margelo.nitro.renderer

import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.core.view.ViewCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver

class HybridWindow
private constructor(
  private val scene: HybridWindowScene,
  private val controller: HybridViewController,
) : HybridWindowSpec() {
  private var isSplashScreenHeld = false
  private val showOnStart = LifecycleEventObserver { _, event ->
    if (event == Lifecycle.Event.ON_START) makeKeyAndVisible()
  }

  override val screen: HybridScreenSpec = HybridScreen()

  override fun showSplashScreen(resourceName: String) {
    // Android's launch theme supplies the artwork; the storyboard name is iOS-only.
    isSplashScreenHeld = true
  }

  override fun hideSplashScreen() {
    isSplashScreenHeld = false
  }

  fun shouldKeepSplashScreen(): Boolean {
    if (isSplashScreenHeld) return true
    val view = controller.rootState.view
    if (view.isAttachedToWindow == false || view.isLaidOut == false) return true
    // requestLayout() flags every ancestor, so a layout the next pass will run shows on the root. A descendant's
    // own flag stays set when its parent never lays it out (Compose's frame-rate view on API 35+).
    if (view.visibility != View.GONE && view.isLayoutRequested) return true
    return hasPendingLayout(view)
  }

  private fun hasPendingLayout(view: View): Boolean {
    if (view.visibility == View.GONE) return false
    if (view is NitroViewGroup && view.hasPendingLayout) return true
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) {
        val child = view.getChildAt(index)
        if (hasPendingLayout(child)) return true
      }
    }
    return false
  }

  override fun makeKeyAndVisible() {
    if (controller.fragment.isAdded) return
    val activity = AndroidHost.activity
    // Fragments can't change once the Activity has saved its state, so this waits for its next start.
    if (activity.supportFragmentManager.isStateSaved) {
      activity.lifecycle.addObserver(showOnStart)
      return
    }
    activity.lifecycle.removeObserver(showOnStart)
    val root = AndroidHost.rootContainer
    val transaction = activity.supportFragmentManager.beginTransaction()
    transaction.replace(root.id, controller.fragment)
    transaction.commitNow()
    controller.restorePresentations()
    applyWindowInsets(root)
    keepFrameUntilSettled(root)
  }

  private fun applyWindowInsets(container: ViewGroup) {
    val insets = ViewCompat.getRootWindowInsets(container)
    if (insets == null) container.requestApplyInsets() else ViewCompat.dispatchApplyWindowInsets(container, insets)
  }

  private fun keepFrameUntilSettled(container: ViewGroup) {
    val observer = container.viewTreeObserver
    val keep = ViewTreeObserver.OnPreDrawListener { false }
    observer.addOnPreDrawListener(keep)
    container.post {
      val current = if (observer.isAlive) observer else container.viewTreeObserver
      current.removeOnPreDrawListener(keep)
    }
  }

  companion object : HybridWindowSpec.Companion {
    override fun constructor(
      scene: HybridWindowSceneSpec,
      rootViewController: HybridViewControllerSpec,
    ): HybridWindow {
      require(scene is HybridWindowScene && rootViewController is HybridViewController) {
        "Expected Android window scene and controller."
      }
      val empty = scene.registeredWindows.isEmpty()
      require(empty) { "Android supports one window per Activity." }
      val window = HybridWindow(scene, rootViewController)
      scene.registeredWindows.add(window)
      return window
    }
  }
}
