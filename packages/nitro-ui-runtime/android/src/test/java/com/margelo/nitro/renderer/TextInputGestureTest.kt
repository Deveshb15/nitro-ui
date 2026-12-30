package com.margelo.nitro.renderer

import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.FrameLayout
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.ShadowLayoutNode
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

// An input with gestures still has to take the touch itself, or a tap can't focus it.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class TextInputGestureTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private val root = FrameLayout(activity)
  private lateinit var input: HybridTextInput
  private var taps = 0
  private val presses = mutableListOf<GestureRecognizerState>()

  private val editor: View get() = input.nativeState.view

  @Before fun attachHost() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(root)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    val screen = HybridApplication.createView()
    input = HybridTextInput.create(multiline = false)
    screen.appendChild(input)
    root.addView(ViewState.of(screen).view)
    screen.setFrame(Frame(0.0, 0.0, 300.0, 300.0))
    input.setFrame(Frame(0.0, 0.0, 300.0, 50.0))
    // Android focuses the first input by itself when a window opens.
    input.blur()
    root.isFocusableInTouchMode = true
    root.requestFocus()
    assertFalse(input.isFocused)
  }

  @After fun detachHost() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  private fun tapGesture(): HybridTapGestureRecognizer {
    val tap = HybridTapGestureRecognizer()
    tap.onTap = Callback.native { _: HybridTapGestureRecognizerSpec, _: HybridViewSpec -> taps++ }
    return tap
  }

  private fun longPress(): HybridLongPressGestureRecognizer {
    val press = HybridLongPressGestureRecognizer()
    press.onLongPress =
      Callback.native { recognizer: HybridLongPressGestureRecognizerSpec, _: HybridViewSpec ->
        presses += recognizer.state
      }
    return press
  }

  private fun touch(holdFor: Long = 50) {
    val density = root.resources.displayMetrics.density
    val down = SystemClock.uptimeMillis()
    fun send(action: Int) {
      val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, 100 * density, 25 * density, 0)
      root.dispatchTouchEvent(event)
      event.recycle()
    }
    send(MotionEvent.ACTION_DOWN)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(holdFor))
    send(MotionEvent.ACTION_UP)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
  }

  @Test fun aTapFocusesAnInputWithATapGesture() {
    input.setGestureRecognizers(arrayOf(tapGesture()))
    touch()
    assertTrue(input.isFocused)
    assertEquals(1, taps)
  }

  @Test fun aTapFocusesAnInputWithAPanGesture() {
    input.setGestureRecognizers(arrayOf(HybridPanGestureRecognizer()))
    touch()
    assertTrue(input.isFocused)
  }

  @Test fun aTapFocusesAnInputWhoseGesturesWereRemoved() {
    input.setGestureRecognizers(arrayOf(tapGesture()))
    input.setGestureRecognizers(emptyArray())
    touch()
    assertTrue(input.isFocused)
    assertEquals(0, taps)
  }

  @Test fun aLongPressOnAnInputIsReportedOnce() {
    input.setGestureRecognizers(arrayOf(longPress()))
    touch(holdFor = 1000)
    assertEquals(listOf(GestureRecognizerState.BEGAN, GestureRecognizerState.ENDED), presses)
  }

  @Test fun anAccessibilityClickOnAnInputRunsItsTapGesture() {
    input.setGestureRecognizers(arrayOf(tapGesture()))
    editor.performAccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, null)
    assertEquals(1, taps)
    input.setGestureRecognizers(emptyArray())
    editor.performAccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, null)
    assertEquals(1, taps)
  }

  @Test fun anAccessibilityClickOnADisabledInputRunsNoGesture() {
    input.setGestureRecognizers(arrayOf(tapGesture()))
    editor.isEnabled = false
    editor.performAccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, null)
    assertEquals(0, taps)
  }

  @Test fun anAccessibilityLongClickOnAnInputRunsItsLongPressGesture() {
    input.setGestureRecognizers(arrayOf(longPress()))
    editor.performAccessibilityAction(AccessibilityNodeInfo.ACTION_LONG_CLICK, null)
    assertEquals(listOf(GestureRecognizerState.BEGAN, GestureRecognizerState.ENDED), presses)
  }
}
