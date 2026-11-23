# Goku's Tanki Tweaks

An unofficial desktop client for [Tanki Online](https://tankionline.com) with a battle HUD you can rearrange, and a set of quality-of-life tweaks for the lobby, the battle list, the garage and more.

It loads the official game and changes a few things on the way. The game itself, your account and the battles stay exactly as they are.

> **Read this first.** This is a fan project, not made or supported by Tanki Online. Modifying the game client is against the game's license agreement (EULA §7.2), even though nothing here changes gameplay or gives an advantage. Use it at your own risk. Please don't post links to it in the game chat (game rule 3.7).

## Features

Everything can be switched on and off in the **F8 menu**: Battle HUD, Lobby HUD, Players & accounts, Music.

**Battle HUD**
- Hide, move and resize HUD elements: radar, team score, battle fund, overdrive, supplies, nuclear / alteration buttons, chat and more, with snapping to the screen's centre lines.
- Start from the game's *Normal* or *Centered* layout, save your own presets and share them as a code.
- Overdrive time left as `1:23` or `83s` instead of %.
- Tab statistics: choose its columns; a battle timer (how long you've been in the battle) next to the battle's options; the title with mode and type, e.g. "Scope CTF (PRO battles)".
- CTF: flag taken / dropped / returned messages with the game's flag icons, a stronger flag blink, flag return timers.
- Copy buttons in the battle chat log (e.g. to paste into a translator).
- A **see-through end screen**: the battlefield stays visible behind the results and the battle chat stays usable, with a strip on top (map, mode, result in team colours, duration) and your own stats as the panel's footer: damage dealt, damage taken, health restored, distance driven, and the supplies you used (with the game's supply icons).
- Your own name in Tab can be clicked like everyone else's (Copy name, Profile).

**Lobby**
- Quick buttons in place of PLAY (Quick battle, Pro battles, Modes, event) and a favourite in one click.
- Battle list: a map column, the fund at the end, sorting, arrow-key navigation, friends shown per team.
- A battle link field: paste a link, press Enter, and the battle opens (private ones too).
- The battle list from the pause menu, to switch battles without going back to the lobby first.
- Friends list: which map your friends play and the score (in Pro and custom battles: the server doesn't tell for matchmaking ones).
- Battle creation: option switches right in the list, all on / all off, and **battle presets** that create a battle in one click (Alt+C, arrow keys and Enter in their list).
- Garage: an item search (turrets and hulls together; paints with their rarity and your favourites), a tab bar under the items, a Paints card.
- Augments, skins and shot colours: a search with suggestions (picture, equipped / price / owned), and one "n more to unlock" card instead of rows of locked "?" cards.
- **Match history**: your battles with result, scoreboard, ranks and win rate, your own stats per battle; delete all or one category.
- **Account switcher**: switch between your accounts from the top bar, or open another account in a window of its own and play both side by side. Uses the game's own "remember me" login: no passwords are stored. Windows in the background keep running at full speed (so a minimized window doesn't get the game's AFK pause). Every account keeps its own settings (HUD, controls, graphics ...); a new one starts with the default settings (your graphics taken over).
- **Profiles** (top of the game's Settings → GAME): several sets of all your settings per account (controls, mouse, graphics, sound, HUD and the client's), saved as you change them. Switch with a click, and share one as a code: import it as a new profile, or paste it into an existing one (also how you bring your setup to another account). A code carries the client's settings and the game's battle, sound and control settings, not the graphics (they belong to each PC).
- Click your name in the top bar (or top left in a battle) to open your profile; profiles open in a window of the client, in front of the game.
- The time and date in the top bar.
- Skips "Press any button to start".

**Music**
- A **Spotify panel** (F9): the song playing, play / pause, next, shuffle, repeat, volume, plus keys for previous / play-pause / next. Needs a one-time setup, see [Spotify panel](#spotify-panel).

## Install (Windows)

1. Install **Node.js LTS** from https://nodejs.org (the default options are fine).
2. Get this repository: either `git clone https://github.com/vamosalaplaya17/GokusTankiTweaks.git`, or on GitHub **Code → Download ZIP** and unzip it.
3. Open a terminal in that folder and run:
   ```
   npm install
   ```
   This downloads Electron (about 100 MB) into `node_modules`.

## Start

```
npm start
```

The first time, log in to the game as usual. The client keeps its own login, separate from the official client.

To update later: `git pull` (or download the ZIP again), then `npm install` and `npm start`.

## Keys

| Key | What it does |
|---|---|
| **F8** | Open / close the menu |
| **F9** | Spotify panel |
| Alt+F10 / F11 / F12 | Spotify: previous / play-pause / next (needs Premium; your keyboard's media keys work too) |
| Ctrl+F | Into the search / battle link field of the screen you're on |
| Alt+C | Battle presets (in the battle list) |
| Esc | Leave the HUD editor; close a profile window |
| F5 / Ctrl+R | Reload the game |
| F12 | Developer tools |

The client's keys (the first five rows) can be changed in the game's Settings → Controls, group "Tanki Tweaks", key combinations with Ctrl / Alt / Shift included.

## Editing the HUD

1. Press F8 and switch on **Custom battle interface**, then pick a preset (*Normal* or *Centered*).
2. Click **Edit layout** (best during a battle).
3. Click an element to select it, drag it to move it, drag a corner square to resize it. Near the screen's centre lines it snaps.
4. *Reset selected* puts one element back, *Reset preset* the whole layout.

Some options (own HP bar, nicknames, teammates' HP bars) can only *hide* things: the client never shows anything the game itself hides. Enemy HP bars stay hidden.

## Spotify panel

The panel shows what you're playing on Spotify (on your PC, phone or any other device) and lets you control it without leaving the game. Seeing the song works with any account; play / pause, skipping, shuffle, repeat and volume need **Spotify Premium**.

**Why a setup is needed:** to talk to Spotify, a program needs a registered "Spotify app". Spotify only lets a handful of hand-picked accounts use someone else's app like this, so you make your own. It's free, takes about two minutes, and you only do it once.

### 1. Create your Spotify app

1. Go to https://developer.spotify.com/dashboard and log in with your normal Spotify account. The first time, accept the developer terms (and confirm your email address if Spotify asks).
2. Click **Create app** and fill in:
   - **App name:** anything, e.g. `Tanki Tweaks`
   - **App description:** anything, e.g. `Spotify panel in Tanki`
   - **Website:** leave empty
   - **Redirect URIs:** type exactly `http://127.0.0.1:43821/callback` and click **Add**
     (it must be `127.0.0.1`, not `localhost`)
   - **Which API/SDKs are you planning to use?** tick **Web API**
3. Accept the terms and click **Save**.
4. On your app's page, open **Settings**. Under **Basic Information** you see the **Client ID** (32 letters and digits): copy it. You don't need the Client secret.

### 2. Connect the panel

1. Start the client and press **F9**.
2. Click **Use your own Spotify app (Client ID)** and paste your Client ID.
3. Click **Log in with Spotify**. Your browser opens Spotify's page: log in if asked and click **Agree**. The browser then says you can close it.
4. Back in the game, start a song in Spotify on any device: the panel shows it.

The client remembers your Client ID and the login; next time, F9 is all you need. The panel can be dragged anywhere, and its key can be changed in the game's Settings → Controls.

**Problems?**
- *"INVALID_CLIENT: Invalid redirect URI"* in the browser: the redirect URI in your app's settings isn't exactly `http://127.0.0.1:43821/callback`.
- *"Nothing is playing"*: open Spotify somewhere and play a song; the panel controls whichever device is playing.
- *Friends want to use your app:* add them under **User Management** in your app's settings (name and the email of their Spotify account), or they make their own.

## Where your data is

Settings, the match history, saved accounts and the client's game login are in `%APPDATA%\Tanki HUD Client` (each account's own settings, the client's and the game's, in `profiles.json`) (the folder keeps the project's old name, so nothing gets lost). No passwords are stored: the account switcher keeps the game's own "remember me" login, and like the Spotify login it's encrypted with Windows' own protection for your user (never saved as plain text). Only the game's own page can ask the client for them. Links the game opens (forum, payment, ...) open in your normal browser; only players' profiles open in a window of the client (Esc closes it).

## If something shows "unavailable"

Each game update ships a new game script. The client finds its places in it by code shape, not by names, so most updates change nothing. If a place can't be found, only that feature stops working (the F8 menu says which), and the game itself runs normally.

1. Press F5 once.
2. If it stays, open an issue and attach `%APPDATA%\Tanki HUD Client\hud-log.txt`: it records whether the game script was caught and patched.

## How it works

| File | Role |
|---|---|
| `src/main.js` | Opens the game window, catches the game's main script while it loads and patches it, saves settings, the menu key, the match history |
| `src/patcher.js` | The patches: each one finds its spot in the game script by a pattern that must match exactly once, and hooks it up to the client |
| `src/preload.js` | Runs inside the game page: the F8 menu, the HUD editor, and all the lobby features |
| `src/spotify.js` | Spotify login (OAuth with PKCE, in your browser) and player controls |
| `src/accounts.js` | Saved accounts for the account switcher |

- HTML parts of the HUD are moved with CSS, so changes show live.
- Canvas parts (radar, supplies) are drawn by the game itself: the patches swap a few fixed numbers in the game script for calls into the client, which answers with your settings.
- The game's service worker (a background cache) is removed at startup, as a cached script would skip the patches. The game runs fine without it.

No game files are included in this repository: the client patches the game's script in memory each time it loads.

## License

[MIT](LICENSE). Tanki Online and its content belong to their owners; this project isn't affiliated with them.
