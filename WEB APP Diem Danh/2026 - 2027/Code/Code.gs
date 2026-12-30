function onOpen() {
  SpreadsheetApp.getUi().createMenu('RESET')
    .addItem('01 - Xóa danh sách lớp', 'resetClassLists')
    .addItem('02 - Xóa chương trình đào tạo', 'resetCurricula')
    .addItem('03 - Xóa điểm danh', 'resetAttendance')
    .addItem('04 - Xóa thống kê', 'resetStatistics')
    .addItem('05 - Xóa bảng điểm', 'resetGrades')
    .addItem('06 - Xóa rèn luyện', 'resetConduct')
    .addItem('07 - Xóa hình ảnh', 'resetPhotos')
    .addToUi();
  SpreadsheetApp.getUi().createMenu('Hướng dẫn')
    .addItem('Hướng dẫn sử dụng', 'showUsageGuide')
    .addItem('Thay đổi mật khẩu', 'changeResetPassword')
    .addToUi();
}

function resetAll_() { resetNotice_('Xóa tất cả'); }
function resetClassLists_() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Xóa danh sách lớp',
      'Chuyển tất cả tệp trong 01-DanhSach vào thùng rác và tạo lại theo INFO?',
      ui.ButtonSet.YES_NO) !== ui.Button.YES) return 'Đã hủy RESET.';
  return resetClassListsStart_();
}

function classListUnique_(iterator, label) {
  if (!iterator.hasNext()) throw new Error('Không tìm thấy ' + label + ' trong đúng thư mục.');
  const item = iterator.next();
  if (iterator.hasNext()) throw new Error('Có nhiều mục trùng tên ' + label + '.');
  return item;
}

// Mọi mẫu đều được lấy theo tên cấu hình trong 00-Mau của năm học hiện hành.
function settingsTemplateFile_(templateKey) {
  const config = appConfig_(), name = config.templates[templateKey];
  if (!name) throw new Error('Chưa cấu hình mẫu ' + templateKey + ' trong Config.gs.');
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const folder = classListUnique_(root.getFoldersByName(config.folders.templates), config.folders.templates);
  const file = classListUnique_(folder.getFilesByName(name), 'mẫu ' + name);
  settingsAssertFileInRoot_(file);
  if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) throw new Error('Mẫu ' + name + ' phải là Google Trang tính.');
  return file;
}

// INFO có thể chứa danh mục trường/khoa và nhiều dòng liên kết cùng lớp.
function classListReadRows_(values, requiredFields) {
  requiredFields = requiredFields || ['ID_NGHE', 'ID_NAM'];
  const fields = ['ID_TRUONG', 'ID_KHOA', 'ID_LOP', 'ID_NGHE', 'ID_NAM'];
  const headers = (values[0] || []).map(function(value) { return String(value).trim(); });
  const indexes = fields.map(function(field) {
    const index = headers.indexOf(field);
    if ((index < 0 && (field === 'ID_LOP' || requiredFields.indexOf(field) >= 0)) || (index >= 0 && headers.lastIndexOf(field) !== index)) throw new Error('Thiếu hoặc trùng cột ' + field + '.');
    return index;
  });
  const seen = Object.create(null), result = [];
  values.slice(1).forEach(function(row, offset) {
    const item = {};
    fields.forEach(function(field, i) { item[field] = String(row[indexes[i]] == null ? '' : row[indexes[i]]).trim(); });
    if (!item.ID_LOP) {
      if (item.ID_NGHE || item.ID_NAM) throw new Error('Dòng ' + (offset + 2) + ' thiếu ID_LOP; không xóa dữ liệu.');
      return;
    }
    const previous = seen[item.ID_LOP];
    if (previous) {
      ['ID_TRUONG', 'ID_NGHE', 'ID_NAM'].forEach(function(field) {
        if (previous[field] && item[field] && previous[field] !== item[field]) throw new Error('Lớp ' + item.ID_LOP + ' có ' + field + ' mâu thuẫn tại dòng ' + (offset + 2) + '; không xóa dữ liệu.');
        if (!previous[field]) previous[field] = item[field];
      });
      if (item.ID_KHOA && previous.departments.indexOf(item.ID_KHOA) < 0) previous.departments.push(item.ID_KHOA);
      previous.ID_KHOA = previous.departments.join(' / ');
    } else {
      item.departments = item.ID_KHOA ? [item.ID_KHOA] : [];
      seen[item.ID_LOP] = item;
      result.push(item);
    }
  });
  if (!result.length) throw new Error('INFO chưa có lớp; không xóa dữ liệu.');
  result.forEach(function(item) {
    requiredFields.forEach(function(field) { if (!item[field]) throw new Error('Lớp ' + item.ID_LOP + ' thiếu ' + field + '; không xóa dữ liệu.'); });
  });
  return result;
}
function resetAttendance_() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    'Xóa điểm danh',
    'Tất cả tệp hiện có trong 03-DiemDanh sẽ được chuyển vào thùng rác, sau đó tạo lại tệp điểm danh cho từng lớp từ 01-DanhSach và mẫu 02 - Diem Danh. Bạn muốn tiếp tục?',
    ui.ButtonSet.YES_NO
  );
  if (answer !== ui.Button.YES) return 'Đã hủy RESET.';
  return resetAttendanceStart_();
}

function attendanceReadRoster_(rosterFolder, classId, useFormulas) {
  const file = classListUnique_(rosterFolder.getFilesByName(classId), 'danh sách lớp ' + classId);
  if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) {
    throw new Error('Tệp danh sách lớp ' + classId + ' phải là Google Trang tính.');
  }
  const book = SpreadsheetApp.openById(file.getId());
  const source = classRosterSource_(book, ['STT', 'HoVaTen', 'NgaySinh', 'SDT_Cha', 'SDT_Me'], classId);
  const sheet = source.sheet, columns = source.columns;
  const values = source.values.slice(1);
  const students = [];
  values.forEach(function(row, offset) {
    const stt = String(row[columns.STT] || '').trim();
    const name = String(row[columns.HoVaTen] || '').trim();
    const birthday = String(row[columns.NgaySinh] || '').trim();
    const fatherPhone = String(row[columns.SDT_Cha] || '').trim();
    const motherPhone = String(row[columns.SDT_Me] || '').trim();
    if (!name) {
      if (birthday || fatherPhone || motherPhone) {
        throw new Error('Dòng ' + (offset + 2) + ' trong danh sách ' + classId + ' có dữ liệu nhưng thiếu họ và tên.');
      }
      return;
    }
    if (useFormulas) {
      const sourceRow = offset + 2;
      const sourceSheet = "'" + sheet.getName().replace(/'/g, "''") + "'!";
      const imported = function(field) {
        return 'IMPORTRANGE(' + JSON.stringify(file.getId()) + ';' +
          JSON.stringify(sourceSheet + classRosterColumnLetter_(columns[field]) + sourceRow) + ')';
      };
      students.push([
        '=' + imported('STT'),
        '=' + imported('HoVaTen'),
        '=' + imported('NgaySinh'),
        '=TEXTJOIN(" – ";TRUE;' + imported('SDT_Cha') + ';' + imported('SDT_Me') + ')'
      ]);
    } else {
      students.push([stt, name, birthday, attendanceJoinPhones_(fatherPhone, motherPhone)]);
    }
  });
  return students;
}

