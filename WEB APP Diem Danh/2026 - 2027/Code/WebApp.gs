function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Điểm danh học sinh')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}
function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }


// Chỉ cache cấu hình trong 60 giây; điểm danh, tên/hàng học sinh và tiến độ luôn đọc thật.
function webCacheRead_(key, loader) {
  let cache, cacheKey;
  try {
    const epoch = PropertiesService.getScriptProperties().getProperty('WEB_METADATA_EPOCH') || '0';
    cacheKey = 'web-metadata-v2:' + epoch + ':' + key;
    if (cacheKey.length <= 240) {
      cache = CacheService.getScriptCache();
      const saved = cache.get(cacheKey);
      if (saved) return JSON.parse(saved);
    }
  } catch (error) { cache = null; }
  const value = loader();
  try { if (cache) cache.put(cacheKey, JSON.stringify(value), 60); } catch (error) { /* Cache đầy: vẫn dùng dữ liệu thật. */ }
  return value;
}

function webCacheInvalidate_() {
  PropertiesService.getScriptProperties().setProperty('WEB_METADATA_EPOCH', Date.now() + '-' + Math.random());
}

function webRosterFiles_() {
  return webCacheRead_('classes', webRosterFilesRead_);
}

function webRosterFilesRead_() {
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const folder = classListUnique_(root.getFoldersByName(appConfig_().folders.rosters), appConfig_().folders.rosters);
  const files = folder.getFiles();
  const result = {};
  while (files.hasNext()) {
    const file = files.next();
    if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) continue;
    if (result[file.getName()]) throw new Error('Trùng tên lớp: ' + file.getName());
    result[file.getName()] = file.getId();
  }
  return result;
}

function webNormalizeKey_(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function webHeaderIndex_(headers, candidates) {
  const normalized = headers.map(webNormalizeKey_);
  for (let i = 0; i < candidates.length; i++) {
    const index = normalized.indexOf(webNormalizeKey_(candidates[i]));
    if (index >= 0) return index;
  }
  return -1;
}

// Resolve the teacher schema once by header, never by a remembered column letter.
// All aliases count toward uniqueness so a second possible name column cannot
// silently redirect an append when INFO/GiaoVien is rearranged.
function webTeacherColumn_(headers, field) {
  const schemas = {
    name: {headers:['Họ Và Tên Giáo Viên', 'Họ và tên', 'Tên giáo viên'], label:'Họ và tên giáo viên'},
    department: {headers:['Khoa', 'ID_KHOA'], label:'Khoa'}
  };
  const schema = schemas[field || 'name'];
  if (!schema) throw new Error('Trường danh mục giáo viên không hợp lệ.');
  const keys = schema.headers.map(webNormalizeKey_);
  const matches = [];
  (headers || []).forEach(function(header, index) {
    if (keys.indexOf(webNormalizeKey_(header)) >= 0) matches.push(index);
  });
  if (matches.length !== 1) throw new Error('INFO/GiaoVien cần đúng một cột ' + schema.label + ' (thiếu hoặc trùng tiêu đề).');
  return matches[0];
}

function webSheetByName_(spreadsheet, name) {
  const wanted = webNormalizeKey_(name);
  const matches = spreadsheet.getSheets().filter(function(sheet) {
    return webNormalizeKey_(sheet.getName()) === wanted;
  });
  if (matches.length !== 1) throw new Error('Không tìm thấy duy nhất sheet ' + name + '.');
  return matches[0];
}

function webInfoClass_(className) {
  return webCacheRead_('info:' + className, function() { return webInfoClassRead_(className); });
}

function webInfoClassRead_(className) {
  const infoBook = SpreadsheetApp.openById(WEB_APP_INFO_ID_);
  const sheet = webSheetByName_(infoBook, 'INFO');
  return webInfoClassFromRows_(className, sheet.getDataRange().getDisplayValues());
}

function webInfoClassFromRows_(className, values) {
  const classIndex = webHeaderIndex_(values[0] || [], ['ID_LOP']);
  const selectedValues = [values[0] || []].concat(values.slice(1).filter(function(row) { return String(row[classIndex] || '').trim() === String(className || '').trim(); }));
  const items = classListReadRows_(selectedValues, ['ID_NGHE']);
  if (!items.length) throw new Error('Không tìm thấy lớp ' + className + ' trong INFO.');
  return {className: items[0].ID_LOP, department: items[0].ID_KHOA, departments: items[0].departments, profession: items[0].ID_NGHE, school: items[0].ID_TRUONG};
}

function webTeachers_(department) {
  return webCacheRead_('teachers:' + department, function() { return webTeachersRead_(department); });
}

function webTeachersRead_(department) {
  const infoBook = SpreadsheetApp.openById(WEB_APP_INFO_ID_);
  const sheet = webSheetByName_(infoBook, 'GiaoVien');
  const rows = sheet.getDataRange().getDisplayValues();
  const headers = rows.shift() || [];
  const nameColumn = webTeacherColumn_(headers, 'name');
  const departmentColumn = webTeacherColumn_(headers, 'department');
  const wantedDepartments = (Array.isArray(department) ? department : String(department || '').split(' / ')).map(webNormalizeKey_);
  const seen = Object.create(null);
  const teachers = [];
  rows.forEach(function(row) {
    const name = String(row[nameColumn] || '').trim();
    const teacherDepartment = String(row[departmentColumn] || '').trim();
    if (!name || wantedDepartments.indexOf(webNormalizeKey_(teacherDepartment)) < 0) return;
    const key = webNormalizeKey_(name);
    if (seen[key]) return;
    seen[key] = true;
    teachers.push(name);
  });
  return teachers;
}

function webCurriculumSheet_(profession, className) {
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const folder = classListUnique_(root.getFoldersByName(appConfig_().folders.curricula), appConfig_().folders.curricula);
  const file = curriculaFileFor_(folder, className, profession);
  const book = SpreadsheetApp.openById(file.getId());
  const names = [className + ' – ' + profession, profession, 'ChuongTrinhDaoTao'].map(webNormalizeKey_);
  const matches = book.getSheets().filter(function(sheet) {
    return names.indexOf(webNormalizeKey_(sheet.getName())) >= 0;
  });
  if (matches.length !== 1) throw new Error('Chương trình đào tạo lớp ' + className + ': cần duy nhất một sheet theo tên lớp/nghề, tên nghề hoặc ChuongTrinhDaoTao. Các sheet hiện có: ' + book.getSheets().map(function(sheet) { return sheet.getName(); }).join(', ') + '.');
  return matches[0];
}

function webClassFile_(folderName, className, description) {
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const folder = classListUnique_(root.getFoldersByName(folderName), folderName);
  const file = classListUnique_(folder.getFilesByName(className), description || className);
  if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) {
    throw new Error('Tệp ' + className + ' trong ' + folderName + ' phải là Google Trang tính.');
  }
  return file;
}

