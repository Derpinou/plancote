<!-- SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS -->
<script setup lang="ts">
// One orthographic view + its dimensions, drawn in paper mm around (0,0).
// Only plain SVG attributes (no CSS classes) on exported shapes: svg2pdf reads attributes.
import type { Dimension, Projection, Vec2 } from '~/lib/types'
import { STYLE, centerLines, dimGraphic, makeMapper, polylinePath } from '~/lib/render'

const props = defineProps<{
  projection: Projection
  dims: Dimension[]
  scale: number
  showHidden: boolean
  editable?: boolean
  selectedDim?: string | null
}>()
const emit = defineEmits<{ dimDown: [id: string, e: PointerEvent] }>()

const { t } = useI18n()
const { state } = useProject()
const map = computed(() => makeMapper(props.projection, props.scale))
const visiblePath = computed(() => polylinePath(props.projection.visible, map.value))
const hiddenPath = computed(() => (props.showHidden ? polylinePath(props.projection.hidden, map.value) : ''))
const centerPath = computed(() => segPath(centerLines(props.projection, map.value, props.scale)))
const graphics = computed(() => props.dims.map(d => ({ d, g: dimGraphic(d, map.value, props.scale, { sep: t('decimal'), unit: state.units }) })))

function segPath(segs: [Vec2, Vec2][]) {
  return segs.map(([a, b]) => `M${a[0].toFixed(3)} ${a[1].toFixed(3)}L${b[0].toFixed(3)} ${b[1].toFixed(3)}`).join('')
}
function triPath(tris: [Vec2, Vec2, Vec2][]) {
  return tris.map(t => `M${t.map(p => `${p[0].toFixed(3)} ${p[1].toFixed(3)}`).join('L')}Z`).join('')
}
const color = (id: string) => (props.editable && props.selectedDim === id ? '#4f46e5' : '#000')
</script>

<template>
  <g>
    <path v-if="hiddenPath" :d="hiddenPath" fill="none" stroke="#000" :stroke-width="STYLE.hidden" :stroke-dasharray="STYLE.dash" />
    <path :d="visiblePath" fill="none" stroke="#000" :stroke-width="STYLE.visible" stroke-linejoin="round" stroke-linecap="round" />
    <path v-if="centerPath" :d="centerPath" fill="none" stroke="#000" :stroke-width="STYLE.thin" :stroke-dasharray="STYLE.center" />
    <g
      v-for="{ d, g } in graphics"
      :key="d.id"
      :style="editable ? 'cursor: move' : undefined"
      @pointerdown="editable && emit('dimDown', d.id, $event)"
    >
      <path v-if="editable" :d="segPath(g.lines)" fill="none" stroke="transparent" stroke-width="3" />
      <path :d="segPath(g.lines)" fill="none" :stroke="color(d.id)" :stroke-width="STYLE.thin" />
      <path :d="triPath(g.arrows)" :fill="color(d.id)" stroke="none" />
      <text
        :x="g.text.x"
        :y="g.text.y"
        :transform="g.text.rot ? `rotate(${g.text.rot.toFixed(2)} ${g.text.x.toFixed(3)} ${g.text.y.toFixed(3)})` : undefined"
        :text-anchor="g.text.anchor"
        :font-size="STYLE.text"
        :font-family="STYLE.font"
        :fill="color(d.id)"
      >{{ g.text.value }}</text>
    </g>
  </g>
</template>
