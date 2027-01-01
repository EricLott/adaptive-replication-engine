Unicode true
ManifestSupportedOS all
ManifestDPIAware true
RequestExecutionLevel user
CRCCheck force
SetCompressor /FINAL /SOLID lzma
SetCompressorDictSize 8

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "Sections.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"
!include "WinVer.nsh"
!include "x64.nsh"
!include "${PAYLOAD_INCLUDE}"

!define APP "Adaptive Replication Engine"
!define APPID "AdaptiveReplicationEngine"
!define STANDARD_DIR "$LOCALAPPDATA\Programs\${APP}"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APPID}"
!define MARKER ".are-install.ini"
!define OWNERS ".are-files.ini"
!define MENU "$SMPROGRAMS\${APP}"

Name "${APP}"
Caption "${APP} Setup"
BrandingText "${APP}  ${VERSION}"
OutFile "${OUTPUT}"
InstallDir "${STANDARD_DIR}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "${APP}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1033 "FileDescription" "${APP} installer"
VIAddVersionKey /LANG=1033 "FileVersion" "${VERSION}.0"
VIAddVersionKey /LANG=1033 "LegalCopyright" "Adaptive Replication Engine contributors"
ShowInstDetails nevershow
ShowUninstDetails nevershow
XPStyle on
!ifdef APPICON
  !define MUI_ICON "${APPICON}"
  !define MUI_UNICON "${APPICON}"
!endif
!define MUI_ABORTWARNING
!define MUI_WELCOMEFINISHPAGE_BITMAP "${NSISDIR}\Contrib\Graphics\Wizard\nsis3-grey.bmp"
!define MUI_WELCOMEPAGE_TITLE "Adaptive Replication Engine"
!define MUI_WELCOMEPAGE_TEXT "Check a result from a research paper on this PC.$\r$\n$\r$\nSetup installs the desktop app and command-line tools for your Windows account. Close the app and finish any runs before updating.$\r$\n$\r$\nAt the end of setup, choose offline guidance or connect an AI provider."
!insertmacro MUI_PAGE_WELCOME
!define MUI_COMPONENTSPAGE_TEXT_TOP "Choose how to start the app. Setup will install it in $INSTDIR."
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "Ready for your first check"
!define MUI_FINISHPAGE_TEXT "The first time you open the app, try the offline tutorial. You can connect Antigravity or enter a Gemini key once. Both are optional.$\r$\n$\r$\nThe Start menu also includes a command prompt for the engine."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Adaptive.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS "--setup"
!define MUI_FINISHPAGE_RUN_TEXT "Open Adaptive Replication Engine"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "Setup will remove the app and its shortcuts. Your studies, run history and settings will stay on this PC."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH
!insertmacro MUI_LANGUAGE "English"

Var Mode
Var Stage
Var Previous
Var Relative
Var WasDesktop
Var IsUpgrade

!macro StopSetup Text
  MessageBox MB_ICONSTOP|MB_OK "${Text}" /SD IDOK
  SetErrorLevel 2
  Abort
!macroend

!macro ReadMode
  SetShellVarContext current
  StrCpy $Mode "user"
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} "$0" "/TESTMODE" $1
  ${IfNot} ${Errors}
    SetSilent silent
    StrCpy $Mode "test"
  ${EndIf}
  ClearErrors
  ; The destination and its parent may both be new on a first install.
  System::Call 'kernel32::GetFullPathNameW(w "$INSTDIR", i ${NSIS_MAX_STRLEN}, w .r1, p 0) i.r0'
  ${If} $0 == 0
  ${OrIf} $0 >= ${NSIS_MAX_STRLEN}
    !insertmacro StopSetup "Setup could not resolve the destination folder."
  ${EndIf}
  StrCpy $INSTDIR $1
  ${If} $Mode == "test"
    ${If} $INSTDIR == "${STANDARD_DIR}"
    ${OrIf} $INSTDIR == ""
      !insertmacro StopSetup "Test mode requires a separate destination."
    ${EndIf}
  ${ElseIf} $INSTDIR != "${STANDARD_DIR}"
    !insertmacro StopSetup "The application must use its standard per-user folder."
  ${EndIf}
!macroend

; Refuse a directory junction before looking at files below it.
!macro RejectLink Folder
  System::Call 'kernel32::GetFileAttributesW(w "${Folder}") i.r2'
  ${If} $2 != -1
    IntOp $2 $2 & 0x400
    ${If} $2 != 0
      !insertmacro StopSetup "Setup found a linked folder in the installation. No files in that folder will be changed."
    ${EndIf}
  ${EndIf}
!macroend