function webStatisticsSubject_(book, subjectId) {
  const wanted = webNormalizeKey_(subjectId);
  const matches = book.getSheets().filter(function(sheet) {
    return webNormalizeKey_(sheet.getName()) === wanted;
  });
  if (matches.length !== 1) return {startDate: '', progress: ''};
  const sheet = matches[0];
  const values = sheet.getRange('D4:K6').getDisplayValues();
  const progressText = String(values[0][0] || '').trim();
  const progressMatch = progressText.match(/tiến độ\s*:\s*(.*?)\s*giờ/i);
  return {
    startDate: String(values[2][7] || '').trim(),
    progress: progressMatch ? String(progressMatch[1] || '').trim() : ''
  };
}

function webCurriculumData_(profession, className) {
  return webCacheRead_('curriculum:' + JSON.stringify([profession,className]), function() {
    return webCurriculumDataRead_(profession, className);
  });
}

function webCurriculumDataRead_(profession, className) {
  const sheet = webCurriculumSheet_(profession, className);
  const values = sheet.getDataRange().getDisplayValues();
  const subjects = gradesSubjects_(sheet, false, values);
  const headers = values[0] || [];
  const columns = {
    id: webHeaderIndex_(headers, ['ID_MH']),
    name: webHeaderIndex_(headers, ['Môn Học', 'Tên môn học']),
    type: webHeaderIndex_(headers, ['MH-MD', 'Môn học/Mô đun']),
    semester: webHeaderIndex_(headers, ['Học Kỳ', 'Học kỳ']),
    total: webHeaderIndex_(headers, ['Tổng số giờ']),
    theory: webHeaderIndex_(headers, ['Lý thuyết']),
    practice: webHeaderIndex_(headers, ['Thực hành']),
    exam: webHeaderIndex_(headers, ['Thi'])
  };
  if (columns.type < 0) columns.type = 3; // Cột D phân loại môn học/mô đun.
  const details = subjects.map(function(subject) {
    const row = values[subject.sourceRow - 1] || [];
    const cell = function(column, fallback) {
      return column < 0 ? String(fallback == null ? '' : fallback).trim() : String(row[column] || '').trim();
    };
    const theory = cell(columns.theory, subject.theory);
    const practice = cell(columns.practice, subject.practice);
    const exam = cell(columns.exam, subject.exam);
    const totalValue = cell(columns.total, '');
    const total = totalValue || [theory, practice, exam].reduce(function(sum, value) {
      return sum + (Number(String(value).replace(',', '.')) || 0);
    }, 0);
    const subjectId = subject.id;
    return {
      TenMH: subject.name,
      MH_MD: cell(columns.type, subject.type),
      HocKy: cell(columns.semester, ''),
      TongSoGio: String(total),
      NgayBatDau: '',
      TienDo: '',
      DanhSachMH: theory,
      ThucHanh: practice,
      Thi: exam,
      _Row: subject.sourceRow,
      _SubjectId: subjectId,
      _SubjectColumn: columns.name < 0 ? 2 : columns.name + 1,
      _StartDateColumn: 0,
      _ProgressColumn: 0
    };
  });
  return {subjects: subjects.map(function(subject) { return subject.name; }), subjectDetails: details};
}

function webSubjectData_(profession, className) {
  const data = webCurriculumData_(profession, className);
  const statisticsFile = webClassFile_(appConfig_().folders.statistics, className, 'thống kê ' + className);
  const statisticsBook = SpreadsheetApp.openById(statisticsFile.getId());
  return {subjects:data.subjects,subjectDetails:data.subjectDetails.map(function(subject) {
    const statistics = webStatisticsSubject_(statisticsBook, subject._SubjectId);
    return Object.assign({}, subject, {NgayBatDau:statistics.startDate,TienDo:statistics.progress});
  })};
}

function getAppConfig() {
  return {classes: Object.keys(webRosterFiles_()).sort()};
}

