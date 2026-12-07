Type line: Creature — Goblin Warrior

Behavior:
{"triggers":[{"kind":"triggered","trigger":{"when":"enters","subject":{"kind":"self"}},"optional":false,"targets":[],"effects":[{"op":"eachOpponentDamage","amount":{"kind":"const","n":1}},{"op":"damageEach","selector":{"kind":"allOf","of":[{"kind":"controller","who":"opponents"},{"kind":"anyOf","of":[{"kind":"type","value":"Creature"},{"kind":"type","value":"Planeswalker"}]}]},"amount":{"kind":"const","n":1}}]}]}
