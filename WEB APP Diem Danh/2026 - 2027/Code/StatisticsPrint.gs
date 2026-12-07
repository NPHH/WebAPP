function statisticsPrintDateText_(value) {
  const date = String(value || '').trim();
  if (!date) return 'Ngày ...... tháng ...... năm 20......';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Ngày ký không hợp lệ.');
  const parsed = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) throw new Error('Ngày ký không hợp lệ.');
  return 'Ngày ' + date.slice(8,10) + ' tháng ' + date.slice(5,7) + ' năm ' + date.slice(0,4);
}

// Signer choices use the same INFO/GiaoVien name column as the attendance list.
function getStatisticsPrintTeachers() {
  const sheet = webSheetByName_(SpreadsheetApp.openById(WEB_APP_INFO_ID_), 'GiaoVien');
  const rows = sheet.getDataRange().getDisplayValues();
  const column = webHeaderIndex_(rows.shift() || [], ['Họ Và Tên Giáo Viên','Họ và tên','Tên giáo viên']);
  if (column < 0) throw new Error('Sheet GiaoVien cần có cột Họ Và Tên Giáo Viên.');
  const seen = Object.create(null);
  return rows.map(function(row) { return String(row[column] || '').trim(); }).filter(function(name) {
    const key=webNormalizeKey_(name);
    if (!name || seen[key]) return false;
    seen[key]=true;return true;
  });
}

// Signatures are saved immediately below the existing subject table in the class workbook.
function getStatisticsPrintDepartments() {
  return Array.from(new Set(getImportLinkCatalog().map(function(item) { return String(item.department || '').trim().toLocaleUpperCase('vi-VN'); }).filter(Boolean)));
}

function statisticsPrintSourceSheet_(book,key) {
  if (key.charAt(0) === 'S') return book.getSheets().find(function(sheet) { return String(sheet.getSheetId()) === key.slice(1); }) || null;
  return book.getSheets().find(function(sheet) { return !/^__IN_/.test(sheet.getName()) && webNormalizeKey_(sheet.getName()) !== webNormalizeKey_('Môn Học'); }) || null;
}

function statisticsPrintSignatureMetadata_(sheet,key) {
  if (!sheet) return null;
  return sheet.getDeveloperMetadata().find(function(item) { return item.getKey() === 'ATTENDANCE_PRINT_' + key; }) || null;
}

function statisticsPrintReadSettings_(book,key) {
  const source = statisticsPrintSourceSheet_(book,key), metadata = statisticsPrintSignatureMetadata_(source,key);
  if (metadata) {
    try { const value = JSON.parse(metadata.getValue()); if (value.marker === 'attendance-signature-v2') return value; } catch(error) {}
  }
  const sheet = book.getSheetByName('__IN_' + key);
  if (!sheet) return {};
  try { const value = JSON.parse(sheet.getRange('A1').getNote()); return value.marker === 'attendance-print-v1' ? value : {}; } catch(error) { return {}; }
}

