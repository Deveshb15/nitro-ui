package com.margelo.nitro.renderer

import android.content.Context
import android.graphics.Rect
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.HybridNavigationSharedElement
import com.margelo.nitro.navigation.ShadowLayoutNode
import kotlin.math.roundToInt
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

// The frames come from the test instead of the native layout engine.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@LooperMode(LooperMode.Mode.PAUSED)
class ViewStateLayoutPassTest {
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

  private fun createView(group: NitroViewGroup = NitroViewGroup(activity)): HybridView {
    return HybridView(ViewState(group))
  }

  private fun runLayoutPass() = shadowOf(Looper.getMainLooper()).idle()

  private fun mountChild(parent: NativeView): HybridView {
    val child = createView()
    parent.nativeState.appendChild(child)
    root.addView(parent.nativeState.view)
    parent.nativeState.setFrame(Frame(0.0, 0.0, 200.0, 200.0))
    child.setFrame(Frame(0.0, 0.0, 100.0, 40.0))
    runLayoutPass()
    assertFalse("Expected initial layout pass to settle", child.nativeState.view.isLayoutRequested)
    return child
  }

  private fun mountAndResizeChild(parent: NativeView): HybridView {
    val child = mountChild(parent)
    child.setFrame(Frame(0.0, 0.0, 120.0, 40.0))
    return child
  }

  /** Every kind of Nitro parent that keeps [NitroViewGroup]'s layout. */
  private fun nitroParents(): List<NativeView> {
    class DrawingOnlyGroup(context: Context) : NitroViewGroup(context)
    return listOf(
      createView(),
      HybridMaskedView.constructor(),
      HybridNavigationSharedElement.constructor(),
      createView(DrawingOnlyGroup(activity)),
    )
  }

  private fun assertBounds(message: String, frame: Frame, view: View) {
    val density = view.resources.displayMetrics.density
    val left = (frame.x * density).roundToInt()
    val top = (frame.y * density).roundToInt()
    val width = (frame.width * density).roundToInt()
    val height = (frame.height * density).roundToInt()
    assertEquals(message, Rect(left, top, left + width, top + height), Rect(view.left, view.top, view.right, view.bottom))
  }

  @Test fun childTakesItsNewBoundsWithoutALayoutPass() {
    val moved = Frame(30.0, 50.0, 100.0, 40.0)
    val resized = Frame(30.0, 50.0, 120.0, 60.0)
    for (parent in nitroParents()) {
      val name = parent.nativeState.view.javaClass.simpleName
      val child = mountChild(parent)
      val view = child.nativeState.view
      for (frame in listOf(moved, resized)) {
        child.setFrame(frame)
        assertBounds(name, frame, view)
        assertFalse(name, view.isLayoutRequested)
        assertFalse(name, root.isLayoutRequested)
        runLayoutPass()
        assertBounds(name, frame, view)
      }
    }
  }

  @Test fun pendingDescendantLayoutStillRunsAfterItsParentMoves() {
    class CountingGroup(context: Context) : NitroViewGroup(context) {
      var measures = 0

      override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        measures++
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
      }
    }
    val childFrame = Frame(10.0, 10.0, 120.0, 40.0)
    val grandchildFrame = Frame(5.0, 5.0, 50.0, 20.0)
    for (parent in nitroParents()) {
      val name = parent.nativeState.view.javaClass.simpleName
      val child = mountChild(parent)
      val counting = CountingGroup(activity)
      val grandchild = createView(counting)
      child.nativeState.appendChild(grandchild)
      grandchild.setFrame(grandchildFrame)
      runLayoutPass()
      // Something below asks for layout, such as a label whose text changed.
      counting.requestLayout()
      val measuresBefore = counting.measures
      child.setFrame(childFrame)
      runLayoutPass()
      assertTrue(name, counting.measures > measuresBefore)
      assertFalse(name, counting.isLayoutRequested)
      assertFalse(name, child.nativeState.view.isLayoutRequested)
      assertFalse(name, root.isLayoutRequested)
      assertBounds(name, childFrame, child.nativeState.view)
      assertBounds(name, grandchildFrame, counting)
    }
  }

  @Test fun plainNitroViewGroupSkipsLayoutPassOnChildResize() {
    val child = mountAndResizeChild(createView())
    assertFalse(child.nativeState.view.isLayoutRequested)
  }

  @Test fun maskedViewSkipsLayoutPassOnChildResize() {
    val child = mountAndResizeChild(HybridMaskedView.constructor())
    assertFalse(child.nativeState.view.isLayoutRequested)
  }

  @Test fun sharedElementViewSkipsLayoutPassOnChildResize() {
    val child = mountAndResizeChild(HybridNavigationSharedElement.constructor())
    assertFalse(child.nativeState.view.isLayoutRequested)
  }

  @Test fun subclassSkipsLayoutPassOnChildResize() {
    class DrawingOnlyGroup(context: Context) : NitroViewGroup(context)
    val child = mountAndResizeChild(createView(DrawingOnlyGroup(activity)))
    assertFalse(child.nativeState.view.isLayoutRequested)
  }

  @Test fun subclassThatAsksForItLaysOutAgainOnChildResize() {
    class ChildFrameReadingGroup(context: Context) : NitroViewGroup(context) {
      var childRight = 0
      override val needsLayoutOnChildFrameChange: Boolean get() = true

      override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        super.onLayout(changed, l, t, r, b)
        childRight = getChildAt(0).right
      }
    }
    val group = ChildFrameReadingGroup(activity)
    val child = mountAndResizeChild(createView(group))
    val view = child.nativeState.view
    assertTrue(view.isLayoutRequested)
    assertTrue(group.childRight < view.right)
    runLayoutPass()
    assertEquals(view.right, group.childRight)
    assertBounds("resized child", Frame(0.0, 0.0, 120.0, 40.0), view)
  }

  @Test fun nativeHostRequestsLayoutPassOnChildResize() {
    val host = FrameLayout(activity)
    val child = createView()
    host.addView(child.nativeState.view)
    root.addView(host)
    child.setFrame(Frame(0.0, 0.0, 100.0, 40.0))
    shadowOf(Looper.getMainLooper()).idle()
    assertFalse("Expected initial layout pass to settle", child.nativeState.view.isLayoutRequested)
    child.setFrame(Frame(0.0, 0.0, 120.0, 40.0))
    assertTrue(child.nativeState.view.isLayoutRequested)
  }
}
