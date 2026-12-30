const plain = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]/g, '')

// Finds games by name, or by the name painted on their picture (`alsoCalled`). Spaces and capitals don't matter.
export function searchGames(games, text) {
  const wanted = plain(text)
  if (!wanted) return games
  return games.filter((game) => [game.name, game.alsoCalled].some((name) => plain(name).includes(wanted)))
}
