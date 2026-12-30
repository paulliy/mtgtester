<script setup lang="ts">
/**
 * The table's bar above the board (plan M6 task 3): every seat's name and who is playing it
 * (a person, a bot, or the fallback bot for a person who is away), whose decision the table is
 * waiting on and for how long, your own clock and bank, and the button that takes your seat back
 * from the fallback bot. Clocks count down here from the server's last report; the server's own
 * deadline is the one that counts.
 *
 * The host also gets "Stuck?": the fallback bot answers one human seat's pending decision once,
 * for a game frozen on a choice its player cannot make (untimed tables have no clock to do it).
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { useTableStore } from '../stores/table';
import { formatClock } from './clockFormat';

const table = useTableStore();
const now = ref(Date.now());
let ticker: ReturnType<typeof setInterval> | null = null;

/**
 * This bar shows above the opening-hand screen, which covers the page and so cannot tell where the
 * bar ends. Its lower edge is published for that screen to keep its title clear of it.
 */
const bar = ref<HTMLElement | null>(null);
const BAR_BOTTOM = '--table-bar-bottom';
let barSize: ResizeObserver | null = null;
function publishBarBottom(): void {
  const bottom = Math.max(0, Math.round(bar.value?.getBoundingClientRect().bottom ?? 0));
  document.documentElement.style.setProperty(BAR_BOTTOM, `${bottom}px`);
}

onMounted(() => {
  ticker = setInterval(() => (now.value = Date.now()), 250);
  publishBarBottom();
  if (typeof ResizeObserver === 'undefined') return;
  barSize = new ResizeObserver(publishBarBottom);
  // The page header above the bar moves it when it wraps.
  for (const element of [bar.value, document.querySelector('.topbar')])
    if (element !== null) barSize.observe(element);
});
onUnmounted(() => {
  if (ticker !== null) clearInterval(ticker);
  barSize?.disconnect();
  document.documentElement.style.removeProperty(BAR_BOTTOM);
});

const seats = computed(() =>
  (table.state?.seats ?? []).map((entry) => {
    const status = table.seatStatus[entry.seat];
    const fallback = status?.fallback === true;
    return {
      seat: entry.seat,
      name: entry.displayName ?? 'Bot',
      kind:
        entry.controller === 'human'
          ? fallback
            ? 'fallback'
            : 'human'
          : entry.controller === 'model'
            ? 'model'
            : 'bot',
      connected: status?.connected ?? entry.connected,
    };
  }),
);

/** The seat whose clock is running, if any: the one the table waits on. */
const waitingOn = computed(() => {
  void now.value;
  for (const [seat, clock] of Object.entries(table.clocks)) {
    if (!clock.running) continue;
    const ms = table.remainingMs(seat, now.value);
    return { seat, name: table.displayNames[seat] ?? seat, ms: ms ?? 0 };
  }
  return null;
});

const mine = computed(() => {
  const seat = table.mySeat;
  if (seat === null) return null;
  const clock = table.clocks[seat];
  if (clock === undefined) return null;
  return {
    remaining: table.remainingMs(seat, now.value) ?? clock.remainingMs,
    bank: clock.bankMs,
    running: clock.running,
  };
});

/** The seats the host may unstick: people playing their own seat (bots never wait). */
const resolvableSeats = computed(() =>
  table.isHost && table.phase === 'playing'
    ? seats.value.filter((entry) => entry.kind === 'human')
    : [],
);
const stuckMenuOpen = ref(false);
const confirmingResolve = ref<{ seat: string; name: string } | null>(null);
const resolvedNote = ref<string | null>(null);

function askResolve(entry: { seat: string; name: string }): void {
  stuckMenuOpen.value = false;
  confirmingResolve.value = { seat: entry.seat, name: entry.name };
}
function confirmResolve(): void {
  const target = confirmingResolve.value;
  confirmingResolve.value = null;
  if (target === null) return;
  table.resolveSeat(target.seat);
  resolvedNote.value = `Asked the bot to decide for ${target.name}.`;
  setTimeout(() => (resolvedNote.value = null), 6_000);
}

/** Ending the game ends it for every player, so one stray click must not. */
const confirmingEnd = ref(false);
function endGame(): void {
  confirmingEnd.value = false;
  table.abandon();
}

const myFallback = computed(() => {
  const seat = table.mySeat;
  return seat !== null && table.seatStatus[seat]?.fallback === true;
});
</script>

