import { describe, expect, it } from 'nitro-ui-harness'
import { NitroModules, type HybridObject } from 'nitro-core'

interface NavigationScreen extends HybridObject {
  sheetAllowedDetents: number[] | undefined
  sheetInitialDetentIndex: number | undefined
  afterUpdate(): void
}

// nitro-ui-navigation doesn't export the screen class, so this looks it up by its registered name.
const NavigationScreen = NitroModules.getHybridClass<{ readonly prototype: NavigationScreen; new (): NavigationScreen }>('navigation.NavigationScreen')

// iOS used to convert the index with `Int(_:)`, which crashes the app for NaN or infinite numbers.
describe('a sheetInitialDetentIndex that is not a whole number', () => {
  it('throws the out of range error instead of crashing', () => {
    for (const index of [NaN, Infinity]) {
      const screen = new NavigationScreen()
      screen.sheetAllowedDetents = [0.5, 1]
      screen.sheetInitialDetentIndex = index
      expect(() => screen.afterUpdate()).toThrow('is out of range for 2 sheet heights.')
    }
  })
})