function attendanceNormalizeHeader_(value) {
  return String(value || '').normalize('NFC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// Các mẫu danh sách có thể thêm cột hồ sơ; xác định nguồn theo tiêu đề.
function classRosterSource_(book, required, classId) {
  const fields = {
    STT: ['STT'],
    MSSV: ['MSSV', 'Mã học sinh', 'Mã HS'],
    HoVaTen: ['Họ và tên', 'Họ tên'],
    NgaySinh: ['Ngày sinh'],
    SDT_Cha: ['Số điện thoại ba', 'SĐT cha'],
    SDT_Me: ['Số điện thoại mẹ', 'SĐT mẹ']
  };
  const matches = book.getSheets().map(function(sheet) {
    const values = sheet.getDataRange().getDisplayValues(), headers = values[0] || [], columns = {};
    Object.keys(fields).forEach(function(field) {
      const keys = fields[field].map(attendanceNormalizeHeader_);
      const found = [];
      headers.forEach(function(header, index) {
        if (keys.indexOf(attendanceNormalizeHeader_(header)) >= 0) found.push(index);
      });
      columns[field] = found.length === 1 ? found[0] : -1;
    });
    return {sheet: sheet, values: values, columns: columns};
  }).filter(function(source) {
    return required.every(function(field) { return source.columns[field] >= 0; });
  });
  if (matches.length !== 1) throw new Error('Không xác định được duy nhất trang danh sách có đủ các cột cần thiết, không trùng tiêu đề, trong lớp ' + classId + '.');
  return matches[0];
}

function classRosterColumnLetter_(index) {
  let column = index + 1, result = '';
  while (column > 0) {
    result = String.fromCharCode(65 + (column - 1) % 26) + result;
    column = Math.floor((column - 1) / 26);
  }
  return result;
}

function attendanceJoinPhones_(fatherPhone, motherPhone) {
  if (fatherPhone && motherPhone) return fatherPhone + ' – ' + motherPhone;
  return fatherPhone || motherPhone || '';
}

function attendanceMonths_(currentYear) {
  const months = [];
  [8, 9, 10, 11, 12].forEach(function(number) {
    months.push({number: number, name: 'T' + number, year: currentYear});
  });
  [1, 2, 3, 4, 5, 6, 7].forEach(function(number) {
    months.push({number: number, name: 'T' + number, year: currentYear + 1});
  });
  return months;
}

function attendanceWeekday_(year, month, day) {
  return ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(year, month - 1, day, 12).getDay()];
}

function attendanceApplyMonth_(sheet, month, students) {
  const firstStudentRow = 9;
  const maxRows = sheet.getMaxRows();
  const summaries = ['tổng vắng theo buổi', 'tổng phép theo buổi'];
  const columnB = sheet.getRange(firstStudentRow, 2, maxRows - firstStudentRow + 1, 1).getDisplayValues();
  const footerOffset = columnB.findIndex(function(row) { return summaries.indexOf(attendanceNormalizeHeader_(row[0])) >= 0; });
  let footerRow = footerOffset < 0 ? maxRows + 1 : firstStudentRow + footerOffset;
  const capacity = footerRow - firstStudentRow;
  if (students.length > capacity && footerOffset >= 0) {
    const extra = students.length - capacity;
    const lastStudentRow = footerRow - 1;
    sheet.insertRowsBefore(lastStudentRow, extra);
    const source = sheet.getRange(lastStudentRow + extra, 1, 1, sheet.getMaxColumns());
    for (let row = lastStudentRow; row < lastStudentRow + extra; row++) {
      source.copyTo(sheet.getRange(row, 1, 1, sheet.getMaxColumns()));
    }
    footerRow += extra;
  } else if (students.length > capacity) {
    throw new Error('Sheet ' + month.name + ' không đủ hàng cho ' + students.length + ' học sinh.');
  }
  sheet.getRange('A2').setNumberFormat('@').setValue('THÁNG ' + (month.number < 10 ? '0' : '') + month.number + '/' + month.year);
  if (footerRow > firstStudentRow) sheet.getRange(firstStudentRow, 1, footerRow - firstStudentRow, 4).clearContent();
  if (students.length) {
    if (String(students[0][0]).charAt(0) === '=') {
      sheet.getRange(firstStudentRow, 1, students.length, 4).setNumberFormat('General').setFormulas(students);
      sheet.getRange(firstStudentRow, 3, students.length, 1).setNumberFormat('dd/MM/yyyy');
    } else {
      sheet.getRange(firstStudentRow, 1, students.length, 4).setNumberFormat('@').setValues(students);
    }
  }
  const count = new Date(month.year, month.number, 0).getDate();
  const weekdays = [], dates = [];
  for (let day = 1; day <= count; day++) {
    weekdays.push(attendanceWeekday_(month.year, month.number, day), '');
    dates.push(day, '');
  }
  sheet.getRange(4, 5, 2, count * 2).setValues([weekdays, dates]);
  sheet.showColumns(5, 62);
  if (count < 31) {
    sheet.getRange(4, 5 + count * 2, 2, (31 - count) * 2).clearContent();
    sheet.hideColumns(5 + count * 2, (31 - count) * 2);
  }
}

// Các RESET lớn chạy theo từng lớp trong các lần thực thi riêng. Vì vậy một
// lượt vượt giới hạn thời gian chỉ làm lại tối đa một tệp, thay vì bỏ dở cả lượt.
var RESET_OPERATION_KEY_ = 'RESET_OPERATION_V2';
var RESET_OPERATION_HANDLER_ = 'resetOperationWorker_';
var RESET_OPERATION_LEGACY_HANDLER_ = 'resetLongOperationWorker_';

function resetOperationRead_() {
  const raw = PropertiesService.getScriptProperties().getProperty(RESET_OPERATION_KEY_);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (error) { return null; }
}

function resetOperationWrite_(state) {
  if (typeof webCacheInvalidate_ === 'function') webCacheInvalidate_();
  state.updatedAt = new Date().toISOString();
  PropertiesService.getScriptProperties().setProperty(RESET_OPERATION_KEY_, JSON.stringify(state));
}

function resetOperationClear_() {
  if (typeof webCacheInvalidate_ === 'function') webCacheInvalidate_();
  PropertiesService.getScriptProperties().deleteProperty(RESET_OPERATION_KEY_);
}

function resetActionLabel_(action) {
  return ({resetAll:'RESET – Tất cả', resetClassLists:'RESET/01 – Xóa danh sách lớp', resetCurricula:'RESET/02 – Xóa chương trình đào tạo', resetAttendance:'RESET/03 – Xóa điểm danh', resetGrades:'RESET/05 – Xóa bảng điểm', resetStatistics:'RESET/04 – Xóa thống kê', resetConduct:'RESET/06 – Xóa rèn luyện', resetPhotos:'RESET/07 – Xóa hình ảnh', changePassword:'Thay đổi mật khẩu RESET'})[action] || 'RESET';
}

function resetOperationMessage_(state) {
  const label = resetActionLabel_(state.action);
  if (state.status !== 'running') return label + '\n' + (state.message || (state.status === 'done' ? 'Đã hoàn tất.' : 'Đã dừng do lỗi.'));
  if (state.phase === 'trash') return label + '\nĐang xóa tệp cũ: ' + (state.trashedFileIds || []).length + '/' + (state.oldFileIds || []).length + ' tệp.';
  const item = (state.classes || [])[state.nextIndex];
  const target = item ? 'Lớp: ' + item.ID_LOP : ((state.curriculaIds || [])[state.nextIndex] ? 'Nghề: ' + state.curriculaIds[state.nextIndex] : '');
  return label + '\nĐã hoàn thành: ' + (state.completed || 0) + '/' + state.total + '.\n' + (target ? 'Đang tạo lại – ' + target : 'Đang hoàn tất lượt RESET.');
}

function resetOperationPending_(state, message) {
  return {
    pending: true,
    action: state.action,
    total: state.total,
    completed: state.completed || 0,
    message: (message ? message + '\n' : '') + resetOperationMessage_(state)
  };
}

function resetOperationSchedule_() {
  resetOperationCleanupLegacyTriggers_();
  const exists = ScriptApp.getProjectTriggers().some(function(trigger) {
    return trigger.getHandlerFunction() === RESET_OPERATION_HANDLER_;
  });
  if (!exists) ScriptApp.newTrigger(RESET_OPERATION_HANDLER_).timeBased().everyMinutes(1).create();
}

function resetOperationCleanupTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    const handler = trigger.getHandlerFunction();
    if (handler === RESET_OPERATION_HANDLER_ || handler === RESET_OPERATION_LEGACY_HANDLER_) {
      ScriptApp.deleteTrigger(trigger);
    }
  });
}

