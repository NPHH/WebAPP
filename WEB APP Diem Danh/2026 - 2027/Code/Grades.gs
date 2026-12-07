function gradesInitials_(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean).map(function(word) { return Array.from(word)[0]; }).join('').toUpperCase();
}

// Keep the curriculum code unchanged; allocate a separate key for each subject sheet.
function subjectSheetKey_(code, used) {
  let key = code, suffix = 2;
  while (used[key.toLowerCase()]) key = code + '_' + suffix++;
  if (key.length > 100) throw new Error('Tên sheet môn học vượt 100 ký tự: ' + key);
  used[key.toLowerCase()] = true;
  return key;
}

function gradesSubjects_(sheet, writeIds, sourceRows, validateOnly) {
  if (!sheet) throw new Error('Không tìm thấy sheet chương trình đào tạo. Hãy kiểm tra tên sheet phải khớp ID_NGHE trong INFO trước khi RESET/05.');
  const rows = sourceRows || sheet.getDataRange().getValues();
  const headers = (rows[0] || []).map(attendanceNormalizeHeader_);
  const field = function(name, fallback) { const i = headers.indexOf(attendanceNormalizeHeader_(name)); return i < 0 ? fallback : i; };
  const typeKey = function(value) { return attendanceNormalizeHeader_(value).replace(/đ/g, 'd').replace(/[^a-z0-9]/g, ''); };
  const typeIndex = headers.findIndex(function(header) { return typeKey(header) === 'mhmd'; }), theory = field('Lý thuyết', 6), practice = field('Thực hành', 7), exam = field('Thi', 8);
  const seen = Object.create(null), subjects = [];
  const ids = rows.slice(1).map(function(row, index) {
    const name = String(row[1] || '').trim();
    const savedId = String(row[2] == null ? '' : row[2]).trim();
    const id = savedId;
    if (name) {
      if (!id) throw new Error('Thiếu ID_MH. Hãy thực hiện RESET/04 – Xóa thống kê để tạo và kiểm tra mã trước khi RESET/05.');
      if (id.length > 100 || /[\\\/\?\*\[\]:]/.test(id) || id === 'BangDiem') throw new Error('ID_MH không hợp lệ: ' + id + ' trong ' + sheet.getName());
      const sheetKey = subjectSheetKey_(id, seen);
      const type = typeIndex < 0 ? '' : String(row[typeIndex] || '').trim();
      if (!type) throw new Error('Thiếu MH-MD của môn ' + name + ' trong ' + sheet.getName());
      subjects.push({id:sheetKey, code:id, name:name, type:type, theory:row[theory], practice:row[practice], exam:row[exam], sourceId:sheet.getParent().getId(), sourceSheet:sheet.getName(), sourceRow:index + 2});
    }
    return [name ? id : savedId];
  });
  if (!subjects.length) throw new Error('Chương trình ' + sheet.getName() + ' chưa có môn học.');
  return subjects;
}

function gradesContext_(className, subjectId) {
  const cleanClassName = String(className || '').trim(), cleanSubjectId = String(subjectId || '').trim();
  if (!cleanClassName || !cleanSubjectId) throw new Error('Hãy chọn lớp và môn học trước khi tải hoặc lưu bảng điểm.');
  const info = webInfoClass_(cleanClassName);
  const details = webCurriculumData_(info.profession, cleanClassName).subjectDetails;
  const matches = details.filter(function(subject) { return String(subject._SubjectId || '') === cleanSubjectId; });
  if (matches.length !== 1) throw new Error('Không tìm thấy duy nhất ID_MH ' + cleanSubjectId + ' trong chương trình của lớp ' + cleanClassName + '.');
  const rosterFile = webClassFile_(appConfig_().folders.rosters, cleanClassName, 'danh sách lớp ' + cleanClassName);
  const roster = classRosterSource_(SpreadsheetApp.openById(rosterFile.getId()), ['HoVaTen'], cleanClassName);
  const students = [];
  roster.values.slice(1).forEach(function(row, index) {
    const name = String(row[roster.columns.HoVaTen] || '').trim();
    if (!name) return;
    const mssv = roster.columns.MSSV < 0 ? '' : String(row[roster.columns.MSSV] || '').trim();
    const stt = roster.columns.STT < 0 ? '' : String(row[roster.columns.STT] || '').trim();
    students.push({id:mssv || stt || String(index + 1), name:name});
  });
  if (!students.length || students.length > 100) throw new Error('Sĩ số lớp phải từ 1 đến 100 học sinh để khớp bảng điểm đã tạo.');
  const gradeFile = webClassFile_(appConfig_().folders.grades, cleanClassName, 'bảng điểm lớp ' + cleanClassName);
  const book = SpreadsheetApp.openById(gradeFile.getId());
  const sheet = webSheetByName_(book, cleanSubjectId);
  return {className:cleanClassName, subjectId:cleanSubjectId, info:info, subject:matches[0], students:students, file:gradeFile, sheet:sheet};
}

