; electron-builder recreates the shortcuts when the folder can be chosen, and Windows then moves the desktop icon.
; The folder page is already in by now; what is left of this define only decides whether to keep them (same folder = keep).
!macro customHeader
  !ifdef allowToChangeInstallationDirectory
    !undef allowToChangeInstallationDirectory
  !endif
!macroend
