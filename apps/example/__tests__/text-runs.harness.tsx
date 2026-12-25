import { createRef, type ReactElement } from 'react'
import { describe, expect, it, render } from 'nitro-ui-harness'
import { Platform } from 'nitro-ui-core'
import { Text, View, type ViewRef } from 'nitro-ui-renderer'
import { Label } from '../../../packages/nitro-ui-renderer/src/hybrids'

// The harness cannot drive touches. LabelRunsTest covers presses on Android.

async function sizeOf(content: ReactElement) {
  const box = createRef<ViewRef>()
  const tree = await render(
    <View layout={{ width: 200, alignItems: 'flex-start' }}><View ref={box}>{content}</View></View>,
  )
  const frame = box.current?.getFrame()
  tree.unmount()
  if (frame === undefined) throw new Error('The text did not mount.')
  return { width: frame.width, height: frame.height }
}

describe('nested Text', () => {
  it('lays out like one paragraph', async () => {
    const plain = await sizeOf(<Text>I am old enough and accept the terms of service.</Text>)
    const nested = await sizeOf(
      <Text>I am old enough and accept the <Text textDecorationLine="underline" color="blue" onPress={() => {}}>terms of service</Text>.</Text>,
    )
    expect(nested).toEqual(plain)
    const line = await sizeOf(<Text>I am</Text>)
    expect(plain.height).toBeGreaterThan(line.height)
  })

  it('is measured again when a part changes', async () => {
    const box = createRef<ViewRef>()
    const content = (link: string) => (
      <View layout={{ alignItems: 'flex-start' }}>
        <View ref={box}><Text>Read <Text textDecorationLine="underline">{link}</Text></Text></View>
      </View>
    )
    const tree = await render(content('this'))
    const before = box.current?.getFrame().width ?? 0
    await tree.rerender(content('this and that'))
    const after = box.current?.getFrame().width ?? 0
    expect(before).toBeGreaterThan(0)
    expect(after).toBeGreaterThan(before)
  })

  it('measures the weight of each part', async () => {
    const regular = await sizeOf(<Text>illi illi</Text>)
    const mixed = await sizeOf(<Text>illi <Text fontWeight="bold">illi</Text></Text>)
    const bold = await sizeOf(<Text fontWeight="bold">illi illi</Text>)
    expect(mixed.width).toBeGreaterThan(regular.width)
    expect(bold.width).toBeGreaterThan(mixed.width)
  })
})

describe('Label.runs', () => {
  it('returns the runs it was given and shows the text again without them', () => {
    const label = new Label()
    label.text = 'plain'
    let presses = 0
    label.runs = [{ text: 'read ' }, { text: 'this', onPress: () => { presses += 1 } }]
    label.afterUpdate()
    label.runs[1]?.onPress?.()
    expect(presses).toBe(1)
    label.runs = undefined
    label.afterUpdate()
    expect(label.text).toBe('plain')
    label.dispose()
  })

  // Android ignores the renderer.
  if (Platform.OS === 'ios') it('is rejected by the core-text renderer', () => {
    const label = new Label('core-text')
    label.numberOfLines = 1
    label.runs = [{ text: 'read' }]
    expect(() => label.afterUpdate()).toThrow('draws a single style')
    label.runs = undefined
    label.textDecorationLine = 'underline'
    expect(() => label.afterUpdate()).toThrow('draws a single style')
    label.dispose()
  })
})