!macro VerifyOwnership
  StrCpy $Previous "$INSTDIR"
  !insertmacro RejectLink "$Previous"
  !insertmacro RejectLink "$Previous\${MARKER}"
  !insertmacro RejectLink "$Previous\${OWNERS}"
  ReadINIStr $0 "$Previous\${MARKER}" "App" "Id"
  ReadINIStr $1 "$Previous\${MARKER}" "App" "Location"
  ReadINIStr $2 "$Previous\${MARKER}" "App" "Mode"
  ${If} $0 != "${APPID}"
  ${OrIf} $1 != "$INSTDIR"
  ${OrIf} $2 != "$Mode"
    !insertmacro StopSetup "Setup could not confirm ownership of this folder. Select a clean installation or restore the original installation files."
  ${EndIf}
  ReadINIStr $WasDesktop "$Previous\${MARKER}" "App" "Desktop"
  !insertmacro CheckDirectories
!macroend

!macro CheckClosed FileName
  ${If} ${FileExists} "$INSTDIR\${FileName}"
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\${FileName}", i 0x40000000, i 0, p 0, i 3, i 128, p 0) p.r0'
    StrCmp $0 -1 inuse
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
!macroend

!macro CreateOwnedLink Id File Target Args Icon
  ${Unless} ${FileExists} "${File}"
    ClearErrors
    CreateShortCut "${File}" "${Target}" "${Args}" "${Icon}"
    ${IfNot} ${Errors}
      StrCpy $R0 "${File}"
      Call Fingerprint
      WriteINIStr "$INSTDIR\${MARKER}" "Links" "${Id}" "$R2"
    ${EndIf}
  ${EndUnless}
!macroend

!macro RemoveOwnedLink Prefix Id File
  ReadINIStr $R1 "$Previous\${MARKER}" "Links" "${Id}"
  ${If} $R1 != ""
    StrCpy $R0 "${File}"
    Call ${Prefix}Fingerprint
    ${If} $R1 == $R2
      Delete "$R0"
    ${EndIf}
  ${EndIf}
!macroend

; File names below come exclusively from the compiler-generated allowlist.
; The previous release's hash records let us keep edited examples and documents.
!macro CleanupFunctions Prefix
Function ${Prefix}CheckRunning
  !insertmacro CheckClosed "Adaptive.exe"
  !insertmacro CheckClosed "are.exe"
  Return
  inuse:
    !insertmacro StopSetup "Close Adaptive Replication Engine and finish any command-line runs before continuing."
FunctionEnd

; Input $R0 is a fixed destination. The fingerprint detects edits, not authenticity.
Function ${Prefix}Fingerprint
  StrCpy $R2 ""
  System::Call 'kernel32::GetFileAttributesW(w R0) i.r0'
  StrCmp $0 -1 done
  IntOp $0 $0 & 0x410
  StrCmp $0 0 0 done
  System::Call '*(i 20, i, i, i, i) p.r0'
  StrCmp $0 0 done
  System::Call 'msi::MsiGetFileHashW(w R0, i 0, p r0) i.r5'
  System::Call '*$0(i, i.r1, i.r2, i.r3, i.r4)'
  System::Free $0
  StrCmp $5 0 0 done
  StrCpy $R2 "$1,$2,$3,$4"
  done:
FunctionEnd

Function ${Prefix}DropManagedFile
  ReadINIStr $R1 "$Previous\${OWNERS}" "Files" "$Relative"
  ${If} $R1 != ""
    StrCpy $R0 "$Previous\$Relative"
    Call ${Prefix}Fingerprint
    ${If} $R1 == $R2
      Delete "$R0"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function ${Prefix}Cleanup
  ${If} $Mode == "user"
    !insertmacro RemoveOwnedLink "${Prefix}" App "${MENU}\${APP}.lnk"
    !insertmacro RemoveOwnedLink "${Prefix}" Console "${MENU}\Replication command prompt.lnk"
    !insertmacro RemoveOwnedLink "${Prefix}" Desktop "$DESKTOP\${APP}.lnk"
    RMDir "${MENU}"
  ${EndIf}
  !insertmacro RemovePayload "${Prefix}"
  Delete "$Previous\${MARKER}"
  Delete "$Previous\${OWNERS}"
  Delete "$Previous\Uninstall.exe"
  RMDir "$Previous"
FunctionEnd
!macroend
!insertmacro CleanupFunctions ""
!insertmacro CleanupFunctions "un."

