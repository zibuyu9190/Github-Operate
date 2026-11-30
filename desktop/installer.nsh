; ZIP 和安装版共享程序文件。仅在真正安装时记录安装位置，复制出来的目录按便携版处理。
!macro customInstall
  FileOpen $0 "$INSTDIR\resources\install-location" w
  FileWriteUTF16LE $0 "$INSTDIR"
  FileClose $0
!macroend
