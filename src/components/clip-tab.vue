<script setup lang="ts">
import * as clipsAPI from "@/storage/clips";
import * as notesAPI from "@/storage/notes";
import { closeNote, lastFocusedTab } from "@/storage/tabGroups";
import { ref, watch } from "vue";
import CarbonLink from "~icons/carbon/link";

const props = defineProps<{
  id: string;
  tabId: number;
}>();

const { clip, error } = await clipsAPI.useClip(props.id, closeNote);

const titleInput = ref<HTMLInputElement | null>(null);
const title = ref(clip.value?.value.name ?? "");
let savedTitle = title.value;

watch(
  () => clip.value?.value.name,
  (name) => {
    if (typeof name !== "string") return;

    savedTitle = name;

    if (document.activeElement !== titleInput.value) {
      title.value = name;
    }
  },
);

async function saveTitle() {
  const name = title.value.trim();

  if (!name) {
    title.value = savedTitle || clip.value?.value.name || "";
    return;
  }

  if (name === clip.value?.value.name) {
    title.value = name;
    return;
  }

  try {
    const saved = await clipsAPI.rename(props.id, name);

    savedTitle = saved.value.name;

    if (title.value.trim() === name) {
      title.value = saved.value.name;
    }
  } catch (renameError) {
    title.value = clip.value?.value.name ?? savedTitle;
    console.error("[clip-tab] could not rename clip", renameError);
  }
}

function handleFocus() {
  lastFocusedTab.value = props.tabId;
  notesAPI.lastFocusedNote.value = props.id;
}
</script>

<template>
  <div
    class="editor-area mdst-tabs-panel"
    role="tabpanel"
    data-state="active"
    :data-note-type="'clip'"
    @focusin="handleFocus"
  >
    <div v-if="error" class="mdst-p mdst-p--sm" role="alert">
      {{ error.message }}
    </div>

    <template v-if="clip && !error">
      <div class="editor-header">
        <input
          ref="titleInput"
          type="text"
          class="mdst-input"
          placeholder="Please enter a name for the clip"
          aria-label="Clip title"
          v-model="title"
          @keyup.enter="saveTitle"
          @blur="saveTitle"
        />
      </div>

      <a
        class="clip-url"
        :href="clip.value.url"
        target="_blank"
        rel="noopener noreferrer"
        :title="clip.value.url"
      >
        <CarbonLink />
        <span class="mdst-truncate">{{ clip.value.url }}</span>
      </a>

      <div class="clip-selection" tabindex="0" aria-label="Selected text">
        <pre v-if="clip.value.selection" class="clip-selection__content">{{
          clip.value.selection
        }}</pre>
        <p v-else class="mdst-p mdst-p--sm mdst-p--muted">No text was selected for this clip.</p>
      </div>
    </template>

    <div v-else-if="!error">Clip is not found!!</div>
  </div>
</template>