function webProfileClassFields_() {
  return {
    GVCNNghe: {headers: ['Giáo viên chủ nhiệm lớp nghề', 'Giáo viên chủ nhiệm nghề', 'GVCN nghề', 'GVCN lớp nghề', 'Giáo viên chủ nhiệm', 'GVCN'], createMissing: true, text: true},
    PhanNhomNghe: {headers: ['Phân nhóm lớp nghề', 'Phân nhóm nghề', 'Phân tổ lớp nghề', 'Phân tổ nghề', 'Phân nhóm', 'Phân tổ'], createMissing: true, text: true, choices: ['-', 'Tổ 1', 'Tổ 2', 'Tổ 3', 'Tổ 4'], defaultValue: '-'},
    ChucVuNghe: {headers: ['Chức vụ lớp nghề', 'Chức vụ nghề', 'Chức vụ'], createMissing: true, text: true, role: true, defaultValue: 'Tổ viên'},
    GVCNVanHoa: {headers: ['Giáo viên chủ nhiệm lớp văn hóa', 'Giáo viên chủ nhiệm văn hóa', 'GVCN văn hóa', 'GVCN lớp văn hóa'], createMissing: true, text: true},
    PhanNhomVanHoa: {headers: ['Phân nhóm lớp văn hóa', 'Phân nhóm văn hóa', 'Phân tổ lớp văn hóa', 'Phân tổ văn hóa'], createMissing: true, text: true},
    ChucVuVanHoa: {headers: ['Chức vụ lớp văn hóa', 'Chức vụ văn hóa'], createMissing: true, text: true, role: true, defaultValue: 'Tổ viên'}
  };
}

function webRosterStudents_(rosterFile, className, profession) {
  return webRosterStudentsFromRows_(webRosterSheet_(rosterFile, className).getDataRange().getDisplayValues(), profession);
}

function webRosterSheet_(rosterFile, className) {
  const book = SpreadsheetApp.openById(rosterFile.getId());
  const sheets = book.getSheets().filter(function(sheet) {
    return webNormalizeKey_(sheet.getRange('C1').getDisplayValue()) === webNormalizeKey_('Họ và tên');
  });
  if (sheets.length !== 1) throw new Error('Không xác định được duy nhất trang danh sách học sinh của lớp ' + className + '.');
  return sheets[0];
}

function webRosterStudentsFromRows_(values, profession) {
  const headers = values[0] || [];
  const fields = {
    STT: ['STT'],
    MSSV: ['MSSV', 'Mã học sinh', 'Mã HS'],
    HoVaTen: ['Họ và tên', 'Họ tên'],
    NgaySinh: ['Ngày sinh'],
    TrangThaiNghe: ['Trạng thái học nghề'],
    LopVanHoa: ['Lớp văn hóa'],
    TrangThaiVanHoa: ['Trạng thái học văn hóa'],
    SDT_HS: ['Số điện thoại học sinh', 'SĐT HS', 'SĐT học sinh'],
    CCCD: ['CCCD'],
    BHYT: ['BHYT'],
    TenCha: ['Họ và tên ba', 'Tên cha', 'Họ tên cha'],
    SDT_Cha: ['Số điện thoại ba', 'SĐT cha'],
    TenMe: ['Họ và tên mẹ', 'Tên mẹ', 'Họ tên mẹ'],
    SDT_Me: ['Số điện thoại mẹ', 'SĐT mẹ'],
    DiaChi: ['Địa chỉ'],
    GhiChu: ['Ghi chú']
  };
  const classFields = webProfileClassFields_();
  Object.keys(classFields).forEach(function(key) { fields[key] = classFields[key].headers; });
  const indexes = {};
  Object.keys(fields).forEach(function(key) { indexes[key] = webHeaderIndex_(headers, fields[key]); });
  const defaults = Object.assign({TrangThaiNghe: webProfileFieldConfig_('TrangThaiNghe'),
    TrangThaiVanHoa: webProfileFieldConfig_('TrangThaiVanHoa')}, classFields);
  if (webHomeroomTeacherColumnValid_(headers)) indexes.GVCNNghe = WEB_HOMEROOM_TEACHER_COLUMN_;
  const students = values.slice(1).filter(function(row) {
    return String(row[indexes.HoVaTen] || '').trim();
  }).map(function(row) {
    const student = {};
    Object.keys(fields).forEach(function(key) {
      const index = indexes[key];
      student[key] = index < 0 ? '' : String(row[index] || '').trim();
      const config = defaults[key];
      if (!student[key] && config && config.defaultValue) student[key] = config.defaultValue;
    });
    student.LopNghe = profession;
    return student;
  });
  const teacher = webHomeroomSingleTeacher_(students.map(function(student) { return student.GVCNNghe; }));
  students.forEach(function(student) { student.GVCNNghe = teacher; });
  return students;
}

function getClassData(className) {
  const cleanClassName = String(className || '').trim();
  const rosterFile = webClassFile_(appConfig_().folders.rosters, cleanClassName, 'danh sách lớp ' + cleanClassName);
  const classInfo = webInfoClass_(cleanClassName);
  const students = webRosterStudents_(rosterFile, cleanClassName, classInfo.profession);
  const photoIndex = settingsPhotoIndex_(settingsPhotoFolder_(cleanClassName, false));
  students.forEach(function(student) {
    const matches = settingsPhotoCandidates_(photoIndex, student);
    student.PhotoFileId = matches.length ? matches[0].getId() : '';
  });
  // Progress is read later for the selected subject by prepareAttendanceSession.
  // Avoid opening 04-ThongKe and reading every subject before the class can load.
  const curriculum = webCurriculumData_(classInfo.profession, cleanClassName);
  // Xác minh lớp điểm danh đúng cấu trúc thư mục trước khi giao diện dùng lớp.
  webClassFile_(appConfig_().folders.attendance, cleanClassName, 'điểm danh ' + cleanClassName);
  return {
    className: cleanClassName,
    profession: classInfo.profession,
    teachers: webTeachers_(classInfo.department),
    subjects: curriculum.subjects,
    subjectDetails: curriculum.subjectDetails,
    students: students
  };
}

const WEB_HOMEROOM_TEACHER_COLUMN_ = 6;

