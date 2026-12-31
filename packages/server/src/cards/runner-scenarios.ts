/**
 * Card Test Lab scenarios from the scenario files the engine tests run (ADR 0034 decision 10):
 * the same position, cards and script, so a scenario is written once. P1 is the viewer, who plays
 * the script's P1 steps by hand; every other seat answers its own script steps in order, passes
 * priority otherwise, and takes its first legal action for any other choice, as lab bots do.
 * Scenario IDs come from the files, so there is no hand-kept list to drift.
 */
import { readFileSync } from 'node:fs';
import {
  CARD_SCENARIO_SEATS,
  buildCardScenario,
  parseCardScenarioFile,
  scenarioAction,
  scenarioSplit,
  scenarioTargets,
  type CardScenario,
  type CardScenarioFile,
} from '@mtg/engine';
import type { Engine } from '@mtg/engine';
import type { DecisionRequest, DecisionResponse, GameId, OracleCard, PlayerId } from '@mtg/shared';
import type { CardTestScenario } from './card-test-scenarios';

interface PinStoreFile {
  names: Record<string, string>;
  cards: Record<string, OracleCard>;
}

const store = JSON.parse(
  readFileSync(
    new URL('../../../../packages/engine/tests/fixtures/pin-store.json', import.meta.url),
    'utf8',
  ),
) as PinStoreFile;
const pool = JSON.parse(
  readFileSync(new URL('../../fixtures/coverage-oracle.json', import.meta.url), 'utf8'),
) as OracleCard[];

// The lab sets up every scenario to list them, and each one's decks are padded with basics, so these
// are looked up by name instead of searching the whole pool for every copy.
const basics = new Map<string, OracleCard>();
for (const card of pool)
  if (card.isBasicLand && !basics.has(card.name)) basics.set(card.name, card);

function resolveCard(name: string): OracleCard {
  const sha = store.names[name];
  if (sha !== undefined) return store.cards[sha]!;
  const basic = basics.get(name);
  if (basic !== undefined) return basic;
  throw new Error(`Scenario card "${name}" is neither pinned nor a basic land`);
}

const scenarioFile = (name: string, text: string): CardScenarioFile =>
  parseCardScenarioFile(JSON.parse(text), `engine/tests/scenarios/${name}`);

/**
 * Every scenario file, each read through its own literal path so viewer evidence binds its bytes.
 * `card:finish` adds a line here; `runner-scenarios.test.ts` checks it against the directory.
 */
