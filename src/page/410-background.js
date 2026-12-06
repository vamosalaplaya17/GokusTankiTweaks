/*
 * While the client is in the background (0.2.25, his wish; F8 > General > In the background): main.js lets the taskbar
 * button flash (flashAway) when told here that a battle starts (also matchmaking having found one) or an invitation
 * comes. An invitation = the server's message itself (patch inviteBattle: window.__tkInviteBattle, its time set once per
 * message). Not window.__tkInvite: the game fills that anew every second while the box is up (it flashed ten times for one
 * invitation) and for the answers to your own invitations too. main.js checks whether the window is in front, and mutes
 * it in the background itself (muteAway).
 */
const flashSeen = { battle: null, invite: null };
function flashTick() {
  if (settings.flashAway === false) { flashSeen.battle = null; flashSeen.invite = null; return; }
  const inBattle = accInBattle();
  const inv = (window.__tkInviteBattle && window.__tkInviteBattle.at) || 0;
  // (the first look after a page load: only what's there now, nothing told)
  if (flashSeen.battle === false && inBattle) ipcRenderer.send('tk:attention', 'battle starting');
  if (inv && flashSeen.invite !== null && inv !== flashSeen.invite) ipcRenderer.send('tk:attention', 'invitation');
  flashSeen.battle = inBattle;
  flashSeen.invite = inv;
}
window.setInterval(flashTick, 1000);