function webHomeroomTeacherColumnValid_(headers) {
  return webProfileClassFields_().GVCNNghe.headers.map(webNormalizeKey_)
    .includes(webNormalizeKey_(headers[WEB_HOMEROOM_TEACHER_COLUMN_]));
}

function webFillBlankRosterProfile_(sheet, includeNumberedRows) {
  const range = sheet.getDataRange();
  const display = range.getDisplayValues();
  const headers = display[0] || [];
  const nameColumn = webHeaderIndex_(headers, ['Họ và tên', 'Họ tên']);
  if (nameColumn < 0) return display;
  const sttColumn = webHeaderIndex_(headers, ['STT']);
  const studentRows = [];
  display.slice(1).forEach(function(row, index) {
    if (String(row[nameColumn] || '').trim() || (includeNumberedRows && String(row[sttColumn] || '').trim())) {
      studentRows.push(index + 1);
    }
  });
  if (!studentRows.length) return display;
  const defaults = ['TrangThaiNghe', 'TrangThaiVanHoa', 'PhanNhomNghe'].map(function(field) {
    const config = webProfileFieldConfig_(field);
    return {column: webHeaderIndex_(headers, config.headers), value: config.defaultValue};
  }).filter(function(item) {
    return item.column >= 0 && studentRows.some(function(row) { return display[row][item.column] === ''; });
  });
  if (!defaults.length) return display;
  const values = range.getValues();
  const formulas = range.getFormulas();
  defaults.forEach(function(item) {
    const rows = studentRows.filter(function(row) {
      return values[row][item.column] === '' && formulas[row][item.column] === '';
    });
    if (!rows.length) return;
    const column = classRosterColumnLetter_(item.column);
    sheet.getRangeList(rows.map(function(row) { return column + (row + 1); })).setValue(item.value);
    rows.forEach(function(row) { display[row][item.column] = item.value; });
  });
  return display;
}

function webInitializeRosterProfile_(sheet) {
  const headers = webFillBlankRosterProfile_(sheet, true)[0] || [];
  // Mẫu cũ thiếu cột Giới tính. Chỉ chỉnh bố cục trên bản sao vừa tạo.
  if (webHeaderIndex_(headers, webProfileClassFields_().GVCNNghe.headers) === 5 &&
      webHeaderIndex_(headers, ['Lớp nghề']) === 4 && webHeaderIndex_(headers, ['Trạng thái học nghề']) === 6 &&
      webHeaderIndex_(headers, ['Giới tính']) < 0) {
    sheet.insertColumnBefore(5);
    sheet.getRange(1, 5).setValue('Giới tính');
  }
}

function webHomeroomSingleTeacher_(names) {
  const nonempty = names.filter(Boolean);
  if (!nonempty.length) return '';
  const first = nonempty[0].normalize('NFC').replace(/\s+/g, ' ').toLocaleLowerCase('vi');
  return nonempty.every(function(name) {
    return name.normalize('NFC').replace(/\s+/g, ' ').toLocaleLowerCase('vi') === first;
  }) ? nonempty[0] : '';
}

function getHomeroomClassInfo(className) {
  const clean = String(className || '').trim();
  if (!clean) throw new Error('Vui lòng chọn lớp.');
  const classInfo = webInfoClass_(clean);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const file = webClassFile_(appConfig_().folders.rosters, clean, 'danh sách lớp ' + clean);
    settingsAssertFileInRoot_(file);
    const sheet = webRosterSheet_(file, clean);
    const values = webFillBlankRosterProfile_(sheet, false);
    SpreadsheetApp.flush();
    const students = webRosterStudentsFromRows_(values, classInfo.profession);
    return {className: clean, teacher: students.length ? students[0].GVCNNghe : '', students: students};
  } finally {
    lock.releaseLock();
  }
}

function webHomeroomCellUpdate_(sheetId, rowIndex, columnIndex, value) {
  return {updateCells: {
    start: {sheetId: sheetId, rowIndex: rowIndex, columnIndex: columnIndex},
    rows: [{values: [{userEnteredValue: {stringValue: value}}]}],
    fields: 'userEnteredValue'
  }};
}