function gradesFooterRow_(sheet) {
  const lastRow = Math.max(1, sheet.getLastRow());
  const labels = sheet.getRange(1, 6, lastRow, 1).getDisplayValues();
  const wanted = attendanceNormalizeHeader_('Giáo viên giảng dạy');
  const rows = [];
  labels.forEach(function(row, index) { if (attendanceNormalizeHeader_(row[0]) === wanted) rows.push(index + 1); });
  if (rows.length !== 1) throw new Error('Không xác định được dòng ký tên trong bảng điểm đã tạo.');
  return rows[0];
}

function gradesSheetStudentCount_(sheet) {
  const footerRow = gradesFooterRow_(sheet);
  // The signing-date row was added before the signature headings in the new template.
  // Keep existing grade books without that row compatible.
  const precedingLabel = attendanceNormalizeHeader_(sheet.getRange(footerRow - 1, 6).getDisplayValue());
  const hasSigningDateRow = /^ngày(?:\s|$)/.test(precedingLabel) || (typeof sheet.getDeveloperMetadata === 'function' && sheet.getDeveloperMetadata().some(function(item) { return item.getKey() === 'GRADE_PRINT_DATE_ROW' && Number(item.getValue()) === footerRow - 1; }));
  const count = footerRow - (hasSigningDateRow ? 15 : 14);
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('Số dòng học sinh của bảng điểm đã tạo không hợp lệ.');
  return count;
}

function gradesDisplaySignature_(value) {
  const text = String(value || '').trim();
  return /^<[^>]+>$/.test(text) ? '' : text;
}

function getGradeBook(className, subjectId) {
  const context = gradesContext_(className, subjectId), count = gradesSheetStudentCount_(context.sheet);
  if (count !== context.students.length) throw new Error('Sĩ số danh sách lớp không khớp bảng điểm đã tạo.');
  const scores = context.sheet.getRange(13, 4, count, 9).getValues();
  const signatureRow = gradesFooterRow_(context.sheet) + 5;
  return {
    teacher:gradesDisplaySignature_(context.sheet.getRange(signatureRow, 6).getDisplayValue()),
    departmentSigner:gradesDisplaySignature_(context.sheet.getRange(signatureRow, 2).getDisplayValue()),
    students:context.students.map(function(student, index) {
      return {id:student.id, name:student.name, scores:scores[index].map(function(value) { return value === '' || value == null ? '' : String(value); })};
    })
  };
}

function saveGradeBook(payload) {
  const p = payload || {}, context = gradesContext_(p.className, p.subjectId);
  const teacher = String(p.teacher || '').trim(), departmentSigner = String(p.departmentSigner || '').trim();
  if (!teacher || teacher.length > 150 || /^[=]/.test(teacher)) throw new Error('Hãy nhập giáo viên giảng dạy (tối đa 150 ký tự).');
  if (departmentSigner.length > 150) throw new Error('Hãy nhập tên người ký của Khoa (tối đa 150 ký tự).');
  if (!Array.isArray(p.students) || p.students.length !== context.students.length) throw new Error('Danh sách học sinh đã thay đổi. Hãy tải lại lớp trước khi lưu.');
  const values = context.students.map(function(student, index) {
    const submitted = p.students[index];
    if (!submitted || String(submitted.id || '') !== student.id || String(submitted.name || '').trim() !== student.name) throw new Error('Danh sách hoặc thứ tự học sinh đã thay đổi. Hãy tải lại lớp trước khi lưu.');
    if (!Array.isArray(submitted.scores) || submitted.scores.length !== 9) throw new Error('Dữ liệu điểm của ' + student.name + ' không đủ 9 cột.');
    return submitted.scores.map(function(value) {
      const text = String(value == null ? '' : value).trim().replace(',', '.');
      if (!text) return '';
      if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(text) || Number(text) > 10) throw new Error('Điểm phải từ 0 đến 10, tối đa 2 chữ số thập phân.');
      return Number(text);
    });
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (gradesSheetStudentCount_(context.sheet) !== context.students.length) throw new Error('Sĩ số danh sách lớp không khớp bảng điểm đã tạo.');
    const signatureRow = gradesFooterRow_(context.sheet) + 5;
    context.sheet.getRange(13, 4, values.length, 9).setValues(values);
    context.sheet.getRange(signatureRow, 2).setValue(departmentSigner);
    context.sheet.getRange(signatureRow, 6).setValue(teacher);
    SpreadsheetApp.flush();
    const savedValues = context.sheet.getRange(13, 4, values.length, 9).getValues();
    const savedTeacher = String(context.sheet.getRange(signatureRow, 6).getDisplayValue() || '').trim();
    const savedSigner = String(context.sheet.getRange(signatureRow, 2).getDisplayValue() || '').trim();
    if (JSON.stringify(savedValues) !== JSON.stringify(values) || savedTeacher !== teacher || savedSigner !== departmentSigner) throw new Error('Đọc kiểm tra sau khi lưu không khớp. Hãy tải lại bảng điểm để xác nhận dữ liệu.');
    return {saved:true, path:'05-BangDiem/' + context.className + '/' + context.subjectId, studentCount:values.length};
  } finally { lock.releaseLock(); }
}

