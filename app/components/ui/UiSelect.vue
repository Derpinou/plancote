<!-- SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS -->
<script setup lang="ts" generic="T extends string | number">
import { ChevronDownIcon } from '@heroicons/vue/16/solid'

defineProps<{ options: { value: T; label: string }[]; id?: string; ariaLabel?: string }>()
const model = defineModel<T>({ required: true })
</script>

<template>
  <div class="grid grid-cols-1">
    <select
      :id="id"
      v-model="model"
      :aria-label="ariaLabel"
      class="col-start-1 row-start-1 w-full appearance-none rounded-md bg-white py-1.5 pr-8 pl-3 text-base text-gray-900 outline-1 -outline-offset-1 outline-gray-300 focus:outline-2 focus:-outline-offset-2 focus:outline-indigo-600 sm:text-sm/6"
    >
      <option v-for="o in options" :key="String(o.value)" :value="o.value">{{ o.label }}</option>
    </select>
    <ChevronDownIcon class="pointer-events-none col-start-1 row-start-1 mr-2 size-5 self-center justify-self-end text-gray-500 sm:size-4" aria-hidden="true" />
  </div>
</template>
