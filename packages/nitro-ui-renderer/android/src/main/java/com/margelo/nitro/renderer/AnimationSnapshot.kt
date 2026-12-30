package com.margelo.nitro.renderer

import android.animation.ArgbEvaluator
import kotlin.math.roundToInt

internal data class AnimationSnapshot(
  val alpha: Float,
  val x: Float,
  val y: Float,
  val z: Float,
  val scaleX: Float,
  val scaleY: Float,
  val rotation: Float,
  val frame: Frame,
  val backgroundColor: Double?,
  val borderColor: Double?,
  val borderWidth: Double?,
  val radius: Double,
) {
  fun apply(state: ViewState, end: AnimationSnapshot, fraction: Float) {
    val view = state.view
    // Write only what this animation changes. Another animation on the same view may be animating the rest, and
    // writing their start values back here would undo it every frame.
    if (alpha != end.alpha) view.alpha = interpolate(alpha, end.alpha, fraction)
    if (x != end.x) view.translationX = interpolate(x, end.x, fraction)
    if (y != end.y) view.translationY = interpolate(y, end.y, fraction)
    if (z != end.z) view.translationZ = interpolate(z, end.z, fraction)
    if (scaleX != end.scaleX) view.scaleX = interpolate(scaleX, end.scaleX, fraction)
    if (scaleY != end.scaleY) view.scaleY = interpolate(scaleY, end.scaleY, fraction)
    if (rotation != end.rotation) view.rotation = interpolate(rotation, end.rotation, fraction)
    if (frame != end.frame && !state.waitsForWindow) {
      val density = state.density
      val x = interpolate(frame.x, end.frame.x, fraction)
      val y = interpolate(frame.y, end.frame.y, fraction)
      val left = (x * density).roundToInt()
      val top = (y * density).roundToInt()
      val currentWidth = interpolate(frame.width, end.frame.width, fraction)
      val currentHeight = interpolate(frame.height, end.frame.height, fraction)
      val pixelWidth = (currentWidth * density).roundToInt()
      val pixelHeight = (currentHeight * density).roundToInt()
      val width = pixelWidth.coerceAtLeast(0)
      val height = pixelHeight.coerceAtLeast(0)
      view.layout(left, top, left + width, top + height)
    }
    if (backgroundColor != end.backgroundColor) {
      val background = when {
        fraction <= 0f && backgroundColor == null -> null
        fraction >= 1f && end.backgroundColor == null -> null
        else -> color(backgroundColor, end.backgroundColor, fraction)
      }
      state.applyAnimatedBackground(background)
    }
    if (borderColor != end.borderColor || borderWidth != end.borderWidth) {
      val color = color(borderColor, end.borderColor, fraction)
      val width = interpolate(borderWidth ?: 0.0, end.borderWidth ?: 0.0, fraction)
      state.applyAnimatedBorder(color, width)
    }
    if (radius != end.radius) {
      val currentRadius = interpolate(radius, end.radius, fraction)
      state.applyAnimatedRadius(currentRadius)
    }
  }

  companion object {
    private val colorEvaluator = ArgbEvaluator()

    fun read(state: ViewState): AnimationSnapshot {
      val view = state.view
      return AnimationSnapshot(
        view.alpha,
        view.translationX,
        view.translationY,
        view.translationZ,
        view.scaleX,
        view.scaleY,
        view.rotation,
        state.layoutFrame,
        state.backgroundColor,
        state.borderColor,
        state.borderWidth,
        state.cornerRadius,
      )
    }

    private fun interpolate(start: Float, end: Float, fraction: Float) =
      start + (end - start) * fraction

    private fun interpolate(start: Double, end: Double, fraction: Float) =
      start + (end - start) * fraction

    private fun color(start: Double?, end: Double?, fraction: Float): Int {
      val first = ViewState.colorToArgb(start ?: 0.0)
      val last = ViewState.colorToArgb(end ?: 0.0)
      val progress = fraction.coerceIn(0f, 1f)
      return colorEvaluator.evaluate(progress, first, last) as Int
    }
  }
}