function saveHomeroomClassTeacher(payload) {
  const data = payload || {};
  const className = String(data.className || '').trim();
  const requested = String(data.teacherName || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const original = String(data.originalTeacher || '').trim();
  if (!className) throw new Error('Vui lòng chọn lớp.');
  if (!requested || requested.length > 150 || /^=/.test(requested)) throw new Error('Họ và tên giáo viên không hợp lệ.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    settingsAssertFileInRoot_(WEB_APP_INFO_ID_);
    const rosterFile = webClassFile_(appConfig_().folders.rosters, className, 'danh sách lớp ' + className);
    settingsAssertFileInRoot_(rosterFile);
    const sheet = webRosterSheet_(rosterFile, className);
    const values = sheet.getDataRange().getDisplayValues();
    const headers = values[0] || [];
    const column = WEB_HOMEROOM_TEACHER_COLUMN_;
    if (!webHomeroomTeacherColumnValid_(headers)) throw new Error('Cột G trong danh sách lớp ' + className + ' cần có tiêu đề Giáo viên chủ nhiệm.');
    const nameIndex = webHeaderIndex_(headers, ['Họ và tên', 'Họ tên']);
    const rows = [];
    values.forEach(function(row, index) { if (index && String(row[nameIndex] || '').trim()) rows.push(index); });
    if (!rows.length) throw new Error('Lớp chưa có học sinh để cập nhật giáo viên chủ nhiệm.');
    const current = webHomeroomSingleTeacher_(rows.map(function(row) { return String(values[row][column] || '').trim(); }));
    const directory = webSheetByName_(SpreadsheetApp.openById(WEB_APP_INFO_ID_), 'GiaoVien');
    const teacherRows = directory.getDataRange().getDisplayValues();
    const nameColumn = webTeacherColumn_(teacherRows[0] || [], 'name');
    const names = teacherRows.slice(1).map(function(row) { return String(row[nameColumn] || '').trim(); }).filter(Boolean);
    const requestedKey = webNormalizeKey_(requested);
    const existing = names.find(function(name) { return name.normalize('NFC') === requested; }) ||
      (requestedKey && names.find(function(name) { return webNormalizeKey_(name) === requestedKey; }));
    if (!existing && data.addTeacher !== true) throw new Error('Giáo viên không còn trong danh sách. Hãy tải lại hoặc chọn Khác.');
    const teacher = existing || requested;
    if (original !== current && teacher !== current) throw new Error('Giáo viên chủ nhiệm đã thay đổi. Hãy tải lại thông tin lớp trước khi lưu.');

    const classSheetId = sheet.getSheetId();
    const rosterRequests = rows.filter(function(row) { return values[row][column] !== teacher; }).map(function(row) {
      return webHomeroomCellUpdate_(classSheetId, row, column, teacher);
    });
    const directoryRequests = [];
    if (!existing) {
      const directoryId = directory.getSheetId();
      const row = Math.max(1, directory.getLastRow());
      const maxRows = directory.getMaxRows();
      if (row >= maxRows) directoryRequests.push({appendDimension: {sheetId: directoryId, dimension: 'ROWS', length: row + 1 - maxRows}});
      directoryRequests.push(webHomeroomCellUpdate_(directoryId, row, nameColumn, teacher));
    }
    // Danh mục dùng chung. Thêm trước để lần thử lại có thể tái sử dụng tên đã ghi.
    if (directoryRequests.length) Sheets.Spreadsheets.batchUpdate({requests: directoryRequests}, WEB_APP_INFO_ID_);
    if (rosterRequests.length) Sheets.Spreadsheets.batchUpdate({requests: rosterRequests}, rosterFile.getId());
    return {className: className, teacher: teacher};
  } finally {
    lock.releaseLock();
  }
}

function webProfileFieldConfig_(field) {
  const fields = {
    TrangThaiNghe: {headers: ['Trạng thái học nghề'], status: ['Còn học', 'Nghỉ học', 'Không học nghề'], defaultValue: 'Còn học'},
    LopVanHoa: {headers: ['Lớp văn hóa']},
    TrangThaiVanHoa: {headers: ['Trạng thái học văn hóa'], status: ['Còn học', 'Nghỉ học', 'Không học văn hóa'], defaultValue: 'Còn học'},
    NgaySinh: {headers: ['Ngày Sinh', 'Ngày sinh']},
    CCCD: {headers: ['CCCD'], text: true},
    BHYT: {headers: ['BHYT'], text: true},
    TenCha: {headers: ['Họ và tên ba']},
    SDT_Cha: {headers: ['Số điện thoại ba'], text: true},
    TenMe: {headers: ['Họ và tên mẹ']},
    SDT_Me: {headers: ['Số điện thoại mẹ'], text: true},
    DiaChi: {headers: ['Địa chỉ']},
    GhiChu: {headers: ['Ghi chú']}
  };
  return fields[field] || webProfileClassFields_()[field] || null;
}

function webMatchStudentRow_(sheet, payload) {
  const values = sheet.getDataRange().getDisplayValues();
  const headers = values[0] || [];
  const sttColumn = webHeaderIndex_(headers, ['STT']);
  const idColumn = webHeaderIndex_(headers, ['MSSV', 'Mã học sinh', 'Mã HS']);
  const nameColumn = webHeaderIndex_(headers, ['Họ và tên', 'Họ tên']);
  const stt = String(payload.studentSTT || '').trim();
  const studentId = String(payload.studentId || '').trim();
  const studentName = String(payload.studentName || '').trim().normalize('NFC');
  if (!stt && !studentId && !studentName) throw new Error('Chưa xác định được học sinh cần sửa.');
  const matches = [];
  for (let index = 1; index < values.length; index++) {
    const row = values[index];
    const sameSTT = !stt || (sttColumn >= 0 && String(row[sttColumn] || '').trim() === stt);
    const sameId = !studentId || (idColumn >= 0 && String(row[idColumn] || '').trim() === studentId);
    const sameName = !studentName || (nameColumn >= 0 && String(row[nameColumn] || '').trim().normalize('NFC') === studentName);
    if (sameSTT && sameId && sameName) matches.push(index + 1);
  }
  if (matches.length !== 1) throw new Error('Không tìm thấy duy nhất học sinh cần sửa trong danh sách lớp.');
  return {row: matches[0], headers: headers};
}

function saveStudentProfileField(payload) {
  const data = payload || {};
  const className = String(data.className || '').trim();
  const field = String(data.field || '').trim();
  const value = String(data.value == null ? '' : data.value).trim();
  if (!className) throw new Error('Lớp không hợp lệ.');
  if (field === 'GVCNNghe') throw new Error('Hãy cập nhật giáo viên chủ nhiệm cho cả lớp tại mục Chủ nhiệm.');
  if (value.length > 1000) throw new Error('Nội dung không được vượt quá 1000 ký tự.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Xác minh duy nhất tệp lớp trong thư mục cho phép, không quét toàn bộ lớp.
    const rosterFile = webClassFile_(appConfig_().folders.rosters, className, 'danh sách lớp ' + className);
    if (field === 'LopNghe') {
      if (!value) throw new Error('Lớp nghề không được để trống.');
      webCurriculumSheet_(value, className);
      const infoBook = SpreadsheetApp.openById(WEB_APP_INFO_ID_);
      const sheet = webSheetByName_(infoBook, 'INFO');
      const values = sheet.getDataRange().getDisplayValues();
      const headers = values.shift() || [];
      const classColumn = webHeaderIndex_(headers, ['ID_LOP']);
      const professionColumn = webHeaderIndex_(headers, ['ID_NGHE']);
      const rows = values.reduce(function(found, row, index) {
        if (String(row[classColumn] || '').trim() === className) found.push(index + 2);
        return found;
      }, []);
      if (!rows.length || professionColumn < 0) throw new Error('Không tìm thấy lớp hoặc cột ID_NGHE trong INFO.');
      rows.forEach(function(row) { sheet.getRange(row, professionColumn + 1).setValue(value); });
      SpreadsheetApp.flush();
      webCacheInvalidate_();
      return {field: field, value: value, classWide: true};
    }

    const config = webProfileFieldConfig_(field);
    if (!config) throw new Error('Trường thông tin không được phép chỉnh sửa.');
    let savedValue = value;
    if (config.choices) {
      savedValue = value || config.defaultValue;
      if (!config.choices.includes(savedValue)) throw new Error('Phân nhóm không hợp lệ.');
    }
    if (config.status) {
      const wanted = webNormalizeKey_(value || config.defaultValue);
      const match = config.status.filter(function(option) { return webNormalizeKey_(option) === wanted; });
      if (match.length !== 1) throw new Error('Trạng thái không hợp lệ.');
      savedValue = match[0];
    }
    if (config.role) {
      savedValue = value || config.defaultValue;
      const roles = ['Lớp trưởng', 'Lớp phó', 'Tổ trưởng', 'Tổ phó', 'Tổ viên'];
      const match = roles.filter(function(option) { return webNormalizeKey_(option) === webNormalizeKey_(savedValue); });
      if (match.length === 1) savedValue = match[0];
    }

    const book = SpreadsheetApp.openById(rosterFile.getId());
    const sheets = book.getSheets().filter(function(item) {
      return webNormalizeKey_(item.getRange('C1').getDisplayValue()) === webNormalizeKey_('Họ và tên');
    });
    if (sheets.length !== 1) throw new Error('Không xác định được duy nhất trang danh sách học sinh của lớp ' + className + '.');
    const target = webMatchStudentRow_(sheets[0], data);
    let column = webHeaderIndex_(target.headers, config.headers);
    if (column < 0) {
      if (!config.createMissing) throw new Error('Không tìm thấy cột ' + config.headers[0] + ' trong danh sách lớp.');
      // Danh sách cũ được bổ sung ở cuối để giữ nguyên các cột mà điểm danh/bảng điểm tham chiếu.
      column = target.headers.length;
      const maxColumns = sheets[0].getMaxColumns();
      if (column >= maxColumns) sheets[0].insertColumnsAfter(maxColumns, column + 1 - maxColumns);
      sheets[0].getRange(1, column + 1).setValue(config.headers[0]);
    }
    const cell = sheets[0].getRange(target.row, column + 1);
    if (config.text) cell.setNumberFormat('@');
    cell.setValue(savedValue);
    SpreadsheetApp.flush();
    return {field: field, value: savedValue};
  } finally {
    lock.releaseLock();
  }
}

function saveStudentNote(payload) {
  const data = payload || {};
  const result = saveStudentProfileField({
    className: data.className,
    studentSTT: data.studentSTT,
    studentName: data.studentName,
    field: 'GhiChu',
    value: data.note
  });
  return {note: result.value};
}
function saveAttendance(payload) {
  const started = Date.now();
  const p = payload || {}, name = String(p.studentName || '').trim();
  const subject = String(p.subject || '').trim();
  const isOtherSubject = p.subjectIsOther === true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.attendanceDate || '') || !['S','C'].includes(p.session) || !['PRESENT','ABSENT','EXCUSED'].includes(p.status)) throw new Error('Ngày, buổi hoặc trạng thái không hợp lệ.');
  const hours = Number(p.hoursPerSession);
  if (!name || !p.teacher || !subject || subject.length > 100 || !Number.isFinite(hours) || hours <= 0) throw new Error('Thiếu học sinh, giáo viên, môn học hoặc số giờ.');
  p.subject = subject;
  const date = new Date(p.attendanceDate + 'T12:00:00+07:00');
  if (Utilities.formatDate(date, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd') !== p.attendanceDate) throw new Error('Ngày không hợp lệ.');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const monthly = SpreadsheetApp.openById(webClassFile_(appConfig_().folders.attendance, p.className, 'điểm danh').getId()).getSheetByName('T' + Number(p.attendanceDate.slice(5,7)));
    if (!monthly) throw new Error('Không tìm thấy tháng điểm danh.');
    if (isOtherSubject) {
      const mc = 5 + (Number(p.attendanceDate.slice(8))-1)*2 + (p.session === 'C' ? 1 : 0);
      const monthData = attendanceReadMonth_(monthly, mc);
      const mr = attendanceStudentRow_(monthly, monthData.rows, 1, name);
      const mark = p.status === 'ABSENT' ? 'V' : p.status === 'EXCUSED' ? 'P' : '';
      const monthlyCell = monthly.getRange(mr,mc), cell = monthlyCell.getA1Notation();
      if (monthData.marks[0][0] !== p.teacher || monthData.marks[1][0] !== subject) {
        monthly.getRange(7,mc,2,1).setValues([[p.teacher],[subject]]);
      }
      if (monthData.marks[mr-7][0] !== mark) monthlyCell.setValue(mark);
      SpreadsheetApp.flush();
      monthData.marks[0][0] = p.teacher; monthData.marks[1][0] = subject;
      monthData.marks[mr-7][0] = mark;
      const duration = Date.now()-started;
      console.log(JSON.stringify({operation:'saveAttendance',durationMs:duration,subjectType:'other'}));
      return {mark:mark,session:p.session,sheetName:monthly.getName(),cell:cell,attendanceStatuses:attendanceStatuses_(monthData),saveDurationMs:duration};
    }
    const stats = attendanceStatisticsSheet_(p);
    const mc = 5 + (Number(p.attendanceDate.slice(8))-1)*2 + (p.session === 'C' ? 1 : 0);
    const monthData = attendanceReadMonth_(monthly, mc);
    const statsLastRow = stats.getLastRow();
    const statsRows = statsLastRow < 9 ? [] : stats.getRange(9,3,statsLastRow-8,1).getDisplayValues();
    const mr = attendanceStudentRow_(monthly, monthData.rows, 1, name), sr = attendanceStudentRow_(stats, statsRows, 0, name);
    const session = p.session === 'C' ? 'Chiều' : 'Sáng';
    // Giữ kiểu Date, đọc toàn bộ ngày/buổi/giờ trong một lần gọi Sheets.
    const width = Math.max(1,stats.getLastColumn()-10), headers = stats.getRange(6,11,3,width).getValues();
    const studentMarks = stats.getRange(sr,11,1,width).getDisplayValues()[0];
    let col = 11, last = 10, match = 0;
    for (let i=0;i<width;i++) {
      if (headers[0][i] || headers[1][i] || headers[2][i]) last = i+11;
      const raw = headers[0][i];
      const key = attendanceDateKey_(raw);
      if (key === p.attendanceDate && headers[1][i] === session) { col=i+11; match++; }
    }
    if (match > 1) throw new Error('Trùng cột ngày và buổi thống kê.');
    if (!match) col=last+1;
    const index = col-11, hoursText = hours + ' giờ';
    const headerChanged = !match || String(headers[2][index]) !== hoursText;
    const firstDate = col === 11 ? p.attendanceDate : attendanceDateKey_(headers[0][0]);
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(firstDate) ? firstDate.slice(8) + '/' + firstDate.slice(5,7) + '/' + firstDate.slice(0,4) : String(headers[0][0] || '');
    const progressCell = stats.getRange('D4'), progressFormula = progressCell.getFormula();
    headers[0][index] = date; headers[1][index] = session; headers[2][index] = hoursText;
    const progress = attendanceProgressFromHeaders_(headers);
    const mark = p.status === 'ABSENT' ? 'V' : p.status === 'EXCUSED' ? 'P' : '';
    const statsMark = mark ? hours+(mark==='P'?'P':'K') : '';
    const statsMarkChanged = String(studentMarks[index] || '') !== statsMark;
    studentMarks[index] = statsMark;
    const absenceStats = attendanceAbsenceFromRows_(p, headers, studentMarks);
    const monthlyCell = monthly.getRange(mr,mc), cell = monthlyCell.getA1Notation();
    // Hoàn tất đọc/kiểm tra trước khi ghi; khóa giữ đến khi flush xong.
    const maxColumns = stats.getMaxColumns();
    if (col > maxColumns) stats.insertColumnsAfter(maxColumns,col-maxColumns);
    if (monthData.marks[0][0] !== p.teacher || monthData.marks[1][0] !== p.subject) {
      monthly.getRange(7,mc,2,1).setValues([[p.teacher],[p.subject]]);
    }
    if (monthData.marks[mr-7][0] !== mark) monthlyCell.setValue(mark);
    if (headerChanged) {
      if (!match && col !== 11) stats.getRange('K6:K8').copyTo(stats.getRange(6,col,3,1), {formatOnly:true});
      stats.getRange(6,col,3,1).setValues([[date],[session],[hoursText]]);
      stats.getRange(6,col).setNumberFormat('dd/MM/yyyy');
    }
    if (statsMarkChanged) stats.getRange(sr,col).setValue(statsMark);
    if (!progressFormula) progressCell.setValue('Tiến độ: ' + progress + ' giờ');
    SpreadsheetApp.flush();
    monthData.marks[0][0] = p.teacher; monthData.marks[1][0] = p.subject;
    monthData.marks[mr-7][0] = mark;
    const duration = Date.now()-started;
    console.log(JSON.stringify({operation:'saveAttendance',durationMs:duration}));
    return {subjectProgress:{subject:p.subject,NgayBatDau:startDate,TienDo:String(progress),StoredNgayBatDau:startDate,StoredTienDo:String(progress)},mark:mark,session:p.session,sheetName:monthly.getName(),cell:cell,attendanceStatuses:attendanceStatuses_(monthData),absenceStats:absenceStats,saveDurationMs:duration};
  } finally { lock.releaseLock(); }
}

