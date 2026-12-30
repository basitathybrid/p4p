# Gorilla Smash (build V10)

From the package the owner sent on 2026-12-30 (`Gorilla_Smash_WordPress_Developer_Package_V10.zip`), the `game` folder. Our changes:

- The pictures keep their names and size in pixels but are saved as WebP inside, at quality 98: 15 MB in place of 53 MB. Browsers look at the content, not at the name.
- Left out: the WordPress parts, documents and tools.
- `index.html`: the wording about points. `main.js`: Start does not ask for full screen (the game fills the page already), and there is no full screen button where full screen is not allowed. `style.css`: room for our back button.

It opens at /customer/games/gorilla-smash. Its points are for practice: nothing is added to a player's balance.
