# Lịch Làm Việc & Phần Mềm Xin Nghỉ (Khoa Xét Nghiệm) — Bản chạy trên Vercel

Cấu trúc giống bộ **`canh-bao-mau-vercel.zip`**:
- `public/index.html` — Phần mềm **Lịch làm việc** (có nút mở Xin nghỉ, Tải từ Web, Đồng bộ lên Web).
- `public/xin-nghi.html` (đường dẫn `/xin-nghi`) — Phần mềm **Xin nghỉ** (thứ tự từ trên xuống, duyệt / không duyệt bắt buộc nhập lý do).
- `api/schedule.js` — API đồng bộ lịch làm việc qua Upstash Redis (`lichxn:state`).
- `api/leaves.js` — API lưu & duyệt đơn xin nghỉ qua Upstash Redis (`lichxn:leaves`).
- `api/healthz.js` — Kiểm tra tình trạng máy chủ (`/healthz`).
- `lib/store.js`, `lib/http.js` — Kết nối Upstash Redis có chống ghi đè đồng thời (CAS).

## Cách đưa lên Vercel (khoảng 10 phút)
1. Tải toàn bộ thư mục này lên một kho **GitHub** mới (giữ nguyên `public`, `api`, `lib`, `vercel.json`, `package.json`).
2. Vào **vercel.com** → **Add New → Project** → chọn kho GitHub → Framework Preset: **Other** → **Deploy**.
3. Vào **Storage → Create Database → Upstash (Redis)** → gói **Free**, vùng **Singapore (`ap-southeast-1`)** → **Connect to Project**. Vercel sẽ tự thêm `KV_REST_API_URL` và `KV_REST_API_TOKEN`.
4. (Tùy chọn) Vào **Settings → Environment Variables** → thêm `ADMIN_PASSWORD` (mặc định là `123456`).
5. Bấm **Redeploy** bản mới nhất.
6. Truy cập:
   - Lịch làm việc: `https://<tên-project>.vercel.app/`
   - Xin nghỉ: `https://<tên-project>.vercel.app/xin-nghi`
   - Kiểm tra máy chủ: `https://<tên-project>.vercel.app/healthz`
