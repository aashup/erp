; Installs for the current user only, so no administrator is needed.
#define Version GetFileVersion("dist\app\ErpX.exe")

[Setup]
AppId=com.erp.native
AppName=ERP X
AppVersion={#Version}
DefaultDirName={localappdata}\Programs\ERP X
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
CloseApplications=yes
SetupIconFile=..\..\osapp\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\ErpX.exe
Compression=lzma2
SolidCompression=yes
OutputDir=dist
OutputBaseFilename=ERP-X-Setup

[InstallDelete]
; Files of an older version must not mix with the new ones. The data is in another folder.
Type: filesandordirs; Name: "{app}\*"

[Files]
Source: "dist\app\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{userprograms}\ERP X"; Filename: "{app}\ErpX.exe"
Name: "{userdesktop}\ERP X"; Filename: "{app}\ErpX.exe"; Tasks: desktop

[Tasks]
Name: desktop; Description: "{cm:CreateDesktopIcon}"

[Run]
Filename: "{app}\ErpX.exe"; Description: "{cm:LaunchProgram,ERP X}"; Flags: nowait postinstall
