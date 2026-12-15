import { useLayoutEffect, useRef } from 'react'
import { afterEach, describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Application, Keyboard, TextInput, View, type TextInputRef } from 'nitro-ui-renderer'
import { NavigationContainer, createStackNavigator, useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'

type Routes = { Home: undefined; Detail: undefined }
const Stack = createStackNavigator<Routes>()

// On iOS the pushed screen's views are not in a window yet when it mounts, so focusing them used to fail.
async function pushScreen(Detail: () => React.ReactNode) {
  let push: (() => void) | undefined
  let ready = false
  function Home() {
    const navigation = useNavigation<StackNavigationProp<Routes>>()
    useLayoutEffect(() => {
      push = () => navigation.push('Detail')
    }, [navigation])
    return <View layout={{ flex: 1 }} />
  }
  await render(
    <NavigationContainer onReady={() => { ready = true }}>
      <Stack.Navigator>
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Detail" component={Detail} />
      </Stack.Navigator>
    </NavigationContainer>,
  )
  // A push before the container is ready is dropped.
  await waitFor(() => expect(ready && push !== undefined).toBe(true))
  push?.()
}

describe('a TextInput on a screen that is being pushed', () => {
  afterEach(async () => {
    await Keyboard.dismiss({ animated: false })
  })

  it('takes focus with autoFocus', async () => {
    let input: TextInputRef | undefined
    function Detail() {
      const ref = useRef<TextInputRef>(null)
      useLayoutEffect(() => {
        input = ref.current ?? undefined
      }, [])
      return <TextInput autoFocus ref={ref} />
    }
    await pushScreen(Detail)
    await waitFor(() => expect(input?.isFocused).toBe(true), { timeout: 3000 })
  })

  it('takes focus from focus() called while the screen mounts', async () => {
    let input: TextInputRef | undefined
    let focused: boolean | undefined
    function Detail() {
      const ref = useRef<TextInputRef>(null)
      useLayoutEffect(() => {
        input = ref.current ?? undefined
        focused = ref.current?.focus()
      }, [])
      return <TextInput ref={ref} />
    }
    await pushScreen(Detail)
    await waitFor(() => expect(input?.isFocused).toBe(true), { timeout: 3000 })
    expect(focused).toBe(true)
  })

  it('skips a waiting focus when the input attaches hidden', async () => {
    let visible: TextInputRef | undefined
    let hidden: TextInputRef | undefined
    function Detail() {
      const visibleRef = useRef<TextInputRef>(null)
      const hiddenRef = useRef<TextInputRef>(null)
      useLayoutEffect(() => {
        visible = visibleRef.current ?? undefined
        hidden = hiddenRef.current ?? undefined
        hiddenRef.current?.setHidden(true)
        hiddenRef.current?.focus()
      }, [])
      // On iOS the hidden input reaches the window after the visible one, so it would take focus from it.
      return (
        <View layout={{ flex: 1 }}>
          <TextInput autoFocus ref={visibleRef} />
          <TextInput ref={hiddenRef} />
        </View>
      )
    }
    await pushScreen(Detail)
    await waitFor(() => expect(visible?.isFocused).toBe(true), { timeout: 3000 })
    expect(hidden?.isFocused).toBe(false)
  })
})

describe('a TextInput that is not in a window yet', () => {
  afterEach(async () => {
    await Keyboard.dismiss({ animated: false })
  })

  it('skips its waiting focus when it attaches hidden', async () => {
    let host: ReturnType<typeof Application.createView> | undefined
    let visible: TextInputRef | undefined
    function Host() {
      const hostRef = useRef<ReturnType<typeof Application.createView>>(null)
      const visibleRef = useRef<TextInputRef>(null)
      useLayoutEffect(() => {
        host = hostRef.current ?? undefined
        visible = visibleRef.current ?? undefined
      }, [])
      return (
        <View ref={hostRef} layout={{ flex: 1 }}>
          <TextInput ref={visibleRef} />
        </View>
      )
    }
    await render(<Host />)
    const hostView = host
    if (hostView === undefined) throw new Error('The host view is not mounted.')
    visible?.focus()
    await waitFor(() => expect(visible?.isFocused).toBe(true), { timeout: 3000 })

    // Built outside React so the test controls when the input first reaches a window.
    const container = Application.createView()
    const input = Application.createTextInput(false)
    container.appendChild(input)
    container.setHidden(true)
    expect(input.focus()).toBe(true)
    expect(input.isFocused).toBe(false)
    hostView.appendChild(container)
    try {
      expect(input.isFocused).toBe(false)
      expect(visible?.isFocused).toBe(true)
    } finally {
      hostView.removeChild(container)
    }
  })
})
