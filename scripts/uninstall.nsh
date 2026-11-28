; Uninstalling leaves nothing of the client behind (0.2.14): its data folder (settings, profiles, saved logins, match
; history, the game's storage and caches of every account window), the old one from before the rename (Tanki HUD Client)
; and the updater's download cache. Only on a real uninstall: an update (or a setup run over an install) runs the old
; uninstaller with --updated, the data stays then. Electron keeps its data per Windows user: the current user's folders,
; also when installed for all users.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    RMDir /r "$APPDATA\Goku's Tanki Tweaks"
    RMDir /r "$APPDATA\Tanki HUD Client"
    RMDir /r "$APPDATA\gokus-tanki-tweaks"
    RMDir /r "$LOCALAPPDATA\gokus-tanki-tweaks-updater"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
  ${endif}
!macroend
