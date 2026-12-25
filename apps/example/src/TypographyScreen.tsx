import { useMemo, useState } from 'react'
import { ScrollView, ScrollViewContent, TapGestureRecognizer, Text as RendererText, View } from 'nitro-ui-renderer'
import { Text } from './Text'
import abel from './assets/fonts/Abel-Regular.ttf'

const preview = 'A custom font gives the same text a different voice.'
const longText = 'The quick brown fox jumps over the lazy dog. This sentence continues beyond the available space.'

export function TypographyScreen() {
  const [customFont, setCustomFont] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [linkTaps, setLinkTaps] = useState(0)
  const font = customFont ? abel : undefined
  const numberOfLines = expanded ? 0 : 2

  const fontToggle = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => { setCustomFont(value => !value) }
    return [gesture]
  }, [])
  const linesToggle = useMemo(() => {
    const gesture = new TapGestureRecognizer()
    gesture.onTap = () => { setExpanded(value => !value) }
    return [gesture]
  }, [])

  return (
    <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
      <ScrollViewContent layout={{ padding: 20 }}>
        <Text fontSize={30} font={abel} layout={{ marginBottom: 16 }}>Typography</Text>
        <Text fontSize={14} color="gray" layout={{ marginTop: 12, marginBottom: 12 }}>Tap the controls to change the font and line limit.</Text>
        <Text
          gestureRecognizers={fontToggle}
          color="#2f7cf6"
          layout={{ paddingVertical: 10 }}
        >
          {customFont ? 'Use system font' : 'Use bundled Abel font'}
        </Text>
        <View style={{ background: 0xeef2ffff }} layout={{ padding: 16, marginBottom: 12 }}>
          <Text textAlign="center" font={font} fontSize={28} lineHeight={36} color={0x25315aff}>
            {preview}
          </Text>
        </View>
        <Text fontSize={14} color="gray" layout={{ marginTop: 12, marginBottom: 12 }}>The same text using the system font</Text>
        <Text fontSize={28} lineHeight={36}>{preview}</Text>
        <Text fontSize={14} color="gray" layout={{ marginTop: 12, marginBottom: 12 }}>One line, with an ellipsis</Text>
        <View layout={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text font={abel} fontSize={22} numberOfLines={1} iosRenderer="core-text" ellipsizeMode="tail" layout={{ maxWidth: '70%' }}>
            Alexandra from the Community Garden
          </Text>
          <Text fontSize={14} color="gray">2h</Text>
        </View>
        <Text fontSize={14} color="gray" layout={{ marginTop: 12, marginBottom: 12 }}>One line, clipped</Text>
        <Text font={abel} fontSize={22} numberOfLines={1} iosRenderer="core-text" ellipsizeMode="clip">
          {longText}
        </Text>
        <Text
          gestureRecognizers={linesToggle}
          color="#2f7cf6"
          layout={{ paddingVertical: 10 }}
        >
          {expanded ? 'Limit to two lines' : 'Show every line'}
        </Text>
        <Text fontSize={22} lineHeight={30} numberOfLines={numberOfLines}>
          {longText}
        </Text>
        <Text fontSize={14} color="gray" layout={{ marginTop: 20, marginBottom: 12 }}>Text alignment</Text>
        {(['start', 'center', 'end', 'justify'] as const).map((align) => (
          <View key={align} layout={{ marginBottom: 8 }}>
            <Text fontSize={12} color="gray" layout={{ marginBottom: 2 }}>{align}</Text>
            <Text fontSize={16} textAlign={align}>{longText}</Text>
          </View>
        ))}
        <Text fontSize={14} color="gray" layout={{ marginTop: 20, marginBottom: 12 }}>Styled runs</Text>
        <Text fontSize={16} lineHeight={22}>
          {'I am at least 18 years old and accept the '}
          <RendererText textDecorationLine="underline" color={0x2f6fdeff} onPress={() => setLinkTaps((taps) => taps + 1)}>
            terms of service
          </RendererText>
          {'. '}
          <RendererText fontWeight="bold">Bold</RendererText>
          {' and '}
          <RendererText textDecorationLine="strikethrough">struck</RendererText>
          {` runs share one paragraph. Link taps: ${linkTaps}`}
        </Text>
      </ScrollViewContent>
    </ScrollView>
  )
}