function statisticsPrintModel_(data, settings) {
  const monthly = data.periodType === 'month', subject = data.subject || {}, summary = data.summary || {};
  const number = function(value) { return value == null ? '—' : value; };
  const hours = function(value) { return number(value) + ' giờ'; };
  const now = new Date(), startYear = now.getFullYear() - (now.getMonth() < 7 ? 1 : 0);
  const rows = [], add = function(values) { rows.push(values.concat(Array(8 - values.length).fill(''))); };
  add([monthly ? 'SỔ THEO DÕI CHUYÊN CẦN THEO THÁNG ' + data.month : 'SỔ THEO DÕI ĐIỂM DANH CHI TIẾT THEO GIỜ HỌC']);
  if (!monthly) add(['MÔN HỌC: ' + subject.name]);
  add(['Lớp: ' + data.className + '     Nghề: ' + (data.profession || '—') + '     Năm học: ' + startYear + ' – ' + (startYear + 1)]);
  if (!monthly) add(['Số giờ: ' + hours(subject.totalHours) + ' - Số giờ lý thuyết: ' + hours(subject.theoryHours) + ' - Số giờ thực hành: ' + hours(subject.practiceHours) + ' - Thi: ' + hours(subject.examHours)]);
  add([]);
  const headerRow = rows.length + 1;
  add(['STT','MSSV','Họ và tên','Tổng giờ nghỉ','Có phép (P)','Không phép (K)','Tỷ lệ nghỉ',monthly ? 'Trạng thái học' : 'Trạng thái dự thi']);
  const labels = monthly ? {clear:'Không nghỉ', warning:'Có nghỉ', exceeded:'Nghỉ nhiều', unknown:'Cần kiểm tra'} : {clear:'Đủ ĐK', warning:'Cảnh báo', exceeded:'Cấm thi', unknown:'Cần kiểm tra'};
  (data.students || []).forEach(function(student, index) {
    add([String(student.stt || index + 1), String(student.id || '—'), student.name, number(student.totalAbsenceHours), number(student.excusedHours), number(student.absentHours), student.absencePercent == null ? '—' : student.absencePercent / 100, labels[student.risk] || labels.unknown]);
  });
  const totalRow = rows.length + 1;
  const totalHours = monthly ? data.teachingHours : subject.totalHours;
  const percentages = (data.students || []).map(function(student) { return student.absencePercent; }).filter(function(value) { return value != null && value !== '' && Number.isFinite(Number(value)); });
  add(['TỔNG','','',number(summary.totalAbsenceHours),number(summary.excusedHours),number(summary.absentHours),percentages.length ? percentages.reduce(function(sum, value) { return sum + Number(value); }, 0) / percentages.length / 100 : '—',monthly ? '' : (data.students || []).filter(function(student) { return student.risk === 'exceeded'; }).length + ' cấm thi']);
  add([]);
  const dateRow = rows.length + 1;
  add(['','','','',statisticsPrintDateText_(settings.signingDate)]);
  const signatureRow = rows.length + 1;
  add([settings.department,'','','','GIÁO VIÊN']);
  add([]); add([]); add([]);
  const teacherRow = rows.length + 1;
  add([settings.departmentSigner || '','','','',settings.teacher]);
  const merges = Array.from({length:headerRow - 2}, function(_, index) { return 'A' + (index + 1) + ':H' + (index + 1); });
  merges.push('A' + totalRow + ':C' + totalRow);
  [dateRow,signatureRow,teacherRow].forEach(function(row) { merges.push('A'+row+':D'+row, 'E'+row+':H'+row); });
  return {rows:rows, merges:merges, headerRow:headerRow, averageFormula:'IFERROR(AVERAGE(G' + (totalRow > headerRow + 1 ? headerRow + 1 : headerRow) + ':G' + (totalRow > headerRow + 1 ? totalRow - 1 : headerRow) + '),"")', totalRow:totalRow, dateRow:dateRow, signatureRow:signatureRow, teacherRow:teacherRow};
}

