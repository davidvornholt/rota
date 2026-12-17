---
name: rota
description: Read and plan the user's wardrobe in Rota with the rota command, and show pictures of their garments. Use when the user asks what to wear, wants to discuss or plan an outfit for a day or an occasion, asks about their clothes, saved outfits, laundry, the weather for getting dressed, or what they wore before, wants an outfit saved, planned, or recorded as worn, wants a new garment reviewed and accepted, a garment's details corrected, a setting such as wears between washes changed, or states a lasting style preference, or has given away or stopped wearing a garment.
---

# Rota

Run `rota --help` for commands and `rota <command> --help` for options. Output is JSON on stdout. Errors are JSON on stderr, `{"error":{"tag","message"}}`, and exit 1, or 2 for invalid arguments.

- If a command reports `NotSignedIn`, ask the user to run `rota login` in their own terminal. It waits for the user to approve a code in the browser, so don't run it yourself.
- Show garments to the user: embed each path that `rota garments picture <id...>` prints in your reply as `![name](/absolute/path)`. Use `--width 320` for several garments at once and the default 640 for a closer look.
- Use the ids that commands print. Garments with `inLaundry: true` aren't available until `readyOn`.
- A new garment waits with status `review`, which only `rota garments list --all` shows. Check what Rota read from the photo, correct wrong fields with `rota garments edit`, then accept it.
- A garment's own `wearBudget` overrides its category's in the settings' `wearBudgets`; `null` follows the category. `styleNote` holds the user's lasting style preferences, which every proposal follows after the day's occasion. When the user states a new one, read the current note, replace any preference the new one revises, keep the rest, and save the whole note with `rota settings set --style-note`.
- When the user has given a garment away or stopped wearing it, retire it. Delete a garment or an outfit only when the user asks.
- A complete outfit has a top and a bottom, or a dress.
- On a day with `cleanTop: true` in `rota day show`, pick a top or dress with `wearsSinceWash: 0`; on other days, prefer one that has been worn but still has wears left before its wash.
- Only today and tomorrow can be planned. For an occasion further ahead, save the outfit with `rota outfits save` and plan it once the day is tomorrow.
- Today can be recorded as worn only once, so run `rota day wear` only when the user says they wore the outfit.
- `rota outfits save --id <id>` replaces the outfit's collections too, so pass every collection it should keep.
