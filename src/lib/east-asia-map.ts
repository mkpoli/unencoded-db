// Mercator projection and simplified coastline outlines for East and Southeast Asia.
// Covers 90°E–150°E, 10°S–50°N with zero external tile dependencies.

export const MAP_BOUNDS = {
  minLng: 90,
  maxLng: 150,
  minLat: -10,
  maxLat: 50,
} as const

export const MAP_WIDTH = 800
export const MAP_HEIGHT = 860

function mercY(lat: number): number {
  const rad = (lat * Math.PI) / 180
  return Math.log(Math.tan(Math.PI / 4 + rad / 2))
}

const MERC_MIN = mercY(MAP_BOUNDS.minLat)
const MERC_MAX = mercY(MAP_BOUNDS.maxLat)

export function inMapBounds(lat: number, lng: number): boolean {
  return (
    lat >= MAP_BOUNDS.minLat &&
    lat <= MAP_BOUNDS.maxLat &&
    lng >= MAP_BOUNDS.minLng &&
    lng <= MAP_BOUNDS.maxLng
  )
}

export function project(lat: number, lng: number): { x: number; y: number } {
  const x = ((lng - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)) * MAP_WIDTH
  const y = ((MERC_MAX - mercY(lat)) / (MERC_MAX - MERC_MIN)) * MAP_HEIGHT
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }
}

export function unproject(x: number, y: number): { lat: number; lng: number } {
  const lng = MAP_BOUNDS.minLng + (x / MAP_WIDTH) * (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng)
  const my = MERC_MAX - (y / MAP_HEIGHT) * (MERC_MAX - MERC_MIN)
  const lat = ((2 * Math.atan(Math.exp(my)) - Math.PI / 2) * 180) / Math.PI
  return {
    lat: Math.round(lat * 10000) / 10000,
    lng: Math.round(lng * 10000) / 10000,
  }
}

type Ring = readonly (readonly [number, number])[] // [lat, lng]

function ringToPath(ring: Ring): string {
  return (
    ring
      .map(([lat, lng], i) => {
        const { x, y } = project(lat, lng)
        return `${i === 0 ? 'M' : 'L'}${x} ${y}`
      })
      .join('') + 'Z'
  )
}

