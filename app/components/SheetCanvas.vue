<!-- SPDX-License-Identifier: AGPL-3.0-or-later, see ADDITIONAL-TERMS -->
<script setup lang="ts">
// The drawing sheet, in paper mm. Anything marked data-ui is stripped from exports.
import { STYLE } from '~/lib/render'
import { SHEET_MARGIN as MARGIN, TITLE_BLOCK as TB, itemBox, scaleLabel, type SheetItem } from '~/composables/useProject'

const props = defineProps<{ zoom: number }>()
const emit = defineEmits<{ edit: [id: string] }>()
const { state, sheetSize, autoScale } = useProject()
const { t } = useI18n()
const svg = ref<SVGSVGElement>()
defineExpose({ svg })

const siteUrl = useRuntimeConfig().public.siteUrl as string
const credit = siteUrl ? `generated on ${siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}` : ''

// ---- title block, editable in place (double-click a cell) ------------------------
type TitleKey = keyof typeof state.titleBlock
const editing = ref<TitleKey | null>(null)
let editInput: HTMLInputElement | null = null
const setInput = (el: unknown) => (editInput = el as HTMLInputElement | null)
const editCell = computed(() => cells.value.find(c => c.key && c.key === editing.value))
/** Cell position as % of the sheet, font in cqw: follows the sheet at any zoom, never below a readable size. */
const editStyle = computed(() => {
  const c = editCell.value
  if (!c) return {}
  const { w, h } = sheetSize.value
  const pct = (v: number, of: number) => `${(v / of) * 100}%`
  return {
    left: pct(tbX.value + c.x + 0.5, w),
    top: pct(tbY.value + c.y + 2.4, h),
    width: `max(${pct(c.w - 1, w)}, 11rem)`,
    minHeight: pct(c.h - 2.8, h),
    fontSize: `max(13px, calc(100cqw * ${((c.size ?? 3) * 0.9) / w}))`,
    fontFamily: STYLE.font,
  }
})
async function startEdit(key: TitleKey | null) {
  if (!key) return
  editing.value = key
  await nextTick()
  editInput?.focus()
  editInput?.setSelectionRange(editInput.value.length, editInput.value.length) // caret at the end: keep the text
}

const tbX = computed(() => sheetSize.value.w - MARGIN - TB.w)
const tbY = computed(() => sheetSize.value.h - MARGIN - TB.h)
const cells = computed(() => {
  const tb = state.titleBlock
  return [
    { key: 'title', x: 0, y: 0, w: 130, h: 12, label: t('titleBlock.title'), value: tb.title || state.fileName.replace(/\.stl$/i, ''), size: 5 },
    { key: 'project', x: 0, y: 12, w: 65, h: 6, label: t('titleBlock.project'), value: tb.project },
    { key: 'author', x: 65, y: 12, w: 65, h: 6, label: t('titleBlock.author'), value: tb.author },
    { key: 'date', x: 0, y: 18, w: 45, h: 6, label: t('titleBlock.date'), value: tb.date },
    { key: 'scale', x: 45, y: 18, w: 40, h: 6, label: t('titleBlock.scale'), value: tb.scale || autoScale.value || t('titleBlock.multiple') },
    { key: null, x: 85, y: 18, w: 45, h: 6, label: t('titleBlock.format'), value: `${state.format} ${t(state.portrait ? 'titleBlock.portrait' : 'titleBlock.landscape')}` },
    { key: 'material', x: 0, y: 24, w: 85, h: 6, label: t('titleBlock.material'), value: tb.material },
    { key: null, x: 85, y: 24, w: 45, h: 6, label: t('titleBlock.units'), value: state.units },
  ] as { key: TitleKey | null; x: number; y: number; w: number; h: number; label: string; value: string; size?: number }[]
})

function labelOf(it: SheetItem) {
  if (it.type !== 'view' || !it.showLabel) return ''
  return it.name.toUpperCase() + (it.scale !== 1 ? `  (${scaleLabel(it.scale)})` : '')
}

const boxes = computed(() => Object.fromEntries(state.items.map(it => [it.id, itemBox(it)])))

// ---- drag & drop (snapped to 1 mm) ---------------------------------------------
let drag: { id: string; dx: number; dy: number } | null = null
function toSheet(e: PointerEvent) {
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.value!.getScreenCTM()!.inverse())
  return [pt.x, pt.y] as const
}
function onItemDown(it: SheetItem, e: PointerEvent) {
  if (e.button !== 0) return
  e.stopPropagation()
  state.selectedId = it.id
  const [x, y] = toSheet(e)
  drag = { id: it.id, dx: it.x - x, dy: it.y - y }
  // window listeners, not pointer capture: capture would retarget dblclick to the <svg>
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp, { once: true })
  window.addEventListener('pointercancel', onUp, { once: true })
}
function onMove(e: PointerEvent) {
  if (!drag) return
  const it = state.items.find(i => i.id === drag!.id)
  if (!it) return
  const [x, y] = toSheet(e)
  it.x = Math.round(x + drag.dx)
  it.y = Math.round(y + drag.dy)
}
function onUp() {
  drag = null
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
  window.removeEventListener('pointercancel', onUp)
}
</script>