export const RUNNER_SCENARIO_FILES: ReadonlyArray<{ name: string; file: CardScenarioFile }> = [
  {
    name: 'aarakocra-sneak.json',
    file: scenarioFile(
      'aarakocra-sneak.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aarakocra-sneak.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'abaddon-the-despoiler.json',
    file: scenarioFile(
      'abaddon-the-despoiler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/abaddon-the-despoiler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'abandoned-air-temple.json',
    file: scenarioFile(
      'abandoned-air-temple.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/abandoned-air-temple.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aberrant.json',
    file: scenarioFile(
      'aberrant.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aberrant.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'abigale-eloquent-first-year.json',
    file: scenarioFile(
      'abigale-eloquent-first-year.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/abigale-eloquent-first-year.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'abolish.json',
    file: scenarioFile(
      'abolish.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/abolish.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'abominable-treefolk.json',
    file: scenarioFile(
      'abominable-treefolk.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/abominable-treefolk.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'abraded-bluffs.json',
    file: scenarioFile(
      'abraded-bluffs.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/abraded-bluffs.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'absolute-virtue.json',
    file: scenarioFile(
      'absolute-virtue.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/absolute-virtue.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'abstract-performance.json',
    file: scenarioFile(
      'abstract-performance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/abstract-performance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'abundance.json',
    file: scenarioFile(
      'abundance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/abundance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'abundant-harvest.json',
    file: scenarioFile(
      'abundant-harvest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/abundant-harvest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'abyssal-harvester.json',
    file: scenarioFile(
      'abyssal-harvester.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/abyssal-harvester.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'academy-loremaster.json',
    file: scenarioFile(
      'academy-loremaster.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/academy-loremaster.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'academy-manufactor.json',
    file: scenarioFile(
      'academy-manufactor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/academy-manufactor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'academy-rector.json',
    file: scenarioFile(
      'academy-rector.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/academy-rector.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'accursed-marauder.json',
    file: scenarioFile(
      'accursed-marauder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/accursed-marauder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'acolyte-of-bahamut.json',
    file: scenarioFile(
      'acolyte-of-bahamut.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/acolyte-of-bahamut.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'activated-sleeper.json',
    file: scenarioFile(
      'activated-sleeper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/activated-sleeper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ad-nauseam.json',
    file: scenarioFile(
      'ad-nauseam.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ad-nauseam.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'adagia-windswept-bastion.json',
    file: scenarioFile(
      'adagia-windswept-bastion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/adagia-windswept-bastion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'adarkar-valkyrie.json',
    file: scenarioFile(
      'adarkar-valkyrie.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/adarkar-valkyrie.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'adept-watershaper.json',
    file: scenarioFile(
      'adept-watershaper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/adept-watershaper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'admiral-beckett-brass.json',
    file: scenarioFile(
      'admiral-beckett-brass.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/admiral-beckett-brass.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'admiral-brass-unsinkable.json',
    file: scenarioFile(
      'admiral-brass-unsinkable.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/admiral-brass-unsinkable.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'admirals-order.json',
    file: scenarioFile(
      'admirals-order.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/admirals-order.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'adorned-pouncer.json',
    file: scenarioFile(
      'adorned-pouncer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/adorned-pouncer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'adventurous-impulse.json',
    file: scenarioFile(
      'adventurous-impulse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/adventurous-impulse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aegis-angel.json',
    file: scenarioFile(
      'aegis-angel.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aegis-angel.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'aegis-of-the-gods.json',
    file: scenarioFile(
      'aegis-of-the-gods.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aegis-of-the-gods.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aerial-surveyor.json',
    file: scenarioFile(
      'aerial-surveyor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aerial-surveyor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aether-membrane.json',
    file: scenarioFile(
      'aether-membrane.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aether-membrane.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aether-snap.json',
    file: scenarioFile(
      'aether-snap.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aether-snap.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'aether-spike.json',
    file: scenarioFile(
      'aether-spike.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aether-spike.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'aether-vial.json',
    file: scenarioFile(
      'aether-vial.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aether-vial.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'aetherflux-reservoir.json',
    file: scenarioFile(
      'aetherflux-reservoir.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aetherflux-reservoir.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aetherize.json',
    file: scenarioFile(
      'aetherize.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aetherize.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'aeve-progenitor-ooze.json',
    file: scenarioFile(
      'aeve-progenitor-ooze.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aeve-progenitor-ooze.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'agadeems-awakening.json',
    file: scenarioFile(
      'agadeems-awakening.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/agadeems-awakening.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'agate-instigator.json',
    file: scenarioFile(
      'agate-instigator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/agate-instigator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'agent-of-erebos.json',
    file: scenarioFile(
      'agent-of-erebos.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/agent-of-erebos.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aggressive-biomancy.json',
    file: scenarioFile(
      'aggressive-biomancy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aggressive-biomancy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aggressive-mining.json',
    file: scenarioFile(
      'aggressive-mining.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aggressive-mining.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'agility-bobblehead.json',
    file: scenarioFile(
      'agility-bobblehead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/agility-bobblehead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'agrus-kos-spirit-of-justice.json',
    file: scenarioFile(
      'agrus-kos-spirit-of-justice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/agrus-kos-spirit-of-justice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ainok-wayfarer.json',
    file: scenarioFile(
      'ainok-wayfarer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ainok-wayfarer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'airbending-lesson.json',
    file: scenarioFile(
      'airbending-lesson.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/airbending-lesson.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ajanis-pridemate.json',
    file: scenarioFile(
      'ajanis-pridemate.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ajanis-pridemate.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'akki-ronin.json',
    file: scenarioFile(
      'akki-ronin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/akki-ronin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'alania-divergent-storm.json',
    file: scenarioFile(
      'alania-divergent-storm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/alania-divergent-storm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'alanias-pathmaker.json',
    file: scenarioFile(
      'alanias-pathmaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/alanias-pathmaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'alchemists-vial.json',
    file: scenarioFile(
      'alchemists-vial.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/alchemists-vial.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'alesha-who-smiles-at-death.json',
    file: scenarioFile(
      'alesha-who-smiles-at-death.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/alesha-who-smiles-at-death.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'all-fates-scroll.json',
    file: scenarioFile(
      'all-fates-scroll.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/all-fates-scroll.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'all-of-history-all-at-once.json',
    file: scenarioFile(
      'all-of-history-all-at-once.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/all-of-history-all-at-once.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'all-out-assault.json',
    file: scenarioFile(
      'all-out-assault.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/all-out-assault.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'all-seeing-arbiter.json',
    file: scenarioFile(
      'all-seeing-arbiter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/all-seeing-arbiter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'all-will-be-one.json',
    file: scenarioFile(
      'all-will-be-one.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/all-will-be-one.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'alliance-of-arms.json',
    file: scenarioFile(
      'alliance-of-arms.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/alliance-of-arms.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'alms-collector.json',
    file: scenarioFile(
      'alms-collector.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/alms-collector.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'alpha-authority.json',
    file: scenarioFile(
      'alpha-authority.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/alpha-authority.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'altair-ibn-laahad.json',
    file: scenarioFile(
      'altair-ibn-laahad.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/altair-ibn-laahad.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'altar-of-bhaal-bone-offering.json',
    file: scenarioFile(
      'altar-of-bhaal-bone-offering.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/altar-of-bhaal-bone-offering.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'altar-of-dementia.json',
    file: scenarioFile(
      'altar-of-dementia.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/altar-of-dementia.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aluren.json',
    file: scenarioFile(
      'aluren.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aluren.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ambitious-dragonborn.json',
    file: scenarioFile(
      'ambitious-dragonborn.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ambitious-dragonborn.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aminatou-veil-piercer.json',
    file: scenarioFile(
      'aminatou-veil-piercer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aminatou-veil-piercer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aminatous-augury.json',
    file: scenarioFile(
      'aminatous-augury.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aminatous-augury.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'amped-raptor.json',
    file: scenarioFile(
      'amped-raptor.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/amped-raptor.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'amulet-of-vigor.json',
    file: scenarioFile(
      'amulet-of-vigor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/amulet-of-vigor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'amy-rose.json',
    file: scenarioFile(
      'amy-rose.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/amy-rose.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'amzu-swarms-hunger.json',
    file: scenarioFile(
      'amzu-swarms-hunger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/amzu-swarms-hunger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ancestral-blade.json',
    file: scenarioFile(
      'ancestral-blade.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ancestral-blade.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'anchor-to-reality.json',
    file: scenarioFile(
      'anchor-to-reality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/anchor-to-reality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ancient-brass-dragon.json',
    file: scenarioFile(
      'ancient-brass-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ancient-brass-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ancient-copper-dragon.json',
    file: scenarioFile(
      'ancient-copper-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ancient-copper-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ancient-excavation.json',
    file: scenarioFile(
      'ancient-excavation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ancient-excavation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ancient-gold-dragon.json',
    file: scenarioFile(
      'ancient-gold-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ancient-gold-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ancient-imperiosaur.json',
    file: scenarioFile(
      'ancient-imperiosaur.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ancient-imperiosaur.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ancient-silver-dragon.json',
    file: scenarioFile(
      'ancient-silver-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ancient-silver-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ancient-stone-idol.json',
    file: scenarioFile(
      'ancient-stone-idol.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ancient-stone-idol.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'anduril-flame-of-the-west.json',
    file: scenarioFile(
      'anduril-flame-of-the-west.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/anduril-flame-of-the-west.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'angel-of-finality.json',
    file: scenarioFile(
      'angel-of-finality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/angel-of-finality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'angel-of-sanctions.json',
    file: scenarioFile(
      'angel-of-sanctions.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/angel-of-sanctions.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'angel-of-suffering.json',
    file: scenarioFile(
      'angel-of-suffering.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/angel-of-suffering.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'anger-of-the-gods.json',
    file: scenarioFile(
      'anger-of-the-gods.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/anger-of-the-gods.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'anger.json',
    file: scenarioFile(
      'anger.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/anger.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'anikthea-hand-of-erebos.json',
    file: scenarioFile(
      'anikthea-hand-of-erebos.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/anikthea-hand-of-erebos.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'animal-friend.json',
    file: scenarioFile(
      'animal-friend.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/animal-friend.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'anje-falkenrath.json',
    file: scenarioFile(
      'anje-falkenrath.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/anje-falkenrath.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ankh-of-mishra.json',
    file: scenarioFile(
      'ankh-of-mishra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ankh-of-mishra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'anointer-priest.json',
    file: scenarioFile(
      'anointer-priest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/anointer-priest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'another-chance.json',
    file: scenarioFile(
      'another-chance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/another-chance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'another-round.json',
    file: scenarioFile(
      'another-round.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/another-round.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ant-man.json',
    file: scenarioFile(
      'ant-man.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ant-man.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'anzrags-rampage.json',
    file: scenarioFile(
      'anzrags-rampage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/anzrags-rampage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'apple-of-eden-isu-relic.json',
    file: scenarioFile(
      'apple-of-eden-isu-relic.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/apple-of-eden-isu-relic.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'approach-of-the-second-sun.json',
    file: scenarioFile(
      'approach-of-the-second-sun.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/approach-of-the-second-sun.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arabella-abandoned-doll.json',
    file: scenarioFile(
      'arabella-abandoned-doll.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/arabella-abandoned-doll.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arbiter-of-the-ideal.json',
    file: scenarioFile(
      'arbiter-of-the-ideal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/arbiter-of-the-ideal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arbor-elf.json',
    file: scenarioFile(
      'arbor-elf.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arbor-elf.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'arcade-gannon.json',
    file: scenarioFile(
      'arcade-gannon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arcade-gannon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'arcane-bombardment.json',
    file: scenarioFile(
      'arcane-bombardment.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/arcane-bombardment.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arcane-epiphany.json',
    file: scenarioFile(
      'arcane-epiphany.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/arcane-epiphany.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arcane-laboratory.json',
    file: scenarioFile(
      'arcane-laboratory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/arcane-laboratory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arcbound-worker.json',
    file: scenarioFile(
      'arcbound-worker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/arcbound-worker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'archetype-of-imagination.json',
    file: scenarioFile(
      'archetype-of-imagination.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/archetype-of-imagination.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'archivist-of-oghma.json',
    file: scenarioFile(
      'archivist-of-oghma.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/archivist-of-oghma.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'archon-of-the-wild-rose.json',
    file: scenarioFile(
      'archon-of-the-wild-rose.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/archon-of-the-wild-rose.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arcum-dagsson.json',
    file: scenarioFile(
      'arcum-dagsson.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arcum-dagsson.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ardyn-the-usurper.json',
    file: scenarioFile(
      'ardyn-the-usurper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ardyn-the-usurper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arena-of-glory.json',
    file: scenarioFile(
      'arena-of-glory.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arena-of-glory.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'arena.json',
    file: scenarioFile(
      'arena.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arena.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'argentum-masticore.json',
    file: scenarioFile(
      'argentum-masticore.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/argentum-masticore.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arid-archway.json',
    file: scenarioFile(
      'arid-archway.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arid-archway.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'armed-and-armored.json',
    file: scenarioFile(
      'armed-and-armored.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/armed-and-armored.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'armory-automaton.json',
    file: scenarioFile(
      'armory-automaton.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/armory-automaton.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arni-metalbrow.json',
    file: scenarioFile(
      'arni-metalbrow.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arni-metalbrow.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'arrest.json',
    file: scenarioFile(
      'arrest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arrest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'arthur-marigold-knight.json',
    file: scenarioFile(
      'arthur-marigold-knight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/arthur-marigold-knight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'arwen-undomiel.json',
    file: scenarioFile(
      'arwen-undomiel.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arwen-undomiel.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'arwens-gift.json',
    file: scenarioFile(
      'arwens-gift.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/arwens-gift.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'aryel-knight-of-windgrace.json',
    file: scenarioFile(
      'aryel-knight-of-windgrace.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aryel-knight-of-windgrace.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'as-foretold.json',
    file: scenarioFile(
      'as-foretold.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/as-foretold.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ascendant-evincar.json',
    file: scenarioFile(
      'ascendant-evincar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ascendant-evincar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ashes-of-the-abhorrent.json',
    file: scenarioFile(
      'ashes-of-the-abhorrent.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ashes-of-the-abhorrent.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aspiring-champion.json',
    file: scenarioFile(
      'aspiring-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aspiring-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'assemble-the-players.json',
    file: scenarioFile(
      'assemble-the-players.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/assemble-the-players.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'assert-authority.json',
    file: scenarioFile(
      'assert-authority.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/assert-authority.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'astarions-thirst.json',
    file: scenarioFile(
      'astarions-thirst.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/astarions-thirst.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'astral-cornucopia.json',
    file: scenarioFile(
      'astral-cornucopia.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/astral-cornucopia.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'astral-dragon.json',
    file: scenarioFile(
      'astral-dragon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/astral-dragon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'atemsis-all-seeing.json',
    file: scenarioFile(
      'atemsis-all-seeing.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/atemsis-all-seeing.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'atraxa-grand-unifier.json',
    file: scenarioFile(
      'atraxa-grand-unifier.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/atraxa-grand-unifier.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'attempted-murder.json',
    file: scenarioFile(
      'attempted-murder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/attempted-murder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'audacious-reshapers.json',
    file: scenarioFile(
      'audacious-reshapers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/audacious-reshapers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'augusta-order-returned.json',
    file: scenarioFile(
      'augusta-order-returned.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/augusta-order-returned.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aurelia-the-warleader.json',
    file: scenarioFile(
      'aurelia-the-warleader.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aurelia-the-warleader.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aurelias-fury.json',
    file: scenarioFile(
      'aurelias-fury.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aurelias-fury.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'auron-venerated-guardian.json',
    file: scenarioFile(
      'auron-venerated-guardian.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/auron-venerated-guardian.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aurora-awakener.json',
    file: scenarioFile(
      'aurora-awakener.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aurora-awakener.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'autumns-veil.json',
    file: scenarioFile(
      'autumns-veil.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/autumns-veil.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'avatar-roku-firebender.json',
    file: scenarioFile(
      'avatar-roku-firebender.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/avatar-roku-firebender.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aven-courier.json',
    file: scenarioFile(
      'aven-courier.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/aven-courier.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'aven-mindcensor.json',
    file: scenarioFile(
      'aven-mindcensor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aven-mindcensor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'aven-wind-guide.json',
    file: scenarioFile(
      'aven-wind-guide.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aven-wind-guide.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'avengers-assemble.json',
    file: scenarioFile(
      'avengers-assemble.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/avengers-assemble.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'awaken-the-erstwhile.json',
    file: scenarioFile(
      'awaken-the-erstwhile.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/awaken-the-erstwhile.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'awakening-of-vitu-ghazi.json',
    file: scenarioFile(
      'awakening-of-vitu-ghazi.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/awakening-of-vitu-ghazi.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'axebane-ferox.json',
    file: scenarioFile(
      'axebane-ferox.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/axebane-ferox.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'axgard-armory.json',
    file: scenarioFile(
      'axgard-armory.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/axgard-armory.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'aya-of-alexandria.json',
    file: scenarioFile(
      'aya-of-alexandria.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/aya-of-alexandria.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'azog-morias-ruin.json',
    file: scenarioFile(
      'azog-morias-ruin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/azog-morias-ruin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'azra-oddsmaker.json',
    file: scenarioFile(
      'azra-oddsmaker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/azra-oddsmaker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'baba-lysaga-night-witch.json',
    file: scenarioFile(
      'baba-lysaga-night-witch.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/baba-lysaga-night-witch.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'back-for-more.json',
    file: scenarioFile(
      'back-for-more.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/back-for-more.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'back-to-basics.json',
    file: scenarioFile(
      'back-to-basics.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/back-to-basics.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'baleful-mastery.json',
    file: scenarioFile(
      'baleful-mastery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/baleful-mastery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ballot-broker.json',
    file: scenarioFile(
      'ballot-broker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ballot-broker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'balthor-the-defiled.json',
    file: scenarioFile(
      'balthor-the-defiled.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/balthor-the-defiled.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'band-together.json',
    file: scenarioFile(
      'band-together.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/band-together.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bane-of-bala-ged.json',
    file: scenarioFile(
      'bane-of-bala-ged.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bane-of-bala-ged.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bane-of-the-living.json',
    file: scenarioFile(
      'bane-of-the-living.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bane-of-the-living.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'baneful-omen.json',
    file: scenarioFile(
      'baneful-omen.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/baneful-omen.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'banes-contingency.json',
    file: scenarioFile(
      'banes-contingency.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/banes-contingency.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'banisher-priest.json',
    file: scenarioFile(
      'banisher-priest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/banisher-priest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'banishing-slash.json',
    file: scenarioFile(
      'banishing-slash.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/banishing-slash.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'banner-of-kinship.json',
    file: scenarioFile(
      'banner-of-kinship.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/banner-of-kinship.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bar-the-gate.json',
    file: scenarioFile(
      'bar-the-gate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bar-the-gate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'baral-and-kari-zev.json',
    file: scenarioFile(
      'baral-and-kari-zev.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/baral-and-kari-zev.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'baral-chief-of-compliance.json',
    file: scenarioFile(
      'baral-chief-of-compliance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/baral-chief-of-compliance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'basalt-ravager.json',
    file: scenarioFile(
      'basalt-ravager.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/basalt-ravager.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'battle-screech.json',
    file: scenarioFile(
      'battle-screech.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/battle-screech.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'battlefield-improvisation.json',
    file: scenarioFile(
      'battlefield-improvisation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/battlefield-improvisation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'batwing-brume.json',
    file: scenarioFile(
      'batwing-brume.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/batwing-brume.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'beacon-of-immortality.json',
    file: scenarioFile(
      'beacon-of-immortality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/beacon-of-immortality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bearded-axe.json',
    file: scenarioFile(
      'bearded-axe.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bearded-axe.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'beatrix-loyal-general.json',
    file: scenarioFile(
      'beatrix-loyal-general.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/beatrix-loyal-general.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'become-anonymous.json',
    file: scenarioFile(
      'become-anonymous.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/become-anonymous.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'beguiler-of-wills.json',
    file: scenarioFile(
      'beguiler-of-wills.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/beguiler-of-wills.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'behind-the-scenes.json',
    file: scenarioFile(
      'behind-the-scenes.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/behind-the-scenes.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'behold-the-sinister-six.json',
    file: scenarioFile(
      'behold-the-sinister-six.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/behold-the-sinister-six.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bello-bard-of-the-brambles.json',
    file: scenarioFile(
      'bello-bard-of-the-brambles.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bello-bard-of-the-brambles.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'beloved-princess.json',
    file: scenarioFile(
      'beloved-princess.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/beloved-princess.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'benevolent-bodyguard.json',
    file: scenarioFile(
      'benevolent-bodyguard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/benevolent-bodyguard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bennie-bracks-zoologist.json',
    file: scenarioFile(
      'bennie-bracks-zoologist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bennie-bracks-zoologist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'betor-kin-to-all.json',
    file: scenarioFile(
      'betor-kin-to-all.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/betor-kin-to-all.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'beza-the-bounding-spring.json',
    file: scenarioFile(
      'beza-the-bounding-spring.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/beza-the-bounding-spring.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bilbo-fellow-conspirator.json',
    file: scenarioFile(
      'bilbo-fellow-conspirator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bilbo-fellow-conspirator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'biogenic-upgrade.json',
    file: scenarioFile(
      'biogenic-upgrade.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/biogenic-upgrade.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'biorhythm.json',
    file: scenarioFile(
      'biorhythm.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/biorhythm.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bioshift.json',
    file: scenarioFile(
      'bioshift.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bioshift.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'biovisionary.json',
    file: scenarioFile(
      'biovisionary.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/biovisionary.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'birthing-pod.json',
    file: scenarioFile(
      'birthing-pod.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/birthing-pod.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'birthing-ritual.json',
    file: scenarioFile(
      'birthing-ritual.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/birthing-ritual.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bitterheart-witch.json',
    file: scenarioFile(
      'bitterheart-witch.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bitterheart-witch.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'black-cat-cunning-thief.json',
    file: scenarioFile(
      'black-cat-cunning-thief.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/black-cat-cunning-thief.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'black-market-tycoon.json',
    file: scenarioFile(
      'black-market-tycoon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/black-market-tycoon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'black-panther-wakandan-king.json',
    file: scenarioFile(
      'black-panther-wakandan-king.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/black-panther-wakandan-king.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bladegriff-prototype.json',
    file: scenarioFile(
      'bladegriff-prototype.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bladegriff-prototype.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'blatant-thievery.json',
    file: scenarioFile(
      'blatant-thievery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/blatant-thievery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'blaze.json',
    file: scenarioFile(
      'blaze.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/blaze.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'blazing-archon.json',
    file: scenarioFile(
      'blazing-archon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/blazing-archon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bleed-dry.json',
    file: scenarioFile(
      'bleed-dry.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bleed-dry.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'blessed-sanctuary.json',
    file: scenarioFile(
      'blessed-sanctuary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/blessed-sanctuary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'blessing-of-frost.json',
    file: scenarioFile(
      'blessing-of-frost.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/blessing-of-frost.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'blightbeetle.json',
    file: scenarioFile(
      'blightbeetle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/blightbeetle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'blightsteel-colossus.json',
    file: scenarioFile(
      'blightsteel-colossus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/blightsteel-colossus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'blightwing-bandit.json',
    file: scenarioFile(
      'blightwing-bandit.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/blightwing-bandit.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'blinkmoth-urn.json',
    file: scenarioFile(
      'blinkmoth-urn.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/blinkmoth-urn.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'blitzball.json',
    file: scenarioFile(
      'blitzball.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/blitzball.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bloatfly-swarm.json',
    file: scenarioFile(
      'bloatfly-swarm.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bloatfly-swarm.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'blood-celebrant.json',
    file: scenarioFile(
      'blood-celebrant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/blood-celebrant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'blood-curdle.json',
    file: scenarioFile(
      'blood-curdle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/blood-curdle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'blood-seeker.json',
    file: scenarioFile(
      'blood-seeker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/blood-seeker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bloodletter-of-aclazotz.json',
    file: scenarioFile(
      'bloodletter-of-aclazotz.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bloodletter-of-aclazotz.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bloodsoaked-champion.json',
    file: scenarioFile(
      'bloodsoaked-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bloodsoaked-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'blowfly-infestation.json',
    file: scenarioFile(
      'blowfly-infestation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/blowfly-infestation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'body-double.json',
    file: scenarioFile(
      'body-double.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/body-double.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'boggart-trawler.json',
    file: scenarioFile(
      'boggart-trawler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/boggart-trawler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'boiling-earth.json',
    file: scenarioFile(
      'boiling-earth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/boiling-earth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'boldwyr-heavyweights.json',
    file: scenarioFile(
      'boldwyr-heavyweights.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/boldwyr-heavyweights.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bonders-enclave.json',
    file: scenarioFile(
      'bonders-enclave.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bonders-enclave.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bonders-ornament.json',
    file: scenarioFile(
      'bonders-ornament.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bonders-ornament.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bone-shards.json',
    file: scenarioFile(
      'bone-shards.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bone-shards.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bonecache-overseer.json',
    file: scenarioFile(
      'bonecache-overseer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bonecache-overseer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bonehoard-dracosaur.json',
    file: scenarioFile(
      'bonehoard-dracosaur.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bonehoard-dracosaur.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bontus-last-reckoning.json',
    file: scenarioFile(
      'bontus-last-reckoning.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bontus-last-reckoning.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bontus-monument.json',
    file: scenarioFile(
      'bontus-monument.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bontus-monument.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'boomerang-basics.json',
    file: scenarioFile(
      'boomerang-basics.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/boomerang-basics.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'boon-bringer-valkyrie.json',
    file: scenarioFile(
      'boon-bringer-valkyrie.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/boon-bringer-valkyrie.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'boreas-charger.json',
    file: scenarioFile(
      'boreas-charger.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/boreas-charger.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'boseiju-who-shelters-all.json',
    file: scenarioFile(
      'boseiju-who-shelters-all.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/boseiju-who-shelters-all.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'botanical-brawler.json',
    file: scenarioFile(
      'botanical-brawler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/botanical-brawler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bounty-board.json',
    file: scenarioFile(
      'bounty-board.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bounty-board.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bounty-of-skemfar.json',
    file: scenarioFile(
      'bounty-of-skemfar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bounty-of-skemfar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bounty-of-the-luxa.json',
    file: scenarioFile(
      'bounty-of-the-luxa.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bounty-of-the-luxa.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bragos-representative.json',
    file: scenarioFile(
      'bragos-representative.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bragos-representative.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'braids-arisen-nightmare.json',
    file: scenarioFile(
      'braids-arisen-nightmare.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/braids-arisen-nightmare.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'braids-cabal-minion.json',
    file: scenarioFile(
      'braids-cabal-minion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/braids-cabal-minion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bramble-sovereign.json',
    file: scenarioFile(
      'bramble-sovereign.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bramble-sovereign.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'brass-infiniscope.json',
    file: scenarioFile(
      'brass-infiniscope.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/brass-infiniscope.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'brass-squire.json',
    file: scenarioFile(
      'brass-squire.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/brass-squire.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'brave-the-elements.json',
    file: scenarioFile(
      'brave-the-elements.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/brave-the-elements.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'brave-the-sands.json',
    file: scenarioFile(
      'brave-the-sands.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/brave-the-sands.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'brazen-borrower-petty-theft.json',
    file: scenarioFile(
      'brazen-borrower-petty-theft.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/brazen-borrower-petty-theft.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'brazen-dwarf.json',
    file: scenarioFile(
      'brazen-dwarf.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/brazen-dwarf.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'breaching-dragonstorm.json',
    file: scenarioFile(
      'breaching-dragonstorm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/breaching-dragonstorm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'break-through-the-line.json',
    file: scenarioFile(
      'break-through-the-line.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/break-through-the-line.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'breaking-of-the-fellowship.json',
    file: scenarioFile(
      'breaking-of-the-fellowship.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/breaking-of-the-fellowship.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'breakthrough.json',
    file: scenarioFile(
      'breakthrough.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/breakthrough.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'breath-of-fury.json',
    file: scenarioFile(
      'breath-of-fury.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/breath-of-fury.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'breeches-the-blastmaker.json',
    file: scenarioFile(
      'breeches-the-blastmaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/breeches-the-blastmaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bribery.json',
    file: scenarioFile(
      'bribery.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bribery.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'brightmare.json',
    file: scenarioFile(
      'brightmare.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/brightmare.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'brilliant-ultimatum.json',
    file: scenarioFile(
      'brilliant-ultimatum.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/brilliant-ultimatum.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bring-the-ending.json',
    file: scenarioFile(
      'bring-the-ending.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bring-the-ending.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bring-to-light.json',
    file: scenarioFile(
      'bring-to-light.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bring-to-light.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bringer-of-the-last-gift.json',
    file: scenarioFile(
      'bringer-of-the-last-gift.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bringer-of-the-last-gift.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'brokers-ascendancy.json',
    file: scenarioFile(
      'brokers-ascendancy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/brokers-ascendancy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'brought-back.json',
    file: scenarioFile(
      'brought-back.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/brought-back.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'browbeat.json',
    file: scenarioFile(
      'browbeat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/browbeat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'brudiclad-telchor-engineer.json',
    file: scenarioFile(
      'brudiclad-telchor-engineer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/brudiclad-telchor-engineer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'brush-off.json',
    file: scenarioFile(
      'brush-off.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/brush-off.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'bruvac-the-grandiloquent.json',
    file: scenarioFile(
      'bruvac-the-grandiloquent.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bruvac-the-grandiloquent.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bucknards-everfull-purse.json',
    file: scenarioFile(
      'bucknards-everfull-purse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/bucknards-everfull-purse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'burglar-rat.json',
    file: scenarioFile(
      'burglar-rat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/burglar-rat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'burn-from-within.json',
    file: scenarioFile(
      'burn-from-within.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/burn-from-within.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'burning-rune-demon.json',
    file: scenarioFile(
      'burning-rune-demon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/burning-rune-demon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'by-force.json',
    file: scenarioFile(
      'by-force.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/by-force.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'by-invitation-only.json',
    file: scenarioFile(
      'by-invitation-only.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/by-invitation-only.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'bygone-marvels.json',
    file: scenarioFile(
      'bygone-marvels.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/bygone-marvels.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cache-grab.json',
    file: scenarioFile(
      'cache-grab.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cache-grab.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cactus-preserve.json',
    file: scenarioFile(
      'cactus-preserve.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cactus-preserve.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'caduceus-staff-of-hermes.json',
    file: scenarioFile(
      'caduceus-staff-of-hermes.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/caduceus-staff-of-hermes.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cairn-wanderer.json',
    file: scenarioFile(
      'cairn-wanderer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cairn-wanderer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cait-sith-fortune-teller.json',
    file: scenarioFile(
      'cait-sith-fortune-teller.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cait-sith-fortune-teller.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'calix-guided-by-fate.json',
    file: scenarioFile(
      'calix-guided-by-fate.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/calix-guided-by-fate.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'call-for-aid.json',
    file: scenarioFile(
      'call-for-aid.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/call-for-aid.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'call-of-the-death-dweller.json',
    file: scenarioFile(
      'call-of-the-death-dweller.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/call-of-the-death-dweller.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'call-the-spirit-dragons.json',
    file: scenarioFile(
      'call-the-spirit-dragons.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/call-the-spirit-dragons.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'call-to-the-kindred.json',
    file: scenarioFile(
      'call-to-the-kindred.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/call-to-the-kindred.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'caller-of-the-claw.json',
    file: scenarioFile(
      'caller-of-the-claw.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/caller-of-the-claw.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'campfire.json',
    file: scenarioFile(
      'campfire.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/campfire.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'candlekeep-inspiration.json',
    file: scenarioFile(
      'candlekeep-inspiration.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/candlekeep-inspiration.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'canopy-gargantuan.json',
    file: scenarioFile(
      'canopy-gargantuan.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/canopy-gargantuan.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'caparocti-sunborn.json',
    file: scenarioFile(
      'caparocti-sunborn.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/caparocti-sunborn.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'capital-punishment.json',
    file: scenarioFile(
      'capital-punishment.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/capital-punishment.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'captain-america-living-legend.json',
    file: scenarioFile(
      'captain-america-living-legend.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/captain-america-living-legend.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'captain-lannery-storm.json',
    file: scenarioFile(
      'captain-lannery-storm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/captain-lannery-storm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'captain-marvel-apex-avenger.json',
    file: scenarioFile(
      'captain-marvel-apex-avenger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/captain-marvel-apex-avenger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'carmen-cruel-skymarcher.json',
    file: scenarioFile(
      'carmen-cruel-skymarcher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/carmen-cruel-skymarcher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'carpet-of-flowers.json',
    file: scenarioFile(
      'carpet-of-flowers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/carpet-of-flowers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'carrion-grub.json',
    file: scenarioFile(
      'carrion-grub.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/carrion-grub.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cartographers-hawk.json',
    file: scenarioFile(
      'cartographers-hawk.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cartographers-hawk.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cat-collector.json',
    file: scenarioFile(
      'cat-collector.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cat-collector.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cataclysm.json',
    file: scenarioFile(
      'cataclysm.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cataclysm.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cataclysmic-prospecting.json',
    file: scenarioFile(
      'cataclysmic-prospecting.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cataclysmic-prospecting.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cauldron-familiar.json',
    file: scenarioFile(
      'cauldron-familiar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cauldron-familiar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cavalier-of-night.json',
    file: scenarioFile(
      'cavalier-of-night.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cavalier-of-night.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'celebrate-the-harvest.json',
    file: scenarioFile(
      'celebrate-the-harvest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/celebrate-the-harvest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'celestial-mantle.json',
    file: scenarioFile(
      'celestial-mantle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/celestial-mantle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cenote-scout.json',
    file: scenarioFile(
      'cenote-scout.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cenote-scout.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cephalid-constable.json',
    file: scenarioFile(
      'cephalid-constable.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cephalid-constable.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cerebral-vortex.json',
    file: scenarioFile(
      'cerebral-vortex.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cerebral-vortex.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ceremonial-knife.json',
    file: scenarioFile(
      'ceremonial-knife.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ceremonial-knife.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cerulean-wisps.json',
    file: scenarioFile(
      'cerulean-wisps.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cerulean-wisps.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chain-of-vapor.json',
    file: scenarioFile(
      'chain-of-vapor.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chain-of-vapor.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chains-of-mephistopheles.json',
    file: scenarioFile(
      'chains-of-mephistopheles.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/chains-of-mephistopheles.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'chalice-of-the-void.json',
    file: scenarioFile(
      'chalice-of-the-void.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/chalice-of-the-void.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'challenger-troll.json',
    file: scenarioFile(
      'challenger-troll.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/challenger-troll.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'champion-of-the-flame.json',
    file: scenarioFile(
      'champion-of-the-flame.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/champion-of-the-flame.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'champions-helm.json',
    file: scenarioFile(
      'champions-helm.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/champions-helm.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chance-for-glory.json',
    file: scenarioFile(
      'chance-for-glory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/chance-for-glory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'chandras-ignition.json',
    file: scenarioFile(
      'chandras-ignition.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/chandras-ignition.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'chandras-spitfire.json',
    file: scenarioFile(
      'chandras-spitfire.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/chandras-spitfire.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'change-of-fortune.json',
    file: scenarioFile(
      'change-of-fortune.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/change-of-fortune.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'change-of-plans.json',
    file: scenarioFile(
      'change-of-plans.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/change-of-plans.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'chant-of-vitu-ghazi.json',
    file: scenarioFile(
      'chant-of-vitu-ghazi.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/chant-of-vitu-ghazi.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'chaos-defiler.json',
    file: scenarioFile(
      'chaos-defiler.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chaos-defiler.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chaos-mutation.json',
    file: scenarioFile(
      'chaos-mutation.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chaos-mutation.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chaos-wand.json',
    file: scenarioFile(
      'chaos-wand.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chaos-wand.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chaotic-transformation.json',
    file: scenarioFile(
      'chaotic-transformation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/chaotic-transformation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'charismatic-conqueror.json',
    file: scenarioFile(
      'charismatic-conqueror.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/charismatic-conqueror.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'charmbreaker-devils.json',
    file: scenarioFile(
      'charmbreaker-devils.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/charmbreaker-devils.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'chart-a-course.json',
    file: scenarioFile(
      'chart-a-course.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chart-a-course.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chasm-skulker.json',
    file: scenarioFile(
      'chasm-skulker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chasm-skulker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cheering-crowd.json',
    file: scenarioFile(
      'cheering-crowd.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cheering-crowd.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chefs-kiss.json',
    file: scenarioFile(
      'chefs-kiss.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chefs-kiss.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chief-engineer.json',
    file: scenarioFile(
      'chief-engineer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chief-engineer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'children-of-korlis.json',
    file: scenarioFile(
      'children-of-korlis.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/children-of-korlis.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'chiss-goria-forge-tyrant.json',
    file: scenarioFile(
      'chiss-goria-forge-tyrant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/chiss-goria-forge-tyrant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'choice-of-damnations.json',
    file: scenarioFile(
      'choice-of-damnations.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/choice-of-damnations.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'choked-estuary.json',
    file: scenarioFile(
      'choked-estuary.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/choked-estuary.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'chrome-mox.json',
    file: scenarioFile(
      'chrome-mox.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/chrome-mox.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'circuits-act.json',
    file: scenarioFile(
      'circuits-act.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/circuits-act.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cirdan-the-shipwright.json',
    file: scenarioFile(
      'cirdan-the-shipwright.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cirdan-the-shipwright.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'citadel-of-pain.json',
    file: scenarioFile(
      'citadel-of-pain.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/citadel-of-pain.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'city-of-traitors.json',
    file: scenarioFile(
      'city-of-traitors.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/city-of-traitors.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cityscape-leveler.json',
    file: scenarioFile(
      'cityscape-leveler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cityscape-leveler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'clarion-conqueror.json',
    file: scenarioFile(
      'clarion-conqueror.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/clarion-conqueror.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'clear-the-mind.json',
    file: scenarioFile(
      'clear-the-mind.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/clear-the-mind.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cleaver-skaab.json',
    file: scenarioFile(
      'cleaver-skaab.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cleaver-skaab.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cling-to-dust.json',
    file: scenarioFile(
      'cling-to-dust.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cling-to-dust.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cloakwood-hermit.json',
    file: scenarioFile(
      'cloakwood-hermit.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cloakwood-hermit.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'clone-legion.json',
    file: scenarioFile(
      'clone-legion.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/clone-legion.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cloudfin-raptor.json',
    file: scenarioFile(
      'cloudfin-raptor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cloudfin-raptor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cloudshift.json',
    file: scenarioFile(
      'cloudshift.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cloudshift.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cloudstone-curio.json',
    file: scenarioFile(
      'cloudstone-curio.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cloudstone-curio.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'clown-car.json',
    file: scenarioFile(
      'clown-car.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/clown-car.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'clowning-around.json',
    file: scenarioFile(
      'clowning-around.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/clowning-around.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'coalition-relic.json',
    file: scenarioFile(
      'coalition-relic.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/coalition-relic.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'coalition-victory.json',
    file: scenarioFile(
      'coalition-victory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/coalition-victory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'coalstoke-gearhulk.json',
    file: scenarioFile(
      'coalstoke-gearhulk.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/coalstoke-gearhulk.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'coat-of-arms.json',
    file: scenarioFile(
      'coat-of-arms.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/coat-of-arms.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'coiling-oracle.json',
    file: scenarioFile(
      'coiling-oracle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/coiling-oracle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'coin-of-mastery.json',
    file: scenarioFile(
      'coin-of-mastery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/coin-of-mastery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cold-eyed-selkie.json',
    file: scenarioFile(
      'cold-eyed-selkie.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cold-eyed-selkie.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'collected-company.json',
    file: scenarioFile(
      'collected-company.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/collected-company.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'collective-inferno.json',
    file: scenarioFile(
      'collective-inferno.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/collective-inferno.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'collector-ouphe.json',
    file: scenarioFile(
      'collector-ouphe.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/collector-ouphe.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'combustion-man.json',
    file: scenarioFile(
      'combustion-man.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/combustion-man.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'come-back-wrong.json',
    file: scenarioFile(
      'come-back-wrong.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/come-back-wrong.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'command-the-dreadhorde.json',
    file: scenarioFile(
      'command-the-dreadhorde.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/command-the-dreadhorde.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'commander-liara-portyr.json',
    file: scenarioFile(
      'commander-liara-portyr.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/commander-liara-portyr.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'commander-sofia-daguerre.json',
    file: scenarioFile(
      'commander-sofia-daguerre.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/commander-sofia-daguerre.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'commanders-insight.json',
    file: scenarioFile(
      'commanders-insight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/commanders-insight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'commanders-plate.json',
    file: scenarioFile(
      'commanders-plate.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/commanders-plate.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'commissar-severina-raine.json',
    file: scenarioFile(
      'commissar-severina-raine.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/commissar-severina-raine.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'compost.json',
    file: scenarioFile(
      'compost.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/compost.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'compulsive-research.json',
    file: scenarioFile(
      'compulsive-research.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/compulsive-research.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'concerted-effort.json',
    file: scenarioFile(
      'concerted-effort.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/concerted-effort.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'conduit-of-worlds.json',
    file: scenarioFile(
      'conduit-of-worlds.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/conduit-of-worlds.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'conformer-shuriken.json',
    file: scenarioFile(
      'conformer-shuriken.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/conformer-shuriken.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'confounding-conundrum.json',
    file: scenarioFile(
      'confounding-conundrum.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/confounding-conundrum.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'confusion-in-the-ranks.json',
    file: scenarioFile(
      'confusion-in-the-ranks.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/confusion-in-the-ranks.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'congregation-at-dawn.json',
    file: scenarioFile(
      'congregation-at-dawn.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/congregation-at-dawn.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'conjurers-mantle.json',
    file: scenarioFile(
      'conjurers-mantle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/conjurers-mantle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'conquerors-flail.json',
    file: scenarioFile(
      'conquerors-flail.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/conquerors-flail.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'conspiracy.json',
    file: scenarioFile(
      'conspiracy.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/conspiracy.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'consuming-tide.json',
    file: scenarioFile(
      'consuming-tide.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/consuming-tide.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'consuming-vapors.json',
    file: scenarioFile(
      'consuming-vapors.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/consuming-vapors.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'contagious-vorrac.json',
    file: scenarioFile(
      'contagious-vorrac.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/contagious-vorrac.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'containment-construct.json',
    file: scenarioFile(
      'containment-construct.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/containment-construct.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'containment-priest.json',
    file: scenarioFile(
      'containment-priest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/containment-priest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'contaminated-drink.json',
    file: scenarioFile(
      'contaminated-drink.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/contaminated-drink.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'contest-of-claws.json',
    file: scenarioFile(
      'contest-of-claws.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/contest-of-claws.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'control-magic.json',
    file: scenarioFile(
      'control-magic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/control-magic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cori-mountain-monastery.json',
    file: scenarioFile(
      'cori-mountain-monastery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cori-mountain-monastery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cornered-by-black-mages.json',
    file: scenarioFile(
      'cornered-by-black-mages.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cornered-by-black-mages.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'coronation-of-chaos.json',
    file: scenarioFile(
      'coronation-of-chaos.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/coronation-of-chaos.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'corrosive-mentor.json',
    file: scenarioFile(
      'corrosive-mentor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/corrosive-mentor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'coruscation-mage.json',
    file: scenarioFile(
      'coruscation-mage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/coruscation-mage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cosmic-rebirth.json',
    file: scenarioFile(
      'cosmic-rebirth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cosmic-rebirth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cosmos-elixir.json',
    file: scenarioFile(
      'cosmos-elixir.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cosmos-elixir.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'counterbalance.json',
    file: scenarioFile(
      'counterbalance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/counterbalance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'counterflux.json',
    file: scenarioFile(
      'counterflux.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/counterflux.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'courier-bat.json',
    file: scenarioFile(
      'courier-bat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/courier-bat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cover-of-darkness.json',
    file: scenarioFile(
      'cover-of-darkness.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cover-of-darkness.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'coveted-jewel.json',
    file: scenarioFile(
      'coveted-jewel.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/coveted-jewel.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'crackling-spellslinger.json',
    file: scenarioFile(
      'crackling-spellslinger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/crackling-spellslinger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cradle-of-vitality.json',
    file: scenarioFile(
      'cradle-of-vitality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cradle-of-vitality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'crafty-cutpurse.json',
    file: scenarioFile(
      'crafty-cutpurse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/crafty-cutpurse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'craig-boone-novac-guard.json',
    file: scenarioFile(
      'craig-boone-novac-guard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/craig-boone-novac-guard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'craterhoof-behemoth.json',
    file: scenarioFile(
      'craterhoof-behemoth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/craterhoof-behemoth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'crawling-barrens.json',
    file: scenarioFile(
      'crawling-barrens.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/crawling-barrens.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'crawling-infestation.json',
    file: scenarioFile(
      'crawling-infestation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/crawling-infestation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'crawling-sensation.json',
    file: scenarioFile(
      'crawling-sensation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/crawling-sensation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'crawlspace.json',
    file: scenarioFile(
      'crawlspace.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/crawlspace.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'creeping-bloodsucker.json',
    file: scenarioFile(
      'creeping-bloodsucker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/creeping-bloodsucker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'critical-hit.json',
    file: scenarioFile(
      'critical-hit.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/critical-hit.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'croaking-counterpart.json',
    file: scenarioFile(
      'croaking-counterpart.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/croaking-counterpart.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'crowded-crypt.json',
    file: scenarioFile(
      'crowded-crypt.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/crowded-crypt.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cruel-reality.json',
    file: scenarioFile(
      'cruel-reality.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cruel-reality.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cryogen-relic.json',
    file: scenarioFile(
      'cryogen-relic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cryogen-relic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'crypt-incursion.json',
    file: scenarioFile(
      'crypt-incursion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/crypt-incursion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'crypt-rats.json',
    file: scenarioFile(
      'crypt-rats.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/crypt-rats.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cryptic-gateway.json',
    file: scenarioFile(
      'cryptic-gateway.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cryptic-gateway.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'crystal-shard.json',
    file: scenarioFile(
      'crystal-shard.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/crystal-shard.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'crystalline-giant.json',
    file: scenarioFile(
      'crystalline-giant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/crystalline-giant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'culling-ritual.json',
    file: scenarioFile(
      'culling-ritual.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/culling-ritual.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cultist-of-the-absolute.json',
    file: scenarioFile(
      'cultist-of-the-absolute.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cultist-of-the-absolute.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cultivator-colossus.json',
    file: scenarioFile(
      'cultivator-colossus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cultivator-colossus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cultural-exchange.json',
    file: scenarioFile(
      'cultural-exchange.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cultural-exchange.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curator-of-mysteries.json',
    file: scenarioFile(
      'curator-of-mysteries.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curator-of-mysteries.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curator-of-suns-creation.json',
    file: scenarioFile(
      'curator-of-suns-creation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curator-of-suns-creation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curators-ward.json',
    file: scenarioFile(
      'curators-ward.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/curators-ward.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'curiosity.json',
    file: scenarioFile(
      'curiosity.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/curiosity.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-bloodletting.json',
    file: scenarioFile(
      'curse-of-bloodletting.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-bloodletting.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-deaths-hold.json',
    file: scenarioFile(
      'curse-of-deaths-hold.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-deaths-hold.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-exhaustion.json',
    file: scenarioFile(
      'curse-of-exhaustion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-exhaustion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-misfortunes.json',
    file: scenarioFile(
      'curse-of-misfortunes.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-misfortunes.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-shaken-faith.json',
    file: scenarioFile(
      'curse-of-shaken-faith.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-shaken-faith.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-stalked-prey.json',
    file: scenarioFile(
      'curse-of-stalked-prey.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-stalked-prey.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-the-pierced-heart.json',
    file: scenarioFile(
      'curse-of-the-pierced-heart.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-the-pierced-heart.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-verbosity.json',
    file: scenarioFile(
      'curse-of-verbosity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-verbosity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'curse-of-vitality.json',
    file: scenarioFile(
      'curse-of-vitality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/curse-of-vitality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cursecloth-wrappings.json',
    file: scenarioFile(
      'cursecloth-wrappings.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cursecloth-wrappings.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cursed-mirror.json',
    file: scenarioFile(
      'cursed-mirror.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cursed-mirror.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cursed-totem.json',
    file: scenarioFile(
      'cursed-totem.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cursed-totem.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'custody-battle.json',
    file: scenarioFile(
      'custody-battle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/custody-battle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cut-down.json',
    file: scenarioFile(
      'cut-down.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cut-down.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cyan-vengeful-samurai.json',
    file: scenarioFile(
      'cyan-vengeful-samurai.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cyan-vengeful-samurai.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cyberman-patrol.json',
    file: scenarioFile(
      'cyberman-patrol.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cyberman-patrol.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'cybership.json',
    file: scenarioFile(
      'cybership.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/cybership.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'cyclone-summoner.json',
    file: scenarioFile(
      'cyclone-summoner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/cyclone-summoner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dakra-mystic.json',
    file: scenarioFile(
      'dakra-mystic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dakra-mystic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dalkovan-encampment.json',
    file: scenarioFile(
      'dalkovan-encampment.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dalkovan-encampment.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'damning-verdict.json',
    file: scenarioFile(
      'damning-verdict.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/damning-verdict.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dance-of-the-manse.json',
    file: scenarioFile(
      'dance-of-the-manse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dance-of-the-manse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dance-with-calamity.json',
    file: scenarioFile(
      'dance-with-calamity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dance-with-calamity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'danitha-benalias-hope.json',
    file: scenarioFile(
      'danitha-benalias-hope.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/danitha-benalias-hope.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'darien-king-of-kjeldor.json',
    file: scenarioFile(
      'darien-king-of-kjeldor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/darien-king-of-kjeldor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'daring-piracy.json',
    file: scenarioFile(
      'daring-piracy.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/daring-piracy.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dark-apostle.json',
    file: scenarioFile(
      'dark-apostle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dark-apostle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dark-deal.json',
    file: scenarioFile(
      'dark-deal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dark-deal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dark-depths.json',
    file: scenarioFile(
      'dark-depths.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dark-depths.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dark-sphere.json',
    file: scenarioFile(
      'dark-sphere.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dark-sphere.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'darksteel-colossus.json',
    file: scenarioFile(
      'darksteel-colossus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/darksteel-colossus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'darksteel-reactor.json',
    file: scenarioFile(
      'darksteel-reactor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/darksteel-reactor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dash-hopes.json',
    file: scenarioFile(
      'dash-hopes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dash-hopes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dauthi-embrace.json',
    file: scenarioFile(
      'dauthi-embrace.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dauthi-embrace.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dawnbreak-reclaimer.json',
    file: scenarioFile(
      'dawnbreak-reclaimer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dawnbreak-reclaimer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'daybreak-coronet.json',
    file: scenarioFile(
      'daybreak-coronet.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/daybreak-coronet.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'daydream.json',
    file: scenarioFile(
      'daydream.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/daydream.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'days-undoing.json',
    file: scenarioFile(
      'days-undoing.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/days-undoing.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'daze.json',
    file: scenarioFile(
      'daze.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/daze.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dead-before-sunrise.json',
    file: scenarioFile(
      'dead-before-sunrise.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dead-before-sunrise.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dead-mans-chest.json',
    file: scenarioFile(
      'dead-mans-chest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dead-mans-chest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deadly-alliance.json',
    file: scenarioFile(
      'deadly-alliance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deadly-alliance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deathgorge-scavenger.json',
    file: scenarioFile(
      'deathgorge-scavenger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deathgorge-scavenger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deathrender.json',
    file: scenarioFile(
      'deathrender.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/deathrender.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'deaths-shadow.json',
    file: scenarioFile(
      'deaths-shadow.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/deaths-shadow.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'deceiver-of-form.json',
    file: scenarioFile(
      'deceiver-of-form.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deceiver-of-form.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'decode-transmissions.json',
    file: scenarioFile(
      'decode-transmissions.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/decode-transmissions.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'decorum-dissertation.json',
    file: scenarioFile(
      'decorum-dissertation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/decorum-dissertation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deep-cavern-bat.json',
    file: scenarioFile(
      'deep-cavern-bat.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deep-cavern-bat.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deep-gnome-terramancer.json',
    file: scenarioFile(
      'deep-gnome-terramancer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deep-gnome-terramancer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deepchannel-mentor.json',
    file: scenarioFile(
      'deepchannel-mentor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deepchannel-mentor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deepfathom-echo.json',
    file: scenarioFile(
      'deepfathom-echo.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deepfathom-echo.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deeproot-historian.json',
    file: scenarioFile(
      'deeproot-historian.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deeproot-historian.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'deepwood-denizen.json',
    file: scenarioFile(
      'deepwood-denizen.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deepwood-denizen.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'defiling-daemogoth.json',
    file: scenarioFile(
      'defiling-daemogoth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/defiling-daemogoth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'defy-death.json',
    file: scenarioFile(
      'defy-death.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/defy-death.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'delivery-moogle.json',
    file: scenarioFile(
      'delivery-moogle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/delivery-moogle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'demolition-field.json',
    file: scenarioFile(
      'demolition-field.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/demolition-field.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'demonic-junker.json',
    file: scenarioFile(
      'demonic-junker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/demonic-junker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'demonic-taskmaster.json',
    file: scenarioFile(
      'demonic-taskmaster.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/demonic-taskmaster.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'demonlord-belzenlok.json',
    file: scenarioFile(
      'demonlord-belzenlok.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/demonlord-belzenlok.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'denethor-ruling-steward.json',
    file: scenarioFile(
      'denethor-ruling-steward.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/denethor-ruling-steward.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'depopulate.json',
    file: scenarioFile(
      'depopulate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/depopulate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'deprive.json',
    file: scenarioFile(
      'deprive.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/deprive.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'deranged-hermit.json',
    file: scenarioFile(
      'deranged-hermit.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/deranged-hermit.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'descendants-fury.json',
    file: scenarioFile(
      'descendants-fury.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/descendants-fury.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'descendants-path.json',
    file: scenarioFile(
      'descendants-path.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/descendants-path.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'descent-of-the-dragons.json',
    file: scenarioFile(
      'descent-of-the-dragons.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/descent-of-the-dragons.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'desecration-demon.json',
    file: scenarioFile(
      'desecration-demon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/desecration-demon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'desert-were-worm.json',
    file: scenarioFile(
      'desert-were-worm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/desert-were-worm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'desertion.json',
    file: scenarioFile(
      'desertion.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/desertion.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'desolation-twin.json',
    file: scenarioFile(
      'desolation-twin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/desolation-twin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'desperate-gambit.json',
    file: scenarioFile(
      'desperate-gambit.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/desperate-gambit.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'desperate-measures.json',
    file: scenarioFile(
      'desperate-measures.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/desperate-measures.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'detection-tower.json',
    file: scenarioFile(
      'detection-tower.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/detection-tower.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'determined-iteration.json',
    file: scenarioFile(
      'determined-iteration.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/determined-iteration.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'devastation-tide.json',
    file: scenarioFile(
      'devastation-tide.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/devastation-tide.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'devoted-druid.json',
    file: scenarioFile(
      'devoted-druid.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/devoted-druid.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'diamond-city.json',
    file: scenarioFile(
      'diamond-city.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/diamond-city.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'diary-of-dreams.json',
    file: scenarioFile(
      'diary-of-dreams.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/diary-of-dreams.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'didnt-say-please.json',
    file: scenarioFile(
      'didnt-say-please.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/didnt-say-please.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'diffusion-sliver.json',
    file: scenarioFile(
      'diffusion-sliver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/diffusion-sliver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'diluvian-primordial.json',
    file: scenarioFile(
      'diluvian-primordial.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/diluvian-primordial.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dimension-x-pizzasaur.json',
    file: scenarioFile(
      'dimension-x-pizzasaur.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dimension-x-pizzasaur.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dimir-infiltrator.json',
    file: scenarioFile(
      'dimir-infiltrator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dimir-infiltrator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dinas-guidance.json',
    file: scenarioFile(
      'dinas-guidance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dinas-guidance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dire-fleet-daredevil.json',
    file: scenarioFile(
      'dire-fleet-daredevil.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dire-fleet-daredevil.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dire-fleet-ravager.json',
    file: scenarioFile(
      'dire-fleet-ravager.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dire-fleet-ravager.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dire-strain-rampage.json',
    file: scenarioFile(
      'dire-strain-rampage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dire-strain-rampage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dire-tactics.json',
    file: scenarioFile(
      'dire-tactics.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dire-tactics.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'disorder-in-the-court.json',
    file: scenarioFile(
      'disorder-in-the-court.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/disorder-in-the-court.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'disorienting-choice.json',
    file: scenarioFile(
      'disorienting-choice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/disorienting-choice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'displace.json',
    file: scenarioFile(
      'displace.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/displace.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'displaced-dinosaurs.json',
    file: scenarioFile(
      'displaced-dinosaurs.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/displaced-dinosaurs.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'displacer-beast.json',
    file: scenarioFile(
      'displacer-beast.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/displacer-beast.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dissipate.json',
    file: scenarioFile(
      'dissipate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dissipate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dissipation-field.json',
    file: scenarioFile(
      'dissipation-field.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dissipation-field.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'divine-visitation.json',
    file: scenarioFile(
      'divine-visitation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/divine-visitation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dizzy-spell.json',
    file: scenarioFile(
      'dizzy-spell.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dizzy-spell.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'doctor-doom-unrivaled.json',
    file: scenarioFile(
      'doctor-doom-unrivaled.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/doctor-doom-unrivaled.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dog-umbra.json',
    file: scenarioFile(
      'dog-umbra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dog-umbra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dollhouse-of-horrors.json',
    file: scenarioFile(
      'dollhouse-of-horrors.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dollhouse-of-horrors.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dolmen-gate.json',
    file: scenarioFile(
      'dolmen-gate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dolmen-gate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dominating-vampire.json',
    file: scenarioFile(
      'dominating-vampire.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dominating-vampire.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'domineering-will.json',
    file: scenarioFile(
      'domineering-will.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/domineering-will.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dominus-of-fealty.json',
    file: scenarioFile(
      'dominus-of-fealty.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dominus-of-fealty.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'domri-anarch-of-bolas.json',
    file: scenarioFile(
      'domri-anarch-of-bolas.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/domri-anarch-of-bolas.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'donal-herald-of-wings.json',
    file: scenarioFile(
      'donal-herald-of-wings.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/donal-herald-of-wings.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'donatellos-technique.json',
    file: scenarioFile(
      'donatellos-technique.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/donatellos-technique.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dont-make-a-sound.json',
    file: scenarioFile(
      'dont-make-a-sound.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dont-make-a-sound.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dont-move.json',
    file: scenarioFile(
      'dont-move.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dont-move.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'doom-blade.json',
    file: scenarioFile(
      'doom-blade.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/doom-blade.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'doom-reigns-supreme.json',
    file: scenarioFile(
      'doom-reigns-supreme.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/doom-reigns-supreme.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'doomsday-excruciator.json',
    file: scenarioFile(
      'doomsday-excruciator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/doomsday-excruciator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'doomsday.json',
    file: scenarioFile(
      'doomsday.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/doomsday.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'door-to-nothingness.json',
    file: scenarioFile(
      'door-to-nothingness.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/door-to-nothingness.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'doors-of-durin.json',
    file: scenarioFile(
      'doors-of-durin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/doors-of-durin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'doran-the-siege-tower.json',
    file: scenarioFile(
      'doran-the-siege-tower.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/doran-the-siege-tower.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dosan-the-falling-leaf.json',
    file: scenarioFile(
      'dosan-the-falling-leaf.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dosan-the-falling-leaf.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'double-down.json',
    file: scenarioFile(
      'double-down.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/double-down.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'double-major.json',
    file: scenarioFile(
      'double-major.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/double-major.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'double-vision.json',
    file: scenarioFile(
      'double-vision.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/double-vision.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'doubling-cube.json',
    file: scenarioFile(
      'doubling-cube.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/doubling-cube.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dovescape.json',
    file: scenarioFile(
      'dovescape.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dovescape.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dowsing-dagger.json',
    file: scenarioFile(
      'dowsing-dagger.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dowsing-dagger.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dracogenesis.json',
    file: scenarioFile(
      'dracogenesis.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dracogenesis.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'draconic-lore.json',
    file: scenarioFile(
      'draconic-lore.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/draconic-lore.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'drafna-founder-of-lat-nam.json',
    file: scenarioFile(
      'drafna-founder-of-lat-nam.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/drafna-founder-of-lat-nam.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragon-cultist.json',
    file: scenarioFile(
      'dragon-cultist.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dragon-cultist.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragon-egg.json',
    file: scenarioFile(
      'dragon-egg.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dragon-egg.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragon-turtle.json',
    file: scenarioFile(
      'dragon-turtle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dragon-turtle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragonborn-champion.json',
    file: scenarioFile(
      'dragonborn-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dragonborn-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragonhawk-fates-tempest.json',
    file: scenarioFile(
      'dragonhawk-fates-tempest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dragonhawk-fates-tempest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragonlord-atarka.json',
    file: scenarioFile(
      'dragonlord-atarka.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dragonlord-atarka.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragonlord-kolaghan.json',
    file: scenarioFile(
      'dragonlord-kolaghan.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dragonlord-kolaghan.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragonlord-silumgar.json',
    file: scenarioFile(
      'dragonlord-silumgar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dragonlord-silumgar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragons-rage-channeler.json',
    file: scenarioFile(
      'dragons-rage-channeler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dragons-rage-channeler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dragonwing-glider.json',
    file: scenarioFile(
      'dragonwing-glider.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dragonwing-glider.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'drana-the-last-bloodchief.json',
    file: scenarioFile(
      'drana-the-last-bloodchief.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/drana-the-last-bloodchief.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'drannith-magistrate.json',
    file: scenarioFile(
      'drannith-magistrate.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/drannith-magistrate.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'drannith-stinger.json',
    file: scenarioFile(
      'drannith-stinger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/drannith-stinger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dread-linnorm-scale-deflection.json',
    file: scenarioFile(
      'dread-linnorm-scale-deflection.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dread-linnorm-scale-deflection.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dread-summons.json',
    file: scenarioFile(
      'dread-summons.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dread-summons.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dread-tiller.json',
    file: scenarioFile(
      'dread-tiller.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dread-tiller.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dreadhorde-arcanist.json',
    file: scenarioFile(
      'dreadhorde-arcanist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dreadhorde-arcanist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dreadship-reef.json',
    file: scenarioFile(
      'dreadship-reef.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dreadship-reef.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dream-cache.json',
    file: scenarioFile(
      'dream-cache.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dream-cache.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dream-halls.json',
    file: scenarioFile(
      'dream-halls.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dream-halls.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dream-harvest.json',
    file: scenarioFile(
      'dream-harvest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dream-harvest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dream-thiefs-bandana.json',
    file: scenarioFile(
      'dream-thiefs-bandana.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dream-thiefs-bandana.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dregscape-sliver.json',
    file: scenarioFile(
      'dregscape-sliver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dregscape-sliver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'drift-of-phantasms.json',
    file: scenarioFile(
      'drift-of-phantasms.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/drift-of-phantasms.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'drix-fatemaker.json',
    file: scenarioFile(
      'drix-fatemaker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/drix-fatemaker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dropkick-bomber.json',
    file: scenarioFile(
      'dropkick-bomber.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dropkick-bomber.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'drownyard-temple.json',
    file: scenarioFile(
      'drownyard-temple.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/drownyard-temple.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'druidic-satchel.json',
    file: scenarioFile(
      'druidic-satchel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/druidic-satchel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'duelists-flame.json',
    file: scenarioFile(
      'duelists-flame.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/duelists-flame.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'duke-ulder-ravengard.json',
    file: scenarioFile(
      'duke-ulder-ravengard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/duke-ulder-ravengard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'duneblast.json',
    file: scenarioFile(
      'duneblast.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/duneblast.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dungeon-delver.json',
    file: scenarioFile(
      'dungeon-delver.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dungeon-delver.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dungeon-descent.json',
    file: scenarioFile(
      'dungeon-descent.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dungeon-descent.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dungeon-map.json',
    file: scenarioFile(
      'dungeon-map.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dungeon-map.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dungeoneers-pack.json',
    file: scenarioFile(
      'dungeoneers-pack.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dungeoneers-pack.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dusk-rose-reliquary.json',
    file: scenarioFile(
      'dusk-rose-reliquary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dusk-rose-reliquary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dwarven-armorer.json',
    file: scenarioFile(
      'dwarven-armorer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dwarven-armorer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'dwarven-grunt.json',
    file: scenarioFile(
      'dwarven-grunt.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dwarven-grunt.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dwarven-mauler.json',
    file: scenarioFile(
      'dwarven-mauler.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/dwarven-mauler.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'dwarven-scorcher.json',
    file: scenarioFile(
      'dwarven-scorcher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/dwarven-scorcher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'early-harvest.json',
    file: scenarioFile(
      'early-harvest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/early-harvest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'earthbending-lesson.json',
    file: scenarioFile(
      'earthbending-lesson.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/earthbending-lesson.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'earthshape.json',
    file: scenarioFile(
      'earthshape.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/earthshape.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'echo-perceptive-prodigy.json',
    file: scenarioFile(
      'echo-perceptive-prodigy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/echo-perceptive-prodigy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'echoing-assault.json',
    file: scenarioFile(
      'echoing-assault.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/echoing-assault.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'echoing-return.json',
    file: scenarioFile(
      'echoing-return.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/echoing-return.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ecological-appreciation.json',
    file: scenarioFile(
      'ecological-appreciation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ecological-appreciation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eden-seat-of-the-sanctum.json',
    file: scenarioFile(
      'eden-seat-of-the-sanctum.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eden-seat-of-the-sanctum.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'edgars-awakening.json',
    file: scenarioFile(
      'edgars-awakening.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/edgars-awakening.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'edgewall-innkeeper.json',
    file: scenarioFile(
      'edgewall-innkeeper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/edgewall-innkeeper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'edric-spymaster-of-trest.json',
    file: scenarioFile(
      'edric-spymaster-of-trest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/edric-spymaster-of-trest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eerie-gravestone.json',
    file: scenarioFile(
      'eerie-gravestone.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eerie-gravestone.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eerie-interlude.json',
    file: scenarioFile(
      'eerie-interlude.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eerie-interlude.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eerie-ultimatum.json',
    file: scenarioFile(
      'eerie-ultimatum.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eerie-ultimatum.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eidolon-of-rhetoric.json',
    file: scenarioFile(
      'eidolon-of-rhetoric.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eidolon-of-rhetoric.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eiganjo-castle.json',
    file: scenarioFile(
      'eiganjo-castle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/eiganjo-castle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'eivor-wolf-kissed.json',
    file: scenarioFile(
      'eivor-wolf-kissed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eivor-wolf-kissed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eladamri-korvecdal.json',
    file: scenarioFile(
      'eladamri-korvecdal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eladamri-korvecdal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eladamri-lord-of-leaves.json',
    file: scenarioFile(
      'eladamri-lord-of-leaves.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eladamri-lord-of-leaves.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eladamris-vineyard.json',
    file: scenarioFile(
      'eladamris-vineyard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eladamris-vineyard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'elder-brain.json',
    file: scenarioFile(
      'elder-brain.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/elder-brain.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'eldrazi-mimic.json',
    file: scenarioFile(
      'eldrazi-mimic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/eldrazi-mimic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'eldritch-pact.json',
    file: scenarioFile(
      'eldritch-pact.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/eldritch-pact.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'electrickery.json',
    file: scenarioFile(
      'electrickery.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/electrickery.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'electrodominance.json',
    file: scenarioFile(
      'electrodominance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/electrodominance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'electroduplicate.json',
    file: scenarioFile(
      'electroduplicate.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/electroduplicate.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'electros-bolt.json',
    file: scenarioFile(
      'electros-bolt.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/electros-bolt.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'elegy-acolyte.json',
    file: scenarioFile(
      'elegy-acolyte.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/elegy-acolyte.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'elixir-of-immortality.json',
    file: scenarioFile(
      'elixir-of-immortality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/elixir-of-immortality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'elixir.json',
    file: scenarioFile(
      'elixir.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/elixir.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'elrond-of-the-white-council.json',
    file: scenarioFile(
      'elrond-of-the-white-council.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/elrond-of-the-white-council.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'elsewhere-flask.json',
    file: scenarioFile(
      'elsewhere-flask.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/elsewhere-flask.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'elspeth-suns-champion.json',
    file: scenarioFile(
      'elspeth-suns-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/elspeth-suns-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'elven-passage.json',
    file: scenarioFile(
      'elven-passage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/elven-passage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'elvish-champion.json',
    file: scenarioFile(
      'elvish-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/elvish-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'elvish-guidance.json',
    file: scenarioFile(
      'elvish-guidance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/elvish-guidance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'elvish-pioneer.json',
    file: scenarioFile(
      'elvish-pioneer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/elvish-pioneer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'elvish-reclaimer.json',
    file: scenarioFile(
      'elvish-reclaimer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/elvish-reclaimer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'elvish-spirit-guide.json',
    file: scenarioFile(
      'elvish-spirit-guide.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/elvish-spirit-guide.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'emerge-unscathed.json',
    file: scenarioFile(
      'emerge-unscathed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/emerge-unscathed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'emergent-sequence.json',
    file: scenarioFile(
      'emergent-sequence.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/emergent-sequence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'emergent-ultimatum.json',
    file: scenarioFile(
      'emergent-ultimatum.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/emergent-ultimatum.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'emeria-shepherd.json',
    file: scenarioFile(
      'emeria-shepherd.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/emeria-shepherd.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'emissary-escort.json',
    file: scenarioFile(
      'emissary-escort.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/emissary-escort.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'empowered-autogenerator.json',
    file: scenarioFile(
      'empowered-autogenerator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/empowered-autogenerator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'empty-the-laboratory.json',
    file: scenarioFile(
      'empty-the-laboratory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/empty-the-laboratory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'empyrean-eagle.json',
    file: scenarioFile(
      'empyrean-eagle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/empyrean-eagle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'emry-lurker-of-the-loch.json',
    file: scenarioFile(
      'emry-lurker-of-the-loch.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/emry-lurker-of-the-loch.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'enchanted-evening.json',
    file: scenarioFile(
      'enchanted-evening.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/enchanted-evening.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'enchanters-bane.json',
    file: scenarioFile(
      'enchanters-bane.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/enchanters-bane.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'encroaching-mycosynth.json',
    file: scenarioFile(
      'encroaching-mycosynth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/encroaching-mycosynth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'endless-detour.json',
    file: scenarioFile(
      'endless-detour.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/endless-detour.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'endless-ranks-of-the-dead.json',
    file: scenarioFile(
      'endless-ranks-of-the-dead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/endless-ranks-of-the-dead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'endless-sands.json',
    file: scenarioFile(
      'endless-sands.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/endless-sands.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'endless-whispers.json',
    file: scenarioFile(
      'endless-whispers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/endless-whispers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'endurance-bobblehead.json',
    file: scenarioFile(
      'endurance-bobblehead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/endurance-bobblehead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'enduring-scalelord.json',
    file: scenarioFile(
      'enduring-scalelord.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/enduring-scalelord.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'enduring-vitality.json',
    file: scenarioFile(
      'enduring-vitality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/enduring-vitality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'enigma-sphinx.json',
    file: scenarioFile(
      'enigma-sphinx.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/enigma-sphinx.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'enlightened-confidant.json',
    file: scenarioFile(
      'enlightened-confidant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/enlightened-confidant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ensnared-by-the-mara.json',
    file: scenarioFile(
      'ensnared-by-the-mara.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ensnared-by-the-mara.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ensnaring-bridge.json',
    file: scenarioFile(
      'ensnaring-bridge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ensnaring-bridge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'entangler.json',
    file: scenarioFile(
      'entangler.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/entangler.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'enter-the-infinite.json',
    file: scenarioFile(
      'enter-the-infinite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/enter-the-infinite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'enterprising-scallywag.json',
    file: scenarioFile(
      'enterprising-scallywag.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/enterprising-scallywag.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'entreat-the-angels.json',
    file: scenarioFile(
      'entreat-the-angels.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/entreat-the-angels.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eowyn-fearless-knight.json',
    file: scenarioFile(
      'eowyn-fearless-knight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eowyn-fearless-knight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'erdwal-illuminator.json',
    file: scenarioFile(
      'erdwal-illuminator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/erdwal-illuminator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'erestor-of-the-council.json',
    file: scenarioFile(
      'erestor-of-the-council.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/erestor-of-the-council.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'errant-and-giada.json',
    file: scenarioFile(
      'errant-and-giada.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/errant-and-giada.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'errant-street-artist.json',
    file: scenarioFile(
      'errant-street-artist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/errant-street-artist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'erratic-portal.json',
    file: scenarioFile(
      'erratic-portal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/erratic-portal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ertais-scorn.json',
    file: scenarioFile(
      'ertais-scorn.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ertais-scorn.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'eruth-tormented-prophet.json',
    file: scenarioFile(
      'eruth-tormented-prophet.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eruth-tormented-prophet.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eshki-temurs-roar.json',
    file: scenarioFile(
      'eshki-temurs-roar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eshki-temurs-roar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'esikas-chariot.json',
    file: scenarioFile(
      'esikas-chariot.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/esikas-chariot.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'esix-fractal-bloom.json',
    file: scenarioFile(
      'esix-fractal-bloom.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/esix-fractal-bloom.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'esoteric-duplicator.json',
    file: scenarioFile(
      'esoteric-duplicator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/esoteric-duplicator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'esper-sentinel.json',
    file: scenarioFile(
      'esper-sentinel.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/esper-sentinel.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'espers-to-magicite.json',
    file: scenarioFile(
      'espers-to-magicite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/espers-to-magicite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'essence-flux.json',
    file: scenarioFile(
      'essence-flux.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/essence-flux.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ethereal-valkyrie.json',
    file: scenarioFile(
      'ethereal-valkyrie.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ethereal-valkyrie.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ethersworn-canonist.json',
    file: scenarioFile(
      'ethersworn-canonist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ethersworn-canonist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'etrata-the-silencer.json',
    file: scenarioFile(
      'etrata-the-silencer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/etrata-the-silencer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ettercap.json',
    file: scenarioFile(
      'ettercap.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ettercap.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'eventides-shadow.json',
    file: scenarioFile(
      'eventides-shadow.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eventides-shadow.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'everflowing-chalice.json',
    file: scenarioFile(
      'everflowing-chalice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/everflowing-chalice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'everybody-lives.json',
    file: scenarioFile(
      'everybody-lives.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/everybody-lives.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'everything-comes-to-dust.json',
    file: scenarioFile(
      'everything-comes-to-dust.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/everything-comes-to-dust.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'evil-twin.json',
    file: scenarioFile(
      'evil-twin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/evil-twin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'evra-halcyon-witness.json',
    file: scenarioFile(
      'evra-halcyon-witness.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/evra-halcyon-witness.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'excise-the-imperfect.json',
    file: scenarioFile(
      'excise-the-imperfect.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/excise-the-imperfect.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'exhume.json',
    file: scenarioFile(
      'exhume.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/exhume.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'expand-the-sphere.json',
    file: scenarioFile(
      'expand-the-sphere.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/expand-the-sphere.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'expedited-inheritance.json',
    file: scenarioFile(
      'expedited-inheritance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/expedited-inheritance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'expel-the-interlopers.json',
    file: scenarioFile(
      'expel-the-interlopers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/expel-the-interlopers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'explore-the-underdark.json',
    file: scenarioFile(
      'explore-the-underdark.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/explore-the-underdark.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'explosive-singularity.json',
    file: scenarioFile(
      'explosive-singularity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/explosive-singularity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'exponential-growth.json',
    file: scenarioFile(
      'exponential-growth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/exponential-growth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'expropriate.json',
    file: scenarioFile(
      'expropriate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/expropriate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'exquisite-archangel.json',
    file: scenarioFile(
      'exquisite-archangel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/exquisite-archangel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'exsanguinator-cavalry.json',
    file: scenarioFile(
      'exsanguinator-cavalry.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/exsanguinator-cavalry.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'extinction-event.json',
    file: scenarioFile(
      'extinction-event.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/extinction-event.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'extract-brain.json',
    file: scenarioFile(
      'extract-brain.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/extract-brain.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'extraplanar-lens.json',
    file: scenarioFile(
      'extraplanar-lens.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/extraplanar-lens.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'eye-of-the-storm.json',
    file: scenarioFile(
      'eye-of-the-storm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/eye-of-the-storm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ezuris-predation.json',
    file: scenarioFile(
      'ezuris-predation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ezuris-predation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ezzaroot-channeler.json',
    file: scenarioFile(
      'ezzaroot-channeler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ezzaroot-channeler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'faceless-haven.json',
    file: scenarioFile(
      'faceless-haven.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/faceless-haven.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fact-or-fiction.json',
    file: scenarioFile(
      'fact-or-fiction.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fact-or-fiction.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fade-from-history.json',
    file: scenarioFile(
      'fade-from-history.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fade-from-history.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'faeburrow-elder.json',
    file: scenarioFile(
      'faeburrow-elder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/faeburrow-elder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'faerie-artisans.json',
    file: scenarioFile(
      'faerie-artisans.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/faerie-artisans.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'faerie-fencing.json',
    file: scenarioFile(
      'faerie-fencing.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/faerie-fencing.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'faerie-mastermind.json',
    file: scenarioFile(
      'faerie-mastermind.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/faerie-mastermind.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'faerie-slumber-party.json',
    file: scenarioFile(
      'faerie-slumber-party.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/faerie-slumber-party.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'faiths-reward.json',
    file: scenarioFile(
      'faiths-reward.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/faiths-reward.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'falco-spara-pactweaver.json',
    file: scenarioFile(
      'falco-spara-pactweaver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/falco-spara-pactweaver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'falkenrath-gorger.json',
    file: scenarioFile(
      'falkenrath-gorger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/falkenrath-gorger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fall-of-cair-andros.json',
    file: scenarioFile(
      'fall-of-cair-andros.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fall-of-cair-andros.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'familys-favor.json',
    file: scenarioFile(
      'familys-favor.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/familys-favor.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fanatic-of-rhonas.json',
    file: scenarioFile(
      'fanatic-of-rhonas.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fanatic-of-rhonas.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fandaniel-telophoroi-ascian.json',
    file: scenarioFile(
      'fandaniel-telophoroi-ascian.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fandaniel-telophoroi-ascian.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fangs-of-kalonia.json',
    file: scenarioFile(
      'fangs-of-kalonia.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fangs-of-kalonia.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'faramir-prince-of-ithilien.json',
    file: scenarioFile(
      'faramir-prince-of-ithilien.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/faramir-prince-of-ithilien.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fated-firepower.json',
    file: scenarioFile(
      'fated-firepower.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fated-firepower.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fated-return.json',
    file: scenarioFile(
      'fated-return.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fated-return.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fates-reversal.json',
    file: scenarioFile(
      'fates-reversal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fates-reversal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fatespinner.json',
    file: scenarioFile(
      'fatespinner.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fatespinner.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fear-fire-foes.json',
    file: scenarioFile(
      'fear-fire-foes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fear-fire-foes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'feast-on-the-fallen.json',
    file: scenarioFile(
      'feast-on-the-fallen.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/feast-on-the-fallen.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'feather-the-redeemed.json',
    file: scenarioFile(
      'feather-the-redeemed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/feather-the-redeemed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fecundity.json',
    file: scenarioFile(
      'fecundity.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fecundity.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'feed-the-cycle.json',
    file: scenarioFile(
      'feed-the-cycle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/feed-the-cycle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'feed-the-pack.json',
    file: scenarioFile(
      'feed-the-pack.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/feed-the-pack.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'feldon-of-the-third-path.json',
    file: scenarioFile(
      'feldon-of-the-third-path.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/feldon-of-the-third-path.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'feline-sovereign.json',
    file: scenarioFile(
      'feline-sovereign.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/feline-sovereign.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fell-the-mighty.json',
    file: scenarioFile(
      'fell-the-mighty.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fell-the-mighty.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'feral-appetite.json',
    file: scenarioFile(
      'feral-appetite.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/feral-appetite.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'feral-deathgorger.json',
    file: scenarioFile(
      'feral-deathgorger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/feral-deathgorger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'feral-hydra.json',
    file: scenarioFile(
      'feral-hydra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/feral-hydra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ferocious-tigorilla.json',
    file: scenarioFile(
      'ferocious-tigorilla.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ferocious-tigorilla.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ferropede.json',
    file: scenarioFile(
      'ferropede.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ferropede.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fervent-charge.json',
    file: scenarioFile(
      'fervent-charge.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fervent-charge.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fevered-suspicion.json',
    file: scenarioFile(
      'fevered-suspicion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fevered-suspicion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fevered-visions.json',
    file: scenarioFile(
      'fevered-visions.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fevered-visions.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'field-of-ruin.json',
    file: scenarioFile(
      'field-of-ruin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/field-of-ruin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'field-of-the-dead.json',
    file: scenarioFile(
      'field-of-the-dead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/field-of-the-dead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fiery-annihilation.json',
    file: scenarioFile(
      'fiery-annihilation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fiery-annihilation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fiery-gambit.json',
    file: scenarioFile(
      'fiery-gambit.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fiery-gambit.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fight-on.json',
    file: scenarioFile(
      'fight-on.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fight-on.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fight-to-the-death.json',
    file: scenarioFile(
      'fight-to-the-death.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fight-to-the-death.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'final-fortune.json',
    file: scenarioFile(
      'final-fortune.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/final-fortune.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'final-word-phantom.json',
    file: scenarioFile(
      'final-word-phantom.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/final-word-phantom.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'finale-of-devastation.json',
    file: scenarioFile(
      'finale-of-devastation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/finale-of-devastation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'finale-of-promise.json',
    file: scenarioFile(
      'finale-of-promise.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/finale-of-promise.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'finale-of-revelation.json',
    file: scenarioFile(
      'finale-of-revelation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/finale-of-revelation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fire-sages.json',
    file: scenarioFile(
      'fire-sages.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fire-sages.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fire-servant.json',
    file: scenarioFile(
      'fire-servant.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fire-servant.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'firion-wild-rose-warrior.json',
    file: scenarioFile(
      'firion-wild-rose-warrior.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/firion-wild-rose-warrior.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fishing-gear.json',
    file: scenarioFile(
      'fishing-gear.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fishing-gear.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fist-of-suns.json',
    file: scenarioFile(
      'fist-of-suns.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fist-of-suns.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'flamehold-grappler.json',
    file: scenarioFile(
      'flamehold-grappler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/flamehold-grappler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'flare-of-fortitude.json',
    file: scenarioFile(
      'flare-of-fortitude.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/flare-of-fortitude.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fleeting-reflection.json',
    file: scenarioFile(
      'fleeting-reflection.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fleeting-reflection.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'flesh-duplicate.json',
    file: scenarioFile(
      'flesh-duplicate.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/flesh-duplicate.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'flesh-reaver.json',
    file: scenarioFile(
      'flesh-reaver.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/flesh-reaver.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fleshbag-marauder.json',
    file: scenarioFile(
      'fleshbag-marauder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fleshbag-marauder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'flickerform.json',
    file: scenarioFile(
      'flickerform.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/flickerform.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'flitterwing-nuisance.json',
    file: scenarioFile(
      'flitterwing-nuisance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/flitterwing-nuisance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'flood-of-tears.json',
    file: scenarioFile(
      'flood-of-tears.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/flood-of-tears.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'flopsie.json',
    file: scenarioFile(
      'flopsie.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/flopsie.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'florian-voldaren-scion.json',
    file: scenarioFile(
      'florian-voldaren-scion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/florian-voldaren-scion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'flourishing-defenses.json',
    file: scenarioFile(
      'flourishing-defenses.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/flourishing-defenses.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'flusterstorm.json',
    file: scenarioFile(
      'flusterstorm.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/flusterstorm.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'flux.json',
    file: scenarioFile(
      'flux.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/flux.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fly.json',
    file: scenarioFile(
      'fly.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fly.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fog.json',
    file: scenarioFile(
      'fog.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fog.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'foil.json',
    file: scenarioFile(
      'foil.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/foil.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'folk-hero.json',
    file: scenarioFile(
      'folk-hero.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/folk-hero.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'font-of-agonies.json',
    file: scenarioFile(
      'font-of-agonies.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/font-of-agonies.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'food-chain.json',
    file: scenarioFile(
      'food-chain.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/food-chain.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'foray-of-orcs.json',
    file: scenarioFile(
      'foray-of-orcs.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/foray-of-orcs.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'forbid.json',
    file: scenarioFile(
      'forbid.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/forbid.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'forbidden-alchemy.json',
    file: scenarioFile(
      'forbidden-alchemy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/forbidden-alchemy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'forced-adaptation.json',
    file: scenarioFile(
      'forced-adaptation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/forced-adaptation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'foreboding-fruit.json',
    file: scenarioFile(
      'foreboding-fruit.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/foreboding-fruit.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fork.json',
    file: scenarioFile(
      'fork.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fork.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'forsworn-paladin.json',
    file: scenarioFile(
      'forsworn-paladin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/forsworn-paladin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'forth-eorlingas.json',
    file: scenarioFile(
      'forth-eorlingas.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/forth-eorlingas.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'foundry-street-denizen.json',
    file: scenarioFile(
      'foundry-street-denizen.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/foundry-street-denizen.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'four-knocks.json',
    file: scenarioFile(
      'four-knocks.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/four-knocks.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fractured-identity.json',
    file: scenarioFile(
      'fractured-identity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fractured-identity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fractured-powerstone.json',
    file: scenarioFile(
      'fractured-powerstone.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fractured-powerstone.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fraying-sanity.json',
    file: scenarioFile(
      'fraying-sanity.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fraying-sanity.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'freeze-in-place.json',
    file: scenarioFile(
      'freeze-in-place.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/freeze-in-place.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'frenzied-baloth.json',
    file: scenarioFile(
      'frenzied-baloth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/frenzied-baloth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'frenzied-saddlebrute.json',
    file: scenarioFile(
      'frenzied-saddlebrute.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/frenzied-saddlebrute.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'friendly-neighborhood.json',
    file: scenarioFile(
      'friendly-neighborhood.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/friendly-neighborhood.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'froghemoth.json',
    file: scenarioFile(
      'froghemoth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/froghemoth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'from-father-to-son.json',
    file: scenarioFile(
      'from-father-to-son.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/from-father-to-son.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'from-the-ashes.json',
    file: scenarioFile(
      'from-the-ashes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/from-the-ashes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'from-the-catacombs.json',
    file: scenarioFile(
      'from-the-catacombs.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/from-the-catacombs.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'from-the-rubble.json',
    file: scenarioFile(
      'from-the-rubble.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/from-the-rubble.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'frost-augur.json',
    file: scenarioFile(
      'frost-augur.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/frost-augur.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'frozen-aether.json',
    file: scenarioFile(
      'frozen-aether.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/frozen-aether.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'full-flowering.json',
    file: scenarioFile(
      'full-flowering.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/full-flowering.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'full-moons-rise.json',
    file: scenarioFile(
      'full-moons-rise.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/full-moons-rise.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'fumble.json',
    file: scenarioFile(
      'fumble.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fumble.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fumigate.json',
    file: scenarioFile(
      'fumigate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/fumigate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fungal-sprouting.json',
    file: scenarioFile(
      'fungal-sprouting.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fungal-sprouting.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'furious-rise.json',
    file: scenarioFile(
      'furious-rise.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/furious-rise.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'fynn-the-fangbearer.json',
    file: scenarioFile(
      'fynn-the-fangbearer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/fynn-the-fangbearer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gaeas-herald.json',
    file: scenarioFile(
      'gaeas-herald.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gaeas-herald.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gahiji-honored-one.json',
    file: scenarioFile(
      'gahiji-honored-one.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gahiji-honored-one.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'galadriel-elven-queen.json',
    file: scenarioFile(
      'galadriel-elven-queen.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/galadriel-elven-queen.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'galloping-lizrog.json',
    file: scenarioFile(
      'galloping-lizrog.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/galloping-lizrog.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'galvanic-blast.json',
    file: scenarioFile(
      'galvanic-blast.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/galvanic-blast.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'galvanic-relay.json',
    file: scenarioFile(
      'galvanic-relay.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/galvanic-relay.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'game-of-chaos.json',
    file: scenarioFile(
      'game-of-chaos.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/game-of-chaos.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gandalf-goblins-bane.json',
    file: scenarioFile(
      'gandalf-goblins-bane.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gandalf-goblins-bane.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gargos-vicious-watcher.json',
    file: scenarioFile(
      'gargos-vicious-watcher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gargos-vicious-watcher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'garnet-princess-of-alexandria.json',
    file: scenarioFile(
      'garnet-princess-of-alexandria.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/garnet-princess-of-alexandria.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gatta-and-luzzu.json',
    file: scenarioFile(
      'gatta-and-luzzu.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gatta-and-luzzu.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gaze-of-granite.json',
    file: scenarioFile(
      'gaze-of-granite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gaze-of-granite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'geier-reach-sanitarium.json',
    file: scenarioFile(
      'geier-reach-sanitarium.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/geier-reach-sanitarium.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'general-marhault-elsdragon.json',
    file: scenarioFile(
      'general-marhault-elsdragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/general-marhault-elsdragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'genesis-hydra.json',
    file: scenarioFile(
      'genesis-hydra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/genesis-hydra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'genesis-wave.json',
    file: scenarioFile(
      'genesis-wave.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/genesis-wave.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'genji-glove.json',
    file: scenarioFile(
      'genji-glove.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/genji-glove.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'geode-golem.json',
    file: scenarioFile(
      'geode-golem.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/geode-golem.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'geometers-arthropod.json',
    file: scenarioFile(
      'geometers-arthropod.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/geometers-arthropod.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'geosurge.json',
    file: scenarioFile(
      'geosurge.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/geosurge.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'germination-practicum.json',
    file: scenarioFile(
      'germination-practicum.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/germination-practicum.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'geths-summons.json',
    file: scenarioFile(
      'geths-summons.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/geths-summons.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'geyser-drake.json',
    file: scenarioFile(
      'geyser-drake.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/geyser-drake.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ghastly-conscription.json',
    file: scenarioFile(
      'ghastly-conscription.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ghastly-conscription.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ghireds-belligerence.json',
    file: scenarioFile(
      'ghireds-belligerence.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ghireds-belligerence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ghost-vacuum.json',
    file: scenarioFile(
      'ghost-vacuum.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ghost-vacuum.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ghouls-night-out.json',
    file: scenarioFile(
      'ghouls-night-out.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ghouls-night-out.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ghoultree.json',
    file: scenarioFile(
      'ghoultree.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ghoultree.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ghyrson-starn-kelermorph.json',
    file: scenarioFile(
      'ghyrson-starn-kelermorph.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ghyrson-starn-kelermorph.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'giant-opportunity.json',
    file: scenarioFile(
      'giant-opportunity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/giant-opportunity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'giant-ox.json',
    file: scenarioFile(
      'giant-ox.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/giant-ox.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gideons-sacrifice.json',
    file: scenarioFile(
      'gideons-sacrifice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gideons-sacrifice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gift-of-the-viper.json',
    file: scenarioFile(
      'gift-of-the-viper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gift-of-the-viper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gifts-ungiven.json',
    file: scenarioFile(
      'gifts-ungiven.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gifts-ungiven.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gilded-drake.json',
    file: scenarioFile(
      'gilded-drake.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gilded-drake.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gilgamesh-master-at-arms.json',
    file: scenarioFile(
      'gilgamesh-master-at-arms.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gilgamesh-master-at-arms.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gilraen-dunedain-protector.json',
    file: scenarioFile(
      'gilraen-dunedain-protector.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gilraen-dunedain-protector.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gilt-leaf-archdruid.json',
    file: scenarioFile(
      'gilt-leaf-archdruid.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gilt-leaf-archdruid.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gisas-favorite-shovel.json',
    file: scenarioFile(
      'gisas-favorite-shovel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gisas-favorite-shovel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gishath-suns-avatar.json',
    file: scenarioFile(
      'gishath-suns-avatar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gishath-suns-avatar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'giver-of-runes.json',
    file: scenarioFile(
      'giver-of-runes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/giver-of-runes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gixian-puppeteer.json',
    file: scenarioFile(
      'gixian-puppeteer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gixian-puppeteer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'glasspool-mimic.json',
    file: scenarioFile(
      'glasspool-mimic.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/glasspool-mimic.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gleeful-demolition.json',
    file: scenarioFile(
      'gleeful-demolition.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gleeful-demolition.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'glen-elendras-answer.json',
    file: scenarioFile(
      'glen-elendras-answer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/glen-elendras-answer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'glimpse-of-nature.json',
    file: scenarioFile(
      'glimpse-of-nature.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/glimpse-of-nature.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'glimpse-the-impossible.json',
    file: scenarioFile(
      'glimpse-the-impossible.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/glimpse-the-impossible.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'glimpse-the-unthinkable.json',
    file: scenarioFile(
      'glimpse-the-unthinkable.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/glimpse-the-unthinkable.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gloomlake-verge.json',
    file: scenarioFile(
      'gloomlake-verge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gloomlake-verge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gloomshrieker.json',
    file: scenarioFile(
      'gloomshrieker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gloomshrieker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'glory.json',
    file: scenarioFile(
      'glory.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/glory.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'glorybringer.json',
    file: scenarioFile(
      'glorybringer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/glorybringer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'glowcap-lantern.json',
    file: scenarioFile(
      'glowcap-lantern.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/glowcap-lantern.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gluntch-the-bestower.json',
    file: scenarioFile(
      'gluntch-the-bestower.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gluntch-the-bestower.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gluttonous-hellkite.json',
    file: scenarioFile(
      'gluttonous-hellkite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gluttonous-hellkite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gnat-miser.json',
    file: scenarioFile(
      'gnat-miser.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gnat-miser.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'go-shintai-of-hidden-cruelty.json',
    file: scenarioFile(
      'go-shintai-of-hidden-cruelty.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/go-shintai-of-hidden-cruelty.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-assassin.json',
    file: scenarioFile(
      'goblin-assassin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goblin-assassin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-burrows.json',
    file: scenarioFile(
      'goblin-burrows.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/goblin-burrows.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-chainwhirler.json',
    file: scenarioFile(
      'goblin-chainwhirler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goblin-chainwhirler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-charbelcher.json',
    file: scenarioFile(
      'goblin-charbelcher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goblin-charbelcher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-kaboomist.json',
    file: scenarioFile(
      'goblin-kaboomist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goblin-kaboomist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-king.json',
    file: scenarioFile(
      'goblin-king.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/goblin-king.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-ringleader.json',
    file: scenarioFile(
      'goblin-ringleader.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goblin-ringleader.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-traprunner.json',
    file: scenarioFile(
      'goblin-traprunner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goblin-traprunner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-wardriver.json',
    file: scenarioFile(
      'goblin-wardriver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goblin-wardriver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goblin-welder.json',
    file: scenarioFile(
      'goblin-welder.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/goblin-welder.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'god-eternal-kefnet.json',
    file: scenarioFile(
      'god-eternal-kefnet.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/god-eternal-kefnet.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'god-pharaohs-gift.json',
    file: scenarioFile(
      'god-pharaohs-gift.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/god-pharaohs-gift.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gods-willing.json',
    file: scenarioFile(
      'gods-willing.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gods-willing.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gogo-master-of-mimicry.json',
    file: scenarioFile(
      'gogo-master-of-mimicry.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gogo-master-of-mimicry.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'golbez-crystal-collector.json',
    file: scenarioFile(
      'golbez-crystal-collector.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/golbez-crystal-collector.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'golden-argosy.json',
    file: scenarioFile(
      'golden-argosy.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/golden-argosy.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'golden-guardian-gold-forge-garrison.json',
    file: scenarioFile(
      'golden-guardian-gold-forge-garrison.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/golden-guardian-gold-forge-garrison.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goldspan-dragon.json',
    file: scenarioFile(
      'goldspan-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goldspan-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'golem-skin-gauntlets.json',
    file: scenarioFile(
      'golem-skin-gauntlets.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/golem-skin-gauntlets.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gollum-scheming-guide.json',
    file: scenarioFile(
      'gollum-scheming-guide.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gollum-scheming-guide.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gonti-lord-of-luxury.json',
    file: scenarioFile(
      'gonti-lord-of-luxury.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gonti-lord-of-luxury.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gorma-the-gullet.json',
    file: scenarioFile(
      'gorma-the-gullet.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gorma-the-gullet.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'goro-goro-disciple-of-ryusei.json',
    file: scenarioFile(
      'goro-goro-disciple-of-ryusei.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/goro-goro-disciple-of-ryusei.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'grab-the-prize.json',
    file: scenarioFile(
      'grab-the-prize.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grab-the-prize.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grafted-wargear.json',
    file: scenarioFile(
      'grafted-wargear.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/grafted-wargear.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'graha-tia-scion-reborn.json',
    file: scenarioFile(
      'graha-tia-scion-reborn.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/graha-tia-scion-reborn.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gran-gran.json',
    file: scenarioFile(
      'gran-gran.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gran-gran.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grand-warlord-radha.json',
    file: scenarioFile(
      'grand-warlord-radha.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/grand-warlord-radha.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'grapple-with-the-past.json',
    file: scenarioFile(
      'grapple-with-the-past.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/grapple-with-the-past.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'grappling-hook.json',
    file: scenarioFile(
      'grappling-hook.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grappling-hook.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grasp-of-fate.json',
    file: scenarioFile(
      'grasp-of-fate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grasp-of-fate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grateful-apparition.json',
    file: scenarioFile(
      'grateful-apparition.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/grateful-apparition.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'grave-betrayal.json',
    file: scenarioFile(
      'grave-betrayal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grave-betrayal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grave-endeavor.json',
    file: scenarioFile(
      'grave-endeavor.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grave-endeavor.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grave-sifter.json',
    file: scenarioFile(
      'grave-sifter.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grave-sifter.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gravebreaker-lamia.json',
    file: scenarioFile(
      'gravebreaker-lamia.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gravebreaker-lamia.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gravecrawler.json',
    file: scenarioFile(
      'gravecrawler.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gravecrawler.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'graven-lore.json',
    file: scenarioFile(
      'graven-lore.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/graven-lore.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gravepurge.json',
    file: scenarioFile(
      'gravepurge.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gravepurge.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'great-hall-of-the-biblioplex.json',
    file: scenarioFile(
      'great-hall-of-the-biblioplex.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/great-hall-of-the-biblioplex.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'great-intelligences-plan.json',
    file: scenarioFile(
      'great-intelligences-plan.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/great-intelligences-plan.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'greater-sandwurm.json',
    file: scenarioFile(
      'greater-sandwurm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/greater-sandwurm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'green-suns-twilight.json',
    file: scenarioFile(
      'green-suns-twilight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/green-suns-twilight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'green-suns-zenith.json',
    file: scenarioFile(
      'green-suns-zenith.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/green-suns-zenith.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gremlin-tamer.json',
    file: scenarioFile(
      'gremlin-tamer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gremlin-tamer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grim-hireling.json',
    file: scenarioFile(
      'grim-hireling.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grim-hireling.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grim-monolith.json',
    file: scenarioFile(
      'grim-monolith.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grim-monolith.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grimoire-of-the-dead.json',
    file: scenarioFile(
      'grimoire-of-the-dead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/grimoire-of-the-dead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'grindstone.json',
    file: scenarioFile(
      'grindstone.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grindstone.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grinning-ignus.json',
    file: scenarioFile(
      'grinning-ignus.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grinning-ignus.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grip-of-chaos.json',
    file: scenarioFile(
      'grip-of-chaos.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grip-of-chaos.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grishnakh-brash-instigator.json',
    file: scenarioFile(
      'grishnakh-brash-instigator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/grishnakh-brash-instigator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gristle-glutton.json',
    file: scenarioFile(
      'gristle-glutton.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gristle-glutton.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ground-seal.json',
    file: scenarioFile(
      'ground-seal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ground-seal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grove-of-the-burnwillows.json',
    file: scenarioFile(
      'grove-of-the-burnwillows.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/grove-of-the-burnwillows.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'grove-of-the-guardian.json',
    file: scenarioFile(
      'grove-of-the-guardian.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/grove-of-the-guardian.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'growth-curve.json',
    file: scenarioFile(
      'growth-curve.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/growth-curve.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'grudge-keeper.json',
    file: scenarioFile(
      'grudge-keeper.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/grudge-keeper.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gruesome-fate.json',
    file: scenarioFile(
      'gruesome-fate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gruesome-fate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'guardian-of-faith.json',
    file: scenarioFile(
      'guardian-of-faith.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/guardian-of-faith.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'guardian-project.json',
    file: scenarioFile(
      'guardian-project.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/guardian-project.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gudul-lurker.json',
    file: scenarioFile(
      'gudul-lurker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gudul-lurker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'guff-rewrites-history.json',
    file: scenarioFile(
      'guff-rewrites-history.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/guff-rewrites-history.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'guided-passage.json',
    file: scenarioFile(
      'guided-passage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/guided-passage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'guidelight-pathmaker.json',
    file: scenarioFile(
      'guidelight-pathmaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/guidelight-pathmaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'guild-summit.json',
    file: scenarioFile(
      'guild-summit.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/guild-summit.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'guilty-conscience.json',
    file: scenarioFile(
      'guilty-conscience.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/guilty-conscience.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gush.json',
    file: scenarioFile(
      'gush.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gush.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gutless-plunderer.json',
    file: scenarioFile(
      'gutless-plunderer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gutless-plunderer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'gutter-grime.json',
    file: scenarioFile(
      'gutter-grime.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/gutter-grime.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'gwenom-remorseless.json',
    file: scenarioFile(
      'gwenom-remorseless.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/gwenom-remorseless.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'haliya-ascendant-cadet.json',
    file: scenarioFile(
      'haliya-ascendant-cadet.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/haliya-ascendant-cadet.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hall-of-echoes.json',
    file: scenarioFile(
      'hall-of-echoes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hall-of-echoes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hall-of-the-bandit-lord.json',
    file: scenarioFile(
      'hall-of-the-bandit-lord.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hall-of-the-bandit-lord.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'halo-forager.json',
    file: scenarioFile(
      'halo-forager.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/halo-forager.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hama-pashar-ruin-seeker.json',
    file: scenarioFile(
      'hama-pashar-ruin-seeker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hama-pashar-ruin-seeker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hammerheim.json',
    file: scenarioFile(
      'hammerheim.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hammerheim.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'harbinger-of-the-seas.json',
    file: scenarioFile(
      'harbinger-of-the-seas.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/harbinger-of-the-seas.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hardened-scales.json',
    file: scenarioFile(
      'hardened-scales.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hardened-scales.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'harsh-mercy.json',
    file: scenarioFile(
      'harsh-mercy.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/harsh-mercy.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'haruspex.json',
    file: scenarioFile(
      'haruspex.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/haruspex.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hashaton-scarabs-fist.json',
    file: scenarioFile(
      'hashaton-scarabs-fist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hashaton-scarabs-fist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'haste-magic.json',
    file: scenarioFile(
      'haste-magic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/haste-magic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hatchery-sliver.json',
    file: scenarioFile(
      'hatchery-sliver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hatchery-sliver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hate-mirage.json',
    file: scenarioFile(
      'hate-mirage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hate-mirage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'haunt-of-the-dead-marshes.json',
    file: scenarioFile(
      'haunt-of-the-dead-marshes.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/haunt-of-the-dead-marshes.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'haunted-fengraf.json',
    file: scenarioFile(
      'haunted-fengraf.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/haunted-fengraf.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'haunted-one.json',
    file: scenarioFile(
      'haunted-one.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/haunted-one.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'havoc-eater.json',
    file: scenarioFile(
      'havoc-eater.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/havoc-eater.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hazardous-blast.json',
    file: scenarioFile(
      'hazardous-blast.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hazardous-blast.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'haze-frog.json',
    file: scenarioFile(
      'haze-frog.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/haze-frog.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'head-of-the-hunt.json',
    file: scenarioFile(
      'head-of-the-hunt.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/head-of-the-hunt.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'heap-gate.json',
    file: scenarioFile(
      'heap-gate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/heap-gate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'heartflame-duelist-heartflame-slash.json',
    file: scenarioFile(
      'heartflame-duelist-heartflame-slash.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/heartflame-duelist-heartflame-slash.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'heartless-conscription.json',
    file: scenarioFile(
      'heartless-conscription.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/heartless-conscription.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'heartless-hidetsugu.json',
    file: scenarioFile(
      'heartless-hidetsugu.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/heartless-hidetsugu.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'heartwood-storyteller.json',
    file: scenarioFile(
      'heartwood-storyteller.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/heartwood-storyteller.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hedge-shredder.json',
    file: scenarioFile(
      'hedge-shredder.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hedge-shredder.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'heiko-yamazaki-the-general.json',
    file: scenarioFile(
      'heiko-yamazaki-the-general.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/heiko-yamazaki-the-general.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'heirloom-blade.json',
    file: scenarioFile(
      'heirloom-blade.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/heirloom-blade.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'heirloom-epic.json',
    file: scenarioFile(
      'heirloom-epic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/heirloom-epic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hell-to-pay.json',
    file: scenarioFile(
      'hell-to-pay.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hell-to-pay.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hellish-rebuke.json',
    file: scenarioFile(
      'hellish-rebuke.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hellish-rebuke.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'helm-of-kaldra.json',
    file: scenarioFile(
      'helm-of-kaldra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/helm-of-kaldra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'helm-of-obedience.json',
    file: scenarioFile(
      'helm-of-obedience.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/helm-of-obedience.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'helm-of-the-host.json',
    file: scenarioFile(
      'helm-of-the-host.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/helm-of-the-host.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'helping-hand.json',
    file: scenarioFile(
      'helping-hand.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/helping-hand.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'herald-of-ilharg.json',
    file: scenarioFile(
      'herald-of-ilharg.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/herald-of-ilharg.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'here-comes-a-new-hero.json',
    file: scenarioFile(
      'here-comes-a-new-hero.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/here-comes-a-new-hero.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'heritage-druid.json',
    file: scenarioFile(
      'heritage-druid.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/heritage-druid.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hero-of-iroas.json',
    file: scenarioFile(
      'hero-of-iroas.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hero-of-iroas.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hero-of-precinct-one.json',
    file: scenarioFile(
      'hero-of-precinct-one.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hero-of-precinct-one.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'heroes-in-a-half-shell.json',
    file: scenarioFile(
      'heroes-in-a-half-shell.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/heroes-in-a-half-shell.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'heroes-podium.json',
    file: scenarioFile(
      'heroes-podium.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/heroes-podium.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'heroic-feast.json',
    file: scenarioFile(
      'heroic-feast.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/heroic-feast.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'heroic-sacrifice.json',
    file: scenarioFile(
      'heroic-sacrifice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/heroic-sacrifice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hex-magic.json',
    file: scenarioFile(
      'hex-magic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hex-magic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hex-parasite.json',
    file: scenarioFile(
      'hex-parasite.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hex-parasite.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hidden-stockpile.json',
    file: scenarioFile(
      'hidden-stockpile.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hidden-stockpile.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hide-in-plain-sight.json',
    file: scenarioFile(
      'hide-in-plain-sight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hide-in-plain-sight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hidetsugu-and-kairi.json',
    file: scenarioFile(
      'hidetsugu-and-kairi.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hidetsugu-and-kairi.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hidetsugu-devouring-chaos.json',
    file: scenarioFile(
      'hidetsugu-devouring-chaos.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hidetsugu-devouring-chaos.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'high-score.json',
    file: scenarioFile(
      'high-score.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/high-score.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'high-society-hunter.json',
    file: scenarioFile(
      'high-society-hunter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/high-society-hunter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'high-tide.json',
    file: scenarioFile(
      'high-tide.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/high-tide.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hildibrand-manderville.json',
    file: scenarioFile(
      'hildibrand-manderville.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hildibrand-manderville.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'historians-boon.json',
    file: scenarioFile(
      'historians-boon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/historians-boon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hit-the-mother-lode.json',
    file: scenarioFile(
      'hit-the-mother-lode.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hit-the-mother-lode.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hive-mind.json',
    file: scenarioFile(
      'hive-mind.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hive-mind.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hobbits-sting.json',
    file: scenarioFile(
      'hobbits-sting.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hobbits-sting.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hofri-ghostforge.json',
    file: scenarioFile(
      'hofri-ghostforge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hofri-ghostforge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'homing-sliver.json',
    file: scenarioFile(
      'homing-sliver.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/homing-sliver.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hooded-hydra.json',
    file: scenarioFile(
      'hooded-hydra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hooded-hydra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hope-of-ghirapur.json',
    file: scenarioFile(
      'hope-of-ghirapur.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hope-of-ghirapur.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'horde-of-notions.json',
    file: scenarioFile(
      'horde-of-notions.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/horde-of-notions.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hordewing-skaab.json',
    file: scenarioFile(
      'hordewing-skaab.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hordewing-skaab.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'horizon-stone.json',
    file: scenarioFile(
      'horizon-stone.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/horizon-stone.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'horn-of-greed.json',
    file: scenarioFile(
      'horn-of-greed.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/horn-of-greed.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'horn-of-the-mark.json',
    file: scenarioFile(
      'horn-of-the-mark.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/horn-of-the-mark.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'horned-loch-whale-lagoon-breach.json',
    file: scenarioFile(
      'horned-loch-whale-lagoon-breach.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/horned-loch-whale-lagoon-breach.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'horrid-shadowspinner.json',
    file: scenarioFile(
      'horrid-shadowspinner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/horrid-shadowspinner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'host-of-the-hereafter.json',
    file: scenarioFile(
      'host-of-the-hereafter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/host-of-the-hereafter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hostage-taker.json',
    file: scenarioFile(
      'hostage-taker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hostage-taker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hostile-negotiations.json',
    file: scenarioFile(
      'hostile-negotiations.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hostile-negotiations.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hourglass-of-the-lost.json',
    file: scenarioFile(
      'hourglass-of-the-lost.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hourglass-of-the-lost.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'howling-golem.json',
    file: scenarioFile(
      'howling-golem.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/howling-golem.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'howling-moon.json',
    file: scenarioFile(
      'howling-moon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/howling-moon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hugs-grisly-guardian.json',
    file: scenarioFile(
      'hugs-grisly-guardian.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hugs-grisly-guardian.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'human-torch-johnny-storm.json',
    file: scenarioFile(
      'human-torch-johnny-storm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/human-torch-johnny-storm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hunted-bonebrute.json',
    file: scenarioFile(
      'hunted-bonebrute.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hunted-bonebrute.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hunted-by-the-family.json',
    file: scenarioFile(
      'hunted-by-the-family.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hunted-by-the-family.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hunting-velociraptor.json',
    file: scenarioFile(
      'hunting-velociraptor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hunting-velociraptor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hurl-through-hell.json',
    file: scenarioFile(
      'hurl-through-hell.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hurl-through-hell.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hushwing-gryff.json',
    file: scenarioFile(
      'hushwing-gryff.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hushwing-gryff.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'huskburster-swarm.json',
    file: scenarioFile(
      'huskburster-swarm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/huskburster-swarm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'hydra-omnivore.json',
    file: scenarioFile(
      'hydra-omnivore.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hydra-omnivore.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hyena-umbra.json',
    file: scenarioFile(
      'hyena-umbra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/hyena-umbra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'hymn-of-the-faller.json',
    file: scenarioFile(
      'hymn-of-the-faller.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/hymn-of-the-faller.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'icebind-pillar.json',
    file: scenarioFile(
      'icebind-pillar.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/icebind-pillar.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ichor-elixir.json',
    file: scenarioFile(
      'ichor-elixir.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ichor-elixir.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'identity-thief.json',
    file: scenarioFile(
      'identity-thief.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/identity-thief.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ignite-memories.json',
    file: scenarioFile(
      'ignite-memories.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ignite-memories.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ignite-the-future.json',
    file: scenarioFile(
      'ignite-the-future.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ignite-the-future.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ilharg-the-raze-boar.json',
    file: scenarioFile(
      'ilharg-the-raze-boar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ilharg-the-raze-boar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'illicit-auction.json',
    file: scenarioFile(
      'illicit-auction.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/illicit-auction.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'illicit-shipment.json',
    file: scenarioFile(
      'illicit-shipment.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/illicit-shipment.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'illusion-of-choice.json',
    file: scenarioFile(
      'illusion-of-choice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/illusion-of-choice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'immortal-obligation.json',
    file: scenarioFile(
      'immortal-obligation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/immortal-obligation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'immortal-servitude.json',
    file: scenarioFile(
      'immortal-servitude.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/immortal-servitude.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'imodane-the-pyrohammer.json',
    file: scenarioFile(
      'imodane-the-pyrohammer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/imodane-the-pyrohammer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'imperial-recruiter.json',
    file: scenarioFile(
      'imperial-recruiter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/imperial-recruiter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'imperial-subduer.json',
    file: scenarioFile(
      'imperial-subduer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/imperial-subduer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'imposing-grandeur.json',
    file: scenarioFile(
      'imposing-grandeur.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/imposing-grandeur.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'imposing-sovereign.json',
    file: scenarioFile(
      'imposing-sovereign.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/imposing-sovereign.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'impulsive-maneuvers.json',
    file: scenarioFile(
      'impulsive-maneuvers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/impulsive-maneuvers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'in-search-of-greatness.json',
    file: scenarioFile(
      'in-search-of-greatness.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/in-search-of-greatness.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'incinerator-of-the-guilty.json',
    file: scenarioFile(
      'incinerator-of-the-guilty.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/incinerator-of-the-guilty.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'increasing-savagery.json',
    file: scenarioFile(
      'increasing-savagery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/increasing-savagery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'incremental-blight.json',
    file: scenarioFile(
      'incremental-blight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/incremental-blight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'indomitable-creativity.json',
    file: scenarioFile(
      'indomitable-creativity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/indomitable-creativity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'indomitable-might.json',
    file: scenarioFile(
      'indomitable-might.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/indomitable-might.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'infantry-shield.json',
    file: scenarioFile(
      'infantry-shield.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/infantry-shield.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'inferno-of-the-star-mounts.json',
    file: scenarioFile(
      'inferno-of-the-star-mounts.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/inferno-of-the-star-mounts.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'infested-thrinax.json',
    file: scenarioFile(
      'infested-thrinax.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/infested-thrinax.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'infiltration-lens.json',
    file: scenarioFile(
      'infiltration-lens.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/infiltration-lens.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ingenious-mastery.json',
    file: scenarioFile(
      'ingenious-mastery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ingenious-mastery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'inkwell-leviathan.json',
    file: scenarioFile(
      'inkwell-leviathan.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/inkwell-leviathan.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'innocuous-rat.json',
    file: scenarioFile(
      'innocuous-rat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/innocuous-rat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'inquisitive-glimmer.json',
    file: scenarioFile(
      'inquisitive-glimmer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/inquisitive-glimmer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'inside-information.json',
    file: scenarioFile(
      'inside-information.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/inside-information.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'inspiring-call.json',
    file: scenarioFile(
      'inspiring-call.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/inspiring-call.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'inspiring-leader.json',
    file: scenarioFile(
      'inspiring-leader.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/inspiring-leader.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'inspirit-flagship-vessel.json',
    file: scenarioFile(
      'inspirit-flagship-vessel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/inspirit-flagship-vessel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'instrument-of-the-bards.json',
    file: scenarioFile(
      'instrument-of-the-bards.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/instrument-of-the-bards.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'intet-the-dreamer.json',
    file: scenarioFile(
      'intet-the-dreamer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/intet-the-dreamer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'into-the-night.json',
    file: scenarioFile(
      'into-the-night.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/into-the-night.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'into-the-north.json',
    file: scenarioFile(
      'into-the-north.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/into-the-north.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'into-the-pit.json',
    file: scenarioFile(
      'into-the-pit.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/into-the-pit.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'into-the-story.json',
    file: scenarioFile(
      'into-the-story.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/into-the-story.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'intrepid-adversary.json',
    file: scenarioFile(
      'intrepid-adversary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/intrepid-adversary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'intrepid-paleontologist.json',
    file: scenarioFile(
      'intrepid-paleontologist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/intrepid-paleontologist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'inventory-management.json',
    file: scenarioFile(
      'inventory-management.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/inventory-management.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'invert-polarity.json',
    file: scenarioFile(
      'invert-polarity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/invert-polarity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'invigorate.json',
    file: scenarioFile(
      'invigorate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/invigorate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'invisible-woman-sue-storm.json',
    file: scenarioFile(
      'invisible-woman-sue-storm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/invisible-woman-sue-storm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'invoke-calamity.json',
    file: scenarioFile(
      'invoke-calamity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/invoke-calamity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'invoke-despair.json',
    file: scenarioFile(
      'invoke-despair.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/invoke-despair.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'invoke-justice.json',
    file: scenarioFile(
      'invoke-justice.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/invoke-justice.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'irencrag-feat.json',
    file: scenarioFile(
      'irencrag-feat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/irencrag-feat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'iridescent-hornbeetle.json',
    file: scenarioFile(
      'iridescent-hornbeetle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/iridescent-hornbeetle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'irma-part-time-mutant.json',
    file: scenarioFile(
      'irma-part-time-mutant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/irma-part-time-mutant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'iroh-tea-master.json',
    file: scenarioFile(
      'iroh-tea-master.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/iroh-tea-master.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'iron-man-titan-of-innovation.json',
    file: scenarioFile(
      'iron-man-titan-of-innovation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/iron-man-titan-of-innovation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ironsoul-enforcer.json',
    file: scenarioFile(
      'ironsoul-enforcer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ironsoul-enforcer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'irresistible-prey.json',
    file: scenarioFile(
      'irresistible-prey.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/irresistible-prey.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'isengard-unleashed.json',
    file: scenarioFile(
      'isengard-unleashed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/isengard-unleashed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'isildurs-fateful-strike.json',
    file: scenarioFile(
      'isildurs-fateful-strike.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/isildurs-fateful-strike.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'island-sanctuary.json',
    file: scenarioFile(
      'island-sanctuary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/island-sanctuary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'isolated-watchtower.json',
    file: scenarioFile(
      'isolated-watchtower.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/isolated-watchtower.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ivy-gleeful-spellthief.json',
    file: scenarioFile(
      'ivy-gleeful-spellthief.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ivy-gleeful-spellthief.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'izoni-center-of-the-web.json',
    file: scenarioFile(
      'izoni-center-of-the-web.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/izoni-center-of-the-web.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jace-unraveler-of-secrets.json',
    file: scenarioFile(
      'jace-unraveler-of-secrets.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jace-unraveler-of-secrets.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jadar-ghoulcaller-of-nephalia.json',
    file: scenarioFile(
      'jadar-ghoulcaller-of-nephalia.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jadar-ghoulcaller-of-nephalia.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jade-orb-of-dragonkind.json',
    file: scenarioFile(
      'jade-orb-of-dragonkind.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jade-orb-of-dragonkind.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jaws-of-defeat.json',
    file: scenarioFile(
      'jaws-of-defeat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/jaws-of-defeat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'jenson-carthalion-druid-exile.json',
    file: scenarioFile(
      'jenson-carthalion-druid-exile.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jenson-carthalion-druid-exile.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jhoira-of-the-ghitu.json',
    file: scenarioFile(
      'jhoira-of-the-ghitu.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jhoira-of-the-ghitu.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jhoira-weatherlight-corsair.json',
    file: scenarioFile(
      'jhoira-weatherlight-corsair.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jhoira-weatherlight-corsair.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jinnie-fay-jetmirs-second.json',
    file: scenarioFile(
      'jinnie-fay-jetmirs-second.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jinnie-fay-jetmirs-second.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jirina-dauntless-general.json',
    file: scenarioFile(
      'jirina-dauntless-general.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jirina-dauntless-general.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jodah-the-unifier.json',
    file: scenarioFile(
      'jodah-the-unifier.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jodah-the-unifier.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jolted-awake.json',
    file: scenarioFile(
      'jolted-awake.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/jolted-awake.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'journey-to-eternity-atzal-cave-of-eternity.json',
    file: scenarioFile(
      'journey-to-eternity-atzal-cave-of-eternity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/journey-to-eternity-atzal-cave-of-eternity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'journey-to-nowhere.json',
    file: scenarioFile(
      'journey-to-nowhere.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/journey-to-nowhere.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'jubilant-skybonder.json',
    file: scenarioFile(
      'jubilant-skybonder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/jubilant-skybonder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'judgment-of-alexander.json',
    file: scenarioFile(
      'judgment-of-alexander.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/judgment-of-alexander.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'junk-diver.json',
    file: scenarioFile(
      'junk-diver.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/junk-diver.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'junktown.json',
    file: scenarioFile(
      'junktown.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/junktown.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kaalia-zenith-seeker.json',
    file: scenarioFile(
      'kaalia-zenith-seeker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kaalia-zenith-seeker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kabira-evangel.json',
    file: scenarioFile(
      'kabira-evangel.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/kabira-evangel.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kaervek-the-punisher.json',
    file: scenarioFile(
      'kaervek-the-punisher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kaervek-the-punisher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kaito-cunning-infiltrator.json',
    file: scenarioFile(
      'kaito-cunning-infiltrator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kaito-cunning-infiltrator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kalonian-hydra.json',
    file: scenarioFile(
      'kalonian-hydra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/kalonian-hydra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kambal-profiteering-mayor.json',
    file: scenarioFile(
      'kambal-profiteering-mayor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kambal-profiteering-mayor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kamiz-obscura-oculus.json',
    file: scenarioFile(
      'kamiz-obscura-oculus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kamiz-obscura-oculus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kappa-cannoneer.json',
    file: scenarioFile(
      'kappa-cannoneer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kappa-cannoneer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kari-zev-skyship-raider.json',
    file: scenarioFile(
      'kari-zev-skyship-raider.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kari-zev-skyship-raider.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'karmic-justice.json',
    file: scenarioFile(
      'karmic-justice.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/karmic-justice.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'karoo.json',
    file: scenarioFile(
      'karoo.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/karoo.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kasmina-enigmatic-mentor.json',
    file: scenarioFile(
      'kasmina-enigmatic-mentor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kasmina-enigmatic-mentor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kaza-roil-chaser.json',
    file: scenarioFile(
      'kaza-roil-chaser.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kaza-roil-chaser.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kederekt-parasite.json',
    file: scenarioFile(
      'kederekt-parasite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kederekt-parasite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'keen-eyed-curator.json',
    file: scenarioFile(
      'keen-eyed-curator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/keen-eyed-curator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'keep-safe.json',
    file: scenarioFile(
      'keep-safe.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/keep-safe.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kellan-the-kid.json',
    file: scenarioFile(
      'kellan-the-kid.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/kellan-the-kid.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kemba-kha-enduring.json',
    file: scenarioFile(
      'kemba-kha-enduring.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kemba-kha-enduring.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kenriths-transformation.json',
    file: scenarioFile(
      'kenriths-transformation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kenriths-transformation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kess-dissident-mage.json',
    file: scenarioFile(
      'kess-dissident-mage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kess-dissident-mage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kethek-crucible-goliath.json',
    file: scenarioFile(
      'kethek-crucible-goliath.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kethek-crucible-goliath.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'keys-to-the-house.json',
    file: scenarioFile(
      'keys-to-the-house.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/keys-to-the-house.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'khalni-heart-expedition.json',
    file: scenarioFile(
      'khalni-heart-expedition.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/khalni-heart-expedition.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kher-keep.json',
    file: scenarioFile(
      'kher-keep.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/kher-keep.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kheru-spellsnatcher.json',
    file: scenarioFile(
      'kheru-spellsnatcher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kheru-spellsnatcher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'khorvaths-fury.json',
    file: scenarioFile(
      'khorvaths-fury.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/khorvaths-fury.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kick-in-the-door.json',
    file: scenarioFile(
      'kick-in-the-door.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kick-in-the-door.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kid-loki.json',
    file: scenarioFile(
      'kid-loki.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/kid-loki.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'killing-wave.json',
    file: scenarioFile(
      'killing-wave.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/killing-wave.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kimahri-valiant-guardian.json',
    file: scenarioFile(
      'kimahri-valiant-guardian.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kimahri-valiant-guardian.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kindred-discovery.json',
    file: scenarioFile(
      'kindred-discovery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kindred-discovery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kindred-dominance.json',
    file: scenarioFile(
      'kindred-dominance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kindred-dominance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'king-macar-the-gold-cursed.json',
    file: scenarioFile(
      'king-macar-the-gold-cursed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/king-macar-the-gold-cursed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kinjallis-sunwing.json',
    file: scenarioFile(
      'kinjallis-sunwing.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kinjallis-sunwing.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kira-great-glass-spinner.json',
    file: scenarioFile(
      'kira-great-glass-spinner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kira-great-glass-spinner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kishla-skimmer.json',
    file: scenarioFile(
      'kishla-skimmer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/kishla-skimmer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kismet.json',
    file: scenarioFile(
      'kismet.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/kismet.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'kitesail-larcenist.json',
    file: scenarioFile(
      'kitesail-larcenist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kitesail-larcenist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'knight-errant-of-eos.json',
    file: scenarioFile(
      'knight-errant-of-eos.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/knight-errant-of-eos.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'knight-of-dusks-shadow.json',
    file: scenarioFile(
      'knight-of-dusks-shadow.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/knight-of-dusks-shadow.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'knight-of-new-alara.json',
    file: scenarioFile(
      'knight-of-new-alara.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/knight-of-new-alara.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'knollspine-dragon.json',
    file: scenarioFile(
      'knollspine-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/knollspine-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'knowledge-is-power.json',
    file: scenarioFile(
      'knowledge-is-power.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/knowledge-is-power.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kolaghan-the-storms-fury.json',
    file: scenarioFile(
      'kolaghan-the-storms-fury.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kolaghan-the-storms-fury.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kona-rescue-beastie.json',
    file: scenarioFile(
      'kona-rescue-beastie.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kona-rescue-beastie.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'koth-the-geomancer.json',
    file: scenarioFile(
      'koth-the-geomancer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/koth-the-geomancer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'krarks-thumb.json',
    file: scenarioFile(
      'krarks-thumb.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/krarks-thumb.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'krenko-baron-of-tin-street.json',
    file: scenarioFile(
      'krenko-baron-of-tin-street.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/krenko-baron-of-tin-street.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'krenko-mob-boss.json',
    file: scenarioFile(
      'krenko-mob-boss.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/krenko-mob-boss.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'krenkos-buzzcrusher.json',
    file: scenarioFile(
      'krenkos-buzzcrusher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/krenkos-buzzcrusher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'krile-baldesion.json',
    file: scenarioFile(
      'krile-baldesion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/krile-baldesion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'krrik-son-of-yawgmoth.json',
    file: scenarioFile(
      'krrik-son-of-yawgmoth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/krrik-son-of-yawgmoth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kwain-itinerant-meddler.json',
    file: scenarioFile(
      'kwain-itinerant-meddler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kwain-itinerant-meddler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kwende-pride-of-femeref.json',
    file: scenarioFile(
      'kwende-pride-of-femeref.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kwende-pride-of-femeref.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'kyler-sigardian-emissary.json',
    file: scenarioFile(
      'kyler-sigardian-emissary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/kyler-sigardian-emissary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'laboratory-maniac.json',
    file: scenarioFile(
      'laboratory-maniac.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/laboratory-maniac.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'languish.json',
    file: scenarioFile(
      'languish.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/languish.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'last-night-together.json',
    file: scenarioFile(
      'last-night-together.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/last-night-together.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lasting-tarfire.json',
    file: scenarioFile(
      'lasting-tarfire.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lasting-tarfire.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lathiel-the-bounteous-dawn.json',
    file: scenarioFile(
      'lathiel-the-bounteous-dawn.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lathiel-the-bounteous-dawn.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lattice-library.json',
    file: scenarioFile(
      'lattice-library.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lattice-library.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lavalanche.json',
    file: scenarioFile(
      'lavalanche.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lavalanche.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lavinia-of-the-tenth.json',
    file: scenarioFile(
      'lavinia-of-the-tenth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lavinia-of-the-tenth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lay-down-arms.json',
    file: scenarioFile(
      'lay-down-arms.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lay-down-arms.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lazav-dimir-mastermind.json',
    file: scenarioFile(
      'lazav-dimir-mastermind.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lazav-dimir-mastermind.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lazotep-quarry.json',
    file: scenarioFile(
      'lazotep-quarry.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lazotep-quarry.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'leadership-vacuum.json',
    file: scenarioFile(
      'leadership-vacuum.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/leadership-vacuum.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'leaf-crowned-elder.json',
    file: scenarioFile(
      'leaf-crowned-elder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/leaf-crowned-elder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'leapfrog.json',
    file: scenarioFile(
      'leapfrog.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/leapfrog.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'legate-lanius-caesars-ace.json',
    file: scenarioFile(
      'legate-lanius-caesars-ace.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/legate-lanius-caesars-ace.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'legion-loyalty.json',
    file: scenarioFile(
      'legion-loyalty.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/legion-loyalty.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'legions-initiative.json',
    file: scenarioFile(
      'legions-initiative.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/legions-initiative.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'legions-to-ashes.json',
    file: scenarioFile(
      'legions-to-ashes.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/legions-to-ashes.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lena-selfless-champion.json',
    file: scenarioFile(
      'lena-selfless-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lena-selfless-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'leonin-arbiter.json',
    file: scenarioFile(
      'leonin-arbiter.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/leonin-arbiter.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'leonin-shikari.json',
    file: scenarioFile(
      'leonin-shikari.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/leonin-shikari.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'leonin-warleader.json',
    file: scenarioFile(
      'leonin-warleader.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/leonin-warleader.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'leori-sparktouched-hunter.json',
    file: scenarioFile(
      'leori-sparktouched-hunter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/leori-sparktouched-hunter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lessons-from-life.json',
    file: scenarioFile(
      'lessons-from-life.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lessons-from-life.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lethal-scheme.json',
    file: scenarioFile(
      'lethal-scheme.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lethal-scheme.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'leveler.json',
    file: scenarioFile(
      'leveler.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/leveler.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lidless-gaze.json',
    file: scenarioFile(
      'lidless-gaze.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lidless-gaze.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'liege-of-the-tangle.json',
    file: scenarioFile(
      'liege-of-the-tangle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/liege-of-the-tangle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'life-from-the-loam.json',
    file: scenarioFile(
      'life-from-the-loam.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/life-from-the-loam.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lifes-finale.json',
    file: scenarioFile(
      'lifes-finale.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lifes-finale.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'light-paws-emperors-voice.json',
    file: scenarioFile(
      'light-paws-emperors-voice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/light-paws-emperors-voice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lightmine-field.json',
    file: scenarioFile(
      'lightmine-field.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lightmine-field.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lightning-army-of-one.json',
    file: scenarioFile(
      'lightning-army-of-one.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lightning-army-of-one.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lightning-security-sergeant.json',
    file: scenarioFile(
      'lightning-security-sergeant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lightning-security-sergeant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lightstall-inquisitor.json',
    file: scenarioFile(
      'lightstall-inquisitor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lightstall-inquisitor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'liliana-dreadhorde-general.json',
    file: scenarioFile(
      'liliana-dreadhorde-general.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/liliana-dreadhorde-general.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'liliana-the-repentant.json',
    file: scenarioFile(
      'liliana-the-repentant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/liliana-the-repentant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lily-bowen-raging-grandma.json',
    file: scenarioFile(
      'lily-bowen-raging-grandma.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lily-bowen-raging-grandma.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lim-duls-vault.json',
    file: scenarioFile(
      'lim-duls-vault.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lim-duls-vault.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lions-eye-diamond.json',
    file: scenarioFile(
      'lions-eye-diamond.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lions-eye-diamond.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'liquimetal-coating.json',
    file: scenarioFile(
      'liquimetal-coating.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/liquimetal-coating.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'littjara-mirrorlake.json',
    file: scenarioFile(
      'littjara-mirrorlake.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/littjara-mirrorlake.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'living-laser.json',
    file: scenarioFile(
      'living-laser.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/living-laser.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lizard-blades.json',
    file: scenarioFile(
      'lizard-blades.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lizard-blades.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lizard-connorss-curse.json',
    file: scenarioFile(
      'lizard-connorss-curse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lizard-connorss-curse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'loamcrafter-faun.json',
    file: scenarioFile(
      'loamcrafter-faun.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/loamcrafter-faun.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lobelia-sackville-baggins.json',
    file: scenarioFile(
      'lobelia-sackville-baggins.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lobelia-sackville-baggins.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'localized-destruction.json',
    file: scenarioFile(
      'localized-destruction.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/localized-destruction.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'locket-of-yesterdays.json',
    file: scenarioFile(
      'locket-of-yesterdays.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/locket-of-yesterdays.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'loki-god-of-mischief.json',
    file: scenarioFile(
      'loki-god-of-mischief.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/loki-god-of-mischief.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'long-river-lurker.json',
    file: scenarioFile(
      'long-river-lurker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/long-river-lurker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lookouts-dispersal.json',
    file: scenarioFile(
      'lookouts-dispersal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lookouts-dispersal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'loot-exuberant-explorer.json',
    file: scenarioFile(
      'loot-exuberant-explorer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/loot-exuberant-explorer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lord-of-atlantis.json',
    file: scenarioFile(
      'lord-of-atlantis.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lord-of-atlantis.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lord-of-the-void.json',
    file: scenarioFile(
      'lord-of-the-void.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lord-of-the-void.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lorthos-the-tidemaker.json',
    file: scenarioFile(
      'lorthos-the-tidemaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lorthos-the-tidemaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lost-to-legend.json',
    file: scenarioFile(
      'lost-to-legend.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lost-to-legend.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lotus-cobra.json',
    file: scenarioFile(
      'lotus-cobra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lotus-cobra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lotus-vale.json',
    file: scenarioFile(
      'lotus-vale.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lotus-vale.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lotuslight-dancers.json',
    file: scenarioFile(
      'lotuslight-dancers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lotuslight-dancers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'loxodon-gatekeeper.json',
    file: scenarioFile(
      'loxodon-gatekeeper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/loxodon-gatekeeper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'luck-bobblehead.json',
    file: scenarioFile(
      'luck-bobblehead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/luck-bobblehead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lucy-maclean-positively-armed.json',
    file: scenarioFile(
      'lucy-maclean-positively-armed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lucy-maclean-positively-armed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lumbering-megasloth.json',
    file: scenarioFile(
      'lumbering-megasloth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/lumbering-megasloth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'luminate-primordial.json',
    file: scenarioFile(
      'luminate-primordial.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/luminate-primordial.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'luminous-broodmoth.json',
    file: scenarioFile(
      'luminous-broodmoth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/luminous-broodmoth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'luminous-rebuke.json',
    file: scenarioFile(
      'luminous-rebuke.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/luminous-rebuke.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'lunar-insight.json',
    file: scenarioFile(
      'lunar-insight.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lunar-insight.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'lure.json',
    file: scenarioFile(
      'lure.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/lure.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'm-o-d-o-k.json',
    file: scenarioFile(
      'm-o-d-o-k.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/m-o-d-o-k.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'machine-gods-effigy.json',
    file: scenarioFile(
      'machine-gods-effigy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/machine-gods-effigy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'maddening-hex.json',
    file: scenarioFile(
      'maddening-hex.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/maddening-hex.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'maelstrom-nexus.json',
    file: scenarioFile(
      'maelstrom-nexus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/maelstrom-nexus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'maelstrom-pulse.json',
    file: scenarioFile(
      'maelstrom-pulse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/maelstrom-pulse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mages-contest.json',
    file: scenarioFile(
      'mages-contest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mages-contest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'magewrights-stone.json',
    file: scenarioFile(
      'magewrights-stone.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/magewrights-stone.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'magus-of-the-candelabra.json',
    file: scenarioFile(
      'magus-of-the-candelabra.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/magus-of-the-candelabra.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'majestic-genesis.json',
    file: scenarioFile(
      'majestic-genesis.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/majestic-genesis.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'majestic-heliopterus.json',
    file: scenarioFile(
      'majestic-heliopterus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/majestic-heliopterus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'make-an-example.json',
    file: scenarioFile(
      'make-an-example.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/make-an-example.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'make-your-own-luck.json',
    file: scenarioFile(
      'make-your-own-luck.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/make-your-own-luck.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'malboro.json',
    file: scenarioFile(
      'malboro.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/malboro.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'malcator-purity-overseer.json',
    file: scenarioFile(
      'malcator-purity-overseer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/malcator-purity-overseer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'malcolm-alluring-scoundrel.json',
    file: scenarioFile(
      'malcolm-alluring-scoundrel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/malcolm-alluring-scoundrel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mana-breach.json',
    file: scenarioFile(
      'mana-breach.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mana-breach.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mana-cannons.json',
    file: scenarioFile(
      'mana-cannons.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mana-cannons.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mana-echoes.json',
    file: scenarioFile(
      'mana-echoes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mana-echoes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mana-flare.json',
    file: scenarioFile(
      'mana-flare.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mana-flare.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mana-geyser.json',
    file: scenarioFile(
      'mana-geyser.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mana-geyser.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mana-reflection.json',
    file: scenarioFile(
      'mana-reflection.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mana-reflection.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mana-web.json',
    file: scenarioFile(
      'mana-web.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mana-web.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'manabond.json',
    file: scenarioFile(
      'manabond.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/manabond.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'manaform-hellkite.json',
    file: scenarioFile(
      'manaform-hellkite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/manaform-hellkite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'manglehorn.json',
    file: scenarioFile(
      'manglehorn.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/manglehorn.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'marauding-mako.json',
    file: scenarioFile(
      'marauding-mako.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/marauding-mako.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'march-from-velis-vel.json',
    file: scenarioFile(
      'march-from-velis-vel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/march-from-velis-vel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'marching-duodrone.json',
    file: scenarioFile(
      'marching-duodrone.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/marching-duodrone.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'marisi-breaker-of-the-coil.json',
    file: scenarioFile(
      'marisi-breaker-of-the-coil.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/marisi-breaker-of-the-coil.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mark-of-sakiko.json',
    file: scenarioFile(
      'mark-of-sakiko.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mark-of-sakiko.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'marshland-bloodcaster.json',
    file: scenarioFile(
      'marshland-bloodcaster.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/marshland-bloodcaster.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'martial-coup.json',
    file: scenarioFile(
      'martial-coup.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/martial-coup.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'martyrs-bond.json',
    file: scenarioFile(
      'martyrs-bond.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/martyrs-bond.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'martyrs-cause.json',
    file: scenarioFile(
      'martyrs-cause.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/martyrs-cause.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'marvin-murderous-mimic.json',
    file: scenarioFile(
      'marvin-murderous-mimic.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/marvin-murderous-mimic.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'masako-the-humorless.json',
    file: scenarioFile(
      'masako-the-humorless.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/masako-the-humorless.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mask-of-riddles.json',
    file: scenarioFile(
      'mask-of-riddles.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mask-of-riddles.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mask-of-the-schemer.json',
    file: scenarioFile(
      'mask-of-the-schemer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mask-of-the-schemer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'masked-vandal.json',
    file: scenarioFile(
      'masked-vandal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/masked-vandal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'maskwood-nexus.json',
    file: scenarioFile(
      'maskwood-nexus.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/maskwood-nexus.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mass-diminish.json',
    file: scenarioFile(
      'mass-diminish.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mass-diminish.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mass-manipulation.json',
    file: scenarioFile(
      'mass-manipulation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mass-manipulation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mass-mutiny.json',
    file: scenarioFile(
      'mass-mutiny.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mass-mutiny.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mass-polymorph.json',
    file: scenarioFile(
      'mass-polymorph.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mass-polymorph.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'massacre-girl.json',
    file: scenarioFile(
      'massacre-girl.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/massacre-girl.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'massacre-wurm.json',
    file: scenarioFile(
      'massacre-wurm.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/massacre-wurm.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'master-biomancer.json',
    file: scenarioFile(
      'master-biomancer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/master-biomancer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'master-chef.json',
    file: scenarioFile(
      'master-chef.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/master-chef.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'master-of-predicaments.json',
    file: scenarioFile(
      'master-of-predicaments.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/master-of-predicaments.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'master-of-the-pearl-trident.json',
    file: scenarioFile(
      'master-of-the-pearl-trident.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/master-of-the-pearl-trident.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'master-of-the-wild-hunt.json',
    file: scenarioFile(
      'master-of-the-wild-hunt.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/master-of-the-wild-hunt.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'match-the-odds.json',
    file: scenarioFile(
      'match-the-odds.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/match-the-odds.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mathas-fiend-seeker.json',
    file: scenarioFile(
      'mathas-fiend-seeker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mathas-fiend-seeker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mathemagics.json',
    file: scenarioFile(
      'mathemagics.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mathemagics.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mausoleum-wanderer.json',
    file: scenarioFile(
      'mausoleum-wanderer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mausoleum-wanderer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mazes-end.json',
    file: scenarioFile(
      'mazes-end.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mazes-end.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'medomai-the-ageless.json',
    file: scenarioFile(
      'medomai-the-ageless.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/medomai-the-ageless.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'megrim.json',
    file: scenarioFile(
      'megrim.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/megrim.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'meloku-the-clouded-mirror.json',
    file: scenarioFile(
      'meloku-the-clouded-mirror.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/meloku-the-clouded-mirror.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'memories-returning.json',
    file: scenarioFile(
      'memories-returning.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/memories-returning.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'memory-erosion.json',
    file: scenarioFile(
      'memory-erosion.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/memory-erosion.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'memory-jar.json',
    file: scenarioFile(
      'memory-jar.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/memory-jar.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'memory-lapse.json',
    file: scenarioFile(
      'memory-lapse.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/memory-lapse.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'memory-plunder.json',
    file: scenarioFile(
      'memory-plunder.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/memory-plunder.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'merciless-harlequin.json',
    file: scenarioFile(
      'merciless-harlequin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/merciless-harlequin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'merfolk-cave-diver.json',
    file: scenarioFile(
      'merfolk-cave-diver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/merfolk-cave-diver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'merrow-harbinger.json',
    file: scenarioFile(
      'merrow-harbinger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/merrow-harbinger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mesmeric-orb.json',
    file: scenarioFile(
      'mesmeric-orb.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mesmeric-orb.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'metallic-mimic.json',
    file: scenarioFile(
      'metallic-mimic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/metallic-mimic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'metalworker.json',
    file: scenarioFile(
      'metalworker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/metalworker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'metamorphosis.json',
    file: scenarioFile(
      'metamorphosis.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/metamorphosis.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'michelangelo.json',
    file: scenarioFile(
      'michelangelo.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/michelangelo.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'midnight-crusader-shuttle.json',
    file: scenarioFile(
      'midnight-crusader-shuttle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/midnight-crusader-shuttle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mikey-don-party-planners.json',
    file: scenarioFile(
      'mikey-don-party-planners.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mikey-don-party-planners.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'millikin.json',
    file: scenarioFile(
      'millikin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/millikin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'minas-morgul-dark-fortress.json',
    file: scenarioFile(
      'minas-morgul-dark-fortress.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/minas-morgul-dark-fortress.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mind-grind.json',
    file: scenarioFile(
      'mind-grind.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mind-grind.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mindblade-render.json',
    file: scenarioFile(
      'mindblade-render.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mindblade-render.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mindclaw-shaman.json',
    file: scenarioFile(
      'mindclaw-shaman.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mindclaw-shaman.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mindleech-mass.json',
    file: scenarioFile(
      'mindleech-mass.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mindleech-mass.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mindlink-mech.json',
    file: scenarioFile(
      'mindlink-mech.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mindlink-mech.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'minds-aglow.json',
    file: scenarioFile(
      'minds-aglow.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/minds-aglow.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'minds-desire.json',
    file: scenarioFile(
      'minds-desire.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/minds-desire.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'minions-return.json',
    file: scenarioFile(
      'minions-return.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/minions-return.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirri-the-cursed.json',
    file: scenarioFile(
      'mirri-the-cursed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mirri-the-cursed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirror-entity.json',
    file: scenarioFile(
      'mirror-entity.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mirror-entity.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirror-gallery.json',
    file: scenarioFile(
      'mirror-gallery.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mirror-gallery.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirror-march.json',
    file: scenarioFile(
      'mirror-march.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mirror-march.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirror-of-life-trapping.json',
    file: scenarioFile(
      'mirror-of-life-trapping.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mirror-of-life-trapping.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirror-shield.json',
    file: scenarioFile(
      'mirror-shield.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mirror-shield.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirrormind-crown.json',
    file: scenarioFile(
      'mirrormind-crown.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mirrormind-crown.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirrorshell-crab.json',
    file: scenarioFile(
      'mirrorshell-crab.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mirrorshell-crab.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mirrorwing-dragon.json',
    file: scenarioFile(
      'mirrorwing-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mirrorwing-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mishras-bauble.json',
    file: scenarioFile(
      'mishras-bauble.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mishras-bauble.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'misleading-signpost.json',
    file: scenarioFile(
      'misleading-signpost.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/misleading-signpost.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mission-briefing.json',
    file: scenarioFile(
      'mission-briefing.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mission-briefing.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mistbreath-elder.json',
    file: scenarioFile(
      'mistbreath-elder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mistbreath-elder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mister-negative.json',
    file: scenarioFile(
      'mister-negative.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mister-negative.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mistrise-village.json',
    file: scenarioFile(
      'mistrise-village.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mistrise-village.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mists-of-lorien.json',
    file: scenarioFile(
      'mists-of-lorien.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mists-of-lorien.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mithril-coat.json',
    file: scenarioFile(
      'mithril-coat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mithril-coat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mizzium-mortars.json',
    file: scenarioFile(
      'mizzium-mortars.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mizzium-mortars.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mizzix-replica-rider.json',
    file: scenarioFile(
      'mizzix-replica-rider.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mizzix-replica-rider.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mizzixs-mastery.json',
    file: scenarioFile(
      'mizzixs-mastery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mizzixs-mastery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mmmenon-the-right-hand.json',
    file: scenarioFile(
      'mmmenon-the-right-hand.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mmmenon-the-right-hand.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mnemonic-betrayal.json',
    file: scenarioFile(
      'mnemonic-betrayal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mnemonic-betrayal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mnemonic-deluge.json',
    file: scenarioFile(
      'mnemonic-deluge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mnemonic-deluge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mob-verdict.json',
    file: scenarioFile(
      'mob-verdict.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mob-verdict.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mockingbird.json',
    file: scenarioFile(
      'mockingbird.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mockingbird.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'model-of-unity.json',
    file: scenarioFile(
      'model-of-unity.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/model-of-unity.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'modify-memory.json',
    file: scenarioFile(
      'modify-memory.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/modify-memory.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mog-moogle-warrior.json',
    file: scenarioFile(
      'mog-moogle-warrior.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mog-moogle-warrior.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mogg-assassin.json',
    file: scenarioFile(
      'mogg-assassin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mogg-assassin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mogg-infestation.json',
    file: scenarioFile(
      'mogg-infestation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mogg-infestation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'molecule-man.json',
    file: scenarioFile(
      'molecule-man.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/molecule-man.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'molt-tender.json',
    file: scenarioFile(
      'molt-tender.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/molt-tender.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'molten-duplication.json',
    file: scenarioFile(
      'molten-duplication.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/molten-duplication.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'monastery-swiftspear.json',
    file: scenarioFile(
      'monastery-swiftspear.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/monastery-swiftspear.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'monkey-cage.json',
    file: scenarioFile(
      'monkey-cage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/monkey-cage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'monstrosity-of-the-lake.json',
    file: scenarioFile(
      'monstrosity-of-the-lake.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/monstrosity-of-the-lake.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'monstrous-onslaught.json',
    file: scenarioFile(
      'monstrous-onslaught.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/monstrous-onslaught.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'monstrous-rage.json',
    file: scenarioFile(
      'monstrous-rage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/monstrous-rage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'moonmist.json',
    file: scenarioFile(
      'moonmist.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/moonmist.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'moonshadow.json',
    file: scenarioFile(
      'moonshadow.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/moonshadow.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'moonsilver-key.json',
    file: scenarioFile(
      'moonsilver-key.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/moonsilver-key.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'moonstone-harbinger.json',
    file: scenarioFile(
      'moonstone-harbinger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/moonstone-harbinger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'moonstone-harsh-mistress.json',
    file: scenarioFile(
      'moonstone-harsh-mistress.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/moonstone-harsh-mistress.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'moorland-haunt.json',
    file: scenarioFile(
      'moorland-haunt.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/moorland-haunt.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'morcants-loyalist.json',
    file: scenarioFile(
      'morcants-loyalist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/morcants-loyalist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'moria-scavenger.json',
    file: scenarioFile(
      'moria-scavenger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/moria-scavenger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mortality-spear.json',
    file: scenarioFile(
      'mortality-spear.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mortality-spear.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mosswood-dreadknight.json',
    file: scenarioFile(
      'mosswood-dreadknight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mosswood-dreadknight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'motivated-pony.json',
    file: scenarioFile(
      'motivated-pony.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/motivated-pony.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mount-doom.json',
    file: scenarioFile(
      'mount-doom.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mount-doom.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mouth-of-ronom.json',
    file: scenarioFile(
      'mouth-of-ronom.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mouth-of-ronom.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mowu-loyal-companion.json',
    file: scenarioFile(
      'mowu-loyal-companion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mowu-loyal-companion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mox-diamond.json',
    file: scenarioFile(
      'mox-diamond.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mox-diamond.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mr-foxglove.json',
    file: scenarioFile(
      'mr-foxglove.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mr-foxglove.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'muddle-the-mixture.json',
    file: scenarioFile(
      'muddle-the-mixture.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/muddle-the-mixture.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mulldrifter.json',
    file: scenarioFile(
      'mulldrifter.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mulldrifter.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'muraganda-petroglyphs.json',
    file: scenarioFile(
      'muraganda-petroglyphs.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/muraganda-petroglyphs.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'murderous-rider.json',
    file: scenarioFile(
      'murderous-rider.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/murderous-rider.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'murmuration.json',
    file: scenarioFile(
      'murmuration.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/murmuration.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'muscle-sliver.json',
    file: scenarioFile(
      'muscle-sliver.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/muscle-sliver.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mushroom-watchdogs.json',
    file: scenarioFile(
      'mushroom-watchdogs.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mushroom-watchdogs.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mutable-explorer.json',
    file: scenarioFile(
      'mutable-explorer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mutable-explorer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mutalith-vortex-beast.json',
    file: scenarioFile(
      'mutalith-vortex-beast.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mutalith-vortex-beast.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mutational-advantage.json',
    file: scenarioFile(
      'mutational-advantage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mutational-advantage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mutavault.json',
    file: scenarioFile(
      'mutavault.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mutavault.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mycoloth.json',
    file: scenarioFile(
      'mycoloth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/mycoloth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mycosynth-golem.json',
    file: scenarioFile(
      'mycosynth-golem.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mycosynth-golem.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'myr-convert.json',
    file: scenarioFile(
      'myr-convert.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/myr-convert.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'myr-retriever.json',
    file: scenarioFile(
      'myr-retriever.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/myr-retriever.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'myr-superion.json',
    file: scenarioFile(
      'myr-superion.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/myr-superion.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'mysterio-master-of-illusion.json',
    file: scenarioFile(
      'mysterio-master-of-illusion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mysterio-master-of-illusion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mysterious-stranger.json',
    file: scenarioFile(
      'mysterious-stranger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mysterious-stranger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mystical-teachings.json',
    file: scenarioFile(
      'mystical-teachings.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mystical-teachings.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mythos-of-nethroi.json',
    file: scenarioFile(
      'mythos-of-nethroi.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mythos-of-nethroi.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'mythos-of-snapdax.json',
    file: scenarioFile(
      'mythos-of-snapdax.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/mythos-of-snapdax.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'naga-fleshcrafter.json',
    file: scenarioFile(
      'naga-fleshcrafter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/naga-fleshcrafter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nahiris-lithoforming.json',
    file: scenarioFile(
      'nahiris-lithoforming.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nahiris-lithoforming.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nahiris-resolve.json',
    file: scenarioFile(
      'nahiris-resolve.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nahiris-resolve.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nalfeshnee.json',
    file: scenarioFile(
      'nalfeshnee.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nalfeshnee.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nantuko-vigilante.json',
    file: scenarioFile(
      'nantuko-vigilante.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nantuko-vigilante.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'narci-fable-singer.json',
    file: scenarioFile(
      'narci-fable-singer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/narci-fable-singer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'narnam-renegade.json',
    file: scenarioFile(
      'narnam-renegade.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/narnam-renegade.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'narset-enlightened-master.json',
    file: scenarioFile(
      'narset-enlightened-master.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/narset-enlightened-master.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nasty-end.json',
    file: scenarioFile(
      'nasty-end.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nasty-end.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'natures-claim.json',
    file: scenarioFile(
      'natures-claim.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/natures-claim.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nazgul-battle-mace.json',
    file: scenarioFile(
      'nazgul-battle-mace.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nazgul-battle-mace.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'necroduality.json',
    file: scenarioFile(
      'necroduality.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/necroduality.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'necromantic-selection.json',
    file: scenarioFile(
      'necromantic-selection.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/necromantic-selection.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'necrotic-ooze.json',
    file: scenarioFile(
      'necrotic-ooze.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/necrotic-ooze.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'needle-drop.json',
    file: scenarioFile(
      'needle-drop.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/needle-drop.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'neera-wild-mage.json',
    file: scenarioFile(
      'neera-wild-mage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/neera-wild-mage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'neheb-dreadhorde-champion.json',
    file: scenarioFile(
      'neheb-dreadhorde-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/neheb-dreadhorde-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nemata-primeval-warden.json',
    file: scenarioFile(
      'nemata-primeval-warden.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nemata-primeval-warden.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'neoform.json',
    file: scenarioFile(
      'neoform.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/neoform.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nephalia-academy.json',
    file: scenarioFile(
      'nephalia-academy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nephalia-academy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nerd-rage.json',
    file: scenarioFile(
      'nerd-rage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nerd-rage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'neriv-crackling-vanguard.json',
    file: scenarioFile(
      'neriv-crackling-vanguard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/neriv-crackling-vanguard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nest-invader.json',
    file: scenarioFile(
      'nest-invader.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nest-invader.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nest-of-scarabs.json',
    file: scenarioFile(
      'nest-of-scarabs.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nest-of-scarabs.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nesting-grounds.json',
    file: scenarioFile(
      'nesting-grounds.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nesting-grounds.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nettle-guard.json',
    file: scenarioFile(
      'nettle-guard.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nettle-guard.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nettling-nuisance.json',
    file: scenarioFile(
      'nettling-nuisance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nettling-nuisance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'neverwinter-hydra.json',
    file: scenarioFile(
      'neverwinter-hydra.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/neverwinter-hydra.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nevinyrrals-disk.json',
    file: scenarioFile(
      'nevinyrrals-disk.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nevinyrrals-disk.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'new-perspectives.json',
    file: scenarioFile(
      'new-perspectives.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/new-perspectives.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'new-way-forward.json',
    file: scenarioFile(
      'new-way-forward.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/new-way-forward.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nexos.json',
    file: scenarioFile(
      'nexos.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nexos.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nexus-of-becoming.json',
    file: scenarioFile(
      'nexus-of-becoming.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nexus-of-becoming.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nexus-of-fate.json',
    file: scenarioFile(
      'nexus-of-fate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nexus-of-fate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'neyali-suns-vanguard.json',
    file: scenarioFile(
      'neyali-suns-vanguard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/neyali-suns-vanguard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nezahal-primal-tide.json',
    file: scenarioFile(
      'nezahal-primal-tide.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nezahal-primal-tide.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nico-minoru-runaway.json',
    file: scenarioFile(
      'nico-minoru-runaway.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nico-minoru-runaway.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'night-soil.json',
    file: scenarioFile(
      'night-soil.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/night-soil.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nightmare-shepherd.json',
    file: scenarioFile(
      'nightmare-shepherd.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nightmare-shepherd.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nightshade-harvester.json',
    file: scenarioFile(
      'nightshade-harvester.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nightshade-harvester.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nissa-leyline-tamer.json',
    file: scenarioFile(
      'nissa-leyline-tamer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nissa-leyline-tamer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'niv-mizzet-ghost-counsel.json',
    file: scenarioFile(
      'niv-mizzet-ghost-counsel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/niv-mizzet-ghost-counsel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'niv-mizzet-visionary.json',
    file: scenarioFile(
      'niv-mizzet-visionary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/niv-mizzet-visionary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'no-mercy.json',
    file: scenarioFile(
      'no-mercy.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/no-mercy.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'noble-hierarch.json',
    file: scenarioFile(
      'noble-hierarch.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/noble-hierarch.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'norika-yamazaki-the-poet.json',
    file: scenarioFile(
      'norika-yamazaki-the-poet.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/norika-yamazaki-the-poet.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'norin-swift-survivalist.json',
    file: scenarioFile(
      'norin-swift-survivalist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/norin-swift-survivalist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'norin-the-wary.json',
    file: scenarioFile(
      'norin-the-wary.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/norin-the-wary.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'not-dead-after-all.json',
    file: scenarioFile(
      'not-dead-after-all.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/not-dead-after-all.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'notion-thief.json',
    file: scenarioFile(
      'notion-thief.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/notion-thief.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nowhere-to-run.json',
    file: scenarioFile(
      'nowhere-to-run.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nowhere-to-run.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'noxious-assault.json',
    file: scenarioFile(
      'noxious-assault.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/noxious-assault.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'noxious-gearhulk.json',
    file: scenarioFile(
      'noxious-gearhulk.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/noxious-gearhulk.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'null-rod.json',
    file: scenarioFile(
      'null-rod.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/null-rod.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'nyleas-colossus.json',
    file: scenarioFile(
      'nyleas-colossus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/nyleas-colossus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'nyx-lotus.json',
    file: scenarioFile(
      'nyx-lotus.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/nyx-lotus.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'o-kagachi-vengeful-kami.json',
    file: scenarioFile(
      'o-kagachi-vengeful-kami.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/o-kagachi-vengeful-kami.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'o-naginata.json',
    file: scenarioFile(
      'o-naginata.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/o-naginata.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'oaka-traveling-merchant.json',
    file: scenarioFile(
      'oaka-traveling-merchant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/oaka-traveling-merchant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'oath-of-gideon.json',
    file: scenarioFile(
      'oath-of-gideon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/oath-of-gideon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'oath-of-teferi.json',
    file: scenarioFile(
      'oath-of-teferi.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/oath-of-teferi.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'oathkeeper-takenos-daisho.json',
    file: scenarioFile(
      'oathkeeper-takenos-daisho.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/oathkeeper-takenos-daisho.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ob-nixilis-reignited.json',
    file: scenarioFile(
      'ob-nixilis-reignited.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ob-nixilis-reignited.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'obeka-brute-chronologist.json',
    file: scenarioFile(
      'obeka-brute-chronologist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/obeka-brute-chronologist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'obeka-splitter-of-seconds.json',
    file: scenarioFile(
      'obeka-splitter-of-seconds.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/obeka-splitter-of-seconds.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'oblation.json',
    file: scenarioFile(
      'oblation.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/oblation.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'oblivion-sower.json',
    file: scenarioFile(
      'oblivion-sower.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/oblivion-sower.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'oblivion-stone.json',
    file: scenarioFile(
      'oblivion-stone.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/oblivion-stone.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'obsessive-search.json',
    file: scenarioFile(
      'obsessive-search.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/obsessive-search.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'obzedat-ghost-council.json',
    file: scenarioFile(
      'obzedat-ghost-council.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/obzedat-ghost-council.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'occult-epiphany.json',
    file: scenarioFile(
      'occult-epiphany.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/occult-epiphany.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ochre-jelly.json',
    file: scenarioFile(
      'ochre-jelly.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ochre-jelly.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'odric-lunarch-marshal.json',
    file: scenarioFile(
      'odric-lunarch-marshal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/odric-lunarch-marshal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'odric-master-tactician.json',
    file: scenarioFile(
      'odric-master-tactician.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/odric-master-tactician.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'offer-immortality.json',
    file: scenarioFile(
      'offer-immortality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/offer-immortality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'oketra-the-true.json',
    file: scenarioFile(
      'oketra-the-true.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/oketra-the-true.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'old-rutstein.json',
    file: scenarioFile(
      'old-rutstein.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/old-rutstein.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'olivia-crimson-bride.json',
    file: scenarioFile(
      'olivia-crimson-bride.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/olivia-crimson-bride.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'olivia-mobilized-for-war.json',
    file: scenarioFile(
      'olivia-mobilized-for-war.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/olivia-mobilized-for-war.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'omega-heartless-evolution.json',
    file: scenarioFile(
      'omega-heartless-evolution.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/omega-heartless-evolution.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ominous-cemetery.json',
    file: scenarioFile(
      'ominous-cemetery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ominous-cemetery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ominous-harvest.json',
    file: scenarioFile(
      'ominous-harvest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ominous-harvest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'omniscience.json',
    file: scenarioFile(
      'omniscience.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/omniscience.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ondu-spiritdancer.json',
    file: scenarioFile(
      'ondu-spiritdancer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ondu-spiritdancer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'oona-queen-of-the-fae.json',
    file: scenarioFile(
      'oona-queen-of-the-fae.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/oona-queen-of-the-fae.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'open-into-wonder.json',
    file: scenarioFile(
      'open-into-wonder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/open-into-wonder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'open-the-vaults.json',
    file: scenarioFile(
      'open-the-vaults.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/open-the-vaults.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ophiomancer.json',
    file: scenarioFile(
      'ophiomancer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ophiomancer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'opportunistic-dragon.json',
    file: scenarioFile(
      'opportunistic-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/opportunistic-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'orcish-bowmasters.json',
    file: scenarioFile(
      'orcish-bowmasters.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/orcish-bowmasters.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ori-plate-stacker.json',
    file: scenarioFile(
      'ori-plate-stacker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ori-plate-stacker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'oriq-loremage.json',
    file: scenarioFile(
      'oriq-loremage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/oriq-loremage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'oroku-saki-shredder-rising.json',
    file: scenarioFile(
      'oroku-saki-shredder-rising.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/oroku-saki-shredder-rising.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'orzhov-advokist.json',
    file: scenarioFile(
      'orzhov-advokist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/orzhov-advokist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'oscorp-industries.json',
    file: scenarioFile(
      'oscorp-industries.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/oscorp-industries.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'osgir-the-reconstructor.json',
    file: scenarioFile(
      'osgir-the-reconstructor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/osgir-the-reconstructor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'osseous-sticktwister.json',
    file: scenarioFile(
      'osseous-sticktwister.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/osseous-sticktwister.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'osteomancer-adept.json',
    file: scenarioFile(
      'osteomancer-adept.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/osteomancer-adept.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'otherworldly-journey.json',
    file: scenarioFile(
      'otherworldly-journey.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/otherworldly-journey.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'otterball-antics.json',
    file: scenarioFile(
      'otterball-antics.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/otterball-antics.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'oubliette.json',
    file: scenarioFile(
      'oubliette.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/oubliette.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ouroboroid.json',
    file: scenarioFile(
      'ouroboroid.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ouroboroid.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'outrageous-robbery.json',
    file: scenarioFile(
      'outrageous-robbery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/outrageous-robbery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'overabundance.json',
    file: scenarioFile(
      'overabundance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/overabundance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'overburden.json',
    file: scenarioFile(
      'overburden.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/overburden.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'overlord-of-the-mistmoors.json',
    file: scenarioFile(
      'overlord-of-the-mistmoors.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/overlord-of-the-mistmoors.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'overmaster.json',
    file: scenarioFile(
      'overmaster.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/overmaster.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'overprotect.json',
    file: scenarioFile(
      'overprotect.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/overprotect.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'oversimplify.json',
    file: scenarioFile(
      'oversimplify.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/oversimplify.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'oversold-cemetery.json',
    file: scenarioFile(
      'oversold-cemetery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/oversold-cemetery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'overwhelming-remorse.json',
    file: scenarioFile(
      'overwhelming-remorse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/overwhelming-remorse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'overwrite-the-multiverse.json',
    file: scenarioFile(
      'overwrite-the-multiverse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/overwrite-the-multiverse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'owlbear-cub.json',
    file: scenarioFile(
      'owlbear-cub.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/owlbear-cub.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'owlin-spiralmancer.json',
    file: scenarioFile(
      'owlin-spiralmancer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/owlin-spiralmancer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ox-drover.json',
    file: scenarioFile(
      'ox-drover.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ox-drover.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pack-leader.json',
    file: scenarioFile(
      'pack-leader.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pack-leader.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pact-of-negation.json',
    file: scenarioFile(
      'pact-of-negation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pact-of-negation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pain-distributor.json',
    file: scenarioFile(
      'pain-distributor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pain-distributor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'painful-truths.json',
    file: scenarioFile(
      'painful-truths.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/painful-truths.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pains-reward.json',
    file: scenarioFile(
      'pains-reward.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pains-reward.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pair-o-dice-lost.json',
    file: scenarioFile(
      'pair-o-dice-lost.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pair-o-dice-lost.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'palantir-of-orthanc.json',
    file: scenarioFile(
      'palantir-of-orthanc.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/palantir-of-orthanc.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pandemonium.json',
    file: scenarioFile(
      'pandemonium.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pandemonium.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'panther-habit.json',
    file: scenarioFile(
      'panther-habit.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/panther-habit.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'papalymo-totolymo.json',
    file: scenarioFile(
      'papalymo-totolymo.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/papalymo-totolymo.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'paradox-haze.json',
    file: scenarioFile(
      'paradox-haze.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/paradox-haze.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'paradoxical-outcome.json',
    file: scenarioFile(
      'paradoxical-outcome.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/paradoxical-outcome.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'paranormal-analyst.json',
    file: scenarioFile(
      'paranormal-analyst.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/paranormal-analyst.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pariah.json',
    file: scenarioFile(
      'pariah.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pariah.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'parker-luck.json',
    file: scenarioFile(
      'parker-luck.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/parker-luck.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'part-the-waterveil.json',
    file: scenarioFile(
      'part-the-waterveil.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/part-the-waterveil.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'path-of-the-animist.json',
    file: scenarioFile(
      'path-of-the-animist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/path-of-the-animist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'path-to-exile.json',
    file: scenarioFile(
      'path-to-exile.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/path-to-exile.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'patrolling-peacemaker.json',
    file: scenarioFile(
      'patrolling-peacemaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/patrolling-peacemaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pearl-of-wisdom.json',
    file: scenarioFile(
      'pearl-of-wisdom.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pearl-of-wisdom.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'peer-pressure.json',
    file: scenarioFile(
      'peer-pressure.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/peer-pressure.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'peerless-samurai.json',
    file: scenarioFile(
      'peerless-samurai.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/peerless-samurai.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pelakka-predation.json',
    file: scenarioFile(
      'pelakka-predation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pelakka-predation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'penance.json',
    file: scenarioFile(
      'penance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/penance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pendelhaven.json',
    file: scenarioFile(
      'pendelhaven.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pendelhaven.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pentad-prism.json',
    file: scenarioFile(
      'pentad-prism.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pentad-prism.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'perception-bobblehead.json',
    file: scenarioFile(
      'perception-bobblehead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/perception-bobblehead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'perennation.json',
    file: scenarioFile(
      'perennation.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/perennation.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'perforating-artist.json',
    file: scenarioFile(
      'perforating-artist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/perforating-artist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'perimeter-captain.json',
    file: scenarioFile(
      'perimeter-captain.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/perimeter-captain.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'permission-denied.json',
    file: scenarioFile(
      'permission-denied.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/permission-denied.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pernicious-deed.json',
    file: scenarioFile(
      'pernicious-deed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pernicious-deed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'perpetual-timepiece.json',
    file: scenarioFile(
      'perpetual-timepiece.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/perpetual-timepiece.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'perplexing-chimera.json',
    file: scenarioFile(
      'perplexing-chimera.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/perplexing-chimera.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'persistent-specimen.json',
    file: scenarioFile(
      'persistent-specimen.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/persistent-specimen.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pest-infestation.json',
    file: scenarioFile(
      'pest-infestation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pest-infestation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pestilence.json',
    file: scenarioFile(
      'pestilence.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pestilence.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'phabine-bosss-confidant.json',
    file: scenarioFile(
      'phabine-bosss-confidant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phabine-bosss-confidant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phantasmal-image.json',
    file: scenarioFile(
      'phantasmal-image.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phantasmal-image.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phantom-train.json',
    file: scenarioFile(
      'phantom-train.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/phantom-train.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'phelia-exuberant-shepherd.json',
    file: scenarioFile(
      'phelia-exuberant-shepherd.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phelia-exuberant-shepherd.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phoenix-chick.json',
    file: scenarioFile(
      'phoenix-chick.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/phoenix-chick.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'phyresis-outbreak.json',
    file: scenarioFile(
      'phyresis-outbreak.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phyresis-outbreak.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phyrexian-awakening.json',
    file: scenarioFile(
      'phyrexian-awakening.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phyrexian-awakening.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phyrexian-dreadnought.json',
    file: scenarioFile(
      'phyrexian-dreadnought.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phyrexian-dreadnought.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phyrexian-metamorph.json',
    file: scenarioFile(
      'phyrexian-metamorph.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phyrexian-metamorph.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phyrexian-negator.json',
    file: scenarioFile(
      'phyrexian-negator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phyrexian-negator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phyrexian-obliterator.json',
    file: scenarioFile(
      'phyrexian-obliterator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phyrexian-obliterator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phyrexian-soulgorger.json',
    file: scenarioFile(
      'phyrexian-soulgorger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phyrexian-soulgorger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phyrexian-vindicator.json',
    file: scenarioFile(
      'phyrexian-vindicator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/phyrexian-vindicator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'phytotitan.json',
    file: scenarioFile(
      'phytotitan.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/phytotitan.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pia-aether-ascetic.json',
    file: scenarioFile(
      'pia-aether-ascetic.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pia-aether-ascetic.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pia-nalaar-consul-of-revival.json',
    file: scenarioFile(
      'pia-nalaar-consul-of-revival.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pia-nalaar-consul-of-revival.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pias-revolution.json',
    file: scenarioFile(
      'pias-revolution.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pias-revolution.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pili-pala.json',
    file: scenarioFile(
      'pili-pala.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pili-pala.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pink-horror.json',
    file: scenarioFile(
      'pink-horror.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pink-horror.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pippin-guard-of-the-citadel.json',
    file: scenarioFile(
      'pippin-guard-of-the-citadel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pippin-guard-of-the-citadel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pirs-whim.json',
    file: scenarioFile(
      'pirs-whim.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pirs-whim.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pixie-guide.json',
    file: scenarioFile(
      'pixie-guide.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pixie-guide.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'plague-of-vermin.json',
    file: scenarioFile(
      'plague-of-vermin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/plague-of-vermin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'plaguecrafter.json',
    file: scenarioFile(
      'plaguecrafter.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/plaguecrafter.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'planar-genesis.json',
    file: scenarioFile(
      'planar-genesis.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/planar-genesis.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'planar-nexus.json',
    file: scenarioFile(
      'planar-nexus.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/planar-nexus.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'planetarium-of-wan-shi-tong.json',
    file: scenarioFile(
      'planetarium-of-wan-shi-tong.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/planetarium-of-wan-shi-tong.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'plargg-and-nassari.json',
    file: scenarioFile(
      'plargg-and-nassari.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/plargg-and-nassari.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'plasm-capture.json',
    file: scenarioFile(
      'plasm-capture.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/plasm-capture.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'platinum-emperion.json',
    file: scenarioFile(
      'platinum-emperion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/platinum-emperion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'play-with-fire.json',
    file: scenarioFile(
      'play-with-fire.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/play-with-fire.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'plea-for-power.json',
    file: scenarioFile(
      'plea-for-power.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/plea-for-power.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'plumb-the-forbidden.json',
    file: scenarioFile(
      'plumb-the-forbidden.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/plumb-the-forbidden.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'plunge-into-winter.json',
    file: scenarioFile(
      'plunge-into-winter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/plunge-into-winter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'poetic-ingenuity.json',
    file: scenarioFile(
      'poetic-ingenuity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/poetic-ingenuity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'polymorph.json',
    file: scenarioFile(
      'polymorph.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/polymorph.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'portal-mage.json',
    file: scenarioFile(
      'portal-mage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/portal-mage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'portent-of-calamity.json',
    file: scenarioFile(
      'portent-of-calamity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/portent-of-calamity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'possession-engine.json',
    file: scenarioFile(
      'possession-engine.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/possession-engine.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'possibility-storm.json',
    file: scenarioFile(
      'possibility-storm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/possibility-storm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'potioners-trove.json',
    file: scenarioFile(
      'potioners-trove.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/potioners-trove.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'power-sink.json',
    file: scenarioFile(
      'power-sink.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/power-sink.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'power-surge.json',
    file: scenarioFile(
      'power-surge.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/power-surge.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'powerbalance.json',
    file: scenarioFile(
      'powerbalance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/powerbalance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pox.json',
    file: scenarioFile(
      'pox.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pox.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'praetors-grasp.json',
    file: scenarioFile(
      'praetors-grasp.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/praetors-grasp.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pre-war-formalwear.json',
    file: scenarioFile(
      'pre-war-formalwear.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pre-war-formalwear.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'predator-ooze.json',
    file: scenarioFile(
      'predator-ooze.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/predator-ooze.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'predators-hour.json',
    file: scenarioFile(
      'predators-hour.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/predators-hour.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'preston-the-vanisher.json',
    file: scenarioFile(
      'preston-the-vanisher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/preston-the-vanisher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'price-of-glory.json',
    file: scenarioFile(
      'price-of-glory.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/price-of-glory.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'price-of-progress.json',
    file: scenarioFile(
      'price-of-progress.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/price-of-progress.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'priest-of-forgotten-gods.json',
    file: scenarioFile(
      'priest-of-forgotten-gods.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/priest-of-forgotten-gods.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'priest-of-the-blessed-graf.json',
    file: scenarioFile(
      'priest-of-the-blessed-graf.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/priest-of-the-blessed-graf.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'primal-adversary.json',
    file: scenarioFile(
      'primal-adversary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/primal-adversary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'primal-surge.json',
    file: scenarioFile(
      'primal-surge.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/primal-surge.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'primeval-protector.json',
    file: scenarioFile(
      'primeval-protector.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/primeval-protector.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'prisoners-dilemma.json',
    file: scenarioFile(
      'prisoners-dilemma.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/prisoners-dilemma.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'profane-transfusion.json',
    file: scenarioFile(
      'profane-transfusion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/profane-transfusion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'professional-face-breaker.json',
    file: scenarioFile(
      'professional-face-breaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/professional-face-breaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'progenitors-icon.json',
    file: scenarioFile(
      'progenitors-icon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/progenitors-icon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'promise-of-aclazotz-foul-rebirth.json',
    file: scenarioFile(
      'promise-of-aclazotz-foul-rebirth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/promise-of-aclazotz-foul-rebirth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'prosperous-bandit.json',
    file: scenarioFile(
      'prosperous-bandit.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/prosperous-bandit.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'prosthetic-injector.json',
    file: scenarioFile(
      'prosthetic-injector.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/prosthetic-injector.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'protean-hulk.json',
    file: scenarioFile(
      'protean-hulk.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/protean-hulk.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'protection-magic.json',
    file: scenarioFile(
      'protection-magic.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/protection-magic.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'protection-racket.json',
    file: scenarioFile(
      'protection-racket.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/protection-racket.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'prowlers-helm.json',
    file: scenarioFile(
      'prowlers-helm.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/prowlers-helm.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'psychic-spiral.json',
    file: scenarioFile(
      'psychic-spiral.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/psychic-spiral.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'public-enemy.json',
    file: scenarioFile(
      'public-enemy.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/public-enemy.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pucas-covenant.json',
    file: scenarioFile(
      'pucas-covenant.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pucas-covenant.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pugnacious-hammerskull.json',
    file: scenarioFile(
      'pugnacious-hammerskull.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pugnacious-hammerskull.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pull-from-eternity.json',
    file: scenarioFile(
      'pull-from-eternity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pull-from-eternity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'pupu-ufo.json',
    file: scenarioFile(
      'pupu-ufo.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pupu-ufo.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pyre-of-heroes.json',
    file: scenarioFile(
      'pyre-of-heroes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/pyre-of-heroes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'pyromancers-goggles.json',
    file: scenarioFile(
      'pyromancers-goggles.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/pyromancers-goggles.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'quartzwood-crasher.json',
    file: scenarioFile(
      'quartzwood-crasher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/quartzwood-crasher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'quest-for-renewal.json',
    file: scenarioFile(
      'quest-for-renewal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/quest-for-renewal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'quickling.json',
    file: scenarioFile(
      'quickling.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/quickling.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'quiet-speculation.json',
    file: scenarioFile(
      'quiet-speculation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/quiet-speculation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'quistis-trepe.json',
    file: scenarioFile(
      'quistis-trepe.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/quistis-trepe.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rabid-bite.json',
    file: scenarioFile(
      'rabid-bite.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rabid-bite.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'radagast-of-rhosgobel.json',
    file: scenarioFile(
      'radagast-of-rhosgobel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/radagast-of-rhosgobel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'radagast-the-brown.json',
    file: scenarioFile(
      'radagast-the-brown.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/radagast-the-brown.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'radiant-lotus.json',
    file: scenarioFile(
      'radiant-lotus.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/radiant-lotus.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'radiant-performer.json',
    file: scenarioFile(
      'radiant-performer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/radiant-performer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'raffine-scheming-seer.json',
    file: scenarioFile(
      'raffine-scheming-seer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/raffine-scheming-seer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ragavan-nimble-pilferer.json',
    file: scenarioFile(
      'ragavan-nimble-pilferer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ragavan-nimble-pilferer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'raid-bombardment.json',
    file: scenarioFile(
      'raid-bombardment.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/raid-bombardment.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rain-of-filth.json',
    file: scenarioFile(
      'rain-of-filth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rain-of-filth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rain-of-riches.json',
    file: scenarioFile(
      'rain-of-riches.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rain-of-riches.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rakdos-patron-of-chaos.json',
    file: scenarioFile(
      'rakdos-patron-of-chaos.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rakdos-patron-of-chaos.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rally-the-ancestors.json',
    file: scenarioFile(
      'rally-the-ancestors.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rally-the-ancestors.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ram-through.json',
    file: scenarioFile(
      'ram-through.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ram-through.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ramos-dragon-engine.json',
    file: scenarioFile(
      'ramos-dragon-engine.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ramos-dragon-engine.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rampaging-ceratops.json',
    file: scenarioFile(
      'rampaging-ceratops.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rampaging-ceratops.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rampaging-war-mammoth.json',
    file: scenarioFile(
      'rampaging-war-mammoth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rampaging-war-mammoth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rampaging-yao-guai.json',
    file: scenarioFile(
      'rampaging-yao-guai.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rampaging-yao-guai.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ramses-assassin-lord.json',
    file: scenarioFile(
      'ramses-assassin-lord.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ramses-assassin-lord.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rancid-rats.json',
    file: scenarioFile(
      'rancid-rats.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rancid-rats.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rashmi-eternities-crafter.json',
    file: scenarioFile(
      'rashmi-eternities-crafter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rashmi-eternities-crafter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rat-out.json',
    file: scenarioFile(
      'rat-out.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rat-out.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ratcatcher.json',
    file: scenarioFile(
      'ratcatcher.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ratcatcher.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rattleback-apothecary.json',
    file: scenarioFile(
      'rattleback-apothecary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rattleback-apothecary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'raven-eagle.json',
    file: scenarioFile(
      'raven-eagle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/raven-eagle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'raven-of-fell-omens.json',
    file: scenarioFile(
      'raven-of-fell-omens.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/raven-of-fell-omens.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'razorlash-transmogrant.json',
    file: scenarioFile(
      'razorlash-transmogrant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/razorlash-transmogrant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'razortrap-gorge.json',
    file: scenarioFile(
      'razortrap-gorge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/razortrap-gorge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'read-the-runes.json',
    file: scenarioFile(
      'read-the-runes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/read-the-runes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reality-smasher.json',
    file: scenarioFile(
      'reality-smasher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reality-smasher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'realmwalker.json',
    file: scenarioFile(
      'realmwalker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/realmwalker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reap-the-past.json',
    file: scenarioFile(
      'reap-the-past.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reap-the-past.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reap.json',
    file: scenarioFile(
      'reap.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reap.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reassembling-skeleton.json',
    file: scenarioFile(
      'reassembling-skeleton.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reassembling-skeleton.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reckless-blaze.json',
    file: scenarioFile(
      'reckless-blaze.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reckless-blaze.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reckless-crew.json',
    file: scenarioFile(
      'reckless-crew.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reckless-crew.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reckless-handling.json',
    file: scenarioFile(
      'reckless-handling.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reckless-handling.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reckless-impulse.json',
    file: scenarioFile(
      'reckless-impulse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reckless-impulse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reckoner-bankbuster.json',
    file: scenarioFile(
      'reckoner-bankbuster.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reckoner-bankbuster.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reconnaissance.json',
    file: scenarioFile(
      'reconnaissance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reconnaissance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'red-hulk.json',
    file: scenarioFile(
      'red-hulk.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/red-hulk.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'red-suns-twilight.json',
    file: scenarioFile(
      'red-suns-twilight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/red-suns-twilight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'redemption-choir.json',
    file: scenarioFile(
      'redemption-choir.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/redemption-choir.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'redoubled-stormsinger.json',
    file: scenarioFile(
      'redoubled-stormsinger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/redoubled-stormsinger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reed-richards-smartest-man.json',
    file: scenarioFile(
      'reed-richards-smartest-man.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reed-richards-smartest-man.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reflector-mage.json',
    file: scenarioFile(
      'reflector-mage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reflector-mage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'refurbished-familiar.json',
    file: scenarioFile(
      'refurbished-familiar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/refurbished-familiar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'regal-sliver.json',
    file: scenarioFile(
      'regal-sliver.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/regal-sliver.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reinterpret.json',
    file: scenarioFile(
      'reinterpret.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reinterpret.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reiver-demon.json',
    file: scenarioFile(
      'reiver-demon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reiver-demon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rejoin-the-fight.json',
    file: scenarioFile(
      'rejoin-the-fight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rejoin-the-fight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'release-to-memory.json',
    file: scenarioFile(
      'release-to-memory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/release-to-memory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'release-to-the-wind.json',
    file: scenarioFile(
      'release-to-the-wind.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/release-to-the-wind.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'relentless-assault.json',
    file: scenarioFile(
      'relentless-assault.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/relentless-assault.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'relic-retriever.json',
    file: scenarioFile(
      'relic-retriever.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/relic-retriever.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'remorseful-cleric.json',
    file: scenarioFile(
      'remorseful-cleric.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/remorseful-cleric.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'render-silent.json',
    file: scenarioFile(
      'render-silent.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/render-silent.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rendmaw-creaking-nest.json',
    file: scenarioFile(
      'rendmaw-creaking-nest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rendmaw-creaking-nest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'renegade-silent.json',
    file: scenarioFile(
      'renegade-silent.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/renegade-silent.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reno-and-rude.json',
    file: scenarioFile(
      'reno-and-rude.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/reno-and-rude.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rent-is-due.json',
    file: scenarioFile(
      'rent-is-due.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rent-is-due.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'repeal.json',
    file: scenarioFile(
      'repeal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/repeal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'repeated-reverberation.json',
    file: scenarioFile(
      'repeated-reverberation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/repeated-reverberation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'repercussion.json',
    file: scenarioFile(
      'repercussion.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/repercussion.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'repulsive-mutation.json',
    file: scenarioFile(
      'repulsive-mutation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/repulsive-mutation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'requiem-monolith.json',
    file: scenarioFile(
      'requiem-monolith.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/requiem-monolith.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rescue-from-the-underworld.json',
    file: scenarioFile(
      'rescue-from-the-underworld.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rescue-from-the-underworld.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'resculpt.json',
    file: scenarioFile(
      'resculpt.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/resculpt.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'research-the-deep.json',
    file: scenarioFile(
      'research-the-deep.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/research-the-deep.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reservoir-kraken.json',
    file: scenarioFile(
      'reservoir-kraken.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reservoir-kraken.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'resolute-archangel.json',
    file: scenarioFile(
      'resolute-archangel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/resolute-archangel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'resplendent-marshal.json',
    file: scenarioFile(
      'resplendent-marshal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/resplendent-marshal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'retether.json',
    file: scenarioFile(
      'retether.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/retether.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'retraced-image.json',
    file: scenarioFile(
      'retraced-image.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/retraced-image.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'retraction-helix.json',
    file: scenarioFile(
      'retraction-helix.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/retraction-helix.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'retribution-of-the-ancients.json',
    file: scenarioFile(
      'retribution-of-the-ancients.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/retribution-of-the-ancients.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'retrofitted-transmogrant.json',
    file: scenarioFile(
      'retrofitted-transmogrant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/retrofitted-transmogrant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'return-the-past.json',
    file: scenarioFile(
      'return-the-past.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/return-the-past.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'return-to-dust.json',
    file: scenarioFile(
      'return-to-dust.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/return-to-dust.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'reunion-of-the-house.json',
    file: scenarioFile(
      'reunion-of-the-house.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reunion-of-the-house.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'reverse-the-sands.json',
    file: scenarioFile(
      'reverse-the-sands.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/reverse-the-sands.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rhinos-rampage.json',
    file: scenarioFile(
      'rhinos-rampage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rhinos-rampage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rhonas-the-indomitable.json',
    file: scenarioFile(
      'rhonas-the-indomitable.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rhonas-the-indomitable.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'riddles-in-the-dark.json',
    file: scenarioFile(
      'riddles-in-the-dark.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/riddles-in-the-dark.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ride-down.json',
    file: scenarioFile(
      'ride-down.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ride-down.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'riders-of-gavony.json',
    file: scenarioFile(
      'riders-of-gavony.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/riders-of-gavony.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'riders-of-rohan.json',
    file: scenarioFile(
      'riders-of-rohan.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/riders-of-rohan.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rift-elemental.json',
    file: scenarioFile(
      'rift-elemental.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rift-elemental.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'riftstone-portal.json',
    file: scenarioFile(
      'riftstone-portal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/riftstone-portal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'riftsweeper.json',
    file: scenarioFile(
      'riftsweeper.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/riftsweeper.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rings-of-brighthearth.json',
    file: scenarioFile(
      'rings-of-brighthearth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rings-of-brighthearth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ringsight.json',
    file: scenarioFile(
      'ringsight.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ringsight.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rip-spawn-hunter.json',
    file: scenarioFile(
      'rip-spawn-hunter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rip-spawn-hunter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ripjaw-raptor.json',
    file: scenarioFile(
      'ripjaw-raptor.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ripjaw-raptor.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ripples-of-potential.json',
    file: scenarioFile(
      'ripples-of-potential.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ripples-of-potential.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ripples-of-undeath.json',
    file: scenarioFile(
      'ripples-of-undeath.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ripples-of-undeath.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rise-and-shine.json',
    file: scenarioFile(
      'rise-and-shine.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rise-and-shine.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rise-from-the-grave.json',
    file: scenarioFile(
      'rise-from-the-grave.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rise-from-the-grave.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rise-of-the-witch-king.json',
    file: scenarioFile(
      'rise-of-the-witch-king.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rise-of-the-witch-king.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rite-of-passage.json',
    file: scenarioFile(
      'rite-of-passage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rite-of-passage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'river-of-tears.json',
    file: scenarioFile(
      'river-of-tears.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/river-of-tears.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rivers-rebuke.json',
    file: scenarioFile(
      'rivers-rebuke.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rivers-rebuke.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'roamers-routine.json',
    file: scenarioFile(
      'roamers-routine.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/roamers-routine.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'roar-of-resistance.json',
    file: scenarioFile(
      'roar-of-resistance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/roar-of-resistance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'robber-of-the-rich.json',
    file: scenarioFile(
      'robber-of-the-rich.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/robber-of-the-rich.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'robe-of-stars.json',
    file: scenarioFile(
      'robe-of-stars.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/robe-of-stars.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rockslide-sorcerer.json',
    file: scenarioFile(
      'rockslide-sorcerer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rockslide-sorcerer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'role-reversal.json',
    file: scenarioFile(
      'role-reversal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/role-reversal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rootpath-purifier.json',
    file: scenarioFile(
      'rootpath-purifier.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rootpath-purifier.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rootweaver-druid.json',
    file: scenarioFile(
      'rootweaver-druid.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rootweaver-druid.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rot-hulk.json',
    file: scenarioFile(
      'rot-hulk.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rot-hulk.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rout.json',
    file: scenarioFile(
      'rout.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rout.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rowdy-research.json',
    file: scenarioFile(
      'rowdy-research.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rowdy-research.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ruby-medallion.json',
    file: scenarioFile(
      'ruby-medallion.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ruby-medallion.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rug-of-smothering.json',
    file: scenarioFile(
      'rug-of-smothering.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rug-of-smothering.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ruinous-intrusion.json',
    file: scenarioFile(
      'ruinous-intrusion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ruinous-intrusion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ruins-of-oran-rief.json',
    file: scenarioFile(
      'ruins-of-oran-rief.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ruins-of-oran-rief.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rumbleweed.json',
    file: scenarioFile(
      'rumbleweed.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rumbleweed.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'run-away-together.json',
    file: scenarioFile(
      'run-away-together.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/run-away-together.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rundvelt-hordemaster.json',
    file: scenarioFile(
      'rundvelt-hordemaster.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rundvelt-hordemaster.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'runic-armasaur.json',
    file: scenarioFile(
      'runic-armasaur.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/runic-armasaur.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'rush-of-inspiration-crackling-falls.json',
    file: scenarioFile(
      'rush-of-inspiration-crackling-falls.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/rush-of-inspiration-crackling-falls.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'rushed-rebirth.json',
    file: scenarioFile(
      'rushed-rebirth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/rushed-rebirth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sacred-cat.json',
    file: scenarioFile(
      'sacred-cat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sacred-cat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sadistic-shell-game.json',
    file: scenarioFile(
      'sadistic-shell-game.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sadistic-shell-game.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'safe-passage.json',
    file: scenarioFile(
      'safe-passage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/safe-passage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'saffi-eriksdotter.json',
    file: scenarioFile(
      'saffi-eriksdotter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/saffi-eriksdotter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sage-of-the-skies.json',
    file: scenarioFile(
      'sage-of-the-skies.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sage-of-the-skies.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'saheeli-sublime-artificer.json',
    file: scenarioFile(
      'saheeli-sublime-artificer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/saheeli-sublime-artificer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'saiba-cryptomancer.json',
    file: scenarioFile(
      'saiba-cryptomancer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/saiba-cryptomancer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sail-into-the-west.json',
    file: scenarioFile(
      'sail-into-the-west.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sail-into-the-west.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'samurais-katana.json',
    file: scenarioFile(
      'samurais-katana.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/samurais-katana.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'samut-tyrant-of-naktamun.json',
    file: scenarioFile(
      'samut-tyrant-of-naktamun.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/samut-tyrant-of-naktamun.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'samut-vizier-of-naktamun.json',
    file: scenarioFile(
      'samut-vizier-of-naktamun.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/samut-vizier-of-naktamun.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'samwise-gamgee.json',
    file: scenarioFile(
      'samwise-gamgee.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/samwise-gamgee.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sanctuary-warden.json',
    file: scenarioFile(
      'sanctuary-warden.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sanctuary-warden.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sandstone-oracle.json',
    file: scenarioFile(
      'sandstone-oracle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sandstone-oracle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sanguine-bond.json',
    file: scenarioFile(
      'sanguine-bond.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sanguine-bond.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sapling-of-colfenor.json',
    file: scenarioFile(
      'sapling-of-colfenor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sapling-of-colfenor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'saproling-symbiosis.json',
    file: scenarioFile(
      'saproling-symbiosis.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/saproling-symbiosis.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sardian-avenger.json',
    file: scenarioFile(
      'sardian-avenger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sardian-avenger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sarkhan-dragon-ascendant.json',
    file: scenarioFile(
      'sarkhan-dragon-ascendant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sarkhan-dragon-ascendant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sarkhan-unbroken.json',
    file: scenarioFile(
      'sarkhan-unbroken.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sarkhan-unbroken.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sarulf-realm-eater.json',
    file: scenarioFile(
      'sarulf-realm-eater.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sarulf-realm-eater.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'satya-aetherflux-genius.json',
    file: scenarioFile(
      'satya-aetherflux-genius.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/satya-aetherflux-genius.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'satyr-wayfinder.json',
    file: scenarioFile(
      'satyr-wayfinder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/satyr-wayfinder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sauron-the-necromancer.json',
    file: scenarioFile(
      'sauron-the-necromancer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sauron-the-necromancer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'savage-summoning.json',
    file: scenarioFile(
      'savage-summoning.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/savage-summoning.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'saved-by-the-shell.json',
    file: scenarioFile(
      'saved-by-the-shell.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/saved-by-the-shell.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'savor-the-moment.json',
    file: scenarioFile(
      'savor-the-moment.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/savor-the-moment.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'saw-in-half.json',
    file: scenarioFile(
      'saw-in-half.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/saw-in-half.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scale-the-heights.json',
    file: scenarioFile(
      'scale-the-heights.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scale-the-heights.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scapeshift.json',
    file: scenarioFile(
      'scapeshift.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scapeshift.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scarblades-malice.json',
    file: scenarioFile(
      'scarblades-malice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scarblades-malice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scarlet-witch-chaotic-avenger.json',
    file: scenarioFile(
      'scarlet-witch-chaotic-avenger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scarlet-witch-chaotic-avenger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scattering-stroke.json',
    file: scenarioFile(
      'scattering-stroke.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scattering-stroke.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scavenged-brawler.json',
    file: scenarioFile(
      'scavenged-brawler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scavenged-brawler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scheming-aspirant.json',
    file: scenarioFile(
      'scheming-aspirant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scheming-aspirant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scholar-of-new-horizons.json',
    file: scenarioFile(
      'scholar-of-new-horizons.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scholar-of-new-horizons.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scholarship-sponsor.json',
    file: scenarioFile(
      'scholarship-sponsor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scholarship-sponsor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scion-of-darkness.json',
    file: scenarioFile(
      'scion-of-darkness.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scion-of-darkness.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scion-of-draco.json',
    file: scenarioFile(
      'scion-of-draco.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scion-of-draco.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scion-of-halaster.json',
    file: scenarioFile(
      'scion-of-halaster.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scion-of-halaster.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scion-of-the-ur-dragon.json',
    file: scenarioFile(
      'scion-of-the-ur-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scion-of-the-ur-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scorn-blade-berserker.json',
    file: scenarioFile(
      'scorn-blade-berserker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scorn-blade-berserker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scourge-of-fleets.json',
    file: scenarioFile(
      'scourge-of-fleets.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scourge-of-fleets.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scrabbling-claws.json',
    file: scenarioFile(
      'scrabbling-claws.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scrabbling-claws.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scrambleverse.json',
    file: scenarioFile(
      'scrambleverse.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scrambleverse.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scrap-mastery.json',
    file: scenarioFile(
      'scrap-mastery.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scrap-mastery.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scrap-trawler.json',
    file: scenarioFile(
      'scrap-trawler.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scrap-trawler.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scrap-welder.json',
    file: scenarioFile(
      'scrap-welder.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scrap-welder.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'screaming-nemesis.json',
    file: scenarioFile(
      'screaming-nemesis.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/screaming-nemesis.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scroll-of-fate.json',
    file: scenarioFile(
      'scroll-of-fate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scroll-of-fate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scroll-rack.json',
    file: scenarioFile(
      'scroll-rack.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scroll-rack.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scrounging-bandar.json',
    file: scenarioFile(
      'scrounging-bandar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scrounging-bandar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'scrying-sheets.json',
    file: scenarioFile(
      'scrying-sheets.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scrying-sheets.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scuttlemutt.json',
    file: scenarioFile(
      'scuttlemutt.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/scuttlemutt.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'scytheclaw-raptor.json',
    file: scenarioFile(
      'scytheclaw-raptor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/scytheclaw-raptor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'search-for-glory.json',
    file: scenarioFile(
      'search-for-glory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/search-for-glory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'searslicer-goblin.json',
    file: scenarioFile(
      'searslicer-goblin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/searslicer-goblin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'seasons-past.json',
    file: scenarioFile(
      'seasons-past.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/seasons-past.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'secluded-starforge.json',
    file: scenarioFile(
      'secluded-starforge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/secluded-starforge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'second-harvest.json',
    file: scenarioFile(
      'second-harvest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/second-harvest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'second-sunrise.json',
    file: scenarioFile(
      'second-sunrise.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/second-sunrise.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'secret-salvage.json',
    file: scenarioFile(
      'secret-salvage.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/secret-salvage.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'secret-tunnel.json',
    file: scenarioFile(
      'secret-tunnel.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/secret-tunnel.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'secrets-of-the-dead.json',
    file: scenarioFile(
      'secrets-of-the-dead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/secrets-of-the-dead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'see-the-truth.json',
    file: scenarioFile(
      'see-the-truth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/see-the-truth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'seedborn-muse.json',
    file: scenarioFile(
      'seedborn-muse.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/seedborn-muse.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'seers-sundial.json',
    file: scenarioFile(
      'seers-sundial.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/seers-sundial.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'seize-the-spotlight.json',
    file: scenarioFile(
      'seize-the-spotlight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/seize-the-spotlight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sejiri-steppe.json',
    file: scenarioFile(
      'sejiri-steppe.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sejiri-steppe.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'selective-obliteration.json',
    file: scenarioFile(
      'selective-obliteration.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/selective-obliteration.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'selfless-safewright.json',
    file: scenarioFile(
      'selfless-safewright.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/selfless-safewright.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'selfless-savior.json',
    file: scenarioFile(
      'selfless-savior.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/selfless-savior.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'selvala-explorer-returned.json',
    file: scenarioFile(
      'selvala-explorer-returned.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/selvala-explorer-returned.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'selvalas-stampede.json',
    file: scenarioFile(
      'selvalas-stampede.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/selvalas-stampede.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'semesters-end.json',
    file: scenarioFile(
      'semesters-end.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/semesters-end.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sensational-spider-man.json',
    file: scenarioFile(
      'sensational-spider-man.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sensational-spider-man.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sentinel-tower.json',
    file: scenarioFile(
      'sentinel-tower.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sentinel-tower.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'serpent-of-yawning-depths.json',
    file: scenarioFile(
      'serpent-of-yawning-depths.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/serpent-of-yawning-depths.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'serra-avenger.json',
    file: scenarioFile(
      'serra-avenger.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/serra-avenger.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'serra-paragon.json',
    file: scenarioFile(
      'serra-paragon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/serra-paragon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'servant-of-the-stinger.json',
    file: scenarioFile(
      'servant-of-the-stinger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/servant-of-the-stinger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'seton-krosan-protector.json',
    file: scenarioFile(
      'seton-krosan-protector.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/seton-krosan-protector.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'settle-the-wreckage.json',
    file: scenarioFile(
      'settle-the-wreckage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/settle-the-wreckage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sevinnes-reclamation.json',
    file: scenarioFile(
      'sevinnes-reclamation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sevinnes-reclamation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadow-kin.json',
    file: scenarioFile(
      'shadow-kin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shadow-kin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadow-of-mortality.json',
    file: scenarioFile(
      'shadow-of-mortality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shadow-of-mortality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadow-of-the-enemy.json',
    file: scenarioFile(
      'shadow-of-the-enemy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shadow-of-the-enemy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadow-of-the-grave.json',
    file: scenarioFile(
      'shadow-of-the-grave.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shadow-of-the-grave.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadow-rift.json',
    file: scenarioFile(
      'shadow-rift.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shadow-rift.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadow-sliver.json',
    file: scenarioFile(
      'shadow-sliver.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shadow-sliver.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadowblood-ridge.json',
    file: scenarioFile(
      'shadowblood-ridge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shadowblood-ridge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadowmage-infiltrator.json',
    file: scenarioFile(
      'shadowmage-infiltrator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shadowmage-infiltrator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shadowspear.json',
    file: scenarioFile(
      'shadowspear.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shadowspear.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shakedown-heavy.json',
    file: scenarioFile(
      'shakedown-heavy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shakedown-heavy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shalai-and-hallar.json',
    file: scenarioFile(
      'shalai-and-hallar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shalai-and-hallar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shalai-voice-of-plenty.json',
    file: scenarioFile(
      'shalai-voice-of-plenty.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shalai-voice-of-plenty.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shallow-grave.json',
    file: scenarioFile(
      'shallow-grave.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shallow-grave.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shanid-sleepers-scourge.json',
    file: scenarioFile(
      'shanid-sleepers-scourge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shanid-sleepers-scourge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shao-jun.json',
    file: scenarioFile(
      'shao-jun.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shao-jun.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shapesharer.json',
    file: scenarioFile(
      'shapesharer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shapesharer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shared-animosity.json',
    file: scenarioFile(
      'shared-animosity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shared-animosity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shatterskull-smashing.json',
    file: scenarioFile(
      'shatterskull-smashing.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shatterskull-smashing.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shellshock.json',
    file: scenarioFile(
      'shellshock.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shellshock.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shelob-child-of-ungoliant.json',
    file: scenarioFile(
      'shelob-child-of-ungoliant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shelob-child-of-ungoliant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shelter.json',
    file: scenarioFile(
      'shelter.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shelter.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shield-broker.json',
    file: scenarioFile(
      'shield-broker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shield-broker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shielding-plax.json',
    file: scenarioFile(
      'shielding-plax.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/shielding-plax.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'shifting-sliver.json',
    file: scenarioFile(
      'shifting-sliver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shifting-sliver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shizo-deaths-storehouse.json',
    file: scenarioFile(
      'shizo-deaths-storehouse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shizo-deaths-storehouse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'show-and-tell.json',
    file: scenarioFile(
      'show-and-tell.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/show-and-tell.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'showstopping-surprise.json',
    file: scenarioFile(
      'showstopping-surprise.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/showstopping-surprise.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'shriekwood-devourer.json',
    file: scenarioFile(
      'shriekwood-devourer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/shriekwood-devourer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sibylline-soothsayer.json',
    file: scenarioFile(
      'sibylline-soothsayer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sibylline-soothsayer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sidequest-catch-a-fish.json',
    file: scenarioFile(
      'sidequest-catch-a-fish.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sidequest-catch-a-fish.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sidequest-play-blitzball-world-champion-celestial-weapon.json',
    file: scenarioFile(
      'sidequest-play-blitzball-world-champion-celestial-weapon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sidequest-play-blitzball-world-champion-celestial-weapon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sidewinder-sliver.json',
    file: scenarioFile(
      'sidewinder-sliver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sidewinder-sliver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sidisi-brood-tyrant.json',
    file: scenarioFile(
      'sidisi-brood-tyrant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sidisi-brood-tyrant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sidisi-regent-of-the-mire.json',
    file: scenarioFile(
      'sidisi-regent-of-the-mire.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sidisi-regent-of-the-mire.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'siege-behemoth.json',
    file: scenarioFile(
      'siege-behemoth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/siege-behemoth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sigarda-host-of-herons.json',
    file: scenarioFile(
      'sigarda-host-of-herons.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sigarda-host-of-herons.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sigardas-vanguard.json',
    file: scenarioFile(
      'sigardas-vanguard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sigardas-vanguard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sigiled-sword-of-valeron.json',
    file: scenarioFile(
      'sigiled-sword-of-valeron.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sigiled-sword-of-valeron.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'signal-the-clans.json',
    file: scenarioFile(
      'signal-the-clans.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/signal-the-clans.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'silence.json',
    file: scenarioFile(
      'silence.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/silence.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'silhana-ledgewalker.json',
    file: scenarioFile(
      'silhana-ledgewalker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/silhana-ledgewalker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'silumgar-the-drifting-death.json',
    file: scenarioFile(
      'silumgar-the-drifting-death.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/silumgar-the-drifting-death.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'silver-scrutiny.json',
    file: scenarioFile(
      'silver-scrutiny.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/silver-scrutiny.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'silvergill-adept.json',
    file: scenarioFile(
      'silvergill-adept.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/silvergill-adept.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'silverquill-lecturer.json',
    file: scenarioFile(
      'silverquill-lecturer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/silverquill-lecturer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'silverquill-the-disputant.json',
    file: scenarioFile(
      'silverquill-the-disputant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/silverquill-the-disputant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'simian-spirit-guide.json',
    file: scenarioFile(
      'simian-spirit-guide.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/simian-spirit-guide.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'simic-growth-chamber.json',
    file: scenarioFile(
      'simic-growth-chamber.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/simic-growth-chamber.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sin-prodder.json',
    file: scenarioFile(
      'sin-prodder.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sin-prodder.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'single-combat.json',
    file: scenarioFile(
      'single-combat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/single-combat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sinister-concierge.json',
    file: scenarioFile(
      'sinister-concierge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sinister-concierge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sinister-waltz.json',
    file: scenarioFile(
      'sinister-waltz.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sinister-waltz.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'siphon-insight.json',
    file: scenarioFile(
      'siphon-insight.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/siphon-insight.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sire-of-seven-deaths.json',
    file: scenarioFile(
      'sire-of-seven-deaths.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sire-of-seven-deaths.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sister-hospitaller.json',
    file: scenarioFile(
      'sister-hospitaller.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sister-hospitaller.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sister-of-silence.json',
    file: scenarioFile(
      'sister-of-silence.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sister-of-silence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'skeleton-key.json',
    file: scenarioFile(
      'skeleton-key.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/skeleton-key.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'skola-grovedancer.json',
    file: scenarioFile(
      'skola-grovedancer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/skola-grovedancer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'skullcrack.json',
    file: scenarioFile(
      'skullcrack.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/skullcrack.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'skullwinder.json',
    file: scenarioFile(
      'skullwinder.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/skullwinder.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'skyskipper-duo.json',
    file: scenarioFile(
      'skyskipper-duo.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/skyskipper-duo.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'slaughter-the-strong.json',
    file: scenarioFile(
      'slaughter-the-strong.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/slaughter-the-strong.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sledge-class-seedship.json',
    file: scenarioFile(
      'sledge-class-seedship.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sledge-class-seedship.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sleep.json',
    file: scenarioFile(
      'sleep.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sleep.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'slice-from-the-shadows.json',
    file: scenarioFile(
      'slice-from-the-shadows.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/slice-from-the-shadows.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'slickshot-show-off.json',
    file: scenarioFile(
      'slickshot-show-off.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/slickshot-show-off.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'slippery-bogbonder.json',
    file: scenarioFile(
      'slippery-bogbonder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/slippery-bogbonder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'slitherwisp.json',
    file: scenarioFile(
      'slitherwisp.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/slitherwisp.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sliver-hive.json',
    file: scenarioFile(
      'sliver-hive.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sliver-hive.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'slumbering-trudge.json',
    file: scenarioFile(
      'slumbering-trudge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/slumbering-trudge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sly-instigator.json',
    file: scenarioFile(
      'sly-instigator.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sly-instigator.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'smallpox.json',
    file: scenarioFile(
      'smallpox.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/smallpox.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'smaug-the-impenetrable.json',
    file: scenarioFile(
      'smaug-the-impenetrable.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/smaug-the-impenetrable.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'smell-fear.json',
    file: scenarioFile(
      'smell-fear.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/smell-fear.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'smite-the-deathless.json',
    file: scenarioFile(
      'smite-the-deathless.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/smite-the-deathless.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'smoke-spirits-aid.json',
    file: scenarioFile(
      'smoke-spirits-aid.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/smoke-spirits-aid.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'smoldering-egg.json',
    file: scenarioFile(
      'smoldering-egg.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/smoldering-egg.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'smugglers-buggy.json',
    file: scenarioFile(
      'smugglers-buggy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/smugglers-buggy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'snapcaster-mage.json',
    file: scenarioFile(
      'snapcaster-mage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/snapcaster-mage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sneak-attack.json',
    file: scenarioFile(
      'sneak-attack.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sneak-attack.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'snort.json',
    file: scenarioFile(
      'snort.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/snort.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'songcrafter-mage.json',
    file: scenarioFile(
      'songcrafter-mage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/songcrafter-mage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sorceresss-schemes.json',
    file: scenarioFile(
      'sorceresss-schemes.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sorceresss-schemes.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sorin-the-mirthless.json',
    file: scenarioFile(
      'sorin-the-mirthless.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sorin-the-mirthless.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'soul-conduit.json',
    file: scenarioFile(
      'soul-conduit.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/soul-conduit.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'soul-partition.json',
    file: scenarioFile(
      'soul-partition.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/soul-partition.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'soulbright-flamekin.json',
    file: scenarioFile(
      'soulbright-flamekin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/soulbright-flamekin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'soulfire-eruption.json',
    file: scenarioFile(
      'soulfire-eruption.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/soulfire-eruption.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'souls-attendant.json',
    file: scenarioFile(
      'souls-attendant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/souls-attendant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sovereign-okinec-ahau.json',
    file: scenarioFile(
      'sovereign-okinec-ahau.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sovereign-okinec-ahau.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sp-dr-piloted-by-peni.json',
    file: scenarioFile(
      'sp-dr-piloted-by-peni.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sp-dr-piloted-by-peni.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spark-of-creativity.json',
    file: scenarioFile(
      'spark-of-creativity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spark-of-creativity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spear-of-heliod.json',
    file: scenarioFile(
      'spear-of-heliod.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spear-of-heliod.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spectra-ward.json',
    file: scenarioFile(
      'spectra-ward.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spectra-ward.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'spectral-arcanist.json',
    file: scenarioFile(
      'spectral-arcanist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spectral-arcanist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spectral-denial.json',
    file: scenarioFile(
      'spectral-denial.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spectral-denial.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spectral-searchlight.json',
    file: scenarioFile(
      'spectral-searchlight.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spectral-searchlight.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spectral-steel.json',
    file: scenarioFile(
      'spectral-steel.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spectral-steel.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'spell-swindle.json',
    file: scenarioFile(
      'spell-swindle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spell-swindle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'spellskite.json',
    file: scenarioFile(
      'spellskite.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spellskite.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'spellstutter-sprite.json',
    file: scenarioFile(
      'spellstutter-sprite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spellstutter-sprite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spelltwine.json',
    file: scenarioFile(
      'spelltwine.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spelltwine.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sphere-of-safety.json',
    file: scenarioFile(
      'sphere-of-safety.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sphere-of-safety.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sphinx-ambassador.json',
    file: scenarioFile(
      'sphinx-ambassador.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sphinx-ambassador.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sphinx-of-the-second-sun.json',
    file: scenarioFile(
      'sphinx-of-the-second-sun.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sphinx-of-the-second-sun.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sphinxs-tutelage.json',
    file: scenarioFile(
      'sphinxs-tutelage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sphinxs-tutelage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spider-man-web-slinger.json',
    file: scenarioFile(
      'spider-man-web-slinger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spider-man-web-slinger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spider-woman-stunning-savior.json',
    file: scenarioFile(
      'spider-woman-stunning-savior.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spider-woman-stunning-savior.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spirit-link.json',
    file: scenarioFile(
      'spirit-link.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spirit-link.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'spirit-of-resilience.json',
    file: scenarioFile(
      'spirit-of-resilience.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spirit-of-resilience.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spirit-of-the-labyrinth.json',
    file: scenarioFile(
      'spirit-of-the-labyrinth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spirit-of-the-labyrinth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spiteful-visions.json',
    file: scenarioFile(
      'spiteful-visions.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spiteful-visions.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'splendid-reclamation.json',
    file: scenarioFile(
      'splendid-reclamation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/splendid-reclamation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'splinter-twin.json',
    file: scenarioFile(
      'splinter-twin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/splinter-twin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'splinters-technique.json',
    file: scenarioFile(
      'splinters-technique.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/splinters-technique.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spreading-seas.json',
    file: scenarioFile(
      'spreading-seas.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spreading-seas.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'springheart-nantuko.json',
    file: scenarioFile(
      'springheart-nantuko.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/springheart-nantuko.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'springjack-pasture.json',
    file: scenarioFile(
      'springjack-pasture.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/springjack-pasture.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spry-and-mighty.json',
    file: scenarioFile(
      'spry-and-mighty.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/spry-and-mighty.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'spy-network.json',
    file: scenarioFile(
      'spy-network.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spy-network.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'spyglass-siren.json',
    file: scenarioFile(
      'spyglass-siren.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/spyglass-siren.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'squee-goblin-nabob.json',
    file: scenarioFile(
      'squee-goblin-nabob.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/squee-goblin-nabob.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'squee-the-immortal.json',
    file: scenarioFile(
      'squee-the-immortal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/squee-the-immortal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'squees-revenge.json',
    file: scenarioFile(
      'squees-revenge.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/squees-revenge.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stab-wound.json',
    file: scenarioFile(
      'stab-wound.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stab-wound.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'standstill.json',
    file: scenarioFile(
      'standstill.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/standstill.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stardew-valley.json',
    file: scenarioFile(
      'stardew-valley.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stardew-valley.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'starfield-of-nyx.json',
    file: scenarioFile(
      'starfield-of-nyx.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/starfield-of-nyx.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stargaze.json',
    file: scenarioFile(
      'stargaze.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stargaze.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'starlight-spectacular.json',
    file: scenarioFile(
      'starlight-spectacular.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/starlight-spectacular.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'starlit-soothsayer.json',
    file: scenarioFile(
      'starlit-soothsayer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/starlit-soothsayer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'steel-golem.json',
    file: scenarioFile(
      'steel-golem.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/steel-golem.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'steel-leaf-champion.json',
    file: scenarioFile(
      'steel-leaf-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/steel-leaf-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'steelburr-champion.json',
    file: scenarioFile(
      'steelburr-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/steelburr-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stern-lesson.json',
    file: scenarioFile(
      'stern-lesson.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stern-lesson.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stick-together.json',
    file: scenarioFile(
      'stick-together.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stick-together.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stillness-in-motion.json',
    file: scenarioFile(
      'stillness-in-motion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stillness-in-motion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stiltzkin-moogle-merchant.json',
    file: scenarioFile(
      'stiltzkin-moogle-merchant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stiltzkin-moogle-merchant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sting-bilbos-sword.json',
    file: scenarioFile(
      'sting-bilbos-sword.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sting-bilbos-sword.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sting-the-glinting-dagger.json',
    file: scenarioFile(
      'sting-the-glinting-dagger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sting-the-glinting-dagger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stinging-study.json',
    file: scenarioFile(
      'stinging-study.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stinging-study.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stirring-hopesinger.json',
    file: scenarioFile(
      'stirring-hopesinger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stirring-hopesinger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stoic-rebuttal.json',
    file: scenarioFile(
      'stoic-rebuttal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stoic-rebuttal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stolen-goods.json',
    file: scenarioFile(
      'stolen-goods.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stolen-goods.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stolen-strategy.json',
    file: scenarioFile(
      'stolen-strategy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stolen-strategy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stone-haven-outfitter.json',
    file: scenarioFile(
      'stone-haven-outfitter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stone-haven-outfitter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stonehewer-giant.json',
    file: scenarioFile(
      'stonehewer-giant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stonehewer-giant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stonehorn-dignitary.json',
    file: scenarioFile(
      'stonehorn-dignitary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stonehorn-dignitary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stonespeaker-crystal.json',
    file: scenarioFile(
      'stonespeaker-crystal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stonespeaker-crystal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stony-silence.json',
    file: scenarioFile(
      'stony-silence.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stony-silence.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'storm-kings-thunder.json',
    file: scenarioFile(
      'storm-kings-thunder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/storm-kings-thunder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stormchaser-drake.json',
    file: scenarioFile(
      'stormchaser-drake.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stormchaser-drake.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stormclaw-rager.json',
    file: scenarioFile(
      'stormclaw-rager.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stormclaw-rager.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stormkeld-vanguard.json',
    file: scenarioFile(
      'stormkeld-vanguard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stormkeld-vanguard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stormsplitter.json',
    file: scenarioFile(
      'stormsplitter.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/stormsplitter.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stormsurge-kraken.json',
    file: scenarioFile(
      'stormsurge-kraken.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stormsurge-kraken.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'strategic-betrayal.json',
    file: scenarioFile(
      'strategic-betrayal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/strategic-betrayal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'strength-testing-hammer.json',
    file: scenarioFile(
      'strength-testing-hammer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/strength-testing-hammer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'strict-proctor.json',
    file: scenarioFile(
      'strict-proctor.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/strict-proctor.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'stridehangar-automaton.json',
    file: scenarioFile(
      'stridehangar-automaton.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stridehangar-automaton.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'strionic-resonator.json',
    file: scenarioFile(
      'strionic-resonator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/strionic-resonator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'stunning-reversal.json',
    file: scenarioFile(
      'stunning-reversal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/stunning-reversal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'subterranean-schooner.json',
    file: scenarioFile(
      'subterranean-schooner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/subterranean-schooner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sudden-substitution.json',
    file: scenarioFile(
      'sudden-substitution.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sudden-substitution.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'summary-dismissal.json',
    file: scenarioFile(
      'summary-dismissal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/summary-dismissal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sun-quan-lord-of-wu.json',
    file: scenarioFile(
      'sun-quan-lord-of-wu.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sun-quan-lord-of-wu.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sun-titan.json',
    file: scenarioFile(
      'sun-titan.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sun-titan.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sunbond.json',
    file: scenarioFile(
      'sunbond.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sunbond.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sunder-shaman.json',
    file: scenarioFile(
      'sunder-shaman.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sunder-shaman.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sundering-eruption.json',
    file: scenarioFile(
      'sundering-eruption.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sundering-eruption.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sundial-of-the-infinite.json',
    file: scenarioFile(
      'sundial-of-the-infinite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sundial-of-the-infinite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sunfall.json',
    file: scenarioFile(
      'sunfall.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sunfall.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sunken-palace.json',
    file: scenarioFile(
      'sunken-palace.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sunken-palace.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'sunpearl-kirin.json',
    file: scenarioFile(
      'sunpearl-kirin.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sunpearl-kirin.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'suppression-ray.json',
    file: scenarioFile(
      'suppression-ray.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/suppression-ray.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'suppressor-skyguard.json',
    file: scenarioFile(
      'suppressor-skyguard.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/suppressor-skyguard.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'surge-to-victory.json',
    file: scenarioFile(
      'surge-to-victory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/surge-to-victory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'surrak-elusive-hunter.json',
    file: scenarioFile(
      'surrak-elusive-hunter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/surrak-elusive-hunter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'surveyors-scope.json',
    file: scenarioFile(
      'surveyors-scope.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/surveyors-scope.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'survival-of-the-fittest.json',
    file: scenarioFile(
      'survival-of-the-fittest.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/survival-of-the-fittest.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'suspend.json',
    file: scenarioFile(
      'suspend.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/suspend.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'susur-secundi-void-altar.json',
    file: scenarioFile(
      'susur-secundi-void-altar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/susur-secundi-void-altar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sutina-speaker-of-the-tajuru.json',
    file: scenarioFile(
      'sutina-speaker-of-the-tajuru.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sutina-speaker-of-the-tajuru.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'svogthos-the-restless-tomb.json',
    file: scenarioFile(
      'svogthos-the-restless-tomb.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/svogthos-the-restless-tomb.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'swallowed-by-leviathan.json',
    file: scenarioFile(
      'swallowed-by-leviathan.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/swallowed-by-leviathan.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'swooping-pteranodon.json',
    file: scenarioFile(
      'swooping-pteranodon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/swooping-pteranodon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sword-of-hearth-and-home.json',
    file: scenarioFile(
      'sword-of-hearth-and-home.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sword-of-hearth-and-home.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sword-of-kaldra.json',
    file: scenarioFile(
      'sword-of-kaldra.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sword-of-kaldra.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sword-of-light-and-shadow.json',
    file: scenarioFile(
      'sword-of-light-and-shadow.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sword-of-light-and-shadow.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sword-of-once-and-future.json',
    file: scenarioFile(
      'sword-of-once-and-future.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sword-of-once-and-future.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sword-of-sinew-and-steel.json',
    file: scenarioFile(
      'sword-of-sinew-and-steel.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sword-of-sinew-and-steel.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sword-of-the-meek.json',
    file: scenarioFile(
      'sword-of-the-meek.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sword-of-the-meek.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sygg-river-cutthroat.json',
    file: scenarioFile(
      'sygg-river-cutthroat.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/sygg-river-cutthroat.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'sylvan-library.json',
    file: scenarioFile(
      'sylvan-library.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/sylvan-library.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'symmetry-matrix.json',
    file: scenarioFile(
      'symmetry-matrix.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/symmetry-matrix.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'syncopate.json',
    file: scenarioFile(
      'syncopate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/syncopate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'synthesizer-labship.json',
    file: scenarioFile(
      'synthesizer-labship.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/synthesizer-labship.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'synthetic-destiny.json',
    file: scenarioFile(
      'synthetic-destiny.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/synthetic-destiny.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'taigam-master-opportunist.json',
    file: scenarioFile(
      'taigam-master-opportunist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/taigam-master-opportunist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tainted-adversary.json',
    file: scenarioFile(
      'tainted-adversary.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tainted-adversary.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tainted-pact.json',
    file: scenarioFile(
      'tainted-pact.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tainted-pact.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tainted-remedy.json',
    file: scenarioFile(
      'tainted-remedy.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tainted-remedy.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'takenuma-abandoned-mire.json',
    file: scenarioFile(
      'takenuma-abandoned-mire.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/takenuma-abandoned-mire.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tale-of-katara-and-toph.json',
    file: scenarioFile(
      'tale-of-katara-and-toph.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tale-of-katara-and-toph.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tales-end.json',
    file: scenarioFile(
      'tales-end.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tales-end.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'talions-messenger.json',
    file: scenarioFile(
      'talions-messenger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/talions-messenger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tangled-colony.json',
    file: scenarioFile(
      'tangled-colony.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tangled-colony.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tannuk-steadfast-second.json',
    file: scenarioFile(
      'tannuk-steadfast-second.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tannuk-steadfast-second.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tardis.json',
    file: scenarioFile(
      'tardis.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tardis.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tariel-reckoner-of-souls.json',
    file: scenarioFile(
      'tariel-reckoner-of-souls.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tariel-reckoner-of-souls.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tarmogoyf-nest.json',
    file: scenarioFile(
      'tarmogoyf-nest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tarmogoyf-nest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tashas-hideous-laughter.json',
    file: scenarioFile(
      'tashas-hideous-laughter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tashas-hideous-laughter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'taskmaster-mercenary-mimic.json',
    file: scenarioFile(
      'taskmaster-mercenary-mimic.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/taskmaster-mercenary-mimic.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tavern-brawler.json',
    file: scenarioFile(
      'tavern-brawler.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tavern-brawler.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tawnos-the-toymaker.json',
    file: scenarioFile(
      'tawnos-the-toymaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tawnos-the-toymaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'teachers-pest.json',
    file: scenarioFile(
      'teachers-pest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/teachers-pest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'teachings-of-the-archaics.json',
    file: scenarioFile(
      'teachings-of-the-archaics.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/teachings-of-the-archaics.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'teapot-slinger.json',
    file: scenarioFile(
      'teapot-slinger.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/teapot-slinger.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tectonic-reformation.json',
    file: scenarioFile(
      'tectonic-reformation.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tectonic-reformation.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tectonic-split.json',
    file: scenarioFile(
      'tectonic-split.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tectonic-split.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'teferis-puzzle-box.json',
    file: scenarioFile(
      'teferis-puzzle-box.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/teferis-puzzle-box.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'teferis-time-twist.json',
    file: scenarioFile(
      'teferis-time-twist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/teferis-time-twist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'teferis-veil.json',
    file: scenarioFile(
      'teferis-veil.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/teferis-veil.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tegwylls-scouring.json',
    file: scenarioFile(
      'tegwylls-scouring.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tegwylls-scouring.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tel-jilad-stylus.json',
    file: scenarioFile(
      'tel-jilad-stylus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tel-jilad-stylus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'telepathy.json',
    file: scenarioFile(
      'telepathy.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/telepathy.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'temple-altisaur.json',
    file: scenarioFile(
      'temple-altisaur.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/temple-altisaur.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tempt-with-discovery.json',
    file: scenarioFile(
      'tempt-with-discovery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tempt-with-discovery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tempt-with-mayhem.json',
    file: scenarioFile(
      'tempt-with-mayhem.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tempt-with-mayhem.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tempt-with-reflections.json',
    file: scenarioFile(
      'tempt-with-reflections.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tempt-with-reflections.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tempt-with-vengeance.json',
    file: scenarioFile(
      'tempt-with-vengeance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tempt-with-vengeance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'temur-sabertooth.json',
    file: scenarioFile(
      'temur-sabertooth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/temur-sabertooth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'terastodon.json',
    file: scenarioFile(
      'terastodon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/terastodon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'terisian-mindbreaker.json',
    file: scenarioFile(
      'terisian-mindbreaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/terisian-mindbreaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'termagant-swarm.json',
    file: scenarioFile(
      'termagant-swarm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/termagant-swarm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'terrifying-presence.json',
    file: scenarioFile(
      'terrifying-presence.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/terrifying-presence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'territorial-hellkite.json',
    file: scenarioFile(
      'territorial-hellkite.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/territorial-hellkite.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tervigon.json',
    file: scenarioFile(
      'tervigon.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tervigon.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'test-of-endurance.json',
    file: scenarioFile(
      'test-of-endurance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/test-of-endurance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tetsuko-umezawa-fugitive.json',
    file: scenarioFile(
      'tetsuko-umezawa-fugitive.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tetsuko-umezawa-fugitive.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thalia-heretic-cathar.json',
    file: scenarioFile(
      'thalia-heretic-cathar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thalia-heretic-cathar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thassas-oracle.json',
    file: scenarioFile(
      'thassas-oracle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/thassas-oracle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'thawing-glaciers.json',
    file: scenarioFile(
      'thawing-glaciers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thawing-glaciers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-belligerent.json',
    file: scenarioFile(
      'the-belligerent.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-belligerent.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-black-gate.json',
    file: scenarioFile(
      'the-black-gate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/the-black-gate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-cyber-controller.json',
    file: scenarioFile(
      'the-cyber-controller.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-cyber-controller.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-eighth-doctor.json',
    file: scenarioFile(
      'the-eighth-doctor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-eighth-doctor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-eternity-elevator.json',
    file: scenarioFile(
      'the-eternity-elevator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-eternity-elevator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-fifth-doctor.json',
    file: scenarioFile(
      'the-fifth-doctor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-fifth-doctor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-fourth-doctor.json',
    file: scenarioFile(
      'the-fourth-doctor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-fourth-doctor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-gaffer.json',
    file: scenarioFile(
      'the-gaffer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/the-gaffer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-gold-saucer.json',
    file: scenarioFile(
      'the-gold-saucer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-gold-saucer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-golden-throne.json',
    file: scenarioFile(
      'the-golden-throne.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-golden-throne.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-great-aurora.json',
    file: scenarioFile(
      'the-great-aurora.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-great-aurora.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-great-mound.json',
    file: scenarioFile(
      'the-great-mound.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-great-mound.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-grim-captains-locker.json',
    file: scenarioFile(
      'the-grim-captains-locker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-grim-captains-locker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-infamous-cruelclaw.json',
    file: scenarioFile(
      'the-infamous-cruelclaw.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-infamous-cruelclaw.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-irencrag.json',
    file: scenarioFile(
      'the-irencrag.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/the-irencrag.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-key-to-the-vault.json',
    file: scenarioFile(
      'the-key-to-the-vault.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-key-to-the-vault.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-lost-and-the-damned.json',
    file: scenarioFile(
      'the-lost-and-the-damned.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-lost-and-the-damned.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-lunar-whale.json',
    file: scenarioFile(
      'the-lunar-whale.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-lunar-whale.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-master-gallifreys-end.json',
    file: scenarioFile(
      'the-master-gallifreys-end.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-master-gallifreys-end.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-mindskinner.json',
    file: scenarioFile(
      'the-mindskinner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-mindskinner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-mycosynth-gardens.json',
    file: scenarioFile(
      'the-mycosynth-gardens.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-mycosynth-gardens.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-nipton-lottery.json',
    file: scenarioFile(
      'the-nipton-lottery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-nipton-lottery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-ozolith.json',
    file: scenarioFile(
      'the-ozolith.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/the-ozolith.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-prydwen-steel-flagship.json',
    file: scenarioFile(
      'the-prydwen-steel-flagship.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-prydwen-steel-flagship.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-reaver-cleaver.json',
    file: scenarioFile(
      'the-reaver-cleaver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-reaver-cleaver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-red-terror.json',
    file: scenarioFile(
      'the-red-terror.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/the-red-terror.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-ruinous-powers.json',
    file: scenarioFile(
      'the-ruinous-powers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-ruinous-powers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-sentry-golden-guardian.json',
    file: scenarioFile(
      'the-sentry-golden-guardian.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-sentry-golden-guardian.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-seventh-doctor.json',
    file: scenarioFile(
      'the-seventh-doctor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-seventh-doctor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-sibsig-ceremony.json',
    file: scenarioFile(
      'the-sibsig-ceremony.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-sibsig-ceremony.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-spots-portal.json',
    file: scenarioFile(
      'the-spots-portal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-spots-portal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-wondrous-wasp.json',
    file: scenarioFile(
      'the-wondrous-wasp.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/the-wondrous-wasp.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'the-world-tree.json',
    file: scenarioFile(
      'the-world-tree.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/the-world-tree.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'thermopod.json',
    file: scenarioFile(
      'thermopod.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/thermopod.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'thespians-stage.json',
    file: scenarioFile(
      'thespians-stage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thespians-stage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thief-of-blood.json',
    file: scenarioFile(
      'thief-of-blood.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/thief-of-blood.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'thief-of-sanity.json',
    file: scenarioFile(
      'thief-of-sanity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thief-of-sanity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thieves-auction.json',
    file: scenarioFile(
      'thieves-auction.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thieves-auction.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thirst-for-knowledge.json',
    file: scenarioFile(
      'thirst-for-knowledge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thirst-for-knowledge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'this-is-how-it-ends.json',
    file: scenarioFile(
      'this-is-how-it-ends.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/this-is-how-it-ends.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thorin-mountain-king.json',
    file: scenarioFile(
      'thorin-mountain-king.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thorin-mountain-king.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thornvault-forager.json',
    file: scenarioFile(
      'thornvault-forager.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thornvault-forager.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thought-reflection.json',
    file: scenarioFile(
      'thought-reflection.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thought-reflection.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thousand-year-elixir.json',
    file: scenarioFile(
      'thousand-year-elixir.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thousand-year-elixir.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thousand-year-storm.json',
    file: scenarioFile(
      'thousand-year-storm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thousand-year-storm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thraben-doomsayer.json',
    file: scenarioFile(
      'thraben-doomsayer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thraben-doomsayer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thraben-inspector.json',
    file: scenarioFile(
      'thraben-inspector.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thraben-inspector.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thranduils-company.json',
    file: scenarioFile(
      'thranduils-company.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thranduils-company.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'three-tree-scribe.json',
    file: scenarioFile(
      'three-tree-scribe.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/three-tree-scribe.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'throatseeker.json',
    file: scenarioFile(
      'throatseeker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/throatseeker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'throes-of-chaos.json',
    file: scenarioFile(
      'throes-of-chaos.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/throes-of-chaos.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thrumming-hivepool.json',
    file: scenarioFile(
      'thrumming-hivepool.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thrumming-hivepool.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thrumming-stone.json',
    file: scenarioFile(
      'thrumming-stone.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thrumming-stone.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thunderclap-drake.json',
    file: scenarioFile(
      'thunderclap-drake.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thunderclap-drake.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thunderherd-migration.json',
    file: scenarioFile(
      'thunderherd-migration.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thunderherd-migration.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'thundermane-dragon.json',
    file: scenarioFile(
      'thundermane-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/thundermane-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tiana-ships-caretaker.json',
    file: scenarioFile(
      'tiana-ships-caretaker.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tiana-ships-caretaker.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tifa-lockhart.json',
    file: scenarioFile(
      'tifa-lockhart.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tifa-lockhart.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'time-stop.json',
    file: scenarioFile(
      'time-stop.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/time-stop.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'time-warp.json',
    file: scenarioFile(
      'time-warp.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/time-warp.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'timeless-dragon.json',
    file: scenarioFile(
      'timeless-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/timeless-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'timeless-witness.json',
    file: scenarioFile(
      'timeless-witness.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/timeless-witness.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'timely-ward.json',
    file: scenarioFile(
      'timely-ward.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/timely-ward.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'timetwister.json',
    file: scenarioFile(
      'timetwister.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/timetwister.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tin-street-dodger.json',
    file: scenarioFile(
      'tin-street-dodger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tin-street-dodger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tinder-wall.json',
    file: scenarioFile(
      'tinder-wall.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tinder-wall.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tinybones-the-pickpocket.json',
    file: scenarioFile(
      'tinybones-the-pickpocket.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tinybones-the-pickpocket.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tishanas-tidebinder.json',
    file: scenarioFile(
      'tishanas-tidebinder.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tishanas-tidebinder.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'titanoth-rex.json',
    file: scenarioFile(
      'titanoth-rex.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/titanoth-rex.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'titans-nest.json',
    file: scenarioFile(
      'titans-nest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/titans-nest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tithe-drinker.json',
    file: scenarioFile(
      'tithe-drinker.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tithe-drinker.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tithing-blade-consuming-sepulcher.json',
    file: scenarioFile(
      'tithing-blade-consuming-sepulcher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tithing-blade-consuming-sepulcher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tolaria-west.json',
    file: scenarioFile(
      'tolaria-west.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tolaria-west.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tolsimir-midnights-light.json',
    file: scenarioFile(
      'tolsimir-midnights-light.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tolsimir-midnights-light.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tome-of-legends.json',
    file: scenarioFile(
      'tome-of-legends.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tome-of-legends.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'too-greedily-too-deep.json',
    file: scenarioFile(
      'too-greedily-too-deep.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/too-greedily-too-deep.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'torgal-a-fine-hound.json',
    file: scenarioFile(
      'torgal-a-fine-hound.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/torgal-a-fine-hound.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tormods-crypt.json',
    file: scenarioFile(
      'tormods-crypt.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tormods-crypt.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'torpor-orb.json',
    file: scenarioFile(
      'torpor-orb.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/torpor-orb.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'torrential-gearhulk.json',
    file: scenarioFile(
      'torrential-gearhulk.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/torrential-gearhulk.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'toxin-sliver.json',
    file: scenarioFile(
      'toxin-sliver.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/toxin-sliver.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tragic-trajectory.json',
    file: scenarioFile(
      'tragic-trajectory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tragic-trajectory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'trailblazers-boots.json',
    file: scenarioFile(
      'trailblazers-boots.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/trailblazers-boots.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'training-grounds.json',
    file: scenarioFile(
      'training-grounds.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/training-grounds.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'transcendent-dragon.json',
    file: scenarioFile(
      'transcendent-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/transcendent-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'transmute-artifact.json',
    file: scenarioFile(
      'transmute-artifact.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/transmute-artifact.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'transpose.json',
    file: scenarioFile(
      'transpose.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/transpose.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'trap-the-trespassers.json',
    file: scenarioFile(
      'trap-the-trespassers.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/trap-the-trespassers.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'traumatize.json',
    file: scenarioFile(
      'traumatize.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/traumatize.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'treacherous-greed.json',
    file: scenarioFile(
      'treacherous-greed.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/treacherous-greed.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'treasure-cruise.json',
    file: scenarioFile(
      'treasure-cruise.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/treasure-cruise.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'treasure-keeper.json',
    file: scenarioFile(
      'treasure-keeper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/treasure-keeper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'treasure-nabber.json',
    file: scenarioFile(
      'treasure-nabber.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/treasure-nabber.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tree-of-perdition.json',
    file: scenarioFile(
      'tree-of-perdition.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tree-of-perdition.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'treetop-sentries.json',
    file: scenarioFile(
      'treetop-sentries.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/treetop-sentries.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'trenzalore-clocktower.json',
    file: scenarioFile(
      'trenzalore-clocktower.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/trenzalore-clocktower.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'trepanation-blade.json',
    file: scenarioFile(
      'trepanation-blade.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/trepanation-blade.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'trespassers-curse.json',
    file: scenarioFile(
      'trespassers-curse.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/trespassers-curse.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tri-sentinel-act-of-vengeance.json',
    file: scenarioFile(
      'tri-sentinel-act-of-vengeance.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tri-sentinel-act-of-vengeance.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tributary-instructor.json',
    file: scenarioFile(
      'tributary-instructor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tributary-instructor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'trickbind.json',
    file: scenarioFile(
      'trickbind.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/trickbind.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'trinisphere.json',
    file: scenarioFile(
      'trinisphere.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/trinisphere.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'triple-triad.json',
    file: scenarioFile(
      'triple-triad.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/triple-triad.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'triskelion.json',
    file: scenarioFile(
      'triskelion.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/triskelion.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'troll-of-khazad-dum.json',
    file: scenarioFile(
      'troll-of-khazad-dum.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/troll-of-khazad-dum.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'true-ancestry.json',
    file: scenarioFile(
      'true-ancestry.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/true-ancestry.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'truth-or-consequences.json',
    file: scenarioFile(
      'truth-or-consequences.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/truth-or-consequences.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tuktuk-scrapper.json',
    file: scenarioFile(
      'tuktuk-scrapper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tuktuk-scrapper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tune-up.json',
    file: scenarioFile(
      'tune-up.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tune-up.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'turn-aside.json',
    file: scenarioFile(
      'turn-aside.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/turn-aside.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'turn-the-earth.json',
    file: scenarioFile(
      'turn-the-earth.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/turn-the-earth.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'turn-to-frog.json',
    file: scenarioFile(
      'turn-to-frog.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/turn-to-frog.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'turnabout.json',
    file: scenarioFile(
      'turnabout.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/turnabout.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'turntimber-symbiosis.json',
    file: scenarioFile(
      'turntimber-symbiosis.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/turntimber-symbiosis.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'tuya-bearclaw.json',
    file: scenarioFile(
      'tuya-bearclaw.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/tuya-bearclaw.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'twiddle.json',
    file: scenarioFile(
      'twiddle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/twiddle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'twisted-image.json',
    file: scenarioFile(
      'twisted-image.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/twisted-image.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'tyrant-of-discord.json',
    file: scenarioFile(
      'tyrant-of-discord.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/tyrant-of-discord.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ugins-conjurant.json',
    file: scenarioFile(
      'ugins-conjurant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ugins-conjurant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ulamogs-dreadsire.json',
    file: scenarioFile(
      'ulamogs-dreadsire.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ulamogs-dreadsire.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ultima.json',
    file: scenarioFile(
      'ultima.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/ultima.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ultimecia-time-sorceress.json',
    file: scenarioFile(
      'ultimecia-time-sorceress.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ultimecia-time-sorceress.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'ultron-artificial-malevolence.json',
    file: scenarioFile(
      'ultron-artificial-malevolence.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ultron-artificial-malevolence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'umbra-mystic.json',
    file: scenarioFile(
      'umbra-mystic.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/umbra-mystic.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'umbral-mantle.json',
    file: scenarioFile(
      'umbral-mantle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/umbral-mantle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'undergrowth-champion.json',
    file: scenarioFile(
      'undergrowth-champion.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/undergrowth-champion.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'undying-evil.json',
    file: scenarioFile(
      'undying-evil.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/undying-evil.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'unending-whisper.json',
    file: scenarioFile(
      'unending-whisper.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unending-whisper.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unexpected-request.json',
    file: scenarioFile(
      'unexpected-request.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unexpected-request.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unexpected-results.json',
    file: scenarioFile(
      'unexpected-results.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unexpected-results.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unexplained-absence.json',
    file: scenarioFile(
      'unexplained-absence.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unexplained-absence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unfinished-business.json',
    file: scenarioFile(
      'unfinished-business.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unfinished-business.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unlucky-cabbage-merchant.json',
    file: scenarioFile(
      'unlucky-cabbage-merchant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unlucky-cabbage-merchant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unnatural-moonrise.json',
    file: scenarioFile(
      'unnatural-moonrise.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unnatural-moonrise.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unseal-the-necropolis.json',
    file: scenarioFile(
      'unseal-the-necropolis.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unseal-the-necropolis.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unsettled-mariner.json',
    file: scenarioFile(
      'unsettled-mariner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unsettled-mariner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unstable-experiment.json',
    file: scenarioFile(
      'unstable-experiment.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unstable-experiment.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'unsubstantiate.json',
    file: scenarioFile(
      'unsubstantiate.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/unsubstantiate.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'unwanted-remake.json',
    file: scenarioFile(
      'unwanted-remake.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/unwanted-remake.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'urabrask-the-hidden.json',
    file: scenarioFile(
      'urabrask-the-hidden.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/urabrask-the-hidden.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'urban-retreat.json',
    file: scenarioFile(
      'urban-retreat.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/urban-retreat.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'ursine-monstrosity.json',
    file: scenarioFile(
      'ursine-monstrosity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/ursine-monstrosity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'urzas-incubator.json',
    file: scenarioFile(
      'urzas-incubator.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/urzas-incubator.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'urzas-mine.json',
    file: scenarioFile(
      'urzas-mine.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/urzas-mine.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'uthros-psionicist.json',
    file: scenarioFile(
      'uthros-psionicist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/uthros-psionicist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'valakut-the-molten-pinnacle.json',
    file: scenarioFile(
      'valakut-the-molten-pinnacle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/valakut-the-molten-pinnacle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'valduk-keeper-of-the-flame.json',
    file: scenarioFile(
      'valduk-keeper-of-the-flame.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/valduk-keeper-of-the-flame.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'valgavoths-onslaught.json',
    file: scenarioFile(
      'valgavoths-onslaught.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/valgavoths-onslaught.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'valiant-changeling.json',
    file: scenarioFile(
      'valiant-changeling.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/valiant-changeling.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'valiant-endeavor.json',
    file: scenarioFile(
      'valiant-endeavor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/valiant-endeavor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'valiant-rescuer.json',
    file: scenarioFile(
      'valiant-rescuer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/valiant-rescuer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'valkyries-call.json',
    file: scenarioFile(
      'valkyries-call.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/valkyries-call.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'valor-made-real.json',
    file: scenarioFile(
      'valor-made-real.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/valor-made-real.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vampire-cutthroat.json',
    file: scenarioFile(
      'vampire-cutthroat.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vampire-cutthroat.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vampire-hexmage.json',
    file: scenarioFile(
      'vampire-hexmage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vampire-hexmage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vampire-nocturnus.json',
    file: scenarioFile(
      'vampire-nocturnus.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vampire-nocturnus.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vapor-snag.json',
    file: scenarioFile(
      'vapor-snag.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vapor-snag.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'varragoth-bloodsky-sire.json',
    file: scenarioFile(
      'varragoth-bloodsky-sire.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/varragoth-bloodsky-sire.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vastwood-hydra.json',
    file: scenarioFile(
      'vastwood-hydra.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vastwood-hydra.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vats.json',
    file: scenarioFile(
      'vats.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vats.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vaultborn-tyrant.json',
    file: scenarioFile(
      'vaultborn-tyrant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vaultborn-tyrant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vedalken-plotter.json',
    file: scenarioFile(
      'vedalken-plotter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vedalken-plotter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'veil-of-summer.json',
    file: scenarioFile(
      'veil-of-summer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/veil-of-summer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vein-ripper.json',
    file: scenarioFile(
      'vein-ripper.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vein-ripper.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vendetta.json',
    file: scenarioFile(
      'vendetta.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vendetta.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vendilion-clique.json',
    file: scenarioFile(
      'vendilion-clique.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vendilion-clique.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vengeful-regrowth.json',
    file: scenarioFile(
      'vengeful-regrowth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vengeful-regrowth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'venoms-hunger.json',
    file: scenarioFile(
      'venoms-hunger.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/venoms-hunger.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'verdant-mastery.json',
    file: scenarioFile(
      'verdant-mastery.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/verdant-mastery.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'verdant-suns-avatar.json',
    file: scenarioFile(
      'verdant-suns-avatar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/verdant-suns-avatar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'verdurous-gearhulk.json',
    file: scenarioFile(
      'verdurous-gearhulk.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/verdurous-gearhulk.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'verge-rangers.json',
    file: scenarioFile(
      'verge-rangers.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/verge-rangers.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vernal-bloom.json',
    file: scenarioFile(
      'vernal-bloom.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vernal-bloom.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vesuva.json',
    file: scenarioFile(
      'vesuva.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vesuva.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vesuvan-drifter.json',
    file: scenarioFile(
      'vesuvan-drifter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vesuvan-drifter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vesuvan-duplimancy.json',
    file: scenarioFile(
      'vesuvan-duplimancy.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vesuvan-duplimancy.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'veteran-explorer.json',
    file: scenarioFile(
      'veteran-explorer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/veteran-explorer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vexilus-praetor.json',
    file: scenarioFile(
      'vexilus-praetor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vexilus-praetor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vexing-bauble.json',
    file: scenarioFile(
      'vexing-bauble.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vexing-bauble.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vexing-devil.json',
    file: scenarioFile(
      'vexing-devil.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vexing-devil.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vexing-radgull.json',
    file: scenarioFile(
      'vexing-radgull.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vexing-radgull.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vexing-shusher.json',
    file: scenarioFile(
      'vexing-shusher.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vexing-shusher.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'veyran-voice-of-duality.json',
    file: scenarioFile(
      'veyran-voice-of-duality.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/veyran-voice-of-duality.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vibranium-mining-mech.json',
    file: scenarioFile(
      'vibranium-mining-mech.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vibranium-mining-mech.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'victor-valgavoths-seneschal.json',
    file: scenarioFile(
      'victor-valgavoths-seneschal.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/victor-valgavoths-seneschal.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'victory-chimes.json',
    file: scenarioFile(
      'victory-chimes.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/victory-chimes.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'villainous-wealth.json',
    file: scenarioFile(
      'villainous-wealth.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/villainous-wealth.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'viridian-joiner.json',
    file: scenarioFile(
      'viridian-joiner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/viridian-joiner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'viridian-revel.json',
    file: scenarioFile(
      'viridian-revel.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/viridian-revel.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'virtue-of-loyalty.json',
    file: scenarioFile(
      'virtue-of-loyalty.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/virtue-of-loyalty.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'virtue-of-persistence.json',
    file: scenarioFile(
      'virtue-of-persistence.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/virtue-of-persistence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'virtuss-maneuver.json',
    file: scenarioFile(
      'virtuss-maneuver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/virtuss-maneuver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'virulent-sliver.json',
    file: scenarioFile(
      'virulent-sliver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/virulent-sliver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'viseling.json',
    file: scenarioFile(
      'viseling.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/viseling.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'visions-of-glory.json',
    file: scenarioFile(
      'visions-of-glory.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/visions-of-glory.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vivid-creek.json',
    file: scenarioFile(
      'vivid-creek.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vivid-creek.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vizier-of-remedies.json',
    file: scenarioFile(
      'vizier-of-remedies.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vizier-of-remedies.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vizier-of-the-menagerie.json',
    file: scenarioFile(
      'vizier-of-the-menagerie.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vizier-of-the-menagerie.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vizkopa-guildmage.json',
    file: scenarioFile(
      'vizkopa-guildmage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vizkopa-guildmage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'volcanic-spite.json',
    file: scenarioFile(
      'volcanic-spite.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/volcanic-spite.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'volcanic-vision.json',
    file: scenarioFile(
      'volcanic-vision.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/volcanic-vision.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'voracious-bibliophile.json',
    file: scenarioFile(
      'voracious-bibliophile.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/voracious-bibliophile.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'voracious-fell-beast.json',
    file: scenarioFile(
      'voracious-fell-beast.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/voracious-fell-beast.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vorpal-sword.json',
    file: scenarioFile(
      'vorpal-sword.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vorpal-sword.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vorrac-battlehorns.json',
    file: scenarioFile(
      'vorrac-battlehorns.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vorrac-battlehorns.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'vow-of-duty.json',
    file: scenarioFile(
      'vow-of-duty.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/vow-of-duty.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'vraska-the-silencer.json',
    file: scenarioFile(
      'vraska-the-silencer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/vraska-the-silencer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wake-the-reflections.json',
    file: scenarioFile(
      'wake-the-reflections.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wake-the-reflections.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wakestone-gargoyle.json',
    file: scenarioFile(
      'wakestone-gargoyle.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wakestone-gargoyle.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wakka-devoted-guardian.json',
    file: scenarioFile(
      'wakka-devoted-guardian.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wakka-devoted-guardian.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'walk-with-the-ancestors.json',
    file: scenarioFile(
      'walk-with-the-ancestors.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/walk-with-the-ancestors.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'walking-bulwark.json',
    file: scenarioFile(
      'walking-bulwark.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/walking-bulwark.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wall-of-essence.json',
    file: scenarioFile(
      'wall-of-essence.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wall-of-essence.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wall-of-frost.json',
    file: scenarioFile(
      'wall-of-frost.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wall-of-frost.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wall-of-glare.json',
    file: scenarioFile(
      'wall-of-glare.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wall-of-glare.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wall-of-roots.json',
    file: scenarioFile(
      'wall-of-roots.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wall-of-roots.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wall-of-stolen-identity.json',
    file: scenarioFile(
      'wall-of-stolen-identity.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wall-of-stolen-identity.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wand-of-orcus.json',
    file: scenarioFile(
      'wand-of-orcus.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wand-of-orcus.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wand-of-the-worldsoul.json',
    file: scenarioFile(
      'wand-of-the-worldsoul.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wand-of-the-worldsoul.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wand-of-vertebrae.json',
    file: scenarioFile(
      'wand-of-vertebrae.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wand-of-vertebrae.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wandering-fumarole.json',
    file: scenarioFile(
      'wandering-fumarole.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wandering-fumarole.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'war-cadence.json',
    file: scenarioFile(
      'war-cadence.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/war-cadence.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'war-effort.json',
    file: scenarioFile(
      'war-effort.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/war-effort.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'warden-of-the-grove.json',
    file: scenarioFile(
      'warden-of-the-grove.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/warden-of-the-grove.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'warp-world.json',
    file: scenarioFile(
      'warp-world.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/warp-world.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wasitora-nekoru-queen.json',
    file: scenarioFile(
      'wasitora-nekoru-queen.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wasitora-nekoru-queen.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wasteland.json',
    file: scenarioFile(
      'wasteland.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wasteland.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'watcher-in-the-web.json',
    file: scenarioFile(
      'watcher-in-the-web.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/watcher-in-the-web.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'waterbending-lesson.json',
    file: scenarioFile(
      'waterbending-lesson.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/waterbending-lesson.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wave-of-reckoning.json',
    file: scenarioFile(
      'wave-of-reckoning.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wave-of-reckoning.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wave-of-vitriol.json',
    file: scenarioFile(
      'wave-of-vitriol.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wave-of-vitriol.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'weaponcraft-enthusiast.json',
    file: scenarioFile(
      'weaponcraft-enthusiast.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/weaponcraft-enthusiast.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'weaver-of-harmony.json',
    file: scenarioFile(
      'weaver-of-harmony.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/weaver-of-harmony.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'web-of-inertia.json',
    file: scenarioFile(
      'web-of-inertia.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/web-of-inertia.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wedding-announcement.json',
    file: scenarioFile(
      'wedding-announcement.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wedding-announcement.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'welcome-the-dead.json',
    file: scenarioFile(
      'welcome-the-dead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/welcome-the-dead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wheel-and-deal.json',
    file: scenarioFile(
      'wheel-and-deal.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wheel-and-deal.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wheel-of-misfortune.json',
    file: scenarioFile(
      'wheel-of-misfortune.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wheel-of-misfortune.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'whip-of-erebos.json',
    file: scenarioFile(
      'whip-of-erebos.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/whip-of-erebos.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'whirlpool-whelm.json',
    file: scenarioFile(
      'whirlpool-whelm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/whirlpool-whelm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'whirlwind-denial.json',
    file: scenarioFile(
      'whirlwind-denial.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/whirlwind-denial.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'whiskervale-forerunner.json',
    file: scenarioFile(
      'whiskervale-forerunner.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/whiskervale-forerunner.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'whispering-madness.json',
    file: scenarioFile(
      'whispering-madness.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/whispering-madness.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wibbly-wobbly-timey-wimey.json',
    file: scenarioFile(
      'wibbly-wobbly-timey-wimey.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wibbly-wobbly-timey-wimey.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wild-defiance.json',
    file: scenarioFile(
      'wild-defiance.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wild-defiance.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wild-evocation.json',
    file: scenarioFile(
      'wild-evocation.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wild-evocation.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wild-magic-surge.json',
    file: scenarioFile(
      'wild-magic-surge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wild-magic-surge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wild-pair.json',
    file: scenarioFile(
      'wild-pair.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wild-pair.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wild-ride.json',
    file: scenarioFile(
      'wild-ride.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wild-ride.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wild-unraveling.json',
    file: scenarioFile(
      'wild-unraveling.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wild-unraveling.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wildborn-preserver.json',
    file: scenarioFile(
      'wildborn-preserver.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wildborn-preserver.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wildfire-devils.json',
    file: scenarioFile(
      'wildfire-devils.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wildfire-devils.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wildwood-scourge.json',
    file: scenarioFile(
      'wildwood-scourge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wildwood-scourge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'will-scion-of-peace.json',
    file: scenarioFile(
      'will-scion-of-peace.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/will-scion-of-peace.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'willowdusk-essence-seer.json',
    file: scenarioFile(
      'willowdusk-essence-seer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/willowdusk-essence-seer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wilt-leaf-liege.json',
    file: scenarioFile(
      'wilt-leaf-liege.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wilt-leaf-liege.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'windbrisk-heights.json',
    file: scenarioFile(
      'windbrisk-heights.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/windbrisk-heights.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'winding-canyons.json',
    file: scenarioFile(
      'winding-canyons.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/winding-canyons.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'windshaper-planetar.json',
    file: scenarioFile(
      'windshaper-planetar.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/windshaper-planetar.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'winnowing.json',
    file: scenarioFile(
      'winnowing.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/winnowing.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'winota-joiner-of-forces.json',
    file: scenarioFile(
      'winota-joiner-of-forces.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/winota-joiner-of-forces.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'winter-orb.json',
    file: scenarioFile(
      'winter-orb.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/winter-orb.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'winter-soldier-reborn-avenger.json',
    file: scenarioFile(
      'winter-soldier-reborn-avenger.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/winter-soldier-reborn-avenger.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'winters-rest.json',
    file: scenarioFile(
      'winters-rest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/winters-rest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wishing-well.json',
    file: scenarioFile(
      'wishing-well.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wishing-well.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'witch-enchanter.json',
    file: scenarioFile(
      'witch-enchanter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/witch-enchanter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'witch-king-bringer-of-ruin.json',
    file: scenarioFile(
      'witch-king-bringer-of-ruin.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/witch-king-bringer-of-ruin.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'witch-king-sky-scourge.json',
    file: scenarioFile(
      'witch-king-sky-scourge.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/witch-king-sky-scourge.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'within-range.json',
    file: scenarioFile(
      'within-range.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/within-range.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'witness-protection.json',
    file: scenarioFile(
      'witness-protection.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/witness-protection.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wizards-lightning.json',
    file: scenarioFile(
      'wizards-lightning.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wizards-lightning.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wizards-retort.json',
    file: scenarioFile(
      'wizards-retort.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wizards-retort.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wizened-mentor.json',
    file: scenarioFile(
      'wizened-mentor.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wizened-mentor.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wolfcallers-howl.json',
    file: scenarioFile(
      'wolfcallers-howl.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wolfcallers-howl.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wonderscape-sage.json',
    file: scenarioFile(
      'wonderscape-sage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wonderscape-sage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wondrous-crucible.json',
    file: scenarioFile(
      'wondrous-crucible.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wondrous-crucible.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'words-of-waste.json',
    file: scenarioFile(
      'words-of-waste.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/words-of-waste.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'workshop-assistant.json',
    file: scenarioFile(
      'workshop-assistant.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/workshop-assistant.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'world-at-war.json',
    file: scenarioFile(
      'world-at-war.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/world-at-war.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'worldfire.json',
    file: scenarioFile(
      'worldfire.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/worldfire.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'worldgorger-dragon.json',
    file: scenarioFile(
      'worldgorger-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/worldgorger-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'worldslayer.json',
    file: scenarioFile(
      'worldslayer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/worldslayer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'worldsouls-rage.json',
    file: scenarioFile(
      'worldsouls-rage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/worldsouls-rage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'worldspine-wurm.json',
    file: scenarioFile(
      'worldspine-wurm.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/worldspine-wurm.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'worm-harvest.json',
    file: scenarioFile(
      'worm-harvest.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/worm-harvest.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'worship.json',
    file: scenarioFile(
      'worship.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/worship.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wound-reflection.json',
    file: scenarioFile(
      'wound-reflection.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wound-reflection.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wrap-in-vigor.json',
    file: scenarioFile(
      'wrap-in-vigor.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/wrap-in-vigor.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'wrath-of-the-skies.json',
    file: scenarioFile(
      'wrath-of-the-skies.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wrath-of-the-skies.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wrathful-red-dragon.json',
    file: scenarioFile(
      'wrathful-red-dragon.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wrathful-red-dragon.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wrens-run-packmaster.json',
    file: scenarioFile(
      'wrens-run-packmaster.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wrens-run-packmaster.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'wurmcoil-engine.json',
    file: scenarioFile(
      'wurmcoil-engine.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/wurmcoil-engine.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'xorn.json',
    file: scenarioFile(
      'xorn.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/xorn.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'xu-ifit-osteoharmonist.json',
    file: scenarioFile(
      'xu-ifit-osteoharmonist.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/xu-ifit-osteoharmonist.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yarok-the-desecrated.json',
    file: scenarioFile(
      'yarok-the-desecrated.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yarok-the-desecrated.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yavimaya-hollow.json',
    file: scenarioFile(
      'yavimaya-hollow.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yavimaya-hollow.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yavimaya-steelcrusher.json',
    file: scenarioFile(
      'yavimaya-steelcrusher.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yavimaya-steelcrusher.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yedora-grave-gardener.json',
    file: scenarioFile(
      'yedora-grave-gardener.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yedora-grave-gardener.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yenna-redtooth-regent.json',
    file: scenarioFile(
      'yenna-redtooth-regent.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yenna-redtooth-regent.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yidaro-wandering-monster.json',
    file: scenarioFile(
      'yidaro-wandering-monster.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yidaro-wandering-monster.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yosei-the-morning-star.json',
    file: scenarioFile(
      'yosei-the-morning-star.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yosei-the-morning-star.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'you-are-already-dead.json',
    file: scenarioFile(
      'you-are-already-dead.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/you-are-already-dead.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'you-cannot-pass.json',
    file: scenarioFile(
      'you-cannot-pass.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/you-cannot-pass.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'young-deathclaws.json',
    file: scenarioFile(
      'young-deathclaws.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/young-deathclaws.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yshtola-rhul.json',
    file: scenarioFile(
      'yshtola-rhul.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/yshtola-rhul.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'yue-the-moon-spirit.json',
    file: scenarioFile(
      'yue-the-moon-spirit.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yue-the-moon-spirit.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'yunas-whistle.json',
    file: scenarioFile(
      'yunas-whistle.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/yunas-whistle.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'yusri-fortunes-flame.json',
    file: scenarioFile(
      'yusri-fortunes-flame.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/yusri-fortunes-flame.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zack-fair.json',
    file: scenarioFile(
      'zack-fair.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/zack-fair.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'zaffai-and-the-tempests.json',
    file: scenarioFile(
      'zaffai-and-the-tempests.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zaffai-and-the-tempests.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zaffai-thunder-conductor.json',
    file: scenarioFile(
      'zaffai-thunder-conductor.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zaffai-thunder-conductor.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zameck-guildmage.json',
    file: scenarioFile(
      'zameck-guildmage.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zameck-guildmage.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zara-renegade-recruiter.json',
    file: scenarioFile(
      'zara-renegade-recruiter.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zara-renegade-recruiter.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zephyr-singer.json',
    file: scenarioFile(
      'zephyr-singer.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/zephyr-singer.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'zhur-taa-druid.json',
    file: scenarioFile(
      'zhur-taa-druid.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/zhur-taa-druid.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'zilortha-strength-incarnate.json',
    file: scenarioFile(
      'zilortha-strength-incarnate.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zilortha-strength-incarnate.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zimone-all-questioning.json',
    file: scenarioFile(
      'zimone-all-questioning.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zimone-all-questioning.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zimone-mystery-unraveler.json',
    file: scenarioFile(
      'zimone-mystery-unraveler.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zimone-mystery-unraveler.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zimones-hypothesis.json',
    file: scenarioFile(
      'zimones-hypothesis.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zimones-hypothesis.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zodiac-monkey.json',
    file: scenarioFile(
      'zodiac-monkey.json',
      readFileSync(
        new URL('../../../../packages/engine/tests/scenarios/zodiac-monkey.json', import.meta.url),
        'utf8',
      ),
    ),
  },
  {
    name: 'zoyowa-lava-tongue.json',
    file: scenarioFile(
      'zoyowa-lava-tongue.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zoyowa-lava-tongue.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zoyowas-justice.json',
    file: scenarioFile(
      'zoyowas-justice.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zoyowas-justice.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
  {
    name: 'zur-eternal-schemer.json',
    file: scenarioFile(
      'zur-eternal-schemer.json',
      readFileSync(
        new URL(
          '../../../../packages/engine/tests/scenarios/zur-eternal-schemer.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  },
];
const FILES = RUNNER_SCENARIO_FILES.map(({ file }) => file);

/** Every runner scenario, for the lab's picker and the viewer spec. */
export const RUNNER_SCENARIOS = FILES.flatMap((file) =>
  file.scenarios.map(({ id, title }) => ({ id, cardName: file.card, title })),
);

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Clause ids for the Oracle lines a scenario exercises. */
export function runnerClauseIds(cardName: string, lines: readonly number[]): string[] {
  return lines.map((line) => `${slug(cardName)}-clause-${line}`);
}

/** A non-viewer seat that answers its script steps, in order, and otherwise plays it safe. */
function scriptedSeat(seat: PlayerId, scenario: CardScenario, engine: () => Engine) {
  const steps = scenario.script.filter((step) => step.player === seat);
  let next = 0;
  return {
    decide(request: DecisionRequest): DecisionResponse {
      const step = steps[next];
      const action = scenarioAction(request, step);
      if (action !== null && step !== undefined) {
        next += 1;
        const targets = scenarioTargets(engine().getState(), request, action, step);
        return {
          requestId: request.requestId,
          actionId: action.id,
          ...(targets !== undefined && { targets }),
          ...scenarioSplit(engine().getState(), request, step),
        };
      }
      const pass = request.legalActions.find((candidate) => candidate.type === 'pass');
      const fallback = pass ?? request.legalActions[0]!;
      return {
        requestId: request.requestId,
        actionId: fallback.id,
        ...(fallback.targets !== undefined && {
          targets: fallback.targets.map((slot) => ({ slot: slot.slot, choice: slot.options[0]! })),
        }),
      };
    },
  };
}

const scenarioById = new Map<string, { file: CardScenarioFile; scenario: CardScenario }>();
for (const file of FILES)
  for (const scenario of file.scenarios)
    if (!scenarioById.has(scenario.id)) scenarioById.set(scenario.id, { file, scenario });

/** What the lab's picker shows for a runner scenario, read without setting up its game. */
export function runnerScenarioMetadata(id: string): CardTestScenario['metadata'] | null {
  const found = scenarioById.get(id);
  if (found === undefined) return null;
  const { file, scenario } = found;
  const sha = store.names[file.card];
  if (sha === undefined) throw new Error(`Scenario card ${file.card} is not pinned`);
  return {
    id,
    version: 1,
    title: scenario.title,
    instructions: scenario.instructions,
    expectedOutcome: scenario.expectedOutcome,
    oracleSha256: sha,
    clauseIds: runnerClauseIds(file.card, scenario.clauses),
  };
}

export function runnerScenario(id: string, gameId: GameId): CardTestScenario {
  const found = scenarioById.get(id);
  const metadata = runnerScenarioMetadata(id);
  if (found !== undefined && metadata !== null) {
    const { file, scenario } = found;
    const built = buildCardScenario(file, scenario, resolveCard, { gameId });
    const engine = built.engine;
    return {
      metadata,
      seed: built.seed,
      seats: built.players.map((config) => ({
        seat: config.id,
        config,
        deckSnapshotId: null,
        summary: {
          seat: config.id,
          deckId: config.deckId,
          label: config.id,
          commanderNames: [],
          colorIdentity: [],
          archetypeTag: 'card-test-lab',
        },
      })),
      engine,
      decisionProviderOverrides: Object.fromEntries(
        CARD_SCENARIO_SEATS.filter((seat) => seat !== 'P1').map((seat) => [
          seat,
          scriptedSeat(seat, scenario, () => engine),
        ]),
      ),
    };
  }
  throw new Error(`Unknown runner scenario ${id}`);
}
