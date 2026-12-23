export function registerWhiteBlackControlProtectionStackOverrides(): void {
  // Reprieve: no override needed — "Return target spell to its owner's hand" now parses as a spell
  // line. Deleted rather than kept-empty.
  //
  // Mother of Runes and Sejiri Shelter: no override needed — "target creature you control gains
  // protection from the color of your choice until end of turn" now parses as an ordinary effect
  // sentence, both as Mother's tap ability and as Sejiri Shelter's spell. Deleted rather than
  // kept-empty.
  // Rebuff the Wicked: no override needed — "counter target spell that targets a permanent you
  // control" now parses as a spell line with the same target restriction. Deleted rather than
  // kept-empty.
}
