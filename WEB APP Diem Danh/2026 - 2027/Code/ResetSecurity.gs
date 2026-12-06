// Task 4: tất cả điểm vào từ menu RESET đều mở hộp xác nhận mật khẩu.
function resetAll() { resetPasswordDialog_('resetAll'); }
function resetClassLists() { resetPasswordDialog_('resetClassLists'); }
function resetAttendance() { resetPasswordDialog_('resetAttendance'); }
function resetGrades() { resetPasswordDialog_('resetGrades'); }
function resetStatistics() { resetPasswordDialog_('resetStatistics'); }
function resetConduct() { resetPasswordDialog_('resetConduct'); }
function resetCurricula() { resetPasswordDialog_('resetCurricula'); }
function resetPhotos() { resetPasswordDialog_('resetPhotos'); }
function changeResetPassword() { resetPasswordDialog_('changePassword'); }

function resetActions_() {
  return {
    resetAll: resetAll_, resetClassLists: resetClassLists_,
    resetAttendance: resetAttendance_, resetGrades: resetGrades_,
    resetStatistics: resetStatistics_, resetConduct: resetConduct_,
    resetCurricula: resetCurricula_, resetPhotos: resetPhotos_
  };
}

function getResetProgress(action) {
  const actions = resetActions_();
  if (!Object.prototype.hasOwnProperty.call(actions, action)) throw new Error('Chức năng không hợp lệ.');
  const state = resetOperationRead_();
  if (!state || state.action !== action) {
    return {status: 'idle', action: action, completed: 0, total: 0, message: 'Chưa có lượt RESET đang chạy.'};
  }
  return {
    status: state.status,
    action: state.action,
    phase: state.phase,
    completed: state.completed || 0,
    total: state.total || 0,
    message: resetOperationMessage_(state)
  };
}

function resetPasswordDigest_(password, salt) {
  return Utilities.base64Encode(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, salt + ':' + password, Utilities.Charset.UTF_8));
}

// Gọi khi đã giữ ScriptLock. Chỉ lưu salt và hash, không lưu mật khẩu rõ.
function resetPasswordRecord_() {
  const properties = PropertiesService.getScriptProperties();
  const raw = properties.getProperty('RESET_PASSWORD_V1');
  if (raw) {
    const record = JSON.parse(raw);
    if (!record.salt || !record.hash) throw new Error('Cấu hình mật khẩu không hợp lệ.');
    return record;
  }
  const salt = Utilities.getUuid();
  const record = { salt: salt, hash: resetPasswordDigest_('0000', salt) };
  properties.setProperty('RESET_PASSWORD_V1', JSON.stringify(record));
  return record;
}

function submitResetPassword(action, password, newPassword, confirmation) {
  const actions = resetActions_();
  if (action !== 'changePassword' && !Object.prototype.hasOwnProperty.call(actions, action)) {
    throw new Error('Chức năng không hợp lệ.');
  }
  if (typeof password !== 'string' || !password) throw new Error('Vui lòng nhập mật khẩu.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Đang có thao tác khác. Vui lòng thử lại sau.');
  try {
    const record = resetPasswordRecord_();
    if (resetPasswordDigest_(password, record.salt) !== record.hash) throw new Error('Mật khẩu không đúng.');
    if (action === 'changePassword') {
      if (typeof newPassword !== 'string' || !newPassword.trim()) throw new Error('Mật khẩu mới không được để trống.');
      if (newPassword !== confirmation) throw new Error('Hai lần nhập mật khẩu mới không khớp.');
      const salt = Utilities.getUuid();
      PropertiesService.getScriptProperties().setProperty('RESET_PASSWORD_V1', JSON.stringify({
        salt: salt, hash: resetPasswordDigest_(newPassword, salt)
      }));
      return 'Đã thay đổi mật khẩu RESET.';
    }
  } finally { lock.releaseLock(); }
  const result = actions[action]();
  return result || 'Đã kết thúc thao tác. Vui lòng xem thông báo kết quả.';
}