function resetOperationCleanupLegacyTriggers_() {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === RESET_OPERATION_LEGACY_HANDLER_) {
      ScriptApp.deleteTrigger(trigger);
      removed++;
    }
  });
  return removed;
}

// Trigger từ phiên bản cũ chỉ tự gỡ; không tiếp tục RESET hoặc đổi trạng thái.
function resetLongOperationWorker_() {
  return resetOperationCleanupLegacyTriggers_();
}

function resetClassListsStart_() {
  return resetOperationStartLocked_(resetClassListsStart_Unlocked_);
}

function resetClassListsStart_Unlocked_() {
  const running = resetOperationRead_();
  if (running && running.status === 'running') return resetOperationPending_(running, 'Đang có một lượt RESET khác chạy.');

  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const destination = classListUnique_(root.getFoldersByName(appConfig_().folders.rosters), appConfig_().folders.rosters);
  const template = settingsTemplateFile_('roster');
  const infoFile = classListUnique_(root.getFilesByName('INFO'), 'INFO');
  if (infoFile.getId() !== WEB_APP_INFO_ID_) throw new Error('INFO không trùng tệp đã xác minh.');
  if (template.getMimeType() !== MimeType.GOOGLE_SHEETS) throw new Error('Mẫu phải là Google Trang tính.');
  const sheet = SpreadsheetApp.openById(infoFile.getId()).getSheetByName('INFO');
  if (!sheet) throw new Error('Không có trang INFO.');
  const classes = classListReadRows_(sheet.getDataRange().getDisplayValues(), []);
  SpreadsheetApp.openById(template.getId()).getSheets();
  const oldFileIds = [];
  const files = destination.getFiles();
  while (files.hasNext()) oldFileIds.push(files.next().getId());

  const state = {
    action: 'resetClassLists', title: 'Xóa danh sách lớp', status: 'running', phase: 'trash',
    total: classes.length, completed: 0, nextIndex: 0, classes: classes,
    destinationId: destination.getId(), templateId: template.getId(),
    oldFileIds: oldFileIds, trashedFileIds: [], createdFileIds: [], currentFileId: ''
  };
  resetOperationClear_();
  resetOperationWrite_(state);
  try { resetOperationSchedule_(); } catch (error) { resetOperationClear_(); throw error; }
  return resetOperationPending_(state);
}

function resetAttendanceStart_() {
  return resetOperationStartLocked_(resetAttendanceStart_Unlocked_);
}

function resetAttendanceStart_Unlocked_() {
  const running = resetOperationRead_();
  if (running && running.status === 'running') return resetOperationPending_(running, 'Đang có một lượt RESET khác chạy.');

  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const destination = classListUnique_(root.getFoldersByName(appConfig_().folders.attendance), appConfig_().folders.attendance);
  const rosterFolder = classListUnique_(root.getFoldersByName(appConfig_().folders.rosters), appConfig_().folders.rosters);
  const templateFile = settingsTemplateFile_('attendance');
  const infoFile = classListUnique_(root.getFilesByName('INFO'), 'INFO');
  if (infoFile.getId() !== WEB_APP_INFO_ID_) throw new Error('INFO không trùng tệp đã xác minh.');
  if (templateFile.getMimeType() !== MimeType.GOOGLE_SHEETS) throw new Error('Mẫu 02 - Diem Danh phải là Google Trang tính.');

  const infoBook = SpreadsheetApp.openById(infoFile.getId());
  const infoSheet = infoBook.getSheetByName('INFO');
  if (!infoSheet) throw new Error('Không có trang INFO.');
  const classes = classListReadRows_(infoSheet.getDataRange().getDisplayValues(), []);
  const templateBook = SpreadsheetApp.openById(templateFile.getId());
  const templateSheet = templateBook.getSheetByName('Thang X');
  if (!templateSheet) throw new Error('Mẫu không có sheet Thang X.');
  if (templateSheet.getMaxColumns() < 66 || templateSheet.getMaxRows() < 9) throw new Error('Sheet Thang X không đủ cấu trúc cột ngày hoặc hàng học sinh.');

  // Đọc hết đầu vào trước khi chuyển bất kỳ tệp nào vào thùng rác.
  classes.forEach(function(item) { attendanceReadRoster_(rosterFolder, item.ID_LOP, true); });
  const timezone = infoBook.getSpreadsheetTimeZone();
  const currentYear = Number(Utilities.formatDate(new Date(), timezone || Session.getScriptTimeZone(), 'yyyy'));
  const oldFileIds = [];
  const existingFiles = destination.getFiles();
  while (existingFiles.hasNext()) oldFileIds.push(existingFiles.next().getId());
  const state = {
    action: 'resetAttendance', title: 'Xóa điểm danh', status: 'running', phase: 'trash',
    total: classes.length, completed: 0, nextIndex: 0, classes: classes,
    destinationId: destination.getId(), rosterFolderId: rosterFolder.getId(),
    templateId: templateFile.getId(), infoId: infoFile.getId(), currentYear: currentYear,
    oldFileIds: oldFileIds, trashedFileIds: [], createdFileIds: [], currentFileId: ''
  };
  resetOperationClear_();
  resetOperationWrite_(state);
  try { resetOperationSchedule_(); } catch (error) { resetOperationClear_(); throw error; }
  return resetOperationPending_(state);
}

