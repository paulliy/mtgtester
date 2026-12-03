Type line: Legendary Creature — Time Lord Doctor

Behavior:
{"triggers":[{"kind":"triggered","trigger":{"when":"endStep","player":"you"},"optional":true,"targets":[],"effects":[{"op":"putCountersEach","selector":{"kind":"allOf","of":[{"kind":"controller","who":"you"},{"kind":"type","value":"Creature"},{"kind":"not","of":{"kind":"attackedThisTurn"}},{"kind":"not","of":{"kind":"enteredThisTurn"}}]},"counter":"+1/+1","count":1},{"op":"untapEach","selector":{"kind":"allOf","of":[{"kind":"controller","who":"you"},{"kind":"type","value":"Creature"},{"kind":"not","of":{"kind":"attackedThisTurn"}},{"kind":"not","of":{"kind":"enteredThisTurn"}}]}}]}]}
