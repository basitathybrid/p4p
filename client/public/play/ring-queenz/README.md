# Ring Queenz (release 3.1)

From the package the owner sent on 2027-01-02 (`Ring-Queenz-v3.zip`), the offline edition. A game of skill: four in a row is a hit, two hits win the fight. There are ten computer rivals, from Rookie to Queen; each gives **10 Play4Perks points** the first time it is beaten in a week, in the weekly meter (`ring-queenz` in `server/miniGames.js`). Our changes:

- One big file became plain modules with the pictures and sounds beside them. The pictures are saved as WebP inside.
- `rules.js`: the package's rules and computer fighter written out again; 2,517 fights (65,414 moves) went exactly the same way as with the package's own code.
- `run.js` and `corner.js`: in the app the luck of a fight comes from a number of the server, which fights the same fight again with the player's moves before it gives the points. After a change in `rules.js` or `run.js` run `node server/games/build-engines.js`.
- `game.js`: the package's screens, with our texts about the points. Left out: playing online in rooms, its sign-in and its own daily points; they need the package's own server. Two players on one device stays, without points.
- The record (wins, streak) is kept on the player's device. After a win the next rival not beaten yet comes; a lost fight does not move the player down.

It opens at /customer/games/ring-queenz, upright or sideways.
