// RESET/04 owns curriculum validation and missing-ID creation.
function resetStatisticsProgram_(folder, item) {
  const name = item.ID_LOP + ' – ' + item.ID_NGHE;
  const files = folder.getFilesByName(name), matches = [];
  while (files.hasNext()) matches.push(files.next());
  if (matches.length !== 1) throw new Error('RESET/04: Lớp ' + item.ID_LOP + ', không tìm thấy duy nhất tệp "' + name + '" trong 02-ChuongTrinhDaoTao.');
  const file = matches[0], book = SpreadsheetApp.openById(file.getId());
  const candidates = book.getSheets().filter(function(sheet) {
    return [name, item.ID_NGHE, 'ChuongTrinhDaoTao'].indexOf(sheet.getName()) >= 0;
  });
  if (candidates.length !== 1) throw new Error('RESET/04: Lớp ' + item.ID_LOP + ', tệp "' + name + '" (' + file.getId() + '): không tìm thấy duy nhất sheet "' + name + '", "' + item.ID_NGHE + '" hoặc "ChuongTrinhDaoTao". Các sheet hiện có: ' + book.getSheets().map(function(sheet) { return sheet.getName(); }).join(', ') + '.');
  return {item:item, fileId:file.getId(), sheet:candidates[0], rows:candidates[0].getDataRange().getValues()};
}

function statisticsPreparePrograms_(programs) {
  const message = 'Hãy cập nhập chương trình đào tạo rồi thực hiện lại RESET/04 – Xóa thống kê';
  const pending = [];
  const blank = function(value) { return value == null || String(value).trim() === ''; };
  // Validate every class before writing any IDs. Zero hours and "-" are content.
  programs.forEach(function(program) {
    let count = 0;
    program.rows.slice(1).forEach(function(row, offset) {
      if (!row.some(function(value) { return !blank(value); })) return;
      count++;
      const missing = [1,3,5,6,7,8,9].filter(function(column) { return blank(row[column]); });
      if (missing.length) throw new Error(message + '\nLớp ' + program.item.ID_LOP + ', tệp ' + program.fileId + ', sheet ' + program.sheet.getName() + ', dòng ' + (offset + 2) + ': thiếu cột ' + missing.map(function(column) { return String.fromCharCode(65 + column); }).join(', ') + '.');
      if (blank(row[2])) {
        const id = gradesInitials_(row[1]);
        if (!id || id.length > 100 || /[\\\/\?\*\[\]:]/.test(id)) throw new Error(message + '\nKhông tạo được ID_MH tại dòng ' + (offset + 2) + '.');
        pending.push({sheet:program.sheet, row:offset + 2, id:id});
      }
    });
    if (!count) throw new Error(message + '\nLớp ' + program.item.ID_LOP + ': chưa có môn học.');
  });
  // Write only blank C cells; retain existing IDs, formulas, and dropdowns.
  pending.forEach(function(cell) { cell.sheet.getRange(cell.row, 3).setValue(cell.id); });
  if (pending.length) {
    SpreadsheetApp.flush();
    pending.forEach(function(cell) { if (String(cell.sheet.getRange(cell.row, 3).getValue()) !== cell.id) throw new Error('Không xác minh được mã ID_MH tại ' + cell.sheet.getName() + '!C' + cell.row + '. Chưa xóa thống kê.'); });
    webCacheInvalidate_();
    return true;
  }
  return false;
}

