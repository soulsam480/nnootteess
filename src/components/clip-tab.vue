<script setup lang="ts">
import * as clipsAPI from "@/storage/clips";
import * as notesAPI from "@/storage/notes";
import { closeNote, lastFocusedTab } from "@/storage/tabGroups";
import { formatClipPublishedDate, formatClipTimestamp } from "@/utils/clip-date";
import { watchDebounced } from "@vueuse/core";
import { computed, defineAsyncComponent, onBeforeUnmount, ref, unref, watch } from "vue";
import CarbonCheckmark from "~icons/carbon/checkmark";
import CarbonCopy from "~icons/carbon/copy";
import { showToast } from "./toasts.vue";
import { errorMessage } from "@/utils/errors";

const TextEditor = defineAsyncComponent(async () => await import("@/components/text-editor.vue"));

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
    showToast({
      message: errorMessage(renameError, "Could not rename clip"),
      type: "error",
    });
  }
}

const content = ref(clip.value?.value.content ?? "");
let lastSavedContent = content.value;

async function saveContent() {
  const inner = unref(clip);
  const nextContent = unref(content);

  if (!inner || error.value) return;

  try {
    const saved = await clipsAPI.update(inner.id, {
      ...inner.value,
      content: nextContent,
      sec: { ...inner.value.sec, content: nextContent },
    });

    lastSavedContent = nextContent;

    if (unref(content) === nextContent && typeof saved.value?.content === "string") {
      content.value = saved.value.content;
      lastSavedContent = saved.value.content;
    }
  } catch (saveError) {
    console.error("[clip-tab] could not save clip content", saveError);
    showToast({
      message: errorMessage(saveError, "Could not save clip content"),
      type: "error",
    });
  }
}

watch(clip, (incoming) => {
  const incomingContent = incoming?.value.content;

  if (typeof incomingContent !== "string") return;
  if (unref(content) !== lastSavedContent) return;
  if (incomingContent === unref(content)) return;

  content.value = incomingContent;
  lastSavedContent = incomingContent;
});

watchDebounced(
  content,
  (newVal, oldVal) => {
    if (newVal === oldVal || newVal === lastSavedContent) return;

    void saveContent();
  },
  { debounce: 1000 },
);

const copied = ref(false);
const copyStatus = ref("");
let copyTimer: ReturnType<typeof setTimeout> | undefined;

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer);
});

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy copy path.
  }

  let textarea: HTMLTextAreaElement | undefined;

  try {
    if (typeof document === "undefined") return false;

    textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "0";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea?.remove();
  }
}

async function copySourceUrl() {
  const url = clip.value?.value.url;

  if (!url) return;

  const didCopy = await writeClipboard(url);

  if (!didCopy) return;

  copied.value = true;
  copyStatus.value = "Source URL copied";

  if (copyTimer) clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copied.value = false;
    copyStatus.value = "";
    copyTimer = undefined;
  }, 1500);
}

const hasClipDetails = computed(() => {
  const value = clip.value?.value;

  if (!value) return false;

  return Boolean(
    value.content ||
    value.clippedAt ||
    value.wordCount > 0 ||
    value.site ||
    value.domain ||
    value.author ||
    value.published ||
    value.description ||
    value.language ||
    value.extractorType,
  );
});

const metadataItems = computed(() => {
  const value = clip.value?.value;

  if (!value) return [];

  const items: string[] = [];

  if (value.site && value.domain && value.site !== value.domain) {
    items.push(value.site, value.domain);
  } else if (value.site || value.domain) {
    items.push(value.site || value.domain);
  }

  if (value.author) items.push(value.author);

  if (value.published) {
    const published = formatClipPublishedDate(value.published);

    if (published) items.push(published);
  }

  if (value.wordCount > 0) items.push(`${value.wordCount.toLocaleString()} words`);

  const clipped = formatClipTimestamp(value.clippedAt) || formatClipTimestamp(value.created_at);

  if (clipped) items.push(`Clipped ${clipped}`);

  return items;
});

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

        <button
          type="button"
          class="mdst-button mdst-button--sm mdst-button--ghost clip-copy-button"
          :data-copied="copied ? 'true' : undefined"
          :aria-label="copied ? 'Source URL copied' : 'Copy source URL'"
          :aria-description="clip.value.url"
          :title="copied ? 'Copied' : `Copy source URL: ${clip.value.url}`"
          @click="copySourceUrl"
        >
          <CarbonCheckmark v-if="copied" />
          <CarbonCopy v-else />
        </button>
        <span class="mdst-sr-only" role="status" aria-live="polite">{{ copyStatus }}</span>
      </div>

      <template v-if="hasClipDetails">
        <div v-if="metadataItems.length" class="clip-meta" aria-label="Clip details">
          <span
            v-for="(item, index) in metadataItems"
            :key="`${index}-${item}`"
            class="clip-meta__item"
            :title="item"
          >
            {{ item }}
          </span>
        </div>

        <details
          v-if="clip.value.selection"
          class="mdst-details mdst-details--compact clip-selection-details"
        >
          <summary>Selected text</summary>
          <pre class="clip-selection__content">{{ clip.value.selection }}</pre>
        </details>

        <div class="clip-editor">
          <TextEditor v-model="content" :note-id="`${props.id}:content`" @focus="handleFocus" />
        </div>
      </template>

      <template v-else>
        <div class="clip-selection" tabindex="0" aria-label="Selected text">
          <pre v-if="clip.value.selection" class="clip-selection__content">{{
            clip.value.selection
          }}</pre>
          <p v-else class="mdst-p mdst-p--sm mdst-p--muted">No text was selected for this clip.</p>
        </div>
      </template>
    </template>

    <div v-else-if="!error">Clip is not found!!</div>
  </div>
</template>
