import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { Keyboard, ScrollView, ScrollViewContent, TapGestureRecognizer, TextInput, View, useKeyboardInset, useSafeAreaInsets, type KeyboardDismissOptions, type TextInputRef, type TextRange } from 'nitro-ui-renderer'
import { Text } from './Text'

const initialMessage = 'First line\nSecond line'

export function TextInputScreen() {
  const navigation = useNavigation<StackNavigationProp<{ TextInput: undefined }>>()
  const insets = useSafeAreaInsets()
  const keyboardInset = useKeyboardInset()
  const bottomPadding = insets.bottom + keyboardInset
  const [name, setName] = useState('HANNO')
  const [message, setMessage] = useState(initialMessage)
  const [status, setStatus] = useState('Ready')
  const [selection, setSelection] = useState<TextRange | undefined>()
  const messageRef = useRef<TextInputRef>(null)
  const focusGesture = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => {
      const input = messageRef.current
      if (input !== null) {
        const focused = input.focus()
        setStatus(focused ? 'Message focused' : 'Focus unavailable')
      }
    }
    return gesture
  }, [])
  const blurGesture = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => {
      const input = messageRef.current
      if (input !== null) {
        const blurred = input.blur()
        setStatus(blurred ? 'Message blurred' : 'Blur unavailable')
      }
    }
    return gesture
  }, [])

  const { dismissGesture, keepFocusGesture, dismissWithoutAnimationGesture } = useMemo(() => {
    async function dismissKeyboard(options?: KeyboardDismissOptions) {
      const wasMessageFocused = messageRef.current?.isFocused === true
      try {
        await Keyboard.dismiss(options)
        if (wasMessageFocused) {
          setStatus(messageRef.current?.isFocused ? 'Keyboard hidden, message focused' : 'Keyboard hidden, message blurred')
        } else {
          setStatus('Keyboard hidden')
        }
      } catch (error) {
        setStatus(error instanceof Error ? error.message : 'Keyboard dismissal failed')
      }
    }

    function createDismissGesture(options?: KeyboardDismissOptions) {
      const gesture = new TapGestureRecognizer()
      gesture.onTap = () => { void dismissKeyboard(options) }
      return gesture
    }

    return {
      dismissGesture: createDismissGesture(),
      keepFocusGesture: createDismissGesture({ keepFocus: true }),
      dismissWithoutAnimationGesture: createDismissGesture({ animated: false }),
    }
  }, [])

  const changed = message !== initialMessage
  useLayoutEffect(() => {
    if (!changed) return
    const discardMessage = () => {
      const field = messageRef.current
      if (field !== null) field.setText(initialMessage)
      setMessage(initialMessage)
      setStatus('Discarded message edits')
    }
    navigation.setOptions({ onAndroidBackPress: discardMessage })
    return () => navigation.setOptions({ onAndroidBackPress: undefined })
  }, [navigation, changed])

  let selectionText: string
  if (selection === undefined) {
    selectionText = 'Selection unavailable'
  } else {
    selectionText = `Selection: ${selection.start}-${selection.end}`
  }

  return (
    <View layout={{ flex: 1, paddingTop: insets.top, paddingBottom: bottomPadding }}>
      <ScrollView>
        <ScrollViewContent layout={{ padding: 16 }}>
          <View layout={{ flexDirection: 'row', marginBottom: 12 }}>
            <Text
              layout={{ padding: 10, marginRight: 12 }}
              gestureRecognizers={[focusGesture]}
            >Focus message</Text>
            <Text
              layout={{ padding: 10 }}
              gestureRecognizers={[blurGesture]}
            >Blur message</Text>
          </View>
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
            <Text
              layout={{ padding: 10, marginRight: 12 }}
              gestureRecognizers={[dismissGesture]}
            >Dismiss keyboard</Text>
            <Text
              layout={{ padding: 10, marginRight: 12 }}
              gestureRecognizers={[keepFocusGesture]}
            >Hide and keep focus</Text>
            <Text
              layout={{ padding: 10 }}
              gestureRecognizers={[dismissWithoutAnimationGesture]}
            >Hide without animation</Text>
          </View>
          <Text>{status}</Text>
          <Text layout={{ marginTop: 12 }}>Single-line input with uppercase transform</Text>
          <TextInput
            autoFocus
            defaultValue="HANNO"
            onBeforeTextChange={(edit) => {
              return edit.proposedText.toUpperCase()
            }}
            onTextChanged={(change) => {
              setName(change.text)
            }}
            placeholder="Name"
            layout={{ padding: 10, marginTop: 8, marginBottom: 8 }}
            style={{ background: 0xf0f0f0ff, cornerRadius: 6 }}
          />
          <Text>{`Name: ${name}`}</Text>
          <Text layout={{ marginTop: 16 }}>Input wraps its content</Text>
          <View layout={{ flexDirection: 'row', marginTop: 8, marginBottom: 8 }}>
            <TextInput
              defaultValue="Hello"
              layout={{ flexShrink: 1, padding: 10 }}
              style={{ background: 0xf0f0f0ff, cornerRadius: 6 }}
            />
          </View>
          <Text layout={{ marginTop: 16 }}>Multiline input</Text>
          <TextInput
            ref={messageRef}
            multiline
            defaultValue={initialMessage}
            placeholder="Message"
            onTextChanged={(change) => {
              setMessage(change.text)
            }}
            onSelectionChanged={(change) => {
              setSelection(change.selectedTextRange)
            }}
            layout={{ height: 100, padding: 10, marginTop: 8, marginBottom: 8 }}
            style={{ background: 0xf0f0f0ff, cornerRadius: 6 }}
          />
          <Text>{`Message: ${message}`}</Text>
          <Text>{selectionText}</Text>
          <Text layout={{ marginTop: 16 }}>Input that rejects edits</Text>
          <TextInput
            defaultValue="locked"
            onBeforeTextChange={(edit) => {
              return edit.text
            }}
            layout={{ padding: 10, marginTop: 8 }}
            style={{ background: 0xf0f0f0ff, cornerRadius: 6 }}
          />
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
