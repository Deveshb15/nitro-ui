package com.margelo.nitro.navigation

import android.os.Looper
import android.view.View
import android.view.ViewGroup
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentContainerView
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewController
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

// React can unmount a navigator while the app is in the background, for example when a session expires.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class BackgroundUnmountTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private lateinit var parent: HybridViewController

  private val fragments get() = parent.fragment.childFragmentManager.fragments

  @Before fun startActivity() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    val host = FragmentContainerView(activity)
    host.id = View.generateViewId()
    activity.setContentView(host)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    parent = HybridViewController()
    activity.supportFragmentManager.beginTransaction().add(host.id, parent.fragment).commitNow()
  }

  @After fun destroyActivity() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  private fun idle() = shadowOf(Looper.getMainLooper()).idle()

  private fun inBackground(change: () -> Unit) {
    controller.pause()
    controller.stop()
    change()
    idle()
    controller.start()
    controller.resume()
    idle()
  }

  private fun mountStack(vararg screens: HybridNavigationScreen): HybridNavigationStack {
    val stack = HybridNavigationStack.constructor()
    (parent.fragment.requireView() as ViewGroup).addView(stack.nativeState.view)
    for (screen in screens) stack.appendChild(screen)
    stack.attachTo(parent)
    idle()
    return stack
  }

  @Test fun theNextStackShowsAfterAStackWithAnOpenSheetUnmounts() {
    val settings = HybridNavigationScreen.constructor()
    settings.presentation = ScreenPresentation.MODAL
    val stack = mountStack(HybridNavigationScreen.constructor(), settings)
    assertEquals("A card and a sheet", 2, fragments.size)

    val login = HybridNavigationScreen.constructor()
    inBackground {
      stack.removeFromParent()
      (stack.nativeState.view.parent as ViewGroup).removeView(stack.nativeState.view)
      mountStack(login)
    }
    assertEquals(listOf(login.fragment), fragments)
    assertEquals(View.VISIBLE, login.fragment.requireView().visibility)
  }

  @Test fun tabsLeaveNoScreensBehind() {
    val tabs = HybridNavigationTabs.constructor()
    (parent.fragment.requireView() as ViewGroup).addView(tabs.nativeState.view)
    val admin = HybridNavigationScreen.constructor()
    tabs.appendChild(HybridNavigationScreen.constructor())
    tabs.appendChild(admin)
    tabs.attachTo(parent)
    idle()
    assertEquals(2, fragments.size)

    inBackground {
      // The tabs can't update while the Activity is stopped, so this screen is still there when they unmount.
      tabs.removeChild(admin)
      tabs.removeFromParent()
    }
    assertEquals(0, fragments.size)
  }
}
