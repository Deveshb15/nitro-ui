import { createRef } from 'react'
import { describe, expect, it, render, waitFor } from 'nitro-ui-harness'
import { List, ListDataSource, View, type ListRenderers, type ScrollEvent, type ViewRef } from 'nitro-ui-renderer'

// UIRefreshControl sits above the first row. A pull scrolls it into view, but a refresh that starts
// in code has to scroll there itself, or nobody sees the indicator.

const itemSize = 64
type RowTypes = { row: { index: number } }

function createScene(anchorIndex?: number) {
  const dataSource = new ListDataSource<RowTypes>()
  dataSource.replaceData(Array.from({ length: 100 }, (_, index) => ({ key: `${index}`, type: 'row', data: { index: index } })))
  const viewport = createRef<ViewRef>()
  const firstRow = createRef<ViewRef>()
  const offsets: number[] = []
  const renderers: ListRenderers<RowTypes> = {
    row: ({ item }) => <View ref={item.data.index === 0 ? firstRow : undefined} layout={{ height: itemSize }} />,
  }
  const element = (refreshing: boolean) => (
    <View ref={viewport} layout={{ height: 320 }}>
      <List
        dataSource={dataSource}
        renderers={renderers}
        estimatedItemSize={itemSize}
        anchorItem={anchorIndex === undefined ? undefined : { type: 'row', key: `${anchorIndex}`, alignment: 0 }}
        onScroll={(event: ScrollEvent) => { offsets.push(event.contentOffset.y) }}
        refreshControl={{ refreshing: refreshing, onRefresh: () => {} }}
      />
    </View>
  )
  /** The room between the top of the list and its first row, where the indicator shows. */
  function room() {
    if (viewport.current === null || firstRow.current === null) throw new Error('The list has not rendered its first row')
    return firstRow.current.getFrameInWindow().y - viewport.current.getFrameInWindow().y
  }
  return { offsets: offsets, element: element, room: room }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}

describe('List refresh indicator', () => {
  for (const [name, anchorIndex] of [['a list', undefined], ['a list anchored to its first row', 0]] as const) {
    it(`shows in ${name} when refreshing starts in code, and hides when it ends`, async () => {
      const scene = createScene(anchorIndex)
      const view = await render(scene.element(false))
      await waitFor(() => expect(scene.room()).toBe(0), { timeout: 3000 })
      await view.rerender(scene.element(true))
      // Wait for the scroll to end, so that a list that moves back fails.
      await sleep(700)
      expect(scene.room()).toBeGreaterThan(20)
      await view.rerender(scene.element(false))
      await waitFor(() => expect(scene.room()).toBe(0), { timeout: 3000 })
    })
  }

  it('shows in a list that mounts while refreshing', async () => {
    const scene = createScene()
    const view = await render(scene.element(true))
    await waitFor(() => expect(scene.room()).toBeGreaterThan(20), { timeout: 3000 })
    await view.rerender(scene.element(false))
    await waitFor(() => expect(scene.room()).toBe(0), { timeout: 3000 })
  })

  it('does not move a list that is scrolled down', async () => {
    const scene = createScene(50)
    const view = await render(scene.element(false))
    await waitFor(() => expect(scene.offsets.at(-1)).toBe(50 * itemSize), { timeout: 3000 })
    await view.rerender(scene.element(true))
    await sleep(500)
    await view.rerender(scene.element(false))
    await sleep(500)
    expect(new Set(scene.offsets)).toEqual(new Set([50 * itemSize]))
  })
})