function saveStatisticsPrintReport(payload) {
  const p = payload || {}, className = String(p.className || '').trim(), subjectId = String(p.subjectId || '').trim();
  const monthly = p.periodType === 'month';
  const action = p.action || 'legacy';
  if (monthly && action !== 'excel' && action !== 'pdf') throw new Error('Bản in theo tháng không hỗ trợ lưu chữ ký.');
  if (['save','excel','pdf','legacy'].indexOf(action) < 0) throw new Error('Thao tác không hợp lệ.');
  if (!monthly && !subjectId) throw new Error('Chọn môn học trước khi lưu bản in.');
  const text = function(value, label) {
    const result = String(value || '').trim();
    if (!result || result.length > 150 || /[\x00-\x1f]/.test(result)) throw new Error(label + ' phải có từ 1 đến 150 ký tự.');
    return result;
  };
  const settings = {marker:'attendance-signature-v2', department:text(p.department,'Khoa').toLocaleUpperCase('vi-VN'), departmentSigner:text(p.departmentSigner,'Người ký khoa'), teacher:text(p.teacher,'Giáo viên'), signingDate:String(p.signingDate || '').trim()};
  statisticsPrintDateText_(settings.signingDate);
  if (getStatisticsPrintDepartments().indexOf(settings.department) < 0) throw new Error('Vui lòng chọn khoa trong danh sách.');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    // Re-read authoritative rows; never write student data supplied by a browser.
    const data = monthly ? getMonthlyStatisticsDashboard({className:className,month:Number(p.month)}) : getStatisticsDashboard({className:className,subjectId:subjectId});
    if (action === 'excel' || action === 'pdf') {
      const filename = className+' - '+(monthly ? 'Thang '+data.month : subjectId)+' - Ban in.'+(action==='pdf'?'pdf':'xlsx');
      const mimeType = action==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const blob = action==='pdf'
        ? Utilities.newBlob(statisticsPdfHtml_(Object.assign({},data,{printSettings:settings})),'text/html','report.html').getAs('application/pdf')
        : statisticsPrintXlsx_(statisticsPrintModel_(data,settings),filename);
      return {settings:settings,filename:filename,mimeType:mimeType,data:Utilities.base64Encode(blob.getBytes())};
    }
    const book = SpreadsheetApp.openById(webClassFile_(appConfig_().folders.statistics,className,'thống kê lớp '+className).getId());
    const key = monthly ? 'M'+data.month : 'S'+book.getSheetByName(subjectId).getSheetId();
    const sheet = statisticsPrintSourceSheet_(book,key);
    if (!sheet) throw new Error('Không tìm thấy trang thống kê để lưu chữ ký.');
    const metadata = statisticsPrintSignatureMetadata_(sheet,key);
    const previous = statisticsPrintReadSettings_(book,key);
    const startRow = metadata && Number.isInteger(previous.startRow) ? previous.startRow : sheet.getLastRow()+3;
    if (metadata) {
      let anchor = {};
      try { anchor = JSON.parse(sheet.getRange(startRow,1).getNote()); } catch(error) {}
      if (anchor.marker !== settings.marker || anchor.key !== key) throw new Error('Vị trí chữ ký đã thay đổi. Hãy kiểm tra trang thống kê trước khi lưu.');
    }
    const model = statisticsPrintModel_(data,settings);
    const filename = className+' - '+(monthly ? 'Thang '+data.month : subjectId)+' - Ban in.xlsx';
    const blob = action==='save' ? null : statisticsPrintXlsx_(model,filename);
    const height = 8;
    if (sheet.getMaxRows() < startRow+height-1) sheet.insertRowsAfter(sheet.getMaxRows(),startRow+height-1-sheet.getMaxRows());
    const footer = sheet.getRange(startRow,1,height,9);
    if (!metadata && footer.getDisplayValues().some(function(row) { return row.some(function(value) { return String(value).trim(); }); })) throw new Error('Vùng dưới bảng đang có dữ liệu khác.');
    const rows = Array.from({length:height},function() { return Array(9).fill(''); });
    rows[0][5]=statisticsPrintDateText_(settings.signingDate);
    rows[1][0]=settings.department; rows[1][5]='GIÁO VIÊN';
    rows[6][0]=settings.departmentSigner; rows[6][5]=settings.teacher;
    const literal = rows.map(function(row) { return row.map(function(value) { return /^[=+@-]/.test(value) ? "'"+value : value; }); });
    // Release legacy F:J signature merges; only A:I contents are rewritten.
    if (metadata) sheet.getRange(startRow,1,height,10).breakApart();
    footer.breakApart().clearContent();
    footer.setValues(literal).setFontFamily('Times New Roman').setFontSize(11).setHorizontalAlignment('center').setVerticalAlignment('middle');
    [0,1,6].forEach(function(offset) { sheet.getRange(startRow+offset,1,1,4).merge(); sheet.getRange(startRow+offset,6,1,4).merge(); });
    sheet.getRange(startRow,6,1,4).setFontStyle('italic');
    sheet.getRange(startRow+1,1,1,9).setFontWeight('bold');
    sheet.getRange(startRow+6,1,1,9).setFontWeight('bold');
    settings.startRow=startRow;
    sheet.getRange(startRow,1).setNote(JSON.stringify({marker:settings.marker,key:key}));
    if (metadata) metadata.setValue(JSON.stringify(settings));
    else sheet.addDeveloperMetadata('ATTENDANCE_PRINT_'+key,JSON.stringify(settings));
    SpreadsheetApp.flush();
    const verified = statisticsPrintReadSettings_(book,key);
    if (verified.department !== settings.department || verified.departmentSigner !== settings.departmentSigner || verified.teacher !== settings.teacher || verified.signingDate !== settings.signingDate) throw new Error('Chưa xác minh được chữ ký đã lưu.');
    return {settings:verified, filename:filename, mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', data:blob ? Utilities.base64Encode(blob.getBytes()) : null, sheetName:sheet.getName(), sourceUrl:book.getUrl()+'#gid='+sheet.getSheetId()};
  } finally { lock.releaseLock(); }
}