function gradesRoster_(folder, id) {
  const file = classListUnique_(folder.getFilesByName(id), 'danh sách ' + id);
  const source = classRosterSource_(SpreadsheetApp.openById(file.getId()), ['MSSV', 'HoVaTen'], id);
  const names = [], sourceRows = [];
  source.values.slice(1).forEach(function(row, index) {
    const name = String(row[source.columns.HoVaTen] || '').trim();
    if (name) { names.push(name); sourceRows.push(index + 2); }
  });
  if (!names.length) throw new Error('Danh sách lớp ' + id + ' chưa có họ tên từ dòng 2 trong 01-DanhSach. Hãy cập nhật danh sách nguồn trước khi RESET/05.');
  names.sourceId = file.getId();
  names.sourceSheet = source.sheet.getName();
  names.sourceRows = sourceRows;
  names.sourceNameColumn = classRosterColumnLetter_(source.columns.HoVaTen);
  names.sourceIdColumn = classRosterColumnLetter_(source.columns.MSSV);
  return names;
}

function resetGradesStart_() {
  return resetOperationStartLocked_(resetGradesStart_Unlocked_);
}

function resetGradesStart_Unlocked_() {
  const running = resetOperationRead_();
  if (running && running.status === 'running') return resetOperationPending_(running);
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const folder = function(name) { return classListUnique_(root.getFoldersByName(name), name); };
  const destination = folder(appConfig_().folders.grades), roster = folder(appConfig_().folders.rosters), curricula = folder(appConfig_().folders.curricula);
  const infoBook = SpreadsheetApp.openById(WEB_APP_INFO_ID_);
  const infoSheet = infoBook.getSheetByName('INFO');
  if (!infoSheet) throw new Error('RESET/05: File INFO cấu hình (' + WEB_APP_INFO_ID_ + ') không có sheet tên "INFO". Các sheet hiện có: ' + infoBook.getSheets().map(function(sheet) { return sheet.getName(); }).join(', ') + '. Hãy kiểm tra WEB_APP_INFO_ID_ và tên sheet. Chưa xóa bảng điểm.');
  const classes = classListReadRows_(infoSheet.getDataRange().getDisplayValues());
  const books = Object.create(null);
  const programs = classes.map(function(item) { return resetStatisticsProgram_(curricula, item); });
  const sheets = Object.create(null);
  programs.forEach(function(program) {
    books[program.item.ID_LOP] = program.fileId;
    sheets[program.item.ID_LOP] = program.sheet.getName();
    gradesSubjects_(program.sheet, false, program.rows);
  });
  const template = classListUnique_(folder(appConfig_().folders.templates).getFilesByName(appConfig_().templates.grades), appConfig_().templates.grades);
  const base = SpreadsheetApp.openById(template.getId()).getSheetByName('BangDiem');
  if (!base || base.getMaxRows() < 114 || base.getMaxColumns() < 14) throw new Error('Mẫu BangDiem phải có 100 dòng học sinh (13–112) và phần ký tên từ dòng 114.');
  classes.forEach(function(item) {
    if (!books[item.ID_LOP]) throw new Error('Thiếu chương trình nghề ' + item.ID_NGHE);
    if (gradesRoster_(roster, item.ID_LOP).length > 100) throw new Error('Lớp ' + item.ID_LOP + ' vượt 100 hàng học sinh của mẫu.');
  });
  const warnings = [];
  programs.forEach(function(program) {
    const item = program.item;
    const subjects = gradesSubjects_(program.sheet, false, program.rows);
    subjects.forEach(function(subject) {
      if (subject.id !== subject.code) warnings.push(item.ID_LOP + ' / ' + item.ID_NGHE + ': môn ' + subject.name + ' trùng ID_MH ' + subject.code + ', dùng sheet ' + subject.id + '.');
    });
  });
  const old = [], existing = destination.getFiles();
  while (existing.hasNext()) old.push(existing.next().getId());
  const state = {action:'resetGrades', title:'Xóa bảng điểm', status:'running', phase:'trash', total:classes.length, completed:0, nextIndex:0, classes:classes, curriculaBooks:books, curriculaSheets:sheets, destinationId:destination.getId(), rosterFolderId:roster.getId(), templateId:template.getId(), oldFileIds:old, trashedFileIds:[], createdFileIds:[], currentFileId:''};
  state.warnings = warnings;
  resetOperationClear_(); resetOperationWrite_(state);
  try { resetOperationSchedule_(); } catch (error) { resetOperationClear_(); throw error; }
  return resetOperationPending_(state);
}

