package com.margelo.nitro.renderer

import android.content.Context
import android.text.Editable
import android.text.Selection
import android.text.SpannableStringBuilder
import android.text.TextWatcher
import android.view.inputmethod.BaseInputConnection
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.TextView

internal class NativeTextInputView(context: Context) : EditText(context) {
  var decideEdit: ((String, String) -> String)? = null
  var onNativeChange: (() -> Unit)? = null
  var applyingText = false
  private var mutationDepth = 0
  private var compositionStart: String? = null
  private var showsKeyboardOnWindowFocus = false

  init {
    val factory =
      object : Editable.Factory() {
        override fun newEditable(source: CharSequence): Editable =
          DecisionEditable(source, this@NativeTextInputView)
      }
    setEditableFactory(factory)
    addTextChangedListener(
      object : TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}

        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}

        override fun afterTextChanged(s: Editable?) = changed()
      }
    )
  }

  val markedRange: TextRange?
    get() {
      val editable = text ?: return null
      val start = BaseInputConnection.getComposingSpanStart(editable)
      val end = BaseInputConnection.getComposingSpanEnd(editable)
      if (start < 0 || end < 0) return null
      val first = minOf(start, end).toDouble()
      val last = maxOf(start, end).toDouble()
      return TextRange(first, last)
    }

  override fun setText(text: CharSequence?, type: TextView.BufferType?) {
    val current = getText()?.toString() ?: ""
    val proposed = text?.toString() ?: ""
    val accepted = acceptedText(current, proposed)
    super.setText(accepted, type)
  }

  override fun onSelectionChanged(selStart: Int, selEnd: Int) {
    super.onSelectionChanged(selStart, selEnd)
    changed()
  }

  private fun changed() {
    if (applyingText || mutationDepth > 0) return
    val original = compositionStart
    if (markedRange == null && original != null) {
      compositionStart = null
      val proposed = text.toString()
      val accepted = decideEdit?.invoke(original, proposed) ?: proposed
      if (accepted != proposed) replaceText(accepted)
    }
    onNativeChange?.invoke()
  }

  internal fun beginMutation(composing: Boolean = false) {
    if (composing && compositionStart == null) compositionStart = text.toString()
    mutationDepth++
  }

  internal fun endMutation() {
    mutationDepth--
    changed()
  }

  internal fun acceptedText(current: String, proposed: String): String {
    if (applyingText || compositionStart != null || markedRange != null) return proposed
    return decideEdit?.invoke(current, proposed) ?: proposed
  }

  fun replaceText(value: String, caret: Int? = null) {
    val previousStart = selectionStart
    val previousEnd = selectionEnd
    applyingText = true
    try {
      setText(value)
      val start = caret ?: previousStart
      val end = caret ?: previousEnd
      if (start >= 0 && end >= 0) {
        val first = start.coerceAtMost(value.length)
        val last = end.coerceAtMost(value.length)
        setSelection(first, last)
      }
    } finally {
      applyingText = false
    }
  }

  /** Shows the keyboard for this focused input, waiting for window focus when needed. */
  fun showKeyboard() {
    if (!hasWindowFocus()) {
      showsKeyboardOnWindowFocus = true
      return
    }
    // The keyboard only serves this view after the focus change is processed.
    post {
      if (!hasFocus()) return@post
      // The window can lose focus before this runs, e.g. to a dialog. Wait for it again.
      if (!hasWindowFocus()) {
        showsKeyboardOnWindowFocus = true
        return@post
      }
      val keyboard = context.getSystemService(InputMethodManager::class.java)
      keyboard.showSoftInput(this, InputMethodManager.SHOW_IMPLICIT)
    }
  }

  fun cancelKeyboard() {
    showsKeyboardOnWindowFocus = false
  }

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (!hasWindowFocus || !showsKeyboardOnWindowFocus) return
    showsKeyboardOnWindowFocus = false
    if (hasFocus()) showKeyboard()
  }

  override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
    val connection = super.onCreateInputConnection(outAttrs) ?: return null
    return TextInputConnection(connection, this)
  }
}

private class DecisionEditable(source: CharSequence, private val editor: NativeTextInputView) :
  SpannableStringBuilder(source) {
  override fun replace(
    start: Int,
    end: Int,
    source: CharSequence,
    sourceStart: Int,
    sourceEnd: Int,
  ): SpannableStringBuilder {
    val current = toString()
    val replacement = source.subSequence(sourceStart, sourceEnd)
    val proposed = current.replaceRange(start, end, replacement)
    val accepted = editor.acceptedText(current, proposed)
    if (accepted == current && accepted != proposed) return this
    editor.beginMutation()
    try {
      if (accepted == proposed) return super.replace(start, end, source, sourceStart, sourceEnd)
      super.replace(0, length, accepted, 0, accepted.length)
      val lengthChange = accepted.length - proposed.length
      val editEnd = start + sourceEnd - sourceStart
      val caret = (editEnd + lengthChange).coerceIn(0, accepted.length)
      Selection.setSelection(this, caret)
      return this
    } finally {
      editor.endMutation()
    }
  }
}