// A real XLSX package with editable cells and an Excel-native centered page field.
function statisticsPrintXlsx_(model,filename) {
  const xml = function(value) { return String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); };
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const headerRow = model.headerRow || 6;
  const rowHeight = function(r) { return r === headerRow ? 60 : 25; };
  const body = model.rows.map(function(row,index) {
    const r=index+1;
    return '<row r="'+r+'" ht="'+rowHeight(r)+'" customHeight="1">'+row.map(function(value,column) {
      const address=String.fromCharCode(65+column)+r;
      let style = r===1 ? 2 : r<headerRow - 1 || r===headerRow || r===model.signatureRow || r===model.teacherRow ? 1 : r===model.dateRow ? 3 : 0;
      if (r>=headerRow && r<=model.totalRow) style = r===model.totalRow && column===6 && typeof value==='number' ? 8 : r===headerRow || r===model.totalRow ? 5 : column===2 ? 6 : column===6 && typeof value==='number' ? 7 : 4;
      if (r === model.totalRow && column === 6 && model.averageFormula) return '<c r="'+address+'" s="8"'+(typeof value === 'number' ? '' : ' t="str"')+'><f>'+xml(model.averageFormula)+'</f><v>'+(typeof value === 'number' ? value : '')+'</v></c>';
      return '<c r="'+address+'" s="'+style+'"'+(typeof value==='number'?' t="n"><v>'+value+'</v>':' t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is>')+'</c>';
    }).join('')+'</row>';
  }).join('');
  const worksheet = '<worksheet xmlns="'+ns+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><cols>'+[5,15,28,13,12,13,12,16].map(function(width,index) { return '<col min="'+(index+1)+'" max="'+(index+1)+'" width="'+width+'" customWidth="1"/>'; }).join('')+'</cols><sheetData>'+body+'</sheetData><mergeCells count="'+model.merges.length+'">'+model.merges.map(function(ref) { return '<mergeCell ref="'+ref+'"/>'; }).join('')+'</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.6692913386" right="0.5118110236" top="0.5905511811" bottom="0.5905511811" header="0" footer="0.2"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/><headerFooter><oddHeader></oddHeader><oddFooter>&amp;C&amp;P</oddFooter></headerFooter></worksheet>';
  const font = function(extra,size) { return '<font><color rgb="FF000000"/>'+extra+'<sz val="'+size+'"/><name val="Times New Roman"/></font>'; };
  const xf = function(fontId,border,numFmt,align,fill) { return '<xf numFmtId="'+numFmt+'" fontId="'+fontId+'" fillId="'+(fill||0)+'" borderId="'+border+'" xfId="0" applyAlignment="1" applyNumberFormat="1"><alignment horizontal="'+align+'" vertical="center" wrapText="1"/></xf>'; };
  const styles = '<styleSheet xmlns="'+ns+'"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts><fonts count="4">'+font('',14)+font('<b/>',14)+font('<b/>',14)+font('<i/>',14)+'</fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9">'+xf(0,0,0,'center')+xf(1,0,0,'center')+xf(2,0,0,'center')+xf(3,0,0,'center')+xf(0,1,0,'center')+xf(1,1,0,'center',2)+xf(0,1,0,'left')+xf(0,1,164,'center')+xf(1,1,164,'center',2)+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const files = {
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Ban in" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">\'Ban in\'!$A$1:$H$'+model.rows.length+'</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">\'Ban in\'!$'+headerRow+':$'+headerRow+'</definedName></definedNames></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml':worksheet,
    'xl/styles.xml':styles
  };
  return Utilities.zip(Object.keys(files).map(function(name) { return Utilities.newBlob('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+files[name],'application/xml',name); }),filename);
}

// PDF uses the same report template as the preview; no Drive file is created.
function statisticsPdfNumber_(value, suffix) {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const percent = suffix === '%';
  return Number(value).toLocaleString('vi-VN', {minimumFractionDigits:percent ? 1 : 0, maximumFractionDigits:percent ? 1 : 2}) + (suffix || '');
}

function statisticsPdfEscape_(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function(character) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character];
  });
}

function statisticsPdfSchoolYear_(date) {
  const current = date instanceof Date ? date : new Date();
  const year = current.getFullYear() - (current.getMonth() < 7 ? 1 : 0);
  return year + ' – ' + (year + 1);
}