function resetGradesCreateOne_(state) {
  const item = state.classes[state.nextIndex];
  const subjects = gradesSubjects_(SpreadsheetApp.openById((state.curriculaBooks[item.ID_LOP] || state.curriculaBooks[item.ID_NGHE])).getSheetByName((state.curriculaSheets || {})[item.ID_LOP] || item.ID_NGHE), false);
  const students = gradesRoster_(DriveApp.getFolderById(state.rosterFolderId), item.ID_LOP);
  const file = resetDriveAction_('Sao chép mẫu bảng điểm cho lớp ' + item.ID_LOP,
    'mẫu ' + state.templateId + ' → thư mục ' + state.destinationId, function() {
      return DriveApp.getFileById(state.templateId).makeCopy(item.ID_LOP, DriveApp.getFolderById(state.destinationId));
    });
  state.createdFileIds.push(file.getId()); state.currentFileId = file.getId(); resetOperationWrite_(state);
  const book = SpreadsheetApp.openById(file.getId()), base = book.getSheetByName('BangDiem');
  subjects.forEach(function(subject) {
    const sheet = base.copyTo(book).setName(subject.id);
    const department = String(item.ID_KHOA || '').toUpperCase();
    const underlineLength = Math.max(1, Math.round(department.length * 2 / 3));
    const underlineStart = Math.floor((department.length - underlineLength) / 2);
    const departmentText = SpreadsheetApp.newRichTextValue().setText(department);
    if (department.length) departmentText.setTextStyle(underlineStart, underlineStart + underlineLength, SpreadsheetApp.newTextStyle().setUnderline(true).build());
    sheet.getRange('A1').setValue(String(item.ID_TRUONG || '').trim());
    sheet.getRange('A2').setRichTextValue(departmentText.build());
    sheet.getRange('A4').setValue((subject.type + ' : ' + subject.name).toUpperCase());
    sheet.getRange('A5').setValue('Lớp: ' + item.ID_LOP + '   Nghề: ' + item.ID_NGHE + '   Năm học: ' + item.ID_NAM);
    sheet.getRange('B7').setValue(subject.id);
    const hours = gradesHoursFormulas_(subject);
    sheet.getRange('C8').setFormula(hours.theory);
    sheet.getRange('C9').setFormula(hours.practice);
    // Mẫu thêm dòng ngày ký: ID_KHOA nằm ở B115 trước khi rút gọn sĩ số.
    sheet.getRange('B115').setValue(department);
    sheet.getRange('B13:C112').clearContent();
    const studentValues = students.map(function(name) {
      const parts = String(name || '').trim().split(/\s+/), givenName = parts.pop();
      return [parts.join(' '), givenName];
    });
    const studentFormulas = students.map(function(name, index) {
      const source = gradesImportFormula_(students.sourceId, students.sourceSheet, students.sourceNameColumn + students.sourceRows[index]).slice(1);
      return ['=IFERROR(REGEXREPLACE(TRIM(' + source + ');"\\s*\\S+$";"");"")', '=IFERROR(REGEXEXTRACT(TRIM(' + source + ');"\\S+$");"")'];
    });
    sheet.getRange(13, 2, studentValues.length, 2).setFormulas(studentFormulas);
    SpreadsheetApp.flush();
    gradesTrimStudentRows_(sheet, studentValues.length);
    const writtenNames = sheet.getRange(13, 2, studentValues.length, 2).getFormulas();
    if (JSON.stringify(writtenNames) !== JSON.stringify(studentFormulas)) throw new Error('Không ghi đủ họ tên vào B13:C của lớp ' + item.ID_LOP + ', môn ' + subject.id);
  });
  book.deleteSheet(base); SpreadsheetApp.flush();
  state.completed = ++state.nextIndex; state.currentFileId = ''; resetOperationWrite_(state);
}

