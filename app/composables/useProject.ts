// SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS
import type { BufferGeometry } from 'three'
import type { Dimension, Projection, Unit, ViewSpec } from '~/lib/types'
import { drawingBox, textWidth, type Box, type NumberFormat } from '~/lib/render'
import { idbClear, idbGet, idbSet } from '~/lib/storage'
import { scaleProjection } from '~/lib/projection'
import { scaleDimension } from '~/lib/dimensions'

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

export const FILE_UNITS = { mm: 1, cm: 10, in: 25.4 } as const
export type FileUnit = keyof typeof FILE_UNITS

const today = () => new Date().toLocaleDateString(navigator.language)

function freshState() {
  return {
    fileName: '',
    upAxis: 'Z' as 'Z' | 'Y',
    /** unit of the numbers stored in the STL (the format has none) */
    fileUnit: 'mm' as FileUnit,
    /** unit shown on the drawing */
    units: 'mm' as Unit,
    format: 'A4' as Format,
    portrait: false,
    items: [] as SheetItem[],
    selectedId: null as string | null,
    titleBlock: {
      title: '',
      project: '',
      author: '',
      date: '', // filled on the client (prerendered HTML must not carry the build date)
      material: '',
      scale: '', // empty = automatic
    },
  }
}

// Module singleton: the app is a client-only SPA, so a shared reactive store is enough.
const state = reactive(freshState())
const geometry = shallowRef<BufferGeometry | null>(null)
/** STL as parsed, before unit/axis transform; module-level so it survives the page remount on language change. */
export const source: { geometry: BufferGeometry | null } = { geometry: null }
const saveFailed = ref(false)

// ---- persistence: the whole project survives a page reload (IndexedDB) ----------
const PROJECT_KEY = 'project-v1'
const STL_KEY = 'stl'
let saveTimer: ReturnType<typeof setTimeout> | undefined
let restored = false

function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => {
    try {
      const { selectedId: _, ...data } = state
      await idbSet(PROJECT_KEY, JSON.stringify(data))
      saveFailed.value = false
    } catch (e) {
      console.warn('Plancote: autosave failed', e)
      saveFailed.value = true
    }
  }, 400)
}

/** Loads the last session into the store, then starts autosaving. Returns the saved STL bytes, if any. */
export async function restoreProject(): Promise<ArrayBuffer | undefined> {
  if (restored) return
  restored = true
  try {
    const [json, stl] = await Promise.all([idbGet<string>(PROJECT_KEY), idbGet<ArrayBuffer>(STL_KEY)])
    if (json) {
      const data = JSON.parse(json)
      for (const it of data.items ?? []) if (it.type === 'view') it.projection = markRaw(it.projection)
      Object.assign(state, freshState(), data, { selectedId: null })
    }
    state.titleBlock.date ||= today()
    return stl
  } catch (e) {
    console.warn('Plancote: could not restore the saved project', e)
  } finally {
    watch(state, scheduleSave, { deep: true })
  }
}

export async function saveStl(bytes: ArrayBuffer) {
  try {
    await idbSet(STL_KEY, bytes)
  } catch (e) {
    console.warn('Plancote: could not save the STL', e)
    saveFailed.value = true
  }
}

/** Erases the part, the sheet and the saved copy. */
export async function resetProject() {
  Object.assign(state, freshState())
  state.titleBlock.date = today()
  geometry.value = null
  await idbClear()
}

/** How lengths are written: locale decimal separator, drawing unit, file unit (for rounding). */
export function useNumberFormat() {
  const { t } = useI18n()
  return computed<NumberFormat>(() => ({ sep: t('decimal'), unit: state.units, fileK: FILE_UNITS[state.fileUnit] }))
}

export function useProject() {
  const sheetSize = computed(() => {
    const [w, h] = FORMATS[state.format]
    return state.portrait ? { w: h, h: w } : { w, h }
  })

  const selected = computed(() => state.items.find(i => i.id === state.selectedId) ?? null)

  /** Scale for the title block; null when the views use different scales. */
  const autoScale = computed(() => {
    const scales = [...new Set(state.items.filter(i => i.type === 'view').map(i => (i as ViewItem).scale))]
    if (!scales.length) return '1:1'
    return scales.length === 1 ? scaleLabel(scales[0]!) : null
  })

  /** Largest standard scale at which a view takes a reasonable share of the sheet. */
  function fitScale(p: Projection) {
    const w = p.bounds.maxX - p.bounds.minX
    const h = p.bounds.maxY - p.bounds.minY
    const tw = (sheetSize.value.w - 20) * 0.4
    const th = (sheetSize.value.h - 50) * 0.55
    return SCALES.find(s => w * s <= tw && h * s <= th) ?? SCALES.at(-1)!
  }

  /** File unit changed: placed views follow the part (k = new/old mm per file unit), then share a scale that fits. */
  function rescaleViews(k: number) {
    const views = state.items.filter((i): i is ViewItem => i.type === 'view')
    if (!views.length || k === 1) return
    for (const v of views) {
      v.projection = markRaw(scaleProjection(v.projection, k))
      v.dims = v.dims.map(d => scaleDimension(d, k))
    }
    const s = Math.min(...views.map(v => fitScale(v.projection)))
    const { w, h } = sheetSize.value
    const m = SHEET_MARGIN + 2
    for (const v of views) {
      v.scale = s
      // the drawing changed size around its anchor: pull it back inside the frame
      const b = itemBox(v)
      v.x = Math.round(Math.min(Math.max(v.x, m - b.x), w - m - b.x - b.w))
      v.y = Math.round(Math.min(Math.max(v.y, m - b.y), h - m - b.y - b.h))
    }
  }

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

  return { state, geometry, saveFailed, sheetSize, selected, autoScale, addItem, removeItem, fitScale, rescaleViews }
}