// Simplified geographic outlines ([lat, lng]) aligned to the Mercator grid.
const LANDMASSES: readonly Ring[] = [
  // Mainland East & Southeast Asia (clipped to 88°E west and 52°N north)
  [
    [52, 88], [52, 141], [48, 139.5], [45, 136.5], [42.8, 133], [42.3, 130.7],
    // Korean Peninsula
    [40.6, 129.2], [39.1, 127.5], [38.2, 128.6], [36.0, 129.5], [35.1, 129.1],
    [34.7, 127.8], [34.4, 126.5], [35.9, 126.5], [37.5, 126.5], [38.0, 125.0], [39.8, 124.3],
    // Liaodong, Bohai, Shandong
    [40.6, 122.2], [39.0, 121.6], [40.8, 121.0], [39.9, 119.6], [39.0, 117.8],
    [37.9, 118.9], [37.5, 121.4], [37.4, 122.7], [36.0, 120.4], [35.1, 119.4],
    // Jiangsu, Shanghai, Zhejiang, Fujian
    [34.5, 119.5], [32.6, 120.9], [31.3, 121.9], [30.2, 121.2], [29.8, 122.1],
    [28.0, 121.2], [26.6, 120.0], [25.5, 119.8], [24.5, 118.1], [23.6, 117.3],
    // Guangdong, Hong Kong, Leizhou, Guangxi
    [23.3, 116.7], [22.7, 115.6], [22.3, 114.2], [22.1, 113.5], [21.5, 111.8],
    [20.2, 110.5], [20.3, 109.9], [21.5, 109.1], [21.5, 108.0],
    // Vietnam
    [20.8, 106.7], [19.8, 106.0], [18.0, 106.5], [16.1, 108.2], [14.0, 109.2],
    [12.2, 109.3], [10.8, 108.1], [10.3, 107.1], [9.5, 106.3], [8.6, 104.8],
    [9.9, 105.0], [10.4, 104.4],
    // Cambodia, Gulf of Thailand
    [11.6, 103.0], [12.6, 101.5], [13.5, 100.6], [12.5, 100.0], [10.5, 99.2],
    // Malay Peninsula
    [9.1, 99.9], [7.2, 100.6], [6.2, 102.2], [4.2, 103.4], [2.4, 103.9], [1.3, 104.2],
    [1.3, 103.6], [2.2, 102.2], [3.2, 101.3], [5.4, 100.3], [7.9, 98.4], [9.9, 98.6],
    // Myanmar / Andaman Sea
    [13.0, 98.5], [16.2, 97.6], [16.5, 96.2], [15.8, 94.3], [18.5, 94.3],
    [20.1, 92.9], [21.9, 91.8], [22.5, 90.0], [21.8, 88.0],
  ],
  // Taiwan
  [
    [25.3, 121.6], [25.0, 122.0], [24.0, 121.6], [22.7, 121.1], [21.9, 120.8],
    [22.6, 120.3], [23.5, 120.1], [24.6, 120.8], [25.2, 121.3],
  ],
  // Hainan
  [
    [20.1, 110.3], [19.6, 111.0], [18.7, 110.5], [18.2, 109.5], [18.5, 108.7], [19.4, 108.7], [19.9, 109.5],
  ],
  // Jeju
  [
    [33.55, 126.5], [33.5, 126.95], [33.25, 126.85], [33.2, 126.25], [33.4, 126.18],
  ],
  // Japan — Hokkaido
  [
    [45.5, 141.9], [44.2, 144.0], [43.4, 145.8], [42.0, 143.2], [42.4, 141.0],
    [41.5, 140.2], [42.6, 139.8], [43.3, 140.4], [43.9, 141.6],
  ],
  // Japan — Honshu
  [
    [41.5, 140.9], [40.5, 141.9], [38.3, 141.5], [36.0, 140.7], [34.9, 139.9],
    [35.2, 139.6], [34.6, 138.9], [34.7, 137.1], [33.5, 135.8], [34.3, 135.1],
    [34.6, 134.0], [34.0, 132.1], [34.0, 130.9], [34.6, 131.5], [35.5, 133.2],
    [35.7, 135.7], [37.4, 137.3], [36.8, 137.0], [37.9, 139.0], [39.9, 139.8], [41.2, 140.3],
  ],
  // Japan — Shikoku
  [
    [34.3, 134.6], [33.3, 134.2], [33.5, 133.5], [32.7, 133.0], [33.3, 132.1], [34.0, 132.8], [34.3, 133.8],
  ],
  // Japan — Kyushu
  [
    [33.9, 131.0], [33.2, 131.9], [31.9, 131.5], [31.0, 130.7], [31.3, 130.2],
    [32.6, 130.1], [33.3, 129.6], [33.6, 130.2],
  ],
  // Okinawa
  [
    [26.85, 128.25], [26.6, 128.2], [26.1, 127.7], [26.25, 127.6], [26.7, 127.95],
  ],
  // Sakhalin
  [
    [52, 142.0], [52, 143.3], [49.2, 144.4], [46.8, 143.4], [46.0, 142.0], [49.0, 142.1],
  ],
  // Philippines — Luzon
  [
    [18.6, 120.8], [18.4, 122.2], [16.5, 122.3], [14.8, 121.9], [14.0, 123.5],
    [13.0, 124.1], [12.6, 123.9], [13.7, 122.5], [13.7, 121.1], [14.6, 120.9],
    [14.8, 120.1], [16.3, 119.8], [16.6, 120.3], [18.1, 120.5],
  ],
  // Philippines — Mindoro
  [
    [13.5, 120.9], [12.6, 121.5], [12.2, 121.3], [12.8, 120.7], [13.4, 120.4],
  ],
  // Philippines — Panay & Negros & Samar & Leyte (Visayas)
  [
    [11.9, 122.0], [11.5, 123.1], [10.6, 122.6], [10.5, 121.9], [11.3, 121.9],
  ],
  [
    [11.0, 123.4], [10.1, 123.3], [9.1, 123.2], [9.4, 122.5], [10.5, 122.8],
  ],
  [
    [12.6, 124.8], [12.1, 125.5], [11.0, 125.7], [11.2, 125.0], [12.0, 124.5],
  ],
  [
    [11.5, 124.5], [11.0, 125.0], [10.0, 125.2], [10.1, 124.7], [11.0, 124.4],
  ],
  // Philippines — Palawan
  [
    [11.4, 119.5], [10.0, 119.0], [8.5, 117.3], [8.8, 117.1], [10.3, 118.6], [11.3, 119.3],
  ],
  // Philippines — Mindanao
  [
    [9.8, 125.5], [9.0, 126.3], [7.0, 126.5], [5.6, 125.4], [6.7, 124.0],
    [7.5, 123.3], [6.9, 122.1], [7.8, 122.1], [8.6, 123.4], [8.9, 124.8],
  ],
  // Sumatra
  [
    [5.6, 95.3], [5.1, 97.5], [3.5, 99.1], [1.7, 101.5], [0.5, 103.5],
    [-1.0, 104.2], [-3.2, 105.9], [-5.9, 105.8], [-5.6, 104.5], [-3.5, 102.0],
    [-0.9, 100.3], [1.7, 98.7], [3.8, 96.5],
  ],
  // Java
  [
    [-6.0, 105.9], [-6.1, 107.1], [-6.8, 109.0], [-6.7, 111.5], [-7.2, 112.8],
    [-7.8, 114.4], [-8.7, 114.4], [-8.2, 111.5], [-7.7, 108.5], [-6.9, 106.4], [-6.6, 105.5],
  ],
  // Borneo
  [
    [7.0, 117.1], [6.0, 118.0], [4.9, 118.9], [4.1, 117.9], [2.2, 118.0],
    [1.0, 119.0], [-1.0, 117.2], [-3.8, 116.1], [-3.2, 114.5], [-3.3, 111.7],
    [-2.5, 110.2], [-0.5, 109.2], [1.9, 109.6], [1.7, 110.5], [2.8, 111.5],
    [4.5, 114.0], [6.0, 116.0],
  ],
  // Sulawesi
  [
    [1.5, 125.2], [0.5, 123.5], [0.4, 121.0], [-1.5, 120.7], [-0.8, 122.8],
    [-1.5, 122.5], [-3.2, 122.2], [-4.8, 122.8], [-5.4, 122.6], [-4.5, 121.5],
    [-2.8, 121.0], [-4.5, 120.4], [-5.6, 120.2], [-5.5, 119.4], [-3.5, 118.9],
    [-1.0, 119.3], [1.0, 120.8], [1.2, 124.2],
  ],
  // Bali, Lombok, Sumbawa, Flores
  [
    [-8.1, 114.4], [-8.3, 115.6], [-8.8, 115.2], [-8.6, 114.5],
  ],
  [
    [-8.2, 116.1], [-8.4, 116.7], [-8.9, 116.5], [-8.8, 116.0],
  ],
  [
    [-8.1, 117.0], [-8.3, 119.1], [-8.9, 119.0], [-9.0, 116.8],
  ],
  [
    [-8.2, 120.0], [-8.2, 123.0], [-8.8, 122.8], [-8.8, 119.9],
  ],
  // Timor
  [
    [-8.4, 127.3], [-9.2, 125.8], [-10.2, 123.5], [-9.6, 123.6], [-8.7, 125.5], [-8.3, 127.0],
  ],
  // Halmahera
  [
    [2.1, 128.0], [1.2, 128.7], [0.2, 128.0], [-0.8, 128.3], [-0.4, 127.7], [0.9, 127.5],
  ],
  // Seram
  [
    [-2.8, 128.2], [-3.0, 130.8], [-3.8, 130.6], [-3.4, 128.0],
  ],
]