<template>
  <!-- container-type: the title block editor below sizes its font in cqw of this box -->
  <div
    class="relative shrink-0"
    :style="{ width: `calc(min(100cqw - 2 * var(--sheet-pad, 2rem), (100cqh - 2 * var(--sheet-pad, 2rem)) * ${sheetSize.w / sheetSize.h}) * ${props.zoom})`, containerType: 'inline-size' }"
  >
  <svg
    ref="svg"
    xmlns="http://www.w3.org/2000/svg"
    :viewBox="`0 0 ${sheetSize.w} ${sheetSize.h}`"
    :width="`${sheetSize.w}mm`"
    :height="`${sheetSize.h}mm`"
    class="block h-auto w-full bg-white shadow-lg ring-1 ring-gray-900/10 select-none"
    @pointerdown="state.selectedId = null"
  >
    <rect x="0" y="0" :width="sheetSize.w" :height="sheetSize.h" fill="#fff" />
    <rect :x="MARGIN" :y="MARGIN" :width="sheetSize.w - 2 * MARGIN" :height="sheetSize.h - 2 * MARGIN" fill="none" stroke="#000" stroke-width="0.5" />

    <a v-if="credit" :href="siteUrl" target="_blank">
      <text :x="MARGIN" :y="sheetSize.h - 4.5" font-size="2.5" :font-family="STYLE.font" fill="#6b7280">{{ credit }}</text>
    </a>

    <!-- Title block -->
    <g :transform="`translate(${tbX} ${tbY})`" :font-family="STYLE.font">
      <rect :width="TB.w" :height="TB.h" fill="#fff" stroke="#000" stroke-width="0.5" />
      <g
        v-for="c in cells"
        :key="c.label"
        :style="c.key ? 'cursor: text' : undefined"
        @dblclick.stop="startEdit(c.key)"
      >
        <title v-if="c.key" data-ui>{{ t('sheet.editHint') }}</title>
        <rect v-if="c.key" data-ui :x="c.x" :y="c.y" :width="c.w" :height="c.h" fill="transparent" />
        <rect :x="c.x" :y="c.y" :width="c.w" :height="c.h" fill="none" stroke="#000" stroke-width="0.25" />
        <text :x="c.x + 1" :y="c.y + 2.1" font-size="1.8" fill="#555">{{ c.label }}</text>
        <text v-if="!c.key || editing !== c.key" :x="c.x + 1.2" :y="c.y + c.h - 1" :font-size="c.size ?? 3" fill="#000">{{ c.value }}</text>
      </g>
    </g>

    <!-- Items -->
    <g
      v-for="it in state.items"
      :key="it.id"
      :transform="`translate(${it.x} ${it.y})`"
      style="cursor: move; touch-action: none"
      @pointerdown="onItemDown(it, $event)"
      @dblclick="it.type === 'view' && emit('edit', it.id)"
    >
      <rect data-ui :x="boxes[it.id]!.x" :y="boxes[it.id]!.y" :width="boxes[it.id]!.w" :height="boxes[it.id]!.h" fill="transparent" />
      <template v-if="it.type === 'view'">
        <DrawingView :projection="it.projection" :dims="it.dims" :scale="it.scale" :show-hidden="it.showHidden" />
        <text
          v-if="it.showLabel"
          x="0"
          :y="boxes[it.id]!.y + boxes[it.id]!.h - 1.5"
          text-anchor="middle"
          font-size="3"
          :font-family="STYLE.font"
          fill="#000"
        >{{ labelOf(it) }}</text>
      </template>
      <image
        v-else-if="it.type === 'image'"
        :href="it.src"
        :x="-it.width / 2"
        :y="-it.width / it.aspect / 2"
        :width="it.width"
        :height="it.width / it.aspect"
      />
      <text v-else :font-size="it.size" :font-family="STYLE.font" fill="#000">
        <tspan v-for="(l, i) in it.text.split('\n')" :key="i" x="0" :dy="i ? it.size * 1.3 : 0">{{ l }}</tspan>
      </text>
      <rect
        v-if="state.selectedId === it.id"
        data-ui
        :x="boxes[it.id]!.x - 1.5"
        :y="boxes[it.id]!.y - 1.5"
        :width="boxes[it.id]!.w + 3"
        :height="boxes[it.id]!.h + 3"
        fill="none"
        stroke="#4f46e5"
        stroke-width="0.4"
        stroke-dasharray="2 1"
        rx="1"
      />
    </g>

    <text
      v-if="!state.items.length"
      data-ui
      :x="sheetSize.w / 2"
      :y="sheetSize.h / 2 - 15"
      text-anchor="middle"
      font-size="5"
      fill="#9ca3af"
      :font-family="STYLE.font"
    >{{ t('sheet.empty') }}</text>
  </svg>
  <!-- HTML input laid over the cell: <foreignObject> inputs render blank in Safari inside transformed SVG -->
  <input
    v-if="editCell?.key"
    :ref="setInput"
    v-model="state.titleBlock[editCell.key]"
    :placeholder="editCell.key === 'title' ? state.fileName.replace(/\.stl$/i, '') : editCell.key === 'scale' ? `${autoScale ?? t('titleBlock.multiple')} (${t('titleBlock.auto')})` : ''"
    class="absolute z-10 rounded-sm bg-indigo-50 px-1 py-0.5 text-black shadow-md outline-2 outline-indigo-600"
    :style="editStyle"
    @keydown.enter="editing = null"
    @keydown.esc="editing = null"
    @blur="editing = null"
  />
  </div>
</template>
