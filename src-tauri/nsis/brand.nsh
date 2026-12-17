; Aittcoway / Modern UI 2
!define MUI_UNICON "${__FILEDIR__}\..\icons\icon.ico"
!define MUI_HEADERIMAGE_UNBITMAP "${__FILEDIR__}\header.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_TEXTCOLOR "103B2C"
!define MUI_WELCOMEPAGE_TITLE "欢迎安装 Aittcoway"
!define MUI_WELCOMEPAGE_TEXT "在一个地方管理 Codex 和 Claude Desktop。$\r$\n$\r$\n安装完成后，你可以使用自己的 API 密钥，也可以切换回官方账号。$\r$\n$\r$\n点击「下一步」选择安装位置。"
!define MUI_FINISHPAGE_TITLE "Aittcoway 已安装"
!define MUI_FINISHPAGE_TEXT "现在可以打开 Aittcoway，连接你的第一个 AI 工具。"
!define MUI_UNCONFIRMPAGE_TEXT_TOP "将从这台电脑移除 Aittcoway。请先保存工作并关闭应用。"
!define MUI_UNCONFIRMPAGE_TEXT_LOCATION "卸载位置"
!define MUI_INSTFILESPAGE_PROGRESSBAR "smooth"
!define MUI_CUSTOMFUNCTION_GUIINIT BrandInit
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.BrandInit

; A separate indeterminate accent leaves the real file progress untouched.
Var BrandLight
!macro BrandWindow PREFIX TITLE
Function ${PREFIX}BrandInit
  SendMessage $HWNDPARENT 0x000C 0 "STR:${TITLE}"
  Push $0
  Push $1
  Push $2
  Push $3
  System::Call 'user32::SystemParametersInfoW(i 0x1042, i 0, *i .r0, i 0) i.r1'
  StrCmp $1 0 done
  StrCmp $0 0 done
  GetDlgItem $0 $HWNDPARENT 1
  System::Call '*(i,i,i,i)p.r1'
  System::Call 'user32::GetWindowRect(p r0,p r1)'
  System::Call 'user32::MapWindowPoints(p 0,p $HWNDPARENT,p r1,i 2)'
  System::Call '*$1(i,i.r2,i,i.r3)'
  System::Free $1
  IntOp $2 $2 + $3
  IntOp $2 $2 / 2
  IntOp $2 $2 - 2
  ; WS_CHILD | WS_VISIBLE | PBS_MARQUEE | PBS_SMOOTH
  System::Call 'user32::CreateWindowExW(i 0,w "msctls_progress32",p 0,i 0x50000009,i 16,i r2,i 108,i 4,p $HWNDPARENT,p 0,p 0,p 0)p.r0'
  StrCpy $BrandLight $0
  StrCmp $0 0 done
  System::Call 'uxtheme::SetWindowTheme(p r0,w "",w "")'
  SendMessage $0 0x2001 0 0xDFEAE5
  SendMessage $0 0x409 0 0x70A02A
  SendMessage $0 0x40A 1 55
  done:
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd
!macroend
!insertmacro BrandWindow "" "安装 Aittcoway"
!insertmacro BrandWindow "un." "卸载 Aittcoway"

!macro BrandDone
  ${If} $BrandLight != 0
    SendMessage $BrandLight 0x40A 0 0
    ShowWindow $BrandLight 0
  ${EndIf}
!macroend
!macro NSIS_HOOK_POSTINSTALL
  !insertmacro BrandDone
!macroend
!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro BrandDone
!macroend
