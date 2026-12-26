# 截取匹配关键字的可见窗口（真实屏幕像素，含窗口自绘/系统按钮）
param([string]$Keyword = 'Movesee', [string]$Out = 'tests\window-shot.png')
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$sig = @'
using System;using System.Text;using System.Runtime.InteropServices;using System.Collections.Generic;
public struct RECTY { public int Left, Top, Right, Bottom; }
public class WinShot {
 public delegate bool EnumProc(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECTY r);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 public static IntPtr Find(string kw) {
   IntPtr found = IntPtr.Zero;
   EnumWindows((h, l) => { if (!IsWindowVisible(h)) return true; var sb = new StringBuilder(512); GetWindowText(h, sb, 512);
     if (sb.ToString().IndexOf(kw, StringComparison.OrdinalIgnoreCase) >= 0) { found = h; return false; } return true; }, IntPtr.Zero);
   return found; }
}
'@
Add-Type -TypeDefinition $sig
$h = [WinShot]::Find($Keyword)
if ($h -eq [IntPtr]::Zero) { "not found"; exit 1 }
[WinShot]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 900
$r = New-Object RECTY
[WinShot]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.Right - $r.Left; $ht = $r.Bottom - $r.Top
$bmp = New-Object System.Drawing.Bitmap($w, $ht)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size)
$full = Join-Path (Get-Location) $Out
$bmp.Save($full, [System.Drawing.Imaging.ImageFormat]::Png)
# 仅标题栏 40px 的裁切
$crop = New-Object System.Drawing.Bitmap($w, 40)
$g2 = [System.Drawing.Graphics]::FromImage($crop)
$g2.DrawImage($bmp, (New-Object System.Drawing.Rectangle(0, 0, $w, 40)), (New-Object System.Drawing.Rectangle(0, 0, $w, 40)), [System.Drawing.GraphicsUnit]::Pixel)
$barPath = Join-Path (Get-Location) ($Out -replace '\.png$', '-bar.png')
$crop.Save($barPath, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $g2.Dispose(); $bmp.Dispose(); $crop.Dispose()
"saved $full ($w x $ht) and $barPath"
