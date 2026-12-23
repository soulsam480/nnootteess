<script setup lang="ts">
import * as clipAPI from "@/storage/clips";
import { closeNote } from "@/storage/tabGroups";
import { NodeObject } from "genosdb";
import { computed } from "vue";
import { showToast } from "./toasts.vue";

const props = defineProps<{
  clip: NodeObject<clipAPI.TListClip> | null;
}>();

const emit = defineEmits<{
  closed: [];
}>();

function handleToggle(event: ToggleEvent) {
  if (event.newState !== "open") {
    emit("closed");
  }
}

const clipName = computed(() => props.clip?.value.name);

async function handleDelete() {
  if (!props.clip) return;

  try {
    await closeNote(props.clip.id);
    await clipAPI.delete_(props.clip.id);

    showToast({
      message: `Clip ${clipName.value} deleted`,
      type: "success",
    });
  } finally {
    const el = document.querySelector<HTMLElement>("#delete-clip-confirmation");

    el?.hidePopover();
  }
}
</script>

<template>
  <div
    id="delete-clip-confirmation"
    class="mdst-popover delete-note-confirmation"
    popover
    @toggle="handleToggle"
  >
    <div>
      <h3>Delete {{ clipName }}?</h3>
      <p>This action is irreversible. This will sync to all your devices.</p>
    </div>

    <div class="delete-note-confirmation__actions">
      <button
        type="button"
        popovertarget="delete-clip-confirmation"
        popovertargetaction="hide"
        class="mdst-button mdst-button--sm delete-note-confirmation__cancel"
      >
        Cancel
      </button>
      <button
        @click="handleDelete"
        type="button"
        class="mdst-button mdst-button--sm delete-note-confirmation__delete"
      >
        Yes, Delete
      </button>
    </div>
  </div>
</template>
