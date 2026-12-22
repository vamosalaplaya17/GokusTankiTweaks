# Changelog

## 0.3.10

### Fixed

- **Battle results** now spread the stats across the scoreboard when equipment columns are hidden or unavailable. Headings line up with the numbers, and a green outline marks your row.
- With **Legacy Team Colors** on, the second team’s headings stay aligned and the crystal sort arrows stay visible.

## 0.3.9

### New

- **Tab statistics** now shows colour-coded protection modules, their strengths and the number of players using each one. Hover over turret and hull icons to see augment names. Choose columns for each HUD under **F8 → Battle HUD → Tab statistics**, then switch layouts with **Alt+H**.
- **Battle results** follow your Tab settings by default. Turn off **Use Tab settings for results** to pick separate columns, including crystals and stars. Your custom choices stay saved when you switch back.
- **Replay scoreboards** start with the HUD and Tab choices saved in new recordings. Press **F8** during playback to customise Tab and results, even while paused. Reset restores the starting choices. Older recordings use your profile for missing settings.
- **All battles** beside Replays filters Library, Events, Bookmarks and Autoplay by battle type. The menu shows counts for each type. The footer shows the total number and size of saved replays.
- Click **Open file** on the **MP4 saved** notification to play the exported video.

### Changed

- Tab has a charcoal background, a darker header and a green outline around your row. The battle name, clock and settings icons stay aligned when you resize the window.
- Longer replays open faster. The client prepares recordings in the background so you can keep using the lobby while a replay loads or an MP4 export starts. Busy replays, Pro Battles and long Match History lists run more smoothly.
- The F8 search field stays visible while you scroll. Click **TWEAKED** again to close settings. The button now dims with the other lobby buttons during restart notices.
- Clan pages opened from Home or Pro Battles show the previous screen blurred behind them. Click outside the panel to return.

### Fixed

- The **overdrive countdown** starts from the first charge update, including after respawn and at high frame rates. Both timer formats hold at one second until the game confirms readiness.
- Jumping to a replay bookmark no longer leaves a sleep icon above a moving tank. The recorded camera also stays smooth when the tank rebounds off a wall.
- If a server restart ends a battle, the screenshot and Manual **Save replay** buttons stay clickable beside the countdown. The restart notice stays out of the screenshot.

## 0.3.8

### New

- **Garage presets** save your equipped turret, hull, skins, augments, shot colour, drone, grenade, protection modules and paint together. Choose **Save preset** while browsing equipment. Press **7** in the garage overview to search your presets, rotate the tank and check the gear score. Double-click a preset or select it and press **Space** to equip it.
- **Export replays and clips to MP4** from the replay manager. Choose a player’s view for a full battle. Saved clips keep their recorded camera. Export uses your replay display settings and defaults to 1080p H.264 at 60 fps. You can change the resolution, encoder, frame rate and quality.
- **Alt+B** marks a moment while recording in Manual or Always mode. A short message shows the bookmark number and time. In Manual mode, the bookmark count appears on **Save replay** and the reminder when leaving early. Find saved moments on the timeline or in **Bookmarks**.

### Changed

- **Match History** has a dedicated **Replay** button and more room for scoreboards. **Statistics** opens Recent activity on win rate. Sort maps, modes and teammates by matches, average score, win rate, wins or K/D. Search teammates and see how many games you won together.
- The **replay manager and timeline** have a new layout. Tap **T** to hide the timeline or **R** to open the manager. **Show radar** follows the selected player or switches to the spectator radar in free flight.
- **Results screenshots** zoom in by up to 25% while keeping the visible table and stats footer in frame. The camera and Save replay controls stay out of the picture.
- **Medal** support now includes Windows development builds. Capture stays on the main game window when switching accounts or watching a replay.

### Fixed

- When you view a clan from the in-battle list, switching between Info and Members keeps the list underneath. Back or a click outside the clan panel returns to the list. Opening a friend’s battle also skips the extra trip back through Friends.
- Replay radar dots keep their team colours. Maximising a replay keeps FPS and ping on screen, and turret turns during playback are smoother.
- Fixed an empty black bar that could appear in the lower-left corner when joining a battle.
- Opening Invitations with **I** and going back immediately no longer reopens the panel.

## 0.3.7

### New

- **Replays → Events** lets you search by map or player, choose **Only mine** and find gold pickups. Use the arrows beside **Multi-hit** and **Kill streak** to choose which hit counts and streak lengths to show. All counts start checked. Streaks allow up to four seconds between kills.
- During playback, open **Moments** beside the Replays title for a team-coloured activity chart. Hover over a bar to preview the play and see when playback will start. Click to follow the featured player from up to three seconds before the action. Watch highlights or pick a **Flag run** to follow the delivery from pickup to capture, including handoffs. Save bookmarks and clips here. Search across replays in **Bookmarks** and jump straight to a saved play. Clips play from the original, so star it to protect it from automatic cleanup.
- **Match History** now has the same filter menu as Replays. Show or hide battles you left and battles where you scored zero. The battle count, win rate and bulk delete follow the visible list.
- **Match History → Statistics** graphs battle time, K/D and crystals earned by day, week or month. Hover to see values above the graph or drag across the graph for totals and combined K/D. Explore personal records, sessions and results by map, mode and teammate. Open a highlight from a personal record.
- In the **HUD editor**, Ctrl+click several elements to move or group them. The compact toolbar puts alignment and spacing under **Align** and shortcuts under **Tips**. Use the arrow keys or X and Y fields for precise placement. Ctrl+Z undoes an edit and Ctrl+Y redoes it.
- **F8** has a wider layout with aligned Favorites stars, Recently used, Changed settings and individual resets. The chat font picker floats over the menu without resizing it. Preview your HUD with live positions in battle and save a layout for another resolution.
- In **Profiles**, preview a share code or your main account’s selected profile and import just the sections you want. Graphics, replay storage limits and unticked sections stay yours.
- Untick **Other accounts** in Replays to focus on your recordings. The current replay and older recordings with no known owner stay visible.

### Changed

- New replays capture fast camera turns, landings, recoil and turret movement in more detail. If the recorder is unavailable, you’ll see a warning when you join a battle. Older recordings still play as before.
- Other tanks in recent replays turn more smoothly and are less likely to jump when the battle loads or position updates arrive late. This also applies to battles already saved with the new recorder.
- **Auto switch (F4)** looks ahead for flag runs, interceptions, multi-kills and gold pickups. It gives you time to see the play develop and stays for the finish. Pick a player manually to take over.
- **Seeking is faster.** Drag the timeline or rewind to preview recently watched frames when available. Tap Left or Right to jump five seconds, or hold to pick a time and release to jump. Recording quality and file format stay the same.
- **Friends, Invite friends and Invitation History** load battle details earlier and share updates. While refreshing, “Last seen” shows a recent map without offering a stale link.
- **Tab** keeps disconnected players’ names grey while checking their status. In listed PRO battles, a countdown ring changes colour at 15 and 5 seconds and clears on reconnect. A slow battle list no longer restarts the 90-second timer.
- **CTF** keeps a faint team tint between pulses while a flag is away. The return timer centres the ring and whole seconds vertically, flashes in the last five seconds and follows quick pickups and drops, even with flag messages muted.
- The **results screen** shows your place within your team next to Duration. Deathmatch ranks you among finishers. Long stats and supplies wrap. The screenshot button now expands to the left of **Save replay**.
- **Battle messages** have a more transparent background that fits wrapped text and stops cutting off new messages during a fade. Text and flag icons keep their brightness.
- If another client control already uses a shortcut, press it again to confirm the new assignment.

### Fixed

- **Continue** keeps consecutive rounds separate in replays. Round starts and highlights also line up in older recordings with round markers.
- Railgun Master replays now use the battle’s friendly fire setting. A shot through a teammate no longer takes HP off them when friendly fire is off, even if the shooter was already in battle when recording began. Replay results also exclude healing from damage dealt when the full hit record is available.
- Railgun barrels in recent replays line up more closely with shots that hit a tank without hitting terrain. A tilted hull now accounts for the height of the hit when aiming sideways.
- **Save replay** shows progress and lets you retry failed saves. Prompts follow the account that played the battle. Recording failures show a warning, and recoverable unfinished replays are marked **Partial**.
- **Invitations** no longer hide one another or keep reopening the same reply. History keeps the original battle link even if the sender’s name loads late or they move to another battle. It preserves arrival order and your scroll position, retries missing map previews and checks the local map name for translated invitations.
- **Settings, Friends and Invite friends** keep the right screen blurred behind them. Pressing Esc in Friends restores a cleared battle selection when you return to the in-battle list. Clicking the card’s padding keeps it open. Choosing a Settings tab stops the automatic search.
- The skip start screen setting now leaves connection errors visible until you retry. An old retry no longer interrupts a newer connection. Closing the terminal that launched the client no longer causes repeated broken pipe dialogs.
- **Battle chat** applies font, size and spacing changes more reliably. Downloaded fonts use their original weight for clearer lettering. Long logs scroll more efficiently and fit narrow windows. Ctrl+C respects selected text in other fields and skips messages outside the visible log.
- **Tab’s battle clock** stays in the same spot and handles brief interruptions. F5 is less likely to split a Match History entry.
- **Battle presets** prevent Enter from starting a battle while editing and explain unavailable maps or missing limits. All on and All off stop when you leave battle creation.
- **Battle list** sorting uses full map names. Scrolling, arrow keys and battle links follow your latest input. The slide-out menu beside Create Battle ignores clicks while closing and shows only Friends in battle.
- **Lobby and Garage** shortcuts wait for menus to load and stop acting on old selections. Quick access leaves Modes open if your favourite mode is missing. Long menus scroll in smaller windows.
- **Profiles** show Saved once the file is written. Failed writes retry with your latest edits. Switching profiles protects the new selection from late saves.
- **Spotify** ignores late track and library updates when you reopen F9 or like a song. Cancelling sign-in keeps it cancelled.
- Lobby music no longer triggers **Downloading assets** after a battle.
- Reduced repeated HUD checks during battles. If a game update breaks an optional replay patch, the client can skip it and keep the others working.

## 0.3.6

- Invitation History now shows how long ago each invitation arrived, updating while the panel is open.
- Aligned the History button with the search field in Invite friends.
- Repeated copies of an invitation reply no longer restart the popup. Inviting the same player again lets their next reply through.
- Improved Friends → History when an invitation arrives during a screen change or sign-in. Fixed missing entries for certain battle IDs.
- Fixed the Friends shortcut label jumping to the yellow notification dot when a friend request arrives.
- Restored the features the latest Tanki update broke: Legacy Team Colors, battle presets, fast tank spin in the hangar, the HUD editor positions of the team score, battle fund and supply buttons, hiding the control point letters with the hide HUD key, the emote button's key label setting and the display time of the flag capture message. In replays, the radar of the player you follow and the Railgun trail fix work again.

## 0.3.5

- Added invitation history to Friends and Invite friends, including during battles. Each invitation shows the sender, map preview, mode, format and time. Click to view the battle. Finished battles are greyed out. History stays separate for each account and clears when you quit the client.
- Fixed a replay issue where a Railgun trail could stop at a ramp or wall before reaching the recorded hit.
- Fixed a brief camera shake in replays when your tank moves just after self-destruction.
- Replays highlight friends in yellow on Tab and the results screen. Click a nickname to copy it, view the profile in a separate window or open the clan in the game client when available.
- If the screen stays blank after you leave a battle or its results screen, the client opens the Battle List after five seconds if it has loaded.
- Fixed a loading timeout that could prevent a replay from opening if you stayed in the same battle for another round.
- The client now saves the game scripts your replays need on this PC. It also looks for older versions to help keep existing recordings playable after updates.

## 0.3.4

- Spotify shortcuts, the F9 panel and song notifications follow focus between the game and the replay window, including the replay picker.
- Use the speaker on the replay timeline to adjust or mute replay audio. Replays remember your volume.
- Replay and Spotify volume now change while you drag their sliders.
- The mouse wheel only changes flight speed in spectator mode. Hold T and scroll to change playback speed in either view.
- Flying up and down as a spectator is a little faster.
- Choosing a replay from the main menu or the R panel closes the list. If the replay can't open, the list stays available.
- The flag looks smaller and partly transparent when the player you're watching carries it. In free flight, it stays full size.
- An open friends list scrolls with the mouse wheel wherever the mouse is: in the lobby, in Invite friends and in a battle's battle list.
- Scrolling a long battle list with the mouse outside the list is smoother.
- Save replay on the results screen is green and pulses until you click it.
- A replay you didn't save on the results screen is discarded when you leave. The lobby only asks about battles you left before the results.
- The lobby's "Keep the replay?" notice discards the replay after 15 seconds without an answer. It waits while the mouse is on it.

## 0.3.3

- In replay spectator mode, scroll to change flight speed. Flying up and down is 20% slower. In player view, scrolling still changes playback speed.
- Hold T and scroll to change playback speed in any replay view. Tap T to show or hide the timeline.
- The F9 Spotify panel stays on screen when it grows after loading or you resize the game. The playlist menu fades in quickly.
- The replay prompt shows how long you played in each battle.
- Redrawing an invitation reply no longer restarts its countdown. This could make the same decline appear repeatedly.

## 0.3.2

- The F8 feedback form now sends reports and screenshots through Cloudflare with server-side spam protection.
- Fixed severe lag and a flashing countdown in Tab when a disconnected player’s name ends in a digit.
- Friends and Invite Friends now show the blurred battle list when opened from there. Opening Invite Friends directly from the pause menu still shows the battle.
- Replays on Manual now have a switch for “Ask to save if you leave with 0 points”. Turn it off to discard those replays without a prompt. You still get asked if you finish the battle or score points before leaving.
- Liked Songs sits at the top of the Spotify playlist list, with a heart and the number of songs. Pick it to play your saved songs from the start.
- Spotify could say “Playing” while nothing played. The play key now waits for Spotify to report a song playing. If Spotify stays idle after switching to your PC, the client tries Play once more. If you can’t skip a song, the note explains it in plain language.

## 0.3.1

