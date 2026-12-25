/**
 * CẤU HÌNH DÙNG CHUNG — chỉ đổi ID bộ dữ liệu tại đây.
 * Giữ nguyên giá trị hiện tại khi bảo trì năm 2026–2027.
 * Sau khi đổi phải kiểm tra quyền, triển khai lại WebApp và tải lại trang.
 * Không chứa mật khẩu/token. Không tự di chuyển hay RESET dữ liệu.
 */
const WEB_APP_ROOT_ID_ = '1V_evm6V8Rcl9KjvUtbhuFvEbTufR-rV0';
const WEB_APP_INFO_ID_ = '18S2occ1Ca8Il3EhiMvGJN-ZkbZvGl02C1yqyqlmdbIU';

// Hàm chỉ được gọi khi xử lý yêu cầu, không phụ thuộc thứ tự nạp tệp Apps Script.
function appConfig_() {
  return {
    folders: {
      templates: '00-Mau', rosters: '01-DanhSach', curricula: '02-ChuongTrinhDaoTao',
      attendance: '03-DiemDanh', statistics: '04-ThongKe', grades: '05-BangDiem',
      photos: '07-HinhAnh', eligibility: '08-DieuKienDuThi'
    },
    templates: {
      roster: '01 - Danh Sach Lop', attendance: '02 - Diem Danh',
      curricula: '06 - Chuong Trinh Dao Tao', statistics: '03 – Thong Ke', grades: '04 – Bang Diem',
      eligibility: '07 - Du Dieu Kien'
    }
  };
}
