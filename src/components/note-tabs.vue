<script setup lang="ts">
import { closeNote, openNote, tabGroups } from "@/storage/tabGroups";
import { notes } from "@/storage/notes";
import { clips } from "@/storage/clips";
import { computed } from "vue";
import CarbonClose from "~icons/carbon/close";
import { ITabGroup } from "@/storage/indexeddb";

interface TabItem {
  id: string;
  name: string;
}

const tabs = computed(() => {
  const items = new Map<string, string>();

  for (const [id, note] of notes.value.index) {
    items.set(id, note.value.name);
  }

  for (const [id, clip] of clips.value.index) {
    items.set(id, clip.value.name);
  }

  const final = tabGroups.value.reduce<Record<string, [ITabGroup, TabItem[]]>>((groups, group) => {
    if (group.id === undefined) return groups;

    groups[group.id] ??= [group, []];

    for (const edge of group.notes) {
      const name = items.get(edge);

      if (name !== undefined) {
        groups[group.id][1].push({ id: edge, name });
      }
    }

    return groups;
  }, {});

  return Object.values(final);
});

function handleRemove(e: Event, id: string, groupId: number) {
  e.stopPropagation();

  closeNote(id, groupId);
}
</script>

<template>
  <div class="tabs-container">
    <template v-for="[tab, tabItems] in tabs" :key="tab.id">
      <div class="mdst-tabs-list" role="tablist" v-if="tabs.length">
        <button
          v-for="{ id: noteId, name: noteName } in tabItems"
          :key="noteId"
          class="mdst-tab"
          role="tab"
          :data-state="tab.active === noteId ? 'active' : 'inactive'"
          @click="openNote(noteId)"
          :id="noteId"
          :title="noteName"
        >
          <div class="mdst-truncate">
            {{ noteName }}
          </div>
          <div class="tab__actions">
            <CarbonClose @click="handleRemove($event, noteId, tab.id!)" />
          </div>
        </button>
      </div>
    </template>
  </div>
</template>
