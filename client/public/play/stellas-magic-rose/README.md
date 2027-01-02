# Stella's Magic Rose (release 6)

From the package the owner sent on 2027-01-02 (`P4P-Stellas-Magic-Rose-v6.zip`), the offline edition. A game of luck with a balance of its own. Once a day a finished run (500 in the game) gives **50 Play4Perks points** in the weekly meter (`daily` in `server/miniGames.js` and `client/src/data/gameTiles.js`). Our changes:

- The page is plain HTML and modules in place of one 11 MB file with React inside: 2.6 MB, and the pictures load by themselves. They keep their names and size in pixels but are saved as WebP inside, at quality 95. Browsers look at the content, not at the name.
- Left out: the hosted edition with its sign-in, its database and its network calls. The game is saved on the player's device.
- `points-game.js` (with `../shared/daily-game.js`) and `run.js`: in the app the luck of a run comes from a number of the server, and the server plays the spins again before it gives the points. After a change in `rules.js` or `run.js` run `node server/games/build-engines.js`.
- `game.js`: the texts about the points; `app.start()` and `app.over()` tell our page when it is played for practice, for the grandmaster's numbers.
- `style.css`, at the end: room for our back button.
- The rules, payouts and timing (`rules.js`, `turn.js`) are the package's own.

It opens at /customer/games/stellas-magic-rose, upright or sideways.
