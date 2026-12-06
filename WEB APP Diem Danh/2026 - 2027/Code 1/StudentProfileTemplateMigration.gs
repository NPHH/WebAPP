// Temporary editor-only migration. Removed from remote sources after execution.
function updateStudentProfileTemplate() {
  const root = DriveApp.getFolderById('1EOALbxDCANzPrj8jENYqF2blTSoFVDSl');
  const folder = classListUnique_(root.getFoldersByName('00-Mau'), '00-Mau');
  const file = classListUnique_(folder.getFilesByName('01 - Danh Sach Lop'), 'mẫu danh sách lớp');
  if (file.getId() !== '1W05lzUD4OrMG1xdomZzwD0lOiFA1-laOC_0ytZ2Y9xQ' || file.getMimeType() !== MimeType.GOOGLE_SHEETS) throw new Error('Sai mẫu.');
  const book = SpreadsheetApp.openById(file.getId());
  const sheets = book.getSheets().filter(function(s) { return webNormalizeKey_(s.getRange('C1').getDisplayValue()) === webNormalizeKey_('Họ và tên'); });
  if (sheets.length !== 1) throw new Error('Không xác định được trang mẫu.');
  const sheet = sheets[0], rows = sheet.getDataRange().getDisplayValues(), headers = rows[0];
  const specs = [
    ['Giáo viên chủ nhiệm nghề','Giáo viên chủ nhiệm lớp nghề'],
    ['Phân nhóm nghề','Phân nhóm lớp nghề'], ['Chức vụ nghề','Chức vụ lớp nghề'],
    ['Giáo viên chủ nhiệm văn hóa','Giáo viên chủ nhiệm lớp văn hóa'],
    ['Phân nhóm văn hóa','Phân nhóm lớp văn hóa'], ['Chức vụ văn hóa','Chức vụ lớp văn hóa']
  ];
  const columns = specs.map(function(names) {
    const matches = headers.reduce(function(result, header, i) {
      if (names.some(function(name) { return webNormalizeKey_(header) === webNormalizeKey_(name); })) result.push(i + 1);
      return result;
    }, []);
    if (matches.length !== 1) throw new Error('Thiếu hoặc trùng cột ' + names[0]);
    return matches[0];
  });
  const roles = ['Lớp trưởng','Lớp phó','Tổ trưởng','Tổ phó','Tổ viên','Khác'];
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(roles, true).setAllowInvalid(true)
    .setHelpText('Chọn chức vụ; nếu chọn Khác, có thể nhập trực tiếp chức vụ phù hợp. Mặc định: Tổ viên.').build();
  const stt = webHeaderIndex_(headers, ['STT']);
  if (stt < 0) throw new Error('Thiếu STT.');
  const changed = [];
  [columns[2], columns[5]].forEach(function(column) {
    sheet.getRange(2, column, sheet.getMaxRows() - 1, 1).setDataValidation(rule);
    const values = rows.slice(1).map(function(row) {
      return [String(row[column - 1] || '').trim() || (String(row[stt] || '').trim() ? 'Tổ viên' : '')];
    });
    if (values.length) sheet.getRange(2, column, values.length, 1).setValues(values);
    changed.push({column:column, defaultRows:values.filter(function(r) { return r[0] === 'Tổ viên'; }).length});
  });
  SpreadsheetApp.flush();
  const after = sheet.getDataRange().getDisplayValues();
  rows.forEach(function(row, r) { row.forEach(function(value, c) {
    if (r > 0 && (c + 1 === columns[2] || c + 1 === columns[5]) && !String(value || '').trim() && String(row[stt] || '').trim()) {
      if (after[r][c] !== 'Tổ viên') throw new Error('Sai chức vụ mặc định.');
    } else if (after[r][c] !== value) throw new Error('Dữ liệu khác đã thay đổi.');
  }); });
  [columns[2],columns[5]].forEach(function(column) {
    const check = sheet.getRange(2,column).getDataValidation();
    if (!check || !check.getAllowInvalid() || JSON.stringify(check.getCriteriaValues()[0]) !== JSON.stringify(roles)) throw new Error('Sai danh sách chức vụ.');
  });
  const report = {ok:true,fileId:file.getId(),sheet:sheet.getName(),headers:headers,columns:columns,roles:roles,roleDefaults:changed,preservedOtherValues:true,verifiedAt:new Date().toISOString()};
  console.log(JSON.stringify(report));
  return report;
}
