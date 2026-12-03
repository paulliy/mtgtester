Type line: Sorcery

Behavior:
{"spellAbility":{"kind":"spell","targets":[],"effects":[{"op":"exileEach","selector":{"kind":"type","value":"Creature"}},{"op":"conditionalEffect","condition":{"kind":"compareValues","left":{"kind":"cardTypesInYourGraveyard"},"cmp":">=","right":{"kind":"const","n":3}},"then":[{"op":"createToken","spec":{"name":"Angel","typeLine":"<text>","types":["Creature"],"subtypes":["Angel"],"colors":["W"],"power":4,"toughness":4,"keywords":["flying"]},"count":{"kind":"const","n":1}}],"else":[]}]}}
