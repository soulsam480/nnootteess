<script setup lang="ts">
import { noteToBeDeleted } from "@/storage/notes";
import { closeNote } from "@/storage/tabGroups";
import { computed } from "vue";
import * as noteAPI from "@/storage/notes";
import { errorMessage, isNotFoundError } from "@/utils/errors";
import { showToast } from "./toasts.vue";

function handleToggle(event: ToggleEvent) {
  if (event.newState !== "open") {
    noteToBeDeleted.value = null;
  }
}

const noteName = computed(() => noteToBeDeleted.value?.value.name);

async function handleDelete() {
  const target = noteToBeDeleted.value;

  if (!target) return;

  const name = noteName.value;

  try {
    await closeNote(target.id);

    try {
      await noteAPI.delete(target.id);
    } catch (error) {
      if (!isNotFoundError(error, "note")) throw error;
    }

    showToast({
      message: `Note ${name} deleted`,
      type: "success",
    });
  } catch (error) {
    showToast({
      message: errorMessage(error, "Could not delete note"),
      type: "error",
    });
  } finally {
    const el = document.querySelector<HTMLElement>("#delete-note-confirmation");

    el?.hidePopover();
  }
}
</script>

<template>
  <div
    id="delete-note-confirmation"
    class="mdst-popover delete-note-confirmation"
    popover
    @toggle="handleToggle"
  >
    <div>
      <h3>Delete {{ noteName }}?</h3>
      <p>This action is irreversible. This will sync to all your devices.</p>
    </div>

    <div class="delete-note-confirmation__actions">
      <button
        type="button"
        popovertarget="delete-note-confirmation"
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