function statisticsSubjects_(sheet) {
  const rows = sheet.getDataRange().getValues();
  const headers = (rows[0] || []).map(attendanceNormalizeHeader_);
  const column = function(name) {
    const index = headers.indexOf(attendanceNormalizeHeader_(name));
    if (index < 0) throw new Error('Thiếu cột ' + name + ' trong chương trình ' + sheet.getName());
    return index;
  };
  const idCol = column('ID_MH'), nameCol = column('Môn Học'), hoursCol = column('Tổng số giờ');
  const typeCol = headers.findIndex(function(h) { return h.replace(/[^a-z0-9]/g, '') === 'mhmd'; });
  if (typeCol < 0) throw new Error('Thiếu cột MH-MD trong chương trình ' + sheet.getName());
  const seen = Object.create(null), result = [];
  rows.slice(1).forEach(function(row) {
    const id = String(row[idCol] || '').trim(), name = String(row[nameCol] || '').trim();
    if (!id && !name) return;
    if (!id || !name || id.length > 100 || /[\\\/\?\*\[\]:]/.test(id) || id === 'Môn Học') throw new Error('ID_MH thiếu hoặc không hợp lệ: ' + id);
    const type = String(row[typeCol] || '').trim(), hours = row[hoursCol];
    if (!type || hours === '' || !Number.isFinite(Number(hours)) || Number(hours) < 0) throw new Error('Thiếu MH-MD hoặc tổng số giờ không hợp lệ: ' + id);
    result.push({id:subjectSheetKey_(id, seen), name:name, type:type, hours:Number(hours)});
  });
  if (!result.length) throw new Error('Chương trình chưa có ID_MH: ' + sheet.getName());
  return result;
}

function resetStatisticsStart_() {
  return resetOperationStartLocked_(resetStatisticsStart_Unlocked_);
}

function resetStatisticsStart_Unlocked_() {
  const running = resetOperationRead_();
  if (running && running.status === 'running') return resetOperationPending_(running);
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const folder = function(name) { return classListUnique_(root.getFoldersByName(name), name); };
  const destination = folder(appConfig_().folders.statistics), roster = folder(appConfig_().folders.rosters), curricula = folder(appConfig_().folders.curricula);
  const infoSheet = SpreadsheetApp.openById(WEB_APP_INFO_ID_).getSheetByName('INFO');
  if (!infoSheet) throw new Error('RESET/04: Tệp INFO cấu hình thiếu sheet INFO. Chưa xóa thống kê.');
  const classes = classListReadRows_(infoSheet.getDataRange().getDisplayValues());
  const programs = classes.map(function(item) { return resetStatisticsProgram_(curricula, item); });
  if (statisticsPreparePrograms_(programs)) return 'Đã tạo mã ID môn học, mô đun. Hãy kiểm tra 02 – Chương trình đào tạo rồi thực hiện lại RESET/04 – Xóa thống kê';
  const template = classListUnique_(folder(appConfig_().folders.templates).getFilesByName(appConfig_().templates.statistics), appConfig_().templates.statistics);
  const base = SpreadsheetApp.openById(template.getId()).getSheetByName('Môn Học');
  if (!base || base.getMaxRows() < 108 || base.getMaxColumns() < 9) throw new Error('Mẫu phải có sheet Môn Học và 100 hàng học sinh từ 9 đến 108.');
  const books = Object.create(null), sheets = Object.create(null);
  programs.forEach(function(program) {
    const item = program.item;
    books[item.ID_LOP] = program.fileId;
    sheets[item.ID_LOP] = program.sheet.getName();
    statisticsSubjects_(program.sheet);
    if (gradesRoster_(roster, item.ID_LOP).length > 100) throw new Error('Lớp ' + item.ID_LOP + ' vượt 100 học sinh.');
  });
  const old = [], existing = destination.getFiles();
  while (existing.hasNext()) old.push(existing.next().getId());
  const state = {action:'resetStatistics', title:'Xóa thống kê', status:'running', phase:'trash', total:classes.length, completed:0, nextIndex:0, classes:classes, curriculaBooks:books, curriculaSheets:sheets, destinationId:destination.getId(), rosterFolderId:roster.getId(), templateId:template.getId(), oldFileIds:old, trashedFileIds:[], createdFileIds:[], currentFileId:''};
  resetOperationClear_(); resetOperationWrite_(state);
  try { resetOperationSchedule_(); } catch (error) { resetOperationClear_(); throw error; }
  return resetOperationPending_(state);
}

