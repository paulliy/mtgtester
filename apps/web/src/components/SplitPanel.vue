<script setup lang="ts">
/**
 * Divides combat damage among blockers (and past them, with trample) or mana among colors, for a
 * request that carries `combatDamageSplit` or `manaSplit`. Each recipient has a stepper; "All"
 * answers at once. A single mana or point of damage has nothing to divide, so it is one button each.
 */
import { computed, ref, watch } from 'vue';
import { splitKindOf, splitProblem } from '@mtg/shared';
import type { DecisionRequest } from '../lib/protocol';
import { promptOf } from '../lib/actionPresentation';
import { allOn, initialSplit, type Split } from '../lib/splitChoice';

const props = defineProps<{ request: DecisionRequest; nameOf: (id: string) => string }>();
type Answer = { combatDamageSplit: Split } | { manaSplit: Split };
const emit = defineEmits<{ split: [actionId: number, answer: Answer] }>();

const COLOR_NAMES: Record<string, string> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
  C: 'Colorless',
};

const split = ref<Split>({});
watch(
  () => props.request.requestId,
  () => (split.value = initialSplit(props.request)),
  { immediate: true },
);

const damage = computed(() => props.request.combatDamageSplit);
const amount = computed(() => damage.value?.amount ?? props.request.manaSplit?.amount ?? 0);
const left = computed(
  () => amount.value - Object.values(split.value).reduce((sum, n) => sum + n, 0),
);
const prompt = computed(() =>
  damage.value !== undefined
    ? promptOf(props.request)
    : amount.value === 1
      ? 'Add one mana of which color?'
      : `Add ${amount.value} mana in any mix of these colors.`,
);

function answerWith(choice: Split): Answer {
  return damage.value !== undefined ? { combatDamageSplit: choice } : { manaSplit: choice };
}
/** One row per recipient. The engine lists its options in the same order. */
const rows = computed(() => {
  const ids = damage.value?.targets ?? props.request.manaSplit?.colors ?? [];
  const names = ids.map((id) =>
    damage.value === undefined ? (COLOR_NAMES[id] ?? id) : props.nameOf(id),
  );
  return ids.map((id, index) => {
    const name = names[index]!;
    // Two blockers with one name are told apart by their order.
    const twin = names.filter((other) => other === name).length > 1;
    const number = names.slice(0, index + 1).filter((other) => other === name).length;
    const all = allOn(id, ids, amount.value);
    const action = props.request.legalActions[index];
    return {
      id,
      name: twin ? `${name} ${number}` : name,
      lethal: damage.value?.lethal?.[id],
      all:
        action !== undefined && splitProblem(props.request, answerWith(all)) === null
          ? { split: all, action }
          : null,
    };
  });
});

const problem = computed(() =>
  left.value > 0
    ? `${left.value} left to assign.`
    : splitProblem(props.request, answerWith(split.value)),
);

function step(id: string, by: number): void {
  split.value = { ...split.value, [id]: (split.value[id] ?? 0) + by };
}
function confirm(): void {
  const action = props.request.legalActions[0];
  if (problem.value === null && action !== undefined)
    emit('split', action.id, answerWith(split.value));
}
</script>

<template>
  <section v-if="splitKindOf(request) !== null" class="decision-panel split-panel">
    <p class="split-prompt">{{ prompt }}</p>
    <div v-if="amount === 1" class="split-one">
      <template v-for="row in rows" :key="row.id">
        <button
          v-if="row.all"
          type="button"
          :aria-label="row.all.action.description"
          @click="emit('split', row.all.action.id, answerWith(row.all.split))"
        >
          {{ row.name }}
        </button>
      </template>
    </div>
    <ul v-if="amount > 1">
      <li v-for="row in rows" :key="row.id">
        <span class="split-name">
          {{ row.name }}
          <small v-if="row.lethal !== undefined">lethal: {{ row.lethal }}</small>
        </span>
        <span class="split-stepper">
          <button
            type="button"
            :aria-label="`One less to ${row.name}`"
            :disabled="(split[row.id] ?? 0) === 0"
            @click="step(row.id, -1)"
          >
            −
          </button>
          <output :aria-label="`Assigned to ${row.name}`">{{ split[row.id] ?? 0 }}</output>
          <button
            type="button"
            :aria-label="`One more to ${row.name}`"
            :disabled="left === 0"
            @click="step(row.id, 1)"
          >
            +
          </button>
        </span>
        <button
          v-if="row.all"
          type="button"
          class="split-all"
          :aria-label="row.all.action.description"
          @click="emit('split', row.all.action.id, answerWith(row.all.split))"
        >
          All {{ amount }}
        </button>
      </li>
    </ul>
    <div v-if="amount > 1" class="split-confirm">
      <button type="button" :disabled="problem !== null" @click="confirm">Confirm split</button>
      <span role="status">{{ problem ?? '' }}</span>
    </div>
  </section>
</template>

<style scoped>
/* Confirm has a column of its own, so on a short window it stays in view without covering a row. */
.split-panel {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.35rem 1rem;
}
.split-prompt {
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.35;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--ink);
}
li {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.2rem 0;
  border-bottom: 1px solid var(--rule);
}
.split-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: var(--font-ui);
}
.split-name small {
  margin-left: 0.35rem;
  color: var(--muted);
}
.split-one {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.split-one button {
  padding-inline: 0.9rem;
}
.split-stepper {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
.split-stepper output {
  min-width: 1.6rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
button {
  min-width: 2rem;
  min-height: 2rem;
  padding-block: 0.2rem;
}
.split-all {
  flex: none;
  min-width: 4.5rem;
}
/* Every row's stepper stays in line, also beside a row that has no "All". */
li:not(:has(.split-all)) {
  padding-right: 5.25rem;
}
.split-confirm {
  grid-area: 1 / 2 / 3 / 3;
  align-self: start;
  position: sticky;
  top: 0;
  width: 8.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: 0.75rem;
  line-height: 1.35;
}
.split-confirm button {
  min-height: 2.4rem;
}
.split-confirm button:not(:disabled) {
  background: var(--ink);
  color: var(--paper);
}
@media (max-width: 900px) {
  button,
  .split-confirm button {
    min-width: 44px;
    min-height: 44px;
  }
}
/* An upright phone has the height for Confirm under the rows, and no width beside them. */
@media (max-width: 600px) {
  .split-panel {
    grid-template-columns: minmax(0, 1fr);
  }
  .split-confirm {
    grid-area: auto;
    top: auto;
    bottom: -0.75rem;
    width: auto;
    flex-direction: row;
    align-items: center;
    gap: 0.75rem;
    padding: 0.4rem 0 0.75rem;
    background: var(--paper);
  }
}
</style>
