# Studio Sertifikat PMA

Buat sertifikat massal dari template yang sudah jadi. Cukup unggah desain, tempel daftar nama, pilih kategori, lalu unduh. Setiap sertifikat mendapat **nomor unik** dan **QR verifikasi** yang membuka halaman publik berisi nama, kategori, dan tanggal. Akses studio dilindungi login admin.

## Alur singkat

1. **Unggah template** — PNG, JPG, PDF, atau DOCX. Halaman pertama PDF/DOCX dipakai sebagai latar. Desain dan tanda tangan di template tetap utuh.
2. **Masukkan nama** — tempel satu nama per baris, atau impor Excel/CSV.
3. **Pilih kategori** — Peserta, Pemateri, MC, atau Moderator.
4. **Atur posisi** (opsional) — aktifkan mode atur posisi, geser nama/QR agar pas.
5. **Ekspor** — buka tombol **Ekspor Sertifikat** di bar pratinjau, lalu pilih **Lihat semua**, **Unduh PDF**, **Unduh semua (ZIP)**, atau **Unduh PNG**. QR diterbitkan otomatis saat unduh.

Kategori **tidak dicetak** ke dalam gambar sertifikat. Kategori hanya disimpan dan ditampilkan di halaman verifikasi saat QR dipindai.

### Dua mode nomor sertifikat

Di panel **Nomor & QR**:

1. **Otomatis unik** — setiap sertifikat mendapat nomor berbeda, mis. `PMA-0001`, `PMA-0002`, dst.
2. **Nomor universitas** — satu nomor yang sama dipakai untuk semua sertifikat, mis. `001/UN.08/PMA/2026`. Cocok jika nomor sudah ditetapkan universitas. QR tetap unik per penerima.

Nomor yang dipilih tampil di halaman verifikasi. Nomor universitas tidak mengubah nomor unik lain di server; penerbitan otomatis berikutnya tetap melanjutkan urutannya.

### Zoom pratinjau & lebar panel

- Gunakan tombol **− / +** di bar pratinjau untuk memperkecil atau memperbesar tampilan (50%–300%). Klik angka persentase untuk kembali ke 100%.
- Saat diperbesar, geser area pratinjau untuk melihat bagian lain sertifikat.
- Tarik garis pemisah antara panel kiri dan pratinjau untuk mengatur lebar panel. Klik dua kali garis tersebut untuk mengembalikan lebar awal.
- Zoom dan lebar panel tersimpan otomatis di browser.

### Nama file hasil unduhan

Nama file dibuat otomatis dari nama penerima dan kategorinya:

- **Gambar per sertifikat** — `Aisyah Putri - Peserta.png`
- **Isi ZIP** — `01 - Aisyah Putri - Peserta.png`, `02 - Budi Santoso - Pemateri.png`, dst.
- **Nama ZIP** — `Sertifikat - Seminar PMA 2026 - 2026-12-02.zip` (mengikuti nama kegiatan dan tanggal).
- **PDF** — saat memilih **Unduh PDF**, nama bawaan di dialog simpan mengikuti nama penerima dan kategori, mis. `Aisyah Putri - Peserta.pdf`.

Kategori pada nama file mengikuti bahasa antarmuka yang aktif (Indonesia/Inggris).

### Folder kegiatan & edit sertifikat

Buka **Ekspor Sertifikat → Lihat semua**. Sertifikat yang sudah terbit otomatis dikelompokkan per nama kegiatan. Sertifikat tanpa nama kegiatan masuk folder **Tanpa kegiatan**, sedangkan nama yang belum diterbitkan masuk **Draf saat ini**.

- Klik ikon pensil pada sertifikat untuk memperbaiki nama, kategori, nama kegiatan, atau tanggal. Perubahan langsung tersimpan di server dan ikut tampil di halaman verifikasi QR.
- Klik **Buka di studio** pada folder kegiatan untuk memuat daftar penerima, tanggal, dan mode nomor kegiatan tersebut, lalu unduh ulang bila perlu.
- Data sertifikat yang sudah terbit tetap tersimpan di `data/certificates.json` meskipun browser dibersihkan atau template diganti.
- Template desain tetap memakai template yang sedang aktif di studio. Jika kegiatan lama memakai desain berbeda, unggah ulang template kegiatan itu sebelum mengunduh.

Tidak ada input wajib untuk nama acara, bahasa, atau tanda tangan. Template sudah memuat semuanya.

## Menjalankan

```bash
npm start
```

Buka <http://localhost:3000>.

Tidak ada dependency npm. Server memakai `node:http` bawaan dan menyimpan data ke `data/certificates.json`.

Variabel lingkungan opsional:

| Variabel | Fungsi |
| --- | --- |
| `PORT` | Port server (default `3000`) |
| `DATA_DIR` | Lokasi folder data JSON |
| `PUBLIC_BASE_URL` | Alamat publik yang dipakai di dalam QR, mis. `https://sertifikat.domain.com` |
| `ADMIN_KEY` | Kunci opsional untuk akses API lewat header `x-admin-key`, di samping login admin |
| `ADMIN_PASSWORD` | Hanya dipakai saat belum ada password admin. Membuat password awal otomatis (min. 8 karakter) |