function resetStatisticsCreateOne_(state) {
  const item = state.classes[state.nextIndex];
  const subjects = statisticsSubjects_(SpreadsheetApp.openById((state.curriculaBooks[item.ID_LOP] || state.curriculaBooks[item.ID_NGHE])).getSheetByName((state.curriculaSheets || {})[item.ID_LOP] || item.ID_NGHE));
  const students = gradesRoster_(DriveApp.getFolderById(state.rosterFolderId), item.ID_LOP);
  if (students.length > 100) throw new Error('Lớp ' + item.ID_LOP + ' vượt 100 học sinh.');
  const file = DriveApp.getFileById(state.templateId).makeCopy(item.ID_LOP, DriveApp.getFolderById(state.destinationId));
  state.createdFileIds.push(file.getId()); state.currentFileId = file.getId(); resetOperationWrite_(state);
  const book = SpreadsheetApp.openById(file.getId()), base = book.getSheetByName('Môn Học');
  subjects.forEach(function(subject) {
    const sheet = base.copyTo(book).setName(subject.id);
    sheet.getRange('A2').setValue((subject.type + ': ' + subject.name).toUpperCase());
    sheet.getRange('A3').setValue('Lớp: ' + item.ID_LOP + '   Nghề: ' + item.ID_NGHE + '   Năm học: ' + item.ID_NAM);
    sheet.getRange('C4').setValue(subject.hours);
    sheet.getRange('B9:D108').clearContent();
    students.forEach(function(name, index) {
      sheet.getRange(9 + index, 2).setFormula(gradesImportFormula_(students.sourceId, students.sourceSheet, students.sourceIdColumn + students.sourceRows[index]));
      sheet.getRange(9 + index, 3).setFormula(gradesImportFormula_(students.sourceId, students.sourceSheet, students.sourceNameColumn + students.sourceRows[index]));
    });
    if (students.length < 100) sheet.deleteRows(9 + students.length, 100 - students.length);
  });
  book.deleteSheet(base); SpreadsheetApp.flush();
  state.completed = ++state.nextIndex; state.currentFileId = ''; resetOperationWrite_(state);
}

// Dashboard chỉ đọc dữ liệu gốc 04-ThongKe; không thay công thức hay điểm danh.
function statisticsNumber_(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const text = String(value == null ? '' : value).trim().replace(/\s*giờ\s*$/i, '').trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(text)) return null;
  const number = Number(text.replace(',', '.'));
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function statisticsDate_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return Number.isFinite(value.getTime()) ? Utilities.formatDate(value, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd') : '';
  }
  const text = String(value || '').trim();
  const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const key = match ? match[3] + '-' + match[2].padStart(2, '0') + '-' + match[1].padStart(2, '0') : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return '';
  const parsed = new Date(key + 'T12:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === key ? key : '';
}

function statisticsSourceError_(value) {
  return /^#(?:REF!|VALUE!|DIV\/0!|N\/A|NAME\?|ERROR!|NUM!|SPILL!|CALC!|NULL!)/i.test(String(value || '').trim());
}

function statisticsRound_(value) { return Math.round(value * 10000) / 10000; }

function statisticsRoster_(className) {
  const file = webClassFile_(appConfig_().folders.rosters, className, 'danh sách lớp ' + className);
  const book = SpreadsheetApp.openById(file.getId());
  const matches = book.getSheets().map(function(sheet) {
    const values = sheet.getDataRange().getDisplayValues(), headers = values[0] || [];
    const find = function(names) {
      const wanted = names.map(webNormalizeKey_);
      const found = [];
      headers.forEach(function(header, index) { if (wanted.indexOf(webNormalizeKey_(header)) >= 0) found.push(index); });
      return found.length === 1 ? found[0] : -1;
    };
    return {values:values, stt:find(['STT']), id:find(['MSSV','Mã học sinh','Mã HS']), name:find(['Họ và tên','Họ tên'])};
  }).filter(function(source) { return source.stt >= 0 && source.id >= 0 && source.name >= 0; });
  if (matches.length !== 1) throw new Error('Không xác định được duy nhất trang danh sách học sinh trong 01-DanhSach lớp ' + className + '.');
  const seen = Object.create(null), students = [];
  matches[0].values.slice(1).forEach(function(row, index) {
    const name = String(row[matches[0].name] || '').trim(), id = String(row[matches[0].id] || '').trim();
    if (!name && !id) return;
    if (name && id && seen[id]) throw new Error('Mã học sinh bị trùng trong 01-DanhSach lớp ' + className + ': ' + id);
    if (id) seen[id] = true;
    students.push({id:id, stt:String(row[matches[0].stt] || '').trim() || String(index + 1), name:name, rosterIndex:students.length});
  });
  return students;
}

