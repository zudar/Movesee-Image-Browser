# 列出包含指定关键字的可见窗口（标题 + 尺寸）
param([string]$Keyword = 'Movesee')
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$sig = @'
using System;using System.Text;using System.Runtime.InteropServices;using System.Collections.Generic;
public struct RECTX { public int Left, Top, Right, Bottom; }
public class WinFind {
 public delegate bool EnumProc(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECTX r);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 public static List<IntPtr> Matches(string kw) {
   var list = new List<IntPtr>();
   EnumWindows((h, l) => { if (IsWindowVisible(h)) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512);
     if (sb.ToString().IndexOf(kw, StringComparison.OrdinalIgnoreCase) >= 0) list.Add(h); } return true; }, IntPtr.Zero);
   return list; }
 public static string Desc(IntPtr h) { RECTX r; GetWindowRect(h, out r); var sb = new StringBuilder(512); GetWindowText(h, sb, 512);
   return (r.Right-r.Left) + "x" + (r.Bottom-r.Top) + " @ " + r.Left + "," + r.Top + " | " + sb.ToString(); }
}
'@
Add-Type -TypeDefinition $sig
$hits = [WinFind]::Matches($Keyword)
if ($hits.Count -eq 0) { "no visible window matching '$Keyword'" } else { $hits | ForEach-Object { [WinFind]::Desc($_) } }
