# On Time

A small home-screen app for keeping timecards on time: streaks, XP, badges and a quarterly on-time rate, with a calmer view for a manager.

- **Locked by passphrase.** The data in `data/vault.json` is encrypted (AES-GCM, key from PBKDF2-SHA256). Each passphrase opens one view. The app remembers the key on the device until you lock it.
- **Installable.** Add it to the Home Screen on iPhone or Android and it runs like an app, offline too.
- **Pings.** Opt in from the app to get a notification when a card goes in. A small Cloudflare Worker (`worker/`) stores push subscriptions and sends Web Push (RFC 8291 and RFC 8292, WebCrypto only).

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