function resetOperationWorker_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  let state;
  try {
    state = resetOperationRead_();
    if (!state || state.status !== 'running') return;
    if (state.phase === 'trash') {
      resetOperationTrashStep_(state);
    } else if (state.phase === 'create') {
      resetOperationCreateStep_(state);
    }
  } catch (error) {
    if (state) resetOperationFail_(state, error);
  } finally {
    lock.releaseLock();
  }
}

function resetOperationTrashStep_(state) {
  state.oldFileIds.forEach(function(id) {
    if (state.trashedFileIds.indexOf(id) >= 0) return;
    resetDriveAction_('Chuyển tệp cũ vào thùng rác', id, function() {
      DriveApp.getFileById(id).setTrashed(true);
    });
    state.trashedFileIds.push(id);
    resetOperationWrite_(state);
  });
  state.phase = 'create';
  resetOperationWrite_(state);
}

function resetDriveAction_(action, target, callback) {
  try { return callback(); }
  catch (error) {
    const detail = error && error.message ? error.message : String(error);
    throw new Error(action + ' [' + target + ']: ' + detail +
      '\nHãy dùng tài khoản có quyền sửa thư mục đích, quyền sao chép mẫu và quyền chuyển tệp cũ vào thùng rác. Nếu tệp thuộc tài khoản khác, cần chủ sở hữu cấp quyền hoặc tự chuyển tệp đó ra khỏi thư mục RESET.');
  }
}

function resetOperationCreateStep_(state) {
  // Nếu lần chạy trước bị cắt giữa chừng, bỏ bản sao dở và tạo lại nguyên tệp đó.
  if (state.currentFileId) {
    resetDriveAction_('Dọn bản sao chưa hoàn tất', state.currentFileId, function() {
      DriveApp.getFileById(state.currentFileId).setTrashed(true);
    });
    state.currentFileId = '';
    resetOperationWrite_(state);
  }
  if (state.nextIndex >= state.total) {
    state.status = 'done';
    state.phase = 'done';
    state.completed = state.total;
    state.message = 'Đã chuyển ' + state.trashedFileIds.length + ' tệp cũ vào thùng rác và tạo ' + state.total + ' tệp mới.';
    if (state.warnings && state.warnings.length) state.message += '\nCẢNH BÁO: Phát hiện mã môn học trùng (đã tạo sheet riêng):\n' + state.warnings.join('\n');
    resetOperationWrite_(state);
    resetOperationCleanupTriggers_();
    return;
  }
  if (state.action === 'resetClassLists') resetClassListsCreateOne_(state);
  else if (state.action === 'resetAttendance') resetAttendanceCreateOne_(state);
  else if (state.action === 'resetGrades') resetGradesCreateOne_(state);
  else if (state.action === 'resetStatistics') resetStatisticsCreateOne_(state);
  else if (state.action === 'resetCurricula') resetCurriculaCreateOne_(state);
  else throw new Error('Loại RESET không hợp lệ.');
}

function resetClassListsCreateOne_(state) {
  const item = state.classes[state.nextIndex];
  const template = DriveApp.getFileById(state.templateId);
  const destination = DriveApp.getFolderById(state.destinationId);
  const file = template.makeCopy(item.ID_LOP, destination);
  state.createdFileIds.push(file.getId());
  state.currentFileId = file.getId();
  resetOperationWrite_(state);
  file.setDescription(JSON.stringify(item));
  const book = SpreadsheetApp.openById(file.getId());
  book.getSheets().forEach(function(tab) {
    Object.keys(item).filter(function(key) { return key.indexOf('ID_') === 0; }).forEach(function(key) {
      tab.createTextFinder('<' + key + '>').matchCase(true)
        .useRegularExpression(false).replaceAllWith(item[key]);
    });
    webInitializeRosterProfile_(tab);
  });
  SpreadsheetApp.flush();
  state.completed = ++state.nextIndex;
  state.currentFileId = '';
  state.message = 'Đã xử lý ' + state.completed + '/' + state.total + ' danh sách lớp.';
  resetOperationWrite_(state);
}

function resetAttendanceCreateOne_(state) {
  const item = state.classes[state.nextIndex];
  const rosterFolder = DriveApp.getFolderById(state.rosterFolderId);
  const students = attendanceReadRoster_(rosterFolder, item.ID_LOP, true);
  const months = attendanceMonths_(state.currentYear);
  const templateFile = DriveApp.getFileById(state.templateId);
  const destination = DriveApp.getFolderById(state.destinationId);
  const file = templateFile.makeCopy(item.ID_LOP, destination);
  state.createdFileIds.push(file.getId());
  state.currentFileId = file.getId();
  resetOperationWrite_(state);
  file.setDescription(JSON.stringify(item));
  const book = SpreadsheetApp.openById(file.getId());
  const baseSheet = book.getSheetByName('Thang X');
  if (!baseSheet) throw new Error('Tệp ' + item.ID_LOP + ' không có sheet Thang X.');
  book.getSheets().forEach(function(sheet) {
    if (sheet.getSheetId() !== baseSheet.getSheetId()) book.deleteSheet(sheet);
  });
  baseSheet.setName(months[0].name);
  for (let index = 1; index < months.length; index++) baseSheet.copyTo(book).setName(months[index].name);
  if (book.getSheets().length !== 12) throw new Error('Tệp ' + item.ID_LOP + ' không tạo đủ 12 sheet điểm danh.');
  months.forEach(function(month) {
    const sheet = book.getSheetByName(month.name);
    if (!sheet) throw new Error('Thiếu sheet ' + month.name + ' của lớp ' + item.ID_LOP + '.');
    attendanceApplyMonth_(sheet, month, students);
  });
  book.setActiveSheet(book.getSheetByName('T8'));
  SpreadsheetApp.flush();
  state.completed = ++state.nextIndex;
  state.currentFileId = '';
  state.message = 'Đã xử lý ' + state.completed + '/' + state.total + ' lớp điểm danh.';
  resetOperationWrite_(state);
}

function resetOperationFail_(state, error) {
  const recoveryErrors = [];
  (state.createdFileIds || []).forEach(function(id) {
    try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { recoveryErrors.push(id); }
  });
  (state.trashedFileIds || []).forEach(function(id) {
    try { DriveApp.getFileById(id).setTrashed(false); } catch (e) { recoveryErrors.push(id); }
  });
  state.status = 'error';
  state.phase = 'error';
  state.message = 'RESET không hoàn tất: ' + (error && error.message ? error.message : error);
  state.message += recoveryErrors.length
    ? '\nCần kiểm tra thủ công các tệp: ' + recoveryErrors.join(', ')
    : '\nCác thay đổi chưa hoàn tất đã được hoàn tác.';
  state.error = String(error && error.message ? error.message : error);
  resetOperationWrite_(state);
  resetOperationCleanupTriggers_();
}