function statisticsOrderStudents_(students, roster, warn) {
  const byId = Object.create(null), byName = Object.create(null);
  let unmatched = false;
  roster.forEach(function(student, index) {
    if (student.id) byId[student.id] = index;
    const name = webNormalizeKey_(student.name);
    if (name && byName[name] == null) byName[name] = index;
  });
  students.forEach(function(student, index) {
    const rank = student.id && byId[student.id] != null ? byId[student.id] : byName[webNormalizeKey_(student.name)];
    if (rank == null) unmatched = true;
    student._rosterIndex = rank == null ? roster.length + index : rank;
  });
  students.sort(function(a,b) { return a._rosterIndex - b._rosterIndex; });
  students.forEach(function(student) { delete student._rosterIndex; });
  if (unmatched) warn('Có học sinh trong tệp thống kê chưa khớp với 01-DanhSach; các em được đặt sau danh sách lớp.');
  return students;
}

function getStatisticsDashboard(payload) {
  const p = payload || {}, className = String(p.className || '').trim();
  if (!className || className.length > 100) throw new Error('Vui lòng chọn lớp để xem thống kê.');
  const file = webClassFile_(appConfig_().folders.statistics, className, 'thống kê lớp ' + className);
  const book = SpreadsheetApp.openById(file.getId());
  const warnings = [], warn = function(message) { if (warnings.indexOf(message) < 0) warnings.push(message); };
  const sheets = book.getSheets().filter(function(sheet) { return webNormalizeKey_(sheet.getName()) !== webNormalizeKey_('Môn Học') && !/^__IN_[SM]\d+$/.test(sheet.getName()); });
  if (!sheets.length) throw new Error('Tệp thống kê lớp ' + className + ' chưa có trang môn học.');
  const subjects = sheets.map(function(sheet) {
    const values = sheet.getRange(2, 1, 3, 3).getValues();
    const title = String(values[0][0] || '').trim(), total = statisticsNumber_(values[2][2]);
    if (!title || statisticsSourceError_(title)) warn('Môn ' + sheet.getName() + ': chưa đọc được tên môn từ ô A2.');
    if (total === null || total <= 0) warn('Môn ' + sheet.getName() + ': tổng số giờ tại C4 chưa hợp lệ.');
    const name = title && !statisticsSourceError_(title) ? title.replace(/^[^:]+:\s*/, '').trim() || title : sheet.getName();
    return {id:sheet.getName(), name:name, totalHours:total !== null && total > 0 ? total : null};
  });
  if (p.listOnly === true) return {className:className, subjects:subjects, subject:null};
  const canonicalRoster = statisticsRoster_(className);
  const wanted = String(p.subjectId || '').trim();
  const selectedIndex = wanted ? subjects.findIndex(function(subject) { return subject.id === wanted; }) : 0;
  if (selectedIndex < 0) throw new Error('Không tìm thấy môn đã chọn trong tệp thống kê của lớp ' + className + '.');
  const sheet = sheets[selectedIndex], subject = Object.assign({}, subjects[selectedIndex]);
  const profession = webInfoClass_(className).profession;
  subject.theoryHours = null; subject.practiceHours = null; subject.examHours = null;
  try {
    const matches = webCurriculumData_(profession, className).subjectDetails.filter(function(item) { return item._SubjectId === subject.id; });
    if (matches.length === 1) {
      subject.theoryHours = statisticsNumber_(matches[0].DanhSachMH);
      subject.practiceHours = statisticsNumber_(matches[0].ThucHanh);
      subject.examHours = statisticsNumber_(matches[0].Thi);
    }
    if (subject.theoryHours === null || subject.practiceHours === null || subject.examHours === null) warn('Chưa đọc được số giờ lý thuyết, thực hành hoặc thi từ chương trình đào tạo.');
  } catch (error) { warn('Chưa đọc được số giờ lý thuyết, thực hành, thi: ' + String(error.message || error)); }
  const lastRow = sheet.getLastRow(), lastColumn = Math.max(10, sheet.getLastColumn());
  const values = sheet.getRange(4, 1, Math.max(5, lastRow - 3), lastColumn).getValues();
  const at = function(row, column) { return values[row - 4] && values[row - 4][column - 1]; };
  const threshold = statisticsNumber_(at(4, 9)), limit = statisticsNumber_(at(8, 10));
  subject.thresholdPercent = threshold !== null && threshold <= 100 ? threshold : null;
  subject.maxAbsenceHours = limit;
  if (subject.thresholdPercent === null) warn('Ngưỡng nghỉ tại I4 chưa hợp lệ; cần kiểm tra tệp nguồn.');
  if (limit === null) warn('Giờ nghỉ tối đa tại J8 chưa hợp lệ; chưa thể phân loại điều kiện dự thi.');
  const totalHours = subject.totalHours;
  let progress = 0, sessionCount = 0, startDate = '', invalidSession = false;
  for (let column = 11; column <= lastColumn; column++) {
    const rawDate = at(6, column), rawSession = at(7, column), rawHours = at(8, column);
    if (![rawDate, rawSession, rawHours].some(function(value) { return String(value == null ? '' : value).trim(); })) continue;
    const date = statisticsDate_(rawDate), session = webNormalizeKey_(rawSession), hours = statisticsNumber_(rawHours);
    if (!date || ['sang', 'chieu', 's', 'c'].indexOf(session) < 0 || hours === null || hours <= 0) { invalidSession = true; continue; }
    sessionCount++;
    progress += hours;
    if (!startDate || date < startDate) startDate = date;
  }
  const progressError = statisticsSourceError_(at(4, 4));
  subject.progressHours = invalidSession || progressError ? null : statisticsRound_(progress);
  subject.sessionCount = sessionCount;
  subject.startDate = startDate;
  if (invalidSession) warn('Một số cột buổi học thiếu hoặc lỗi ngày/buổi/số giờ; tiến độ chưa xác định đầy đủ.');
  if (progressError) warn('Ô tiến độ D4 đang lỗi công thức; cần kiểm tra tệp nguồn.');
  const roster = lastRow >= 9 ? sheet.getRange(9, 1, lastRow - 8, 3).getDisplayValues() : [];
  const summary = {studentCount:0, absentHours:0, excusedHours:0, totalAbsenceHours:0, atRiskCount:0, clearCount:0, warningCount:0, exceededCount:0, unknownCount:0};
  let unknownAbsent = false, unknownExcused = false, unknownTotal = false;
  const students = [], unknownRows = [];
  roster.forEach(function(row, index) {
    const sourceRow = index + 9, id = String(row[1] || '').trim(), originalName = String(row[2] || '').trim();
    if (!id && !originalName) return;
    const nameError = !originalName || statisticsSourceError_(originalName) || statisticsSourceError_(id);
    let excused = statisticsNumber_(at(sourceRow, 6)), absent = statisticsNumber_(at(sourceRow, 7)), total = statisticsNumber_(at(sourceRow, 5));
    const rawPercent = at(sourceRow, 8), percentNumber = typeof rawPercent === 'string' && /%\s*$/.test(rawPercent) ? statisticsNumber_(rawPercent.replace(/%\s*$/, '')) : null;
    const ratio = statisticsNumber_(rawPercent);
    let percent = percentNumber !== null ? percentNumber : ratio !== null ? statisticsRound_(ratio * 100) : null;
    const sourceStatus = webNormalizeKey_(at(sourceRow, 9));
    const sourceRisk = {dudk:'clear', dudieukien:'clear', canhbao:'warning', camthi:'exceeded'}[sourceStatus] || '';
    let markError = false;
    for (let column = 11; column <= lastColumn; column++) {
      const mark = String(at(sourceRow, column) == null ? '' : at(sourceRow, column)).trim();
      if (mark && !/^(?:\d+(?:[.,]\d+)?)\s*[PK]$/i.test(mark)) { markError = true; break; }
    }
    // SUM/IFERROR trong mẫu có thể bỏ qua một ô điểm danh đang lỗi.
    // Không trình bày kết quả tổng bị thiếu đó như một số giờ nghỉ đã xác định.
    if (markError) { excused = null; absent = null; total = null; percent = null; }
    const inconsistent = total !== null && excused !== null && absent !== null && Math.abs(total - excused - absent) > 0.0001;
    const expectedRisk = total !== null && limit !== null ? total > limit ? 'exceeded' : total === limit ? 'warning' : 'clear' : '';
    const percentMismatch = total !== null && totalHours !== null && percent !== null && Math.abs(percent - total / totalHours * 100) > 0.01;
    const unknown = nameError || total === null || excused === null || absent === null || percent === null || limit === null || subject.thresholdPercent === null || totalHours === null || !sourceRisk || sourceRisk !== expectedRisk || inconsistent || percentMismatch || markError;
    const risk = unknown ? 'unknown' : expectedRisk;
    if (unknown) unknownRows.push(sourceRow);
    const student = {id:statisticsSourceError_(id) ? '' : id, stt:String(row[0] || '').trim() || String(index + 1), name:!originalName || statisticsSourceError_(originalName) ? 'Chưa đọc được họ tên (hàng ' + sourceRow + ')' : originalName, absentHours:absent, excusedHours:excused, totalAbsenceHours:total, absencePercent:percent, risk:risk};
    students.push(student);
    summary.studentCount++;
    summary[risk + 'Count']++;
    if (risk === 'warning' || risk === 'exceeded') summary.atRiskCount++;
    if (absent === null) unknownAbsent = true; else summary.absentHours += absent;
    if (excused === null) unknownExcused = true; else summary.excusedHours += excused;
    if (total === null || inconsistent) unknownTotal = true; else summary.totalAbsenceHours += total;
  });
  if (unknownRows.length) warn('Có ' + unknownRows.length + ' học sinh cần kiểm tra dữ liệu hoặc công thức tại hàng ' + unknownRows.slice(0, 10).join(', ') + (unknownRows.length > 10 ? ', …' : '') + ' trong tệp nguồn.');
  summary.absentHours = unknownAbsent ? null : statisticsRound_(summary.absentHours);
  summary.excusedHours = unknownExcused ? null : statisticsRound_(summary.excusedHours);
  summary.totalAbsenceHours = unknownTotal ? null : statisticsRound_(summary.totalAbsenceHours);
  statisticsOrderStudents_(students, canonicalRoster, warn);
  return {periodType:'class', className:className, profession:webInfoClass_(className).profession, department:webInfoClass_(className).department, printSettings:statisticsPrintReadSettings_(book,'S'+sheet.getSheetId()), subjects:subjects, subject:subject, students:students, summary:summary, warnings:warnings, updatedAt:new Date().toISOString()};
}

