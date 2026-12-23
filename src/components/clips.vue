<script setup lang="ts">
import * as clipAPI from "@/storage/clips";
import { activeNoteIds, openNote } from "@/storage/tabGroups";
import { toggleDrawer } from "@/storage/state";
import { computed, ref, useTemplateRef } from "vue";
import { onLongPress, useEventListener, useMediaQuery } from "@vueuse/core";
import { formatDate } from "@/utils/date";
import { createLongPressClickGuard } from "@/utils/long-press";
import { showAnchoredPopover } from "@/utils/popover";
import { NodeObject } from "genosdb";
import CarbonBookmark from "~icons/carbon/bookmark";
import ClipActions from "./clip-actions.vue";
import DeleteClipConfirmation from "./delete-clip-confirmation.vue";

const clipToBeDeleted = ref<NodeObject<clipAPI.TListClip> | null>(null);

const hasClips = computed(() => clipAPI.clips.value.clips.length > 0);
const clipsToShow = computed(() => clipAPI.clips.value.clips);
const isSmallScreen = useMediaQuery("(max-width: 600px)");
const clipsList = useTemplateRef<HTMLUListElement>("clipsList");
const longPressClickGuard = createLongPressClickGuard();

useEventListener(document, "pointerdown", longPressClickGuard.disarm, { capture: true });
useEventListener(document, "keydown", longPressClickGuard.disarm, { capture: true });

function handleToggle(event: ToggleEvent) {
  if (event.newState === "closed") {
    const pop = event.target as HTMLElement;

    pop.removeAttribute("data-clip");
    pop.removeAttribute("data-placement");
  }
}

function openPopover(source: HTMLElement, id: string) {
  const pop = document.querySelector<HTMLElement>("#clip-actions");

  pop?.setAttribute("data-clip", id);
  showAnchoredPopover(pop, source);
}

function closePopover() {
  const pop = document.querySelector<HTMLElement>("#clip-actions");

  pop?.hidePopover();
}

function deleteClip(event: MouseEvent) {
  event.stopPropagation();

  const pop = document.querySelector<HTMLElement>("#clip-actions");
  const clipId = pop?.getAttribute("data-clip") ?? null;

  closePopover();

  if (!clipId) return;

  const clip = clipAPI.clips.value.index.get(clipId);

  if (!clip) return;

  clipToBeDeleted.value = clip;
}

function openClip(event: MouseEvent, clip: NodeObject<clipAPI.TListClip>) {
  if (longPressClickGuard.consume()) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }

  closePopover();
  event.stopPropagation();

  openNote(clip.id, event.ctrlKey || event.metaKey);

  if (isSmallScreen.value) {
    toggleDrawer(false);
  }
}

function handleOpenActions(event: MouseEvent, clip: NodeObject<clipAPI.TListClip>) {
  event.preventDefault();
  event.stopPropagation();

  openPopover(event.currentTarget as HTMLElement, clip.id);
}

onLongPress(
  clipsList,
  (event) => {
    if (!(event.target instanceof HTMLElement && event.target.matches("li.link *"))) {
      return;
    }

    const clipId = event.target.closest<HTMLElement>("li.link")?.id.replace("clip-", "");

    if (clipId) {
      longPressClickGuard.arm();
      openPopover(event.target, clipId);
    }
  },
  { modifiers: { prevent: true }, delay: 500 },
);
</script>

<template>
  <ClipActions @toggle="handleToggle" @delete="deleteClip" />

  <section v-if="hasClips" class="clips-section" aria-label="Clips">
    <p class="clips-section__label mdst-p--muted">Clips</p>

    <ul class="notes clips-list" ref="clipsList">
      <li
        v-for="clip in clipsToShow"
        :key="clip.id"
        class="link"
        :class="{ active: activeNoteIds.some((it) => it[1] === clip.id) }"
        :title="formatDate(clip.value.created_at)"
        :id="`clip-${clip.id}`"
        @click="openClip($event, clip)"
        @contextmenu="handleOpenActions($event, clip)"
      >
        <span class="link__icon">
          <CarbonBookmark />
        </span>
        <span class="mdst-truncate">
          {{ clip.value.name }}
        </span>
      </li>
    </ul>
  </section>

  <Teleport to="#app">
    <DeleteClipConfirmation :clip="clipToBeDeleted" @closed="clipToBeDeleted = null" />
  </Teleport>
</template>