function resetGrades_() { return resetGradesStart_(); }
function resetStatistics_() { return resetStatisticsStart_(); }
function resetConduct_() { resetNotice_('Xóa rèn luyện'); }
function resetCurricula_() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Xóa chương trình đào tạo',
      'Chuyển tất cả tệp trong 02-ChuongTrinhDaoTao vào thùng rác và tạo lại chương trình theo từng cặp ID_LOP – ID_NGHE trong INFO?',
      ui.ButtonSet.YES_NO) !== ui.Button.YES) return 'Đã hủy RESET.';
  return resetCurriculaStart_();
}

function curriculaReadIds_(values) {
  const headers = (values[0] || []).map(function(value) { return String(value).trim(); });
  const index = headers.indexOf('ID_NGHE');
  if (index < 0 || headers.lastIndexOf('ID_NGHE') !== index) throw new Error('Thiếu hoặc trùng cột ID_NGHE.');
  const seen = Object.create(null);
  const ids = [];
  values.slice(1).forEach(function(row) {
    const id = String(row[index] == null ? '' : row[index]).trim();
    if (!id || seen[id]) return;
    if (id.length > 100 || /[\\\/\?\*\[\]:]/.test(id)) throw new Error('ID_NGHE không hợp lệ để đặt tên sheet: ' + id);
    seen[id] = true;
    ids.push(id);
  });
  if (!ids.length) throw new Error('INFO chưa có nghề; không xóa dữ liệu.');
  return ids;
}

function curriculaReadPairs_(values) {
  const headers = (values[0] || []).map(function(value) { return String(value).trim(); });
  const columns = ['ID_LOP', 'ID_NGHE'].map(function(name) {
    const index = headers.indexOf(name);
    if (index < 0 || headers.lastIndexOf(name) !== index) throw new Error('Thiếu hoặc trùng cột ' + name + '.');
    return index;
  });
  const seen = Object.create(null), pairs = [];
  values.slice(1).forEach(function(row, offset) {
    const classId = String(row[columns[0]] == null ? '' : row[columns[0]]).trim();
    const profession = String(row[columns[1]] == null ? '' : row[columns[1]]).trim();
    if (!classId) { if (profession) throw new Error('INFO dòng ' + (offset + 2) + ' thiếu ID_LOP; không xóa dữ liệu.'); return; }
    if (!profession) return;
    if (profession.length > 100 || /[\\\/\?\*\[\]:]/.test(profession)) throw new Error('ID_NGHE không hợp lệ để đặt tên sheet: ' + profession);
    const key = JSON.stringify([classId, profession]);
    if (seen[key]) return;
    seen[key] = true;
    pairs.push({ID_LOP: classId, ID_NGHE: profession});
  });
  values.slice(1).forEach(function(row) {
    const classId = String(row[columns[0]] || '').trim();
    if (classId && !pairs.some(function(pair) { return pair.ID_LOP === classId; })) throw new Error('Lớp ' + classId + ' thiếu ID_NGHE; không xóa dữ liệu.');
  });
  if (!pairs.length) throw new Error('INFO chưa có lớp/nghề; không xóa dữ liệu.');
  return pairs;
}

function curriculaFileFor_(folder, classId, profession) {
  const name = classId + ' – ' + profession;
  const exact = folder.getFilesByName(name);
  if (exact.hasNext()) {
    const file = exact.next();
    if (exact.hasNext()) throw new Error('Trùng chương trình đào tạo: ' + name);
    if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) throw new Error('Chương trình phải là Google Trang tính: ' + name);
    return file;
  }
  // Compatibility with existing profession-wide files until RESET/02 is run.
  const files = folder.getFiles(), matches = [];
  const normalize = function(value) { return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  const wanted = normalize(profession);
  while (files.hasNext()) {
    const file = files.next();
    if (file.getMimeType() === MimeType.GOOGLE_SHEETS && normalize(file.getName().replace(/^CTDT/i, '')) === wanted) matches.push(file);
  }
  if (matches.length !== 1) throw new Error('Không tìm thấy duy nhất chương trình đào tạo ' + name + '. Hãy kiểm tra RESET/02.');
  return matches[0];
}

function resetCurriculaStart_() {
  return resetOperationStartLocked_(resetCurriculaStart_Unlocked_);
}

function resetCurriculaStart_Unlocked_() {
  const running = resetOperationRead_();
  if (running && running.status === 'running') return resetOperationPending_(running, 'Đang có một lượt RESET khác chạy.');
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const destination = classListUnique_(root.getFoldersByName(appConfig_().folders.curricula), appConfig_().folders.curricula);
  const template = settingsTemplateFile_('curricula');
  const info = classListUnique_(root.getFilesByName('INFO'), 'INFO');
  if (info.getId() !== WEB_APP_INFO_ID_) throw new Error('INFO không trùng tệp đã xác minh.');
  if (template.getMimeType() !== MimeType.GOOGLE_SHEETS) throw new Error('Mẫu phải là Google Trang tính.');
  const infoSheet = SpreadsheetApp.openById(info.getId()).getSheetByName('INFO');
  if (!infoSheet) throw new Error('Không có trang INFO.');
  const values = infoSheet.getDataRange().getDisplayValues();
  const ids = curriculaReadIds_(values);
  const pairs = curriculaReadPairs_(values);
  if (SpreadsheetApp.openById(template.getId()).getSheets().length !== 1) throw new Error('Mẫu chương trình đào tạo phải có đúng một sheet.');
  const oldFileIds = [];
  const files = destination.getFiles();
  while (files.hasNext()) oldFileIds.push(files.next().getId());
  const state = {
    action: 'resetCurricula', title: 'Xóa chương trình đào tạo', status: 'running', phase: 'trash',
    total: pairs.length, completed: 0, nextIndex: 0, classes: pairs, curriculaIds: ids,
    destinationId: destination.getId(), templateId: template.getId(),
    oldFileIds: oldFileIds, trashedFileIds: [], createdFileIds: [], currentFileId: ''
  };
  resetOperationClear_();
  resetOperationWrite_(state);
  try { resetOperationSchedule_(); } catch (error) { resetOperationClear_(); throw error; }
  return resetOperationPending_(state, 'Tìm thấy ' + ids.length + ' nghề duy nhất, ' + pairs.length + ' cặp lớp/nghề. Đang tạo lại chương trình đào tạo.');
}

