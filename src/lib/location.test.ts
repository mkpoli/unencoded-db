import { describe, expect, test } from 'bun:test'
import { clusterPins, inMapBounds, project, unproject } from './east-asia-map'
import { cleanCoordinates, cleanLocation, formatCoords } from './location'

describe('location helpers', () => {
  test('cleanLocation trims, collapses whitespace, and caps length', () => {
    expect(cleanLocation('  汕頭   市集  ')).toBe('汕頭 市集')
    expect(cleanLocation('   ')).toBeNull()
    expect(cleanLocation('a'.repeat(250))?.length).toBe(200)
  })

  test('cleanCoordinates requires both valid lat and lng', () => {
    expect(cleanCoordinates('23.35409', '116.68197')).toEqual({ lat: 23.35409, lng: 116.68197 })
    expect(cleanCoordinates('23.35', '')).toEqual({ lat: null, lng: null })
    expect(cleanCoordinates('91', '116')).toEqual({ lat: null, lng: null })
    expect(cleanCoordinates('23', '181')).toEqual({ lat: null, lng: null })
    expect(cleanCoordinates('abc', '116')).toEqual({ lat: null, lng: null })
  })

  test('formatCoords formats cardinal directions', () => {
    expect(formatCoords(23.354, 116.682)).toBe('23.35°N, 116.68°E')
    expect(formatCoords(-6.2, 106.82)).toBe('6.20°S, 106.82°E')
  })
})

describe('east-asia-map projection and clustering', () => {
  test('project and unproject round-trip inside East and Southeast Asia', () => {
    const samples = [
      { lat: 23.35, lng: 116.68 }, // Shantou
      { lat: 25.03, lng: 121.56 }, // Taipei
      { lat: 35.68, lng: 139.69 }, // Tokyo
      { lat: 21.03, lng: 105.85 }, // Hanoi
      { lat: 1.35, lng: 103.82 },  // Singapore
    ]
    for (const point of samples) {
      expect(inMapBounds(point.lat, point.lng)).toBe(true)
      const projected = project(point.lat, point.lng)
      const back = unproject(projected.x, projected.y)
      expect(Math.abs(back.lat - point.lat)).toBeLessThan(0.05)
      expect(Math.abs(back.lng - point.lng)).toBeLessThan(0.05)
    }
  })

  test('clusterPins groups nearby points and omits out-of-bounds points', () => {
    const clusters = clusterPins([
      { id: '1', lat: 23.35, lng: 116.68 },
      { id: '2', lat: 23.36, lng: 116.69 },
      { id: '3', lat: 35.68, lng: 139.69 },
      { id: '4', lat: 51.5, lng: -0.12 }, // London — outside East/Southeast Asia
    ])
    expect(clusters.length).toBe(2)
    expect(clusters[0].items.map(item => item.id)).toEqual(['1', '2'])
    expect(clusters[1].items.map(item => item.id)).toEqual(['3'])
  })
})
