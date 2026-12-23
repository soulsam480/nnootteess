<script setup lang="ts">
import { clips } from "@/storage/clips";
import { lastFocusedNote, notes } from "@/storage/notes";
import { onBeforeUnmount, watchEffect } from "vue";

watchEffect(() => {
  const id = lastFocusedNote.value;

  if (!id) {
    document.title = "NOTESx2";
    return;
  }

  const name =
    notes.value.index.get(id)?.value.name ?? clips.value.index.get(id)?.value.name ?? null;

  document.title = name ?? "NOTESx2";
});

onBeforeUnmount(() => {
  document.title = "NOTESx2";
});
</script>

<template></template>
