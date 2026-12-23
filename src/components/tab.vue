<script setup lang="ts">
import { db } from "@/storage/db";
import { closeNote } from "@/storage/tabGroups";
import { onBeforeUnmount } from "vue";
import ClipTab from "./clip-tab.vue";
import NoteTab from "./note-tab.vue";

const props = defineProps<{
  id: string;
  tabId: number;
}>();

const { result } = await db().get(props.id);
const kind = !result?.value ? "missing" : result.value.type === "clip" ? "clip" : "note";

let removeTimer: ReturnType<typeof setTimeout> | null = null;

if (kind === "missing") {
  removeTimer = setTimeout(() => closeNote(props.id), 5000);
}

onBeforeUnmount(() => {
  if (removeTimer) {
    clearTimeout(removeTimer);
  }
});
</script>

<template>
  <ClipTab v-if="kind === 'clip'" :id="props.id" :tab-id="props.tabId" />
  <NoteTab v-else-if="kind === 'note'" :id="props.id" :tab-id="props.tabId" />
  <div v-else class="editor-area mdst-tabs-panel" role="tabpanel" data-state="active">
    <p class="mdst-p mdst-p--sm mdst-p--muted">This item is no longer available.</p>
  </div>
</template>
