# Mr. M: Knockout Kang (build V12)

From the package the owner sent on 2026-12-30 (`Knockout_Kang_WordPress_Developer_Package_v12.zip`), the `dist` folder. Our changes:

- The pictures keep their names and size in pixels but are saved as WebP inside: 15 MB in place of 49 MB, at quality 98. Browsers look at the content, not at the name.
- Left out: two files the game does not use, the web manifest, and the WordPress parts, tests and documents.
- `index.html`: the note under the result, no manifest. `game.js`: the "new tab" link names index.html; no full screen button where full screen is not allowed. `style.css`: room for our back button, and Power beside Duck so it does not cover the fighters.

It opens at /customer/games/knockout-kang. It tells the page around it when a run starts, how many points it has and when it ends (`../points.js`); the server decides what is added to a player's balance (`server/miniGames.js`).
