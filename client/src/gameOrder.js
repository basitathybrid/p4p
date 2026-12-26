// The games in the order the game room's owner chose. Games that are not in the list (new ones)
// keep their usual place after the others; names we no longer have are skipped.
export function orderGames(games, order) {
  const place = (game) => { const index = (order || []).indexOf(game.id); return index < 0 ? Infinity : index }
  return games.map((game, index) => ({ game, index }))
    .sort((a, b) => (place(a.game) === place(b.game) ? a.index - b.index : place(a.game) - place(b.game)))
    .map(({ game }) => game)
}