function resetCurriculaCreateOne_(state) {
  const item = (state.classes || [])[state.nextIndex];
  const id = item ? item.ID_NGHE : state.curriculaIds[state.nextIndex];
  const name = item ? item.ID_LOP + ' – ' + id : 'CTDT – ' + id;
  const file = DriveApp.getFileById(state.templateId).makeCopy(name, DriveApp.getFolderById(state.destinationId));
  state.createdFileIds.push(file.getId());
  state.currentFileId = file.getId();
  resetOperationWrite_(state);
  const sheets = SpreadsheetApp.openById(file.getId()).getSheets();
  if (sheets.length !== 1) throw new Error('Mẫu chương trình đào tạo phải có đúng một sheet.');
  sheets[0].setName(id);
  SpreadsheetApp.flush();
  state.completed = ++state.nextIndex;
  state.currentFileId = '';
  state.message = 'Đã tạo ' + state.completed + '/' + state.total + ' chương trình đào tạo.';
  resetOperationWrite_(state);
}
function resetPhotos_() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Xóa hình ảnh',
      'Xóa tất cả thư mục con trong 07-HinhAnh và tạo lại thư mục theo ID_LOP trong INFO?',
      ui.ButtonSet.YES_NO) !== ui.Button.YES) return 'Đã hủy RESET.';
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Đang có thao tác khác. Vui lòng thử lại sau.');
  try {
    const state = resetOperationRead_();
    if (state && state.status === 'running') throw new Error('Đang có lượt RESET chạy. Vui lòng chờ hoàn tất.');
    const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
    const destination = classListUnique_(root.getFoldersByName(appConfig_().folders.photos), appConfig_().folders.photos);
    const info = classListUnique_(root.getFilesByName('INFO'), 'INFO');
    if (info.getId() !== WEB_APP_INFO_ID_) throw new Error('INFO không trùng tệp đã xác minh.');
    const sheet = SpreadsheetApp.openById(info.getId()).getSheetByName('INFO');
    if (!sheet) throw new Error('Không có trang INFO.');
    const classes = classListReadRows_(sheet.getDataRange().getDisplayValues(), []);
    const folders = destination.getFolders();
    let removed = 0;
    while (folders.hasNext()) { folders.next().setTrashed(true); removed++; }
    classes.forEach(function(item) {
      destination.createFolder(item.ID_LOP).setDescription(JSON.stringify(item));
    });
    return 'Đã chuyển ' + removed + ' thư mục cũ vào thùng rác và tạo ' + classes.length + ' thư mục lớp trong 07-HinhAnh.';
  } finally { lock.releaseLock(); }
}

function resetNotice_(title) {
  const ui = SpreadsheetApp.getUi();
  ui.alert(title, 'Chức năng xử lý sẽ được bổ sung theo yêu cầu tiếp theo. Chưa có dữ liệu nào bị xóa.', ui.ButtonSet.OK);
}

// Cài đặt kế thừa mẫu cũ, dùng INFO và các thư mục của năm học hiện tại.
function settingsColumn_(headers, aliases, label) {
  const keys = aliases.map(webNormalizeKey_), matches = [];
  headers.forEach(function(header, index) {
    if (keys.indexOf(webNormalizeKey_(header)) >= 0) matches.push(index);
  });
  if (matches.length !== 1) throw new Error('Thiếu hoặc trùng cột ' + label + '.');
  return matches[0];
}

/** Chỉ cho ghi tệp thực sự nằm trong thư mục năm học đã cho phép. */
function settingsAssertFileInRoot_(fileOrId) {
  const file = typeof fileOrId === 'string' ? DriveApp.getFileById(fileOrId) : fileOrId;
  if (!file || file.isTrashed()) throw new Error('Tệp không tồn tại hoặc đã ở trong thùng rác.');
  const pending = [{item: file, depth: 0}], visited = {};
  while (pending.length) {
    const current = pending.shift();
    const parents = current.item.getParents();
    while (parents.hasNext()) {
      const parent = parents.next(), id = parent.getId();
      if (id === WEB_APP_ROOT_ID_) return file;
      if (!visited[id] && current.depth < 20) {
        visited[id] = true;
        pending.push({item: parent, depth: current.depth + 1});
      }
    }
  }
  throw new Error('Tệp nằm ngoài thư mục năm học được phép. Không thay đổi dữ liệu.');
}

function settingsReadRoster_(className) {
  const clean = String(className || '').trim();
  if (!clean) throw new Error('Vui lòng chọn lớp.');
  const file = webClassFile_(appConfig_().folders.rosters, clean, 'danh sách lớp ' + clean);
  const book = SpreadsheetApp.openById(file.getId());
  const source = classRosterSource_(book, ['STT', 'HoVaTen'], clean);
  return {file: file, sheet: source.sheet, values: source.values, columns: source.columns, className: clean};
}

function settingsPhotoStudent_(data, payload) {
  const p = payload || {}, stt = String(p.studentSTT || '').trim(), name = String(p.studentName || '').trim();
  if (!stt && !name) throw new Error('Chưa xác định được học sinh.');
  const matches = [];
  data.values.slice(1).forEach(function(row, index) {
    const rowSTT = String(row[data.columns.STT] || '').trim();
    const rowName = String(row[data.columns.HoVaTen] || '').trim();
    if (rowName && (!stt || rowSTT === stt) && (!name || rowName.normalize('NFC') === name.normalize('NFC'))) {
      matches.push({row: index + 2, STT: rowSTT, HoVaTen: rowName});
    }
  });
  if (matches.length !== 1) throw new Error('Thông tin học sinh đã thay đổi hoặc bị trùng. Hãy chọn lại lớp.');
  return matches[0];
}

function settingsPhotoFolder_(className, create) {
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const imageRoot = classListUnique_(root.getFoldersByName(appConfig_().folders.photos), appConfig_().folders.photos);
  const folders = imageRoot.getFoldersByName(className);
  if (!folders.hasNext()) return create ? imageRoot.createFolder(className) : null;
  const folder = folders.next();
  if (folders.hasNext()) throw new Error('Trùng thư mục ảnh lớp ' + className + '.');
  return folder;
}

function settingsPhotoNameKey_(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/Đ/g, 'D').replace(/đ/g, 'd').toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function settingsPhotoSttKey_(value) {
  const text = String(value || '').trim();
  if (!/^\d+$/.test(text)) return text;
  return text.replace(/^0+(?=\d)/, '');
}

function settingsPhotoStudentKey_(stt, name) {
  const number = settingsPhotoSttKey_(stt), studentName = settingsPhotoNameKey_(name);
  return number && studentName ? number + '|' + studentName : '';
}

function settingsPhotoFilenameKey_(fileName) {
  const stem = String(fileName || '').replace(/\.[^.]+$/, '');
  const match = stem.match(/^\s*(\d+)\s*[-–—]\s*(.*?)\s*$/);
  return match ? settingsPhotoStudentKey_(match[1], match[2]) : '';
}

