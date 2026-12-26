# 列出指定进程名（或 PID）的所有顶层窗口，含隐藏窗口
param([string]$ProcName = 'MoveseeImageBrowser')
$sig = @'
using System;using System.Text;using System.Runtime.InteropServices;using System.Collections.Generic;
public struct RECTZ { public int Left, Top, Right, Bottom; }
public class WinAll {
 public delegate bool EnumProc(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECTZ r);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
 public static List<string> ForPids(HashSet<uint> pids) {
   var list = new List<string>();
   EnumWindows((h, l) => {
     uint pid; GetWindowThreadProcessId(h, out pid);
     if (pids.Contains(pid)) {
       RECTZ r; GetWindowRect(h, out r);
       var t = new StringBuilder(512); GetWindowText(h, t, 512);
       var c = new StringBuilder(256); GetClassName(h, c, 256);
       list.Add(pid + " | vis=" + IsWindowVisible(h) + " | " + (r.Right-r.Left) + "x" + (r.Bottom-r.Top) + " @ " + r.Left + "," + r.Top + " | cls=" + c + " | " + t);
     }
     return true; }, IntPtr.Zero);
   return list; }
}
'@
Add-Type -TypeDefinition $sig
$pids = New-Object 'System.Collections.Generic.HashSet[uint32]'
Get-Process -Name $ProcName -ErrorAction SilentlyContinue | ForEach-Object { [void]$pids.Add([uint32]$_.Id) }
"pids: " + ($pids -join ',')
$res = [WinAll]::ForPids($pids)
if ($res.Count -eq 0) { "no top-level windows for these pids" } else { $res }
