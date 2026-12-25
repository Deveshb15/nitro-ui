package com.margelo.nitro.renderer

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.text.Layout
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextPaint
import android.text.TextUtils
import android.text.style.ClickableSpan
import android.text.style.ForegroundColorSpan
import android.text.style.StrikethroughSpan
import android.text.style.TypefaceSpan
import android.text.style.UnderlineSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View as AndroidView
import android.view.ViewConfiguration
import android.widget.TextView
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import kotlin.math.ceil
import kotlin.math.hypot

class HybridLabel
private constructor(
  private val label: ParagraphTextView,
  override val nativeState: ViewState,
  // Only iOS uses this.
  override val iosRenderer: IOSTextRenderer,
) :
  HybridLabelSpec(), NativeView, ViewOperations by nativeState, ActivityAttachment {
  init {
    nativeState.bind(this)
    AndroidHost.register(this)
  }

  override fun onActivityAttached(activity: androidx.fragment.app.FragmentActivity) {
    val metrics = label.resources.displayMetrics
    val size = fontSize.toFloat()
    val pixels = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, metrics)
    updateLineHeight()
    applyRuns()
    if (label.textSize == pixels) return
    label.setTextSize(TypedValue.COMPLEX_UNIT_PX, pixels)
    nativeState.layoutNode.markDirty()
  }

  override fun onActivityDetached() {}

  override var color: Double = 0x000000ff.toDouble()
    set(value) {
      val nativeColor = ViewState.colorToArgb(value)
      field = value
      label.setTextColor(nativeColor)
    }

  override var fontSize: Double = 17.0
    set(value) {
      require(value.isFinite() && value > 0) { "fontSize must be positive and finite." }
      field = value
      label.textSize = value.toFloat()
      nativeState.layoutNode.markDirty()
    }

  private var needsFontUpdate = false

  override var fontWeight: FontWeight = FontWeight.REGULAR
    set(value) {
      field = value
      needsFontUpdate = true
    }

  override var font: String? = null
    set(value) {
      field = value
      needsFontUpdate = true
    }

  override var lineHeight: Double? = null
    set(value) {
      if (value != null) {
        require(value.isFinite() && value > 0) { "lineHeight must be positive and finite." }
      }
      field = value
      updateLineHeight()
    }

  override var textAlign: TextAlignment?
    get() = label.paragraphAlignment
    set(value) { label.paragraphAlignment = value }

  override var numberOfLines: Double = 0.0
    set(value) {
      require(value.isFinite() && value >= 0 && value <= Int.MAX_VALUE && value % 1 == 0.0) {
        "numberOfLines must be a nonnegative integer."
      }
      field = value
      label.maxLines = if (value == 0.0) Int.MAX_VALUE else value.toInt()
      nativeState.layoutNode.markDirty()
    }

  override var ellipsizeMode: EllipsizeMode = EllipsizeMode.TAIL
    set(value) {
      field = value
      label.ellipsize = if (value == EllipsizeMode.TAIL) TextUtils.TruncateAt.END else null
      nativeState.layoutNode.markDirty()
    }

  override val lineCount: Double
    get() {
      // TextView lays out empty text as one line, and as one line per character without a width.
      if (label.text.isEmpty()) return 0.0
      val width = label.width - label.totalPaddingLeft - label.totalPaddingRight
      if (width <= 0) return 0.0
      // ViewState.setFrame measures the label at its frame, so its layout matches the drawn text.
      // Without an ellipsis the layout keeps every line and the view clips them at maxLines.
      return label.lineCount.coerceAtMost(label.maxLines).toDouble()
    }

  override var textDecorationLine: TextDecorationLine = TextDecorationLine.NONE
    set(value) {
      if (field == value) return
      field = value
      updateContent()
    }

  override var runs: Array<TextRun>? = null
    set(value) {
      field = value
      label.releasePressSpans()
      updateContent()
    }

  override fun afterUpdate() {
    nativeState.afterUpdate()
    if (needsFontUpdate) {
      applyFont()
      needsFontUpdate = false
      // Run weights are ignored with a font asset, so rebuild them.
      if (runs != null) needsRunsUpdate = true
      nativeState.layoutNode.markDirty()
    }
    applyRuns()
  }

  private fun applyRuns() {
    if (!needsRunsUpdate) return
    needsRunsUpdate = false
    val content = SpannableStringBuilder()
    for (run in runs.orEmpty()) appendRun(content, run)
    show(content)
  }

  /** Shows the downloaded font and lays the text out again, or throws why the font never arrived. */
  internal fun fontSettled() {
    applyFont()
    nativeState.invalidateLayout()
  }

  private fun applyFont() {
    val asset = font
    if (asset != null) {
      val typeface = AssetFonts.load(asset, this)
      if (typeface != null) {
        label.typeface = typeface
        return
      }
      // The system font only stands in until the download finishes, so Android 8 skips the weight it can't show.
      if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.P) {
        label.typeface = Typeface.DEFAULT
        return
      }
    }
    if (fontWeight == FontWeight.REGULAR) {
      label.typeface = Typeface.DEFAULT
      return
    }
    label.typeface = systemTypeface(fontWeight)
  }

  private fun systemTypeface(weight: FontWeight): Typeface {
    check(android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
      "Non-regular system font weights require Android 9 or later."
    }
    val value = when (weight) {
      FontWeight.REGULAR -> 400
      FontWeight.MEDIUM -> 500
      FontWeight.SEMIBOLD -> 600
      FontWeight.BOLD -> 700
    }
    return Typeface.create(Typeface.DEFAULT, value, false)
  }

  private var heightSpan: TextLineHeightSpan? = null

  private fun updateLineHeight() {
    val height = lineHeight
    val pixels = if (height == null) null else {
      val metrics = label.resources.displayMetrics
      val scaled = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, height.toFloat(), metrics)
      ceil(scaled).toInt()
    }
    if (heightSpan?.pixels == pixels) return
    heightSpan = pixels?.let(::TextLineHeightSpan)
    updateContent()
  }

  /** Runs depend on the label's font, which can be set after them, so they wait for the end of the update. */
  private var needsRunsUpdate = false

  private fun updateContent() {
    needsRunsUpdate = runs != null
    if (needsRunsUpdate) return
    if (heightSpan == null && textDecorationLine == TextDecorationLine.NONE) {
      label.text = text
      nativeState.layoutNode.markDirty()
      return
    }
    val content = SpannableStringBuilder(text ?: "")
    setDecoration(content, textDecorationLine, 0, content.length)
    show(content)
  }

  private fun show(content: SpannableStringBuilder) {
    val span = heightSpan
    if (span != null) content.setSpan(span, 0, content.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    label.text = content
    nativeState.layoutNode.markDirty()
  }

  private fun appendRun(content: SpannableStringBuilder, run: TextRun) {
    val start = content.length
    content.append(run.text)
    val end = content.length
    if (start == end) return
    val flags = Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
    val color = run.color
    if (color != null) content.setSpan(ForegroundColorSpan(ViewState.colorToArgb(color)), start, end, flags)
    val weight = run.fontWeight
    // A font asset fixes the weight, as on iOS. Below Android 9 the label is always regular.
    val skipsWeight = font != null || (weight == FontWeight.REGULAR && android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.P)
    if (weight != null && !skipsWeight) content.setSpan(TypefaceSpan(systemTypeface(weight)), start, end, flags)
    setDecoration(content, run.textDecorationLine ?: textDecorationLine, start, end)
    val onPress = run.onPress
    if (onPress != null) content.setSpan(RunPressSpan(onPress), start, end, flags)
  }

  private fun setDecoration(content: SpannableStringBuilder, decoration: TextDecorationLine, start: Int, end: Int) {
    val span = when (decoration) {
      TextDecorationLine.NONE -> return
      TextDecorationLine.UNDERLINE -> UnderlineSpan()
      TextDecorationLine.STRIKETHROUGH -> StrikethroughSpan()
    }
    content.setSpan(span, start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
  }

  override var text: String? = null
    set(value) {
      if (field == value) return
      field = value
      updateContent()
    }

  companion object : HybridLabelSpec.Companion {
    override fun constructor(iosRenderer: IOSTextRenderer?): HybridLabel {
      val label = ParagraphTextView(AndroidHost.context)
      label.setTextColor(Color.BLACK)
      label.textSize = 17f
      label.includeFontPadding = false
      label.ellipsize = TextUtils.TruncateAt.END
      val measure = textMeasure(label)
      val state = ViewState(label, measure)
      return HybridLabel(label, state, iosRenderer ?: IOSTextRenderer.LABEL)
    }
  }
}

private class RunPressSpan(private var onPress: Callback<() -> Unit>?) : ClickableSpan() {
  // TalkBack calls this directly, also on a disabled label.
  override fun onClick(widget: AndroidView) {
    if (widget.isEnabled) onPress?.callOnUI()
  }

  fun release() {
    onPress = null
  }

  // Keep the run's own color and decoration instead of the default link style.
  override fun updateDrawState(paint: TextPaint) {}
}

private const val NO_RUN = -1

private class ParagraphTextView(context: Context) : TextView(context) {
  private val defaultGravity = gravity and Gravity.RELATIVE_HORIZONTAL_GRAVITY_MASK
  private val defaultAlignment = textAlignment

  /** Where the pressed run starts in the text. A re-render during the touch replaces the run's span, not its place. */
  private var pressedStart: Int? = null
  private var downX = 0f
  private var downY = 0f
  private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop

  /** TextView can keep an old layout with its spans, and a press callback can capture the label that holds it. */
  fun releasePressSpans() {
    val content = text as? Spanned ?: return
    for (span in content.getSpans(0, content.length, RunPressSpan::class.java)) span.release()
  }

  // A touch that starts on a pressable run belongs to the run, as on iOS, so the Text's own gestures don't get it.
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) {
      pressedStart = pressableSpanAt(event)?.let(::startOf)
      downX = event.x
      downY = event.y
    }
    val start = pressedStart ?: return super.dispatchTouchEvent(event)
    when (event.actionMasked) {
      // A drag isn't a tap, also when it ends where it started. The run still keeps the rest of the touch.
      MotionEvent.ACTION_MOVE -> if (hypot(event.x - downX, event.y - downY) > touchSlop) pressedStart = NO_RUN
      MotionEvent.ACTION_UP -> {
        pressedStart = null
        pressableSpanAt(event)?.takeIf { startOf(it) == start }?.onClick(this)
      }
      MotionEvent.ACTION_CANCEL -> pressedStart = null
    }
    return true
  }

  private fun startOf(span: ClickableSpan) = (text as Spanned).getSpanStart(span)

  private fun pressableSpanAt(event: MotionEvent): ClickableSpan? {
    if (!isEnabled) return null
    val content = text as? Spanned ?: return null
    val layout = layout ?: return null
    val x = event.x - totalPaddingLeft + scrollX
    val y = (event.y - totalPaddingTop + scrollY).toInt()
    val line = layout.getLineForVertical(y)
    if (y < layout.getLineTop(line) || y > layout.getLineBottom(line)) return null
    if (x < layout.getLineLeft(line) || x > layout.getLineRight(line)) return null
    var offset = layout.getOffsetForHorizontal(line, x)
    // This picks the character under the touch as if the text runs left to right.
    if (offset > layout.getLineStart(line) && layout.getPrimaryHorizontal(offset) > x) offset -= 1
    val spans = content.getSpans(offset, offset + 1, ClickableSpan::class.java)
    return spans.firstOrNull { content.getSpanStart(it) <= offset && offset < content.getSpanEnd(it) }
  }

  var paragraphAlignment: TextAlignment? = null
    set(value) {
      field = value
      // TextView resolves textAlignment to GRAVITY in apps without Android RTL support.
      textAlignment = if (value == null) defaultAlignment else AndroidView.TEXT_ALIGNMENT_GRAVITY
      justificationMode = if (value == TextAlignment.JUSTIFY) Layout.JUSTIFICATION_MODE_INTER_WORD else Layout.JUSTIFICATION_MODE_NONE
      updateHorizontalGravity(layoutDirection)
    }

  override fun onRtlPropertiesChanged(layoutDirection: Int) {
    super.onRtlPropertiesChanged(layoutDirection)
    if (paragraphAlignment != null) updateHorizontalGravity(layoutDirection)
  }

  private fun updateHorizontalGravity(direction: Int) {
    val rtl = direction == AndroidView.LAYOUT_DIRECTION_RTL
    val horizontal = when (paragraphAlignment) {
      TextAlignment.START -> if (rtl) Gravity.RIGHT else Gravity.LEFT
      TextAlignment.CENTER -> Gravity.CENTER_HORIZONTAL
      TextAlignment.END -> if (rtl) Gravity.LEFT else Gravity.RIGHT
      TextAlignment.JUSTIFY -> if (rtl) Gravity.RIGHT else Gravity.LEFT
      null -> defaultGravity
    }
    val aligned = (gravity and Gravity.RELATIVE_HORIZONTAL_GRAVITY_MASK.inv()) or horizontal
    if (gravity != aligned) gravity = aligned
  }
}