export const LAND_PATHS: readonly string[] = LANDMASSES.map(ringToPath)

export const LAT_LINES: readonly { lat: number; y: number; label: string }[] = [0, 10, 20, 30, 40].map(lat => ({
  lat,
  y: project(lat, MAP_BOUNDS.minLng).y,
  label: lat === 0 ? '0°' : `${lat}°N`,
}))

export const LNG_LINES: readonly { lng: number; x: number; label: string }[] = [100, 110, 120, 130, 140].map(lng => ({
  lng,
  x: project(0, lng).x,
  label: `${lng}°E`,
}))

export type MapPinItem = {
  id: string
  lat: number
  lng: number
}

export type MapCluster<T extends MapPinItem> = {
  key: string
  x: number
  y: number
  lat: number
  lng: number
  items: T[]
}

/** Group nearby pins within `radiusPx` on the projected canvas so dense regions remain clickable. */
export function clusterPins<T extends MapPinItem>(items: readonly T[], radiusPx = 14): MapCluster<T>[] {
  const clusters: { sumX: number; sumY: number; sumLat: number; sumLng: number; items: T[] }[] = []
  const r2 = radiusPx * radiusPx
  for (const item of items) {
    if (!inMapBounds(item.lat, item.lng)) continue
    const { x, y } = project(item.lat, item.lng)
    let matched: (typeof clusters)[number] | null = null
    for (const cluster of clusters) {
      const cx = cluster.sumX / cluster.items.length
      const cy = cluster.sumY / cluster.items.length
      const dx = cx - x
      const dy = cy - y
      if (dx * dx + dy * dy <= r2) {
        matched = cluster
        break
      }
    }
    if (matched) {
      matched.sumX += x
      matched.sumY += y
      matched.sumLat += item.lat
      matched.sumLng += item.lng
      matched.items.push(item)
    } else {
      clusters.push({ sumX: x, sumY: y, sumLat: item.lat, sumLng: item.lng, items: [item] })
    }
  }
  return clusters.map(cluster => {
    const n = cluster.items.length
    return {
      key: cluster.items.map(item => item.id).join(','),
      x: Math.round((cluster.sumX / n) * 10) / 10,
      y: Math.round((cluster.sumY / n) * 10) / 10,
      lat: Math.round((cluster.sumLat / n) * 10000) / 10000,
      lng: Math.round((cluster.sumLng / n) * 10000) / 10000,
      items: cluster.items,
    }
  })
}
