; Cierra Chess Helper si está abierto antes de instalar o actualizar (la app corre como varios
; procesos "Chess Helper.exe": principal, ventana, GPU...). Sin esto, el reintento propio de
; electron-builder puede agotarse y mostrar "Chess Helper cannot be closed". Mismo enfoque que Lyricslay.
!macro customInit
  StrCpy $R1 0

  killLoop:
    !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    ${if} $R0 != 0
      Goto killLoopDone
    ${endIf}

    DetailPrint `Cerrando "${PRODUCT_NAME}"...`
    nsExec::Exec 'taskkill /f /im "${APP_EXECUTABLE_FILENAME}"'
    Pop $R0
    Sleep 500

    IntOp $R1 $R1 + 1
    ${if} $R1 < 8
      Goto killLoop
    ${endIf}

  killLoopDone:
!macroend
