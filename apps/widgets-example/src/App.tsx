import { useMemo, useState } from 'react'
import { TapGestureRecognizer, Text, useColorScheme, View } from 'nitro-ui-renderer'
import { Widgets } from 'nitro-ui-widgets'

export function App() {
  const colorScheme = useColorScheme()
  const [reloads, setReloads] = useState(0)
  const reload = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => {
      Widgets.reloadAllTimelines()
      setReloads((count) => count + 1)
    }
    return [gesture]
  }, [])
  const foreground = colorScheme === 'dark' ? 'white' : 'black'
  let status: string
  if (reloads === 0) {
    status = ' '
  } else {
    const unit = reloads === 1 ? 'time' : 'times'
    status = `Asked WidgetKit to reload ${reloads} ${unit}`
  }
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 }}>
      <Text fontSize={28} fontWeight="bold" color={foreground}>
        Nitro Widgets
      </Text>
      <Text color={0x666666ff} layout={{ marginTop: 8 }}>
        Add the Agenda widget from the home screen.
      </Text>
      <View style={{ cornerRadius: 22, background: 'rgba(120, 120, 128, 0.16)' }} layout={{ marginTop: 24, paddingVertical: 12, paddingHorizontal: 20 }} gestureRecognizers={reload}>
        <Text color={foreground}>Reload widgets</Text>
      </View>
      <Text color={0x666666ff} layout={{ marginTop: 12 }}>
        {status}
      </Text>
    </View>
  )
}
