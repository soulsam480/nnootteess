<script setup lang="ts">
import CarbonTrashCan from "~icons/carbon/trash-can";
import { onBeforeUnmount, onMounted } from "vue";

defineEmits<{
  toggle: [event: ToggleEvent];
  delete: [event: MouseEvent];
}>();

function handlePointerDown(event: PointerEvent) {
  const pop = document.querySelector<HTMLElement>("#clip-actions");

  if (!pop?.matches(":popover-open")) return;

  const target = event.target as Node;

  if (!pop.contains(target)) {
    pop.hidePopover();
  }
}

function handleKeyDown(event: KeyboardEvent) {
  if (event.key !== "Escape") return;

  const pop = document.querySelector<HTMLElement>("#clip-actions");

  if (pop?.matches(":popover-open")) {
    pop.hidePopover();
  }
}

onMounted(() => {
  document.addEventListener("pointerdown", handlePointerDown);
  document.addEventListener("keydown", handleKeyDown);
});

onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", handlePointerDown);
  document.removeEventListener("keydown", handleKeyDown);
});
</script>

<template>
  <div
    id="clip-actions"
    class="mdst-popover mdst-popover--anchored mdst-popover--sm note-actions"
    popover="manual"
    @toggle="$emit('toggle', $event)"
  >
    <p class="mdst-p--muted note-actions__header">ACTIONS</p>

    <button
      @click="$emit('delete', $event)"
      class="mdst-button note-actions__delete mdst-button--sm mdst-button--ghost"
      title="Delete"
      popovertarget="delete-clip-confirmation"
      type="button"
    >
      <CarbonTrashCan />
      Delete
    </button>
  </div>
</template>
