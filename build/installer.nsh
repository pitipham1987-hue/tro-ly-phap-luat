; Khi gỡ cài đặt (không phải cài đè bản mới): hỏi người dùng có xóa dữ liệu đã thu thập hay không.
; Gỡ im lặng (/S) mặc định GIỮ dữ liệu; thêm tham số /XOADULIEU để xóa (dùng cho kiểm thử tự động).
!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${GetParameters} $R8
    ClearErrors
    ${GetOptions} $R8 "/XOADULIEU" $R9
    ${ifNot} ${Errors}
      RMDir /r "$APPDATA\TroLyPhapLuat"
      Goto tlplDone
    ${endIf}
    IfSilent tlplDone
    MessageBox MB_YESNO|MB_ICONQUESTION "Bạn có muốn xóa dữ liệu đã thu thập, lịch sử hội thoại và cài đặt của ứng dụng không?$\r$\n(Thư mục: $APPDATA\TroLyPhapLuat)" /SD IDNO IDNO tlplDone
      RMDir /r "$APPDATA\TroLyPhapLuat"
    tlplDone:
  ${endIf}
!macroend
