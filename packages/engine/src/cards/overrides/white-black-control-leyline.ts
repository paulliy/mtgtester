import { replaceCard } from './index';

export function registerWhiteBlackControlLeylineOverrides(): void {
  replaceCard(
    'f4e32fc1-1b8d-441e-8e76-71f19f98e925',
    'Leyline of the Void',
    [
      'unrecognized rules text: "If a card would be put into an opponent\'s graveyard from anywhere, exile it instead."',
    ],
    {
      ruleStatics: [
        { kind: 'graveyardToExile', scope: 'opponents', basis: 'owner', includeTokens: false },
      ],
    },
    'Redirects opponent-owned cards but not tokens.',
    'append',
  );
}