function settingsPhotoIndex_(classFolder) {
  const index = Object.create(null);
  if (!classFolder) return index;
  const files = classFolder.getFiles();
  while (files.hasNext()) {
    const file = files.next(), mime = String(file.getMimeType() || '');
    if (file.isTrashed() || !/^image\//i.test(mime)) continue;
    const key = settingsPhotoFilenameKey_(file.getName());
    if (!key) continue;
    if (!index[key]) index[key] = [];
    index[key].push(file);
  }
  Object.keys(index).forEach(function(key) {
    index[key].sort(function(left, right) {
      const difference = right.getLastUpdated().getTime() - left.getLastUpdated().getTime();
      return difference || String(left.getId()).localeCompare(String(right.getId()));
    });
  });
  return index;
}

function settingsPhotoCandidates_(index, student) {
  const key = settingsPhotoStudentKey_(student && student.STT, student && student.HoVaTen);
  return key && index[key] ? index[key] : [];
}

function settingsPhotoFile_(fileId, classFolder) {
  const id = String(fileId || '').trim();
  if (!/^[a-zA-Z0-9_-]{20,}$/.test(id) || !classFolder) throw new Error('Không tìm thấy ảnh đúng tên trong thư mục lớp.');
  const file = DriveApp.getFileById(id), parents = file.getParents();
  let inClass = false;
  while (parents.hasNext()) if (parents.next().getId() === classFolder.getId()) inClass = true;
  if (!inClass || file.isTrashed() || !/^image\//i.test(file.getMimeType())) {
    throw new Error('Ảnh không còn trong thư mục ảnh của lớp.');
  }
  return file;
}

function getAvatarClassData(className) {
  const data = settingsReadRoster_(className), folder = settingsPhotoFolder_(data.className, false);
  const index = settingsPhotoIndex_(folder);
  const students = data.values.slice(1).filter(function(row) { return String(row[data.columns.HoVaTen] || '').trim(); }).map(function(row) {
    const student = {STT: String(row[data.columns.STT] || '').trim(), HoVaTen: String(row[data.columns.HoVaTen] || '').trim()};
    const matches = settingsPhotoCandidates_(index, student);
    return {STT: student.STT, HoVaTen: student.HoVaTen, PhotoFileId: matches.length ? matches[0].getId() : '',
      PhotoDuplicateCount: matches.length, PhotoExists: matches.length > 0};
  });
  return {className: data.className, students: students};
}

function settingsPhotoData_(data, payload, folder) {
  const student = settingsPhotoStudent_(data, payload), matches = settingsPhotoCandidates_(settingsPhotoIndex_(folder), student);
  if (!matches.length) throw new Error('Không tìm thấy ảnh có tên khớp học sinh trong thư mục lớp.');
  const file = settingsPhotoFile_(matches[0].getId(), folder);
  const blob = file.getBlob(), bytes = blob.getBytes(), mime = String(blob.getContentType() || '');
  if (!/^image\//i.test(mime) || bytes.length > 2 * 1024 * 1024) throw new Error('Ảnh phải đúng định dạng và không vượt quá 2 MB.');
  return {ok: true, studentSTT: student.STT, studentName: student.HoVaTen, photoFileId: file.getId(),
    photoDataUrl: 'data:' + mime + ';base64,' + Utilities.base64Encode(bytes)};
}

function getStudentProfilePhotoData(payload) {
  const data = settingsReadRoster_(payload && payload.className);
  return settingsPhotoData_(data, payload, settingsPhotoFolder_(data.className, false));
}

function getStudentProfilePhotosData(payload) {
  const p = payload || {}, requested = Array.isArray(p.students) ? p.students.slice(0, 3) : [];
  if (!requested.length) return {ok: true, photos: []};
  const data = settingsReadRoster_(p.className), folder = settingsPhotoFolder_(data.className, false), photos = [];
  const index = settingsPhotoIndex_(folder);
  requested.forEach(function(ref) {
    try {
      const student = settingsPhotoStudent_(data, ref), matches = settingsPhotoCandidates_(index, student);
      if (!matches.length) return;
      const file = settingsPhotoFile_(matches[0].getId(), folder), blob = file.getBlob();
      const bytes = blob.getBytes(), mime = String(blob.getContentType() || '');
      if (!/^image\//i.test(mime) || bytes.length > 2 * 1024 * 1024) return;
      photos.push({ok: true, studentSTT: student.STT, studentName: student.HoVaTen, photoFileId: file.getId(),
        photoDataUrl: 'data:' + mime + ';base64,' + Utilities.base64Encode(bytes)});
    } catch (error) { /* Một ảnh lỗi không chặn những ảnh còn lại. */ }
  });
  return {ok: true, photos: photos};
}

function settingsCheckOriginalPhoto_(payload, currentPhoto) {
  if (Object.prototype.hasOwnProperty.call(payload, 'originalPhotoId') &&
      String(payload.originalPhotoId || '').trim() !== String(currentPhoto ? currentPhoto.getId() : '')) {
    throw new Error('Ảnh đã thay đổi ở nơi khác. Hãy chọn lại lớp trước khi lưu hoặc xóa.');
  }
}

function saveStudentProfilePhoto(payload) {
  const p = payload || {}, encoded = String(p.photoDataUrl || '');
  if (encoded.length > 2800000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error('Ảnh phải là JPEG không quá 2 MB.');
  const bytes = Utilities.base64Decode(encoded.split(',')[1]);
  if (bytes.length > 2 * 1024 * 1024 || bytes.length < 4 || (bytes[0] & 255) !== 255 || (bytes[1] & 255) !== 216 || (bytes[2] & 255) !== 255) {
    throw new Error('Dữ liệu ảnh JPEG không hợp lệ hoặc vượt quá 2 MB.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const data = settingsReadRoster_(p.className), student = settingsPhotoStudent_(data, p);
    settingsAssertFileInRoot_(data.file);
    const state = resetOperationRead_();
    if (state && state.status === 'running') throw new Error('Đang có lượt RESET chạy. Vui lòng chờ hoàn tất.');
    const folder = settingsPhotoFolder_(data.className, true);
    const oldFiles = settingsPhotoCandidates_(settingsPhotoIndex_(folder), student);
    settingsCheckOriginalPhoto_(p, oldFiles.length ? oldFiles[0] : null);
    const cleanName = student.HoVaTen.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/g, 'D').replace(/đ/g, 'd').replace(/[\\/:*?"<>|]/g, '');
    const fileName = student.STT.padStart(3, '0') + ' - ' + cleanName + '.jpg';
    const newFile = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', fileName));
    let warning = '';
    oldFiles.forEach(function(file) {
      try { file.setTrashed(true); }
      catch (error) { warning = 'Ảnh mới đã lưu; một ảnh trùng tên cũ chưa thể chuyển vào thùng rác.'; }
    });
    return {ok: true, className: data.className, studentSTT: student.STT, studentName: student.HoVaTen,
      photoFileId: newFile.getId(), photoDuplicateCount: 1, warning: warning};
  } finally { lock.releaseLock(); }
}

function deleteStudentProfilePhoto(payload) {
  const p = payload || {}, lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const data = settingsReadRoster_(p.className), student = settingsPhotoStudent_(data, p);
    settingsAssertFileInRoot_(data.file);
    const state = resetOperationRead_();
    if (state && state.status === 'running') throw new Error('Đang có lượt RESET chạy. Vui lòng chờ hoàn tất.');
    const folder = settingsPhotoFolder_(data.className, false), matches = settingsPhotoCandidates_(settingsPhotoIndex_(folder), student);
    const currentPhoto = matches.length ? matches[0] : null;
    settingsCheckOriginalPhoto_(p, currentPhoto);
    if (!matches.length) return {ok: true, className: data.className, studentSTT: student.STT,
      studentName: student.HoVaTen, photoFileId: '', driveFileTrashed: false};
    const trashed = [];
    try {
      matches.forEach(function(file) {
        settingsAssertFileInRoot_(file);
        file.setTrashed(true);
        trashed.push(file);
      });
    } catch (error) {
      trashed.forEach(function(file) { try { file.setTrashed(false); } catch (restoreError) {} });
      throw error;
    }
    return {ok: true, className: data.className, studentSTT: student.STT, studentName: student.HoVaTen,
      photoFileId: '', driveFileTrashed: true};
  } finally { lock.releaseLock(); }
}

// Giữ giao ước mẫu: columns = [khoa, lớp, Zalo, tháng 1..12].
function readImportInfo_() {
  const sheet = webSheetByName_(SpreadsheetApp.openById(WEB_APP_INFO_ID_), 'INFO');
  const values = sheet.getDataRange().getDisplayValues(), headers = values[0] || [];
  const columns = [settingsColumn_(headers, ['ID_KHOA'], 'ID_KHOA'),
    settingsColumn_(headers, ['ID_LOP', 'LOP'], 'ID_LOP'),
    settingsColumn_(headers, ['ID_ZALO', 'ID_ZALO_DIEM_DANH'], 'ID_ZALO')];
  for (let month = 1; month <= 12; month++) columns.push(settingsColumn_(headers, ['ID_T' + month, 'THANG_' + month], 'ID_T' + month));
  return {sheet: sheet, values: values, columns: columns};
}

function getImportLinkCatalog() {
  const data = readImportInfo_(), seen = {};
  return data.values.slice(1).filter(function(row) {
    return String(row[data.columns[0]] || '').trim() && String(row[data.columns[1]] || '').trim();
  }).map(function(row) {
    const department = String(row[data.columns[0]] || '').trim(), className = String(row[data.columns[1]] || '').trim();
    const key = JSON.stringify([department, className]);
    if (seen[key]) throw new Error('Trùng cặp khoa/lớp trong INFO: ' + department + ' / ' + className + '.');
    seen[key] = true;
    return {department: department, className: className};
  });
}

function findImportLinkRow_(data, selection) {
  if (!selection || typeof selection.department !== 'string' || typeof selection.className !== 'string' || !selection.department.trim() || !selection.className.trim()) throw new Error('Vui lòng chọn khoa và lớp.');
  const matches = [];
  data.values.forEach(function(row, index) {
    if (index && String(row[data.columns[0]] || '').trim() === selection.department.trim() &&
        String(row[data.columns[1]] || '').trim() === selection.className.trim()) matches.push(index + 1);
  });
  if (matches.length !== 1) throw new Error('Không xác định được duy nhất lớp trong INFO. Hãy tải lại danh sách.');
  return matches[0];
}

function readImportLinksAtRow_(data, row) {
  return data.columns.slice(2).map(function(column) {
    const cell = data.sheet.getRange(row, column + 1), rich = cell.getRichTextValue(), formula = cell.getFormula();
    const match = formula && formula.match(/^=HYPERLINK\(\s*"([^"]+)"/i);
    return String((rich && rich.getLinkUrl()) || (match && match[1]) || cell.getDisplayValue() || '').trim();
  });
}

function getImportLinks(selection) {
  const data = readImportInfo_(), row = findImportLinkRow_(data, selection);
  return {department: selection.department.trim(), className: selection.className.trim(), links: readImportLinksAtRow_(data, row)};
}

function settingsValidateImportLink_(value, month) {
  if (typeof value !== 'string') throw new Error('Link không hợp lệ.');
  const link = value.trim();
  if (!link) return '';
  const valid = month === 0 ? /^https:\/\/zalo\.me\/(?:g\/)?[A-Za-z0-9._~-]+\/?(?:[?#][^\s]*)?$/i.test(link) :
    /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]{20,}(?:[/?#][^\s]*)?$/i.test(link);
  if (link.length > 4000 || !valid) throw new Error(month ? 'Tháng ' + month + ': hãy nhập liên kết Google Trang tính đầy đủ.' : 'Zalo điểm danh: hãy nhập liên kết https://zalo.me/... hợp lệ.');
  return link;
}

function saveImportLinks(payload) {
  const p = payload || {};
  if (!Array.isArray(p.links) || p.links.length !== 13 || !Array.isArray(p.originalLinks) || p.originalLinks.length !== 13) throw new Error('Dữ liệu liên kết không đầy đủ. Hãy chọn lại lớp.');
  const links = p.links.map(settingsValidateImportLink_);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    settingsAssertFileInRoot_(WEB_APP_INFO_ID_);
    const data = readImportInfo_(), row = findImportLinkRow_(data, p), current = readImportLinksAtRow_(data, row);
    if (JSON.stringify(current) !== JSON.stringify(p.originalLinks)) throw new Error('Liên kết đã thay đổi ở nơi khác. Hãy chọn lại lớp để tải bản mới trước khi lưu.');
    // Chụp lại cả công thức/rich text trước khi ghi để có thể phục hồi khi lỗi giữa chừng.
    const changes = [], attempted = [];
    links.forEach(function(link, index) {
      if (link === current[index]) return;
      const cell = data.sheet.getRange(row, data.columns[index + 2] + 1);
      changes.push({cell: cell, value: cell.getValue(), formula: cell.getFormula(), rich: cell.getRichTextValue(), link: link});
    });
    let saved;
    try {
      changes.forEach(function(change) { attempted.push(change); change.cell.setValue(change.link); });
      if (changes.length) SpreadsheetApp.flush();
      saved = readImportLinksAtRow_(data, row);
      if (JSON.stringify(saved) !== JSON.stringify(links)) throw new Error('Kết quả đọc lại không khớp với liên kết cần lưu.');
    } catch (error) {
      let restored = true;
      attempted.slice().reverse().forEach(function(change) {
        try {
          if (change.formula) change.cell.setFormula(change.formula);
          else if (change.rich) change.cell.setRichTextValue(change.rich);
          else if (change.value === '') change.cell.clearContent();
          else change.cell.setValue(change.value);
        } catch (restoreError) { restored = false; }
      });
      try {
        if (attempted.length) SpreadsheetApp.flush();
        if (JSON.stringify(readImportLinksAtRow_(data, row)) !== JSON.stringify(current)) restored = false;
      } catch (restoreError) { restored = false; }
      throw new Error((restored ? 'Chưa lưu liên kết; đã khôi phục dữ liệu cũ.' :
        'Có thể đã lưu một phần liên kết; chưa xác minh được việc khôi phục.') +
        ' Hãy chọn lại lớp để kiểm tra dữ liệu mới nhất trước khi lưu lại. Chi tiết: ' + String(error && error.message || error).slice(0, 240));
    }
    return {department: p.department.trim(), className: p.className.trim(), links: saved};
  } finally { lock.releaseLock(); }
}

// Serialize preflight and state creation against other starts and the worker.
function resetOperationStartLocked_(start) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Đang có một lượt RESET hoặc thao tác khác đang chuẩn bị/chạy. Vui lòng thử lại sau.');
  try {
    const running = resetOperationRead_();
    if (running && running.status === 'running') return resetOperationPending_(running, 'Đang có một lượt RESET khác chạy.');
    return start();
  } finally { lock.releaseLock(); }
}
