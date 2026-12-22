# Goku's Tanki Tweaks

An unofficial desktop client for [Tanki Online](https://tankionline.com) with a battle HUD you can rearrange, replays of your battles, and a set of quality-of-life tweaks for the lobby, the battle list, the garage and more.

[Download for Windows](https://github.com/vamosalaplaya17/GokusTankiTweaks/releases/latest) · [What's new](CHANGELOG.md)

It loads the official game and changes a few things on the way. The game itself, your account and the battles stay exactly as they are.

> **Read this first.** This is a fan project, not made or supported by Tanki Online. Modifying the game client is against the game's license agreement (EULA §7.2), even though nothing here changes gameplay or gives an advantage. Use it at your own risk. Please don't post links to it in the game chat (game rule 3.7).

## Features

Press **F8** or click **TWEAKED** on the lobby logo to open or close settings. Search by name or description. The search field stays visible as you scroll. Press **Esc** to clear a search, then **Esc** again to close the menu. Drag the title bar to move the menu or double-click it to restore its default position.

The **F8 menu** groups settings under Battle HUD (during a battle), In battle, Main menu, Battle list, Garage, Players & accounts, Music and General.

**Battle HUD**
- In the editor, Ctrl+click to select multiple elements. Use **Align** for alignment and spacing, or **Tips** for shortcuts and notices. Esc closes an open popup first.
- Hide, move and resize HUD elements: radar, team score, battle fund, kill feed, overdrive, supplies, nuclear / alteration buttons, chat and more, with snapping to the screen's centre lines.
- Start from the game's *Normal* or *Centered* layout, save your own presets and share them as a code.
- **Overdrive display** shows charge as a percentage or an estimated countdown such as `1:23` or `83s`. The timer holds at one second until the game confirms readiness.
- **Tab statistics** uses a charcoal panel with a darker header. Each HUD preset has its own choices under **F8 → Battle HUD → Tab statistics**. Nicknames stay visible. Score, kills/deaths, K/D ratio, gear score, turret, hull, protections and the totals below the teams each have a separate switch. Hover over the equipment icons to see augment names. The header timer shows time since you joined the round. Friends are yellow. In listed PRO battles, disconnected players can stay greyed out with an estimated time to reconnect.
- **Use Tab settings for results** is on by default. Results follow the same columns and protection totals, plus crystals and any stars earned. Turn it off under **Tab statistics** to choose separate results columns for this HUD. Turning it back on keeps your custom choices for later. In a replay, press **F8** to change these settings just for that playback.
- **V** hides the whole battle HUD (the dot in the middle of the screen, the kill feed and the battle messages too) for clean screenshots and videos; V again brings it back, and so does leaving the battle.
- CTF: flag taken / dropped / returned messages with the game's flag icons, a stronger flag blink, flag return timers. Both stay visible behind the pause menu and the settings, darkened or blurred along with the battle.
- Copy buttons in the battle chat log (e.g. to paste into a translator).
- Adjust the position, duration, line count, colour, size and spacing of battle chat history. Click the font name to search and preview Windows fonts and over a hundred free web fonts in a floating list.
- **Legacy Team Colors** (off by default): like in the Flash game, Alfa is red and Bravo blue, whichever team you're in: tanks, names, flags, radar, mines, chat, score, and in Tab and on the end screen Alfa on top, Bravo below.
- A **see-through end screen**: the battlefield stays visible behind the results and the battle chat stays usable, with a strip on top (map, mode, result with your team's score in blue, duration) and your own stats as the panel's footer: damage dealt, damage taken, health restored, multi-hits (shots that hit two or more enemies at once), distance driven, and the supplies you used (with the game's supply icons). The GS numbers line up on their last digit. Kills / deaths are called K, D and K/D. **Look around**: hold Alt, click the battlefield and move the mouse to turn the camera around your tank (wheel: closer / further); "Reset camera" brings the game's view back. With many players each team scrolls on its own. The camera button saves a **screenshot** to Pictures › Goku's Tanki Tweaks. It centers the results and stats, zooms in by up to 25% and leaves out the camera and Save replay buttons. Click the preview to open the folder.
- If a **server restart** ends your battle, the camera and **Save replay** buttons stay clickable next to the countdown. The screenshot leaves out the restart notice. Save replay appears for battles recorded in Manual mode.
- Your own name in Tab can be clicked like everyone else's (Copy name, Profile).
- **No camera jumps** (F8 › In battle › Mouse, on by default): with mouse controls and mouse acceleration on, the game's camera sometimes jumps far to one side by itself, more often with a high mouse polling rate. The client takes those jumps out before the game sees them.

**Lobby**
- A darker look: the game's blue backgrounds (loading screen, battle list, settings ...) in dark grey.
- **Your own background picture** behind the battle list: any shape, with the part shown and the zoom set in F8 › General.
- **Settings as a panel** over the main menu, which stays visible behind them, blurred, with the hangar running (in a battle: over the battle, which keeps going). Compact tabs with icons, the arrow keys go through them, and a **search over all settings** ("shadow" finds Graphics → Dynamic shadows). A click beside the panel closes it.
- Open **Friends** or **Invite friends** from the battle list to keep the list blurred behind the panel. Open **Invite friends** directly from the pause menu to see the live battle behind it. The Request tab shows the number of friend requests.
- **Battle invitations** show a countdown strip, the inviter's name and the battle details. Click the name to copy it or open the player's profile. Click the battle to view it in the Battle List. A lock marks private battles.
- **Friends → History** lists invitations newest first, with the inviter, map preview, mode, format and how long ago each invitation arrived. Switch tabs with Q/E or open **History** in the Invite friends picker, even during a battle. Click an active invitation to view the battle without joining. Finished battles are greyed out. A private battle may only be marked finished after you open its link because it’s hidden from the public list. History stays separate for each account, survives F5 and account switches, and clears when you quit the client.
- If the screen stays blank after leaving a battle or its results, the client opens the Battle List after five seconds if the list has loaded.
- Quick buttons in place of PLAY (Quick battle, Pro battles, Modes, event) and a favourite in one click.
- Battle list: a map column, the fund at the end, sorting, arrow-key navigation, the mouse wheel anywhere on the screen (a long list scrolls; with Ctrl, or a short list, it goes battle by battle), friends shown per team. Match history, garage, friends and clan buttons next to the create button, folded behind a small tab (click it to slide them out). The battle's "View list" is on L, and Ctrl+C copies its link. Back from a screen opened over the list (a player's clan, the garage, friends ...) takes you back to the list, not to the main menu.
- **F** opens your friends list (main menu and battle list), **G** the garage and **M** the match history (both too); **Esc** closes the news, the lobby chat, the friends list and the clan page.
- **Clan pages** keep Home or the battle list blurred behind Info, Members and Requests. Click outside the panel to return to the same screen.
- A battle link field: paste a link, press Enter, and the battle opens (private ones too).
- **Clan pages** open over the battle list, including during a battle. Switch between Info and Members, then click outside the panel or go back to return to the list.
- The battle list from the pause menu, to switch battles without going back to the lobby first. It opens on your battle; Esc takes you back. Its bottom bar (leave, back to the battle, the time until the AFK kick) can be dragged elsewhere by its grip (double-click the grip to put it back). Taken out of a battle (AFK kick, the battle closing) while another screen was over it (friends list, settings, garage ...): the battle list opens on that battle, with the game's message.
- Friends list: which map your friends play and the score (in Pro and custom battles: the server doesn't tell for matchmaking ones). Once opened, your friends' online status and battles stay live (the game stops listening a minute after the list closes and shows old states for a while).
- Battle creation: option switches right in the list, all on / all off, number keys for the battle type and the game mode, and **battle presets** that create a battle in one click (Alt+C, arrow keys and Enter in their list). A preset's editor changes everything by battle creation's own rules: name and battle name, type, mode, map and theme (with a search), rank range, players, time, score and the options.
- **Garage** lets you search turrets and hulls together, find paints by rarity and favourites, and pick a protection slot with a click or keys **1–4**. The next module you equip replaces the one in that slot.
- **Garage presets** save the equipment you have mounted, including turret, hull, skins, augments, shot colour, drone, grenade, protection modules and paint. Click **Save preset** in an equipment menu and give it a unique name. From the garage overview, press **7** or open **Presets** to search, rename or update saved setups. Select a card to preview the tank, drag to rotate it and check the gear score. Use **Equip**, double-click the card or press **Space** to apply it.
- Augments, skins and shot colours: a search with suggestions (picture, equipped / price / owned), and one "n more to unlock" card instead of rows of locked "?" cards.
- **Match History** shows results, scoreboards, ranks and personal stats. Click a match to expand its scoreboard or choose **Replay** to watch the recording. Paste a battle link to find a match, or filter out early exits and zero scores. The count, win rate and bulk delete follow the visible list. Shift+click a bin to delete without confirmation.
- **Match History → Statistics** opens on win rate. Switch to K/D, battle time or crystals, grouped by day, week or month. Hover over points for details or drag across them for totals. Compare maps, modes or teammates by matches, average score, win rate, wins or K/D. Search for a teammate to see how many games you won together. Click ▶ beside a personal record to watch its highlight. Statistics use completed matches with a personal score line in the selected category. Only team results count towards win rate.
- **Account switcher**: switch between your accounts from the top bar, or open another account in a window of its own and play both side by side. Uses the game's own "remember me" login: no passwords are stored (see [Security and your data](#security-and-your-data)). **F2** opens it with a search ready (name or clan); the arrow keys go through the accounts, Enter switches, Shift + Enter (or Shift + click) opens one in its own window. Your main account is on top, the others by experience, or in your own order: drag them by their grip ("Reset order" next to the main account's star goes back to experience). Accounts open in another window are marked, and "Open all" opens all of them in windows of their own. In a battle, the pause menu's ACCOUNTS (F2) opens it too. The list shows when you last used each account. Windows in the background keep running at full speed (so a minimized window doesn't get the game's AFK pause). Every account keeps its own settings (HUD, controls, graphics ...); a new one starts with the default settings (your graphics taken over). Star one account as your main account: the others can import its settings with one click.
- **Login screen**: logging in with another account loads its settings right away (one loading screen, not two); Log out and unticking "Remember me" ask first, saying what it means for the account switcher; the 2FA step has a Back link, and the fields are ready to type in.
- **Profiles** in Settings → GAME save changes for each account as you make them. Click a profile to switch. Share a code with your choice of HUD layouts, client switches, shortcuts, battle presets, battle settings, controls and sound. Preview a code or the starred main account’s selected profile and tick just the sections you want. Import into a new profile or replace those sections in an existing one. Graphics and the replay folder limit stay local. Reset also lets you choose sections.
- Click your name in the top bar (or top left in a battle) to open your profile; profiles open in a window of the client, in front of the game.
- The time and date in the top bar.
- The tank in the hangar spins fast again when you flick it with the mouse.
- Skips "Press any button to start".
- While another window is in front: the taskbar button flashes when a battle starts or an invitation comes, and the game can be muted (off by default).
- Fast reloads: the game script is prepared once per game version, in the background (F5 takes seconds less, and the other windows never stall meanwhile).

**Replays**
- **After a game update**, the client uses the exact game script recorded for each battle. It saves a compressed copy locally and tries to recover missing versions for older recordings. If you back up your replays, keep the `replay-script` folder from the client data directory too. Playback still needs Tanki's page and game assets. A recording alone can't restore a game build that has disappeared from both the server and your PC.
- **Record your battles** (F8 › In battle › Replays › Record battles: Never, Manual or Always). A battle is recorded as a small file, roughly 1 MB for 10 minutes with 8 players, from joining until you leave or the results are up. *Manual* (the default) keeps only what you choose: "Save replay" on the results screen (not saved there = discarded), or "Keep the replay?" in a notice afterwards for a battle you left before its results (unanswered for 15 seconds = discarded). Turn off “Ask to save if you leave with 0 points” to discard those replays without a prompt. *Always* keeps every battle, with switches to leave out battles you left or ended with score 0. You set how much space they may take (100 MB, 300 MB, 1 GB or Unlimited; the oldest go first, favourites never) and which folder they're in.
- **A replay is the battle itself, played again** in a window of its own: in 3D, through your camera, in your team's colours, with the HUD you played it with. Not a video: you can look at it from anywhere. The window is never logged in and sends nothing to the game.
- **The bar** (move the mouse; T keeps it up): pause, from the start, speed 0.1x to 2x (the sounds go with it), a timeline to click or drag, with the time under the mouse. Tap Left or Right to jump five seconds. Hold to choose a time and release to jump. Rewinding and dragging can preview recently watched frames. While paused, use comma and period to step through individual frames. The speaker opens a live volume slider. Click the speaker inside it to mute or restore the sound. Replay volume is saved separately. The timeline zooms (Alt + wheel) and keeps a marker where you clicked (Backspace jumps back to it).
- **Views**: yours (F1), a free-flying **spectator** (F2: W A S D, Ctrl / Shift, drag to look around, also while paused), or **behind any other player** (F6 / F7, a click on their row in Tab, or the player button with a search; Q / E lift and lower the camera). **Auto switch** (F4) looks ahead for flag runs, interceptions, kill streaks and gold pickups. It stays for the finish when possible. Choose a player manually to take over. In another view you see nothing that is yours: no supplies or overdrive, your tank has the name others see, the radar is the watched player's, and your team chat shows only through a teammate's eyes.
- **Highlights** on the timeline: marks for the kills, deaths, kill streaks and multi-hits of whoever you watch, and for everybody's flags, gold boxes and the round's end. Click one to jump to 3 seconds before it, Up / Down for the previous / next, the star button chooses the kinds.
- **Name plates and bars** as the watched player would see them, with switches for HP bars, reload bars and draw distance per team. In Railgun Master battles without supplies the replay works out the enemies' HP exactly (the game never sends it) and their Railguns' reload bars; in other battles enemies' HP stays unknown.
- **Show radar** uses the watched player's radar in player view and the spectator radar in free flight. Radar dots keep each team's colours.
- Open the **Tab menu** with **F8** or the replay bar’s gear. New recordings remember your HUD layout and Tab choices at the start of the round. Older files use your current profile for any missing choices. Change columns, protection totals, the timer or team order even while paused. **Reset** restores the starting choices. Changes apply only to the current playback session.
- **The replay manager** opens from REPLAYS in the main menu or R during playback. Each replay card shows the map, score, length, result, date, your score and K/D. Open the players’ table, star a favourite, add a note or delete a replay from its card. Choosing another replay closes the R panel when playback starts.
- **All battles** beside REPLAYS lists battle types and their counts in the selected group. Pick one to filter Library, Events, Bookmarks and Autoplay. The selection follows you between recordings until you close the window. The footer shows the total number and size of saved replays across accounts, even while filtering.
- Search by map, mode, type, note, player or clan. The filter can hide battles you left, battles with a score of 0 and recordings from other accounts. Untick **Other accounts** to focus on the account that opened the manager. The playing replay and older recordings without account information still pass this filter. All accounts share the folder and storage limit. The cogwheel has Autoplay (the next replay after a 5 second countdown), Repeat and Shuffle.
- **Events** finds kill streaks (up to four seconds between kills), multi-hits (several opponents hit by one shot) and gold pickups. Choose **Only mine** for your own plays. Click a category name to show its events. Click its arrow to open or close the count checkboxes. All hit counts and streak lengths start enabled. During playback, click **Moments** beside the Replays title. Click it again to return to your previous tab. Hover over a bar to preview the play and see when playback will start. Click to follow the featured player from up to three seconds before the action. Watch highlights or pick a **Flag run** to follow the carriers from pickup to capture.
- Press **Alt+B** while recording a battle to set a bookmark. A short notice shows its number and time. Numbers continue across battles and accounts. In Manual mode, **Save replay** shows how many bookmarks you set in that round. If you leave early, **Keep the replay?** shows the count for the replays it offers to save. Keep the replay to keep its bookmarks. Change the shortcut in **Controls → Tanki Tweaks → Replay bookmark**.
- Click a purple bookmark on the timeline to jump to that moment. You can also save bookmarks and clips in **Moments**. Open **Bookmarks** to search across replays by name or map. Click × to remove one while keeping the recording. Clips play from the original recording. Star it to protect it from automatic cleanup.
- **Export MP4** from a replay in **Library** or a saved clip in **Bookmarks**. Choose a player for a full replay. A clip uses the camera you saved with it. Set the HP bars, reload bars, radar and other display options in the replay before exporting. The timeline stays out of the video.
- Exports default to **1080p, H.264, 60 fps, Ultra**. Choose 720p, 1080p, 1440p or 2160p, H.264 or HEVC, and 24, 30 or 60 fps where supported. The MP4 uses a constant frame rate and AAC audio. Click **Open file** on the **MP4 saved** notification to play it in your default video player. The video works independently of the original replay.
- Other players' tanks drive smoothly although the game only gets their position a few times a second; recordings made with this version also keep how your game showed their hulls and turrets. Not in a replay yet: your own shots with Hammer, Isida, Tesla, Magnum and some of Striker's, Scorpion's and Gauss'; overdrives and control points as highlights.

**Music**
- The **Spotify panel** (F9) shows the current song and where it plays from. Click the playlist row to search your playlists or play **Liked Songs** from the top of the list. The heart adds or removes the current song. The panel has play / pause, next, shuffle, repeat and volume, with keys for previous / play-pause / next. Volume changes as you drag the slider. When the replay picker or player has focus, F9, Spotify shortcuts and song notifications work there. Switch back to the game to control Spotify there or sign in. A short note shows the song when one starts by itself (autoplay, the queue). If Spotify is idle or closed, “Play on this PC” and the keys try to resume where you left off. For the one-time setup, see [Spotify panel](#spotify-panel).

## Install (Windows)

Download the newest version from [**Releases**](https://github.com/vamosalaplaya17/GokusTankiTweaks/releases):

- **`GokusTankiTweaks-Setup-x.y.z.exe`**: installs it, with a Start menu and desktop shortcut and an uninstaller (Windows Settings → Apps). Recommended.
- **`GokusTankiTweaks-Portable-x.y.z.exe`**: one file, nothing installed: put it anywhere and double-click it. It starts a few seconds slower (it unpacks itself each time).

**"Windows protected your PC"**: Windows shows this for programs that aren't signed with a paid certificate, which this one isn't. Click **More info → Run anyway**. If you'd rather not trust a download, run it from the source code instead (below): it's the same program.

The first time, log in to the game as usual. The client keeps its own login, separate from the official client. Your settings and logins are kept in `%APPDATA%\Goku's Tanki Tweaks` (both versions use the same folder), so updating, or switching between installer and portable, keeps everything. Updates: the installed version looks for a new release by itself and offers it (F8 shows the state; "updates paused" when the releases aren't public). The portable version: download and run the new one. Uninstalling asks with one tick whether your settings, profiles, saved logins and match history go too; they stay unless you tick it.

### Check your download (optional)

Each release includes SHA-256 checksums for both executables in the release notes and in `SHA256SUMS.txt`. To verify your download, open PowerShell in your Downloads folder and run the following command using the name of the file you downloaded.

```
Get-FileHash .\GokusTankiTweaks-Setup-0.3.10.exe
```

Compare the displayed `Hash` with the checksum for that file in the release. Uppercase and lowercase letters are equivalent. If the values differ, don't run the file.

### From the source code

1. Install **Node.js LTS** from https://nodejs.org (the default options are fine).
2. Get this repository: either `git clone https://github.com/vamosalaplaya17/GokusTankiTweaks.git`, or on GitHub **Code → Download ZIP** and unzip it.
3. Open a terminal in that folder and run `npm install` (downloads Electron, about 100 MB), then `npm start`.

To update later: `git pull` (or download the ZIP again), then `npm install` and `npm start`.

On Windows, start Medal before launching the client. Medal captures only the main `Tanki Online` window, even when you switch accounts or watch a replay. To save footage from a replay, use the replay manager's MP4 export. Both `npm start` and `npm run players` use the client's executable name so Medal can recognize the development build.

To build the .exe files yourself: `npm run dist` (they land in `dist\`). It downloads the game's icon from its site for the .exe's own icon; the icon is never stored in this repository.

## Keys

| Key | What it does |
|---|---|
| **F8** | Open / close the menu |
| **F9** | Spotify panel |
| Ctrl+F10 / F11 / F12 | Spotify: previous / play-pause / next (needs Premium; your keyboard's media keys work too) |
| Ctrl+F | Into the search / battle link field of the screen you're on (settings: the settings search) |
| Alt+C | Battle presets (in the battle list) |
| Alt+B | Set a bookmark while recording in Manual or Always mode |
| Alt+H | HUD wheel: tapped, the next HUD of your wheel; held, a wheel to pick one |
| V | Hide / show the whole battle HUD |
| F | Friends list (main menu and battle list) |
| I | Invite friends to the selected battle (battle list) |
| G | Garage (main menu and battle list) |
| M | Match history, open / close (main menu and battle list) |
| F2 | Account switcher (in it: type to search, arrow keys, Enter to switch, Shift+Enter for a window of its own) |
| Ctrl+C | Battle list: copy the selected battle's link (when nothing is over the battle and no text field is in use) |
| F / B / F2 | In a battle's pause menu: Invite friends / Battle list (opens on your battle) / Accounts |
| Alt + click | End screen: turn the camera around your tank (while Alt is held) |
| 1-5 | Main menu: Quick battle, Pro battles, Modes, event, favourite (and the cards on the Pro battles / Modes screens) |
| 1, 2, 3 ... | Battle creation uses number keys for the battle type and game mode cards. Garage keys 1–7 open drones, grenades, turrets, hulls, protection, paints and presets. In Protection, 1–4 pick a slot and Delete empties it. |
| Space in Garage → Presets | Equip the selected preset |
| L | Battle list: the selected battle's option list (the game's key, moved from F) |
| Esc | Close the client's open window (F8 menu, HUD editor, HUD wheel, match history, battle presets, account switcher, world clock, a profile); end a battle search on the main menu; close the news, the lobby chat, the friends list and the clan page; from the battle list opened in a battle, back to the battle (fullscreen stays) |
| F5 / Ctrl+R | Reload the game |
| F12 | Developer tools |

The client's keys (F8 to Ctrl+C in the table) can be changed in the game's Settings → Controls, group "Tanki Tweaks", key combinations with Ctrl / Alt / Shift included.

**In a replay**

| Key | What it does |
|---|---|
| Space, or a click on the picture | Pause / play |
| ← / → | 5 seconds back / on |
| , / . | One frame back / on |
| Mouse wheel | Adjust flight speed in spectator mode (F2). No effect in player view. |
| Hold T + wheel | Playback speed in any view (0.1x to 2x) |
| ↑ / ↓ | Previous / next highlight |
| Backspace | Back to the marker on the timeline |
| Alt + wheel / Ctrl + wheel over the timeline | Zoom the timeline / move along it |
| Tap T | Show or hide the replay bar |
| F1 / F2 | Player's view (F1 again: your own) / spectator |
| F6 / F7 | Follow the previous / next player |
| F4 | Auto switch between players |
| F3 | Smooth camera |
| W A S D, left Ctrl / left Shift | Spectator flight, up / down |
| Q / E | Behind another player: camera up / down |
| Tab | Click a nickname for Copy name, Profile or View clan. Click beside the name to follow that player. |
| F8 | Open or close the replay’s Tab menu |
| R | The replay manager |
| V | Hide / show the HUD |
| F11 | Fullscreen |
| Esc, twice | Close the replay |

Friends on the account that opened the replay appear in yellow on Tab and the results screen. Both tables have the nickname menu. Profiles open in a separate window. **View clan** appears when the client knows the clan ID and opens the clan in the original game window. If you're playing a battle there, return to the lobby first.

## Editing the HUD

1. In a battle, press F8, open **Battle HUD** and switch on **Custom battle interface**, then pick a preset (*Normal* or *Centered*).
2. Click **Edit layout**.
3. Click an element to select it, drag it to move it, drag a corner square to resize it. Near the screen's centre lines it snaps.
4. *Reset selected* puts one element back. The preset's **Reset** button restores its layout and Tab choices.

To switch scoreboards with **Alt+H**, select your matchmaking HUD and use **+ → Copy this one** to create a Railgun Master preset. In **Tab statistics**, turn off **Turret and augment**, **Hull and augment**, **Protection modules** and **Protection totals** for Railgun Master. Leave those four on for matchmaking. Click the wheel icon beside each preset in the dropdown. Tap **Alt+H** to cycle or hold it to pick a HUD. With the custom interface off, the standard interface keeps its own Tab settings.

Some options (own HP bar, nicknames, teammates' HP bars) can only *hide* things: the client never shows anything the game itself hides. Enemy HP bars stay hidden.

## Spotify panel

The panel shows what you're playing on Spotify (on your PC, phone or any other device) and lets you control it without leaving the game. Play / pause, skipping, shuffle, repeat and volume need **Spotify Premium**.

**Why a setup is needed:** to talk to Spotify, a program needs a registered "Spotify app". Everyone makes their own (Spotify lets at most 5 accounts use one app, and its owner needs Premium). It's free, takes about two minutes, and you only do it once.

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
2. Paste your Client ID into the field.
3. Click **Log in with Spotify**. Your browser opens Spotify's page: log in if asked and click **Agree**. The browser then says you can close it.
4. Back in the game, start a song in Spotify on any device: the panel shows it.

The client remembers your Client ID and the login; next time, F9 is all you need. The panel can be dragged anywhere, and its key can be changed in the game's Settings → Controls.

**Problems?**
- *"INVALID_CLIENT: Invalid redirect URI"* in the browser: the redirect URI in your app's settings isn't exactly `http://127.0.0.1:43821/callback`.
- *"Nothing is playing"*: click **Play on this PC** (it starts Spotify if needed), or play a song on any device; the panel controls whichever device is playing.
- *"Log in again"* on the playlists page: the panel needs one more permission (reading your playlists); log in once more and it's there.
- *"Spotify refused this account"* in the panel: log in with the Spotify account that made the app (it needs Premium), or add the account under **User Management** in the app's settings.
- *An error page in the browser:* click **Cancel** in the panel, check the Client ID, and try again.

## Security and your data

**What is stored, and where.** The client keeps its files on your PC in `%APPDATA%\Goku's Tanki Tweaks`. It connects to Tanki Online, checks GitHub for updates and connects to Spotify if you use the Spotify panel.

**F8 → Send feedback** sends your message and a random installation ID through Cloudflare to a Discord channel. You can include a screenshot and client details. Check your screenshot for personal information before sending. The client does not attach your account name or login.

To limit spam, the relay allows one submission per minute and 20 per UTC day per installation and network address. People sharing a connection may share a limit. Cloudflare sees your IP address. The relay saves keyed hashes of the address and installation ID with counters and timestamps, and cleans up inactive records daily. It does not store a copy of the message or picture.

| What | File | How it's kept |
|---|---|---|
| Saved accounts (account switcher) | `accounts.json` | The game's own "remember me" login per account, **encrypted** with Windows' own protection for your Windows user. Names, clan and rank are plain. |
| The game's "remember me" login of each window | `logins.json` | **Encrypted** the same way: kept out of the browser storage, where it would lie unencrypted |
| Spotify login | `spotify-auth.json` | **Encrypted** the same way |
| Profiles (your settings per account) | `profiles.json` | Plain: only settings, no logins |
| Client settings, match history, log | `hud-settings.json`, `match-history.json`, `hud-log.txt` | Plain: no logins. The settings, profiles and match history have a backup each (`.bak`); a damaged file is kept as `.broken` |
| Feedback | `feedback.json` | Random installation ID, last successful send time and daily count |
| Crash logs | `crash-logs\crash-<date>_<time>.txt`, `freeze-…` | Plain text, the newest 30: versions, your PC's hardware and Windows version, the crash's place, the client's log. Account names, the Windows user and the PC's name are taken out; Windows' crash dump is read and deleted at once. Never sent |
| Your background picture | `background.jpg`, `background.json` | A copy of the picture you chose, and which part of it shows |
| Garage presets | Client browser storage | Saved on this device for each account |
| Replays | `replays\*.tkreplay` (or the folder you chose), `replay-favs.json`, `replay-view.json` | Plain: what the game's server sent your client during the battle (so also the players' names and the chat), your camera and tank as they went, your HUD preset. No login. Never sent anywhere |
| Replay game versions | `replay-script` | Compressed originals and prepared scripts shared by all recordings of a build. Stored separately from the recording size limit. |
| Replay bookmark numbers | `replay-bookmark-counter.json` | The last assigned number across accounts. Bookmarks stay with their recording. |
| Exported videos | The location you choose | MP4 files you can keep or share separately |
| The game's own settings | the client's browser storage | Exactly as the game keeps them in any browser |

- **No passwords are ever stored.** You type them only into the game's own login screen. The account switcher keeps the same "remember me" login the game itself saves when you tick that box, and the game's "trusted device" mark for two-factor login (2FA codes themselves are never stored).
- The encrypted files can only be read by your Windows user on your PC: copied to another PC or another user, they're useless, and so is a copied data folder: it logs no one in. A program already running as you on your PC could read them, as it could read the logins in any browser.
- Only the game's own page (`https://*.tankionline.com`) can ask the client for saved logins, Spotify or the clipboard. On any other page the client doesn't run at all.
- Links the game opens (forum, payment ...) go to your normal browser. Players' profiles open in a separate window of the client with no access to anything of it (Esc closes it).
- The replay window is sealed: it is never logged in, has no access to your saved logins, and every connection it asks for is answered by the client from the replay file (the game's own files are the only thing it loads from the game's site). Nothing you do in a replay reaches the game's servers.

**Sharing codes.** HUD codes (`TKHUD1.…`) and profile codes (`TKPROF1.…`) are safe to post:
- A HUD code holds one HUD preset: its name, which elements are hidden, and their positions and sizes.
- A profile code holds only the parts you tick when you copy it: HUD layouts, the client's switches and keys, battle presets, and the game's battle, controls and sound settings. Never a login, an account name, your graphics or anything of Spotify.
- Codes from other people are checked before they're used: only known settings of the right kind (on/off, numbers, short texts) are taken over, the rest is dropped. Pasting a code can change your settings, and nothing else.

**Text fields and names.** Everything the client shows from settings, codes, chat or player names (preset and profile names, the match history, the account list ...) is shown as plain text, never as HTML. So a name or a code can't run anything in the game page.

## If something shows "unavailable"

Each game update ships a new game script. The client finds its places in it by code shape, and the game's most used internal names are found again even when an update renames them. An update can still reshape what the client looks for: then only the features it can't place stop working until the client is updated, and the game itself runs normally (a change that would keep the game from starting is left out by itself). A short note in the lobby says so once per game update, and the F8 menu says which features.

1. Press F5 once.
2. If it stays, open an issue and attach `%APPDATA%\Goku's Tanki Tweaks\hud-log.txt` (and `hud-log-previous.txt` if you restarted since): it records whether the game script was caught and patched.

## If the game crashes or freezes

The client writes a crash log and, after a crash of the game page, loads the game again by itself (F5 gets out of a freeze). Press F8 › **Send feedback** › **Open crash logs**, or open `%APPDATA%\Goku's Tanki Tweaks\crash-logs`, and attach the newest file to an issue. It's plain text: read through it before you post it.

## How it works

| File | Role |
|---|---|
| `src/main.js` | Opens the game window, catches the game's main script while it loads and patches it, saves settings, the menu key, the match history |
| `src/patcher.js` | The patches: each one finds its spot in the game script by a pattern that must match exactly once, and hooks it up to the client |
| `src/page/*.js` | Runs inside the game page: the F8 menu, the HUD editor, and all the lobby and battle features. One script in parts, in number order; `npm start` / `npm test` / `npm run dist` (or `npm run page`) join them into `src/preload.js` (generated: edit the parts) |
| `src/spotify.js` | Spotify login (OAuth with PKCE, in your browser) and player controls |
| `src/accounts.js` | Saved accounts for the account switcher, and the encrypted logins of the game's windows |
| `src/updater.js` | Looks for new versions and installs them |
| `src/disk.js` | Reads and writes the client's own files, with a backup of the settings, profiles and match history |
| `src/replays.js`, `src/replay-shelf.js` | Replay files: writing and reading them, the size limit, the folder; the replay manager's list, favourites and notes |
| `src/replay-load.js` | Prepares the selected recording for playback or MP4 export in a background worker |
| `src/replay-window.js`, `src/replay-tape.js`, `src/replay-page.js`, `src/replay-script.js` | The replay window (sealed), a file made ready to play, the script that plays it inside the game's page (a made-up server, the bar, the views), and the game script patched for replays, kept on the disk |
| `src/freeze.js`, `src/crash.js` | Notice a frozen game, write the crash logs |
| `scripts/uninstall.nsh` | The uninstaller's page (keep or remove your data) |
| `scripts/make-icon.js` | Build step: the .exe's icon, made from the game's icon on its site (never stored here) |

- The patching runs in a background thread and is kept for the game version: further loads (F5, more windows) use it at once.
- HTML parts of the HUD are moved with CSS, so changes show live.
- Canvas parts (radar, supplies) are drawn by the game itself: the patches swap a few fixed numbers in the game script for calls into the client, which answers with your settings.
- The game's service worker (a background cache) is removed at startup, as a cached script would skip the patches. The game runs fine without it.
- A replay is not a video: the recorder writes down what the game's server sends during a battle, and the replay window feeds that to the real game again, with a made-up server in place of the real one. Going back in time builds the battle again and runs it forward to that moment, in well under a second.

**Checking a game update** — Run `npm run game-check` for the live game and `npm run game-check:replays` for replay compatibility across builds saved in `.cache/game`. Missing required patches fail the check. Optional feature gaps are listed separately. Test playback with an actual recording from each available build before relying on compatibility.

**Tests** (from the source): `npm test` checks every patch against the game's current script (downloaded into `.cache`, never into the repository), including a simulated game update, plus the settings, logins, profiles and share codes (a HUD with everything set comes through whole), updater and Spotify code. `npm run test:live` starts the real client and goes through the lobby features: menus, battle list, battle presets (everything but creating the battle), garage searches, settings, panels, friends and profiles (lobby only; only test presets and test profiles are changed, yours are put back; close other copies of the client first). `npm run test:battle` creates a private battle with only you in it and checks the battle features there (Tab, chat, HUD editor, pause menu, end screen ...; about 2 minutes). After a game update, `npm run game-check` says which patches no longer fit and what the update renamed.

Run `npm run test:endurance` for 100 offline cycles through the battle list, Friends, invitations, battle Settings and results. The test reports JavaScript heap use after garbage collection, DOM nodes, listeners, documents and the 95th percentile of timer delay. It checks for leftover overlays after every cycle. A shorter 10-cycle run is part of the standard tests. The simulation uses accelerated animation callbacks and measures UI cleanup and responsiveness. It does not measure live game FPS or GPU memory.

**Offline HUD checks** run automatically with `npm test`. Run just these with `npm run test:ui`. A hidden Electron window uses a temporary profile, the client’s page script and simulated game screens. It checks Tab, flag timers, notifications, results and replay controls without logging in or joining a battle. Linux needs a display for these checks. The regular suite also records and reopens three simulated rounds to check replay separation. Live tests still cover the game’s current markup and server behavior.

Run `npm run test:manager` for offline replay manager and Match History checks. These use temporary recordings from three simulated rounds to check the Library, Events, Bookmarks and which replay opens. They also check Statistics totals, chart interactions, personal records and breakdowns. No saved replays or accounts are needed.

No game files are included in this repository: the client patches the game's script in memory each time it loads. Its window icon (the game's own icon, turned upside down) is likewise taken from the game's site when it starts.

## License

[MIT](LICENSE). Tanki Online and its content belong to their owners; this project isn't affiliated with them.