// Delete only unused student rows; Sheets shifts footer, formulas and merges.
function gradesTrimStudentRows_(sheet, count) {
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('Sĩ số bảng điểm phải từ 1 đến 100 học sinh.');
  if (count < 100) sheet.deleteRows(13 + count, 100 - count);
}

function gradesImportFormula_(id, sheet, range) {
  const reference = "'" + String(sheet).replace(/'/g, "''") + "'!" + range;
  return '=IMPORTRANGE("' + id + '";"' + reference.replace(/"/g, '""') + '")';
}

// Keep hours linked to the curriculum, including subsequent exam-format changes.
function gradesHoursFormulas_(subject) {
  const imported = function(column) {
    return gradesImportFormula_(subject.sourceId, subject.sourceSheet, column + subject.sourceRow).slice(1);
  };
  const format = 'LOWER(TRIM(' + imported('J') + '))';
  // Blank, "-", or an unrecognized format does not allocate exam hours.
  return {
    theory:'=SUM(' + imported('G') + ';IF(' + format + '="viết tự luận";' + imported('I') + ';0))',
    practice:'=SUM(' + imported('H') + ';IF(' + format + '="thực hành";' + imported('I') + ';0))'
  };
}

// Export the existing sheet itself; never reconstruct the grade template.
function getGradePrintRegion(className, subjectId) {
  const cleanClass = String(className || '').trim(), cleanSubject = String(subjectId || '').trim();
  if (!cleanClass || !cleanSubject) throw new Error('Hãy chọn lớp và môn học trước khi in.');
  const file = webClassFile_(appConfig_().folders.grades, cleanClass, 'bảng điểm lớp ' + cleanClass);
  const sheet = webSheetByName_(SpreadsheetApp.openById(file.getId()), cleanSubject);
  const lastRow = sheet.getLastRow();
  if (!lastRow) throw new Error('Sheet bảng điểm chưa có nội dung để in.');
  const range = 'A1:N' + lastRow;
  const url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(file.getId()) + '/export?' +
    ['format=pdf', 'gid=' + sheet.getSheetId(), 'range=' + encodeURIComponent(range),
     'size=A4', 'portrait=true', 'top_margin=' + (1.5 / 2.54), 'bottom_margin=' + (1.5 / 2.54),
     'left_margin=' + (2 / 2.54), 'right_margin=' + (1 / 2.54), 'fitw=true', 'sheetnames=false', 'printtitle=false',
     'pagenumbers=false', 'gridlines=false', 'fzr=false'].join('&');
  const response = UrlFetchApp.fetch(url, {headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions:true});
  if (response.getResponseCode() !== 200) throw new Error('Không xuất được vùng in từ sheet (HTTP ' + response.getResponseCode() + '). Hãy thử lại.');
  const blob = response.getBlob();
  if (!/^application\/pdf(?:;|$)/i.test(blob.getContentType())) throw new Error('Dữ liệu bản in không phải PDF. Hãy tải lại và thử lại.');
  return {sheetName:sheet.getName(), range:range, lastRow:lastRow, mimeType:'application/pdf', base64:Utilities.base64Encode(blob.getBytes())};
}

// Export the selected grade workbook as a real XLSX file, preserving its sheet formatting.
function getGradePrintExcel(className, subjectId) {
  const cleanClass = String(className || '').trim(), cleanSubject = String(subjectId || '').trim();
  if (!cleanClass || !cleanSubject) throw new Error('Hãy chọn lớp và môn học trước khi xuất Excel.');
  const file = webClassFile_(appConfig_().folders.grades, cleanClass, 'bảng điểm lớp ' + cleanClass);
  const sheet = webSheetByName_(SpreadsheetApp.openById(file.getId()), cleanSubject);
  if (!sheet.getLastRow()) throw new Error('Sheet bảng điểm chưa có nội dung để xuất.');
  const url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(file.getId()) + '/export?' +
    ['format=xlsx', 'gid=' + sheet.getSheetId()].join('&');
  const response = UrlFetchApp.fetch(url, {headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions:true});
  if (response.getResponseCode() !== 200) throw new Error('Không xuất được tệp Excel (HTTP ' + response.getResponseCode() + '). Hãy thử lại.');
  const blob = response.getBlob();
  if (!/^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet(?:;|$)/i.test(blob.getContentType())) throw new Error('Dữ liệu xuất không phải tệp XLSX. Hãy thử lại.');
  return {sheetName:sheet.getName(), mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', base64:Utilities.base64Encode(blob.getBytes())};
}

// Only update existing signature/date cells; preserve the prepared grade layout.
function saveGradePrintSettings(payload) {
  const p = payload || {}, className = String(p.className || '').trim(), subjectId = String(p.subjectId || '').trim();
  if (!className || !subjectId) throw new Error('Hãy chọn lớp và môn học.');
  const signer = String(p.signer || '').trim(), teacher = String(p.teacher || '').trim(), department = String(p.department || '').trim().toLocaleUpperCase('vi-VN');
  if (!signer || !teacher || !department) throw new Error('Hãy chọn khoa, người xác nhận và giáo viên giảng dạy.');
  if ([signer, teacher, department].some(function(value) { return value.length > 150 || /^[=]/.test(value); })) throw new Error('Thông tin người ký/khoa không hợp lệ.');
  const rowHeightEnabled = p.rowHeightEnabled === true;
  const rowHeight = p.rowHeight == null || p.rowHeight === '' ? 20 : Number(p.rowHeight);
  if (rowHeightEnabled && (!Number.isInteger(rowHeight) || rowHeight < 12 || rowHeight > 120)) throw new Error('Giãn dòng học sinh phải từ 12 đến 120 px.');
  const date = String(p.date || '').trim();
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(new Date(date + 'T00:00:00Z').getTime()) || new Date(date + 'T00:00:00Z').toISOString().slice(0,10) !== date)) throw new Error('Ngày ký không hợp lệ.');
  const file = webClassFile_(appConfig_().folders.grades, className, 'bảng điểm lớp ' + className);
  const sheet = webSheetByName_(SpreadsheetApp.openById(file.getId()), subjectId);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const footer = gradesFooterRow_(sheet), signatureRow = footer + 5, studentCount = gradesSheetStudentCount_(sheet);
    const hasDateRow = /^ngày(?:\s|$)/.test(attendanceNormalizeHeader_(sheet.getRange(footer - 1, 6).getDisplayValue()));
    // Date may already have been cleared by a previous print; remember only the existing date row.
    const metadataKey = 'GRADE_PRINT_DATE_ROW';
    const savedDateRow = sheet.getDeveloperMetadata().find(function(item) { return item.getKey() === metadataKey; });
    const dateRow = hasDateRow ? footer - 1 : (savedDateRow && Number(savedDateRow.getValue()) === footer - 1 ? footer - 1 : 0);
    if (date && !dateRow) throw new Error('Mẫu này chưa có dòng ngày ký. Hãy tắt Ngày ký hoặc cập nhật mẫu trước.');
    const writes = [[signatureRow, 2, signer], [signatureRow, 6, teacher], [footer, 2, department]];
    if (dateRow) {
      const formattedDate = date ? 'Ngày ' + date.slice(8) + ' tháng ' + date.slice(5,7) + ' năm ' + date.slice(0,4) : '';
      // Keep the date in the template's upper-right cell above the teaching-teacher label.
      writes.push([dateRow, 2, ''], [dateRow, 6, formattedDate]);
    }
    if (hasDateRow && !savedDateRow) sheet.addDeveloperMetadata(metadataKey, String(dateRow));
    writes.forEach(function(item) { sheet.getRange(item[0], item[1]).setValue(item[2]); });
    // Clear only the signature block, starting after the last student.
    const signatureStart = 13 + studentCount;
    sheet.getRange(signatureStart, 1, Math.max(signatureRow, sheet.getLastRow()) - signatureStart + 1, 14).setBorder(false, false, false, false, false, false);
    // Restore the table's bottom rule after clearing borders in the signature block.
    sheet.getRange(signatureStart - 1, 1, 1, 14).setBorder(null, null, true, null, null, null);
    if (rowHeightEnabled) sheet.setRowHeights(13, studentCount, rowHeight);
    SpreadsheetApp.flush();
    writes.forEach(function(item) { if (String(sheet.getRange(item[0], item[1]).getDisplayValue() || '').trim() !== item[2]) throw new Error('Đọc kiểm tra thông tin người ký không khớp. Hãy tải lại sheet.'); });
    return {saved:true, signer:signer, teacher:teacher, department:department, date:date, rowHeightEnabled:rowHeightEnabled, rowHeight:rowHeightEnabled ? rowHeight : null, signatureRow:signatureRow, sheetName:sheet.getName()};
  } finally { lock.releaseLock(); }
}