## Login admin

Studio hanya bisa dibuka setelah login.

1. Buka <http://localhost:3000> — Anda akan diarahkan ke `/login`.
2. Saat pertama kali dipakai, halaman menampilkan **Buat password admin**. Isi password (minimal 8 karakter), ulangi, lalu klik **Simpan & masuk**.
3. Password disimpan dalam bentuk hash scrypt di `data/admin.json` (tidak pernah disimpan sebagai teks biasa).
4. Sesi login berlaku 7 hari dan disimpan sebagai cookie `HttpOnly`. Klik **Keluar** di kanan atas untuk mengakhiri sesi.
5. Halaman verifikasi `/v/<token>` dan `/verifikasi.html` tetap **publik** dan tidak memerlukan login.

Lupa password? Hapus `data/admin.json` di server, lalu muat ulang `/login` untuk membuat password baru. Semua sertifikat di `data/certificates.json` tidak terpengaruh.

## Jika tampilan bermasalah

- **Logo/template besar menutupi pratinjau** — itu adalah file template yang diunggah. Klik **Hapus template** di bar atas pratinjau, atau buka `/?resetTemplate=1` untuk menghapus template saja tanpa menghapus daftar nama.
- **Ingin mengulang dari awal** — buka `/?reset=1` untuk membersihkan data studio di browser (nama, template, pengaturan). Data sertifikat yang sudah terbit di server tidak terhapus.
- **Tampilan lama masih muncul** — muat ulang paksa dengan `Ctrl+Shift+R` (Windows/Linux) atau `Cmd+Shift+R` (macOS).

### Alamat publik QR

QR harus berisi alamat yang bisa dibuka dari HP pemindai, bukan `localhost`. Studio mencari alamat otomatis lewat `/api/config`:

1. `PUBLIC_BASE_URL` bila diisi.
2. Host publik yang sedang dipakai (mis. domain atau tunnel).
3. URL port GitHub Codespaces bila berjalan di Codespaces.
4. Alamat LAN server bila tersedia.

Alamat otomatis ditampilkan di bawah kolom **Domain verifikasi** dan dipakai selama kolom itu kosong. Untuk internet publik, gunakan domain tetap atau tunnel seperti Cloudflare Tunnel:

```bash
cloudflared tunnel --url http://localhost:3000
PUBLIC_BASE_URL="https://alamat-tunnel-anda" npm start
```

> Quick Tunnel gratis (`trycloudflare.com`) mendapat alamat baru setiap dijalankan ulang. Sertifikat yang sudah terunduh dengan alamat lama perlu diunduh ulang setelah alamat berubah. Untuk QR yang permanen, gunakan domain sendiri atau named tunnel.

Contoh:

```bash
PORT=8080 ADMIN_KEY=rahasia npm start
```

Membuat password admin awal lewat lingkungan (opsional, hanya saat `data/admin.json` belum ada):

```bash
ADMIN_PASSWORD="password-awal-anda" npm start
```

## Format impor Excel/CSV

Header opsional. Urutan kolom tanpa header:

```csv
nama,kategori,identitas,email,institusi
Aisyah Putri,peserta,2024001,aisyah@example.com,Universitas Nusantara
Bagas Pratama,pemateri,,,Praktisi Pendidikan
Citra Lestari,mc,,,
```

Kategori yang dikenali: `peserta`/`participant`, `pemateri`/`speaker`/`narasumber`, `mc`/`host`, `moderator`.

## Verifikasi

- QR berisi tautan `https://domain-anda/v/<token>`.
- Halaman verifikasi: `/v/<token>` atau `/verifikasi.html`.
- Cek juga bisa memakai nomor sertifikat (mis. `PMA-0001`).
- Data yang tampil: nama, nomor sertifikat, kategori, **nama kegiatan**, identitas/institusi (jika diisi), tanggal, dan waktu terbit.

API:

```text
GET  /api/health
GET  /api/config
POST /api/certificates   { prefix, startNumber, date, event, numberMode, sharedCertNo, recipients:[{name,category,identity,email,institution}] }
GET  /api/records        (memerlukan login admin)
PATCH /api/records/<token>  { name, category, event, date, identity, institution, email }  (memerlukan login admin)
GET  /api/verify/<token-atau-nomor>
```

## Penyimpanan

- Daftar penerima, template, dan pengaturan disimpan di `localStorage` browser.
- Saat diterbitkan, data penerima dikirim ke server dan disimpan di `data/certificates.json`. Data ini tetap ada meskipun browser dibersihkan, dan bisa dikelompokkan per kegiatan serta diedit lewat **Semua sertifikat**.
- File `data/` tidak ikut git.

## Lisensi aset

Font dan library pihak ketiga ada di `assets/fonts/` dan `vendor/` (qrcode-generator, SheetJS, pdf.js, docx-preview, JSZip, html2canvas).
