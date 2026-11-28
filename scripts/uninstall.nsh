; Uninstalling (0.2.14): one tick on its own page, after the welcome page, "Also remove my settings, profiles, saved
; logins and match history" (off unless ticked). Ticked: the data folder goes (settings, profiles, saved logins, match
; history, the game's storage and caches of every account window) and the old one from before the rename (Tanki HUD
; Client). Always: the updater's download cache and Electron's own leftovers (gokus-tanki-tweaks). Only on a real
; uninstall: an update (or a setup run over an install) runs the old uninstaller with --updated, without pages; nothing
; of yours goes then. A silent uninstall (/S) shows no page either: the data stays. Electron keeps its data per Windows
; user: the current user's folders, also when installed for all users.

!ifdef BUILD_UNINSTALLER
  !include nsDialogs.nsh

  Var tkWipeBox
  Var tkWipe

  ; (the functions inside the macro: this file comes before the installer's LogicLib / isUpdated, the macro is expanded
  ; where the uninstaller's pages are set up, after them)
  !macro customUnWelcomePage
    !insertmacro MUI_UNPAGE_WELCOME
    UninstPage custom un.tkWipePage un.tkWipeLeave

  Function un.tkWipePage
    ${if} ${isUpdated}
      Abort
    ${endif}
    !insertmacro MUI_HEADER_TEXT "Your data" "Choose whether your settings stay on this PC."
    nsDialogs::Create 1018
    Pop $0
    ${if} $0 == error
      Abort
    ${endif}
    ${NSD_CreateLabel} 0u 0u 100% 24u "Goku's Tanki Tweaks keeps your settings, profiles, saved logins and match history. They stay unless you tick this, so a new install starts where you left off."
    Pop $0
    ${NSD_CreateCheckbox} 0u 34u 100% 14u "Also remove my settings, profiles, saved logins and match history"
    Pop $tkWipeBox
    ${if} $tkWipe == ${BST_CHECKED}
      ${NSD_Check} $tkWipeBox
    ${endif}
    nsDialogs::Show
  FunctionEnd

  Function un.tkWipeLeave
    ${NSD_GetState} $tkWipeBox $tkWipe
  FunctionEnd
  !macroend
!endif

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}
    ${if} $tkWipe == ${BST_CHECKED}
      RMDir /r "$APPDATA\Goku's Tanki Tweaks"
      RMDir /r "$APPDATA\Tanki HUD Client"
    ${endif}
    RMDir /r "$APPDATA\gokus-tanki-tweaks"
    RMDir /r "$LOCALAPPDATA\gokus-tanki-tweaks-updater"
    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}
  ${endif}
!macroend
