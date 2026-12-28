package com.margelo.nitro.navigation

import android.app.Dialog
import android.content.DialogInterface
import android.content.res.ColorStateList
import android.os.Bundle
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.Toolbar
import androidx.activity.OnBackPressedCallback
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.doOnLayout
import androidx.core.view.doOnNextLayout
import androidx.fragment.app.FragmentContainerView
import com.google.android.material.bottomsheet.BottomSheetBehavior
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.google.android.material.bottomsheet.BottomSheetDialogFragment
import com.google.android.material.bottomsheet.BottomSheetDragHandleView
import com.google.android.material.color.MaterialColors
import com.google.android.material.shape.CornerFamily
import com.google.android.material.shape.MaterialShapeDrawable
import com.google.android.material.shape.ShapeAppearanceModel
import com.margelo.nitro.core.callOnUI

class ModalSheet : BottomSheetDialogFragment() {
  lateinit var screen: HybridNavigationScreen
  lateinit var onUserDismiss: () -> Unit
  private lateinit var handle: BottomSheetDragHandleView
  private lateinit var toolbar: Toolbar
  private lateinit var content: FragmentContainerView
  private var defaultShape: ShapeAppearanceModel? = null
  private val back =
    object : OnBackPressedCallback(false) {
      override fun handleOnBackPressed() {
        screen.onAndroidBackPress!!.callOnUI()
      }
    }

  override fun onCreateDialog(savedInstanceState: Bundle?): Dialog {
    val dialog = super.onCreateDialog(savedInstanceState) as BottomSheetDialog
    dialog.dismissWithAnimation = true
    // Back goes to the sheet's window while it's open, so the screen's own Back handler is listened for here.
    dialog.onBackPressedDispatcher.addCallback(this, back)
    return dialog
  }

