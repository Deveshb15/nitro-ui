package com.margelo.nitro.navigation

import android.os.Bundle
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import androidx.coordinatorlayout.widget.CoordinatorLayout
import androidx.core.view.ViewCompat
import androidx.core.widget.NestedScrollView
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentContainerView
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewController
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class StackModalTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private lateinit var parent: HybridViewController
  private lateinit var stack: HybridNavigationStack
  private lateinit var home: HybridNavigationScreen
  private lateinit var settings: HybridNavigationScreen

  private val sheets
    get() = parent.fragment.childFragmentManager.fragments.filterIsInstance<ModalSheet>()

  private val openSheets
    get() = sheets.map { it.screen }

  private fun openDialog() = sheets.single().requireDialog() as BottomSheetDialog

  @Before fun openSettingsSheet() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    val host = FragmentContainerView(activity)
    host.id = View.generateViewId()
    activity.setContentView(host)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)

    parent = HybridViewController()
    stack = HybridNavigationStack.constructor()
    parent.fragment.content = stack.nativeState.view
    activity.supportFragmentManager.beginTransaction().add(host.id, parent.fragment).commitNow()
    home = HybridNavigationScreen.constructor()
    settings = modal()
    stack.appendChild(home)
    stack.appendChild(settings)
    stack.attachTo(parent)
    idle()
    assertEquals(listOf(settings), openSheets)
  }

  @After fun destroyActivity() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  private fun modal() = HybridNavigationScreen.constructor().apply { presentation = ScreenPresentation.MODAL }

  private fun idle() = shadowOf(Looper.getMainLooper()).idle()

  private fun assertShown(screen: HybridNavigationScreen) {
    val view = screen.fragment.requireView()
    assertTrue("The screen must be in the stack", view.parent === stack.nativeState.view)
    assertEquals(View.VISIBLE, view.visibility)
  }

  // React removes the old screens one at a time, so the sheet's screen is briefly the first one of the stack.
  @Test fun replacingEveryScreenClosesTheSheetAndShowsTheNewScreen() {
    val login = HybridNavigationScreen.constructor()
    stack.removeChild(home)
    stack.removeChild(settings)
    stack.appendChild(login)
    idle()
    assertShown(login)
    assertEquals(emptyList<HybridNavigationScreen>(), openSheets)
  }

  @Test fun replacingTheScreenUnderAnOpenSheetKeepsTheSheetVisible() {
    val login = HybridNavigationScreen.constructor()
    stack.removeChild(home)
    stack.insertBefore(login, settings)
    idle()
    assertShown(login)
    val expected = listOf(settings)
    assertEquals(expected, openSheets)
    assertTrue(settings.fragment.parentFragment is ModalSheet)
    val view = settings.fragment.requireView()
    assertTrue(view.isShown)
  }

  @Test fun aSheetAboveTheNewFirstScreenStaysOpen() {
    val confirm = modal()
    stack.appendChild(confirm)
    idle()
    assertEquals(listOf(settings, confirm), openSheets)
    stack.removeChild(home)
    idle()
    assertShown(settings)
    assertEquals(listOf(confirm), openSheets)
  }

  @Test fun aSheetClosesWhenItsScreenIsRemovedDuringADrag() {
    val dialog = openDialog()
    val window = dialog.window!!.decorView
    val handle = dialog.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)!!
    val start = IntArray(2).also { handle.getLocationInWindow(it) }
    val down = SystemClock.uptimeMillis()
    var y = start[1] + 10f
    fun touch(action: Int) {
      val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, start[0] + handle.width / 2f, y, 0)
      window.dispatchTouchEvent(event)
      event.recycle()
      shadowOf(Looper.getMainLooper()).idleFor(16, TimeUnit.MILLISECONDS)
    }
    fun drag(steps: Int) = repeat(steps) {
      y += 5
      touch(MotionEvent.ACTION_MOVE)
    }

    touch(MotionEvent.ACTION_DOWN)
    drag(steps = 10)
    assertEquals(BottomSheetBehavior.STATE_DRAGGING, dialog.behavior.state)
    stack.removeChild(settings)
    drag(steps = 3)
    touch(MotionEvent.ACTION_UP)
    shadowOf(Looper.getMainLooper()).idleFor(1, TimeUnit.SECONDS)
    assertEquals(emptyList<HybridNavigationScreen>(), openSheets)
  }

  @Test fun aSheetClosesWhenItsScreenIsRemovedWhileItsContentScrolls() {
    val dialog = openDialog()
    val container = dialog.findViewById<CoordinatorLayout>(com.google.android.material.R.id.coordinator)!!
    val sheetView = dialog.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)!!
    val content = NestedScrollView(activity)
    (sheetView as ViewGroup).addView(content, 0)
    dialog.behavior.state = BottomSheetBehavior.STATE_EXPANDED
    shadowOf(Looper.getMainLooper()).idleFor(1, TimeUnit.SECONDS)
    container.onStartNestedScroll(sheetView, content, View.SCROLL_AXIS_VERTICAL, ViewCompat.TYPE_TOUCH)
    container.onNestedPreScroll(content, 0, -50, IntArray(2), ViewCompat.TYPE_TOUCH)
    assertEquals(BottomSheetBehavior.STATE_DRAGGING, dialog.behavior.state)
    stack.removeChild(settings)
    container.onStopNestedScroll(content, ViewCompat.TYPE_TOUCH)
    shadowOf(Looper.getMainLooper()).idleFor(1, TimeUnit.SECONDS)
    assertEquals(emptyList<HybridNavigationScreen>(), openSheets)
  }

  /** Dismisses the open sheet like the user does. Android reports that in a later message, so [beforeReport] runs first. */
  private fun dismissSheet(beforeReport: () -> Unit) {
    val behavior = openDialog().behavior
    behavior.addBottomSheetCallback(
      object : BottomSheetBehavior.BottomSheetCallback() {
        override fun onStateChanged(bottomSheet: View, newState: Int) {
          if (newState == BottomSheetBehavior.STATE_HIDDEN) beforeReport()
        }

        override fun onSlide(bottomSheet: View, slideOffset: Float) {}
      },
    )
    behavior.state = BottomSheetBehavior.STATE_HIDDEN
    shadowOf(Looper.getMainLooper()).idleFor(1, TimeUnit.SECONDS)
  }

  @Test fun aSheetClosesWhenTheUserAndTheAppCloseItTogether() {
    dismissSheet { stack.removeChild(settings) }
    assertEquals(emptyList<HybridNavigationScreen>(), openSheets)
  }

  @Test fun aSheetClosesWhenTheAppRemovesItsScreenInTheBackground() {
    dismissSheet {
      controller.pause().stop().saveInstanceState(Bundle())
      stack.removeChild(settings)
    }
    controller.restart().start().resume()
    idle()
    assertEquals(emptyList<HybridNavigationScreen>(), openSheets)
  }

  @Test fun aSheetClosesWhenItsScreenIsRemovedBeforeItsFirstLayout() {
    val confirm = modal()
    stack.appendChild(confirm)
    stack.removeChild(confirm)
    shadowOf(Looper.getMainLooper()).idleFor(1, TimeUnit.SECONDS)
    assertEquals(listOf(settings), openSheets)
  }
}