Section "App and command-line tools" Application
  SectionIn RO
  ${If} $Mode == "user"
    !insertmacro RejectLink "${MENU}"
  ${EndIf}
  ${If} $IsUpgrade == 1
    !insertmacro VerifyOwnership
    Call CheckRunning
  ${EndIf}

  ; Prepare beside the destination. Publishing by rename keeps a failed
  ; extraction from changing an existing installation.
  System::Call 'kernel32::GetCurrentProcessId() i.r0'
  StrCpy $Stage "$INSTDIR.setup-$0"
  StrCpy $Previous "$INSTDIR.previous-$0"
  ${GetParent} "$INSTDIR" $1
  CreateDirectory "$1"
  System::Call 'kernel32::CreateDirectoryW(w "$Stage", p 0) i.r0'
  ${If} $0 == 0
    !insertmacro StopSetup "Setup could not create the temporary installation folder."
  ${EndIf}
  ClearErrors
  SetOutPath "$Stage"
  !insertmacro ExtractPayload
  SetOutPath "$Stage"
  File "/oname=${OWNERS}" "${CHECKS}"
  WriteUninstaller "$Stage\Uninstall.exe"
  FileOpen $0 "$Stage\${MARKER}" w
  FileWriteUTF16LE /BOM $0 "[App]$\r$\nId=${APPID}$\r$\nMode=$Mode$\r$\nLocation=$INSTDIR$\r$\nVersion=${VERSION}$\r$\n"
  FileClose $0
  SetOutPath "$TEMP"
  ${If} ${Errors}
    !insertmacro StopSetup "Setup could not prepare the application. Check disk space and try again."
  ${EndIf}
  ${If} $IsUpgrade == 1
    ClearErrors
    Rename "$INSTDIR" "$Previous"
    ${If} ${Errors}
      !insertmacro StopSetup "Setup could not move the earlier installation. Close the app and try again."
    ${EndIf}
  ${EndIf}
  ClearErrors
  Rename "$Stage" "$INSTDIR"
  ${If} ${Errors}
    ${If} $IsUpgrade == 1
      Rename "$Previous" "$INSTDIR"
    ${EndIf}
    !insertmacro StopSetup "Setup could not activate the new installation. Check the destination folder."
  ${EndIf}
  ${If} $IsUpgrade == 1
    Call Cleanup
    IfFileExists "$Previous\*.*" 0 +2
      MessageBox MB_OK|MB_ICONINFORMATION "Setup preserved changed or additional files in $Previous." /SD IDOK
  ${EndIf}

  ${If} $Mode == "user"
    SetOutPath "$INSTDIR"
    SetRegView 64
    WriteRegStr HKCU "${REGKEY}" "DisplayName" "${APP}"
    WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\Adaptive.exe,0"
    WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
    WriteRegStr HKCU "${REGKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
    WriteRegDWORD HKCU "${REGKEY}" "EstimatedSize" ${PAYLOAD_KB}
    WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
    WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
    CreateDirectory "${MENU}"
    !insertmacro CreateOwnedLink App "${MENU}\${APP}.lnk" "$INSTDIR\Adaptive.exe" "" "$INSTDIR\Adaptive.exe"
    !insertmacro CreateOwnedLink Console "${MENU}\Replication command prompt.lnk" "$SYSDIR\cmd.exe" "/D /K .\are.exe --help" "$INSTDIR\Adaptive.exe"
  ${EndIf}
SectionEnd

Section /o "Desktop shortcut" DesktopIcon
  ${If} $Mode == "user"
    !insertmacro CreateOwnedLink Desktop "$DESKTOP\${APP}.lnk" "$INSTDIR\Adaptive.exe" "" "$INSTDIR\Adaptive.exe"
    WriteINIStr "$INSTDIR\${MARKER}" "App" "Desktop" "1"
  ${EndIf}
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${Application} "Install the app, offline Python runtime, sample studies and Start menu shortcuts."
  !insertmacro MUI_DESCRIPTION_TEXT ${DesktopIcon} "Open the research workspace from your desktop."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Function .onInit
  !insertmacro ReadMode
  ${Unless} ${RunningX64}
    !insertmacro StopSetup "This installer requires 64-bit Windows."
  ${EndUnless}
  ${Unless} ${AtLeastWin10}
    !insertmacro StopSetup "This installer requires Windows 10 or later."
  ${EndUnless}
  StrLen $0 "$INSTDIR"
  IntOp $0 $0 + ${LONGEST_PATH}
  ${If} $0 > 235
    !insertmacro StopSetup "The installation path is too long for Windows Setup."
  ${EndIf}
  StrCpy $IsUpgrade 0
  StrCpy $WasDesktop 0
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i.r0'
  ${If} $0 != -1
    ${If} $Mode == "test"
      !insertmacro StopSetup "Test mode requires a new directory."
    ${EndIf}
    !insertmacro VerifyOwnership
    ReadINIStr $0 "$INSTDIR\${MARKER}" "App" "Version"
    ${VersionCompare} "$0" "${VERSION}" $1
    ${If} $1 == 1
      !insertmacro StopSetup "A newer release is already installed."
    ${EndIf}
    StrCpy $IsUpgrade 1
    ${If} $WasDesktop == 1
      !insertmacro SelectSection ${DesktopIcon}
    ${EndIf}
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro ReadMode
  !insertmacro VerifyOwnership
FunctionEnd

Section "Uninstall"
  !insertmacro VerifyOwnership
  Call un.CheckRunning
  SetOutPath "$TEMP"
  ${If} $Mode == "user"
    !insertmacro RejectLink "${MENU}"
    SetRegView 64
    DeleteRegKey HKCU "${REGKEY}"
  ${EndIf}
  Call un.Cleanup
SectionEnd
