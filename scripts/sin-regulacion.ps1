# Pide a Windows que NO aplique la regulación de energía (EcoQoS) a los procesos indicados.
# Sin esto, Windows 11 confina los procesos en segundo plano a los núcleos de eficiencia (E-cores)
# aunque los núcleos de rendimiento estén libres. No requiere permisos de administrador.
# Uso:
#   sin-regulacion.ps1 <pid>[,<pid>...]   aplica a esos procesos y termina
#   sin-regulacion.ps1 -Stdin             queda esperando un pid por línea (lo usa el servidor)
param([string]$IdList, [switch]$Stdin)

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PowerThrottling {
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_POWER_THROTTLING_STATE { public uint Version; public uint ControlMask; public uint StateMask; }
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool SetProcessInformation(IntPtr h, int infoClass, ref PROCESS_POWER_THROTTLING_STATE info, uint size);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr h);
  const uint PROCESS_SET_INFORMATION = 0x0200;
  const int ProcessPowerThrottling = 4;
  const uint EXECUTION_SPEED = 0x1;
  public static bool Disable(int pid) {
    IntPtr h = OpenProcess(PROCESS_SET_INFORMATION, false, pid);
    if (h == IntPtr.Zero) return false;
    // ControlMask = lo que controlamos; StateMask = 0 → "no regular la velocidad"
    var s = new PROCESS_POWER_THROTTLING_STATE { Version = 1, ControlMask = EXECUTION_SPEED, StateMask = 0 };
    bool ok = SetProcessInformation(h, ProcessPowerThrottling, ref s, (uint)Marshal.SizeOf(s));
    CloseHandle(h);
    return ok;
  }
}
'@

if ($Stdin) {
  Write-Output 'listo'
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    if ($line -match '^\d+$') { [void][PowerThrottling]::Disable([int]$line) }
  }
  exit 0
}

foreach ($id in ($IdList -split '[,\s]+' | Where-Object { $_ })) {
  $ok = [PowerThrottling]::Disable([int]$id)
  Write-Output "$id $(if ($ok) { 'ok' } else { 'error' })"
}