function resetPasswordDialog_(action) {
  const change = action === 'changePassword';
  const html = HtmlService.createHtmlOutput(`<!doctype html><html><head><base target="_top">
    <style>body{font:14px Arial,sans-serif;margin:20px}label{display:block;margin:12px 0}
    input{display:block;box-sizing:border-box;width:100%;padding:8px;margin-top:5px}
    button{padding:8px 14px;margin-right:8px}#message{white-space:pre-wrap;color:#b3261e;min-height:20px}</style></head><body>
    <form id="form"><p>${change ? 'Nhập mật khẩu hiện tại và mật khẩu mới.' : 'Nhập mật khẩu để xác nhận: ' + resetActionLabel_(action) + '.'}</p>
    <label>${change ? 'Mật khẩu hiện tại' : 'Mật khẩu RESET'}<input id="password" type="password" autocomplete="current-password" required autofocus></label>
    ${change ? '<label>Mật khẩu mới<input id="next" type="password" autocomplete="new-password" required></label><label>Nhập lại mật khẩu mới<input id="confirm" type="password" autocomplete="new-password" required></label>' : ''}
    <p id="message" role="alert"></p><button id="submit" type="submit">${change ? 'Lưu mật khẩu' : 'Xác nhận'}</button>
    <button id="close" type="button" onclick="google.script.host.close()">Đóng</button></form>
    <script>
      var form=document.getElementById('form'), button=document.getElementById('submit'),
          field=document.getElementById('password'), next=document.getElementById('next'), confirm=document.getElementById('confirm'),
          message=document.getElementById('message');
      function poll(action){
        google.script.run.withSuccessHandler(function(status){
          message.style.color='#333'; message.textContent=status.message || '';
          if(status.status==='done' || status.status==='error'){
            message.style.color=status.status==='error'?'#b3261e':'#333';
            button.style.display='none';
          } else setTimeout(function(){poll(action);},2000);
        }).withFailureHandler(function(error){
          message.style.color='#b3261e'; message.textContent=error.message;
          setTimeout(function(){poll(action);},3000);
        }).getResetProgress(action);
      }
      form.addEventListener('submit',function(event){
        event.preventDefault(); button.disabled=true;
        message.style.color='#333'; message.textContent=${JSON.stringify('Đang chuẩn bị ' + resetActionLabel_(action) + '…')};
        google.script.run.withSuccessHandler(function(result){
          if(result && result.pending){
            field.disabled=true; if(next) next.disabled=true; if(confirm) confirm.disabled=true;
            button.style.display='none'; message.style.color='#333'; message.textContent=result.message || 'Đang xử lý...'; poll(result.action); return;
          }
          form.reset(); message.style.color='#333'; message.textContent=result || ''; button.style.display='none';
        }).withFailureHandler(function(error){
          field.value=''; message.textContent=error.message; button.disabled=false; field.focus();
        }).submitResetPassword(${JSON.stringify(action)},field.value,next?next.value:'',confirm?confirm.value:'');
      });
    </script></body></html>`).setWidth(420).setHeight(change ? 430 : 330);
  SpreadsheetApp.getUi().showModalDialog(html, resetActionLabel_(action));
}

function showUsageGuide() {
  const ui = SpreadsheetApp.getUi();
  ui.alert('Hướng dẫn sử dụng',
    '1. Chọn chức năng trong menu RESET và nhập mật khẩu để xác nhận. Hủy hoặc nhập sai sẽ không thực hiện chức năng.\n\n' +
    '2. Xóa danh sách lớp: kiểm tra INFO có ID_LOP; đọc ID_TRUONG và các cột theo tiêu đề, bỏ dòng chỉ khai báo trường/khoa, gom các dòng cùng lớp; chuẩn bị mẫu 01 - Danh Sach Lop trong 00-Mau. Tệp cũ trong 01-DanhSach sẽ được chuyển vào thùng rác, sau đó tạo tệp theo từng ID_LOP.\n\n' +
    '3. Xóa điểm danh: kiểm tra INFO và các danh sách lớp trong 01-DanhSach trước khi xác nhận. Tệp cũ trong 03-DiemDanh sẽ được chuyển vào thùng rác; mỗi lớp được tạo một tệp gồm 12 sheet từ T8 đến T7, nhập học sinh từ cột A, C, D, M, O của danh sách lớp và cập nhật thứ/ngày theo lịch.\n\n' +
    '4. Đổi mật khẩu tại Hướng dẫn > Thay đổi mật khẩu: nhập mật khẩu hiện tại, mật khẩu mới và nhập lại để xác nhận. Mật khẩu dùng chung cho menu RESET của dự án.\n\n' +
    '5. Xóa chương trình đào tạo: chuẩn bị mẫu 06 - Chuong Trinh Dao Tao có một sheet trong 00-Mau. Chuyển tệp cũ trong 02-ChuongTrinhDaoTao vào thùng rác, tạo một tệp ID_LOP – ID_NGHE cho mỗi cặp lớp/nghề trong INFO (bỏ cặp trùng), tên sheet là ID_NGHE.\n\n' +
    '6. Các mục RESET còn lại hiện đang chờ bổ sung chức năng xử lý.', ui.ButtonSet.OK);
}
