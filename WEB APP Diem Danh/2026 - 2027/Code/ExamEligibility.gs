// Independent teacher-entered exam eligibility. Never reads attendance/statistics.
function getEligibilityClass(className) {
  const info = webInfoClass_(className), file = webClassFile_(appConfig_().folders.rosters, className);
  const source = classRosterSource_(SpreadsheetApp.openById(file.getId()), ['HoVaTen'], className);
  const headers = source.values[0] || [], gender = webHeaderIndex_(headers, ['Giới tính']);
  const students = source.values.slice(1).filter(function(r) {return String(r[source.columns.HoVaTen] || '').trim();}).map(function(r,i) {
    return {id:String(r[source.columns.MSSV] || r[source.columns.STT] || i+1), name:String(r[source.columns.HoVaTen]).trim(), birthday:String(r[source.columns.NgaySinh] || ''), gender:gender < 0 ? '' : String(r[gender] || ''), eligible:true, total:0, theory:0, practice:0, average:0};
  });
  return {info:info, students:students, subjects:webCurriculumData_(info.profession,className).subjectDetails, teachers:eligibilityTeacherNames_()};
}
function eligibilityContext_(className, subjectId) {
  const data = getEligibilityClass(className), matches = data.subjects.filter(function(s){return s._SubjectId === subjectId;});
  if(matches.length !== 1) throw new Error('Môn học đã thay đổi. Hãy chọn lại lớp.');
  return {data:data, subject:matches[0]};
}
function eligibilityFolder_(create) {
  const name=appConfig_().folders.eligibility,root=DriveApp.getFolderById(WEB_APP_ROOT_ID_),found=root.getFoldersByName(name);
  if(!found.hasNext()) return create ? root.createFolder(name) : null;
  const folder=found.next(); if(found.hasNext()) throw new Error('Trùng thư mục '+name+'.'); return folder;
}
function eligibilityClassFolder_(className,create) {
  const root=eligibilityFolder_(create);if(!root)return null;
  const folders=root.getFoldersByName(className);
  if(!folders.hasNext())return create?root.createFolder(className):null;
  const folder=folders.next();if(folders.hasNext())throw new Error('Trùng thư mục lớp điều kiện dự thi.');return folder;
}
function eligibilityNamedFile_(folder,name) {
  if(!folder)return null;const files=folder.getFilesByName(name);
  if(!files.hasNext())return null;const file=files.next();
  if(files.hasNext())throw new Error('Trùng tệp '+name);return file;
}
function eligibilityBaseName_(className,subjectId) {return className+' – '+subjectId;}
function eligibilityFile_(className,subjectId,create) {
  const folder=eligibilityClassFolder_(className,create), name=eligibilityBaseName_(className,subjectId)+'.json';
  const file=eligibilityNamedFile_(folder,name);if(file)return file;
  if(create)return folder.createFile(name,'{}',MimeType.PLAIN_TEXT);
  // Read old JSON in place; the next successful save writes the new class path.
  return eligibilityNamedFile_(eligibilityFolder_(false),encodeURIComponent(className)+'--'+encodeURIComponent(subjectId)+'.json');
}
function getEligibilityBook(className,subjectId) {
  const context=eligibilityContext_(className,subjectId), file=eligibilityFile_(className,subjectId,false);
  const saved=file?JSON.parse(file.getBlob().getDataAsString()):null;
  return {revision:saved?saved.revision:'', settings:saved?saved.settings:{}, students:context.data.students.map(function(s){
    const row=saved && (saved.students||[]).find(function(r){return r.id===s.id && r.name===s.name;});return Object.assign({},s,row||{});
  }), subject:context.subject};
}
function saveEligibilityBook(payload) {
  const p=payload||{}, lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    const context=eligibilityContext_(p.className,p.subjectId), original=eligibilityFile_(p.className,p.subjectId,false);
    const current=original?JSON.parse(original.getBlob().getDataAsString()):null;
    if(String(p.revision||'')!==String(current&&current.revision||''))throw new Error('Dữ liệu đã thay đổi trên Drive. Hãy tải lại trước khi lưu.');
    if(!Array.isArray(p.students)||p.students.length!==context.data.students.length)throw new Error('Danh sách học sinh đã thay đổi.');
    const rows=context.data.students.map(function(s,i){const r=p.students[i];if(!r||r.id!==s.id||r.name!==s.name||typeof r.eligible!=='boolean')throw new Error('Học sinh không khớp danh sách nguồn.');
      const result=Object.assign({},s,{eligible:r.eligible});['total','theory','practice','average'].forEach(function(k){const v=Number(r[k]);if(!Number.isFinite(v)||v<0||(k==='average'&&v>10))throw new Error('Giờ vắng phải ≥ 0; trung bình kiểm tra từ 0 đến 10.');result[k]=v;});return result;});
    const settings={};['teacher','examAttempt','room','examDate','examTime','invigilator1','invigilator2','signer','signDate','dateOn'].forEach(function(k){const value=(p.settings||{})[k];if(k==='dateOn')settings[k]=value!==false;else{settings[k]=String(value||'').trim();if(settings[k].length>150||/^[=]/.test(settings[k]))throw new Error('Thông tin kỳ thi không hợp lệ.');if((k==='signDate'||k==='examDate')&&settings[k]&&(!/^\d{4}-\d{2}-\d{2}$/.test(settings[k])||!Number.isFinite(new Date(settings[k]+'T00:00:00Z').getTime())||new Date(settings[k]+'T00:00:00Z').toISOString().slice(0,10)!==settings[k]))throw new Error('Ngày ký không hợp lệ.');}});
    settings.examAttempt=settings.examAttempt||'1';if(['1','2'].indexOf(settings.examAttempt)<0)throw new Error('Lần dự thi không hợp lệ.');
    const teacherNames=eligibilityAppendTeacherNames_(settings);
    const workbook=eligibilitySaveSheets_(p.className,p.subjectId,context,settings,rows);
    const revision=Utilities.getUuid(), text=JSON.stringify({className:p.className,subjectId:p.subjectId,revision:revision,settings:settings,students:rows,spreadsheetId:workbook.id});
    const file=eligibilityFile_(p.className,p.subjectId,true);settingsAssertFileInRoot_(file);file.setContent(text);
    if(file.getBlob().getDataAsString()!==text)throw new Error('Đọc lại dữ liệu lưu không khớp.');
    return {saved:true,teachers:teacherNames,revision:revision,spreadsheetId:workbook.id,path:appConfig_().folders.eligibility+'/'+p.className+'/'+eligibilityBaseName_(p.className,p.subjectId)};
  } finally {lock.releaseLock();}
}
function eligibilitySheetName_(subjectId,kind) {
  return subjectId+'-'+({DDK:'DDK',KDDK:'KDDK',KT1:'KT-L1',KT2:'KT-L2'}[kind]);
}
function eligibilitySheetCount_(sheet,first) {
  const total=sheet.getRange(1,1,sheet.getLastRow(),1).getDisplayValues().findIndex(function(r){return /^Tổng (cộng:|số HS theo danh sách:)/.test(String(r[0]).trim());});
  if(total<0)throw new Error('Không tìm thấy dòng tổng cộng trong '+sheet.getName());
  const count=total+1-first;
  if(count<0||count>50)throw new Error('Số dòng mẫu không hợp lệ trong '+sheet.getName());
  return count;
}
function eligibilitySignText_(s) {
  if(s.dateOn===false||!s.signDate)return 'Ninh Hòa, ngày     tháng     năm 20     ';
  return 'Ninh Hòa, ngày '+s.signDate.slice(8,10)+' tháng '+s.signDate.slice(5,7)+' năm '+s.signDate.slice(0,4);
}
function eligibilitySaveSheets_(className,subjectId,context,s,students) {
  if(!subjectId||/[\[\]:*?\/\\]/.test(subjectId)||subjectId.length>90)throw new Error('ID_MH không hợp lệ để đặt tên sheet.');
  const on=students.filter(function(r){return r.eligible;}), off=students.filter(function(r){return !r.eligible;});
  if(on.length>50||off.length>50)throw new Error('Mỗi danh sách chỉ chứa tối đa 50 học sinh.');
  const folder=eligibilityClassFolder_(className,true), name=eligibilityBaseName_(className,subjectId);
  let file=eligibilityNamedFile_(folder,name), created=false;
  const template=settingsTemplateFile_('eligibility');
  const templateBook=SpreadsheetApp.openById(template.getId());
  ['DDK','KDDK','KT1','KT2'].forEach(function(kind){if(!templateBook.getSheetByName(kind))throw new Error('Mẫu thiếu sheet '+kind);});
  if(!file){file=template.makeCopy(name,folder);created=true;}
  settingsAssertFileInRoot_(file);
  if(file.getMimeType()!==MimeType.GOOGLE_SHEETS)throw new Error('Tệp trùng tên không phải Google Sheet.');
  const book=SpreadsheetApp.openById(file.getId());
  ['DDK','KDDK','KT1','KT2'].forEach(function(kind){
    const wanted=eligibilitySheetName_(subjectId,kind), sheet=book.getSheetByName(wanted)||book.getSheetByName(kind);
    if(!sheet)throw new Error('Tệp thiếu sheet '+wanted);if(sheet.getName()!==wanted&&(created||s.examAttempt==='1'||kind==='KT2'))sheet.setName(wanted);
  });
  const info=context.data.info, subject=context.subject;
  const infoRows=SpreadsheetApp.openById(WEB_APP_INFO_ID_).getSheetByName('INFO').getDataRange().getDisplayValues();
  const ci=webHeaderIndex_(infoRows[0],['ID_LOP']), yi=webHeaderIndex_(infoRows[0],['ID_NAM']);
  const record=infoRows.slice(1).find(function(r){return r[ci]===className;});
  const year=record&&yi>=0?record[yi]:'';
  const hours=(Number(String(subject.DanhSachMH).replace(',','.'))||0)+(Number(String(subject.ThucHanh).replace(',','.'))||0);
  const title=subject.MH_MD+': '+subject.TenMH, examDate=s.examDate?s.examDate.split('-').reverse().join('/'):'';
  const checks=[];
  function put(sheet,address,value) {
    const range=sheet.getRange(address);
    range.setValue(value);
    checks.push({sheet:sheet,address:address,value:value});
  }
  function fill(kind) {
    const sheet=book.getSheetByName(eligibilitySheetName_(subjectId,kind)), exam=kind==='KT1'||kind==='KT2';
    const first=exam?9:kind==='DDK'?15:19, rows=(kind==='KDDK'||kind==='KT2')?off:on;
    const oldCount=eligibilitySheetCount_(sheet,first), count=rows.length;
    if(count>oldCount){
      sheet.insertRowsBefore(first+oldCount,count-oldCount);
      // Copy only added blank student rows, including template formatting/merges.
      const temp=templateBook.getSheetByName(kind).copyTo(book);
      try {temp.getRange(first,1,count-oldCount,exam?9:8).copyTo(sheet.getRange(first+oldCount,1,count-oldCount,exam?9:8));}
      finally {book.deleteSheet(temp);}
    } else if(count<oldCount)sheet.deleteRows(first+count,oldCount-count);
    const shift=count-50;
    function footer(address,value){const m=address.match(/^([A-Z]+)(\d+)$/);put(sheet,m[1]+(Number(m[2])+shift),value);}
    put(sheet,'A1',info.school);put(sheet,'A2',String(info.department||'').toLocaleUpperCase('vi'));
    sheet.getRange('A2').setFontSize(12).setFontWeight('bold').setFontLine('underline');
    if(exam){
      const pendingSecondAttempt=kind==='KT2'&&s.examAttempt!=='2';
      put(sheet,'A5','Lớp: '+className+' ; Nghề: '+info.profession+' ; Năm học: '+year);
      put(sheet,'A7',title);put(sheet,'E7','Ngày thi: '+(pendingSecondAttempt?'':examDate));put(sheet,'H7','Phòng: '+(pendingSecondAttempt?'':s.room));
      footer('A59','Tổng số HS theo danh sách: '+count+' học sinh');
      footer('A69',pendingSecondAttempt?'':s.invigilator1);footer('C69',pendingSecondAttempt?'':s.invigilator2);footer('F69',pendingSecondAttempt?'':s.teacher);
      const dateRow=63+shift;
      sheet.getRange('E'+dateRow).clearContent();
      sheet.getRange('F'+dateRow+':I'+dateRow).breakApart().merge().setFontWeight('normal').setFontStyle('italic');
      footer('F63',pendingSecondAttempt?'':eligibilitySignText_(s));
    } else {
      const ddk=kind==='DDK';
      put(sheet,ddk?'C6':'C5','- '+info.department);
      put(sheet,ddk?'A9':'B11',title);put(sheet,ddk?'A10':'B12','Lớp: '+className+' - Nghề: '+info.profession);
      put(sheet,ddk?'A11':'B13','Ngày thi: '+examDate);put(sheet,ddk?'A12':'B14','Giờ thi: '+s.examTime);
      put(sheet,ddk?'F9':'F11','Số giờ giảng dạy: '+hours);put(sheet,ddk?'F10':'F12','Số giờ thi: '+subject.Thi);
      put(sheet,ddk?'F11':'F13','Năm học: '+year);put(sheet,ddk?'F12':'F14','Phòng: '+s.room);
      footer(ddk?'A65':'A69','Tổng cộng: '+count+' học sinh');
      footer(ddk?'A68':'A72',String(info.department||'').toLocaleUpperCase('vi'));
      sheet.getRange(ddk?'A68':'A72').setFontWeight('bold');
      footer(ddk?'A72':'A76',s.signer);footer(ddk?'E72':'E76',s.teacher);footer(ddk?'E67':'E71',eligibilitySignText_(s));
    }
    rows.forEach(function(r,i){
      const tokens=r.name.trim().split(/\s+/), given=tokens.pop(), row=first+i;
      put(sheet,'A'+row,i+1);put(sheet,'B'+row,tokens.join(' '));put(sheet,'C'+row,given);// Keep roster birthdays verbatim; template date formats otherwise coerce them to Date values.
      sheet.getRange('D'+row).setNumberFormat('@');put(sheet,'D'+row,String(r.birthday||''));
      if(kind==='DDK'){
        put(sheet,'E'+row,r.gender);put(sheet,'F'+row,r.total);
        put(sheet,'G'+row,hours>0?r.total/hours:0);sheet.getRange('G'+row).setNumberFormat('0.0%');
      } else if(kind==='KDDK'){put(sheet,'E'+row,r.theory);put(sheet,'F'+row,r.practice);put(sheet,'G'+row,r.average);}
      else put(sheet,'E'+row,r.gender);
    });
  }
  if(s.examAttempt==='1') ['DDK','KDDK','KT1','KT2'].forEach(fill);
  else fill('KT2');
  SpreadsheetApp.flush();
  checks.forEach(function(c){
    if(String(c.sheet.getRange(c.address).getValue())!==String(c.value))throw new Error('Đọc lại Sheet không khớp: '+c.sheet.getName()+'!'+c.address);
  });
  return {id:book.getId()};
}
// Read the saved workbook without rebuilding roster/curriculum for each preview.
function eligibilityPrintRows_(sheet,kind) {
  const first=kind==='KT1'||kind==='KT2'?9:kind==='DDK'?15:19;
  const count=eligibilitySheetCount_(sheet,first);
  return count?sheet.getRange(first,2,count,2).getDisplayValues().reduce(function(rows,r,i){if(r.some(function(v){return String(v).trim();}))rows.push(first+i);return rows;},[]):[];
}
function eligibilityExcelRowHeightMap_(book,templateBook,subjectId,requestedPx,useRequested) {
  const map={};
  ['DDK','KDDK','KT1','KT2'].forEach(function(kind){
    const sheet=book.getSheetByName(eligibilitySheetName_(subjectId,kind));
    if(!sheet)throw new Error('Tệp xuất thiếu sheet '+eligibilitySheetName_(subjectId,kind));
    const templateSheet=templateBook.getSheetByName(kind);
    if(!templateSheet)throw new Error('Mẫu thiếu sheet '+kind);
    const rows=eligibilityPrintRows_(sheet,kind);
    if(!rows.length)return;
    map[sheet.getName()]={};
    rows.forEach(function(row){
      const pixelHeight=useRequested?requestedPx:templateSheet.getRowHeight(row);
      map[sheet.getName()][row]=Math.max(1,Math.round(pixelHeight*72/96));
    });
  });
  return map;
}
function eligibilitySetXlsxRowHeights_(xlsxBlob,rowHeightMap) {
  const files=Utilities.unzip(xlsxBlob.setContentType('application/zip')), byName={};
  files.forEach(function(file){byName[file.getName()]=file;});
  const workbookFile=byName['xl/workbook.xml'], relationsFile=byName['xl/_rels/workbook.xml.rels'];
  if(!workbookFile||!relationsFile)throw new Error('Tệp Excel thiếu cấu trúc workbook cần thiết.');
  const mainNs=XmlService.getNamespace('http://schemas.openxmlformats.org/spreadsheetml/2006/main');
  const officeRelNs=XmlService.getNamespace('http://schemas.openxmlformats.org/officeDocument/2006/relationships');
  const packageRelNs=XmlService.getNamespace('http://schemas.openxmlformats.org/package/2006/relationships');
  const workbook=XmlService.parse(workbookFile.getDataAsString()),relations=XmlService.parse(relationsFile.getDataAsString());
  const relById={};
  relations.getRootElement().getChildren('Relationship',packageRelNs).forEach(function(rel){
    const id=rel.getAttribute('Id'),target=rel.getAttribute('Target');
    if(id&&target)relById[id.getValue()]=target.getValue();
  });
  function normalizeTarget(target) {
    const parts=(target.charAt(0)==='/'?target.slice(1):'xl/'+target).split('/'),out=[];
    parts.forEach(function(part){if(part==='..')out.pop();else if(part&&part!=='.')out.push(part);});
    return out.join('/');
  }
  function setAttribute(tag,name,value) {
    const attr=new RegExp('\\s'+name+'="[^"]*"');
    if(attr.test(tag))return tag.replace(attr,' '+name+'="'+value+'"');
    return tag.replace(/\/?>$/,' '+name+'="'+value+'"$&');
  }
  const sheets=workbook.getRootElement().getChild('sheets',mainNs);
  if(!sheets)throw new Error('Tệp Excel thiếu danh sách sheet.');
  Object.keys(rowHeightMap).forEach(function(sheetName){
    const node=sheets.getChildren('sheet',mainNs).find(function(item){const name=item.getAttribute('name');return name&&name.getValue()===sheetName;});
    const relId=node&&node.getAttribute('id',officeRelNs),target=relId&&relById[relId.getValue()];
    const path=target&&normalizeTarget(target),file=path&&byName[path];
    if(!file)throw new Error('Không tìm được sheet Excel '+sheetName+'.');
    const heights=rowHeightMap[sheetName],expected=Object.keys(heights),found={};
    const xml=file.getDataAsString().replace(/<row\b[^>]*>/g,function(tag){
      const rowMatch=tag.match(/(?:^|\s)r="(\d+)"/);
      if(!rowMatch||heights[rowMatch[1]]==null)return tag;
      const row=rowMatch[1],height=heights[row];found[row]=true;
      return setAttribute(setAttribute(tag,'ht',height),'customHeight','1');
    });
    const missing=expected.filter(function(row){return !found[row];});
    if(missing.length)throw new Error('Không đặt được chiều cao Excel cho '+sheetName+' dòng '+missing.join(', ')+'.');
    file.setDataFromString(xml);
  });
  return Utilities.zip(files,xlsxBlob.getName()||'export.xlsx').setContentType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
function saveEligibilityRowHeight(payload) {
  const p=payload||{}, height=Number(p.rowHeight);
  if(!Number.isInteger(height)||height<12||height>120)throw new Error('Giãn dòng phải từ 12 đến 120 px.');
  if(['DDK','KDDK','KT1','KT2'].indexOf(p.kind)<0)throw new Error('Loại danh sách không hợp lệ.');
  const savedFile=eligibilityFile_(p.className,p.subjectId,false), saved=savedFile?JSON.parse(savedFile.getBlob().getDataAsString()):null;
  if(!saved||!saved.revision||String(p.revision||'')!==String(saved.revision))throw new Error('Dữ liệu đã thay đổi trên Drive. Hãy tải lại trước khi lưu.');
  const folder=eligibilityClassFolder_(p.className,false), source=eligibilityNamedFile_(folder,eligibilityBaseName_(p.className,p.subjectId));
  if(!source)throw new Error('Chưa có Sheet để lưu giãn dòng.');
  const book=SpreadsheetApp.openById(source.getId()), sheet=book.getSheetByName(eligibilitySheetName_(p.subjectId,p.kind));
  if(!sheet)throw new Error('Không tìm thấy sheet cần lưu.');
  eligibilityPrintRows_(sheet,p.kind).forEach(function(row){sheet.setRowHeightsForced(row,1,height);});
  SpreadsheetApp.flush();
  return {saved:true,revision:saved.revision,height:height,sheet:sheet.getName()};
}

// Temporary PDF copies stay in the feature's class folder and never become saved reports.
function eligibilityWithTemporaryExport_(source,folder,name,work) {
  settingsAssertFileInRoot_(source);
  settingsAssertFileInRoot_(folder);
  const copy=source.makeCopy('[TAM-DKDT] '+Utilities.getUuid()+' – '+name,folder);
  try {
    const parents=copy.getParents(), folderId=folder.getId();
    let inFolder=false;
    while(parents.hasNext()){
      if(parents.next().getId()!==folderId)throw new Error('Tệp xuất tạm không nằm trong đúng thư mục điều kiện dự thi.');
      inFolder=true;
    }
    if(!inFolder)throw new Error('Tệp xuất tạm không có thư mục đích.');
    return work(copy);
  } finally {
    copy.setTrashed(true);
    if(!copy.isTrashed())throw new Error('Chưa dọn được tệp xuất tạm '+copy.getId()+'. Hãy thử lại.');
  }
}
function eligibilityExportBlob_(book,format) {
  const mime=format==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf';
  const url='https://docs.google.com/spreadsheets/d/'+book.getId()+'/export?format='+format+(format==='pdf'?'&size=A4&portrait=true&fitw=true&gridlines=false&sheetnames=false&printtitle=false&pagenumbers=false&fzr=false&top_margin=0.59&bottom_margin=0.59&left_margin=0.79&right_margin=0.39':'');
  const response=UrlFetchApp.fetch(url,{headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
  if(response.getResponseCode()!==200||response.getBlob().getContentType().indexOf(mime)<0)throw new Error('Không xuất được bản in từ Sheet.');
  return response.getBlob();
}
function exportEligibilityReport(payload) {
  const p=payload||{};
  webInfoClass_(p.className);
  if(['html','pdf','xlsx'].indexOf(p.format)<0||['DDK','KDDK','KT1','KT2'].indexOf(p.kind)<0)throw new Error('Loại bản xuất không hợp lệ.');
  const state=eligibilityFile_(p.className,p.subjectId,false),saved=state?JSON.parse(state.getBlob().getDataAsString()):null;
  if(!saved||!saved.revision||p.revision!==saved.revision)throw new Error('Hãy lưu dữ liệu lên Drive trước khi xuất danh sách.');
  const height=p.rowHeight==null?20:Number(p.rowHeight);
  if(!Number.isInteger(height)||height<12||height>120)throw new Error('Giãn dòng phải từ 12 đến 120 px.');
  const folder=eligibilityClassFolder_(p.className,false),name=eligibilityBaseName_(p.className,p.subjectId),source=eligibilityNamedFile_(folder,name);
  if(!source)throw new Error('Hãy bấm Lưu để tạo Sheet trước khi xuất danh sách.');
  settingsAssertFileInRoot_(source);
  if(p.format==='html'){
    const book=SpreadsheetApp.openById(source.getId()),sheet=book.getSheetByName(eligibilitySheetName_(p.subjectId,p.kind));
    if(!sheet)throw new Error('Không tìm thấy sheet đã lưu.');
    const columns=p.kind==='KT1'||p.kind==='KT2'?9:8,last=sheet.getLastRow(),rows=eligibilityPrintRows_(sheet,p.kind);
    const range="'"+sheet.getName().replace(/'/g,"''")+"'!A1:"+(columns===9?'I':'H')+last;
    const grid=Sheets.Spreadsheets.get(book.getId(),{ranges:[range],includeGridData:true,fields:'properties(spreadsheetTheme),sheets(properties(sheetId,title),merges,data(startRow,startColumn,rowData(values(formattedValue,effectiveFormat,textFormatRuns)),rowMetadata(pixelSize,hiddenByUser,hiddenByFilter),columnMetadata(pixelSize,hiddenByUser,hiddenByFilter)))'});
    const meta=grid.sheets[0].data[0].rowMetadata||(grid.sheets[0].data[0].rowMetadata=[]);
    rows.forEach(function(row){meta[row-1]=Object.assign({},meta[row-1],{pixelSize:height});});
    return {html:eligibilityRegionHtml_(grid.sheets[0],last,grid.properties.spreadsheetTheme,columns),studentRows:rows,kind:p.kind,printLayout:eligibilityPrintLayout_(p.kind)};
  }
  // XLSX row heights are patched in memory: exporting needs no Drive copy or XLSX file.
  if(p.format==='xlsx'){
    const book=SpreadsheetApp.openById(source.getId());
    const rowHeights=eligibilityExcelRowHeightMap_(book,SpreadsheetApp.openById(settingsTemplateFile_('eligibility').getId()),p.subjectId,height,p.rowHeightEnabled===true);
    const output=eligibilitySetXlsxRowHeights_(eligibilityExportBlob_(book,'xlsx'),rowHeights);
    return {base64:Utilities.base64Encode(output.getBytes()),mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',filename:name+'.xlsx'};
  }
  return eligibilityWithTemporaryExport_(source,folder,name,function(copy){
    const book=SpreadsheetApp.openById(copy.getId());
    ['DDK','KDDK','KT1','KT2'].forEach(function(kind){const sheet=book.getSheetByName(eligibilitySheetName_(p.subjectId,kind));if(sheet)eligibilityPrintRows_(sheet,kind).forEach(function(row){sheet.setRowHeightsForced(row,1,height);});});
    SpreadsheetApp.flush();
    const output=eligibilityExportBlob_(book,'pdf');
    return {base64:Utilities.base64Encode(output.getBytes()),mimeType:'application/pdf',filename:name+'.pdf'};
  });
}

// Millimetres read independently from each tab of 00-Mau/07 - Du Dieu Kien.xlsx.
function eligibilityPrintLayout_(kind) {
  return {width:210,height:297,top:15,bottom:kind==='DDK'||kind==='KDDK'?20:10,left:kind==='DDK'?20:15,right:kind==='DDK'?10:5};
}
function eligibilityRegionHtml_(sheet, lastRow, theme, columnCount) {
  const escape = function(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, function(c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); };
  const themeColors = Object.create(null); ((theme || {}).themeColors || []).forEach(function(item) { themeColors[item.colorType] = item.color && item.color.rgbColor; });
  const color = function(value, fallback) { const rgb = value && (value.rgbColor || (value.themeColor ? themeColors[value.themeColor] : value)); return rgb ? 'rgb(' + ['red','green','blue'].map(function(k) { return Math.round((rgb[k] || 0) * 255); }).join(',') + ')' : fallback; };
  const grid = (sheet.data || [])[0] || {}, rows = grid.rowData || [], rowMeta = grid.rowMetadata || [], columns = grid.columnMetadata || [];
  const cellAt = function(r,c) { return ((rows[r] || {}).values || [])[c] || {}; };
  const hidden = function(meta) { return !!(meta && (meta.hiddenByUser || meta.hiddenByFilter)); };
  const spans = Object.create(null), covered = Object.create(null);
  (sheet.merges || []).forEach(function(merge) {
    const r0 = merge.startRowIndex || 0, c0 = merge.startColumnIndex || 0, r1 = Math.min(lastRow, merge.endRowIndex), c1 = Math.min(columnCount, merge.endColumnIndex);
    if (r0 >= lastRow || c0 >= columnCount) return;
    spans[r0 + ':' + c0] = {rows:r1-r0, columns:c1-c0, endRow:r1-1, endColumn:c1-1};
    for (let r=r0;r<r1;r++) for(let c=c0;c<c1;c++) if(r!==r0 || c!==c0) covered[r+':'+c]=true;
  });
  const textCss = function(t) { return 'font-family:' + JSON.stringify(t.fontFamily || 'Arial') + ';font-size:' + (t.fontSize || 10) + 'pt;font-weight:' + (t.bold ? '700':'400') + ';font-style:' + (t.italic ? 'italic':'normal') + ';text-decoration:' + [t.underline?'underline':'',t.strikethrough?'line-through':''].filter(Boolean).join(' ') + ';color:' + color(t.foregroundColorStyle || t.foregroundColor, '#000') + ';'; };
  const borderCss = function(side,border) { if (!border || ['SOLID','SOLID_MEDIUM','SOLID_THICK','DOTTED','DASHED','DOUBLE'].indexOf(border.style) < 0) return 'border-' + side + ':none;'; const style = border.style.indexOf('DASHED') >= 0 ? 'dashed' : border.style === 'DOTTED' ? 'dotted' : border.style === 'DOUBLE' ? 'double' : 'solid'; const width = border.style === 'SOLID_THICK' ? 3 : (border.style === 'SOLID_MEDIUM' || style === 'double') ? 2 : 1; return 'border-' + side + ':' + width + 'px ' + style + ' ' + color(border.colorStyle || border.color, '#000') + ';'; };
  let width=0, cols='';
  for(let c=0;c<columnCount;c++) { const size=hidden(columns[c]) ? 0 : ((columns[c] || {}).pixelSize || 100);width+=size;cols+='<col style="width:'+size+'px">'; }
  let body='';
  for(let r=0;r<lastRow;r++) {
    if(hidden(rowMeta[r]))continue;
    body+='<tr style="height:'+((rowMeta[r] || {}).pixelSize || 21)+'px">';
    for(let c=0;c<columnCount;c++) {
      if(covered[r+':'+c] || hidden(columns[c]))continue;
      const cell=cellAt(r,c), f=cell.effectiveFormat || {}, t=f.textFormat || {}, span=spans[r+':'+c], borders=f.borders || {};
      const right=span ? ((cellAt(r,span.endColumn).effectiveFormat || {}).borders || {}).right || borders.right : borders.right;
      const bottom=span ? ((cellAt(span.endRow,c).effectiveFormat || {}).borders || {}).bottom || borders.bottom : borders.bottom;
      let css=textCss(t)+'background:'+color(f.backgroundColorStyle || f.backgroundColor,'#fff')+';text-align:'+(f.horizontalAlignment || 'left').toLowerCase()+';vertical-align:'+(f.verticalAlignment || 'bottom').toLowerCase()+';white-space:'+(f.wrapStrategy==='WRAP'?'pre-wrap':'pre')+';';
      // The prepared grade template's title/hour block (rows 1:10) is unboxed.
      // Google may report borders on its blank/merged edges after XLSX conversion.
      if (r < 7) css+='border:none;';
      else css+=borderCss('top',borders.top)+borderCss('left',borders.left)+borderCss('right',right)+borderCss('bottom',bottom);

      const text=String(cell.formattedValue == null?'':cell.formattedValue), runs=cell.textFormatRuns || [];
      let content='';
      if(runs.length) { if((runs[0].startIndex || 0)>0)content=escape(text.slice(0,runs[0].startIndex));runs.forEach(function(run,i){const start=run.startIndex || 0,end=i+1<runs.length?runs[i+1].startIndex:text.length;content+='<span style="'+escape(textCss(Object.assign({},t,run.format || {})))+'">'+escape(text.slice(start,end))+'</span>';}); } else content=escape(text);
      if(f.textRotation && f.textRotation.vertical)content='<span style="writing-mode:vertical-rl;text-orientation:upright">'+content+'</span>';
      body+='<td data-sheet-row="'+(r+1)+'" data-sheet-col="'+(c+1)+'"'+(span?' rowspan="'+span.rows+'" colspan="'+span.columns+'"':'')+' style="'+escape(css)+'">'+(content || '&#160;')+'</td>';
    }
    body+='</tr>';
  }
  return '<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>'+escape(sheet.properties.title)+'</title><style>@page{size:A4 portrait;margin:0}*{box-sizing:border-box}body{margin:0;padding:16px;background:white}table{border-collapse:collapse;table-layout:fixed;width:'+width+'px}td{padding:2px 3px;overflow:hidden}tr{break-inside:avoid}@media print{body{padding:15mm 10mm 15mm 20mm}html{zoom:'+((180 * 96 / 25.4)/Math.max(1,width))+'}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}</style></head><body><table aria-label="Vùng sheet A1:'+lastRow+'"><colgroup>'+cols+'</colgroup><tbody>'+body+'</tbody></table></body></html>';
}

// Called under the saving action's script lock. Append only the resolved name
// column after the last used row; a blank name in another record is not a slot.
function eligibilityTeacherSheet_() {
  const file=DriveApp.getFileById(WEB_APP_INFO_ID_);settingsAssertFileInRoot_(file);
  return webSheetByName_(SpreadsheetApp.openById(WEB_APP_INFO_ID_), 'GiaoVien');
}
function eligibilityTeacherData_() {
  const sheet=eligibilityTeacherSheet_(), rows=sheet.getDataRange().getDisplayValues();
  return {sheet:sheet, rows:rows, column:webTeacherColumn_(rows[0] || [], 'name')};
}
function eligibilityTeacherNames_() {
  const data=eligibilityTeacherData_();
  return data.rows.slice(1).map(function(r){return String(r[data.column]||'').trim();}).filter(Boolean);
}
function eligibilityAppendTeacherNames_(settings) {
  const data=eligibilityTeacherData_(), sheet=data.sheet;
  const names=data.rows.slice(1).map(function(r){return String(r[data.column]||'').trim();}).filter(Boolean);
  const key=function(v){return String(v).normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase('vi');};
  const seen=new Set(names.map(key)), added=[];
  ['teacher','invigilator1','invigilator2','signer'].forEach(function(k){const name=String(settings[k]||'').replace(/\s+/g,' ').trim();if(name&&!seen.has(key(name))){seen.add(key(name));added.push(name);}});
  if(added.length){
    const start=Math.max(sheet.getLastRow(),1)+1;if(start+added.length-1>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),start+added.length-1-sheet.getMaxRows());
    const range=sheet.getRange(start,data.column+1,added.length,1);range.setNumberFormat('@');range.setValues(added.map(function(n){return [n];}));SpreadsheetApp.flush();
    const actual=range.getDisplayValues();added.forEach(function(n,i){if(actual[i][0]!==n)throw new Error('Đọc lại tên giáo viên bổ sung không khớp.');});
  }
  return names.concat(added);
}

function saveAttendanceTeacherName(className, name) {
  webInfoClass_(className);
  const value=String(name||'').normalize('NFC').replace(/\s+/g,' ').trim();
  if(!value||value.length>150||/^[=]/.test(value))throw new Error('Họ và tên không hợp lệ.');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
    const names=eligibilityAppendTeacherNames_({teacher:value});
    const key=function(v){return v.normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase('vi');};
    return {name:names.find(function(n){return key(n)===key(value);})||value};
  } finally {lock.releaseLock();}
}

function eligibilityExamTimeOptions_() {
  const options=[];['Buổi sáng','Buổi chiều'].forEach(function(session){for(let i=1;i<=5;i++)options.push(session+' giờ '+i);for(let i=1;i<=5;i++)for(let j=i+1;j<=5;j++)options.push(session+' giờ '+i+' – '+j);});return options;
}

// Export menu lists only saved Google workbooks for this class.
function getEligibilityExportSubjects(className){
  webInfoClass_(className);
  const folder=eligibilityClassFolder_(className,false),subjects=[],prefix=className+' – ';
  if(folder){const files=folder.getFiles();while(files.hasNext()){const file=files.next(),name=file.getName();if(file.getMimeType()===MimeType.GOOGLE_SHEETS&&name.indexOf(prefix)===0&&name.length>prefix.length){subjects.push({subjectId:name.slice(prefix.length),label:name.slice(prefix.length)});}}}
  subjects.sort(function(a,b){return a.subjectId.localeCompare(b.subjectId,'vi');});return {subjects:subjects,folderName:appConfig_().folders.eligibility};
}
function eligibilityExportSource_(className,subjectId){
  webInfoClass_(className);subjectId=String(subjectId||'').trim();
  if(!subjectId||subjectId.length>100)throw new Error('Chọn môn học để tải danh sách điều kiện dự thi.');
  const file=eligibilityNamedFile_(eligibilityClassFolder_(className,false),eligibilityBaseName_(className,subjectId));
  if(!file||file.getMimeType()!==MimeType.GOOGLE_SHEETS)throw new Error('Không tìm thấy workbook điều kiện dự thi đã lưu.');
  settingsAssertFileInRoot_(file);
  const book=SpreadsheetApp.openById(file.getId()),names=book.getSheets().map(function(sheet){return sheet.getName();});
  const expected=['DDK','KDDK','KT1','KT2'].map(function(kind){return eligibilitySheetName_(subjectId,kind);});
  if(names.length!==4||expected.some(function(name){return names.indexOf(name)<0;}))throw new Error('Workbook phải chứa đủ đúng 4 sheet điều kiện dự thi.');
  return {file:file,gid:'',monthly:false,grades:false,eligibility:true,filename:className+' - Du Dieu Kien Du Thi - '+subjectId+'.xlsx'};
}
