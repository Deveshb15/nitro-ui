package com.margelo.nitro.renderer

import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.DatePicker
import android.widget.FrameLayout
import android.widget.LinearLayout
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
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.LooperMode
import org.robolectric.shadow.api.Shadow

/** Counts how often the layout engine has to measure a view again. */
@Implements(LayoutNode::class, isInAndroidSdk = false, callThroughByDefault = false)
class CountingLayoutNode {
  var markedDirty = 0

  @Implementation fun markDirty() {
    markedDirty++
  }
}

// Some native views build their children when they're attached to a window, and can't be laid out before that.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class NativeContainerLayoutTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private val root = FrameLayout(activity)

  @Before fun attachHost() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(root)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
  }

  @After fun detachHost() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  private fun runLayoutPass() = shadowOf(Looper.getMainLooper()).idle()

  private fun screen() = HybridView(ViewState(NitroViewGroup(activity)))

  private fun mountCalendar(screen: HybridView): HybridView {
    val container = LinearLayout(activity)
    container.addView(DatePicker(activity))
    val calendar = HybridView(ViewState(container))
    screen.appendChild(calendar)
    return calendar
  }

  private fun childOf(container: HybridView): View = (container.nativeState.view as ViewGroup).getChildAt(0)

  private fun attach(screen: HybridView) {
    root.addView(screen.nativeState.view)
    runLayoutPass()
  }

  @Test fun aCalendarCanGetItsFrameBeforeItIsAttached() {
    val screen = screen()
    val calendar = mountCalendar(screen)
    screen.setFrame(Frame(0.0, 0.0, 400.0, 600.0))
    calendar.setFrame(Frame(10.0, 20.0, 380.0, 500.0))
    val frame = Frame(10.0, 20.0, 380.0, 500.0)
    assertEquals(frame, calendar.getFrame())
    assertEquals(frame, calendar.getFrameInWindow())

    root.addView(screen.nativeState.view)
    assertEquals(frame, calendar.getFrame())
    assertEquals(frame, calendar.getFrameInWindow())
    runLayoutPass()
    assertEquals(frame, calendar.getFrame())
    assertEquals(380, calendar.nativeState.view.measuredWidth)
    assertTrue(childOf(calendar).height > 0)
  }

  @Test fun aCalendarCanAnimateItsFrameBeforeItIsAttached() {
    val screen = screen()
    val calendar = mountCalendar(screen)
    val resize = Callback.native { -> calendar.setFrame(Frame(10.0, 20.0, 380.0, 500.0)) }
    calendar.nativeState.animate(0.1, AnimationCurve.LINEAR, resize).startAnimation(null)
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
    assertFalse(calendar.nativeState.view.isLaidOut)

    attach(screen)
    assertEquals(Frame(10.0, 20.0, 380.0, 500.0), calendar.getFrame())
    assertTrue(childOf(calendar).height > 0)
  }

  // A list measures and lays out its rows itself, also before it's attached.
  @Test fun aCalendarInAMeasuredParentWaitsForTheWindow() {
    val screen = screen()
    val calendar = mountCalendar(screen)
    calendar.setFrame(Frame(10.0, 20.0, 380.0, 500.0))
    val size = View.MeasureSpec.makeMeasureSpec(600, View.MeasureSpec.EXACTLY)
    screen.nativeState.view.measure(size, size)
    screen.nativeState.view.layout(0, 0, 600, 600)
    assertEquals(0, calendar.nativeState.view.measuredWidth)

    attach(screen)
    assertEquals(380, calendar.nativeState.view.measuredWidth)
  }

  @Test fun aContainerReportsItsNewSizeWhenItIsAttached() {
    val screen = screen()
    val row = screen()
    val container = FrameLayout(activity)
    container.addView(View(activity))
    val child = HybridView(ViewState(container))
    val widths = mutableListOf<Int>()
    container.addOnLayoutChangeListener { _, left, _, right, _, oldLeft, _, oldRight, _ ->
      if (right - left != oldRight - oldLeft) widths += right - left
    }
    screen.appendChild(row)
    row.appendChild(child)
    screen.setFrame(Frame(0.0, 0.0, 400.0, 600.0))
    row.setFrame(Frame(0.0, 0.0, 400.0, 100.0))
    child.setFrame(Frame(10.0, 20.0, 100.0, 50.0))
    assertEquals(0, childOf(child).width)
    attach(screen)
    assertEquals(100, childOf(child).width)

    root.removeView(screen.nativeState.view)
    child.setFrame(Frame(30.0, 20.0, 200.0, 50.0))
    assertEquals(Frame(30.0, 20.0, 200.0, 50.0), child.getFrame())
    row.nativeState.view.layout(0, 0, 400, 120)
    assertEquals(10, container.left)
    row.nativeState.view.layout(0, 0, 400, 100)
    attach(screen)
    assertEquals(30, container.left)
    assertEquals(200, childOf(child).width)
    assertEquals(listOf(100, 200), widths)
  }

  // Our own navigation containers can, and change their columns before they show.
  @Test fun aContainerThatLaysOutDetachedDoesNotWait() {
    val container = FrameLayout(activity)
    container.addView(View(activity))
    val child = HybridView(ViewState(container, laysOutDetached = true))
    child.setFrame(Frame(10.0, 20.0, 100.0, 50.0))
    assertEquals(100, childOf(child).width)
  }

  @Config(shadows = [CountingLayoutNode::class])
  @Test fun aMeasuredContainerInvalidatesItsSizeWhenItIsFirstAttached() {
    val measure = LayoutNode.Measure { _, _, _, _ -> LayoutNode.measuredSize(100f, 50f) }
    val screen = screen()
    val container = HybridView(ViewState(FrameLayout(activity), measure))
    val node = Shadow.extract<CountingLayoutNode>(container.nativeState.layoutNode)
    screen.appendChild(container)
    container.setFrame(Frame(0.0, 0.0, 100.0, 50.0))
    assertEquals(0, node.markedDirty)
    attach(screen)
    assertEquals(1, node.markedDirty)

    root.removeView(screen.nativeState.view)
    attach(screen)
    assertEquals(1, node.markedDirty)
  }
}
