import { ofType } from '../selector';
import {
  CONTRACT_AURA,
  WARRIOR_1_1_RED,
} from '../tokens';
import { defineCard } from './index';


export function registerW1RemainingOverrides(): void {
  defineCard(
    'cba58942-b98c-45aa-8651-7dc666e31c93',
    'Fumiko the Lowblood',
    ['~ has bushido X, where X is the number of attacking creatures.'],
    {
      triggers: [
        {
          kind: 'triggered',
          trigger: { when: 'blocks', subject: { kind: 'self' } },
          targets: [],
          effects: [
            {
              op: 'pumpUntilEot',
              target: 'source',
              power: { kind: 'attackingCreatures' },
              toughness: { kind: 'attackingCreatures' },
            },
          ],
          description: 'Bushido X — blocks',
        },
        {
          kind: 'triggered',
          trigger: { when: 'becomesBlocked', subject: { kind: 'self' } },
          targets: [],
          effects: [
            {
              op: 'pumpUntilEot',
              target: 'source',
              power: { kind: 'attackingCreatures' },
              toughness: { kind: 'attackingCreatures' },
            },
          ],
          description: 'Bushido X — becomes blocked',
        },
      ],
    },
  );

  // Ghalta and Mavren no longer needs an override: the interpreter reads "create a tapped and
  // attacking X/X … token" as createTokenAttacking with the same X, and the Vampire mode as the
  // same createToken.

  defineCard(
    'f4310dfd-52eb-4c1f-b1ad-bfbc9b50fe7b',
    'Nova Flame',
    [
      'Put X +1/+1 counters on target creature you control. It deals damage equal to its power to each other creature.',
    ],
    {
      spellAbility: {
        kind: 'spell',
        targets: [{ kind: 'creature', controller: 'you' }],
        effects: [
          { op: 'putCounters', target: 0, counter: '+1/+1', count: { kind: 'xValue' } },
          {
            op: 'damageEach',
            selector: ofType('Creature'),
            amount: { kind: 'powerOfTarget', target: 0 },
            source: 0,
            exceptSource: true,
          },
        ],
        description: 'Put X counters on your creature; it deals its power to each other creature',
      },
    },
  );

  const auraCount = { kind: 'aurasYouControlAttachedToCreatures' } as const;
  defineCard(
    'bd92cacd-c7d8-43a2-a261-ea4754fefdc5',
    "Sage's Reverie",
    [
      "When this Aura enters, draw a card for each Aura you control that's attached to a creature.",
      "Enchanted creature gets +1/+1 for each Aura you control that's attached to a creature.",
    ],
    {
      triggers: [
        {
          kind: 'triggered',
          trigger: { when: 'enters', subject: { kind: 'self' } },
          targets: [],
          effects: [{ op: 'draw', count: auraCount }],
          description: 'Draw for each Aura you control attached to a creature',
        },
      ],
      staticEffects: [
        {
          affects: { kind: 'attachedToSource' },
          op: { layer: 7, sublayer: 'd', power: auraCount, toughness: auraCount },
        },
      ],
    },
  );

  const scrivTrigger = {
    targets: [{ kind: 'creature', controller: 'opponent' }] as const,
    effects: [{ op: 'createAttachedToken', spec: CONTRACT_AURA, target: 0 }] as const,
    description: 'Create a Contract attached to target creature an opponent controls',
  };
  defineCard(
    '64c986f0-e786-419c-9b51-8c316c8fae0e',
    'Scriv, the Obligator',
    [
      'Whenever ~ enters or attacks, create a white Aura enchantment token named Contract attached to target creature an opponent controls. The token has enchant creature and "Whenever enchanted creature attacks, it gets +2/+0 until end of turn if it\'s attacking one of your opponents. Otherwise, its controller loses 2 life."',
    ],
    {
      triggers: [
        {
          kind: 'triggered',
          trigger: { when: 'enters', subject: { kind: 'self' } },
          targets: [...scrivTrigger.targets],
          effects: [...scrivTrigger.effects],
          description: scrivTrigger.description,
        },
        {
          kind: 'triggered',
          trigger: { when: 'attacks', subject: { kind: 'self' } },
          targets: [...scrivTrigger.targets],
          effects: [...scrivTrigger.effects],
          description: scrivTrigger.description,
        },
      ],
    },
  );

  // Coverage PR01: choosing both needs ANY commander you control (controlsACommander), checked
  // as the spell is cast. Each mode announces only its own target.
  defineCard(
    'd8df9813-0376-4d30-8cdc-30451fb67726',
    'Will of the Mardu',
    [
      'Choose one. If you control a commander as you cast this spell, you may choose both instead.',
      '• Create a number of 1/1 red Warrior creature tokens equal to the number of creatures target player controls.',
      '• ~ deals damage to target creature equal to the number of creatures you control.',
    ],
    {
      spellAbility: {
        kind: 'spell',
        targets: [{ kind: 'player' }, { kind: 'creature' }],
        effects: [],
        modes: {
          minChoices: 1,
          maxChoices: 1,
          maxChoicesIf: { condition: { kind: 'controlsACommander' }, maxChoices: 2 },
          options: [
            {
              description: 'Create a 1/1 red Warrior for each creature target player controls',
              effects: [
                {
                  op: 'createToken',
                  spec: WARRIOR_1_1_RED,
                  count: {
                    kind: 'countPermanentsControlledByTarget',
                    target: 0,
                    selector: ofType('Creature'),
                  },
                },
              ],
              targetSlots: [0],
            },
            {
              description:
                'Deal damage to target creature equal to the number of creatures you control',
              effects: [
                {
                  op: 'dealDamage',
                  target: 1,
                  amount: { kind: 'countPermanents', selector: ofType('Creature'), scope: 'you' },
                },
              ],
              targetSlots: [1],
            },
          ],
        },
      },
    },
  );
}