// Safe editor-only permission check: no workbook or Drive data is changed.
function checkGradePrintAccess() {
  const response = UrlFetchApp.fetch('https://docs.google.com/', {muteHttpExceptions:true});
  return {externalRequest:response.getResponseCode() < 500};
}

// Read the prepared region as cells + effective formatting. No PDF is used for preview.
function getGradePrintPreview(className, subjectId) {
  const cleanClass = String(className || '').trim(), cleanSubject = String(subjectId || '').trim();
  if (!cleanClass || !cleanSubject) throw new Error('Hãy chọn lớp và môn học trước khi xem.');
  const file = webClassFile_(appConfig_().folders.grades, cleanClass, 'bảng điểm lớp ' + cleanClass);
  const sheet = webSheetByName_(SpreadsheetApp.openById(file.getId()), cleanSubject);
  const lastRow = sheet.getLastRow();
  if (!lastRow) throw new Error('Sheet bảng điểm chưa có nội dung.');
  const range = 'A1:N' + lastRow;
  const source = Sheets.Spreadsheets.get(file.getId(), {
    ranges:["'" + sheet.getName().replace(/'/g, "''") + "'!" + range], includeGridData:true,
    fields:'properties(spreadsheetTheme),sheets(properties(sheetId,title),merges,data(startRow,startColumn,rowData(values(formattedValue,effectiveFormat,textFormatRuns)),rowMetadata(pixelSize,hiddenByUser,hiddenByFilter),columnMetadata(pixelSize,hiddenByUser,hiddenByFilter)))'
  });
  const data = (source.sheets || []).find(function(item) { return item.properties.sheetId === sheet.getSheetId(); });
  if (!data) throw new Error('Không đọc được vùng hiển thị của sheet.');
  const footerRow = gradesFooterRow_(sheet), studentCount = gradesSheetStudentCount_(sheet);
  const layout = {footerRow:footerRow, signatureRow:footerRow + 5, signatureStartRow:13 + studentCount, studentStartRow:13, studentEndRow:12 + studentCount, dateRow:footerRow - studentCount === 15 ? footerRow - 1 : 0};
  return {sheetName:sheet.getName(), range:range, lastRow:lastRow, footerRow:layout.footerRow, signatureRow:layout.signatureRow, studentStartRow:layout.studentStartRow, studentEndRow:layout.studentEndRow, dateRow:layout.dateRow, mimeType:'text/html', html:gradesRegionHtml_(data, lastRow, (source.properties || {}).spreadsheetTheme, layout)};
}

function gradesRegionHtml_(sheet, lastRow, theme, layout) {
  const escape = function(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function(c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
  const themeColors = Object.create(null); ((theme || {}).themeColors || []).forEach(function(item) { themeColors[item.colorType] = item.color && item.color.rgbColor; });
  const color = function(value, fallback) { const rgb = value && (value.rgbColor || (value.themeColor ? themeColors[value.themeColor] : value)); return rgb ? 'rgb(' + ['red','green','blue'].map(function(k) { return Math.round((rgb[k] || 0) * 255); }).join(',') + ')' : fallback; };
  const grid = (sheet.data || [])[0] || {}, rows = grid.rowData || [], rowMeta = grid.rowMetadata || [], columns = grid.columnMetadata || [];
  const cellAt = function(r,c) { return ((rows[r] || {}).values || [])[c] || {}; };
  const hidden = function(meta) { return !!(meta && (meta.hiddenByUser || meta.hiddenByFilter)); };
  const spans = Object.create(null), covered = Object.create(null);
  (sheet.merges || []).forEach(function(merge) {
    const r0 = merge.startRowIndex || 0, c0 = merge.startColumnIndex || 0, r1 = Math.min(lastRow, merge.endRowIndex), c1 = Math.min(14, merge.endColumnIndex);
    if (r0 >= lastRow || c0 >= 14) return;
    spans[r0 + ':' + c0] = {rows:r1-r0, columns:c1-c0, endRow:r1-1, endColumn:c1-1};
    for (let r=r0;r<r1;r++) for(let c=c0;c<c1;c++) if(r!==r0 || c!==c0) covered[r+':'+c]=true;
  });
  const textCss = function(t) { return 'font-family:' + JSON.stringify(t.fontFamily || 'Arial') + ';font-size:' + (t.fontSize || 10) + 'pt;font-weight:' + (t.bold ? '700':'400') + ';font-style:' + (t.italic ? 'italic':'normal') + ';text-decoration:' + [t.underline?'underline':'',t.strikethrough?'line-through':''].filter(Boolean).join(' ') + ';color:' + color(t.foregroundColorStyle || t.foregroundColor, '#000') + ';'; };
  const borderCss = function(side,border) { if (!border || ['SOLID','SOLID_MEDIUM','SOLID_THICK','DOTTED','DASHED','DOUBLE'].indexOf(border.style) < 0) return 'border-' + side + ':none;'; const style = border.style.indexOf('DASHED') >= 0 ? 'dashed' : border.style === 'DOTTED' ? 'dotted' : border.style === 'DOUBLE' ? 'double' : 'solid'; const width = border.style === 'SOLID_THICK' ? 3 : (border.style === 'SOLID_MEDIUM' || style === 'double') ? 2 : 1; return 'border-' + side + ':' + width + 'px ' + style + ' ' + color(border.colorStyle || border.color, '#000') + ';'; };
  let width=0, cols='';
  for(let c=0;c<14;c++) { const size=hidden(columns[c]) ? 0 : ((columns[c] || {}).pixelSize || 100);width+=size;cols+='<col style="width:'+size+'px">'; }
  let body='';
  for(let r=0;r<lastRow;r++) {
    if(hidden(rowMeta[r]))continue;
    body+='<tr style="height:'+((rowMeta[r] || {}).pixelSize || 21)+'px">';
    for(let c=0;c<14;c++) {
      if(covered[r+':'+c] || hidden(columns[c]))continue;
      const cell=cellAt(r,c), f=cell.effectiveFormat || {}, t=f.textFormat || {}, span=spans[r+':'+c], borders=f.borders || {};
      const right=span ? ((cellAt(r,span.endColumn).effectiveFormat || {}).borders || {}).right || borders.right : borders.right;
      const bottom=span ? ((cellAt(span.endRow,c).effectiveFormat || {}).borders || {}).bottom || borders.bottom : borders.bottom;
      let css=textCss(t)+'background:'+color(f.backgroundColorStyle || f.backgroundColor,'#fff')+';text-align:'+(f.horizontalAlignment || 'left').toLowerCase()+';vertical-align:'+(f.verticalAlignment || 'bottom').toLowerCase()+';white-space:'+(f.wrapStrategy==='WRAP'?'pre-wrap':'pre')+';';
      // The prepared grade template's title/hour block (rows 1:10) is unboxed.
      // Google may report borders on its blank/merged edges after XLSX conversion.
      if (r < 10 || (layout && r + 1 >= layout.signatureStartRow)) css+='border:none;';
      else css+=borderCss('top',borders.top)+borderCss('left',borders.left)+borderCss('right',right)+borderCss('bottom',bottom);
      if (layout && r + 2 === layout.signatureStartRow) css+='border-bottom:1px solid #000;';
      const text=String(cell.formattedValue == null?'':cell.formattedValue), runs=cell.textFormatRuns || [];
      let content='';
      if(runs.length) { if((runs[0].startIndex || 0)>0)content=escape(text.slice(0,runs[0].startIndex));runs.forEach(function(run,i){const start=run.startIndex || 0,end=i+1<runs.length?runs[i+1].startIndex:text.length;content+='<span style="'+escape(textCss(Object.assign({},t,run.format || {})))+'">'+escape(text.slice(start,end))+'</span>';}); } else content=escape(text);
      if(f.textRotation && f.textRotation.vertical)content='<span style="writing-mode:vertical-rl;text-orientation:upright">'+content+'</span>';
      body+='<td data-sheet-row="'+(r+1)+'" data-sheet-col="'+(c+1)+'"'+(span?' rowspan="'+span.rows+'" colspan="'+span.columns+'"':'')+' style="'+escape(css)+'">'+(content || '&#160;')+'</td>';
    }
    body+='</tr>';
  }
  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>'+escape(sheet.properties.title)+'</title><style>@page{size:A4 portrait;margin:15mm 10mm 15mm 20mm}*{box-sizing:border-box}body{margin:0;padding:16px;background:white}table{border-collapse:collapse;table-layout:fixed;width:'+width+'px}td{padding:2px 3px;overflow:hidden}tr{break-inside:avoid}@media print{body{padding:0}html{zoom:'+((180 * 96 / 25.4)/Math.max(1,width))+'}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><table aria-label="Vùng sheet A1:N'+lastRow+'"><colgroup>'+cols+'</colgroup><tbody>'+body+'</tbody></table></body></html>';
}

function getGradePrintDepartments() {
  const sheet = webSheetByName_(SpreadsheetApp.openById(WEB_APP_INFO_ID_), 'INFO');
  const rows = sheet.getDataRange().getDisplayValues();
  const column = webHeaderIndex_(rows[0] || [], ['ID_KHOA']);
  if (column < 0) throw new Error('INFO cần có cột ID_KHOA.');
  const seen = Object.create(null);
  return rows.slice(1).map(function(row) { return String(row[column] || '').trim().toLocaleUpperCase('vi-VN'); }).filter(function(value) { if (!value || seen[value]) return false; seen[value] = true; return true; });
}

function getGradePrintDefaultDepartment(className) {
  const cleanClass = String(className || '').trim();
  if (!cleanClass) throw new Error('Hãy chọn lớp để xác định khoa.');
  return String(webInfoClass_(cleanClass).department || '').trim().toLocaleUpperCase('vi-VN');
}