function prepareAttendanceSession(payload) {
  const p = payload || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.attendanceDate || '') || !['S','C'].includes(p.session)) throw new Error('Ngày hoặc buổi không hợp lệ.');
  const date = new Date(p.attendanceDate + 'T12:00:00+07:00');
  if (Utilities.formatDate(date,'Asia/Ho_Chi_Minh','yyyy-MM-dd') !== p.attendanceDate) throw new Error('Ngày không hợp lệ.');
  const book = SpreadsheetApp.openById(webClassFile_(appConfig_().folders.attendance, p.className, 'điểm danh').getId());
  const sheet = book.getSheetByName('T' + Number(p.attendanceDate.slice(5,7)));
  if (!sheet) throw new Error('Thiếu tháng điểm danh.');
  const column = 5 + (Number(p.attendanceDate.slice(8))-1)*2 + (p.session === 'C' ? 1 : 0);
  const result = {attendanceStatuses: attendanceStatuses_(attendanceReadMonth_(sheet, column))};
  if (p.subject && p.studentName && p.subjectIsOther !== true) {
    const stats = attendanceStatisticsSheet_(p);
    const values = attendanceReadStudentStats_(stats, p.studentName);
    result.absenceStats = attendanceAbsenceFromRows_(p, values.headers, values.marks);
    const start = attendanceDateKey_(values.headers[0][0]);
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(start) ? start.slice(8) + '/' + start.slice(5,7) + '/' + start.slice(0,4) : start;
    const progress = String(attendanceProgressFromHeaders_(values.headers));
    result.subjectProgress = {subject:p.subject,NgayBatDau:startDate,TienDo:progress,StoredNgayBatDau:startDate,StoredTienDo:progress};
  }
  return result;
}