<template>
  <div ref="bar" class="table-bar" data-testid="table-bar">
    <p v-if="table.insecureLan" class="insecure" role="alert" data-testid="insecure-banner">
      This table runs without encryption on the host's network. Anyone on that network could read
      it.
    </p>
    <ul class="seats" aria-label="Seats">
      <li
        v-for="entry in seats"
        :key="entry.seat"
        :class="[
          'seat',
          entry.kind,
          { waiting: waitingOn?.seat === entry.seat, you: entry.seat === table.mySeat },
        ]"
        :data-testid="`bar-seat-${entry.seat}`"
      >
        <span class="seat-id" aria-hidden="true">{{ entry.seat }}</span>
        <span
          :class="[
            'dot',
            { on: entry.connected || entry.kind === 'bot' || entry.kind === 'model' },
          ]"
        />
        <strong :title="entry.name">{{ entry.name }}</strong>
        <span class="badge">{{
          entry.kind === 'human'
            ? 'player'
            : entry.kind === 'fallback'
              ? 'bot (away)'
              : entry.kind === 'model'
                ? 'AI bot'
                : 'bot'
        }}</span>
      </li>
    </ul>
    <span
      v-if="waitingOn"
      :class="['waiting', { me: waitingOn.seat === table.mySeat }]"
      data-testid="waiting-on"
    >
      <span class="pip" aria-hidden="true" />Waiting on {{ waitingOn.name }} —
      {{ formatClock(waitingOn.ms) }}
    </span>
    <span v-if="table.aiBudget" class="ai-budget" role="status" data-testid="ai-budget">
      {{
        table.aiBudget === 'cap'
          ? 'AI budget reached: the AI bots play on as built-in bots.'
          : 'The AI service refused this server: the AI bots play on as built-in bots.'
      }}
    </span>
    <span
      v-if="mine"
      :class="['mine', { running: mine.running, idle: waitingOn && !mine.running }]"
      data-testid="my-clock"
    >
      Your time {{ formatClock(mine.remaining) }} · bank {{ formatClock(mine.bank) }}
    </span>
    <button
      v-if="myFallback"
      type="button"
      class="dt-btn small take-back"
      data-testid="take-back"
      @click="table.resumeControl()"
    >
      Take back control
    </button>
    <div v-if="resolvableSeats.length > 0" class="stuck">
      <button
        type="button"
        class="dt-btn small"
        data-testid="stuck-menu"
        :aria-expanded="stuckMenuOpen"
        @click="stuckMenuOpen = !stuckMenuOpen"
      >
        Stuck?
      </button>
      <ul v-if="stuckMenuOpen" class="stuck-menu" aria-label="Let the bot decide for a player">
        <li v-for="entry in resolvableSeats" :key="entry.seat">
          <button
            type="button"
            class="link"
            :data-testid="`resolve-seat-${entry.seat}`"
            @click="askResolve(entry)"
          >
            Let the bot decide for {{ entry.name }}
          </button>
        </li>
      </ul>
    </div>
    <span v-if="resolvedNote" class="resolved" role="status">{{ resolvedNote }}</span>
    <ConfirmDialog
      v-if="confirmingResolve"
      :title="`Let the bot decide for ${confirmingResolve.name}?`"
      :message="`The built-in bot makes ${confirmingResolve.name}'s current choice for them, once. Use this when the game is stuck on a choice they cannot make. If they are not being asked anything, nothing happens.`"
      confirm-label="Let the bot decide"
      tone="primary"
      @confirm="confirmResolve"
      @cancel="confirmingResolve = null"
    />
    <button
      v-if="
        table.isHost &&
        table.mySeat !== null &&
        (table.phase === 'playing' || table.phase === 'starting')
      "
      type="button"
      class="dt-btn small danger"
      data-testid="abandon"
      @click="confirmingEnd = true"
    >
      <span>End<span class="rest"> the game</span></span>
    </button>
    <ConfirmDialog
      v-if="confirmingEnd"
      title="End the game?"
      message="This ends the game for everyone at the table. It cannot be resumed."
      confirm-label="End the game"
      cancel-label="Keep playing"
      @confirm="endGame"
      @cancel="confirmingEnd = false"
    />
  </div>
</template>

