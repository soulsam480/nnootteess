<script setup lang="ts">
import * as clipAPI from "@/storage/clips";
import { closeNote } from "@/storage/tabGroups";
import { errorMessage, isNotFoundError } from "@/utils/errors";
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
  const target = props.clip;

  if (!target) return;

  const name = clipName.value;

  try {
    await closeNote(target.id);

    try {
      await clipAPI.delete_(target.id);
    } catch (error) {
      if (!isNotFoundError(error, "clip")) throw error;
    }

    showToast({
      message: `Clip ${name} deleted`,
      type: "success",
    });
  } catch (error) {
    showToast({
      message: errorMessage(error, "Could not delete clip"),
      type: "error",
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
