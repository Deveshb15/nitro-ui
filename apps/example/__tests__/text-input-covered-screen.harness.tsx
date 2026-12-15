import { useLayoutEffect } from 'react'
import { afterEach, describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Keyboard, TextInput, View, type TextInputRef } from 'nitro-ui-renderer'
import { NavigationContainer, createStackNavigator, useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'

type Routes = { Home: undefined; Detail: undefined }
const Stack = createStackNavigator<Routes>()

describe('a TextInput on a covered stack screen', () => {
  afterEach(async () => {
    await Keyboard.dismiss({ animated: false })
  })

  it('does not take focus', async () => {
    let input: TextInputRef | undefined
    let push: (() => void) | undefined
    let detailMounted = false
    let ready = false
    function Home() {
      const navigation = useNavigation<StackNavigationProp<Routes>>()
      useLayoutEffect(() => {
        push = () => navigation.push('Detail')
      }, [navigation])
      return <View layout={{ flex: 1 }}><TextInput ref={(ref) => { input = ref ?? undefined }} /></View>
    }
    function Detail() {
      useLayoutEffect(() => {
        detailMounted = true
      }, [])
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
    await waitFor(() => expect(detailMounted).toBe(true))
    // The covered screen is hidden once the push transition ends, and from then on its input refuses focus.
    // An earlier attempt can still focus it, so blur that to keep it from leaking into the final check.
    await waitFor(() => {
      const focused = input?.focus()
      if (focused === true) input?.blur()
      expect(focused).toBe(false)
    }, { timeout: 3000 })
    expect(input?.isFocused).toBe(false)
  })
})