function attendanceStatisticsSheet_(p) {
  const info = webInfoClass_(p.className);
  const subjects = webCurriculumData_(info.profession, p.className).subjectDetails.filter(function(s) { return s.TenMH === p.subject; });
  if (subjects.length !== 1) throw new Error('Không xác định duy nhất môn học.');
  const sheet = SpreadsheetApp.openById(webClassFile_(appConfig_().folders.statistics, p.className, 'thống kê').getId()).getSheetByName(subjects[0]._SubjectId);
  if (!sheet) throw new Error('Thiếu trang thống kê môn học.');
  return sheet;
}

function attendanceStudentRow_(sheet, rows, nameColumn, name) {
  const found = [], key = webNormalizeKey_(name);
  rows.forEach(function(r,i) { if (webNormalizeKey_(r[nameColumn]) === key) found.push(i+9); });
  if (found.length !== 1) throw new Error('Không xác định duy nhất học sinh trong ' + sheet.getName());
  return found[0];
}

function attendanceReadStudentStats_(sheet, name) {
  const lastRow = sheet.getLastRow(), width = Math.max(1, sheet.getLastColumn()-10);
  const rows = lastRow < 9 ? [] : sheet.getRange(9,3,lastRow-8,1).getDisplayValues();
  const row = attendanceStudentRow_(sheet, rows, 0, String(name || '').trim());
  return {headers:sheet.getRange(6,11,3,width).getValues(),marks:sheet.getRange(row,11,1,width).getDisplayValues()[0]};
}

