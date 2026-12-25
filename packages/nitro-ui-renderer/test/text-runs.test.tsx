import { afterEach, expect, mock, test } from 'bun:test'
import { Component, Fragment, type ReactNode } from 'react'
import { FakeLabel, Text, View, mount } from './listHarness'

const originalWarn = console.warn
afterEach(() => { console.warn = originalWarn })

function mountText(content: ReactNode) {
  const tree = mount()
  tree.render(content)
  const label = tree.root.children[0]
  if (!(label instanceof FakeLabel)) throw new Error('Expected a label')
  return { tree: tree, label: label }
}

test('nested Text becomes runs that inherit the style of the Text around them', () => {
  const open = () => {}
  const { tree, label } = mountText(
    <Text>
      {'Accept the '}
      <Text color={0xff0000ff} onPress={open}>terms <Text fontWeight="bold">of service</Text></Text>
      {false}
      {['.']}
    </Text>,
  )
  expect(label.children).toEqual([])
  expect(label.runs).toEqual([
    { text: 'Accept the ' },
    { text: 'terms ', color: 0xff0000ff, onPress: open },
    { text: 'of service', color: 0xff0000ff, fontWeight: 'bold', onPress: open },
    { text: '.' },
  ])
  tree.unmount()
})

test('a Fragment only groups its children, at any depth', () => {
  const open = () => {}
  const { tree, label } = mountText(
    <Text>Read <>your <Text onPress={open}><>in</><Fragment key="box">box</Fragment></Text></></Text>,
  )
  expect(label.runs).toEqual([
    { text: 'Read ' },
    { text: 'your ' },
    { text: 'in', onPress: open },
    { text: 'box', onPress: open },
  ])
  tree.render(<Text>Read <>it</></Text>)
  expect(label.runs).toBeUndefined()
  expect(label.text).toBe('Read it')
  tree.unmount()
})

test('nested Text without styles stays plain text', () => {
  const { tree, label } = mountText(<Text>Hello <Text>world</Text></Text>)
  expect(label.text).toBe('Hello world')
  expect(label.runs).toBeUndefined()
  tree.unmount()
})

test('onPress makes the whole Text pressable, whichever way its content is set', () => {
  const press = () => {}
  const contents = [
    <Text key="a" onPress={press}>Hi</Text>,
    <Text key="b" children="Hi" onPress={press} />,
    <Text key="c" onPress={press} text="Hi" />,
    <Text key="d" text="Hi" onPress={press} />,
  ]
  for (const content of contents) {
    const { tree, label } = mountText(content)
    expect(label.runs).toEqual([{ text: 'Hi', onPress: press }])
    expect(label.isUserInteractionEnabled).toBe(true)
    tree.unmount()
  }
})

test('adding and removing onPress keeps the text and only then takes touches', () => {
  const press = () => {}
  const { tree, label } = mountText(<Text>Hi</Text>)
  tree.render(<Text onPress={press}>Hi</Text>)
  expect(label.runs).toEqual([{ text: 'Hi', onPress: press }])
  tree.render(<Text onPress={press}>Bye</Text>)
  expect(label.runs).toEqual([{ text: 'Bye', onPress: press }])
  tree.render(<Text>Bye</Text>)
  expect(label.runs).toBeUndefined()
  expect(label.text).toBe('Bye')
  expect(label.isUserInteractionEnabled).toBe(false)
  tree.unmount()
})

test('isUserInteractionEnabled={false} wins over onPress', () => {
  const { tree, label } = mountText(<Text isUserInteractionEnabled={false} onPress={() => {}}>Hi</Text>)
  expect(label.isUserInteractionEnabled).toBe(false)
  tree.unmount()
})

test('a render with equal runs does not set them on the native label again', () => {
  const open = () => {}
  const content = (link: string) => <Text>Read <Text onPress={open}>{link}</Text></Text>
  const { tree, label } = mountText(content('this'))
  const first = label.runs
  tree.render(content('this'))
  expect(label.runs).toBe(first)
  tree.render(content('that'))
  expect(label.runs?.map((run) => run.text)).toEqual(['Read ', 'that'])
  tree.unmount()
})

test('deleting a Text releases its press callbacks, also inside a deleted parent', () => {
  const tree = mount()
  tree.render(<View><Text>Read <Text onPress={() => {}}>this</Text></Text></View>)
  const label = tree.root.children[0]?.children[0]
  if (!(label instanceof FakeLabel)) throw new Error('Expected a label')
  expect(label.runs).toHaveLength(2)
  tree.render(null)
  tree.unmount()
  expect(label.runs).toBeUndefined()
})

test('a component inside Text throws instead of rendering nothing', () => {
  function Link() { return <Text>link</Text> }
  const errors: unknown[] = []
  class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
    override state = { failed: false }
    static getDerivedStateFromError() { return { failed: true } }
    override componentDidCatch(error: unknown) { errors.push(error) }
    override render() { return this.state.failed ? null : this.props.children }
  }
  const tree = mount()
  tree.render(<Boundary><Text>Read <Link /></Text></Boundary>)
  expect(errors).toHaveLength(1)
  expect(String(errors[0])).toContain('A component that renders a Text cannot be nested.')
  tree.unmount()
})

test('the core-text hint names the component of a plain Text and skips styled ones', () => {
  mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))
  const warnings: unknown[] = []
  console.warn = (message: unknown) => { warnings.push(message) }
  function Styled() {
    return (
      <View>
        <Text numberOfLines={1}>Read <Text fontWeight="bold">this</Text></Text>
        <Text numberOfLines={1} onPress={() => {}}>Press</Text>
        <Text numberOfLines={1} textDecorationLine="underline">Line</Text>
        <Text numberOfLines={1}>{['Price ', ['$', '5'], false]}</Text>
      </View>
    )
  }
  function Plain() { return <Text numberOfLines={1}>{'Total '}{'5'}</Text> }
  const tree = mount()
  tree.render(<View><Styled /><Plain /></View>)
  expect(warnings).toHaveLength(1)
  expect(warnings[0]).toContain('A Text in Plain ("Total 5")')
  tree.unmount()
})
