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
import android.widget.TextView
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import kotlin.math.ceil

class HybridLabel
private constructor(private val label: ParagraphTextView, override val nativeState: ViewState) :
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

  override var textDecorationLine: TextDecorationLine = TextDecorationLine.NONE
    set(value) {
      if (field == value) return
      field = value
      updateContent()
    }

  override var runs: Array<TextRun>? = null
    set(value) {
      field = value
      updateContent()
    }

  override fun afterUpdate() {
    nativeState.afterUpdate()
    if (needsFontUpdate) {
      applyFont()
      needsFontUpdate = false
      // Run weights are ignored with a font asset, so rebuild them.
      if (runs != null) updateContent()
      nativeState.layoutNode.markDirty()
    }
  }

  private fun applyFont() {
    val asset = font
    if (asset != null) {
      label.typeface = AssetFonts.load(asset)
      return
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

  private fun updateContent() {
    val runs = runs
    val span = heightSpan
    if (runs == null && span == null && textDecorationLine == TextDecorationLine.NONE) {
      label.text = text
      nativeState.layoutNode.markDirty()
      return
    }
    val content = SpannableStringBuilder()
    if (runs == null) {
      content.append(text ?: "")
      setDecoration(content, textDecorationLine, 0, content.length)
    } else {
      for (run in runs) appendRun(content, run)
    }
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
    override fun constructor(): HybridLabel {
      val label = ParagraphTextView(AndroidHost.context)
      label.setTextColor(Color.BLACK)
      label.textSize = 17f
      label.includeFontPadding = false
      label.ellipsize = TextUtils.TruncateAt.END
      val measure = textMeasure(label)
      val state = ViewState(label, measure)
      return HybridLabel(label, state)
    }
  }
}

private class RunPressSpan(private val onPress: Callback<() -> Unit>) : ClickableSpan() {
  override fun onClick(widget: AndroidView) = onPress.callOnUI()

  // Keep the run's own color and decoration instead of the default link style.
  override fun updateDrawState(paint: TextPaint) {}
}

private class ParagraphTextView(context: Context) : TextView(context), GestureHost {
  private val defaultGravity = gravity and Gravity.RELATIVE_HORIZONTAL_GRAVITY_MASK
  private val defaultAlignment = textAlignment
  private var pressedSpan: ClickableSpan? = null

  // Gesture recognizers observe touches here, so pressable runs still get them in onTouchEvent.
  override var observeTouch: ((MotionEvent) -> Unit)? = null

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (!isEnabled) return false
    if (event.actionMasked == MotionEvent.ACTION_DOWN) pressedSpan = (text as? Spanned)?.let { spanAt(it, event) }
    // A touch that starts on a pressable run belongs to the run, as on iOS, so the Text's own gestures skip it.
    if (pressedSpan == null) observeTouch?.invoke(event)
    val handled = super.dispatchTouchEvent(event)
    return handled || observeTouch != null
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    val content = text
    // Observed gestures already got this touch. TextView's click handling would run their tap again.
    if (!isEnabled || content !is Spanned) return observeTouch != null || super.onTouchEvent(event)
    when (event.actionMasked) {
      MotionEvent.ACTION_UP -> {
        val span = pressedSpan
        pressedSpan = null
        if (span != null) {
          if (spanAt(content, event) === span) span.onClick(this)
          return true
        }
      }
      MotionEvent.ACTION_CANCEL -> {
        if (pressedSpan != null) {
          pressedSpan = null
          return true
        }
      }
      else -> if (pressedSpan != null) return true
    }
    return observeTouch != null || super.onTouchEvent(event)
  }

  private fun spanAt(content: Spanned, event: MotionEvent): ClickableSpan? {
    val layout = layout ?: return null
    val x = event.x - totalPaddingLeft + scrollX
    val y = (event.y - totalPaddingTop + scrollY).toInt()
    val line = layout.getLineForVertical(y)
    if (y < layout.getLineTop(line) || y > layout.getLineBottom(line)) return null
    if (x < layout.getLineLeft(line) || x > layout.getLineRight(line)) return null
    var offset = layout.getOffsetForHorizontal(line, x)
    // ponytail: assumes left-to-right text when picking the character under the touch; revisit for RTL links.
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
