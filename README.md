# On Time

A small home-screen app for keeping timecards on time: streaks, XP, badges and a quarterly on-time rate, with a calmer view for a manager.

- **Locked by passphrase.** The data in `data/vault.json` is encrypted (AES-GCM, key from PBKDF2-SHA256). Each passphrase opens one view. The app remembers the key on the device until you lock it.
- **Installable.** Add it to the Home Screen on iPhone or Android and it runs like an app, offline too.
- **Pings.** Opt in from the app. The owner gets reminders only in the 2 days before a card is due, and only while it isn't in (10 AM and 6 PM, at most 4 a week). Both views get one ping when a card goes in. Every ping says what to do; a reminder opens straight to the Submit button. The app lists recent pings as To do, Done or No action needed, puts a 1 on the app icon while a card needs submitting, and clears old reminders once the card is in. A small Cloudflare Worker (`worker/`) stores push subscriptions and sends Web Push (RFC 8291 and RFC 8292, WebCrypto only).
- **Badges.** Peelable holographic stickers in four tiers (Common pearl, Rare gold, Epic holo, Legendary oil slick with glitter). Hover tilts the sticker, moves the glare, peels up the nearest corner and plays its animated emoji; tap opens a big view. Locked stickers sit on the backing sheet with how close they are. Animations are Google's [Noto animated emoji](https://googlefonts.github.io/noto-emoji-animation/) (CC BY 4.0), played with [lottie-web](https://github.com/airbnb/lottie-web) (MIT, `vendor/`).

## Update the data

Private data and secrets live outside the repo, in `~/.config/on-time/` (`source.json`, `secrets.json`).

```bash
node tools/publish.mjs            # re-encrypt data/vault.json
node tools/publish.mjs --notify   # also send the celebration ping
```

Then commit and push. GitHub Pages serves the site.

## Push helper

```bash
cd worker
npx wrangler kv namespace create SUBS        # once; put the id in wrangler.toml
npx wrangler secret put ADMIN_TOKEN          # and TOKEN_OWNER, TOKEN_MANAGER, VAPID_PRIVATE
npx wrangler deploy
```