function attendanceDateKey_(value) {
  if (value instanceof Date) return Utilities.formatDate(value,'Asia/Ho_Chi_Minh','yyyy-MM-dd');
  const text = String(value || '').trim(), match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return match ? match[3] + '-' + match[2].padStart(2,'0') + '-' + match[1].padStart(2,'0') : text;
}

function attendanceAbsenceFromRows_(p, headers, marks) {
  const result = {month:Number(p.attendanceDate.slice(5,7)),subject:p.subject,excused:0,absent:0,excusedHours:0,absentHours:0};
  const month = p.attendanceDate.slice(0,7);
  marks.forEach(function(mark, index) {
    if (attendanceDateKey_(headers[0][index]).slice(0,7) !== month || !String(headers[1][index] || '').trim()) return;
    const match = String(mark || '').trim().match(/^(\d+(?:[.,]\d+)?)\s*([PK])$/i);
    if (!match) return;
    const hours = Number(match[1].replace(',','.'));
    if (!Number.isFinite(hours) || hours <= 0) return;
    const key = match[2].toUpperCase() === 'P' ? 'excused' : 'absent';
    result[key]++; result[key+'Hours'] += hours;
  });
  return result;
}

function getAbsenceStats(payload) {
  const p = payload || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.attendanceDate || '') || !p.className || !p.subject || !String(p.studentName || '').trim()) throw new Error('Thiếu lớp, học sinh, ngày hoặc môn học.');
  const date = new Date(p.attendanceDate + 'T12:00:00+07:00');
  if (Utilities.formatDate(date,'Asia/Ho_Chi_Minh','yyyy-MM-dd') !== p.attendanceDate) throw new Error('Ngày không hợp lệ.');
  const values = attendanceReadStudentStats_(attendanceStatisticsSheet_(p), p.studentName);
  return attendanceAbsenceFromRows_(p, values.headers, values.marks);
}

function attendanceReadMonth_(sheet, column) {
  const lastRow = sheet.getLastRow();
  return {
    rows: lastRow < 9 ? [] : sheet.getRange(9,1,lastRow-8,2).getDisplayValues(),
    marks: sheet.getRange(7,column,Math.max(2,lastRow-6),1).getDisplayValues()
  };
}

function attendanceStatuses_(data) {
  const recorded = data.marks.slice(0,2).some(function(r) { return String(r[0]).trim(); });
  return data.rows.reduce(function(result, r, index) {
    if (!/^\d+$/.test(String(r[0]).trim()) || !String(r[1]).trim()) return result;
    const mark = String(data.marks[index+2][0]).trim().toUpperCase();
    result.push({studentSTT:r[0],status:mark === 'V' ? 'ABSENT' : mark === 'P' ? 'EXCUSED' : recorded ? 'PRESENT' : 'UNKNOWN'});
    return result;
  }, []);
}

function attendanceProgressFromHeaders_(values) {
  return values[2].reduce(function(sum, value, index) {
    if (!String(values[0][index]).trim() || !String(values[1][index]).trim()) return sum;
    const hours = Number(String(value).replace(/\s*giờ\s*$/i,'').replace(',','.').trim());
    return sum + (Number.isFinite(hours) && hours > 0 ? hours : 0);
  },0);
}

function attendanceProgress_(sheet) {
  const width = sheet.getLastColumn() - 10;
  if (width <= 0) return 0;
  return attendanceProgressFromHeaders_(sheet.getRange(6,11,3,width).getDisplayValues());
}