<style scoped>
.table-bar {
  /* Above the opening-hand screen (z-index 900): while you wait after a mulligan you can still
     see who the table waits on, and the host can still reach "Stuck?". */
  position: relative;
  z-index: 950;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  align-items: center;
  padding: 0.45rem 1.25rem;
  border-bottom: 1px solid var(--ink);
  background: var(--paper-2);
  font-size: 0.8rem;
}
.insecure {
  flex-basis: 100%;
  margin: 0;
  padding: 0.45rem 0.7rem;
  border-left: 3px solid var(--warn);
  background: var(--paper);
  color: var(--warn);
}
.seats {
  display: flex;
  flex-wrap: wrap;
  list-style: none;
  padding: 0;
  margin: 0;
}
.seat {
  display: flex;
  gap: 0.4rem;
  align-items: center;
  min-height: 34px;
  margin-left: -1px;
  padding: 0 0.7rem;
  border: 1px solid var(--rule);
  background: var(--paper);
  transition:
    background-color 0.3s var(--ease),
    border-color 0.3s var(--ease);
}
.seat:first-child {
  margin-left: 0;
}
.seat.you {
  border-color: var(--ink);
  position: relative;
}
.seat.waiting {
  position: relative;
  z-index: 1;
  border-color: var(--ink);
  box-shadow: inset 0 -3px 0 var(--warm);
}
.seat-id {
  font-family: var(--font-display);
  font-size: 1rem;
  line-height: 1;
}
.seat strong {
  font-family: var(--font-body);
  font-weight: 400;
}
.badge {
  font-family: var(--font-ui);
  font-size: 0.58rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--muted);
}
.seat.fallback .badge {
  color: var(--warn);
}
.dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  border: 1px solid var(--ink);
}
.dot.on {
  background: var(--ok);
  border-color: var(--ok);
}
.ai-budget {
  font-family: var(--font-body);
  font-style: italic;
}
.waiting {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-family: var(--font-body);
}
.pip {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--warm);
  animation: barPulse 1s var(--ease) infinite alternate;
}
@keyframes barPulse {
  from {
    opacity: 0.35;
  }
  to {
    opacity: 1;
  }
}
.mine {
  padding: 0.25rem 0.6rem;
  border: 1px solid var(--ink);
  font-family: var(--font-body);
}
.mine.running {
  background: var(--ink);
  color: var(--paper);
}
/* Placed against the bar, not its button: the button can wrap to the left edge, where a menu
   hanging from it would leave the screen. */
.stuck-menu {
  position: absolute;
  z-index: 5;
  top: 100%;
  right: 1.25rem;
  min-width: 14rem;
  max-width: calc(100% - 2.5rem);
  box-sizing: border-box;
  margin: 0;
  padding: 0.35rem 0;
  list-style: none;
  border: 1px solid var(--ink);
  background: var(--paper);
}
.stuck-menu button {
  display: block;
  width: 100%;
  padding: 0.4rem 0.75rem;
  text-align: left;
}
.resolved {
  font-family: var(--font-body);
  font-style: italic;
}
.take-back {
  background: var(--ink);
  color: var(--paper);
}
.table-bar > button:first-of-type {
  margin-left: auto;
}
@media (max-width: 640px) {
  .table-bar {
    padding: 0.45rem 1rem;
  }
  .stuck-menu {
    right: 1rem;
    left: 1rem;
    max-width: none;
  }
  /* The clock, "Stuck?" and "End" share one row under the seats. */
  .table-bar {
    column-gap: 0.5rem;
  }
  .waiting,
  .mine {
    font-size: 0.7rem;
  }
  .table-bar .dt-btn.small {
    padding-inline: 0.6rem;
  }
  .rest {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
}
/* A phone, either way up, or a small tablet on its side: the seats share one row and long names
   shorten, so the bar leaves the screen to the boards. Only a seat whose player is away still says
   who is playing it. */
@media (max-width: 640px),
  (max-width: 900px) and (max-height: 480px),
  (max-width: 1180px) and (max-height: 820px) {
  .table-bar {
    row-gap: 0.35rem;
    padding-block: 0.35rem;
  }
  .seats {
    flex: 1 1 20rem;
    flex-wrap: nowrap;
    min-width: 0;
  }
  .seat {
    flex: 1 1 0;
    min-width: 0;
    padding: 0 0.4rem;
  }
  .seat strong {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    flex-shrink: 0;
  }
  /* One clock at a time, so the bar keeps its height as turns pass: yours while the table waits on
     you, otherwise the one it waits on. */
  .waiting.me,
  .mine.idle {
    display: none;
  }
  .seat:not(.fallback) .badge {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .seat.fallback {
    flex: 0 1 auto;
  }
  .seat.fallback .badge {
    flex-shrink: 0;
    white-space: nowrap;
  }
}
</style>
