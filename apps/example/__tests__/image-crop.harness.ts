// `crop()` takes coordinates of the image as it's shown. iOS can keep a rotation as a flag next to the stored pixels,
// which is also how iPhone photos arrive, and used to apply the coordinates to the unrotated pixels.
import { describe, expect, it } from 'nitro-ui-harness'
import { Platform } from 'nitro-ui-core'
import { ImageFactory, type Image } from 'nitro-ui-renderer/hybrids'

type Color = [red: number, green: number, blue: number]
const red: Color = [255, 0, 0]
const green: Color = [0, 255, 0]
const blue: Color = [0, 0, 255]
const yellow: Color = [255, 255, 0]

/** An 8x4 image: red and green in the top half, blue and yellow in the bottom half. */
function createImage() {
  const pixels = new Uint8Array(8 * 4 * 4)
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 8; x++) {
      const [r, g, b] = y < 2 ? (x < 4 ? red : green) : (x < 4 ? blue : yellow)
      pixels.set([b, g, r, 255], (y * 8 + x) * 4)
    }
  }
  return ImageFactory.loadFromRawPixelData({ buffer: pixels.buffer, width: 8, height: 4, pixelFormat: 'BGRA' })
}

/** The colors in the image's four corners: top left, top right, bottom left, bottom right. */
function corners(image: Image) {
  const { buffer, width, height, pixelFormat } = image.toRawPixelData()
  const pixels = new Uint8Array(buffer)
  const stride = buffer.byteLength / height
  const order = pixelFormat.replace('X', 'A')
  const color = (x: number, y: number) => ['R', 'G', 'B'].map((channel) => pixels[y * stride + x * 4 + order.indexOf(channel)])
  return [color(0, 0), color(width - 1, 0), color(0, height - 1), color(width - 1, height - 1)]
}

describe('Image.crop', () => {
  it('crops an upright image', () => {
    const cropped = createImage().crop(4, 0, 8, 4)
    expect([cropped.width, cropped.height]).toEqual([4, 4])
    expect(corners(cropped)).toEqual([green, green, yellow, yellow])
  })

  it('crops a rotated image as it is shown', () => {
    // Shown as 4x8: blue and red in the top half, yellow and green in the bottom half.
    const rotated = createImage().rotate(90, true)
    expect([rotated.width, rotated.height]).toEqual([4, 8])

    const topHalf = rotated.crop(0, 0, 4, 4)
    expect([topHalf.width, topHalf.height]).toEqual([4, 4])
    expect(corners(topHalf)).toEqual([blue, red, blue, red])

    const whole = rotated.crop(0, 0, 4, 8)
    expect([whole.width, whole.height]).toEqual([4, 8])
    expect(corners(whole)).toEqual([blue, red, yellow, green])
  })

  // An SF Symbol has the screen's scale, so it has more pixels than its size in points.
  if (Platform.OS === 'ios') {
    it('crops an image with a scale to the exact pixels', () => {
      const symbol = ImageFactory.loadFromSymbol('square.fill')
      const whole = symbol.crop(0, 0, symbol.width, symbol.height).toRawPixelData()
      const scale = Math.round(whole.width / symbol.width)
      expect(scale).toBeGreaterThan(1)
      expect([whole.width, whole.height]).toEqual([Math.round(symbol.width * scale), Math.round(symbol.height * scale)])

      const pixel = symbol.crop(1 / scale, 0, 2 / scale, 1 / scale).toRawPixelData()
      expect([pixel.width, pixel.height]).toEqual([1, 1])
    })
  }
})
