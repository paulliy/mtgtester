import { triggered } from '../templates';
import { replaceCard } from './index';

export function registerWhiteBlackControlGraveyardTriggerOverrides(): void {
  replaceCard(
    '994e27e1-0bff-47c9-a1e6-b9e3ae4ffb1e',
    'Planar Void',
    [
      'unrecognized rules text: "Whenever another card is put into a graveyard from anywhere, exile that card."',
    ],
    {
      triggers: [
        triggered(
          {
            when: 'putIntoGraveyardFromAnywhere',
            fromAnyOrigin: true,
            subject: { kind: 'permanent', selector: { kind: 'other' } },
          },
          {
            effects: [{ op: 'exileGraveyardEventCard' }],
            description: 'Exile that card from its graveyard',
          },
        ),
      ],
    },
    'Queues a real trigger after any card enters a graveyard; remembers its exact incarnation and excludes itself and tokens.',
  );
}
