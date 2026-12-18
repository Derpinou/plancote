<!-- SPDX-License-Identifier: AGPL-3.0-or-later — see ADDITIONAL-TERMS -->
<script setup lang="ts">
import { Switch, SwitchGroup, SwitchLabel } from '@headlessui/vue'

defineProps<{ label: string }>()
const model = defineModel<boolean>({ required: true })
</script>

<template>
  <SwitchGroup as="div" class="flex items-center justify-between gap-3">
    <SwitchLabel as="span" class="text-sm/6 font-medium text-gray-900" passive>{{ label }}</SwitchLabel>
    <Switch
      v-model="model"
      :class="[model ? 'bg-indigo-600' : 'bg-gray-200', 'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden focus:ring-2 focus:ring-indigo-600 focus:ring-offset-2']"
    >
      <span
        aria-hidden="true"
        :class="[model ? 'translate-x-5' : 'translate-x-0', 'pointer-events-none inline-block size-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out']"
      />
    </Switch>
  </SwitchGroup>
</template>
