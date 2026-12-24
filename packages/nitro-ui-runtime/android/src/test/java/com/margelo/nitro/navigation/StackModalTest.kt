package com.margelo.nitro.navigation

import android.os.Looper
import android.view.View
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentContainerView
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewController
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

  private val openSheets
    get() = parent.fragment.childFragmentManager.fragments.filterIsInstance<ModalSheet>().map { it.screen }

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
}
