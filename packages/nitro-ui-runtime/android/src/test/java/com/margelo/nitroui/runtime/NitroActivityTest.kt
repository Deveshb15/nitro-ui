package com.margelo.nitroui.runtime

import android.view.View
import androidx.core.view.doOnAttach
import androidx.fragment.app.FragmentActivity
import androidx.fragment.app.FragmentContainerView
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.ShadowLayoutNode
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewController
import com.margelo.nitro.renderer.HybridWindow
import com.margelo.nitro.renderer.HybridWindowScene
import com.margelo.nitro.renderer.SceneActivationState
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class NitroActivityTest {
  private var controller = createHost()

  private fun createHost() = Robolectric.buildActivity(FragmentActivity::class.java).apply {
    get().setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    setup()
    val activity = get()
    val host = FragmentContainerView(activity)
    host.id = View.generateViewId()
    activity.setContentView(host)
    AndroidHost.attach(activity) {}
  }

  @After fun tearDown() {
    RuntimeResources.setActive(false)
    controller.pause().stop().destroy()
    AndroidHost.detach(controller.get(), preserve = false)
    RuntimeResources.close()
  }

  @Test fun retainedWindowCanCallJavaScriptBeforeForegroundListenersRun() {
    RuntimeResources.setActive(true)
    val scene = HybridWindowScene()
    val root = HybridViewController()
    val window = HybridWindow.constructor(scene, root)
    window.makeKeyAndVisible()

    val attachments = mutableListOf<Boolean>()
    scene.addOnActivationStateChangedListener(Callback.native { state ->
      if (state == SceneActivationState.FOREGROUND_ACTIVE) {
        attachments.add(root.rootState.view.isAttachedToWindow)
      }
    })

    RuntimeResources.setActive(false)
    controller.pause().stop().destroy()
    AndroidHost.detach(controller.get(), preserve = true)
    controller = createHost()
    assertFalse(root.rootState.view.isAttachedToWindow)
    assertTrue(attachments.isEmpty())

    var dispatcherActive = false
    root.rootState.view.doOnAttach {
      assertTrue("An ImageLoader can call JS synchronously on attach", dispatcherActive)
    }
    restoreWindow(
      activateDispatcher = { dispatcherActive = true },
      showWindow = window::makeKeyAndVisible,
    )

    assertEquals(listOf(true), attachments)
  }
}
