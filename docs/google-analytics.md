# Google Analytics (GA4)

The player side of the app (public home page, login, sign-up and every `/customer` page) can report to Google Analytics. Supervisor and staff screens are never counted.

It is **off** until a Measurement ID is set on the server, so each server decides for itself.

## Switching it on

1. In Google Analytics: **Admin → Data streams → (the web stream)**. Copy the **Measurement ID** (`G-…`).
2. On the server, open the website's `app-config.js` (the deploy never overwrites it) and add the ID:

   ```js
   window.__APP_CONFIG__ = {
     API_URL: '…',
     GA_MEASUREMENT_ID: 'G-AB12CD34EF',
   };
   ```

   No rebuild or redeploy is needed: players get it the next time they open the app.
3. Use a different ID on devapp (a separate "Play4Perks Test" property) or leave it out there.

To switch it off again, remove the line or set it to `''`.

## One setting in Google Analytics

The app sends its own page views with clean addresses, so Google's automatic copy must be off, or every screen is counted twice:

**Admin → Data streams → (the web stream) → Enhanced measurement → ⚙ → Page views → Show advanced settings → untick "Page changes based on browser history events" → Save.**

Leave the rest of Enhanced measurement as it is.

## What is sent

- A page view for every screen a player opens, with record numbers replaced (e.g. `/customer/feed/post`) and no `?…` part.
- These named actions:

  | Event | When |
  |---|---|
  | `sign_up` | A sign-up is verified with the code |
  | `login` | A player logs in |
  | `claim_game_credit` | A player asks for game credit (`credit_amount`, `game_name`) |
  | `open_game` | A player opens a game (`game_name`, `where`: lounge or external) |
  | `chat_message_sent` | A player sends a chat message (`with_file`) |
  | `feed_post_created` | A player posts in the community feed (`picture_count`) |
  | `feed_comment_added` | A player comments in the feed |

- Never sent: phone numbers, names, player or record IDs, or anything typed into forms. Google signals and ad personalisation are switched off.

Google's script (`googletagmanager.com`) is only loaded once a player opens a counted page.

The code is in `client/src/analytics.js` (tests: `client/src/analytics.test.js`).
