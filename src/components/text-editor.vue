<script type="module" lang="ts">
export const editorReadonlyEnabled = useStorage("readonly_mode", false);
</script>

<script setup lang="ts">
import { AtomicCodeMirrorEditor, useAtomicEditorHandle, wikiLinks } from "@atomic-editor/editor";
import "@atomic-editor/editor/styles.css";
import { LanguageDescription } from "@codemirror/language";
import { searchKeymap } from "@codemirror/search";
import { keymap } from "@codemirror/view";
import { useStorage } from "@vueuse/core";
import { onBeforeUnmount, onMounted } from "vue";
import { installMermaidLinkHandler } from "@/utils/mermaid-links";

const LANG_DESCRIPTORS: LanguageDescription[] = [
  LanguageDescription.of({
    name: "JavaScript",
    alias: ["js", "jsx"],
    extensions: ["js", "mjs", "cjs", "jsx"],
    load: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true })),
  }),
  LanguageDescription.of({
    name: "TypeScript",
    alias: ["ts", "tsx"],
    extensions: ["ts", "mts", "cts", "tsx"],
    load: () =>
      import("@codemirror/lang-javascript").then((m) =>
        m.javascript({ typescript: true, jsx: true }),
      ),
  }),
  LanguageDescription.of({
    name: "JSON",
    extensions: ["json"],
    load: () => import("@codemirror/lang-json").then((m) => m.json()),
  }),
  LanguageDescription.of({
    name: "CSS",
    extensions: ["css"],
    load: () => import("@codemirror/lang-css").then((m) => m.css()),
  }),
  LanguageDescription.of({
    name: "HTML",
    alias: ["htm"],
    extensions: ["html", "htm"],
    load: () => import("@codemirror/lang-html").then((m) => m.html()),
  }),
  LanguageDescription.of({
    name: "Markdown",
    alias: ["md"],
    extensions: ["md", "markdown", "mkd"],
    load: () => import("@codemirror/lang-markdown").then((m) => m.markdown()),
  }),
];

defineProps<{
  modelValue: string;
  noteId: string;
}>();

const emits = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "focus"): void;
}>();

const { handle } = useAtomicEditorHandle();

// The fork runtime already installs live preview, tables, images, mermaid,
// task lists and the formatting keymaps/toolbar. Add app-level search and
// wiki-link rendering (the fork leaves wiki links opt-in).
const extensions = [
  keymap.of([...searchKeymap]),
  wikiLinks({ resolve: async (target) => ({ target, label: target }) }),
];

let stopMermaidLinkHandler: (() => void) | null = null;

onMounted(() => {
  stopMermaidLinkHandler = installMermaidLinkHandler();
});

onBeforeUnmount(() => {
  stopMermaidLinkHandler?.();
  stopMermaidLinkHandler = null;
});

defineExpose({
  getView: () => handle.value?.view ?? null,
});
</script>

<template>
  <AtomicCodeMirrorEditor
    ref="handle"
    :markdownSource="modelValue"
    :documentId="noteId"
    :readOnly="editorReadonlyEnabled"
    :codeLanguages="LANG_DESCRIPTORS"
    :extensions="extensions"
    @markdownChange="$emit('update:modelValue', $event)"
    @focus="emits('focus')"
  />
</template>
