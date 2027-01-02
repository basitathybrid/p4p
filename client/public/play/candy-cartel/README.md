# Candy Cartel (release 4)

From the package the owner sent on 2027-01-02 (`P4P-Candy-Cartel-v4.zip`), the offline edition. A game of luck with a balance of its own. Once a day a finished round (400 in the game) gives **50 Play4Perks points** in the weekly meter (`daily` in `server/miniGames.js` and `client/src/data/gameTiles.js`), like Stella's Magic Rose. Our changes:

- One 31 MB file became plain modules with the pictures and sounds beside them (5.3 MB), loaded when needed. The pictures keep their names and size in pixels but are saved as WebP inside.
- `rules.js`: the package's rules written out again; 277,507 spins of 4,000 rounds gave exactly the same results as the package's own code.
- `run.js`, `points-game.js` (with `../shared/daily-game.js`) and `bank.js`: in the app the luck of a round comes from a number of the server, and the server plays the spins again before it gives the points. After a change in `rules.js` or `run.js` run `node server/games/build-engines.js`.
- `game.js`: the package's screens, with our texts about the points and without its sign-in and its server.
- `style.css`, at the end: room for our back button.

It opens at /customer/games/candy-cartel, upright or sideways.