function getMonthlyStatisticsDashboard(payload) {
  const p = payload || {}, className = String(p.className || '').trim(), month = Number(p.month);
  if (!className || className.length > 100) throw new Error('Vui lòng chọn lớp để xem thống kê.');
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('Vui lòng chọn tháng từ 1 đến 12.');
  const file = webClassFile_(appConfig_().folders.statistics, className, 'thống kê lớp ' + className);
  const book = SpreadsheetApp.openById(file.getId());
  const sheets = book.getSheets().filter(function(sheet) { return webNormalizeKey_(sheet.getName()) !== webNormalizeKey_('Môn Học') && !/^__IN_[SM]\d+$/.test(sheet.getName()); });
  if (!sheets.length) throw new Error('Tệp thống kê lớp ' + className + ' chưa có trang môn học.');
  const warnings = [], warn = function(message) { if (warnings.indexOf(message) < 0) warnings.push(message); };
  const roster = statisticsRoster_(className), students = roster.map(function(student) {
    return {id:student.id, stt:student.stt, name:student.name, absentHours:0, excusedHours:0, totalAbsenceHours:0, absencePercent:null, risk:'clear', _invalid:false};
  });
  const byId = Object.create(null), byName = Object.create(null);
  students.forEach(function(student, index) {
    if (student.id) byId[student.id] = index;
    const name = webNormalizeKey_(student.name);
    if (name && byName[name] == null) byName[name] = index;
  });
  let teachingHours = 0, sessionCount = 0, invalidSession = false;
  sheets.forEach(function(sheet) {
    const lastRow = sheet.getLastRow(), lastColumn = sheet.getLastColumn();
    if (lastRow < 9 || lastColumn < 11) return;
    const metadata = sheet.getRange(6, 11, 3, lastColumn - 10).getValues();
    const columns = [];
    metadata[0].forEach(function(rawDate, offset) {
      const date = statisticsDate_(rawDate);
      if (!date || Number(date.slice(5,7)) !== month) return;
      const session = webNormalizeKey_(metadata[1][offset]), hours = statisticsNumber_(metadata[2][offset]);
      if (['sang','chieu','s','c'].indexOf(session) < 0 || hours === null || hours <= 0) { invalidSession = true; return; }
      columns.push({column:offset + 11, hours:hours});
      teachingHours += hours;
      sessionCount++;
    });
    if (!columns.length) return;
    const rows = sheet.getRange(9, 1, lastRow - 8, lastColumn).getDisplayValues();
    rows.forEach(function(row, offset) {
      const id = String(row[1] || '').trim(), name = String(row[2] || '').trim();
      if (!id && !name) return;
      let index = id && byId[id] != null ? byId[id] : byName[webNormalizeKey_(name)];
      if (index == null) {
        index = students.length;
        const extra = {id:id, stt:String(row[0] || '').trim() || String(index + 1), name:name || 'Chưa xác định họ tên', absentHours:0, excusedHours:0, totalAbsenceHours:0, absencePercent:null, risk:'unknown', _invalid:true};
        students.push(extra);
        if (id) byId[id] = index;
        warn('Có học sinh trong tệp thống kê chưa khớp với 01-DanhSach.');
      }
      const student = students[index], sourceRow = offset + 9;
      columns.forEach(function(item) {
        const mark = String(row[item.column - 1] || '').trim();
        if (!mark) return;
        const match = mark.match(/^(\d+(?:[.,]\d+)?)\s*([PK])$/i);
        const markedHours = match ? statisticsNumber_(match[1]) : null;
        if (markedHours === null) { student._invalid = true; return; }
        if (match[2].toUpperCase() === 'P') student.excusedHours += markedHours;
        else student.absentHours += markedHours;
      });
    });
  });
  if (invalidSession) warn('Một số buổi trong tháng thiếu ngày, buổi hoặc số giờ hợp lệ; tổng thống kê tháng có thể chưa đầy đủ.');
  if (!sessionCount) warn('Tháng này chưa có buổi học được ghi nhận trong tệp thống kê.');
  let unknownAbsent = false, unknownExcused = false, unknownTotal = false, absenceStudentCount = 0;
  students.forEach(function(student) {
    student.totalAbsenceHours = statisticsRound_(student.absentHours + student.excusedHours);
    student.absencePercent = teachingHours > 0 ? statisticsRound_(student.totalAbsenceHours / teachingHours * 100) : null;
    if (invalidSession) student._invalid = true;
    student.risk = student._invalid ? 'unknown' : student.totalAbsenceHours > 0 ? 'warning' : 'clear';
    if (student.risk === 'warning') absenceStudentCount++;
    if (student._invalid) {
      student.absentHours = student.excusedHours = student.totalAbsenceHours = student.absencePercent = null;
      unknownAbsent = unknownExcused = unknownTotal = true;
    }
    delete student._invalid;
  });
  const summary = {studentCount:students.length, absentHours:0, excusedHours:0, totalAbsenceHours:0, atRiskCount:absenceStudentCount,
    clearCount:0, warningCount:0, exceededCount:0, unknownCount:0};
  students.forEach(function(student) {
    summary[student.risk + 'Count']++;
    if (student.absentHours == null) unknownAbsent = true; else summary.absentHours += student.absentHours;
    if (student.excusedHours == null) unknownExcused = true; else summary.excusedHours += student.excusedHours;
    if (student.totalAbsenceHours == null) unknownTotal = true; else summary.totalAbsenceHours += student.totalAbsenceHours;
  });
  summary.absentHours = unknownAbsent ? null : statisticsRound_(summary.absentHours);
  summary.excusedHours = unknownExcused ? null : statisticsRound_(summary.excusedHours);
  summary.totalAbsenceHours = unknownTotal ? null : statisticsRound_(summary.totalAbsenceHours);
  if (students.some(function(student) { return student.risk === 'unknown'; })) warn('Có học sinh cần kiểm tra dữ liệu điểm danh trong tệp nguồn.');
  return {periodType:'month', className:className, profession:webInfoClass_(className).profession, department:webInfoClass_(className).department, month:month, monthLabel:'Tháng ' + month, printSettings:statisticsPrintReadSettings_(book,'M'+month), students:students, summary:summary,
    warnings:warnings, sessionCount:sessionCount, teachingHours:teachingHours ? statisticsRound_(teachingHours) : null, updatedAt:new Date().toISOString()};
}

