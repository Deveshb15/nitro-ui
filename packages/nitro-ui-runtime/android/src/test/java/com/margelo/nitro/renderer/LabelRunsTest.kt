package com.margelo.nitro.renderer

import android.os.Build
import android.os.Looper
import android.os.SystemClock
import android.text.Spanned
import android.text.style.ClickableSpan
import android.text.style.ForegroundColorSpan
import android.text.style.StrikethroughSpan
import android.text.style.TypefaceSpan
import android.text.style.UnderlineSpan
import android.view.MotionEvent
import android.widget.FrameLayout
import android.widget.TextView
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.navigation.ShadowLayoutNode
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
import org.robolectric.annotation.GraphicsMode
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers

// A label that reads "Accept the terms." with "terms" as a link. Native graphics give the text real glyph widths.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], shadows = [ShadowLayoutNode::class])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@LooperMode(LooperMode.Mode.PAUSED)
class LabelRunsTest {
  private val controller = Robolectric.buildActivity(FragmentActivity::class.java)
  private val activity = controller.get()
  private val root = FrameLayout(activity)
  private lateinit var label: HybridLabel
  private val textView get() = label.nativeState.view as TextView
  private var links = 0
  private var taps = 0

  @Before fun attachHost() {
    activity.setTheme(com.google.android.material.R.style.Theme_Material3_DayNight_NoActionBar)
    controller.setup()
    activity.setContentView(root)
    AndroidHost.attach(activity) {}
    RuntimeResources.setActive(true)
    label = HybridLabel.constructor(null)
    root.addView(textView)
    showRuns()
    label.setFrame(Frame(0.0, 0.0, 300.0, 40.0))
  }

  @After fun detachHost() {
    controller.pause()
    controller.stop()
    controller.destroy()
    AndroidHost.detach(activity, preserve = false)
    RuntimeResources.close()
  }

  private fun showRuns() {
    label.runs = arrayOf(
      TextRun("Accept the ", null, null, null, null),
      TextRun("terms", 0xff0000ff.toDouble(), FontWeight.BOLD, TextDecorationLine.UNDERLINE, Callback.native { -> links++ }),
      TextRun(".", null, null, TextDecorationLine.STRIKETHROUGH, null),
    )
    label.afterUpdate()
  }

  private fun addTap() {
    val tap = HybridTapGestureRecognizer()
    tap.onTap = Callback.native { _: HybridTapGestureRecognizerSpec, _: HybridViewSpec -> taps++ }
    label.setGestureRecognizers(arrayOf(tap))
  }

  private fun touch(action: Int, word: String) {
    val layout = textView.layout
    val middle = textView.text.indexOf(word) + word.length / 2
    val x = textView.totalPaddingLeft + layout.getPrimaryHorizontal(middle)
    val y = textView.totalPaddingTop + (layout.getLineTop(0) + layout.getLineBottom(0)) / 2f
    val now = SystemClock.uptimeMillis()
    val event = MotionEvent.obtain(now, now, action, x, y, 0)
    root.dispatchTouchEvent(event)
    event.recycle()
    shadowOf(Looper.getMainLooper()).idle()
  }

  private fun tap(word: String) {
    touch(MotionEvent.ACTION_DOWN, word)
    touch(MotionEvent.ACTION_UP, word)
  }

  private inline fun <reified T : Any> styled(): List<String> {
    val text = textView.text as? Spanned ?: return emptyList()
    return text.getSpans(0, text.length, T::class.java).map { text.substring(text.getSpanStart(it), text.getSpanEnd(it)) }
  }

  @Test fun eachRunCarriesItsOwnStyle() {
    assertEquals("Accept the terms.", textView.text.toString())
    assertEquals(listOf("terms"), styled<ForegroundColorSpan>())
    assertEquals(listOf("terms"), styled<TypefaceSpan>())
    assertEquals(listOf("terms"), styled<UnderlineSpan>())
    assertEquals(listOf("."), styled<StrikethroughSpan>())
  }

  @Test fun aTapOnTheLinkGoesOnlyToTheLink() {
    addTap()
    tap("terms")
    assertEquals(1, links)
    assertEquals(0, taps)
  }

  @Test fun aTapBesideTheLinkGoesToTheTextsOwnGesture() {
    addTap()
    tap("Accept")
    assertEquals(0, links)
    assertEquals(1, taps)
  }

  @Test fun aTouchThatLeavesTheLinkDoesNotPressIt() {
    touch(MotionEvent.ACTION_DOWN, "terms")
    touch(MotionEvent.ACTION_UP, "Accept")
    assertEquals(0, links)
  }

  @Test fun aDragThatReturnsToTheLinkDoesNotPressIt() {
    touch(MotionEvent.ACTION_DOWN, "terms")
    touch(MotionEvent.ACTION_MOVE, "Accept")
    touch(MotionEvent.ACTION_MOVE, "terms")
    touch(MotionEvent.ACTION_UP, "terms")
    assertEquals(0, links)
    tap("terms")
    assertEquals(1, links)
  }

  // Deleting a Text clears its runs without another update.
  @Test fun clearingTheRunsReleasesTheirCallbacks() {
    val text = textView.text as Spanned
    val link = text.getSpans(0, text.length, ClickableSpan::class.java).single()
    label.runs = null
    link.onClick(textView)
    assertEquals(0, links)
  }

  // An inline onPress makes new runs on every render, for example when a timer updates the screen.
  @Test fun aRenderDuringTheTouchKeepsThePress() {
    touch(MotionEvent.ACTION_DOWN, "terms")
    showRuns()
    touch(MotionEvent.ACTION_UP, "terms")
    assertEquals(1, links)
  }

  @Test fun aDisabledLabelIgnoresTheLink() {
    label.isUserInteractionEnabled = false
    tap("terms")
    // TalkBack activates a link through its span instead of a touch.
    val text = textView.text as Spanned
    text.getSpans(0, text.length, ClickableSpan::class.java).single().onClick(textView)
    assertEquals(0, links)
  }

  // React applies props in the order they are written, so the runs can arrive before the font that replaces their weight.
  @Test fun aFontAssetSetAfterTheRunsReplacesTheirWeightOnAndroid8() {
    val name = "nitro_font_label_runs_test_${System.nanoTime()}"
    AssetFonts.expectFont(name)
    val sdk = Build.VERSION.SDK_INT
    ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", Build.VERSION_CODES.O)
    try {
      val created = HybridLabel.constructor(null)
      created.runs = arrayOf(TextRun("Hi", null, FontWeight.BOLD, null, null))
      created.font = name
      created.afterUpdate()
      assertEquals("Hi", (created.nativeState.view as TextView).text.toString())
    } finally {
      ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", sdk)
    }
  }

  @Test fun aLineHeightSetAfterTheRunsKeepsTheirStyle() {
    label.lineHeight = 30.0
    label.afterUpdate()
    assertEquals(listOf("terms"), styled<UnderlineSpan>())
    assertEquals(listOf("Accept the terms."), styled<TextLineHeightSpan>())
  }

  @Test fun removingTheRunsShowsTheTextAgain() {
    label.text = "Plain"
    label.runs = null
    assertEquals("Plain", textView.text.toString())
    assertTrue(styled<UnderlineSpan>().isEmpty())
  }
}
