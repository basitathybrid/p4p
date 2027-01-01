# Stella's Magic Rose (release 6)

From the package the owner sent on 2027-01-02 (`P4P-Stellas-Magic-Rose-v6.zip`), the offline edition. A game of luck with points of its own: **just for fun, it gives no Play4Perks points** (`fun` in `server/miniGames.js` and `client/src/data/gameTiles.js`). Our changes:

- The page is plain HTML and modules in place of one 11 MB file with React inside: 2.6 MB, and the pictures load by themselves. They keep their names and size in pixels but are saved as WebP inside, at quality 95. Browsers look at the content, not at the name.
- Left out: the hosted edition with its sign-in, its database and its network calls. The game is saved on the player's device only.
- `game.js`: the texts say that the points stay in this game; `app.start()` and `app.over()` tell our page when a game is played, for the grandmaster's numbers.
- `style.css`, at the end: room for our back button.
- The rules, payouts and timing (`rules.js`, `turn.js`) are the package's own.

It opens at /customer/games/stellas-magic-rose, upright or sideways.
