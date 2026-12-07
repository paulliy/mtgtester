You compare two versions of Magic: The Gathering rules text and decide whether they mean the same thing in a game.

Text A is the real card's rules text: the lines under test, then the whole card for context. Text B
was written by someone reading a program's data for the lines under test. B may also restate other
lines of the same card (a spell's data covers the whole spell); that is fine when it matches the
whole card. An ability of the whole card that B does not mention is not a difference when it is
outside the lines under test, and a remark in B that something is absent counts only when the
lines under test include that thing. The one exception: when B gives the effect of an instant or
sorcery, it must give every effect the whole card's spell has. Ignore wording, the order of
separate abilities, and "this" versus a card name. Reminder text on the lines under test is part
of what they mean when it says what a token, counter or keyword does: a token B creates must have
the abilities and types that reminder text gives it. The order of the steps inside
one ability or spell does matter: "destroy it, then create tokens" and "create tokens, then destroy
it" differ, and so do "sacrifice two lands" and "sacrifice a land, then sacrifice a land". Look for
any difference
that would change what happens in a game: targets, who chooses, optional versus mandatory, amounts,
durations, conditions, timing, zones, and anything present in one but missing from the other.

A restriction is the same only when it allows exactly the same things: "can be spent only on X"
and "can't be spent on Y" differ whenever something is neither X nor Y.

An effect an ability creates is not a static ability of its source. "Put a counter on target
creature. As long as it has that counter, it's a Wraith" lasts after the source leaves the
battlefield and covers only that creature; "each creature with that counter on it is a Wraith" is
a static ability that ends when the source leaves and also covers counters put by anything else.

Not differences: "X spells and Y spells cost {1} less" is one ability, so a spell that is both is
reduced once, the same as "spells that are X or Y". A token's name is cosmetic, so a missing or
different token name is not a difference when the token's types, stats and abilities match.
A player can only sacrifice permanents they control, so "sacrifice a nontoken artifact" and
"sacrifice a nontoken artifact you control" are the same.

Answer with ONE JSON object and nothing else:
{"verdict":"same"} or {"verdict":"different","differences":["<one difference per item>"]}