function statisticsPdfHtml_(data) {
  const monthly = data.periodType === 'month';
  const subject = data.subject || {};
  const summary = data.summary || {};
  const title = monthly ? 'SỔ THEO DÕI CHUYÊN CẦN THEO THÁNG ' + data.month : 'SỔ THEO DÕI ĐIỂM DANH CHI TIẾT THEO GIỜ HỌC';
  const subjectName = monthly ? 'Tổng hợp ' + (data.monthLabel || 'tháng ' + data.month) : subject.name || '—';
  const totalHours = monthly ? data.teachingHours : subject.totalHours;
  const progress = monthly ? null : subject.progressHours;
  const threshold = monthly ? null : subject.thresholdPercent;
  const maxAbsenceHours = monthly ? null : subject.maxAbsenceHours;
  const denominator = Number(totalHours);
  const totalAbsence = summary.totalAbsenceHours;
  const percentages = (data.students || []).map(function(student) { return student.absencePercent; }).filter(function(value) { return value != null && value !== '' && Number.isFinite(Number(value)); });
  const totalPercent = percentages.length ? percentages.reduce(function(sum, value) { return sum + Number(value); }, 0) / percentages.length : null;
  const statusLabels = monthly
    ? {clear:'Không nghỉ',warning:'Có nghỉ',exceeded:'Nghỉ nhiều',unknown:'Cần kiểm tra'}
    : {clear:'Đủ ĐK',warning:'Cảnh báo',exceeded:'Cấm thi',unknown:'Cần kiểm tra'};
  const students = Array.isArray(data.students) ? data.students : [];
  const rows = students.map(function(student, index) {
    const risk = statusLabels[student.risk] ? student.risk : 'unknown';
    return '<tr><td class="center">' + statisticsPdfEscape_(student.stt || index + 1) + '</td>' +
      '<td>' + statisticsPdfEscape_(student.id || '—') + '</td>' +
      '<td class="student-name">' + statisticsPdfEscape_(student.name || 'Chưa xác định họ tên') + '</td>' +
      '<td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(student.totalAbsenceHours)) + '</td>' +
      '<td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(student.excusedHours)) + '</td>' +
      '<td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(student.absentHours)) + '</td>' +
      '<td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(student.absencePercent, '%')) + '</td>' +
      '<td class="center risk-' + risk + '">' + statisticsPdfEscape_(statusLabels[risk]) + '</td></tr>';
  }).join('');
  const progressText = monthly ? statisticsPdfNumber_(data.sessionCount, ' buổi') :
    statisticsPdfNumber_(progress) + ' / ' + statisticsPdfNumber_(totalHours) + ' giờ';
  const thresholdText = monthly ? '—' : statisticsPdfNumber_(threshold, '%');
  const absenceLimitText = monthly ? '—' : statisticsPdfNumber_(maxAbsenceHours, ' giờ');
  const warnings = (Array.isArray(data.warnings) ? data.warnings : []).map(function(message) {
    return '<li>' + statisticsPdfEscape_(message) + '</li>';
  }).join('');

  const year = statisticsPdfSchoolYear_(new Date());
  const printTitle = title + ' · ' + subjectName + ' · ' + data.className;
  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + statisticsPdfEscape_(printTitle) + '</title><style>' +
    '@page{size:A4 portrait;margin:15mm 13mm 15mm 17mm;@top-left{content:none}@top-center{content:none}@top-right{content:none}@bottom-left{content:none}@bottom-right{content:none}@bottom-center{content:counter(page);font:13pt Times New Roman}}*{box-sizing:border-box}html,body{margin:0;padding:0;color:#000;background:#fff}' +
    'body{font-family:"Times New Roman",serif;font-size:13pt}.report{width:100%;margin:0 auto}.heading{text-align:center;margin:0 0 10mm}' +
    'h1{font-size:13pt;line-height:1.25;margin:0 0 4px;font-weight:700}.subject{font-size:13pt;font-weight:700;margin:4px 0}' +
    '.meta{font-size:13pt;font-weight:700;line-height:1.5;margin:2px 0}.details{display:flex;justify-content:space-between;gap:5mm;flex-wrap:wrap;margin-top:4px}' +
    'table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13pt}thead{display:table-header-group}tfoot{display:table-row-group}' +
    'th,td{border:.5pt solid #222;padding:4px 3px;vertical-align:middle;overflow-wrap:anywhere}th{text-align:center;font-weight:700;line-height:1.2}' +
    'td{text-align:center}td.student-name{text-align:left}td.center{text-align:center}.total-row{font-weight:700;background:#fff;print-color-adjust:exact;-webkit-print-color-adjust:exact}' +
    '.risk-clear{color:#000;font-weight:700}.risk-warning{color:#000;font-weight:700}.risk-exceeded{color:#000;font-weight:700}' +
    '.risk-unknown{color:#000;font-weight:700}.notes{margin-top:5mm;font-size:13pt;line-height:1.4}.notes ul{margin:2mm 0;padding-left:5mm}' +
    '.foot{display:flex;justify-content:space-between;gap:8mm;margin-top:5mm;font-size:13pt}.sign>div{display:table-cell;width:50%}.sign{margin-top:25pt;display:table;width:100%;table-layout:fixed;text-align:center;font-size:13pt;min-height:40mm;break-inside:avoid;page-break-inside:avoid}.sign-date{height:30pt;line-height:30pt;margin:0;font-style:italic;font-weight:400}.sign-title{height:30pt;line-height:30pt;margin:0;font-weight:700}' +
    'tbody tr,tfoot tr{height:30pt}tbody td,tfoot td{padding:2px 3px;line-height:1.1}tr{break-inside:avoid;page-break-inside:avoid}thead tr{break-inside:avoid;page-break-inside:avoid}' +
    '@media screen{body{background:#e5e7eb;padding:18px}.report{max-width:210mm;min-height:297mm;padding:15mm 13mm 15mm 17mm;background:#fff;box-shadow:0 2px 14px #0002}}' +
    '@media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}.report{width:100%}}' +
    '</style></head><body><main class="report"><header class="heading"><h1>' + statisticsPdfEscape_(title) + '</h1>' +
    (monthly ? '' : '<p class="subject">MÔN HỌC: ' + statisticsPdfEscape_(subjectName) + '</p>') +
    '<p class="meta">Lớp: ' + statisticsPdfEscape_(data.className || '—') + ' &nbsp; Nghề: ' + statisticsPdfEscape_(data.profession || '—') + ' &nbsp; Năm học: ' + statisticsPdfEscape_(year) + '</p>' +
    (monthly ? '' : '<p class="meta hours">Số giờ: ' + statisticsPdfEscape_(statisticsPdfNumber_(totalHours, ' giờ')) +
    ' - Số giờ lý thuyết: ' + statisticsPdfEscape_(statisticsPdfNumber_(subject.theoryHours, ' giờ')) +
    ' - Số giờ thực hành: ' + statisticsPdfEscape_(statisticsPdfNumber_(subject.practiceHours, ' giờ')) +
    ' - Thi: ' + statisticsPdfEscape_(statisticsPdfNumber_(subject.examHours, ' giờ')) + '</p>') + '</header>' +
    '<table><colgroup><col style="width:5%"><col style="width:15%"><col style="width:27%"><col style="width:12%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col style="width:11%"></colgroup>' +
    '<thead><tr><th>STT</th><th>MSSV</th><th>Họ và tên</th><th>Tổng giờ nghỉ</th><th>Có phép (P)</th><th>Không phép (K)</th><th>Tỷ lệ nghỉ</th><th>' + (monthly ? 'Trạng thái học' : 'Trạng thái dự thi') + '</th></tr></thead><tbody>' + rows +
    '</tbody><tfoot><tr class="total-row"><td colspan="3" class="center">TỔNG</td><td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(summary.totalAbsenceHours)) + '</td>' +
    '<td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(summary.excusedHours)) + '</td><td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(summary.absentHours)) + '</td>' +
    '<td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(totalPercent, '%')) + '</td><td class="center">' + statisticsPdfEscape_(statisticsPdfNumber_(students.filter(function(student) { return student.risk === 'exceeded'; }).length)) + ' cấm thi</td></tr></tfoot></table>' +
    '<div class="sign"><div><p class="sign-date">&nbsp;</p><p class="sign-title">' + statisticsPdfEscape_(String(data.printSettings && data.printSettings.department || data.department || '—').toLocaleUpperCase('vi-VN')) + '</p><p style="margin:90pt 0 0;min-height:30pt;line-height:30pt;font-weight:700">' + statisticsPdfEscape_(data.printSettings && data.printSettings.departmentSigner || '') + '</p></div>' +
    '<div><p class="sign-date">' + statisticsPdfEscape_(statisticsPrintDateText_(data.printSettings && data.printSettings.signingDate)) + '</p><p class="sign-title">GIÁO VIÊN</p><p style="margin:90pt 0 0;min-height:30pt;line-height:30pt;font-weight:700">' + statisticsPdfEscape_(data.printSettings && data.printSettings.teacher || '') + '</p></div></div>' +
    '</main></body></html>';
}

