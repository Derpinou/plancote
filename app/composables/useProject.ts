import type { BufferGeometry } from 'three'
import type { Dimension, Projection, ViewSpec } from '~/lib/types'
import { drawingBox, textWidth, type Box } from '~/lib/render'

export interface ViewItem {
  id: string
  type: 'view'
  name: string
  /** sheet position (mm) of the drawing's bbox center */
  x: number
  y: number
  scale: number
  view: ViewSpec
  /** immutable once computed: markRaw'd, never deep-watched */
  projection: Projection
  dims: Dimension[]
  showHidden: boolean
  showLabel: boolean
}

export interface ImageItem {
  id: string
  type: 'image'
  name: string
  x: number
  y: number
  /** width on paper (mm); height follows the aspect ratio */
  width: number
  aspect: number
  src: string
}

export interface TextItem {
  id: string
  type: 'text'
  name: string
  x: number
  y: number
  text: string
  size: number
}

export type SheetItem = ViewItem | ImageItem | TextItem

export type EditorRequest = { mode: 'create'; view: ViewSpec; name: string } | { mode: 'edit'; id: string }

export const FORMATS = {
  A4: [297, 210],
  A3: [420, 297],
  A2: [594, 420],
} as const
export type Format = keyof typeof FORMATS

export const SCALES = [10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50]

export function scaleLabel(s: number) {
  return s >= 1 ? `${+s.toFixed(3)}:1` : `1:${+(1 / s).toFixed(3)}`
}

export const SHEET_MARGIN = 10
export const TITLE_BLOCK = { w: 130, h: 30 }

/** Item bbox relative to its (x, y) anchor, in paper mm. */
export function itemBox(it: SheetItem): Box {
  if (it.type === 'view') {
    const b = drawingBox(it.projection, it.dims, it.scale)
    return it.showLabel ? { ...b, h: b.h + 8 } : b
  }
  if (it.type === 'image') {
    const h = it.width / it.aspect
    return { x: -it.width / 2, y: -h / 2, w: it.width, h }
  }
  const lines = it.text.split('\n')
  return { x: 0, y: -it.size, w: Math.max(...lines.map(l => textWidth(l, it.size))), h: lines.length * it.size * 1.3 }
}

function today() {
  return new Date().toLocaleDateString('fr-FR')
}

// Module singleton: the app is a client-only SPA, so a shared reactive store is enough.
const state = reactive({
  fileName: '',
  format: 'A4' as Format,
  portrait: false,
  items: [] as SheetItem[],
  selectedId: null as string | null,
  titleBlock: {
    title: '',
    project: '',
    author: '',
    date: today(),
    material: '',
    scale: '', // empty = automatic
  },
})
const geometry = shallowRef<BufferGeometry | null>(null)

export function useProject() {
  const sheetSize = computed(() => {
    const [w, h] = FORMATS[state.format]
    return state.portrait ? { w: h, h: w } : { w, h }
  })

  const selected = computed(() => state.items.find(i => i.id === state.selectedId) ?? null)

  const autoScale = computed(() => {
    const scales = [...new Set(state.items.filter(i => i.type === 'view').map(i => (i as ViewItem).scale))]
    if (!scales.length) return '1:1'
    return scales.length === 1 ? scaleLabel(scales[0]!) : 'Multiples'
  })

  /** First free spot (row by row from the top-left) that fits the item; keeps its position if none. */
  function placeFree(item: SheetItem) {
    const { w, h } = sheetSize.value
    const m = SHEET_MARGIN + 4
    const b = itemBox(item)
    const taken: Box[] = [
      { x: w - SHEET_MARGIN - TITLE_BLOCK.w, y: h - SHEET_MARGIN - TITLE_BLOCK.h, w: TITLE_BLOCK.w, h: TITLE_BLOCK.h },
      ...state.items.map((it) => {
        const ib = itemBox(it)
        return { ...ib, x: ib.x + it.x, y: ib.y + it.y }
      }),
    ]
    const gap = 6
    for (let y = m - b.y; y + b.y + b.h <= h - m; y += 5) {
      for (let x = m - b.x; x + b.x + b.w <= w - m; x += 5) {
        const free = taken.every(t => x + b.x + b.w + gap <= t.x || x + b.x >= t.x + t.w + gap || y + b.y + b.h + gap <= t.y || y + b.y >= t.y + t.h + gap)
        if (free) return Object.assign(item, { x, y })
      }
    }
  }

  function addItem(item: SheetItem, autoPlace = true) {
    if (autoPlace) placeFree(item)
    state.items.push(item)
    state.selectedId = item.id
  }

  function removeItem(id: string) {
    state.items = state.items.filter(i => i.id !== id)
    if (state.selectedId === id) state.selectedId = null
  }

  return { state, geometry, sheetSize, selected, autoScale, addItem, removeItem }
}
