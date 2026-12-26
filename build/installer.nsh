; Movesee Image Browser - NSIS 自定义脚本
; 卸载时把「资源管理器右键菜单」注册表项一并清掉，不留垃圾
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.png\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.bmp\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.gif\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.webp\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.heic\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.avif\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.tiff\shell\MoveseeImageBrowser"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.tif\shell\MoveseeImageBrowser"
!macroend
