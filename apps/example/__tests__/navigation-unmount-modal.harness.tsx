// UIKit keeps a sheet on screen after the controller that opened it is gone, so a stack that unmounts has to close its sheets.
// See margelo/nitro-ui#1559.
import { Suspense, use, useLayoutEffect } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { Text, View, useRootContext, type ViewController } from 'nitro-ui-renderer'
import { Platform } from 'nitro-ui-core'
import { NavigationContainer, createStackNavigator, useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'

type Routes = { Home: undefined; First: undefined; Second: undefined }
const Stack = createStackNavigator<Routes>()
const sheets: { First?: ViewController; Second?: ViewController } = {}
let closeSecond = () => {}

function Home() {
  return <View layout={{ flex: 1 }}><Text>Home</Text></View>
}

function First() {
  const controller = useRootContext()
  useLayoutEffect(() => { sheets.First = controller }, [controller])
  return <View layout={{ flex: 1 }}><Text>First</Text></View>
}

function Second() {
  const controller = useRootContext()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  useLayoutEffect(() => {
    sheets.Second = controller
    closeSecond = () => navigation.goBack()
  }, [controller, navigation])
  return <View layout={{ flex: 1 }}><Text>Second</Text></View>
}

function App() {
  return (
    <NavigationContainer initialState={{ index: 2, routes: [{ name: 'Home' }, { name: 'First' }, { name: 'Second' }] }}>
      <Stack.Navigator>
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="First" component={First} options={{ presentation: 'modal' }} />
        <Stack.Screen name="Second" component={Second} options={{ presentation: 'modal' }} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}

// A presented sheet sits below the top of its window. A closed one isn't in a window, so its frame starts at y = 0.
async function expectSheets(first: boolean, second: boolean) {
  await waitFor(() => {
    const presented = [sheets.First, sheets.Second].map((sheet) => sheet !== undefined && sheet.view.getFrameInWindow().y > 0)
    expect(presented).toEqual([first, second])
  }, { timeout: 3000 })
}

// Android closes the sheets itself, and a closed sheet's frame is different there.
const describeIOS = Platform.select({ ios: describe, android: describe.skip })

describeIOS('stack with open sheets', () => {
  it('keeps the lower sheet open when the top one closes', async () => {
    const screen = await render(<App />)
    await expectSheets(true, true)
    closeSecond()
    await expectSheets(true, false)
    await screen.unmount()
    await expectSheets(false, false)
  }, 15_000)

  it('closes every sheet when it unmounts', async () => {
    const screen = await render(<App />)
    await expectSheets(true, true)
    await screen.rerender(<View layout={{ flex: 1 }}><Text>Login</Text></View>)
    await expectSheets(false, false)
  }, 10_000)

  it('opens its sheets again after a Suspense fallback', async () => {
    let finish = () => {}
    const loading = new Promise<void>((resolve) => { finish = resolve })
    function Loader({ wait }: { wait: boolean }) {
      if (wait) use(loading)
      return null
    }
    const app = (wait: boolean) => (
      <Suspense fallback={<Text>Loading</Text>}>
        <Loader wait={wait} />
        <App />
      </Suspense>
    )
    const screen = await render(app(false))
    await expectSheets(true, true)
    await screen.rerender(app(true))
    await expectSheets(false, false)
    finish()
    await expectSheets(true, true)
    await screen.unmount()
    await expectSheets(false, false)
  }, 15_000)
})
