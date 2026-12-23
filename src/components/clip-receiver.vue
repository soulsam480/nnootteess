<script setup lang="ts">
import { createClipReceiverController } from "@/storage/clip-receiver-controller";
import { createFromClip } from "@/storage/clips";
import { user } from "@/storage/user";
import { onBeforeUnmount, onMounted } from "vue";

const controller = createClipReceiverController({
  source: window,
  origin: window.location.origin,
  isAuthenticated: () => user.state === "authenticated" && Boolean(user.id),
  postMessage: (message, targetOrigin) => window.postMessage(message, targetOrigin),
  createClip: (clip) => createFromClip(clip),
});

function handleMessage(event: MessageEvent) {
  controller.handleMessage(event);
}

onMounted(() => {
  window.addEventListener("message", handleMessage);
});

onBeforeUnmount(() => {
  window.removeEventListener("message", handleMessage);
});
</script>

<template></template>