  override fun onCreateView(
    inflater: LayoutInflater,
    container: ViewGroup?,
    savedInstanceState: Bundle?,
  ): View {
    val context = requireContext()
    val root = LinearLayout(context)
    root.orientation = LinearLayout.VERTICAL
    handle = BottomSheetDragHandleView(context)
    val handleLayout = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    handleLayout.gravity = Gravity.CENTER_HORIZONTAL
    root.addView(handle, handleLayout)
    toolbar = Toolbar(context)
    val density = resources.displayMetrics.density
    val toolbarHeight = (56 * density).toInt()
    val toolbarLayout = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, toolbarHeight)
    root.addView(toolbar, toolbarLayout)
    content = FragmentContainerView(context)
    content.id = View.generateViewId()
    val contentLayout = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
    root.addView(content, contentLayout)
    // Material moves the sheet below the status bar, so the screen inside doesn't need to.
    ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
      val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      val bars = insets.getInsets(types)
      val belowStatusBar = Insets.of(bars.left, 0, bars.right, bars.bottom)
      WindowInsetsCompat.Builder(insets).setInsets(types, belowStatusBar).build()
    }
    updateHeader()
    return root
  }

  override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
    super.onViewCreated(view, savedInstanceState)
    val transaction = childFragmentManager.beginTransaction()
    transaction.add(content.id, screen.fragment)
    transaction.commit()
  }

  override fun onStart() {
    super.onStart()
    // Material sheets are only as tall as their content, so this one is stretched to fill the screen.
    val dialog = requireDialog() as BottomSheetDialog
    val sheet = dialog.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)!!
    sheet.layoutParams.height = ViewGroup.LayoutParams.MATCH_PARENT
    dialog.behavior.setShouldRemoveExpandedCorners(false)
    // The screen inside paints the page color, so the sheet uses it too and looks like one surface.
    // The sheet also sits flat, because Material lightens a raised sheet's color in dark mode.
    val color = MaterialColors.getColor(requireActivity(), android.R.attr.colorBackground, "ModalSheet")
    sheet.doOnNextLayout {
      val background = it.background as MaterialShapeDrawable
      background.fillColor = ColorStateList.valueOf(color)
      background.elevation = 0f
      it.elevation = 0f
    }
    updateSheet()
    dialog.behavior.state = openingState()
  }

  /** Applies the screen's sheet heights, grabber and corners. */
  fun updateSheet() {
    val dialog = requireDialog() as BottomSheetDialog
    val behavior = dialog.behavior
    val window = requireActivity().window.decorView
    val detents = screen.sheetDetents
    val heights = detents.map { (window.height * it).toInt() }
    // Material adds the navigation bar's height to the lowest stop, so it's taken off here to stop where asked.
    val navigationBar = ViewCompat.getRootWindowInsets(window)!!.getInsets(WindowInsetsCompat.Type.navigationBars())
    val lowest = heights.first() - navigationBar.bottom
    behavior.maxHeight = heights.last()
    when (heights.size) {
      1 -> {
        behavior.isFitToContents = true
        behavior.skipCollapsed = true
      }
      2 -> {
        behavior.isFitToContents = true
        behavior.skipCollapsed = false
        behavior.peekHeight = lowest
      }
      else -> {
        behavior.isFitToContents = false
        behavior.skipCollapsed = false
        behavior.peekHeight = lowest
        behavior.halfExpandedRatio = detents[1].toFloat()
        behavior.expandedOffset = window.height - heights[2]
      }
    }
    handle.visibility = if (screen.sheetGrabberVisible ?: true) View.VISIBLE else View.GONE
    val sheet = dialog.findViewById<View>(com.google.android.material.R.id.design_bottom_sheet)!!
    sheet.doOnLayout { updateCorners(it.background as MaterialShapeDrawable) }
  }

  private fun openingState(): Int {
    val count = screen.sheetDetents.size
    val index = screen.sheetInitialDetentIndex?.toInt() ?: 0
    val position = if (index == -1) count - 1 else index
    return when (position) {
      count - 1 -> BottomSheetBehavior.STATE_EXPANDED
      0 -> BottomSheetBehavior.STATE_COLLAPSED
      else -> BottomSheetBehavior.STATE_HALF_EXPANDED
    }
  }

  private fun updateCorners(background: MaterialShapeDrawable) {
    // Material's own corners are kept, so clearing the option brings them back.
    val default = defaultShape ?: background.shapeAppearanceModel.also { defaultShape = it }
    val radius = screen.sheetCornerRadius
    if (radius == null) {
      background.shapeAppearanceModel = default
      return
    }
    val pixels = (radius * resources.displayMetrics.density).toFloat()
    background.shapeAppearanceModel = default.toBuilder()
      .setTopLeftCorner(CornerFamily.ROUNDED, pixels)
      .setTopRightCorner(CornerFamily.ROUNDED, pixels)
      .build()
  }

  // Android only calls this when the user drags the sheet down, taps outside it, or presses Back, not when our code closes it.
  override fun onCancel(dialog: DialogInterface) {
    super.onCancel(dialog)
    onUserDismiss()
  }

  /** Slides the sheet away. The animation can finish after the Activity saves state. NitroActivity rebuilds fragments from JS. */
  fun close() {
    val dialog = dialog as BottomSheetDialog?
    if (view?.isLaidOut == true) dialog?.behavior?.let(::keepClosing)
    // Material never finishes the animation of a sheet that hasn't been laid out yet.
    // TODO: Always close with the animation once Material releases a fix for
    // https://github.com/material-components/material-components-android/issues/5111
    else dialog?.dismissWithAnimation = false
    dismissAllowingStateLoss()
  }

  /** Stops a finger that is still on the sheet from catching it again and leaving it open. */
  private fun keepClosing(behavior: BottomSheetBehavior<*>) {
    behavior.isDraggable = false
    behavior.addBottomSheetCallback(
      object : BottomSheetBehavior.BottomSheetCallback() {
        override fun onStateChanged(bottomSheet: View, newState: Int) {
          // Material still puts the sheet back when a scroll inside it ends during the animation.
          // TODO: Remove this callback once Material releases a fix for
          // https://github.com/material-components/material-components-android/issues/5112
          val rests = newState == BottomSheetBehavior.STATE_EXPANDED ||
            newState == BottomSheetBehavior.STATE_HALF_EXPANDED ||
            newState == BottomSheetBehavior.STATE_COLLAPSED
          if (rests) behavior.state = BottomSheetBehavior.STATE_HIDDEN
        }

        override fun onSlide(bottomSheet: View, slideOffset: Float) {}
      },
    )
  }

  fun updateHeader() {
    toolbar.title = screen.title ?: ""
    toolbar.visibility = if (screen.headerShown) View.VISIBLE else View.GONE
    back.isEnabled = screen.onAndroidBackPress != null
  }
}
