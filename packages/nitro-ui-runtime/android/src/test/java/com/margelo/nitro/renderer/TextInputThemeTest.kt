package com.margelo.nitro.renderer

import android.widget.EditText
import android.widget.FrameLayout
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.ShadowLayoutNode
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

// Android recreates the Activity when dark mode or the font size changes, and the host moves the views to the new one.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class TextInputThemeTest {
  private lateinit var controller: ActivityController<FragmentActivity>

  private fun attach() {
    controller = Robolectric.buildActivity(FragmentActivity::class.java)
    val activity = controller.get()
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(FrameLayout(activity))
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
  }

  private fun detach(preserve: Boolean) {
    AndroidHost.detach(controller.get(), preserve)
    controller.pause()
    controller.stop()
    controller.destroy()
  }

  @After
  fun close() {
    detach(preserve = false)
    RuntimeResources.close()
  }

  private fun input() = HybridTextInput.create(multiline = false)

  private val HybridTextInput.editor: EditText get() = nativeState.view as EditText

  @Test
  fun followsTheThemeWhenDarkModeChanges() {
    RuntimeEnvironment.setQualifiers("notnight")
    attach()
    val mounted = input()
    val light = mounted.editor.currentTextColor
    val lightHighlight = mounted.editor.highlightColor

    detach(preserve = true)
    RuntimeEnvironment.setQualifiers("night")
    attach()

    val fresh = input().editor
    assertNotEquals(light, fresh.currentTextColor)
    assertEquals(fresh.currentTextColor, mounted.editor.currentTextColor)
    assertNotEquals(lightHighlight, fresh.highlightColor)
    assertEquals(fresh.highlightColor, mounted.editor.highlightColor)
  }

  @Test
  fun followsTheFontSizeWhenItChanges() {
    attach()
    val mounted = input()
    val normal = mounted.editor.textSize
    var layouts = 0
    mounted.addOnLayoutInvalidatedListener(Callback.native { layouts++; Unit })

    detach(preserve = true)
    RuntimeEnvironment.setFontScale(2f)
    attach()

    val large = input().editor.textSize
    assertNotEquals(normal, large)
    assertEquals(large, mounted.editor.textSize)
    assertEquals(1, layouts)
  }
}
