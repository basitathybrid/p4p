# Perk Pop (build 1.4.1)

From the package the owner sent on 2026-12-31 (`Perk_Pop_Developer_Package.zip`), the `source/dist` folder. Our changes:

- The pictures keep their names and size in pixels but are saved as WebP inside, at quality 95: 3 MB in place of 17.6 MB. Browsers look at the content, not at the name.
- Left out: the WordPress parts, documents and tools.
- `app.js` (look for `APP`): inside our app the server deals the board, and every move is written down and sent when a level is won. The server plays the moves again in the same `engine.js` (`server/games/perkPopEngine.js`, a test keeps the two the same) and gives the point. Rounds are not kept on the phone, where they could be changed. Every level gives its point once a week.
- `*.css`, `index.html`: a phone on its side always gets the sideways layout, also a small one (559 to 700 pixels wide), and a low one is packed tighter.
- `index.html`: room for our back button, the wording about points, `../points.js`.

It opens at /customer/games/perk-pop, upright or sideways. Opened on its own it is the package's game, without points.
- `app.js`: a lost level and going back to its start page are told to our page (`APP.over`), so only real playing time is counted.