function statisticsExportSource_(payload, className) {
  if((payload||{}).category==='eligibility')return eligibilityExportSource_(className,payload.subjectId);
  const category = (payload || {}).category, monthly = category === 'statistics-month', grades = category === 'grades';
  const folder = grades ? appConfig_().folders.grades : monthly ? appConfig_().folders.attendance : appConfig_().folders.statistics;
  const file = webClassFile_(folder, className, (grades ? 'bảng điểm ' : monthly ? 'điểm danh ' : 'thống kê lớp ') + className);
  return {file:file, gid:'', monthly:monthly, grades:grades};
}

function getStatisticsSourceUrl(payload) {
  const p = payload || {}, className = String(p.className || '').trim();
  if (!className || className.length > 100) throw new Error('Vui lòng chọn lớp để mở tệp nguồn.');
  const source = statisticsExportSource_(p, className), file = source.file;
  let gid = source.gid;
  if (!source.eligibility && !source.monthly && p.subjectId != null && String(p.subjectId).trim()) {
    const subjectId = String(p.subjectId).trim();
    if (subjectId.length > 100) throw new Error('Môn học đã chọn không hợp lệ.');
    const sheet = SpreadsheetApp.openById(file.getId()).getSheetByName(subjectId);
    if (!sheet) throw new Error('Không tìm thấy môn đã chọn trong tệp thống kê của lớp ' + className + '.');
    gid = String(sheet.getSheetId());
  }
  const base = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(file.getId()) + '/edit';
  return {url:gid ? base + '?gid=' + encodeURIComponent(gid) + '#gid=' + encodeURIComponent(gid) : base,
    className:className, gid:gid};
}

function downloadStatisticsWorkbook(payload) {
  const p = payload || {}, className = String(p.className || '').trim();
  if (!className || className.length > 100) throw new Error('Vui lòng chọn lớp để tải tệp Excel.');
  const source = statisticsExportSource_(p, className), file = source.file, monthly = source.monthly;
  const filename = source.filename || className + (source.grades ? ' - Bang Diem' : ' - Diem Danh - ' + (monthly ? 'Thang' : 'Lop')) + '.xlsx';
  const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(file.getId()) + '/export?format=xlsx';
  const response = UrlFetchApp.fetch(url, {headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions:true});
  if (response.getResponseCode() !== 200) throw new Error('Không xuất được tệp Excel (HTTP ' + response.getResponseCode() + '). Hãy thử lại.');
  const blob = response.getBlob();
  if (!/^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet(?:;|$)/i.test(blob.getContentType())) throw new Error('Dữ liệu xuất không phải tệp XLSX. Hãy thử lại.');
  return {filename:filename, mimeType:mimeType, data:Utilities.base64Encode(blob.getBytes())};
}
