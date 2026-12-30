package com.margelo.nitro.navigation

import android.view.View
import android.view.ViewGroup
import android.view.animation.AnimationUtils
import android.widget.LinearLayout
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.findViewTreeLifecycleOwner
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.renderer.*
import kotlin.math.roundToInt

/** Android's medium window width, from which the sidebar and a detail fit side by side. */
private const val COLUMNS_MIN_WIDTH = 600f

/** Android's medium window height. A phone in landscape is wide enough but shorter, and keeps one column. */
private const val COLUMNS_MIN_HEIGHT = 480

/** The sidebar's width when the navigator sets none. */
private const val DEFAULT_SIDEBAR_WIDTH = 320.0

/** The inspector's width when the navigator sets none. */
private const val DEFAULT_INSPECTOR_WIDTH = 320.0

/** The least width the detail keeps beside the inspector's column when the navigator sets none. */
private const val DEFAULT_MINIMUM_DETAIL_WIDTH = 320.0

/** One of the split's stacks, with the screens the split has put in it. */
private class SplitColumn(val stack: HybridNavigationStack) {
  val screens = mutableListOf<HybridNavigationScreen>()
  val view: View
    get() = stack.nativeState.view
}

// The split is a row of stacks: the sidebar's, the one for the screens opened from it, and the inspector's.
// Side by side they are its columns. When the first two don't fit, it shows the second while that has screens, and the sidebar's otherwise.
// A route stays in its stack through both, so folding and unfolding leave its fragment alone.
class HybridNavigationSplit
private constructor(
  private val container: LinearLayout,
  private val sidebar: SplitColumn,
  private val detail: SplitColumn,
  private val inspector: SplitColumn,
  override val nativeState: ViewState,
) : HybridNavigationSplitSpec(), NativeView, ViewOperations by nativeState, ActivityAttachment {
  // The first screen is shown in place of a detail and the second is the inspector. The rest are the routes, starting with the sidebar.
  private val screens = mutableListOf<HybridNavigationScreen>()
  private val popListeners = mutableSetOf<Callback<(Double) -> Unit>>()
  private val collapsedListeners = mutableSetOf<Callback<(Boolean) -> Unit>>()
  private val displayModeListeners = mutableSetOf<Callback<(SplitDisplayMode) -> Unit>>()
  private val inspectorHiddenListeners = mutableSetOf<Callback<() -> Unit>>()
  private var updateScheduled = false
  private var waitsForStart = false
  // Whether the inspector fits as a column. Where it doesn't, it is a sheet.
  private var inspectorFits = false
  // Whether the sidebar fits beside the detail and the inspector's column.
  private var sidebarFits = false
  // What showSidebar and hideSidebar last asked for, until the navigator next sets the mode it prefers.
  private var sidebarShown: Boolean? = null

  override var isCollapsed: Boolean = true
    private set

  // Android has one way to show the sidebar, which is beside the detail.
  override var displayMode: SplitDisplayMode = SplitDisplayMode.SIDEBARBESIDEDETAIL
    private set

  override var prefersCollapsed: Boolean = false
    set(value) {
      field = value
      scheduleUpdate()
    }

  override var preferredDisplayMode: SplitDisplayMode = SplitDisplayMode.AUTOMATIC
    set(value) {
      field = value
      sidebarShown = null
      scheduleUpdate()
    }

  // Android has no other way to place the sidebar and no system button for it.
  override var preferredSplitBehavior: SplitBehavior = SplitBehavior.AUTOMATIC
  override var showsSidebarToggle: Boolean = true

  override var preferredSidebarWidth: Double? = null
    set(value) {
      field = value
      scheduleUpdate()
    }

  override var minimumSidebarWidth: Double? = null
    set(value) {
      field = value
      scheduleUpdate()
    }

  override var maximumSidebarWidth: Double? = null
    set(value) {
      field = value
      scheduleUpdate()
    }

  override var inspectorVisible: Boolean = false
    set(value) {
      field = value
      scheduleUpdate()
    }

  override var preferredInspectorWidth: Double? = null
    set(value) {
      field = value
      scheduleUpdate()
    }

  override var minimumDetailWidth: Double? = null
    set(value) {
      field = value
      scheduleUpdate()
    }

  init {
    AndroidHost.register(this)
    nativeState.bind(this)
    for (column in listOf(sidebar, detail, inspector)) column.stack.nativeState.parentReference = this
    inspector.stack.handlesBack = false
    detail.stack.popsOnBack = false
    // The sidebar's stack keeps its one screen, so all it pops is the inspector's sheet when the user closes that.
    val closed: Callback<(Double) -> Unit> = Callback.native { _: Double -> didCloseSheet() }
    sidebar.stack.addOnPopListener(closed)
    val popped: Callback<(Double) -> Unit> = Callback.native { count: Double -> didPop(count.toInt()) }
    detail.stack.addOnPopListener(popped)
    container.addOnLayoutChangeListener { _, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom ->
      val resized = right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop
      if (resized) scheduleUpdate()
    }
    update()
  }

  // A change can still wait for an Activity that was destroyed before it started again. The next Activity takes it up.
  override fun onActivityAttached(activity: FragmentActivity) = scheduleUpdate()

  override fun onActivityDetached() = Unit

  override fun attachTo(parent: HybridViewControllerSpec) {
    for (column in listOf(sidebar, detail, inspector)) column.stack.attachTo(parent)
  }

  override fun removeFromParent() {
    // A change still waiting is made first, so the stacks hold what React has when it attaches them again.
    update()
    for (column in listOf(sidebar, detail, inspector)) column.stack.removeFromParent()
  }

  override fun showSidebar() {
    if (isCollapsed) return
    sidebarShown = true
    // Android has no way to show the sidebar over the detail. So where the inspector's column leaves it no room, the sidebar takes that column's place.
    if (!sidebarFits && inspector.screens.isNotEmpty()) closeInspector()
    scheduleUpdate()
  }

  override fun hideSidebar() {
    if (isCollapsed) return
    sidebarShown = false
    scheduleUpdate()
  }

  override fun appendChild(child: HybridViewSpec) {
    require(child is HybridNavigationScreen) {
      "NavigationSplit only accepts NavigationScreen children."
    }
    screens.remove(child)
    screens.add(child)
    child.nativeState.parentReference = this
    scheduleUpdate()
  }

  override fun insertBefore(child: HybridViewSpec, beforeChild: HybridViewSpec) {
    if (child === beforeChild) return
    require(child is HybridNavigationScreen) {
      "NavigationSplit only accepts NavigationScreen children."
    }
    require(beforeChild in screens) { "beforeChild does not belong to this split." }
    screens.remove(child)
    val index = screens.indexOf(beforeChild)
    screens.add(index, child)
    child.nativeState.parentReference = this
    scheduleUpdate()
  }

  override fun removeChild(child: HybridViewSpec) {
    if (child !is HybridNavigationScreen)
      error("NavigationSplit only accepts NavigationScreen children.")
    val removed = screens.remove(child)
    child.nativeState.parentReference = null
    if (removed) scheduleUpdate()
  }

  // Back on a screen opened from the sidebar. The stack keeps the screen until React removes it, which the screen can refuse.
  private fun didPop(count: Int) {
    // React can have removed a screen that the stack keeps until the split next changes. Then there is nothing left to tell it.
    val known = detail.screens.takeLast(count).count { it in screens }
    if (known == 0) return
    val current = popListeners.toList()
    for (listener in current) listener.callOnUI(known.toDouble())
  }

  // The stack has already closed the sheet.
  private fun didCloseSheet() {
    val panel = screens.getOrNull(1) ?: return
    sidebar.screens.remove(panel)
    closeInspector()
  }

  // React shows the inspector until it hears here that it closed.
  // It hears after the call that closed it, in an update of its own, so its state can't end where it started while the inspector is closed.
  private fun closeInspector() {
    inspectorVisible = false
    container.post {
      val current = inspectorHiddenListeners.toList()
      for (listener in current) listener.callOnUI()
    }
  }

  // One commit can remove a detail and add another, and the split only changes for what is left after it.
  private fun scheduleUpdate() {
    // Nothing shows before the split is in a window, so there it changes at once.
    if (!container.isAttachedToWindow) {
      update()
      return
    }
    if (updateScheduled) return
    updateScheduled = true
    container.post {
      updateScheduled = false
      update()
    }
  }

  // The stacks can't change while the Activity is stopped, and each catches up on its own as it starts.
  // In that order the inspector can't change stacks, so the split waits for the start and changes them itself.
  private val startObserver =
    object : DefaultLifecycleObserver {
      override fun onStart(owner: LifecycleOwner) {
        stopWaiting(owner)
        update()
      }

      override fun onDestroy(owner: LifecycleOwner) = stopWaiting(owner)
    }

  private fun stopWaiting(owner: LifecycleOwner) {
    owner.lifecycle.removeObserver(startObserver)
    waitsForStart = false
  }

  private fun update() {
    val owner = container.findViewTreeLifecycleOwner()
    if (owner != null && owner.lifecycle.currentState == Lifecycle.State.CREATED) {
      if (waitsForStart) return
      waitsForStart = true
      owner.lifecycle.addObserver(startObserver)
      return
    }
    val density = nativeState.density
    val configuration = container.resources.configuration
    // Until its first layout, the split goes by the window's width.
    val width = if (container.isLaidOut) container.width / density else configuration.screenWidthDp.toFloat()
    val fits = width >= COLUMNS_MIN_WIDTH && configuration.screenHeightDp >= COLUMNS_MIN_HEIGHT
    val collapsed = prefersCollapsed || !fits
    val minimum = minimumSidebarWidth ?: 0.0
    val maximum = minOf(maximumSidebarWidth ?: Double.MAX_VALUE, width.toDouble())
    val preferred = preferredSidebarWidth ?: DEFAULT_SIDEBAR_WIDTH
    val sidebarWidth = preferred.coerceAtMost(maximum).coerceAtLeast(minimum)
    val inspectorWidth = preferredInspectorWidth ?: DEFAULT_INSPECTOR_WIDTH
    val detailWidth = minimumDetailWidth ?: DEFAULT_MINIMUM_DETAIL_WIDTH
    val changed = collapsed != isCollapsed
    isCollapsed = collapsed
    // The inspector is a column while the detail keeps its least width beside it.
    inspectorFits = !collapsed && width - inspectorWidth >= detailWidth
    sidebarFits = width - inspectorWidth - sidebarWidth >= detailWidth
    // A new arrangement shows at once.
    updateScreens(!changed)
    val hasDetails = screens.size > 3
    val showsInspector = inspector.screens.isNotEmpty()
    val wantsSidebar = sidebarShown ?: (preferredDisplayMode != SplitDisplayMode.DETAILONLY)
    // A sidebar that would leave the detail less than its least width beside the inspector steps aside for it.
    val hidesSidebar = !wantsSidebar || (showsInspector && !sidebarFits)
    val showsSidebar = if (collapsed) !hasDetails else !hidesSidebar
    // In one column, going between the sidebar and its details fades like a push.
    val fades = collapsed && !changed && container.isAttachedToWindow
    show(sidebar.view, showsSidebar, fades)
    show(detail.view, !collapsed || hasDetails, fades)
    show(inspector.view, showsInspector, false)
    // Beside the screens opened from it, the sidebar leaves Back to them, like a screen under them.
    sidebar.stack.isCovered = hasDetails || !showsSidebar
    // Alone, the sidebar fills the split like the details do.
    resize(sidebar.view, if (collapsed) 0 else (sidebarWidth * density).roundToInt(), if (collapsed) 1f else 0f)
    resize(inspector.view, (inspectorWidth * density).roundToInt(), 0f)
    if (changed) {
      val current = collapsedListeners.toList()
      for (listener in current) listener.callOnUI(collapsed)
    }
    val mode = if (hidesSidebar) SplitDisplayMode.DETAILONLY else SplitDisplayMode.SIDEBARBESIDEDETAIL
    if (collapsed || mode == displayMode) return
    displayMode = mode
    val current = displayModeListeners.toList()
    for (listener in current) listener.callOnUI(mode)
  }

  private fun updateScreens(fades: Boolean) {
    val panel = screens.getOrNull(1)
    val routes = screens.drop(2)
    val details = routes.drop(1)
    val shown = listOfNotNull(panel).filter { inspectorVisible }
    // As a sheet, the inspector is the sidebar's stack's, which has a screen for it to cover whatever is open.
    val sheet = if (inspectorFits || routes.isEmpty()) emptyList() else shown
    val beside = if (inspectorFits) shown else emptyList()
    // The screen shown in place of a detail only shows beside the sidebar.
    val shownDetails = if (details.isEmpty() && !isCollapsed) screens.take(1) else details
    val wanted = listOf(Pair(sidebar, routes.take(1) + sheet), Pair(detail, shownDetails), Pair(inspector, beside))
    // A fragment has one manager at a time. So before any stack takes a screen, each lets go at once of the screens another one takes, and of the inspector when it stops showing it.
    for ((column, list) in wanted) {
      val elsewhere = wanted.filter { (other, _) -> other !== column }.flatMap { (_, taken) -> taken }
      val kept = column.screens.filter { it !in elsewhere && (it !== panel || it in list) }
      // A sheet covers a screen of its stack, so it doesn't stay when that screen goes to another one.
      val alone = column === sidebar && kept.firstOrNull() === panel
      set(column, if (alone) emptyList() else kept, false)
    }
    // The inspector's column shows and hides at once, and so does what changes in a stack that is hidden.
    for ((column, list) in wanted) set(column, list, fades && column !== inspector && column.view.visibility == View.VISIBLE)
    // The stacks name themselves the parent of the screens they hold, and those are the split's children.
    for (screen in screens) screen.nativeState.parentReference = this
    // In one column the sidebar is under the details, so Back leaves the first of them too.
    detail.stack.minimumScreens = if (isCollapsed && details.isNotEmpty()) 0 else 1
    // Back belongs to the screen on top, which is the sidebar only while nothing is open from it.
    sidebar.stack.handlesBack = details.isEmpty()
  }

  private fun set(column: SplitColumn, next: List<HybridNavigationScreen>, animated: Boolean) {
    if (column.screens == next) return
    column.screens.clear()
    column.screens.addAll(next)
    column.stack.setScreens(next, animated)
  }

  private fun show(column: View, shown: Boolean, fades: Boolean) {
    val visibility = if (shown) View.VISIBLE else View.GONE
    if (column.visibility == visibility) return
    column.visibility = visibility
    if (!fades) {
      column.clearAnimation()
      return
    }
    val fade = if (shown) android.R.anim.fade_in else android.R.anim.fade_out
    val animation = AnimationUtils.loadAnimation(column.context, fade)
    column.startAnimation(animation)
  }

  private fun resize(column: View, width: Int, weight: Float) {
    val layout = column.layoutParams as LinearLayout.LayoutParams
    if (layout.width == width && layout.weight == weight) return
    layout.width = width
    layout.weight = weight
    column.layoutParams = layout
  }

  override fun addOnPopListener(listener: Callback<(Double) -> Unit>): ListenerSubscription {
    popListeners.add(listener)
    val remove: Callback<() -> Unit> =
      Callback.native {
        popListeners.remove(listener)
        Unit
      }
    return ListenerSubscription(remove)
  }

  // The stacks keep a screen until React removes it, so Back leaves nothing to put back.
  override fun restoreScreens() = Unit

  override fun addOnCollapsedChangedListener(listener: Callback<(Boolean) -> Unit>): ListenerSubscription {
    collapsedListeners.add(listener)
    val remove: Callback<() -> Unit> =
      Callback.native {
        collapsedListeners.remove(listener)
        Unit
      }
    return ListenerSubscription(remove)
  }

  override fun addOnDisplayModeChangedListener(listener: Callback<(SplitDisplayMode) -> Unit>): ListenerSubscription {
    displayModeListeners.add(listener)
    val remove: Callback<() -> Unit> =
      Callback.native {
        displayModeListeners.remove(listener)
        Unit
      }
    return ListenerSubscription(remove)
  }

  override fun addOnInspectorHiddenListener(listener: Callback<() -> Unit>): ListenerSubscription {
    inspectorHiddenListeners.add(listener)
    val remove: Callback<() -> Unit> =
      Callback.native {
        inspectorHiddenListeners.remove(listener)
        Unit
      }
    return ListenerSubscription(remove)
  }

  companion object : HybridNavigationSplitSpec.Companion {
    override fun constructor(): HybridNavigationSplit {
      val context = AndroidHost.context
      val root = LinearLayout(context)
      root.orientation = LinearLayout.HORIZONTAL
      root.isBaselineAligned = false
      val sidebar = SplitColumn(HybridNavigationStack.constructor())
      val detail = SplitColumn(HybridNavigationStack.constructor())
      val inspector = SplitColumn(HybridNavigationStack.constructor())
      for (column in listOf(sidebar, detail, inspector)) {
        val layout = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f)
        root.addView(column.view, layout)
      }
      val state = ViewState(root, laysOutDetached = true)
      return HybridNavigationSplit(root, sidebar, detail, inspector, state)
    }
  }
}
