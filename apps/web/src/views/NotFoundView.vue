<script setup lang="ts">
import { useRoute } from 'vue-router';
import PageFoot from '../components/shell/PageFoot.vue';
import PageTitle from '../components/shell/PageTitle.vue';

/** Shown for an address no route matches, such as a mistyped or outdated link. */
const route = useRoute();
</script>

<template>
  <section class="not-found">
    <PageTitle place="Not found">Page not found</PageTitle>
    <p>
      There is nothing at <code>{{ route.path }}</code
      >. The link may be mistyped or out of date.
    </p>
    <p><RouterLink to="/">Start a new game</RouterLink></p>
    <PageFoot place="Not found" />
  </section>
</template>

<style scoped>
.not-found {
  max-width: 720px;
  margin: 0 auto;
  padding: 2rem 1rem;
}
a {
  color: inherit;
}
code {
  overflow-wrap: anywhere;
}
</style>
