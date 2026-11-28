; Cierra Chess Helper si está abierto antes de instalar o actualizar (la app corre como varios
; procesos "Chess Helper.exe": principal, ventana, GPU...), para que el instalador no se quede
; esperando con "Chess Helper cannot be closed". Mismo enfoque que Lyricslay, pero solo con
; taskkill: en electron-builder 26 la macro FIND_PROCESS depende de una variable que todavía no
; existe en customInit. Además, electron-builder 26 cierra por su cuenta los procesos de la
; carpeta de instalación más adelante.
!macro customInit
  StrCpy $R1 0

  killLoop:
    nsExec::Exec 'taskkill /f /im "${APP_EXECUTABLE_FILENAME}"'
    Pop $R0
    ; taskkill devuelve 128 cuando ya no queda ningún proceso con ese nombre
    ${if} $R0 == 128
      Goto killLoopDone
    ${endIf}
    DetailPrint `Cerrando "${PRODUCT_NAME}"...`
    Sleep 500

    IntOp $R1 $R1 + 1
    ${if} $R1 < 8
      Goto killLoop
    ${endIf}

  killLoopDone:
!macroend
