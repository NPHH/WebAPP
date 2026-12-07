/** Đồng bộ một buổi đã lưu sang bảng tháng được cấu hình trong Cài đặt > Import dữ liệu. */
function syncAttendanceToMonthlyImport(payload) {
  const p = payload || {};
  const className = String(p.className || '').trim();
  const dateText = String(p.attendanceDate || '').trim();
  const session = String(p.session || '').trim().toUpperCase();
  const teacher = String(p.teacher || '').trim();
  const subject = String(p.subject || '').trim();
  if (!className || !teacher || !subject) throw new Error('Chưa chọn lớp, giáo viên hoặc môn học.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText) || !['S', 'C'].includes(session)) throw new Error('Ngày hoặc buổi điểm danh không hợp lệ.');
  const date = new Date(dateText + 'T12:00:00+07:00');
  if (!Number.isFinite(date.getTime()) || Utilities.formatDate(date, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd') !== dateText) throw new Error('Ngày điểm danh không tồn tại.');
  const month = Number(dateText.slice(5, 7));
  const day = Number(dateText.slice(8));
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const resetState = resetOperationRead_();
    if (resetState && resetState.status === 'running') throw new Error('Đang có lượt RESET chạy. Vui lòng chờ hoàn tất trước khi đồng bộ.');
    const info = webInfoClass_(className);
    if (!webTeachers_(info.department).some(function(name) { return name === teacher; })) throw new Error('Giáo viên không thuộc khoa của lớp. Hãy tải lại lớp.');
    const subjects = webCurriculumData_(info.profession, className).subjectDetails.filter(function(item) { return item.TenMH === subject; });
    if (subjects.length !== 1 || (p.subjectId && String(p.subjectId).trim() !== String(subjects[0]._SubjectId))) throw new Error('Môn học hoặc mã môn học không khớp chương trình của lớp. Hãy tải lại lớp.');
    const data = readImportInfo_();
    const importLink = monthlyImportLinkForClass_(data, className, month);
    const zaloLink = monthlyZaloLink_(monthlyImportLinkForClass_(data, className, 0));
    const targetId = monthlySpreadsheetId_(importLink);
    if (!targetId) throw new Error('Chưa có link Google Sheets hợp lệ cho tháng ' + month + '. Hãy vào Cài đặt > Import dữ liệu.');
    // File tháng do người khác chia sẻ có thể ở bất kỳ Drive/thư mục nào.
    // Chỉ mở đúng link đã cấu hình; quyền truy cập/ghi do Google kiểm tra.
    let targetFile;
    try { targetFile = DriveApp.getFileById(targetId); }
    catch (error) {
      throw new Error('Không mở được file tháng. Tệp có thể không tồn tại hoặc chưa được chia sẻ cho tài khoản triển khai WebApp. Hãy cấp quyền chỉnh sửa cho tài khoản đó.');
    }
    if (targetFile.isTrashed()) throw new Error('File tháng đã ở trong thùng rác. Không thay đổi dữ liệu.');
    if (targetFile.getMimeType() !== MimeType.GOOGLE_SHEETS) throw new Error('Link tháng phải là tệp Google Trang tính.');
    const sourceFile = webClassFile_(appConfig_().folders.attendance, className, 'điểm danh ' + className);
    const rosterFile = webClassFile_(appConfig_().folders.rosters, className, 'danh sách ' + className);
    if ([sourceFile.getId(), rosterFile.getId(), WEB_APP_INFO_ID_].includes(targetId)) throw new Error('Link tháng không được trỏ vào INFO, danh sách hoặc tệp điểm danh nguồn.');
    const sourceBook = SpreadsheetApp.openById(sourceFile.getId());
    const sourceSheet = sourceBook.getSheetByName('T' + month);
    if (!sourceSheet) throw new Error('Không tìm thấy tháng điểm danh nguồn T' + month + '.');
    monthlyValidateMonth_(sourceSheet, dateText, true);
    const sourceColumn = 5 + (day - 1) * 2 + (session === 'C' ? 1 : 0);
    monthlyValidateSourceSlot_(sourceSheet, sourceColumn, day, session);
    const sourceData = attendanceReadMonth_(sourceSheet, sourceColumn);
    const savedTeacher = String((sourceData.marks[0] || [])[0] || '').trim();
    const savedSubject = String((sourceData.marks[1] || [])[0] || '').trim();
    if (!savedTeacher || !savedSubject) throw new Error('Buổi này chưa có dữ liệu điểm danh đã lưu. Hãy hoàn tất điểm danh trước khi đồng bộ.');
    if (savedTeacher !== teacher) throw new Error('Giáo viên đang chọn khác giáo viên đã lưu của buổi này. Hãy chọn đúng giáo viên trước khi đồng bộ.');
    if (subject !== savedSubject) throw new Error('Môn học đang chọn khác môn đã lưu của buổi này. Hãy chọn đúng môn trước khi đồng bộ.');
    const sourceStudents = monthlyReadStudents_(sourceData.rows, 9, 'nguồn', 1);
    sourceStudents.forEach(function(student) {
      const mark = String((sourceData.marks[student.row - 7] || [])[0] || '').trim().toUpperCase();
      // Bản WebApp hiện tại lưu Có mặt bằng ô trống; V = vắng, P = có phép.
      if (!['', 'V', 'P', '✓', '✔'].includes(mark)) throw new Error('Trạng thái điểm danh không hợp lệ ở học sinh ' + student.stt + ': ' + mark + '.');
      student.mark = mark;
      student.absent = mark === 'V' || mark === 'P';
    });
    const rosterBook = SpreadsheetApp.openById(rosterFile.getId());
    const rosterSheets = rosterBook.getSheets().filter(function(sheet) {
      return webNormalizeKey_(sheet.getRange('C1').getDisplayValue()) === webNormalizeKey_('Họ và tên');
    });
    if (rosterSheets.length !== 1) throw new Error('Không xác định duy nhất trang danh sách học sinh.');
    const rosterSheet = rosterSheets[0];
    const rosterRows = rosterSheet.getLastRow() < 2 ? [] : rosterSheet.getRange(2, 1, rosterSheet.getLastRow() - 1, 3).getDisplayValues();
    const roster = monthlyReadStudents_(rosterRows, 2, 'danh sách lớp', 2);
    monthlyMatchStudents_(sourceStudents, roster, 'Điểm danh nguồn và danh sách lớp');
    const targetBook = SpreadsheetApp.openById(targetId);
    const targetSheets = targetBook.getSheets().filter(function(sheet) {
      return webNormalizeKey_(sheet.getName()) === webNormalizeKey_(className);
    });
    if (targetSheets.length !== 1) throw new Error('Không tìm thấy duy nhất sheet lớp ' + className + ' trong file tháng.');
    const targetSheet = targetSheets[0];
    monthlyValidateMonth_(targetSheet, dateText, false);
    const targetSlot = findImportAttendanceColumn_(targetSheet, date, session);
    // Mẫu liên kết: ngày hàng 6, S/C hàng 7, giáo viên hàng 8, học sinh từ hàng 9 (họ tên B:C).
    const targetRows = targetSheet.getLastRow() < 9 ? [] : targetSheet.getRange(9, 1, targetSheet.getLastRow() - 8, 3).getDisplayValues();
    const targetStudents = monthlyReadStudents_(targetRows, 9, 'đích', 1, true);
    const matched = monthlyMatchStudentNames_(sourceStudents, targetStudents);
    // Chỉ ghi những dải học sinh liên tiếp, không ghi dòng trống, dòng Tổng hoặc công thức.
    const groups = [];
    matched.students.forEach(function(student) {
      const previous = groups[groups.length - 1];
      if (previous && previous.row + previous.students.length === student.row) previous.students.push(student);
      else groups.push({row: student.row, students: [student]});
    });
    const teacherCell = targetSheet.getRange(8, targetSlot.column);
    if (teacherCell.getFormula()) throw new Error('Ô giáo viên đích đang chứa công thức; không thể ghi đè.');
    const teacherBefore = teacherCell.getValue();
    const teacherLastWord = teacher.split(/\s+/).pop();
    groups.forEach(function(group) {
      group.range = targetSheet.getRange(group.row, targetSlot.column, group.students.length, 1);
      if (group.range.getFormulas().some(function(row) { return Boolean(row[0]); })) throw new Error('Ô điểm danh của học sinh đích đang chứa công thức; không thể ghi đè.');
      group.before = group.range.getValues();
      group.after = group.students.map(function(student) { return [student.source.absent]; });
    });
    const changed = groups.filter(function(group) { return JSON.stringify(group.before) !== JSON.stringify(group.after); });
    let teacherAttempted = false;
    const attempted = [];
    try {
      changed.forEach(function(group) { attempted.push(group); group.range.setValues(group.after); });
      if (String(teacherBefore || '') !== teacherLastWord) { teacherAttempted = true; teacherCell.setValue(teacherLastWord); }
      SpreadsheetApp.flush();
      groups.forEach(function(group) {
        if (JSON.stringify(group.range.getValues()) !== JSON.stringify(group.after)) throw new Error('Đọc lại dữ liệu đồng bộ không khớp.');
      });
      if (String(teacherCell.getValue() || '') !== teacherLastWord) throw new Error('Đọc lại tên giáo viên không khớp.');
    } catch (error) {
      let rollbackFailed = false;
      attempted.forEach(function(group) { try { group.range.setValues(group.before); } catch (restoreError) { rollbackFailed = true; } });
      if (teacherAttempted) { try { teacherCell.setValue(teacherBefore); } catch (restoreError) { rollbackFailed = true; } }
      try { SpreadsheetApp.flush(); } catch (restoreError) { rollbackFailed = true; }
      throw new Error((error && error.message ? error.message : String(error)) + (rollbackFailed ? ' Không hoàn tác được toàn bộ thay đổi; hãy kiểm tra file tháng trước khi thử lại.' : ' Đã hoàn tác các ô vừa ghi; bạn có thể thử lại.'));
    }

    return {
      ok: true, className: className, month: month, sheetName: targetSheet.getName(),
      column: targetSlot.column, cell: targetSheet.getRange(matched.students[0].row, targetSlot.column).getA1Notation(),
      session: session, attendanceDate: dateText, teacher: teacher, subject: savedSubject,
      copied: matched.students.length, missing: sourceStudents.length - matched.students.length, importLink: importLink,
      targetSpreadsheetId: targetId, targetSpreadsheetName: targetBook.getName(),
      zaloLink: zaloLink, zaloMessage: buildAttendanceZaloMessage_(className, matched.sourceStudents, dateText, session),
      warnings: matched.warnings.concat(zaloLink ? [] : ['Chưa có link nhóm Zalo hợp lệ. Bạn vẫn có thể sao chép tin nhắn.'])
    };
  } finally { lock.releaseLock(); }
}

function monthlySpreadsheetId_(link) {
  const match = String(link || '').trim().match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:[/?#][^\s]*)?$/i);
  return match ? match[1] : '';
}

function monthlyZaloLink_(link) {
  const text = String(link || '').trim();
  return /^https:\/\/zalo\.me\/[^\s/?#\\]+(?:[/?#][^\s\\]*)?$/i.test(text) ? text : '';
}

function monthlyValidateMonth_(sheet, dateText, required) {
  const text = sheet.getRange(1, 1, 3, 4).getDisplayValues().map(function(row) { return row.join(' '); }).join(' ')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const labels = Array.from(text.matchAll(/THANG\s*[:\-]?\s*(\d{1,2})(?:(?:\s*[\/\-.]\s*|\s+NAM\s*[:\-]?\s*|\s+)(\d{4}))?/g));
  if (required && !labels.some(function(match) { return Boolean(match[2]); })) throw new Error('Không xác định được năm/tháng trên sheet ' + sheet.getName() + '.');
  labels.forEach(function(match) {
    if (Number(match[1]) !== Number(dateText.slice(5, 7)) || (match[2] && Number(match[2]) !== Number(dateText.slice(0, 4)))) throw new Error('Năm/tháng trên sheet ' + sheet.getName() + ' không khớp ngày đang chọn.');
  });
}

function monthlySession_(value) {
  const key = webNormalizeKey_(value);
  return ['s', 'sang', 'buoisang'].includes(key) ? 'S' : ['c', 'chieu', 'buoichieu'].includes(key) ? 'C' : '';
}

function monthlyValidateSourceSlot_(sheet, column, day, session) {
  if (column > sheet.getLastColumn()) throw new Error('Không tìm thấy cột ngày/buổi trong tháng nguồn.');
  const start = session === 'C' ? column - 1 : column;
  const header = sheet.getRange(5, start, 2, session === 'C' ? 2 : 1).getDisplayValues();
  if (Number(String(header[0][0]).trim()) !== day) throw new Error('Cột ngày điểm danh nguồn không khớp.');
  const savedSession = monthlySession_(header[1][session === 'C' ? 1 : 0]);
  if (savedSession !== session) throw new Error('Cột buổi điểm danh nguồn không khớp.');
}

function monthlyReadStudents_(rows, firstRow, label, nameColumn, namesOnly) {
  const students = [], seen = Object.create(null);
  let ended = false;
  rows.forEach(function(row, offset) {
    const sttText = String(row[0] || '').trim();
    const name = String(row[nameColumn] || '').trim();
    const extraName = nameColumn === 1 ? String(row[2] || '').trim() : '';
    const displayName = namesOnly ? (name + ' ' + extraName).trim() : name;
    const sttKey = webNormalizeKey_(sttText), nameKey = webNormalizeKey_(displayName);
    if (sttKey === 'tong' || (!/^\d+$/.test(sttText) && (nameKey === 'tong' || /^(tongvang|tongphep|tongso|tongcong)/.test(nameKey)))) { ended = true; return; }
    if (ended) {
      if (/^\d+$/.test(sttText) && displayName) throw new Error('Có học sinh nằm sau dòng tổng ở ' + label + '.');
      return;
    }
    if (!sttText && !displayName) return;
    // File tháng bên ngoài có thể đánh lại STT hoặc bỏ trống STT; chỉ dùng họ tên để khớp.
    if (namesOnly) {
      if (!displayName) throw new Error('Dòng ' + (firstRow + offset) + ' ở ' + label + ' thiếu họ tên hợp lệ.');
      students.push({stt: sttText, name: name, extraName: extraName, row: firstRow + offset});
      return;
    }
    if (!/^\d+$/.test(sttText) || Number(sttText) < 1 || !name) throw new Error('Dòng ' + (firstRow + offset) + ' ở ' + label + ' thiếu STT hoặc họ tên hợp lệ.');
    const stt = String(Number(sttText));
    if (seen[stt]) throw new Error('Trùng STT ' + stt + ' ở ' + label + '.');
    seen[stt] = true;
    students.push({stt: stt, name: name, extraName: extraName, row: firstRow + offset});
  });
  if (!students.length) throw new Error('Không có danh sách học sinh hợp lệ ở ' + label + '.');
  return students;
}

/** Tên duy nhất khớp theo tên; nhóm trùng tên phải cùng số lượng và khớp STT riêng biệt. */
function monthlyMatchStudentNames_(source, target) {
  const nameKey = function(name) {
    return String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  };
  const sourceByName = Object.create(null), targetByName = Object.create(null);
  source.forEach(function(student) {
    const key = nameKey(student.name);
    (sourceByName[key] || (sourceByName[key] = [])).push(student);
  });
  target.forEach(function(student) {
    const key = nameKey(student.name + ' ' + student.extraName);
    (targetByName[key] || (targetByName[key] = [])).push(student);
  });
  const students = [];
  // Không gộp người theo tên/ngày sinh. Với nhóm trùng tên chỉ ghép khi
  // toàn bộ nhóm có cùng tập STT duy nhất ở hai phía; không đoán theo thứ tự.
  const duplicateMatches = new Map();
  Object.keys(sourceByName).forEach(function(key) {
    const sources = sourceByName[key], targets = targetByName[key] || [];
    if (sources.length < 2 || sources.length !== targets.length) return;
    const sttKey = function(student) {
      const text = String(student.stt || '').trim();
      return /^\d+$/.test(text) && Number(text) > 0 ? String(Number(text)) : '';
    };
    const bySTT = new Map(sources.map(function(student) { return [sttKey(student), student]; }));
    const targetKeys = targets.map(sttKey);
    if (bySTT.has('') || bySTT.size !== sources.length || targetKeys.includes('') ||
        new Set(targetKeys).size !== targets.length || targetKeys.some(function(key) { return !bySTT.has(key); })) return;
    targets.forEach(function(student, index) { duplicateMatches.set(student.row, bySTT.get(targetKeys[index])); });
  });
  target.forEach(function(student) {
    const key = nameKey(student.name + ' ' + student.extraName);
    const candidates = sourceByName[key] || [];
    if (candidates.length === 1 && targetByName[key].length === 1) {
      students.push({row: student.row, source: candidates[0]});
    } else if (duplicateMatches.has(student.row)) {
      students.push({row: student.row, source: duplicateMatches.get(student.row)});
    }
  });
  if (!students.length) throw new Error('Không tìm thấy họ tên khớp duy nhất giữa nguồn và file tháng. Không ghi dữ liệu.');
  const warnings = [];
  const missingSource = source.length - students.length, skippedTarget = target.length - students.length;
  if (missingSource) warnings.push('Bỏ qua ' + missingSource + ' học sinh ở nguồn không có họ tên khớp duy nhất trong file tháng.');
  if (skippedTarget) warnings.push('Giữ nguyên ' + skippedTarget + ' dòng học sinh trong file tháng không có họ tên khớp duy nhất ở nguồn.');
  if (Object.keys(sourceByName).some(function(key) { return sourceByName[key].length > 1 && sourceByName[key].some(function(s) { return !students.some(function(m) { return m.source === s; }); }); }) ||
      Object.keys(targetByName).some(function(key) { return targetByName[key].length > 1 && targetByName[key].some(function(t) { return !students.some(function(m) { return m.row === t.row; }); }); })) {
    warnings.push('Có họ tên trùng nhau chưa phân biệt được bằng STT; các dòng đó được bỏ qua để tránh điểm danh nhầm.');
  }
  const matchedRows = new Set(students.map(function(student) { return student.source.row; }));
  return {students: students, sourceStudents: source.filter(function(student) { return matchedRows.has(student.row); }), warnings: warnings};
}

function monthlyMatchStudents_(source, target, label, allowSplitName) {
  const bySTT = Object.create(null);
  target.forEach(function(student) { bySTT[student.stt] = student; });
  if (source.length !== target.length) throw new Error(label + ' không cùng số học sinh; không ghi dữ liệu.');
  source.forEach(function(student) {
    const match = bySTT[student.stt];
    const name = webNormalizeKey_(student.name);
    const targetName = match && (allowSplitName && match.extraName ? match.name + ' ' + match.extraName : match.name);
    if (!match || webNormalizeKey_(targetName) !== name) throw new Error(label + ' không khớp STT/họ tên của học sinh ' + student.stt + ' (' + student.name + '); không ghi dữ liệu.');
  });
}

/** Bảng đích dùng FALSE = có mặt, TRUE = vắng (kể cả có phép). Không tự gửi tin nhắn. */
function buildAttendanceZaloMessage_(className, students, dateText, session) {
  const absent = students.filter(function(student) { return student.absent; });
  const lines = [className + ' - ' + (students.length - absent.length) + '/' + students.length];
  if (dateText) lines.push(dateText.slice(8) + '/' + dateText.slice(5, 7) + '/' + dateText.slice(0, 4) + ' · Buổi ' + (session === 'C' ? 'chiều' : 'sáng'));
  if (!absent.length) lines.push('Đủ sĩ số.');
  absent.forEach(function(student) { lines.push(' - ' + String(student.stt).padStart(2, '0') + ' : ' + student.name + (student.mark === 'P' ? ' (có phép)' : '')); });
  return lines.join('\n');
}

/** Mỗi ngày có hai cột từ E; chỉ dò trong số ngày thực tế, bỏ cột Tổng và ngày thừa. */
function findImportAttendanceColumn_(sheet, targetDate, session) {
  const dateText = Utilities.formatDate(targetDate, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
  const daysInMonth = new Date(Date.UTC(Number(dateText.slice(0, 4)), Number(dateText.slice(5, 7)), 0)).getUTCDate();
  const width = Math.min(sheet.getLastColumn() - 4, daysInMonth * 2);
  if (width < 1) throw new Error('Sheet tháng đích chưa có cột điểm danh.');
  const header = sheet.getRange(6, 5, 2, width).getDisplayValues();
  const formulas = sheet.getRange(6, 5, 1, width).getFormulas()[0];
  const wantedDay = Number(dateText.slice(8));
  const found = [];
  const dayAt = function(index) {
    if (index < 0 || index >= width) return null;
    const text = String(header[0][index] || '').trim();
    return /^\d{1,2}$/.test(text) && Number(text) >= 1 && Number(text) <= 31 ? Number(text) : null;
  };
  for (let i = 0; i < width; i++) {
    if (webNormalizeKey_(header[0][i]).indexOf('tong') === 0 || webNormalizeKey_(header[1][i]).indexOf('tong') === 0) continue;
    if (monthlySession_(header[1][i]) !== session) continue;
    const current = dayAt(i);
    const day = current === null && session === 'C' && i > 0 && monthlySession_(header[1][i - 1]) === 'S' ? dayAt(i - 1) : current;
    if (day !== wantedDay || (formulas[i] && current === null)) continue;
    found.push(i + 5);
  }
  if (found.length !== 1) throw new Error('Không tìm thấy duy nhất cột ngày/buổi đích (ngày ' + wantedDay + ', buổi ' + session + '); đã loại cột Tổng.');
  if (found[0] !== 5 + (wantedDay - 1) * 2 + (session === 'C' ? 1 : 0)) throw new Error('Cột ngày/buổi đích không đúng mẫu bắt đầu từ E7/F7.');
  return {column: found[0], session: session};
}

// Một lớp có thể nằm ở nhiều khoa; chỉ tự đồng bộ khi đích tháng là duy nhất.
function monthlyImportLinkForClass_(data, className, month) {
  const links = [];
  data.values.slice(1).forEach(function(row, index) {
    if (String(row[data.columns[1]] || '').trim() !== className) return;
    const link = String(readImportLinksAtRow_(data, index + 2)[month] || '').trim();
    if (link && links.indexOf(link) < 0) links.push(link);
  });
  const ids = links.map(monthlySpreadsheetId_);
  if (links.length > 1 && (!ids[0] || ids.some(function(id) { return id !== ids[0]; }))) throw new Error('Lớp có nhiều đích đồng bộ tháng ' + month + ' ở các khoa. Hãy kiểm tra liên kết Import dữ liệu.');
  return links[0] || '';
}