- New: replays. F8 › In battle › Replays › Record battles: Never, Manual (the default) or Always (Always if you had Record battles switched on before). Every battle you join from then on is recorded as a small file (roughly 1 MB for 10 minutes with 8 players), from joining until you leave or the results are up. Always saves every one; two switches under it leave out battles where your score was 0 (when you left or the battle ended) and battles you left before the end. Manual saves only what you keep: the results screen has a "Save replay" button left of the screenshot button (a click again takes it back), and after a battle you didn't keep, a notice at the bottom right asks "Keep the replay?" (Keep / Discard). It stays until you answer or join the next battle; a replay nobody kept is gone then, or when you close the client. After a crash, the notice asks about the battle that was being recorded. In the match history, a recorded battle has a small green ▶ under its result (WIN, LOSS ...); a click on the result plays from start to finish in a window of its own, in 3D, through your own camera, in your team's colours, with the HUD you played the battle with (the preset that was on, also if you've changed or deleted it since; recordings from before this version: your HUD as it's set now) and your game settings as they're set now (Tab shows the players, F11 fullscreen, Esc twice closes it). You choose how much space they may take (100 MB, 300 MB, 1 GB or Unlimited; one limit for all your profiles), the oldest go first; F8 shows the folder they're in, Open opens it, Change… picks another one and moves the replays there (at once on the same drive, copied on another one, "Moving 3 of 17 replays…"), Default moves them back. A chosen folder that can't be reached (a drive that's unplugged) is said in F8, in the replays panel and as a battle starts: nothing is recorded until it's back. Deleting a battle in the match history deletes its replay; a battle dropping off the end of the match history (it keeps the last 300) doesn't. A replay holds the battle's player names and chat, it stays on your PC. The replay window is never logged in and sends nothing to the game. Move the mouse for the bar at the bottom: on the left pause, from the start and the speed (0.1x to 2x), then the timeline (click or drag to any moment), on the right highlights, view, players and settings; the small arrow on top of it puts it away at once. A click on the picture pauses and plays too. Keys: Space = pause, left / right = 5 seconds, "," and "." = one frame back / on. While it's paused, steps back are there at once: the last 11 seconds are kept as pictures, and while you step back the seconds before them are loaded behind you (a piece takes a second or two), so about 11 seconds are always ready. No sound while it's paused; at another speed the sounds go with it: slower and lower in slow motion, faster and higher when it's sped up. Two views, with the camera button in the bar or F1 / F2: the player's (what you saw) and the spectator's, where you fly through the map freely, also while it's paused or in slow motion: W A S D, left Ctrl up, left Shift down, right mouse button + mouse wheel changes the flight speed, drag to look around (it goes on without the button until you press Esc), F3 turns smooth camera movements on and off. You can follow every other player too, with the camera behind their tank: F6 / F7 for the previous / next one, a click on their row in Tab (next to the name), or the player button at the right end of the bar with everybody in the battle and a search field. F2 and then F1 brings you back to the player you followed, F1 once more to your own view. Behind another player, Q lifts the camera and E lowers it (held, also while paused). Behind another player and as the spectator you see nothing that is yours: no supplies, overdrive or side buttons, your tank has the name and HP bar your teammates' tanks have, your row in Tab isn't marked (behind another player his row is, in his team's colour, as the game marks your own), and your team chat shows only through a teammate's eyes: behind an enemy and as the spectator it's gone, also the team lines that were on screen when you switched, and back in your own view they return. (The enemy team's own chat is never in a replay: the game doesn't send it to you.) The radar is the followed player's, centred on his tank and in his team's colours (with Legacy Team Colors on: Alfa red, Bravo blue in every view), and the spectator has his own, centred on the camera; each has a switch in the replay's settings (Player's radar, Spectator's radar). New recordings also keep your rank, XP, FPS and ping as they went: in your own view the player info box shows at the top left as in a real battle (rank, name, XP bar), and the FPS & ping box with your numbers in their colours (only if the game's own setting for that box was on), each with its switch in the replay's settings (Player info, FPS & ping); behind another player and as the spectator they're gone. While it's paused, names that another view shows or hides are there or gone at once. T brings the bar up and keeps it there, T again puts it away (the key is written on the bar's tab). The mouse wheel changes how fast the replay plays, in every view; how fast the spectator flies is the wheel with the right mouse button held now (Alt + wheel does the same). The replay's settings have two more switches: Hide chat, and Hide tooltips (the short texts at the top: who you switched to, what a key turned on; "Esc again to close the replay" stays). Names over the tanks show as the player whose view it is would see them in the game: teammates' always, enemies' only when they're close enough, HP bars only over your team and not while you follow one of your enemies. While you follow somebody else, your tank has the name and supply icons others see over it (with your HP bar for a teammate), instead of your own bars. Other players' tanks drive smoothly, close to how they really drove, though the game only gets their position a few times a second; one that stands still stays exactly where it stands. A tank that lands after a drop or runs into a wall no longer sinks into the ground (or the wall) for a moment. Where your own game made only a picture now and then while recording (its window in the background: one a second), other tanks no longer stand still and leap in the replay. After a jump everybody is where they were at that moment, also tanks and turrets that hadn't moved for a while. A battle recorded at a low frame rate (25 to 48 fps) plays as smoothly as one at 60. Jumping far in a long battle takes about half the time. Jumps are faster again, forward about a third of a second and back about two thirds on a fast PC, and a jump while paused is as quick as one while playing (it took up to twice as long): what a jump no longer needs of the battle before its goal (tanks' earlier lives, old shots, numbers told again since) is left out, and a paused jump keeps a quarter second of pictures for the steps back instead of a whole second (the seconds before them load behind you as you step back). Fixed: a replay with a lot of emoji in the chat sometimes ended in the middle of a jump ("This replay can't be played"; a bug of the game's chat, which a jump ran into). A later round of a battle you stayed in opens and jumps back as fast as a first round (about 1 second instead of 4 to 8 after an hour in the battle): the earlier rounds' fighting is no longer gone through, also in recordings you already have. New recordings also keep how your game showed the other players' tanks, 20 times a second like your own: watched from close, their hulls rock, dip under the recoil of a shot and lean as they did, and their turrets turn as they did. Where they drive still comes from what the server sent (the game's own guess jumps about once a second). Another player's Railgun points where its shot goes when it fires (the game's guess of his turret was often a few degrees beside the beam). A destroyed tank's wreck, a tank that has just come back and one the server said nothing about for a second or two no longer snap or leap to their place. The files get bigger for it (roughly twice the size with 8 players); recordings you already have play as before. Where the replay waits a moment for the game to load something, the picture no longer jerks back. A fast turn of your camera goes smoothly round your tank, without your tank swinging on the screen. Switching to another view while you're in Shaft's scope works: the others' views and the spectator are no longer zoomed in, the spectator starts behind your tank, and your scope is right again when you come back to your view; your damage numbers show only in your view. Hovering over or dragging on the timeline shows the time at the mouse. Jumping while paused shows the greyed picture you jumped from again, not a black screen. After a jump back the kill feed has its lines again (it began empty). A replay opens faster, the more the longer the battle was: about half a second sooner for a 20-minute battle recorded with this version. The bushes of a map look the same after every jump back (each one was drawn differently every time, which showed while stepping through the kept pictures). After a jump, a player who had died and come back no longer sometimes goes without turret and name for the rest of the replay (the cause, the turret a critical hit blows off, is now switched off at its root: a tank that is alive never loses it). A replay that can't be started (after a game update, say) tells you so instead of loading for ever. Auto switch (F4, or in the player button's menu) is for leaning back: it goes to another player every few seconds, by chance but rather to somebody who is about to kill someone (and stays for it), never to somebody who dies a moment later, and stops as soon as you choose a view yourself. As the spectator you hear what's around the camera, not your own hits and scope. Enemies' HP in Railgun Master battles without supplies: the game never sends an enemy's health, but there the replay works it out exactly (full health at each spawn, every Railgun shot with the tanks it went through, critical or not, each turret's own damage drop-off behind a tank) and checks itself against your team's real health; in any other battle it stays unknown. The new settings button at the right end of the bar opens a small table: the rows HP bar, Reload bar and Unlimited draw distance, each with a switch for "Your team" and one for "Enemy team". The teams are those of whoever you're watching (as the spectator: yours), and the switches start as the game shows it: your team's HP bars and names at any distance, enemies' names only nearby, no reload bars. The reload bar is the yellow one under the HP bar: other players' Railguns in Railgun Master (worked out of their shots: it runs empty while the shot charges and fills again after it), and your own, as it was recorded, on your tank while you follow somebody else. Whoever you follow has both bars over his own tank, like he had them himself. A switch that can't do anything in the view you're in is pale. The replay's switches (these, the flight speed, smooth camera and highlights) are kept for the next replay, also after you restart the client. Highlights on the timeline: small marks for the kills, deaths, multi kills (kills less than 4 seconds apart) and multi hits (one shot into two or more enemies) of whoever you're watching, and for everybody's captured flags, gold boxes and the round's end (a small chequered flag); in Railgun Master also when both teams got full and when they no longer were. Hover over one to see what it is, click it to jump to 3 seconds before it; Up / Down jump to the previous / next one. The star button turns each kind on or off and shows how many there are (kills, deaths and flags taken, dropped and returned are there too, off at first). A click on the timeline leaves a red marker there, as in a video editor; it stays where you clicked while the replay goes on, and Backspace jumps back to it. Alt + the mouse wheel over the timeline zooms in (down to 20 seconds) and back out, with the marker in the middle; Ctrl + the wheel moves along it; in a bigger window the bar and its timeline are wider; zoomed in, a bar under it scrolls it (drag it, or pull its ends to zoom), and it follows the replay as it plays. "Snap to highlight" in the star's menu: off, a click goes exactly where you clicked, not to a highlight near it (hovering still says what it is). Other players' multi hits only with Railgun (only its shot names every tank it went through). Recordings you already have get them too. Not in it yet: enemies' HP and other players' reload bars in other battles (the game doesn't send them), your own shots with Hammer, Isida, Tesla, Magnum and some of Striker's, Scorpion's and Gauss' (everybody else's are there), and overdrives and control points as highlights. The replay manager: REPLAYS in the main menu (under MATCH HISTORY, there while recording is on or replays exist) opens the replay window with all your replays in a list at its right; in a replay, R or the list button in the bar opens it over the replay. Each card has the map, the final score, the length, how it ended (green edge won, red lost), when it was played, your score and K/D; a click plays it in the same window (speed, search and fullscreen stay). On a card: the players (the end screen's table, "Show players who left" as in the match history), a star (the Favourites group; the size limit never deletes a favourite; the pencil adds a short note) and a bin that deletes only the replay ("Sure?"). Groups Default / Favourites / Friends (replays from friends come later), a search (map, player, clan, note), a filter at the top to hide battles you left and battles you ended with score 0, and how much your replays take of their limit. The speed button is a cogwheel now: the speed, Autoplay (at the end the next replay in the list plays after a 5 second countdown; Esc stops the countdown, Enter starts it at once; one that can't be played is skipped), Repeat (from the start again) and Shuffle (in random order, none twice until all were played). Deleting a match history entry that has a replay says the replay goes too, and how many of them are favourites.
- Fixed, a bug of the game itself: with mouse controls and mouse acceleration on, the camera sometimes jumped far to one side by itself (the more often the higher the mouse's polling rate). The client takes those jumps out before the game sees them. F8 › In battle › Mouse › No camera jumps (on by default).
- Hiding the HUD (V) now hides everything: also supply icons and status texts above tanks, damage and healing numbers, emotes, flag markers, the letters above points, Shaft's reticle and the stronger flag blink in CTF.
- Fixed: hiding and showing the HUD (V) in Shaft's scope put your own bars into the top left corner.
- Fixed: switching between a normal and a centered HUD preset during a battle changes the game's layout at once again (since the last game update it only did in the next battle).
- Fixed: scroll bars next to the teams on the end screen although all players were in view (in Tab with Legacy Team Colors they can't appear for that reason either).
- New in the match history: a search field. Paste a battle link (or just its id) and you get that battle with its replay, battles you left too. Ctrl+F goes into it, Esc empties it.
- End screen: the screenshot button says what it does when you hover over it, and it's gone in the last second with the rest.
- Fixed: the key label on the friends button (F) could sit in the wrong place while the game was still loading the button's picture, most often while assets were being downloaded. It now waits for the picture.
- Match history: opens right away, "Show left battles" too (with many battles in it, each took seconds).
- Fixed: the main menu's MATCH HISTORY entry hovers like the game's own: its icon turns white and gets no frame of its own.
- Battle list: the map and fund columns need less of your PC while the list opens or changes, more so with many battles.
- Spotify panel: the playlists are a list that drops out of the playlist row now, over the panel (down or up, where there's room), with its search field and a scroll bar; the panel stays as it is behind it. Opened again, the list is there at once. The row again, Esc or a click beside it closes it.
- Spotify panel: all your playlists show, also if Spotify hands them out in smaller portions than the client asks for (the list ended after the first portion then).
- Spotify: when Spotify tells the client to wait (too many requests: since July 2026 it counts the requests of your Spotify app and can pause a kind of them for hours, the heart's for example, while the rest goes on), that kind is no longer sent until the time is over, also after a restart of the client; if it's the player itself, the panel and the keys' note say how long it is. Before, the client kept asking. It also asks less in the background: nothing while Spotify or its "Next song note" is turned off, and for the heart only while the panel is open.

## 0.3.0

- Safer: if your settings, profiles or match history file gets damaged (power cut, crash), the client takes its backup instead of starting from zero.
- After a game update: if one of the client's changes no longer fits and would keep the game from starting, only that one is left out.
- An error in one of the client's parts no longer stops the others, or the game.
- Battles with the custom HUD, the battle list and the open chat log need less of your PC.
- Newer browser part inside the client (Electron 45.6.1): security and graphics fixes.
- End screen: the screenshot button sits under the results at the right now. Hiding the HUD (V) hides it too. It's there at once with the results, and turns into a small card with your picture when you click it.
- Fixed: the tank kept driving when W (or another key) was held while F8 was opened and let go in it.
- Fixed: in fullscreen, Esc left fullscreen with the match history, battle presets, account switcher, world clock, HUD wheel or HUD editor open. It closes them now.
- Fixed: Esc did nothing in F8 and the match history after clicking a checkbox or a slider.
- Fixed: Esc didn't end a battle search while the Spotify panel was open.
- Fixed: the Spotify panel could open outside the screen after clicking its top bar without dragging it.
- Fixed: going back from "Save as a new preset" threw away what you had changed.
- Fixed: the game could stay on its loading screen when the download of its script got stuck, F5 didn't help either.
- Fixed: F5 while the game was still loading could make the F8 menu say nothing works, though it did.
- Fixed: F8 and F9 stopped working after F5 while a key in Controls was waiting to be set.
- Fixed: holding F5, F8, F9 or F12 counts once, not over and over.
- Fixed: an error box when an account window was closed without a connection.
- Fixed: logging out of Spotify could log you in again by itself.
- Fixed: clicking Update during an update check showed the update as not started.

## 0.2.25
- Spotify panel (F9): everyone uses their own Spotify app now (the client no longer has one of its own: Spotify lets only 5 accounts use an app). The login page explains what that is and how to make one in 3 steps (link to Spotify's dashboard, the redirect address with a Copy button); the field for its Client ID is always there; Log in waits until there's an ID; a mistyped ID, or one Spotify doesn't know, is pointed out before the browser opens. The ID is kept once a login worked with it (until then the steps show again after a restart), and "Setup steps" under the field brings the steps back any time. While the login waits for the browser, Cancel takes you back (an error page there left the panel waiting, until a restart). An account Spotify refuses for the app is logged out with a note on what to do. A login made with the client's former app asks for your own app's Client ID once. The panel starts at its default place once (bottom middle); drag it anywhere again.
- Spotify panel, Choose a playlist: all your playlists, however many (it stopped at 200), and one you just made shows after 10 seconds (was a minute).
- Battle list: I opens Invite friends also when the game misses the key.
- Battle list: the buttons next to the create button are match history, garage, friends and clan now (news and lobby chat are gone there; the main menu keeps them). Garage opens the garage's overview, also with G (Controls › Tanki Tweaks to change it); back takes you to the battle list. G works on the main menu too. M opens and closes the match history, in both places.
- Invite friends from the battle list: the battle list stays behind it (with "Settings and invitations as a panel"; the main menu showed).
- Your own background picture behind the battle list (F8 › General › Look & start › Background picture: Choose…), a bit darker so the text stays readable (No / A bit / More). Any shape works: it always fills the window, and in the small view under it you drag the part you want to see and zoom in. JPG, PNG, WEBP, AVIF, GIF (still) or BMP; one picture for all accounts.
- Number keys in battle creation: 1, 2, 3 ... choose the battle type (format) and the game mode (each card shows its number).
- Number keys in the garage: 1-6 open drones, grenades, turrets, hulls, protection and paints from the overview. In protection, 1-4 or a click pick a slot: the next module you equip goes into it and replaces what's there, even with another slot free (the game only fills free slots). The same key again drops the pick, Delete takes out just that slot's module (without a pick it's the game's "unequip all", as before). Also in the garage opened during a battle.
- Garage: the paint box fades in together with the card it sits on (it was there before the cards).
- Garage search: picking a hull (or turret) on the other tab and leaving it right away no longer takes you back there a moment later.
- Garage: back from the paints opened with the paint box goes to the garage's overview (it went to the lobby).
- End screen: a screenshot button right of the results. A click saves a picture of the screen to Pictures › Goku’s Tanki Tweaks (named after the map, mode and time); "Saved · Show" under it opens the folder with the picture selected. F8 › In battle › End screen to turn it off.
- While another window is in front: the client's taskbar button flashes when a battle starts (matchmaking found one) or an invitation comes, until you switch back (F8 › General › In the background, on). "Mute in the background" there turns the game's sound off while another window (or another account's window) is in front (off by default).
- Back from a screen opened over the battle list (the garage, friends ...) always returns to the list (now and then it went on to the main menu).
- Battle presets: more players than the map takes is no longer possible: while typing, the field stops at the map's maximum (999 could stand there until you left it), and a shared or older preset with too high numbers shows what its battle really gets (a card could say 999v999).
- Legacy Team Colors: in Tab the teams stand one below the other like in Flash: Alfa always on top in red, Bravo always below in blue, whichever team you're in. The rows look as always; Tab is narrower, and with more than about 6 players per team (more in a tall window) each team scrolls on its own with the mouse wheel. "Bravo on the right" does nothing then.
- Legacy Team Colors: on the end screen too Alfa is always on top in red, Bravo always below in blue, whichever team you're in, each with its own title bar in its colour; your own row has your team's colour (it was always light blue) and GS is white. The rows look as always.
- Crash logs: when the game, the graphics process or the client crashes, or the game freezes for longer than 15 seconds, a text file is written to the folder crash-logs in %APPDATA%\Goku's Tanki Tweaks (crash-date_time.txt or freeze-date_time.txt, the newest 30 are kept). It has the client's and the game's version, your Windows, processor, memory, graphics card and displays, where it crashed and what the client did before. No account names, logins, Windows user or PC name, and nothing is sent anywhere. F8 › Send feedback has a button for the folder once there are any.
- F5 also works when the game is frozen (it did nothing then): the game is loaded again. And when the page or the picture freezes for more than about 4 seconds, hud-log.txt says what it was doing, so the cause can be found.
- End screen with many players: each team scrolls on its own with the mouse wheel (with and without Legacy Team Colors), about 6 players per team at once, more in a tall window; a smaller team leaves its room to the other. The titles stay in place. A deathmatch scrolls as one list.
- Tab: the K/D title also shows over a team without players.
- F8 menu: "Battle HUD" is greyed out outside a battle ("Join a battle first") and comes on by itself once you're in one; the "next battle" tags next to its switches are gone. Leaving a battle closes the HUD editor.
- F8 menu: Esc closes it (or empties the search) also with the cursor in its search field.
- Main menu: when the game covers it (servers restart notice and the like), the quick buttons and the battle link field darken with it instead of going see-through.
- After a game update the client also checks the game's parts it finds by name (its screens, panels, buttons): if the update renamed any, F8 says which features may not work (and the update note shows), instead of them silently doing nothing.

## 0.2.24
- Spotify panel (F9): the field for your own Spotify app's Client ID starts empty (it showed the client's built-in one).

## 0.2.23
- Battle chat history (F8 › Battle HUD › Chat › Show chat): "Shown for" sets how long it stays after the last message (2-60 s or always; the game's is 10 s), and "Fade out" lets it fade away instead of vanishing at once (on by default).
- HUD editor: the chat history box has a lock at its bottom right: open it to move the history on its own, away from the chat box; close it and it moves with the chat box again, from where it is. Its right edge sets the line length: long messages wrap sooner (like its top edge sets the lines). Travels with HUD presets and share codes.
- Battle chat history: emote pictures and rank icons sit in the middle of their line (the game draws emotes a bit high, rank icons a bit low).
- End screen: the battle chat log stays on top of the results' footer (damage dealt, taken, distance) like it does over the results themselves, also while it slides in (the footer lay over it), and the footer fades / dims together with the results.

## 0.2.22
- Battles: a key you hold while pressing one of the client's keys (F9 Spotify panel, F8 menu, Ctrl+F10 / F11 / F12) no longer sticks when you let go of it (the tank drove on until you pressed the key again).
- Battles: the emote button's key letter (T) goes away with the game's "Display hotkeys on buttons in battle" off, like the supply buttons' (the game forgot it there).
- Battle HUD: the emote button is its own element in the F8 menu and the HUD editor (Your tank): move, resize or hide it on its own. Moved away or hidden, the centered supply bar centres without it.
- F8 menu: tidied up into more pages: Battle HUD, In battle (end screen, Tab statistics, pause menu), Main menu, Battle list, Garage, Players & accounts, Music, General. A search field on the first page finds any setting by its name or description; the switches work right in the results (Esc empties the search, a second Esc closes the menu).
- Overdrive time (1:23 / 83s): counts down smoothly. The server only sends rounded whole percents every 5 seconds and the game counts on from those a little too fast, so the time jumped by 1-2 seconds every 5 seconds (or stood still). The time now follows the server's real charging; kills (small kill bonuses too), the overdrive used or a boost show at once.
- Battle chat log: a floating dark card as tall as its messages, one row per message (name and text in one line), like the settings and friends panels (F8 › Battle HUD › Chat › "Chat log as a card"). The lobby chat stays as it is.
- Battle chat log: right-click a message › "Copy text", or point at it and press Ctrl+C; the message's copy button shows the checkmark.
- Battle chat history: can show more than the game's 8 lines: in the HUD editor, drag the chat history's top edge up (the handle in its middle), up to 5 px below the top of the window. A bigger text size makes the lines wider, not the history taller: fewer lines fit in the same height. Saved with the HUD preset.
- Battle chat: F8 › Battle HUD › Chat › Show chat unfolds: text colour, text size, line spacing and font of the chat history (a list with a search: Windows' own fonts and over a hundred free web fonts that work on every PC, the fun ones too: Bangers, Creepster, Press Start 2P, Rubik Glitch, Nabla, Wingdings ...; a web font is downloaded once when it first shows), and "Apply to chat log too". A reset arrow beside colour, size and font (while changed) puts that one back to the game's. Colour, size and font also go to the text you type in the battle chat. The battle chat's input keeps its width when switching between team and all chat.
- F8 menu: a click beside it closes it.
- F8 menu and HUD editor: the game no longer gets your key presses while they're open (Shift in the editor used a supply).
- Battle invitations: the battle line no longer shows a score (it only came when the battle list happened to be loaded, often a moment later); its text no longer changes while the card is up.
- Friends list: a friend in a private battle shows the battle's type under ONLINE (PRO battles, Railgun Master, Sport ...) like public battles, and a lock before the map.
- Legacy Team Colors (F8 › In battle › Teams, off by default): like in the Flash game, team Alfa is red and team Bravo blue, also when you're in Alfa (the game always makes your own team blue). The score box like Flash too: Alfa on the left in red, Bravo on the right in blue, whichever team you're in; the result on the end screen in the same colours (the match history stays as it was). Names in the chat and kill feed, nicknames and HP bars over the tanks (yours too), kill feed icons, the chat input, battle messages, Tab, the end screen, and in CTF the flags, their bases and markers. Also the tanks' team paint, the radar, mines, grenades (trail and explosion), Titan's dome, Paladin's ray, CP points, the light column when a flag is captured or a point taken, rugby bases and ball, assault bases, flags and pedestals. Also in matchmaking battles. Switching it in a battle shows at once, also on the chat, kill feed, battle messages and radar dots already there. Mines keep the colours they had when you joined the battle until F5: switching as Alfa in a battle with supplies asks first; without supplies, mines follow at once (Cancel, Continue, or Refresh).
- Tab statistics in team Bravo: Alfa's table on the left, yours on the right (like the join buttons), in every team battle (F8 › In battle › Tab statistics › Bravo on the right, off by default).
- Match history: click a player's name or clan tag in a battle's scoreboard › Copy name, Profile, Add to friends or Clan (when the game knows their clan: players you saw in the battle list, friends, clan mates; battles from now on keep it); your friends' names in yellow (as in Tab).

## 0.2.21
- Game update #850: every feature works again (the game had renamed its internal parts; more of them are now found again by themselves at the next update).
- Drop Flag: the game now drops the flag with F (the grenade key), so the client no longer changes the game's Drop Flag keys; V stays the client's Hide HUD key.
- Settings › Controls: the game's new emote keys sit in the Battle group.
- End screen: the client's results look comes at once (the game's own results showed for a moment first).
- Battle chat: emotes sit in their line again when the chat is moved in the HUD editor (the picture stayed where the game's chat would be).
- Battle creation: "All off" / "All on" switch every option (only a few changed, the rest stayed as they were).
- Battle presets: a copy of a copy is named "Name (3)" (it was "Name (2) (2)").
- Main menu: a number key pressed right after coming back from another screen works at once (it did nothing for a moment).
- Garage search: picking a paint scrolls the paints to it again (it stayed where it was).
- Garage search: the suggestions no longer disappear while you type or use the arrow keys.
- Augments / skins search: the "more to unlock" card goes away as soon as you type (it stayed for a moment).

## 0.2.20
- Spotify panel (F9): a heart next to the song adds it to your Liked Songs (click again to take it out). The first time, Spotify asks you to log in once more for the extra permission.
- Spotify panel: a click anywhere outside it closes it, and after a click on its buttons your keys go to the game again.
- Battle HUD: the kill feed can be switched off in the F8 menu and moved in the HUD editor.
- Battles: the engine sound starts over when you switch between forwards and backwards (before, the game kept playing the same rev-up sound on).
- Battles: no more stuck keys (the tank driving on by itself after you let go of a key while the game wasn't listening, e.g. with a panel, the pause menu or the mouse released). The official client has this too; the client now tells the game again that the key is up.
- Invite friends over a battle: the BACK and INVITE buttons sit higher, as far from the panel's bottom edge as from its sides.

## 0.2.19
- Game updates: the client copes better when the game renames its internal parts (the most used ones are found again by themselves), and when a game update still breaks something, a short note in the lobby says how many features aren't working (F8 shows which), once per update.
- Friends list: friends no longer show as online or in a battle when they've gone offline or left it. Once you've opened the list, your friends' status keeps coming in live, in the lobby and in battles (before, after the list had been closed for a minute, the game stopped listening and showed the old status for about 30 s when opened again, a left battle for good).
- F8 menu: turning off "Disconnected players in Tab" now stays off (it came back on after the next start).
- Battle list (lobby and over a battle): a player's menu lists Copy name, Profile, Write publicly, Add to friends / Private message in that order, and no longer offers "Go to battle" for the battle that is selected right there.
- Battle presets: the battle you create is scrolled into view in the battle list once it shows up there (in a long list it was selected but out of sight).
- F8 menu: "Check for updates" can be clicked again while updates are paused (it was greyed out); "updates paused" and its i stay while it checks again, until a check gets through.
- Spotify: on an unstable connection (or after turning a VPN on or off) Spotify could stop working until the client was restarted: a request to Spotify that never got an answer held up the panel, the keys and the song notes. Every request now gives up after 10 seconds (the panel then says "Spotify didn't answer") and the next one works again. Several parts asking for a new Spotify login token at the same moment now share one request. Fixed: logging in to Spotify again right after a failed try (within half a second) could never finish.
- Darker background: the game's blue behind the loading screen, the battle list, the settings and its other screens is dark grey now. F8 › Lobby HUD › Main menu › "Darker background" brings the blue back. The loading screen's logo is upside down, like the client's icon (with the same switch).
- Settings: they float as a panel over the main menu, which stays visible behind them, blurred and darker, with the hangar still running; a click beside the panel closes them. In a battle (pause menu › Options) the same panel, with the battle going on blurred behind it (the game used to stop drawing the battle while its settings were open). A click beside the panel goes back to the game there. Esc closes them at once, also with the search field focused. F8 › Lobby HUD › Main menu › "Settings and invitations as a panel" switches back to the game's own screens.
- Friends list and Invite friends (pause menu): the same panel look as the settings, with the screen you came from (main menu or battle list) and the hangar (or the battle) going on blurred behind; a click beside the panel goes back. The friends requests tab got a cleaner look: a title with the number of requests, rows like the friends list's, ACCEPT in green.
- Settings: the tab list on the left is compact, with an icon for each tab and the open one marked in yellow. Above it a search over all settings ("shadow" finds Graphics › Dynamic shadows): Enter or a click opens the tab, scrolls to the setting and frames it briefly. The search is ready to type in when the settings open (Ctrl+F puts you back in it). The arrow keys up / down go to the previous / next tab (in the search too, while nothing is typed; with results, through the results). Controls has a "Keybinds" title above the key list (searchable too).
- Fixed: settings: switching to the GAME tab, the profiles box came a moment late and everything below jumped down.
- Settings › Battle: "Battle interface in the center of the screen" and "Battle interface size" (greyed out while your custom battle interface is on) have an i that says why; a click on them shows it too.
- Tab, disconnected players: a player who drops out is greyed out at once (his name no longer vanishes and comes back); as soon as it's clear, the countdown shows (still in the battle: a disconnect) or the row goes (really left). How long that takes is learnt from the server's own speed. Someone who really left no longer gets the countdown for a moment. A click on the countdown no longer opens the player menu (that one is on the name).
- CTF: the stronger flag blink and the flag return timers stay visible behind the pause menu (darkened with the battle) and behind the settings / panels over a battle (blurred with it); they were hidden there, or sharp on top.
- Battle pause menu: ACCOUNTS (between Battle list and Options, key F2) opens the account switcher in the middle of the screen; a click on another item closes it. Over a battle's other screens (settings, battle list ...) F2 opens it at the top right as in the lobby. In a battle you can open accounts in a window of their own (switching waits until after the battle, as before).
- Fixed: taken out of a battle (AFK kick, the battle closing) while another screen was open over it (friends list, clan, garage, settings ...): you stayed on that screen without seeing the game's message, and its back button led to a white screen. Now the battle list opens on the battle you were in, with the game's message, and back no longer leads to the gone battle.
- Account switcher: drag an account by its grip (left of the star) to put the list in your own order. The main account stays on top; accounts added later go below yours, by experience points. "Reset order" (the arrow left of the main account's star, shown while you have your own order) puts them back in order by experience points.
- Battle invitations: a new look (a dark card, the time left as a thin dark green strip at the bottom, a bit below the buttons); a click on the inviter's name opens Copy name / Profile; the battle's line shows a lock for a private battle, the map, mode and type (Railgun Master, PRO battle ...) and the score, the inviter's team's in white; a click on it opens the battle list on that battle, private battles too. Neither closes the invitation. The answers to your own invitations ("... refused", "... is joining") have the same look, with a red or green strip. All of them fade in and out. F8 › Players & accounts › "Battle invitations".
- Fixed (the game's bugs): an invitation's bar started over when you switched screens (and the invitation then still closed on the old time). The time now just goes on.
- The log of the session before is kept (hud-log-previous.txt next to hud-log.txt), so restarting the client after a problem no longer wipes what happened.

## 0.2.18
- End screen: the hide HUD key (V) also works while you hold Alt to turn the camera.
- Account switcher: the main account is always on top, with a little room under it; the others follow by experience points, most first. An account's experience is learnt the next time it's logged in (until then it's listed after the others, by name).
- Account switcher: as wide as its longest name and status line, so they show in full (they were cut at a fixed width).
- Account switcher: an account open in another window stands out: its row is blue with an OPEN tag, like yours is green with ACTIVE.
- Account switcher: "Open all" next to + Add account opens every other saved account in a window of its own, one after another (a moment apart, so the PC isn't starting them all at once). It asks first, since that many games can slow the PC down (with a "Don't ask again" tick).
- Account switcher: the handle at its bottom edge sets how tall the account list gets (kept; the list scrolls beyond that).
- Account switcher: F2 opens and closes it (Esc closes it too), with the search field ready to type in (arrow down leaves it for the accounts); the key shows on its button like F11 on the fullscreen one and can be changed in Settings › Controls › Tanki Tweaks.
- Account switcher: a search field (name or clan) next to the title, Ctrl+F puts you in it; the arrow keys go through the accounts, Enter switches to the marked one, Shift + Enter opens it in a new window. Esc clears the search first, then closes.
- Fixed: with the account switcher open, keys still reached the game and the client behind it (the battle list's Shift keys joined a battle). Now only Esc (closes it) and the F-keys work while it's open.
- Fixed: Spotify keys with Spotify closed: Spotify started, but often nothing played (the client handed playback to the closed app's leftover entry). It now waits until the started app has really taken over, without restarting the song meanwhile. Meanwhile a note says "Starting Spotify…", and the song's note comes as soon as it plays.
- Battle list over a battle (pause menu): its bottom bar (leave / Back to the battle / AFK time) sits lower and is a bit smaller, and it can be dragged elsewhere by its grip (or any part of it; it covered the last battle of a long list). It snaps to the screen's middle and stays where you put it; a double-click on the grip puts it back.
- Fixed: end screen with many players: scrolling the results moved the rows over the column titles and the strip above them; the titles now stay in place and the rows scroll underneath.
- Fixed: battle list: going through the battles with the arrow keys or the wheel, the green frame flickered one row off for a moment when the list scrolled along; it now moves straight to the next battle.
- Battle list: Ctrl + wheel goes through the battles also with the mouse over something that scrolls by itself, e.g. the preview's player list (without Ctrl that one still scrolls).
- Back from a screen opened over the battle list (a player's clan through their name, the garage, friends ...) goes back to the battle list. The game dropped the list's data meanwhile and went on to the main menu by itself (the official game does that too); only the clan button in the list's strip was handled so far.
- Tab: the disconnected players' timer is left out in matchmaking battles (they aren't in the battle list, so there is nothing to check); before, the client still asked for the battle list there each time a player left.

## 0.2.17
- Faster reloads: F5 (and every further window) no longer prepares the game script anew (about 4 s saved each time), and while it is prepared (at the start, after a game update) the other windows no longer freeze: an F5 in one window kept the mouse and keys of the others stuck for a few seconds.
- Tab: friends in the enemy team are yellow too (the game only colours friends in your own team there).
- Tab: a player who lost the connection (F5, window closed) stays in the list, greyed out, with the time until the game removes him (1:30); back in the battle he's normal again, removed or left he's gone. Players who really leave disappear as before. Can be switched off (F8 › Battle HUD › In battle).
- Spotify: when nothing is playing (also with Spotify open but nothing played since it started), the Spotify panel (F9) has a "Play on this PC" button and the play key (Ctrl+F11) does the same: playback moves to this PC's Spotify and goes on where it stopped. If Spotify isn't running, it's started first (minimized). The back / next keys (Ctrl+F10 / Ctrl+F12) work then too, and the song note always shows the song (it could say just "Playing").
- Spotify panel (F9): shows where the song plays from (playlist, album, Liked Songs ...); a click opens your playlists (with a search, arrow keys and Enter) and plays the one you pick. Next / back and shuffle then stay in that playlist. Needs one more Spotify login (for the permission to read your playlists).
- Updates: every installed client looks for new versions now, also without a GitHub login, as long as the releases are public. The first look is as soon as the lobby has loaded (was 15 s after the start). When they aren't public, the F8 menu says "updates paused" (the i next to it explains) and keeps checking by itself.
- Fixed: Medal (added as a game) lost the client a few seconds after every start and didn't clip until it was added again. The main window's title changed to your name after the login, and Medal went by the old title. The title now stays "Tanki Online" (clips go to Medal's "Tanki Online" folder); account windows keep their names. Once after installing: remove the client from Medal's game list and add it again.
- Fixed: battle list: the button strip next to the create button could end up shifted to the left (over the create button) until F5; it now puts itself back in place.
- Fixed: Tab: the columns no longer move into place a moment after Tab opens (the first time in a battle).
- Fixed: end screen: the GS numbers line up on their last digit also with 9 999 (drawn by the game in another style, it still stood apart).
- F8 menu: the pages have as much room at the bottom as at the sides (the last box sat almost on the line above the footer).
- Battle presets: a preset under the mouse gets a grey frame; green is only the selected one (arrow keys, Enter creates it). Both were green.
- End screen: your team's score at the top is always blue and the other team's red, like the teams in the table below it (before: ALFA red, BRAVO blue).

## 0.2.16
- End screen: the GS numbers line up on their last digit ("9 001", "9 999" and "10 000" no longer stand apart).
- Fixed: end screen: the strip at the top (battle, result, duration) showed through game boxes over it, e.g. a friend's invitation; the covered part now waits until the box is gone.
- Fixed: match history: several rounds in the same battle were saved as one entry (each new round replaced the one before, with the first round's start time). Every round is an entry of its own again.

## 0.2.15
- Profiles: resetting everything (all ticks on) also resets the profile's name to "Profile <n>".
- "Import from main account" now brings everything over: all Tanki Tweaks settings (HUDs, switches, keys), all battle presets, the battle list's list / cards view, and the game's Battle, Sound and Controls settings with your key bindings (not the Game and Graphics tabs). The new profile is called "Imported from <name>". Profiles keep your key bindings now, and profile codes carry them too.
- Friends list and the pause menu's Invite friends: Ctrl+F puts you in the search field, like the client's other search fields.
- End screen and match history: "Multi-hits", how many of your shots hit two or more enemies at once (doubles, triples, quadruples, quintuples, from 6 on as "7-hit"; with many kinds the line ends with your best one); teammates don't count.
- Login screen: "Remember me" stays on; unticking it asks first for an account that isn't in the account switcher yet (without it, it can't be added there). On the 2FA step its box now shows that it's on (it always looked off).
- Logging in on the login screen with another account than before no longer starts the game a second time after loading: its profile is loaded before the login (a new account gets its "Default" profile right away). Only a login by e-mail with one of your known accounts still starts once more.
- Battle presets, editing: battle type, mode, map, theme and rank range can be changed there now (the options are written normally, not in capitals), by battle creation's rules: the maps the game offers for the mode (with pictures and a search; arrow keys and Enter in the lists), the themes that map has for the mode (summer, winter, space ...), the lowest rank up to your own and the highest from your own up. The preset's name is edited in its title; the editor's name field is the battle's name, empty = the game's default name for the map (a preset saved with the default name keeps it that way, also after a map change). Cancel and Save grow a little and lighten on hover. The preset cards show the rank range too (pictures and names). Bigger edit / delete buttons; Shift + click on delete removes a preset without asking. While the presets are open, keys no longer reach the game (Shift joined the left team of a battle open behind them). The score field says what it counts (kills, flags, goals, points). Players, minutes and score are kept in the game's limits like in battle creation: players between the mode's minimum and the map's maximum (set to the map's maximum on a mode or map change), minutes and score up to the mode's maximum, 0 or empty = ∞, but not both ∞. Presets with numbers that no longer fit are corrected when opened or when the battle is created.
- Login screen: the name field is ready to type in (the password field, if the name is already there).
- Login screen, 2FA step ("Security code"): a "Back" link next to "Cannot enter" goes back to the name and password form, and the code field is ready to type in.
- The game's Log out asks with the client's own box instead of the game's "Exit the game" box: for an account saved in the account switcher with a tick "Also remove it from the account switcher" (otherwise it stays there and you can switch back any time).
- Account switcher: Shift + click on an account opens it in a new window (like its window button) instead of switching to it; with Shift held over an account its grey line says "Open in a new window".
- Logins are no longer kept unencrypted on disk: the game's "remember me" pass and 2FA device trust are kept encrypted for your Windows user, so a copied data folder can't log anyone in on another PC or Windows user. Your current logins move over by themselves at the first start.
- Uninstalling asks with one tick whether your settings, profiles, saved logins and match history go too (they stay unless you tick it).
- The installer asks again whether to install for all users or only for you; over an existing install that kind is already picked (updates through the client don't ask).
- Fixed: the arrow tab of the battle list's button strip could stay on screen after leaving the battle list.

## 0.2.14
- Battle list from a battle: Leave battle (one click), Back to the battle and the AFK time in one bar; leaving there, or being kicked for AFK while it's open (with the game's own message), brings you to the normal battle list on the battle you left; your battle scrolls into view (the list moved it after it was scrolled to).
- Battle list from a battle: the strip next to the create button shows only the friends button (news, chat and clan don't work there), and the friends key (F) opens the friends list there too.
- Pause menu › Battle list: going back to the battle while the list is still loading no longer opens it over the battle once it arrives.
- Battle list: the preview's join buttons no longer jump up and down between battles (the hidden lobby footer took room at the bottom).
- The main window's title shows who is logged in, like the account windows: "Tanki Online – <name> (Main)".
- F8: on a PC without the GitHub login the updates need, the menu shows just the version (no warning).
- Battle presets: editing a preset shows all its options again (only the greyed-out ones showed since 0.2.5). A click on a greyed-out option says which option to switch on for it. Two presets can't have the same name any more: Save / Create preset is greyed out while the name is taken (a click says so), and a copy's suggested name skips numbers in use. Presets can be put in your order: drag a card by its grip (⠿) on the left.
- DM: the score box shows your own score again (it stayed 0 after the HUD was hidden with V, the window resized or the HUD switched).
- Matchmaking results: the VICTORY / DEFEAT / #1 PLACE banner and the battle HUD no longer stay over the MISSIONS and REWARDS pages, and the page keeps the game's own background (the battle behind it went white).
- Results strip in DM: your place (#1 ...) instead of "DRAW 0 : 0".
- Spotify song card: now at the bottom of the screen, and not shown while the Spotify panel (F9) is open.
- Matchmaking Tab: the battle's name on the left and the timer on the right (both sat in the middle).
- "Downloading assets" bottom right while the game's files take a while to come (first start, slow internet); its "i" says what it's about.
- The friends button's F label waits for the button's icon (with a slow line it sat beside it), and so does the battle list's strip.
- The installer always installs for all users (installing "only for me" over an existing install failed).
- Uninstalling removes everything of the client: settings, profiles, saved logins, match history and caches too (updates keep them).
- The battle timer keeps running through F5, or when you close the client and come back into the same battle within 10 minutes; your end screen stats and the match history entry go on with it.
- Tab with the F8 menu open: the battle timer stays in the Tab title (it sat at the screen's right edge).
- End screen: "Damage taken" and "Health restored" count only your own tank (your teammates' health counted too: damage taken came out about double), and damage taken now includes the hit that destroys you and the first hit after a respawn (both were left out).
- The chat history (the lines above the chat that fade after 10 s) no longer comes back when you switch fullscreen (in or out) or the window size changes.
- Account switcher: star one account as your main account (the star sits left of the rank; the first account you add gets it; moving or removing it asks first). On any other account, Game settings › Profiles has "Import from main account": the main account's settings become a new profile there or replace the one in use (its own graphics stay). Greyed out while one of your profiles has exactly those settings already.
- Profiles: drag a profile by its grip (⠿) to put the list in your order, and star one as the account's main profile: deleting the profile in use goes back to it. The four buttons on a profile, and the account switcher's window and remove buttons, say what they do when you point at them. A new account's first profile is called "Default", and a name that's taken gets its number in brackets ("Name (2)").
- Profiles: sharing shows the code in a line above Copy code, kept up to date with the ticks and your changes; a click in it selects it all (Ctrl+C copies the whole code). Copy code turns green when copied. Paste and Import open a box to paste the code into, then Replace / Import.
- HUD editor: the chat log button (the red one at the chat input) can be picked, moved and resized while the chat is closed, once it has shown in a battle (it was "not on screen"). The chat box's frame is the size of the chat input (it was wider), and the button snaps to the chat box's edges and middle. Hold Shift while dragging to move anything without snapping.
- Esc closes the Tanki Tweaks menu (F8), in fullscreen too.

## 0.2.13
- Garage: a paint picked with the search no longer switches to another paint by itself a little later (e.g. after going to the protection modules).
- Garage: leaving the paints with a paint previewed that you don't have equipped shows your equipped paint again (the game showed the first paint of the open rarity tab).
- Battle list: the news / chat / friends / clan strip no longer blinks or shifts by a pixel (also in and out of fullscreen); open, it simply covers the list. The last battle is no longer cut off at the bottom, and no battle behind the open strip lights up under the mouse.
- In a battle, your friends' battles in Invite friends show from 3 s after the battle started (was 15 s).
- The HUD hidden with V comes back when you leave the battle or join another one.

## 0.2.12
- Friends who join your battle are always yellow in Tab and on the end screen (a game bug sometimes left them white), and the players' menu no longer offers to add them as a friend then.
- Tab: the column icons sit right over their numbers (the game has them a few pixels off), and the columns no longer jump when Tab opens.
- Leaving a battle: the account button, the clock and the news / chat / friends / clan buttons on the battle list are there at once (they came up to a second late).
- Battle list: the news / chat / friends / clan buttons fold away behind a small tab next to the create button (an arrow); a click slides them out, another click slides them back. Folded, they cover no battle (a long list's last battle stayed under them). Folded each time the battle list opens.
- Spotify: the song note at the top looks like the Spotify panel now (cover, title, artist) and fades in and out as softly. A song starting by itself shows right away (up to 5 s late before).
- Main menu: the TWEAKED board drops in a little later (1 s after the main menu shows, was 0.6 s).
- Update download: shows how much is downloaded of how much (MB) and the speed (MB/s), in the notice and in F8.

## 0.2.11
- Main menu: a rough wooden board on the game's logo with "TWEAKED" carved into it. Whenever the main menu is the first screen after the client starts or F5, it drops in from above, and the logo shakes as it lands. Under the mouse it grows a little, and a click opens the F8 menu. Can be switched off (F8 › Lobby HUD › Main menu).
- Battle list: the mouse wheel works anywhere on the screen, not only over the battles. A long list (with a scroll bar) scrolls as usual; with Ctrl held the wheel goes through the battles one by one instead (the list scrolls along). A short list goes through the battles either way. Things that scroll themselves keep the wheel. At the first and the last battle it stops (no more going round to the other end).
- Battle list: the strip behind the news / chat / friends / clan buttons has a thin grey edge on top and on the right (the sidebar's line) and a rounded top right corner, so battles going under it end at a clear edge.

## 0.2.10
- Battle list from a battle: it opens on your battle (its tab, selected and scrolled into view), and Esc takes you back to the battle (in fullscreen too, without leaving fullscreen). News, chat or friends opened over the list close first.
- HUD hidden with V: opening the chat shows it again while you type (it stayed hidden, and after V it couldn't be typed in).
- Pause menu in a battle: F opens Invite friends and B the battle list, shown on the items like the game's own P and I.
- Updates: a small refresh arrow next to a found update (the notice in the lobby and the F8 menu's last line) looks again for a newer version, also once an update is downloaded. Until now you couldn't look again yourself, and once an update was downloaded no newer one was looked for (e.g. 0.2.8 shown while 0.2.9 was already out).
- Updates: the notice no longer slides out and back in every 10 minutes while it shows.

## 0.2.9
- Works again after the game update of 27 November (26 features had stopped: nicknames, Tab, battle presets, battle list in battle, score / overdrive / supply positions and more).
- Paints opened from the paint box on the Hulls card (or the garage search) now always show the paint's own rarity; sometimes the game switched back to the rarity you last picked, with the paint not in the list.
- Centered interface: with the alteration buttons switched on in your HUD, the supplies stay where they are without them (they moved a slot to the left, because the game kept room for the alteration buttons in the supply bar).
- Battle list: Ctrl+C copies the selected battle's link (the same as "Copy link", which now shows the key). Only when nothing is over the battle: not with the chat, news or a client window open, not while typing in a field. The key can be changed in Controls › Tanki Tweaks.
- Battle list: the PRESETS button stays while the chat or the news is open (greyed like the create button under it); it used to disappear.
- End screen: leaving before the next round starts, the client's parts of the results (the strip at the top, your stats under it) now go at the same moment as the game's table.
- V now also hides the kill feed (top right) and the battle messages.
- V is no longer one of the game's Drop Flag keys: taken out of the game's default (R stays), and once out of Drop Flag keys you set yourself (F stays). If you put V back on Drop Flag yourself, it stays.
- F opens your friends list on the main menu and on the battle list (like the friends button at the bottom of the main menu). The key can be changed in Controls › Tanki Tweaks.
- Battle list: the main menu's four buttons (news, chat, friends, clan) at the same spot, next to the create button; they do the same as on the main menu. They are the game's own buttons now, so news opens right there on the battle list, and leaving the clan page brings you straight back to the battle list. A strip in the page's colour sits behind them, so battles scrolling down there slide under it, and the list has room at its end so the last battle can be scrolled above it. The friends button shows its key (F) on both screens. Can be switched off (F8 › Lobby HUD › Battle list).
- Battle list: while the list is short enough to need no scroll bar, the mouse wheel goes through the battles like Up / Down (one notch, one battle; it stops at the first and last; after a short rest there, the next notch goes round to the other end). With a scroll bar the wheel scrolls as always.
- Esc closes the news, the lobby chat, the friends list and the clan page (also in fullscreen).
- Battle list: "View list" (the battle's custom options) is now on L instead of F, next to O and I.
- The tank in the hangar spins fast again: flick it with the mouse and it turns much faster and for much longer (the game slowed it down at some point). Can be switched off (F8 › Lobby HUD › Main menu).
- Spotify: when a new song starts by itself (autoplay, the queue, a skip in the Spotify app), the same small note as the Spotify keys shows it at the top (♪ Song – Artist); can be switched off (F8 › Music › Next song note). The Spotify notes now fade in and out quickly and drop in slightly from above.

## 0.2.8
- End screen: the kills / deaths columns are called K, D and K/D (the game's English texts said D, L and D/L).
- Tab: a K/D column after kills / deaths (can be switched off: F8 › Battle HUD › Tab statistics).
- Tab: no more empty strip at the bottom when the battle has no protection modules to show (e.g. Railgun Masters).
- End screen: look around. Hold Alt, click the battlefield and move the mouse: the camera turns around your tank, all the way round if you like (mouse wheel: closer / further). Let go of Alt and the view stays where it is; "Reset camera" (bottom centre) brings back the game's view, and Alt + click turns on from where you left it. Can be switched off (F8 › Battle HUD › In battle).
- End screen: the results box has square bottom corners where your stats sit under it, and the result (VICTORY ...) and the score are bigger.
- Match history: battles with several rounds no longer list the players of earlier rounds as "(left)" with 0 (the game keeps everyone who was ever in the battle); also in battles already recorded. Players who left during the round are hidden too; "Show players who left" above the tables brings them back. Single battles can be deleted: the bin to the right of each entry, click twice; a short note at the bottom says it's done. While you delete, the window keeps its place: the next battle's bin ends up under your mouse. The window fades in and out quickly, and a battle you open further down scrolls up into view (with the next battle under it). Your own stats under an opened battle look like the end screen's: titles, icons, supplies used.
- "Health restored" no longer counts the full health you get back when you respawn (it showed up in battles without supplies).
- Every bin (match history, HUD presets, profiles): Shift + click deletes at once, without the second click.
- V hides the whole battle HUD (the dot in the middle of the screen too), V again brings it back (e.g. for screenshots and videos). On the end screen it also hides the results and the ESC / SPACE buttons, so only the battlefield is left (Space and Esc still work); in the countdown's last second everything comes back for the game's own results screen. The chat still shows while you type. The key can be changed in Controls › Tanki Tweaks.

## 0.2.7
- Battle list arrow keys: the list scrolls far enough that the whole battle shows, green frame included (the first battle's top line and the last one's bottom line were cut off).
- At the first or last battle, a new press of Up / Down goes round to the other end of the list. Holding the key still stops at the end.

## 0.2.6
- The top bar clock follows the window's size (it kept the size it had when the client started), and the world clock list stays under it and inside the window when the window changes.
- A new look for the update notice: icon, "0.2.5 → 0.2.6", a clear Update button, a progress bar while it downloads; it slides in and out.

## 0.2.5
- Feedback from inside the client: F8 › Send feedback (under the four tiles). Bug or idea, your text, a picture if you like (click the picture box and paste it with Ctrl+V, or drop a file on the form; a small preview, and a big one beside the menu with the arrow button) and the client's details (version, patches, Windows, screen; never your account; can be switched off). It goes straight to the developer's Discord, anonymously (with a random number of your install, so spam stands out). One a minute: a ring counts down until you can send again. Messages show as a small bubble over Send.
- A file dropped on the game window no longer opens it in the window (which left the game).
- Fewer words: the client's tooltips are gone (and the info icons in Controls that only carried one), and the menu's version line just says the version.
- Spotify keys are now Ctrl+F10 / F11 / F12 (previous / play-pause / next): Alt+F10 is the clip key of Nvidia ShadowPlay. If you still had the old Alt (or Shift) keys, they move over by themselves; keys you set yourself stay.
- Fullscreen stays on through a reload (F5, switching account or profile, a crashed page loaded again).
- If the game page crashes, the client loads it again by itself (instead of leaving an empty blue window) and notes the reason in its log.
- Esc ends a battle search (Quick battle, events, any matchmaking mode) on the main menu, also in fullscreen: a short Esc ends the search, holding Esc still leaves fullscreen. With one of the game's screens open, Esc still goes back first. Can be switched off (F8 › Lobby HUD › Main menu).
- Number keys: 1-5 in the main menu (Quick battle, Pro battles, Modes, the event, your favourite), and 1, 2, 3 ... for the cards on the Pro battles screen and the Modes page. Each shows its number at its top right, like the game's own key labels. Never in a battle or while typing; can be switched off (F8 › Lobby HUD › Main menu).
- HUD wheel: pick HUD presets for it with the wheel icon in the preset list (F8 › Battle HUD). Alt+H tapped switches to the next one at once; held, a wheel opens and stays open: click a HUD to switch, click the middle or outside it, press Esc or Alt+H again to keep the current one. The key can be changed in Controls › Tanki Tweaks.
- Top bar clock: 24 h or AM / PM (F8 › Lobby HUD › Main menu), and a world clock: a click on the clock shows the time in big cities (Los Angeles to Sydney), today / tomorrow and the difference to you; your own time zone is marked (added at the top if it isn't one of the cities). The cities light up under the mouse, and the list fades out as it fades in. Can be switched off.
- The short notes (e.g. the HUD you switched to) fade in and out quickly and sit a little higher.
- Updates show up while you play: the client now looks for a new version every 10 minutes (was 6 hours). The notice waits until you're in the lobby: never during a battle or while the lobby is still loading.
- The top bar's account button and clock no longer come late now and then when the settings are opened from the pause menu.
- With the game's image resolution turned down, the flag blink and the flag return timer were in the wrong place (twice too big, shifted right; the red side's timer off the screen). The client now measures the battle HUD the way the game lays it out, whatever the resolution; this also applies to the HUD editor and the radar.

## 0.2.4
- Only one client runs at a time: starting it again brings its window to the front. Before, a second start (e.g. a second click while it loaded) left copies running in the background without a window.
- The window always appears within 5 seconds of starting, even if the game page is slow.
- Tab statistics: with columns hidden, the columns could end up squeezed to the right (e.g. after changing them in the menu while Tab was closed). The space is now measured on the game's own layout each time the columns or the window size change.
- Flag messages: their icon no longer makes the message row taller, and the rows don't jump any more when the game updates them or the icon loads.
- The top bar's account button and clock appear right away when the bar slides in (e.g. settings opened from the pause menu), not only after the animation.
- (Test) The log notes how the CTF flag blink and return timer are placed, to fix it with the image resolution slider at minimum.

## 0.2.3
- Updates: the installed client looks for a new version on GitHub (at start and every 6 hours). When there is one, a notice in the lobby offers Update, Later or Skip this version; Update downloads it and installs it on the next restart. The Tanki Tweaks menu shows your version with a Check for updates button.

## 0.2.2
- Downloadable as a Windows program: an installer and a portable .exe on the GitHub Releases page (no Node.js needed any more).
- Sharper window and taskbar icon (taken from the game's 512 px icon instead of its 48 px one).

## 0.2.1
- The taskbar shows the client's own icon (it showed Electron's).
- Tab title: back to the game's own, the name the battle's creator gave it. The battle type is no longer added (with names that have brackets of their own it read oddly).

## 0.2.0
- The client's data folder is now `%APPDATA%\Goku's Tanki Tweaks` (it was `Tanki HUD Client`). Your settings, profiles, accounts, match history and logins are moved over by themselves at the first start; close the old client first.
- New window icon: the game's own icon, turned upside down (taken from the game's site, not shipped with the client).
- With the fixes of the last code review (0.1.236).

## 0.1.236
Fixes from a code review:
- Profiles: switching profiles or accounts could keep a game setting (battle or controls) from the profile used before, when the new profile had that setting at its default. Fixed (came in 0.1.228).
- Pasting an older profile code (from before 0.1.228) no longer resets your sound settings to the defaults.
- A broken or crafted profile code can no longer break the battle HUD.
- A new account logged in without "Remember me" no longer lands on the login screen a second time.
- A setting changed right while pasting or resetting a profile can no longer undo the paste or reset.
- Smaller things: "HUD layouts (n)" only counts presets you made or changed; a quick double-click on share / reset opens one panel; the save note can't get stuck; an imported profile always has a name.

## 0.1.235
- Security: profile codes from other people are checked before they go into a profile: only real settings, of the right kind, and plain data. HUD positions are only ever used as numbers, so a crafted HUD or profile code can't add its own styling to the game page. A new account window's saved login is only handed to the game's own page.

## 0.1.234
- Tanki Tweaks menu: the four tiles are always the same width again (a long summary under Battle HUD squeezed Lobby HUD).

## 0.1.233
- Profiles: a reset button (the round arrow) puts the parts you tick back to the defaults. The game's battle, controls and sound settings are ticked to begin with; HUD layouts, Tanki Tweaks switches, keys and battle presets only if you tick them. Graphics are never reset (they belong to your PC). It asks once more before resetting.
- Profiles: a profile at the game's default settings (after a reset, a new account, or a code carrying defaults) now really gets them, instead of keeping whatever the window had before.

## 0.1.232
- Profile sharing: "All on" and "All off" buttons for the parts to share.

## 0.1.231
- Profiles: the save note is calm now when you change things quickly: "Saving…" while you click, then "Saved to <profile>" once, after your last change. Game settings are saved right after you change them.
- Profiles: sharing lets you pick what goes into the code: HUD layouts (all of them), Tanki Tweaks switches, Tanki Tweaks keys, battle presets, and the game's battle, controls and sound settings. Pasting or importing a code only changes the parts it carries; the rest of the profile stays as it is.

## 0.1.230
- Account switcher: each account shows when you last used it ("Used 2 h ago"; hover for the exact time). Switching to an account, opening it in a new window and closing or leaving it all count.
- Profiles: while you change settings (the game's settings, the Tanki Tweaks menu or the layout editor), a small "Saved to <profile>" note confirms the change went into the selected profile; on the GAME tab its "In use" tag flashes "Saved" too. Game settings now reach the profile within a second instead of three.

## 0.1.229
- Fixed: a window that starts with another account (an account opened in a new window, or a switch in the account switcher) now loads that account's game settings again (controls, sound, graphics); since 0.1.228 it kept the ones already in the window.

## 0.1.228
- Profiles now hold the sound settings too (the game stores them under another name, they were missing). Share codes carry battle, sound and controls only: no graphics (they belong to your PC), so pasting or importing a code keeps your own graphics.

## 0.1.227
- A new account (its own window, a switch, a new login) now starts with the default settings instead of a copy of the window it came from; only your graphics settings are taken over (they belong to the PC). To bring your setup along, use a profile code.
- Profiles: a code can now be pasted INTO a profile (the new paste button next to copy; it asks first): it gets the code's settings and keeps its name. "Import code" still adds it as a new profile.

## 0.1.226
- Top bar clock: the date in the US form, "Nov. 23".

## 0.1.225
- Fixes from a code check: a menu or Spotify panel key changed on its own in Controls is now really saved (it came back after a restart). An account window switched to another account inside it now loads that account's settings. Match history: a battle is always kept under the right account (it could show in both account windows), and the bin only deletes once your account is known (it could delete the other window's battles). A profile's share code has your newest game settings. "Invite friends" in a battle no longer asks for the battle list on the results screen.

## 0.1.224
- Top bar clock: a square as wide as the other cells of the bar.

## 0.1.223
- Top bar clock: all three lines a bit bigger, the date lighter than the day so they read apart.

## 0.1.222
- Top bar clock in three lines: the time, the date ("23. Nov") and the day written out ("Monday").

## 0.1.221
- Top bar clock: the time a bit bigger, the date shorter and easier to read ("Mon, 23 Nov"), a little more room on the sides.

## 0.1.220
- Top bar: the time and date, between the crystals and the fullscreen button (in your system's format). Switch: F8 › Lobby HUD › Main menu.

## 0.1.219
- F8 menu: "Copy buttons in chat log" moved to Battle HUD › Chat (next to the chat log button); the other tile is just "Music" now.

## 0.1.218
- HUD editor: "Done" takes you back to the Battle HUD page of the F8 menu instead of closing everything.

## 0.1.217
- Tab: the battle's option icons in their blue-grey again (white only under the mouse).

## 0.1.215 – 0.1.216
- (Tries at the Tab title on hover; what stayed is in 0.1.214 and 0.1.217.)

## 0.1.214
- Tab: the title shows the battle's mode and type together, e.g. "Scope CTF (PRO battles)". (With the mouse on that line the game still shows its own second title; keeping the full one there didn't work out.)

## 0.1.213
- Battle presets: ↑ / ↓ move through the list (also while typing in its search), Enter creates the marked one.
- Battle timer in Tab: now right of the battle's option icons (they move left to make room) and lined up with them.

## 0.1.212
- Battle presets key back to Alt+C (Shift+click joins a battle in the list). A saved Shift+C is switched over.
- Score box blinking disappears at once when you leave a battle.
- Battle timer in Tab: now really placed left of the battle's option icons.

## 0.1.211
- Spotify keys are now Alt+F10 / F11 / F12 (Shift set off your alteration in battle). If you still had the old Shift keys they are switched over; keys you chose yourself stay.
- Flag return timer: only in CTF (rugby's dropped ball started it), and it goes away at once when you leave the battle.
- Battle timer in Tab: placed left of the battle's option icons instead of over them.

## 0.1.210
- Flag message icons really fade with their message now (the game rewrote the message just before fading and the icon got lost). "Captured" shows the flag at your own team's base, so it no longer looks like "taken".

## 0.1.209
- Flag message icons now fade out together with their message.

## 0.1.208
- Flag messages get the battle log's flag icon in front: flag carried (taken), flag dropped, flag at its base (returned, captured), in the colour of the flag concerned.

## 0.1.207
- End screen, nicer: your stats are now the results panel's footer (one piece with it) in one row: stats with small icons on the left, "Supplies used" on the right. Zeros are dimmed. The score on top is bigger and in team colours (ALFA red, BRAVO blue), your team's number bright.

## 0.1.206
- End screen supplies: the game's own supply icons (as in the garage's supplies bar) instead of the names; nuclear energy shows too when used.

## 0.1.205
- End screen supplies: drones that use several supplies at once (several of one kind, or several kinds together) are now counted in full.

## 0.1.204
- End screen supplies: they are now counted from the battle's own supply buttons (the count the client read before was never filled by the game).

## 0.1.203
- End screen: "Health restored" only shows once you actually got health back. New: as soon as you used a supply in the round, a row with all five (repair kit, double armor, double damage, speed boost, mine; gold box and grenade when used) and how many of each you used, with their garage pictures. The match history notes them too.

## 0.1.202
- Battle presets open with Shift+C now (was Alt+C); the label on the PRESETS button shows the key. It can be changed in the game's Settings › Controls, Tanki Tweaks ("Battle presets", greyed out while battle presets are off in F8).

## 0.1.201
- Garage: hovering the paint box no longer lights up the whole Hulls card; the box still flies in with the card.

## 0.1.200
- Fixes from a code check: the Spotify panel key no longer comes back as F9 after you cleared it or gave F9 to another client key. Picking the same augment twice quickly in the search can no longer count as a double-click (which equips). The first section on the Lobby HUD / Players / Music pages sits flush at the top like on Battle HUD. Small clean-ups.

## 0.1.199
- Garage: the paint box in the Hulls card now flies in together with the card when you come back to the garage (it used to appear on the right and jump into place).

## 0.1.198
- Augment search: picking a suggestion (Enter or click) now really selects that augment, as a click on it would (not equipped).

## 0.1.197
- The client's keys read "Shift+F10", "Ctrl+F" (in Controls and the F8 menu). Key combinations with Ctrl / Alt / Shift can be set on all of them.

## 0.1.196
- Game Settings > Controls, Tanki Tweaks: new rows for the search field key (Ctrl+F) above the Spotify panel, and Previous song / Play / pause / Next song (Shift+F10 / F11 / F12) below it. All can be changed like the game's own keys; the Spotify ones are greyed out while Spotify (or its keys) is switched off in F8.

## 0.1.195
- Spotify keys: Shift+F10 previous song, Shift+F11 play / pause, Shift+F12 next (through the Spotify panel's login; needs Premium). A small note at the top shows the song. Switch: F8 > Music & chat.
- Your keyboard's own media keys (play / pause, next ...) now reach Spotify while the client is in front; the client's browser engine used to take them.

## 0.1.194
- F8 menu stays inside the window: a taller page (or an unfolded section) moves it up as far as needed, and it goes back to your spot when there is room again. It can also use nearly the whole window height before it scrolls.

## 0.1.193
- F8 menu: even spacing above and below the home page tiles, and around the status line.

## 0.1.192
- F8 menu: the status line at the bottom is back: "All patches active (n/n)" with a green dot, or in yellow what a game update broke.

## 0.1.191
- F8 menu: the home page has its bottom spacing back (it went with the patch status line).

## 0.1.190
- F8 home page down to four tiles: Battle HUD (now with an "In battle" section on top: end screen, pause-menu battle list, battle timer), Lobby HUD (main menu, battle list, garage), Players & accounts, Music & chat. Each page has foldable sections.

## 0.1.189
- F8 menu reworked: the home page is a grid of areas (Battle HUD, In battle, Main menu, Battle list, Garage, Players, Accounts, Music & chat), each with a short page of its own and a summary on its tile ("2 of 3 on"). The long Extras list is gone.
- The "Game patches active" line is gone; a yellow warning shows only when a game update broke something (on the home page and on the page of the affected feature, whose tile turns yellow too).
- The battle timer switch moved from Battle HUD to In battle.

## 0.1.188
- Ctrl+F jumps into the search field of the screen you're on: battle link field (main menu, battle list), garage search (turrets, hulls, protection, paints), augment / skin / shot colour search, battle presets search.

## 0.1.187
- Augments, skins, shot colours: the locked "?" cards are gone; one card at the end of the list says how many are still to unlock.

## 0.1.186
- Augment search: picking a suggestion now writes its full name into the field, so the grid shows just that card (selected). The suggestions no longer repeat the rarity (the picture shows it).

## 0.1.185
- Augment search: suggestions under the field with picture, rarity and state (equipped, price in rubies or crystals, owned). Arrow keys move through them, Enter or a click picks one: it scrolls into view and is selected.

## 0.1.184
- Garage: a search field for a turret's or hull's AUGMENTS, SKINS and SHOT COLOR, left of the Q in their tab row. Type to filter the cards as you go (locked ones are hidden while searching), Enter picks the first match, Esc empties the field.

## 0.1.183
- Profiles now really keep the controls apart (camera sensitivity, keys, inversion ...): the game stores those per player under its own name, which the profiles had missed. Share codes and new accounts' first profiles take them along too.

## 0.1.182
- Profile manager, at the top of the game's Settings > GAME: each account can have several profiles. The selected one takes every change you make (controls, mouse, graphics, sound, HUD and all client settings), no save button needed. Click another profile to switch (the game starts again with it; not during a battle). "+ New profile" copies the one in use, double-click a name to rename it, the bin deletes it (click twice).
- Share codes for profiles: the copy button puts a profile's code into the clipboard; "Import code" adds a profile from a code someone sent you.

## 0.1.181
- Account profiles: every account now keeps its own settings, both the client's (HUD layout and presets, F8 switches, keys) and the game's (graphics, controls, mouse, sound). Change something on one account and it stays with that account. An account's first profile is a copy of the window it was opened from; your current settings become your main account's profile.
- Switching accounts in the main window loads that account's settings.

## 0.1.180
- Players' profiles (the menu's Profile, your name top left) open in a window of the client instead of your browser, always in front. Esc closes it. Links to other sites still go to the browser. Switch: F8 > Extras > Lobby, "Profiles in a client window".

## 0.1.179
- Tab: "Report the gameplay" is gone from your own name's menu (it was the game's vote item, which never checked whether it's you). Other players keep it.

## 0.1.178
- In a battle: your name top left lights up on hover and opens your profile on click (the game's invisible Tab layer used to catch the mouse there).

## 0.1.177
- Tab: the menu on your own name no longer offers "Report the gameplay"; only Copy name and Profile.
- Tab and end screen: your own name lights up yellow with the hand pointer on hover, like the others.
- Your name top left (lobby top bar and in a battle) lights up on hover; a click opens your profile.

## 0.1.176
- Tab: your own name can be clicked like everyone else's; its menu has Copy name and Profile (also in the end screen's table).
- Tab and battle chat: "Go to battle" is no longer offered for players who are in your battle.
- Top bar: click your name (top left) to open your profile.
- F8 > Extras > Lobby: "Your own name clickable" switches these off.

## 0.1.175
- Account windows: a new window now takes over the game settings of the window it was opened from (graphics, controls, sound...). Before, it started with the game's defaults and the game's own speed test turned the graphics down (both windows share the graphics card).
- Main menu: MATCH HISTORY no longer copies the game's yellow "new" dot from SETTINGS, which also made it show the settings icon and a broken picture.

## 0.1.174
- Account switcher: three actions per account: switch to it (click it), open it in a new window (the window button: its own window, logged in, side by side with this one) and remove it from the list. Your current account has neither. An account that's already open in another window brings that window to the front instead of opening twice.
- Account switcher: each account shows its rank picture instead of its first letter (Legends with the Legend picture; hover for the Legend level). The match history shows Legend players' rank pictures too.
- Account switcher in a battle: the menu opens now; you can open accounts in a new window and remove them. Switching (and adding an account) waits until the battle is over.
- End screen: the players' rows are centred in the panel; with many players a slim scroll bar runs right next to the panel (drag it or use the mouse wheel). A battle with a name of its own shows that name on top, with the map, mode and type under it.
- Match history: your own name in the scoreboard in a muted yellow.
- Two account windows: each window's match history shows only its own account's battles (a battle played with both accounts was in there twice). Settings changed in one window reach the other right away (an older copy there could undo them). The patch status in F8 is per window.
- Match history: a red bin in its header deletes battles, after a short "are you sure": all of them, or with a category chosen only that category's.
- End screen: Continue glows softly in its green while it can be pressed.
- Battle timer in Tab: a clock icon in front of the time.
- Windows minimized or behind another window keep running normally (the browser slowed them down a lot): with two accounts side by side, the one in the background no longer gets a white end screen. Note: the game then no longer takes a minimized window as away (no AFK pause): your tank just stands in the battle.

## 0.1.173
- See-through end screen: when a battle ends, the results table sits on a dark glass panel and the battlefield keeps going around it (the game used to stop drawing it). The battle chat stays too, in your own chat layout: Enter opens it, messages and the chat log work as in the battle. In the countdown's last second the game's own results screen comes back (F8 > Extras, In battle).
- End screen: your player info (rank, name, XP) and FPS & ping stay, as set up in your custom HUD; the radar, scoreboard, supplies and other HUD parts go. The VICTORY header at the top is replaced by a strip above the players: the map with its mode and the battle's type (Railgun Master, Matchmaking ...) on the left, the result with the score in the middle, the battle's duration on the right.
- Your battle stats under that table: damage dealt (with hits and crits, exactly as the server reports your hits), damage taken, health restored (healing turrets, repair kits) and distance driven. They are saved in the match history too (open a battle there).

## 0.1.172
- Battle timer: in the Tab statistics, right on the line with the battle's name: how long you've been in the battle. It starts the moment you join, stands still when the round ends and starts again from 0:00 with the next round. On / off in F8 > Battle.

## 0.1.171
- Main menu: opening the match history (or the battle presets) no longer fades the PLAY block, Quick access and the link field more than the rest of the menu.
- Match history: the category menu and the win rate box float above the window (a small window cut them off), and the chip no longer blinks when you close its box.
- Match history: the window shrinks with the game window, like the game's own interface (full size from about 1600 x 900, down to under half). Only a very narrow window still puts each battle on two lines.
- Quick access: the favourite list fades and slides in and out quickly.
- Pause menu > Invite friends (in a battle): your friends' battles show there too, like in the friends list (the battle type instead of PRO, map, mode and score; a click opens that battle in the battle list). They show right away: the client asks for the battle list as soon as the pause menu opens, and meanwhile shows the last known lines (up to 3 minutes old).
- Battle list: going through the list with the arrow keys no longer shifts it sideways, so the selected row's green frame stays whole.

## 0.1.170
- Security: saved account logins and the Spotify login are only ever stored encrypted (never as plain text), and only the game's own page can ask for them, or for your clipboard, settings and match history.
- Security: the client only runs on the game's own pages (not on a login provider's page or in pop-ups). Links the game opens (forum, payment, download) open in your normal browser.

## 0.1.169
- Garage search: turrets and hulls are searched together, in either tab. A tag shows which one it is, the open tab's come first, and picking the other kind switches the tab for you.
- Garage search, paints: no level any more (paints can't be upgraded); instead the paint's rarity diamond in the game's colours, and the star if it's one of your favourites. A picked paint (or protection module) is scrolled to the middle of the carousel, like turrets and hulls.

## 0.1.168
- Battle list: the "Alt + C" label of the PRESETS button is a bit smaller and no longer touches the icon (the icon moves down if needed). The icon no longer grows under the mouse: only the highlight.
- Battle list from the pause menu: back in the battle, the PRESETS button disappears right away (it stayed for a moment).
- Account switcher: "Leave the battle to switch accounts" shows right under the account button instead of in the middle of the screen.

## 0.1.167
- Main menu: the PLAY block's tiles no longer flicker when they grow under the mouse; the green frame of a hovered tile is 1px thicker.

## 0.1.166
- Match history: each player's rank picture in front of the name in the scoreboard (the game's own pictures).

## 0.1.165
- Match history: the teams in the old Tanki colours, ALFA red and BRAVO blue (scoreboard panels and the team names at the score).

## 0.1.164
- Main menu: a tile of the PLAY block keeps its thin light border after it was hovered (it turned dark and thick).

## 0.1.163
- Main menu: a hovered tile of the PLAY block grows over the Quick access row (it went under it), with its outer corner round (the bottom tiles too).

## 0.1.162
- Start screen: "press any button to start" is skipped at most 3 times in a row; with the servers down it then waits for a key instead of trying forever. The 3 tries are back once you reach the main menu.

## 0.1.161
- Main menu: the PLAY block a little bigger, "Quick access" right under it (one panel). When the game lays a see-through layer over the menu (e.g. "servers restart"), the block, Quick access and the link field dim along with it instead of vanishing; under a real window they still hide.

## 0.1.160
- Battle list: names come back after quick mouse sweeps (the game sometimes misses the mouse leaving a row and keeps showing its option icons, the official client too; the client now clears that).

## 0.1.159
- Battle list: a hovered battle shows the game's option icons in its name cell again (it was empty), and names no longer stay hidden after moving the mouse quickly over the list. (The client took those icons for the fund it moves to its own column.)

## 0.1.158
- Main menu: the news banner (bottom right) has round corners at the bottom too.

## 0.1.157
- Main menu: a tile of the PLAY block keeps only its outer corner round under the mouse.

## 0.1.156
- Main menu: "Quick access" and the battle link field are back (the hangar's 3D view counted as lying over the menu). The PRESETS button stays hidden in a battle unless its battle list is open.

## 0.1.155
- Main menu: "Quick access" and the battle link field show again (0.1.154 took the hidden battle view for something lying over the menu).

## 0.1.154
- Main menu: the PLAY block, "Quick access" and the link field in the game's own fonts and one look; the favourite is a clean field with a chevron to choose another.
- Account switcher: locked while a battle runs (also from the battle list in the pause menu): greyed out, a click says so. The double line next to the fullscreen button is gone.
- Battle presets: the PRESETS button no longer shows in a battle after going back from the battle list.

## 0.1.153
- Main menu: the PLAY block is exactly as big as PLAY was, its four tiles touch (one thin line between them, round outer corners). A second click on ▾ in "Quick access" closes the list.

## 0.1.152
- Main menu: PLAY is replaced by one block in four: Quick battle, Pro battles, Modes, the event. Under the mouse a tile grows outwards from the block's centre (it never covers the others). Under the block: "Quick access" with the favourite's dropdown, then the battle link field.

## 0.1.151
- Battle presets, editing: the options in a sensible order, column by column: rules (private, clan war, autobalance, friendly fire), boxes, equipment, then supplies with what needs them right below.
- Favourite in PLAY: the matchmaking modes in normal case ("Team deathmatch" instead of "TEAM DEATHMATCH").

## 0.1.150
- Battle presets, editing: the switches keep their places. Every option that is possible at all for the preset is listed; one that isn't available with the current choice (e.g. grenades without supplies) is greyed out instead of hidden.

## 0.1.149
- Battle presets, editing: the options come and go while you switch, exactly as in battle creation (e.g. drones, grenades, nuclear only with supplies on), clan-only options for clan members. Players are per team in team modes (cards show "4v4"), checked against the map's maximum. New "+" next to Save: saves the changes as a new preset (asks for its name).

## 0.1.148
- Battle presets: ✎ (next to ✕) edits a preset right in the list: name, players, time, score (empty = ∞) and all its options as switches (the game's names, only those allowed for its type and mode). Map, mode and type: change them in battle creation and save under the same name.

## 0.1.147
- Battle presets: each preset is a row with a small map picture on the left and the details to its right (name, mode, private lock, type and map, players / time / score).

## 0.1.146
- Battle presets: the presets are a list, one under the other.

## 0.1.145
- Battle presets: a panel in the middle of the screen with a search field (name, map, mode, type) and cards: the map's picture, name, mode badge, type and map, and the limits as icons (players, time, score); a lock for private battles. Enter creates the first one found, Esc clears the search / closes. Messages appear further down.

## 0.1.144
- Battle presets: a nicer PRESETS button (its icon grows a little under the mouse), the "Alt + C" label in the look of the game's key labels, and messages at the top like the battle messages: "Saved preset: ..." and, with a green check, "Created battle with preset: ...".

## 0.1.143
- Battle presets: the PRESETS button is as tall as the create button, and its key label "Alt + C" looks like the game's own "C" (white box, same spot).

## 0.1.142
- Battle presets: the PRESETS button reacts to clicks (the battle list lay over it), and Alt+C opens it (shown on the button like the game's own key labels).

## 0.1.141
- New: battle presets. In battle creation, "Save preset" (next to All on / All off) keeps the whole setup: format, mode, map, name, players, time, score, ranks and options. In the battle list, the new PRESETS button above the create button (+) lists them; a click creates that battle right away. ✕ deletes one (click twice). Switch: F8, Extras, Lobby.

## 0.1.140
- Battle creation: only the words "reset all" reset the options (the whole row did), and only they light up under the mouse.

## 0.1.139
- Battle creation: "All on" / "All off" fixed: on one line at the left of "reset all", clickable, no more blinking, and "reset all" no longer lights up the whole row.

## 0.1.138
- Battle creation: "All on" and "All off" next to "reset all" switch all options at once ("All on" leaves Private as it is). The game's own rules still apply (no supplies also means no drones, grenades, nuclear).

## 0.1.137
- Battle creation: the option switches on the right (private, bonus boxes, supplies ...) toggle right where they are; clicking one no longer opens the "Custom options" view. Switch: F8, Extras, Lobby.

## 0.1.136
- Fix: after opening the battle list from the pause menu and going back to the battle, Tab opened the lobby chat instead of the statistics. The lobby chat now lets go of the Tab key for as long as a battle is running (it takes it back in the lobby).

## 0.1.135
- Tab in battle (lobby chat): the fix from 0.1.132 made watertight. The client never asks for the battle list while a battle is starting or loading: not for 15 s after the list was dropped (that happens when a battle starts), and only while a lobby screen is really visible (not under the loading screen).

## 0.1.134
- Clean-up: the temporary test logging (garage, match history, battle list, accounts) is gone; nothing changes for you.

## 0.1.133
- Account switcher fix: switching could save the account you came from with the new account's login (a split-second race), so switching later led back to the same account. That can't happen any more, and an account broken that way is marked "Needs a new login": add it once more with "+ Add account".

## 0.1.132
- Fix (probably): Tab in a battle no longer opens the lobby chat. The client asked for the battle list while a battle was still loading, which woke up the game's lobby layer inside the battle; it now only asks while a lobby screen (main menu, battle list, garage, friends) is showing.

## 0.1.131
- Controls settings, Tanki Tweaks group: a proper info icon (circle with an i) and the icons of both rows stand in one column.

## 0.1.130
- Controls settings, Tanki Tweaks group: the explanation moved into a small "i" icon next to the name (hover it); the key boxes have no tooltip any more. A greyed-out Spotify key no longer highlights under the mouse.

## 0.1.129
- Controls settings: new group "Tanki Tweaks" with the menu key (F8) and the Spotify panel key (F9), both changeable (the ↻ icon goes back to the default). The Spotify row is greyed out while the panel is switched off (F8, Extras, Music); switching it off also closes the panel.
- Account switcher: the button shows up right away with the top bar.

## 0.1.128
- New: account switcher. A button with a person icon in the top bar (between fullscreen and log out) opens your accounts: click one to switch (the game starts again logged in as it), ✕ removes one (click twice), "Add account" opens the game's login screen (log in with "Remember me"; 2FA as always). The account you play on is saved by itself. No passwords are stored: only the game's own "remember me" login, encrypted. Do not use the game's Log out for accounts you want to keep. Switch: F8, Extras, Lobby.

## 0.1.127
- Spotify panel in battle with mouse controls: F9 frees the mouse so you can use the panel; F9 again (or ✕) closes it and gives the mouse back to the game. Clicking outside the panel goes back to the game and closes the panel.
- Spotify panel: the stray green note is really gone (a game style moved it into the middle).

## 0.1.126
- Spotify panel: opens at the bottom in the middle (until you drag it elsewhere), slides in and out smoothly; the stray green note is gone (it is the small icon in the top bar again); the cover shows after closing and reopening the panel too.

## 0.1.125
- New: Spotify panel. F9 opens a small panel (in the menus and in battle) with the song playing on your Spotify: cover, title, artist, time played / left (click the bar to jump), previous, play / pause, next, shuffle, repeat (off / playlist / song) and a volume slider (the speaker mutes). Log in once with "Log in with Spotify" (Spotify Premium). Drag it by its top bar. Switch: F8, Extras, Music.

## 0.1.124
- Match history: choose a category at the top ("All battles", Matchmaking, Pro battles, Railgun Master ...: the types you played, with the number of battles). The list, the battle count and the win rate follow the choice. A click on the win rate shows won / lost / draws / left.

## 0.1.123
- Match history: only one scoreboard is open at a time (opening one closes the other); an empty team shows "–".

## 0.1.122
- Match history: new look. Each battle has a coloured result strip, the score as the game shows it (ALFA left, BRAVO right, your team white), and labelled boxes for your score, K/D, place, crystals and time. The scoreboard shows ALFA and BRAVO side by side with "YOUR TEAM" on yours. The header shows won / lost / draws / left and your win rate.
- Match history: the battle type (e.g. Railgun Master) is shown; the map name has no stray space.

## 0.1.121
- Main menu: the four quick buttons (Quick battle, Pro battles, Modes, event) are squares right of PLAY now (2 x 2, as tall as PLAY); the battle link field is right under PLAY, so the menu entries stay higher up.

## 0.1.120
- Main menu: the "Match history" icon is as big as the other icons.

## 0.1.119
- Main menu: the "Match history" icon shows (0.1.118 showed none).

## 0.1.118
- Main menu: "Match history" has its own icon (a clock with an arrow) instead of the Settings cog.

## 0.1.117
- Main menu: "Match history" is an entry of the main menu now, after Settings, in the same style (no button above the news any more).
- Main menu: the battle link field is solid (the hangar no longer shows through).

## 0.1.116
- Main menu: the battle link field is under the quick buttons now (below PLAY).
- Main menu: new "Match history" button above the news. Every battle you play is recorded: map and mode, battle type, result (win / loss / draw, in DM your place), score, your score, K/D, place in your team, crystals and how long you played. A click on a battle shows the full scoreboard. Battles you left are kept with a grey LEFT and the score from when you left ("Show left battles" switches them off). Only battles from now on, the last 300. Switch: F8, Extras, Lobby, "Match history".

## 0.1.115
- Friends list: the battle type ("Railgun Master", "PRO battles") is in the same font as the map line under it.

## 0.1.114
- Friends list: map and mode in normal weight (like the type above), only the score stays bold.

## 0.1.113
- Friends list: the battle type ("Railgun Master", "PRO battles") is as big as the map line under it.
- Friends list: after starting, the client asks for the battle list every 1.5 s until the lobby answers (the lines show up a few seconds sooner).

## 0.1.112
- Friends list: the battle lines should show up sooner after starting (the client asks for the battle list again after 2 s instead of 15 s if the first ask goes unanswered).

## 0.1.111
- Friends list: modes as players say them: DM, TDM, CTF, CP, ASL, RGB, SGE, JGR, TJR.

## 0.1.110
- Friends list: the battle line shows the mode after the map, e.g. "Sandbox CTF – 2:3" (DM, TDM, CTF, CP, AS, RGB, JGR, SGE ...).

## 0.1.109
- Garage, main screen: the paint box grows a little under the mouse (smoothly in and out).

## 0.1.108
- Garage, main screen: the paint box gets the same yellow frame under the mouse as the game's cards (was green).

## 0.1.107
- Garage, main screen: the paint box in the Hulls card is filled by the paint and framed like the device icons; it glows green under the mouse.

## 0.1.106
- Garage, main screen: instead of the Paints card, your paint is a small box in the top right of the Hulls card (like the favourite in PLAY); a click opens the paints with yours selected.

## 0.1.105
- Garage, main screen: the Paints card is the size of the Drones / Grenades cards now, with the paint centered in it.

## 0.1.104
- Garage search: the suggestions show your level like the item cards: "MK1-0" for turrets and hulls, "LVL-16" for protection, a green "MAX" when fully upgraded. With several modifications of a turret or hull, the highest one you own is suggested.

## 0.1.103
- Garage search, Protection: finds modules by what they protect against ("freeze" finds Badger), and the suggestions show it, e.g. "Badger (Freeze)".

## 0.1.102
- Garage, Protection: the protection slots and "Unequip all" move up with the items, so they no longer lie over them.

## 0.1.101
- Garage search: choosing a turret or hull selects it again (the game's cards react to a press and release, not a click).

## 0.1.100
- Garage search: the suggestions show the items' pictures; a turret or hull chosen in the search is marked in the carousel like a click on it.

## 0.1.99
- Garage search: a result opens in its own tab as a preview (it always went to Protection). The items row is clickable again (the tank preview's area lay over it) and no longer slides in when switching tabs.

## 0.1.98
- Garage search finds items (it read the game's item groups one level too high). Switching tabs no longer makes the items jump (they're moved up from the start), and the search field stays with them.

## 0.1.97
- Garage: the tab bar is only at the bottom now (the top one is hidden), between the items and the info line; the items move up for it. The search field finds its place after switching tabs too. (Search: still finding where the game keeps its items.)

## 0.1.96
- Garage, main screen: a Paints card under the GS box (looks like the Turrets card, shows your paint); a click opens the paints with yours selected.
- Garage, item views: the tab bar (Q, Turrets ... Paints, E) also right under the items, where the mouse is.
- Garage, Turrets / Hulls / Protection / Paints: a search field above the items (right) with a scrollable list of suggestions; paints of any rarity, protection by name or type; turrets and hulls you don't have say so. Arrow keys and Enter work in it. Switch: F8, Extras, Lobby, "Garage tools".

## 0.1.95
- Groundwork for the garage (Paints card, bottom tab bar, search): the client reads the garage's items (no visible change yet).

## 0.1.94
- Favourite in PLAY: matchmaking modes too (Team deathmatch, Control points, Capture the flag, Siege, Juggernaut, Rugby, Assault), besides the battle list tabs. The picker is titled "Choose your favourite mode for quick access" and has the two groups. A mode opens as if chosen on the game's Modes page.

## 0.1.93
- Main menu: a favourite in the PLAY tile (bottom right): "★ Railgun Master ▾". A click opens the battle list on that tab; ▾ or a right click picks it (Pro battles, Railgun Master, Sport, Parkour, Hyper, named as the battle list names them once you've opened it).
- Friends list: friends' battles show up faster (the battle list is fetched as soon as you're in the lobby, and the client looks several times a second while it's coming).

## 0.1.92
- Main menu: the icons at the bottom left are clickable everywhere (the menu list is a tall box reaching over them, moved down for the quick buttons: now only its entries take the mouse; the client info line at the bottom lets clicks through too).

## 0.1.91
- Main menu: the four icons at the bottom left are clickable everywhere again (the menu list, moved down for the quick buttons, reached over them with its empty box).

## 0.1.90
- Fixed: since the quick buttons under PLAY, PLAY seemed to do nothing, the friends' menu didn't open, Pro battles closed right after opening and the icons at the bottom left were hard to click. The client hid the game's pop-up layer for good and closed a window that wasn't its own; now the Play window is only hidden for the moment the client clicks a tile, and the client never closes anything.
- The quick buttons take their names and pictures from the Play window whenever you open it (kept for the next start); until then they show "Quick battle", "Pro battles", "Modes".

## 0.1.89
- Main menu quick buttons: mini versions of the Play window tiles, with their pictures, a dark fade and the name at the bottom left; on hover the picture lightens and zooms slightly and the border turns green (no glow). A little taller.

## 0.1.88
- Main menu: a row of quick buttons under PLAY with the Play window's choices (Quick battle, Pro battles, Modes and the current event, named as the game names them). One click goes straight there; the game does exactly what its own tile does (rank, group and event checks included). A locked choice is dimmed. The menu list below moves down a little to make room. Switch: F8, Extras, Lobby.

## 0.1.87
- Main menu: the battle link field says what it's for: "Got a battle link? Paste it here to join".

## 0.1.86
- Main menu: a "Paste battle link" field right above the announcements banner (bottom right), as wide as the banner, in the menu's dark panel look. Same as in the battle list: Enter or the magnifier opens the battle, right click has "Paste and go". Hidden while something covers the banner.

## 0.1.85
- Battle link field: the message for an id that can't be opened is just "Battle not found" (ended battles get the game's own "Battle has ended").

## 0.1.84
- Battle link field: right click "Paste" / "Paste and go" work (they failed reading the clipboard). An empty field doesn't search. When a link can't be opened, the field shakes briefly besides turning red.

## 0.1.83
- Battle link field: right click shows "Paste and go" (pastes the link and opens the battle) and "Paste".

## 0.1.82
- Battle link field: private battles (and others not in the list) open too, through the game's own link handling, as when the link is opened in a browser. The field sits in the middle between V and Q and moves smoothly while the window is resized (also the battle list's other client parts).

## 0.1.81
- Battle list: the battle link field shows up (the tab strip has empty parts far to the left; the room is now measured up to the Q hint).

## 0.1.80
- Battle list: the battle link field shows up (it measured the room up to the tabs wrongly and hid itself).

## 0.1.79
- Battle list: a "Battle link" field between the V and Q hints. Paste a battle link (e.g. ...#/battle=2aaaaabafedcff8b, or just the id) and press Enter or the magnifier: the battle opens in the list, on its tab, selected, ready to join. If the battle isn't there (over, private) the field says so. Typing in it doesn't trigger the game's shortcuts (V, Q, E...). Switch: F8, Extras, Lobby.

## 0.1.78
- Battle list: the fund no longer jumps to the left now and then; it ends at a fixed distance from the right edge (about 16 px).

## 0.1.77
- Battle list: between the name and the map a short line with space above and below; the fund sits further right (as far from the right edge as the row's star is from the left).

## 0.1.76
- Battle list: the name column is wider (44%), the fund column narrower. The line between the name and the map is short again, like the other column lines.

## 0.1.75
- Battle list: in a very small window, where there's no room beside the team sizes, the friend counts are left out instead of overlapping them.

## 0.1.74
- Battle list: the friend counts, the fund column's crystal and the map pin scale with the game's interface (smaller windows), instead of keeping a fixed pixel size. The same for the map & score line in the friends list.

## 0.1.73
- Battle list: a shortened map name ("Highland REMASTE…") has the same space on both sides of its cell.

## 0.1.72
- Battle list: a map name too long for its cell scrolls to its end and back while the mouse is on it (like the game's long nicknames, without the highlight). No hover text on map names and on the map / fund headers. The map pin sits as close to its arrows as the other icons.

## 0.1.71
- Battle list: the default order is map A to Z (down arrow green). Map: 1st click A to Z, 2nd Z to A, 3rd back to the default; fund: highest first, lowest first, default. The map pin is bigger and right next to its arrows, like the other icons.

## 0.1.70
- Battle list: sort by battle fund (click its header: highest first, lowest first, back to the default map sort). The map and fund header icons are the same size and as close to their arrows as the game's own.

## 0.1.69
- Battle list sorting: the list opens sorted by map, descending (Z to A). Map column: 1st click descending, 2nd ascending, 3rd back to the default. Other columns: the game's descending / ascending, and a 3rd click goes back to the default (map, descending). While the map sorts, the other columns' arrows are grey; the map's arrows are green / grey like the game's (the up arrow no longer disappears, no grey background). The list no longer jumps up a little when sorted by map. Header cells show a hand cursor.

## 0.1.68
- Battle list: the fund column fills the rest of the row and ends as far from the right edge as the name starts from the left.
- Sorting: a third click on a column header goes back to the game's default order (the game only flipped between descending and ascending). The map column's arrows turn green like the others when it sorts. The map and fund headers no longer turn grey when another column is sorted.

## 0.1.67
- Battle list: no horizontal scroll bar any more (columns: name 38%, map 13%, team size 13%, duration 10%, score 10%, fund 11%). Sorting by map keeps the game's spacing between rows. The map and fund headers sit at the same height as the others; the map pin is the size and colour of the other header icons.

## 0.1.66
- Battle list: the map column is right after the name (the order is name | map | team size | duration | score | fund). Its header has a map pin and the sort arrows: click to sort by map A to Z, again Z to A, again back to the game's order (clicking one of the game's own headers also ends it). The arrow keys follow the sorted order.
- Friend counts only in the battle list (list and tiles), no longer in the selected battle's preview on the right.

## 0.1.65
- Battle list (list view) columns: name | map | team size | duration | score | fund. The new map column shows the map in your game language (battles keep the name their creator gave them, e.g. a Russian default name); the battle fund moved from the name to its own column at the end. Name 40%, all other columns the same width (12%). Switch: F8, Extras, Lobby, "Battle list columns".

## 0.1.64
- Battle list friend counts: no glow around the pill.

## 0.1.63
- Battle list friend counts: the team sizes ("2 VS 2") stay centred whether there are friend counts on one side, both or none; more space between them; the count is a small green-bordered pill with the icon and a white number at the same height.

## 0.1.62
- Battle list: beside "4 VS 4", a green person icon with a number shows how many of your friends are in that team (left of it for the left team, right of it for the right team; nothing when there are none; in DM one count after the players). Also in the tile view and the preview on the right. Switch: F8, Extras, Friends.

## 0.1.61
- Friends list: back to the 0.1.58 layout (ONLINE and the battle type at the top right as the game places them, "Sandbox – 5:6" at the bottom right); the battle type is 1 px smaller.

## 0.1.60
- Friends list: ONLINE is back in its usual place at the top right (in a battle the game moves it up for PRO), and the battle type, map and score sit at the bottom right.

## 0.1.59
- Friends list, less crammed: ONLINE stays at the top right, and below it, in the middle of the row, one line with the battle type, map and score, e.g. "Railgun Master · Sandbox  5:6" ("PRO · …" for Pro Battles). The game's own PRO label is hidden meanwhile.

## 0.1.58
- Friends list: instead of "PRO", a friend in a battle shows the battle type: Railgun Master, Sport, Parkour or Hyper (as the battle list's tabs call them, in the game's language). Pro Battles stay "PRO", matchmaking stays "MM".

## 0.1.57
- Friends list: ONLINE and PRO are back where the game has them (top right); the map and score have their own place at the bottom right of the row, 1 px bigger.

## 0.1.56
- Friends list: the score under "PRO" is in the game's order (left team : right team, as in the battle preview), with the friend's team in white. The status box (ONLINE, PRO, map & score) sits in the middle of the row again.

## 0.1.55
- Friends list: the line under "PRO" now shows up in the lobby (it needed the game's data, which the client only found after a battle). It reads "Zone – 0:4": the map, the score of the friend's team in white and of the other team in grey (in DM: the friend's points and the best other player's).
- The friend's menu item is just "Go to battle".

## 0.1.54
- Friends list: for a friend in a PRO (or other battle-list) battle, the map and score show under "PRO", e.g. "Sandbox · 3/8", kept up to date. Click it to open the battle list on that battle. The client loads the battle list in the background while the friends screen is open (the server doesn't tell a friend's battle otherwise). Matchmaking battles aren't in the battle list, so nothing more shows for those.
- Right-click menu on a player (friends list, chat): "Go to battle · <map>" at the top when that player is in a battle of the battle list. It opens the battle list on their battle, on the right tab; during a battle it opens on top, and joining works as from the pause menu's battle list.
- F8, Extras: new "Friends" group with a switch for this.

## 0.1.53
- New name: Goku's Tanki Tweaks. Your settings and game login stay as they are.
- F8 menu: opens on an overview with two pages, "Battle HUD" (custom interface, presets, all HUD elements, Tab statistics, edit layout) and "Extras" (skip the start screen, arrow keys and battle list, chat copy buttons). The arrow in the title goes back. Coming back from the layout editor opens Battle HUD.

## 0.1.52
- The "Press any button to start" screen is skipped: after loading, the game goes straight on. Uses the game's own switch for it. Can be turned off in F8, Extras (takes effect the next time the client starts).

## 0.1.51
- Battle list: the arrow keys now work in the tile view too (the preview of the selected battle on the right confused it).

## 0.1.50
- Battle list: the arrow keys move the selection, the same as clicking a battle. Up/down in the list view; all four directions in the tile view (V switches views). Works in the lobby and in the battle list from the pause menu; not while typing in the search field or with a dialog open. Can be switched off in F8, Extras ("Arrow keys in the battle list").

## 0.1.49
- Flag return timer: background lightened to about 38% black, measured against the blue flag box.

## 0.1.48
- Flag return timer: same see-through black as the scoreboard's boxes (about 50%), without its own shadow and border.

## 0.1.47
- Battle messages: the flag sliders go from 0 to 5 s in half-second steps; 0 ("off") hides that message.
- F8 menu: unticking "Flag messages" greys out the flag sliders (and the captured message goes back to the game's 4 s). Unticking an element with fold-out options (Battle messages, Scoreboard) greys out everything inside it.

## 0.1.46
- Battle messages: a slider for the game's own "has captured the flag" message too (default 4 s, the game's).
- The flag message sliders move in half-second steps (1 to 5 s).

## 0.1.45
- F8 menu, Battle: "Battle messages" folds out (like Scoreboard) and holds the Flag messages switch plus a 1-5 second slider each for "flag taken", "flag dropped" and "flag returned" (defaults 2 / 2 / 4).

## 0.1.44
- Flag messages: "taken" and "dropped" stay for 2 seconds instead of the game's 4 (they come often and cluttered the screen); "returned" keeps 4.

## 0.1.43
- F8 menu, Extras: "Battle list in the pause menu" can be switched off (for players who only play matchmaking). Takes effect the next time the battle's pause menu is built (e.g. the next battle).

## 0.1.42
- Battle list during a battle: when joining another battle, the lobby no longer flashes the battle you're leaving (the game selects it once you're out). While the join is underway, that selection is swapped for the battle you're joining, so its preview stays up.

## 0.1.41
- Battle list during a battle: while the list loads, a small spinner turns on the pause menu's "Battle list" item (the battle message was hard to see under the darkened pause menu; it's still used when the menu isn't open).
- Joining from it no longer shows "Leaving the battle…" / "Joining the battle…"; only a failure is reported.

## 0.1.40
- Battle list during a battle: joining another battle works. The server refuses a join while you're still in a battle ("Failed to join battle"), so the client now holds the game's join back, leaves the current battle the way the pause menu's "Leave the battle" does, waits until the lobby has that battle again, then sends the join. "Leaving the battle…" / "Joining the battle…" show in the middle of the screen meanwhile; if the lobby doesn't come back within 20 seconds it says so. Joins from the normal lobby are untouched.

## 0.1.39
- Battle list during a battle: the AFK countdown beside "Back to the battle" shows just the time, white, turning red in the last 10 seconds.

## 0.1.38
- Battle list during a battle:
  - Fix: "Back to the battle" did nothing in the real game. It sent the battle's own "resume" signal, which doesn't change the screen. It now uses the game's "return to battle" (the one the garage uses), with the lobby's back action as a fallback.
  - When the list isn't loaded yet, the battle stays on screen and "Loading battles…" shows as a white battle message; the list opens once it has arrived (not if the pause ended meanwhile). If the server doesn't send it within 10 seconds, a battle message says so.
  - "Back to the battle" now sits at the bottom center and only shows once the list is up, with the pause menu's AFK countdown ("Your tank is waiting for you: 01:58") beside it.

## 0.1.37
- Battle list during a battle now loads its battles. The game drops the list when a battle starts, so opening it from the pause menu showed an empty screen. If the list isn't loaded, the client now asks the server for it with the game's own request (the one the Pro Battles screen uses, on the same lobby model the in-battle Garage button goes through).
- "Loading battles…" shows under "Back to the battle" until the list arrives; if the server doesn't send it within 10 seconds, it says so.

## 0.1.36
- Fix: clicking "Battle list" in the pause menu threw an error (the pause menu code has a variable of its own with the same name as the one the patch used to reach the battle list screen). The screens are now picked up once where that name is right.

## 0.1.35
- Battle list during a battle (first version): the pause menu (Esc) has a "Battle list" item between "Invite friends" and "Options". It opens the game's own battle list on top of the battle, without leaving it (the same way the game shows the shop or the settings during a battle). A "Back to the battle" button at the top left returns to the battle.

## 0.1.34
- Fix: the score box blink and flag timers still showed through menus opened during a battle (those menus are part of the battle page, which the check treated as "battle visible"). Now only the battle itself counts: anything with a background over the spot hides them.
- Score box blink fills the whole box, edge to edge, lined up on whole pixels like the game draws it (no more uneven dark edge).

## 0.1.33
- Fix: the score box blink and the flag timers showed through game screens opened during a battle (settings, garage, ...). They now only show where the battle is actually visible.
- Score box blink: no glow anymore, and the colour fills more of the box (only a thin dark edge stays).

## 0.1.32
- "Team score" is now called "Scoreboard" (team scores & flags at the top).
- Stronger flag blink: a soft glow around the score box, fading with the blink.
- Fix: a running flag return timer disappeared when the scoreboard was hidden and shown again (the game rebuilds its score boxes then). The countdown is now kept per team, so it survives that.
- Flag timers snap back into their own place beside the score box when you move them close to it in the editor (and are then exactly there again, following the scoreboard). Moved elsewhere, they still go along when the scoreboard is moved.

## 0.1.31
- Flag return timer (CTF): when a flag is dropped, a countdown (30 s) appears next to that team's score box, with a ring that runs down and the number blinking in the last 5 seconds. It disappears as soon as the flag is picked up or back at base. It only starts on a drop the client saw happen (joining with a flag already lying around shows nothing rather than a wrong time).
- Both timers (blue / red) are HUD elements: move and resize them in the editor (they show as a preview there). By default they sit beside their score box and go along when you move the score panel.
- Editor: elements now also snap to each other (edges and centers line up within 10 px, with a guide line), not only to the screen's center.
- F8 menu: "Team score" folds out to "Stronger flag blink" and "Flag return timer" (the separate blink row is gone). Both work with the custom battle interface on or off.

## 0.1.30
- Stronger flag blink: back to a coloured layer over the score box (the in-game part from 0.1.29 didn't show in the real game). It now stays inside the box (slightly inset, rounded like it), uses the vivid colours, keeps the fix for the box blinking white, and hides while the game isn't drawing.
- Controls settings: the game's list is grouped into Driving, Turret & shooting, Battle, Camera and Interface, with small headings (the overdrive & supplies block stays on top). The game's rows aren't moved, only laid out in that order, and they're recognised by the game's own order, so it works in every language.
- The "HUD client menu" row has one key slot instead of three (a key you set in another slot is taken over). A new key works right away.

## 0.1.29
- Stronger flag blink: the CTF score box itself changes colour now. Instead of a layer on top, the box gets one more part of the game's own kind (the rounded shape its score progress line is made of), drawn right after the box's background and before the number and flag, the size of the box and rounded like it. So it never goes over the box's edges, and it moves and resizes with the score panel.
- More vivid colours for that box (strong blue / strong red instead of the light team colours).
- Fix: the box could blink white instead of the team colour after the game had briefly stopped drawing (alt-tab, a short freeze); the number's original colour is no longer lost.
- The key that opens this menu can be changed in the game's own settings > Controls: a new row "HUD client menu" at the end (same look as the game's rows), up to three keys, with Ctrl/Alt/Shift if wanted. Click a slot and press a key; Esc cancels, Backspace or right-click clears, the reset icon brings back F8. A key the game also uses gets a red outline. A letter key still types normally in chat and text fields. Default stays F8.

## 0.1.28
- Fix: the blinking box behind the CTF score now follows the score panel when you moved or resized it (it stayed at the panel's original place at the top). It's now measured where the game really draws it, through the same placement that moves and sizes the panel.

## 0.1.27
- "Stronger flag blink" (Battle section, on by default): when a flag is carried or lying dropped, the CTF score box blinks along with the little flag. The score number goes from its team colour to white and the dark box behind it to the team colour, using the game's own blink (fast while carried, slow while dropped), so all three are always in step. The number is always lighter than the box, so it stays readable through the whole fade. Works with the custom battle interface on or off, and follows the score panel wherever you moved it.

## 0.1.26
- Tab statistics are fully modular: new F8 section "Tab statistics" with GS, Turret alteration, Hull alteration, Score and K/D; turn off any of them. The nickname column takes over the freed room, so the remaining stats stay at the right edge (no empty strip). Measured while the table is open, so it fits whatever widths the game uses. (The 0.1.25 "Alteration columns" setting is taken over.)
- "Flag messages" moved to the Battle section. It works whether the custom battle interface is on or off (the row stays active when the rest of the section is greyed out).

## 0.1.25
- New F8 section "Tab & messages":
  - "Alteration columns in Tab": untick to hide the turret and hull alteration columns in the Tab statistics table (header and rows, the other columns stay aligned).
  - "Flag messages" (CTF): battle messages like in older versions when a flag is taken ("… has taken the flag"), dropped ("… has dropped the flag") or returned ("… has returned the flag" / "The flag has been returned"). They use the game's own battle messages, so they look the same, stack under the others and fade out after 4 seconds. Name and clan tag are taken from the game the same way as for "has captured the flag". Texts are English.
- Copy buttons in the chat log a little bigger again (20px).

## 0.1.24
- Copy buttons in the chat log are quieter: a small grey icon without a box that becomes clearer when the pointer is over that message and turns into a blue button when you point at it. They're smaller and take less room (22px instead of 32px left of each message).

## 0.1.23
- F8 menu: the preset panels (share, new, rename, delete) now open over the menu instead of pushing the categories down. Clicking the same button again closes its panel (it stays highlighted while open); share and delete also close on a click elsewhere or Esc.
- The note about the game's locked "center of the screen" / "interface size" options moved into the "Custom battle interface" card (the base interface is already shown on the preset's tag).

## 0.1.22
- Share codes: the share button next to the preset copies a code (TKHUD1.…) holding the preset's name, the game interface it builds on, hidden elements, and positions and sizes. Others paste it under + → Start from: Share code (or straight into the name field) to get the same HUD as a new preset. Positions are stored relative to the screen, so codes work on other window sizes too. Codes from others are checked: only known elements and plain values are taken over, and a damaged code says so.

## 0.1.21
- F8 menu: the preset list now drops down over the menu instead of pushing everything down, and closes when you click elsewhere (or Esc). Clicks in the menu no longer replay its pop-in animation or jump the scroll position.
- Overdrive time: the game runs the charge ahead on its own and the server now and then sends the real value, which can be slightly lower. Instead of counting up by a second or two, the time now holds until it catches up. (Bigger changes, like using the overdrive, still show right away.)

## 0.1.20
- Your own presets: create (as a copy of the current one, or fresh from the game's normal or centered interface), name, rename, switch and delete them in the F8 menu. Each preset remembers which game interface it builds on, its hidden elements, positions and sizes. The two built-in presets (Normal, Centered) can be renamed and reset but not deleted. Existing settings are taken over.
- Typing in the client's text fields (preset names) never reaches the game (no driving off or opening the chat while naming a preset).
- F8 menu: every category can be folded by clicking its title (arrow on the right); the overdrive row folds out its display option (%, 1:23, 83s), which moved there from Extras. Folded/unfolded state is remembered.

## 0.1.19
- Chat: one "Show chat" switch in the F8 menu, linked to the game's own "Show Chat" setting both ways (it changes the setting exactly like the game's settings screen; the game then shows/hides chat box and chat history). Chat box / chat history no longer have separate hide switches. Shows "in battle" until the client has seen a battle HUD once.
- The game's "Battle interface size" slider is now locked too while the custom interface is on. Both locked settings are found by the label the game itself shows (any language), with English as a fallback.
- Overdrive time is now exact: the client reads the overdrive's charge and the charge rate the server sets for your turret (changes with boosts, other turrets) every frame, so 1:23 / 83s no longer stalls or jumps.
- Centered preset: the alteration buttons (weapon/hull devices), which the game leaves out of the centered interface, can be turned on (off by default). In the centered preset the menu/editor entry is called "Alteration buttons"; the nuclear supply stays with the supplies there.
- New: "Supply effect icons" (double armor, speed, ... at your HP/reload bar) can be hidden.

## 0.1.18
- Fix: the overdrive's box grew while dragging it. Moving rebuilt the HUD each time and the box briefly included the old copy; live elements (overdrive, buttons, supplies, chat history) no longer rebuild the HUD while moving, and the box only counts what was drawn in the latest frame.
- Fix: "Nuclear & alteration buttons" did nothing. The supply bar gives every button its anchor again when it lays them out, replacing the one 0.1.17 hooked. The client now hooks that step: the nuclear / weapon & hull device buttons (and grenade/flag when present) can be moved, resized and hidden in the normal interface.
- New: Supplies can be moved and resized (normal interface: the regular supplies at the bottom right; centered: the whole supply bar). Hiding supplies no longer hides the nuclear/alteration buttons too.

## 0.1.17
- Team score: now applies to every mode's score panel (TDM, CTF, ...), not just the flag ones. There are five panels in the game; all use the one "Team score" position, size and visibility.
- New element "Overdrive" (the charge circle): move, resize, hide.
- New: the overdrive can show the time left instead of the percentage: F8 › Extras › "Overdrive shows" % / 1:23 / 83s. The charge rate is learned from how fast it fills (jumps from kills etc. are left out) and the time counts down smoothly in between.
- New element "Nuclear & alteration buttons" (nuclear supply + weapon/hull device buttons, bottom left in the normal interface): move, resize, hide.
- Chat log: room left of each message for the copy buttons (they no longer hang out of the panel), and the buttons are easier to see.

## 0.1.16
- Copy buttons now sit to the left of each chat log message (inside the message only if it touches the left screen edge).

## 0.1.15
- Fix: in the editor, the chat history box sometimes stayed behind when you moved or resized the chat box. The game only draws the chat lines while there are lines to show, and the box waited for that; the editor now asks the game where the history would be, so the box always follows.
- New: "Chat log button" (the red button next to the chat input that opens the chat log) can be moved, resized and hidden on its own. It lives inside the chat box, so it still moves and scales with it.
- New: copy buttons next to every message in the chat log (also in the lobby chat). Click copies the message, Shift+click copies "name: message". F8 › Extras › "Copy buttons in chat log" turns them off; works with or without the custom interface. The buttons sit in the client's own overlay; nothing is added to the game's page.

## 0.1.14
- Fix: after a window size change the chat box could end up a little too close to the chat history (until you moved it in the editor). The position check measured the box on the side it was pinned to, so a box that had grown or shrunk since (chat open/closed) got "corrected" wrongly. It now measures at the corner the game anchors the box by, which doesn't move when the box changes size. Positions from 0.1.13 are converted automatically.

## 0.1.13
- Fix: moved elements drifted when the window size changed (dev tools docked, windowed/fullscreen, resizing). The game shrinks its whole HUD in narrow windows; offsets were kept in fixed pixels, so things slid apart (radar sinking onto the score, FPS leaving the screen). Now one rule for everything: each moved element keeps its spot relative to its pinned screen point, with the distance scaled exactly like the game scales the HUD. Canvas parts (radar, team score, battle fund, chat history) get it every frame from the game's own scale; HTML parts (chat box, FPS, buttons, ...) get it from the page's rem size and a measured correction after each window change.
- Fix: the chat history still didn't follow the chat box. The game draws those chat lines on the canvas (not HTML, which is why the dev tools couldn't find them). The client now hooks that canvas element: it moves with the chat box, keeps its bottom-left corner lined up with it at any window size, can be hidden, and has its own box in the editor (dragging it moves the chat box too).
- Positions set with 0.1.11/0.1.12 are taken over.

## 0.1.12
- Fix: the chat history didn't move with the chat box. 0.1.11 linked the wrong element (the battle messages list); the chat history is the game's own chat window that shows while you type. That one now sticks to the chat box.
- "Battle messages" is its own element again (move/resize/hide on its own), as before 0.1.11.
- Fix: the radar hopped when switching fullscreen/windowed. It now gets the same per-frame shift as the team score through its anchor, so it never jumps, also between game re-layouts. Radar positions from 0.1.11 are taken over automatically.
- F8 menu: new "Chat" section (chat box, chat history).

## 0.1.11
- Fix: moved elements shifted a little when switching between fullscreen and windowed. Each moved element now remembers the part of the screen it belongs to (left/center/right, top/middle/bottom) and keeps its distance to that edge or center when the window size changes. Applies to radar, team score, battle fund and the HTML parts (chat, buttons, FPS, ...).
- Chat history sticks to the chat box: dragging either one moves both, and resizing the chat box keeps the history lined up on its top-left corner. Only the chat box has resize handles. "Reset selected" on either resets both.
- Menu/editor names: "Chat box" and "Chat history" (was "Chat" and "Battle messages").
- Note: elements placed with older versions take the window size they are first seen at as their reference.

## 0.1.10
- Redesigned F8 menu: grouped by what you see in battle (Battle, Your tank, Other tanks, Screen) instead of how the game draws it.
- "Info buttons" groups the fullscreen, pause and statistics buttons: one checkbox for all three, unfold it (arrow) to pick single ones. Shows a dash when only some are visible.
- Visible drag grip in the menu's title bar (drag anywhere on the title, double-click it to put the menu back); close button (×) in the corner.
- New look: frosted panel, custom checkboxes and switch, sliding Normal/Centered picker, shorter labels with details in grey, "next battle" / "unavailable" as small tags, key hints for the buttons. Scrolls on small windows.

## 0.1.9
- Fix: the battle fund's editor box sat above-left of the real counter. The game shrinks/grows the fund with the UI size around the screen corner; the box now shows where it is really drawn.
- Team score and battle fund now move by exact screen pixels instead of being corrected step by step: no more lag, jumping or glitching while dragging.
- Resizing the team score keeps the opposite corner exactly in place.
- Note: positions of the score and fund from 0.1.8 are kept; a fund position set in 0.1.8 is reset (it used a different method).

## 0.1.8
- Fix: moving the team score. The panel now follows the mouse exactly and its editor box stays on it, at any UI scale (the client now reads where the game really draws it).
- Battle fund (crystal counter, bottom right) can be moved and hidden; saved per preset.
- The F8 menu can be dragged by its title; its spot is remembered. Double-click the title to put it back in the middle.
- Editor toolbar: elements that aren't on screen are summarized (hover the note for the list).

## 0.1.7
- Team score at the top (both teams and the number in the middle) can be moved, resized and hidden as one piece. Works for all team modes; position, size and visibility are saved per preset.
- Editor toolbar now sits a little lower by default, so it doesn't cover the team score.

## 0.1.6
- "Custom battle interface" switch at the top of the F8 menu. Off: the game's own interface, nothing hidden or moved. On: one of two presets applies.
- Two presets, Normal and Centered, each starting from the game's layout of that name and keeping its own hidden elements, positions and radar.
- While the custom interface is on, the preset decides the game's "Battle interface in the center of the screen" option, and that option is greyed out in the game's settings (English label). Switching presets applies immediately, also mid-battle.
- Settings from earlier versions are moved into the presets automatically.

## 0.1.5
- Editor toolbar can be dragged out of the way (grab it anywhere except the buttons); its spot is remembered. Double-click it to put it back at the top.

## 0.1.4
- New toggles: own HP & reload bar (bottom bar in the normal interface, on-tank bar in the centered one), nicknames above tanks, teammates' HP bars. They switch instantly, also mid-battle.
- These toggles can only hide: they never show anything the game itself hides (enemy HP bars stay hidden).

## 0.1.3
- Radar follows the mouse smoothly while dragging: the HUD is rebuilt up to once per frame (slower only if the game needs it).
- The F8 menu shows the client version.

## 0.1.2
- Fix: radar and supplies options showed "unavailable" after the first launch. The game's service worker served the script from its own cache, past the patches; it is now removed and blocked.
- Editor: smaller elements sit on top; screen-sized boxes (battle messages) are grabbed by their name tag; the messages box hugs the visible messages.
- `hud-log.txt` in the settings folder for troubleshooting.

## 0.1.1
- Radar and supplies changes show live in battle (uses the game's own HUD rebuild).
- F5 reloads the game.
- Editor lists elements that aren't on screen.

## 0.1.0
- First version: F8 menu with tickboxes for HUD elements, layout editor (move, corner resize, center snapping), radar position/size and hiding supplies via game-script patches.
