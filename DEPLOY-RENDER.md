# Deploy ke Render (gratis, untuk demo)

Aplikasi ini membutuhkan **server Node.js**, jadi tidak bisa dijalankan di GitHub Pages.
Render bisa menjalankan `server.js`, tetapi **plan Free memakai penyimpanan sementara**:
data bisa kembali kosong setiap kali deploy ulang atau server restart.

Gunakan panduan ini untuk demo/uji coba. Untuk pemakaian jangka panjang, pindah ke VPS
atau Render dengan persistent disk (berbayar).

## 1. Push repo ke GitHub

Pastikan semua file aplikasi sudah masuk ke repository GitHub:

```bash
cd /workspaces/SERTIFIKAT_PMA
git add .
git commit -m "Siap deploy Render"
git push origin main
```

Folder `data/` sengaja tidak ikut di-push karena berisi password admin dan data sertifikat.

## 2. Buat layanan di Render

1. Buka <https://dashboard.render.com> dan login dengan GitHub.
2. Klik **New +** → **Blueprint**.
3. Pilih repository `SERTIFIKAT_PMA`.
4. Render akan membaca `render.yaml`. Klik **Apply**.
5. Tunggu sampai status **Live**.

Kalau Blueprint tidak muncul, buat manual:

- **New +** → **Web Service**
- Repository: `SERTIFIKAT_PMA`
- Name: `web-sertifikat-pma`
- Runtime: **Node**
- Build Command: `npm install`
- Start Command: `npm start`
- Plan: **Free**
- Health Check Path: `/api/health`

## 3. Buka website

Setelah Live, Render memberi alamat seperti:

```text
https://web-sertifikat-pma.onrender.com
```

Buka `/login`, lalu buat password admin baru. Data dari laptop **tidak ikut pindah**,
jadi sertifikat perlu diterbitkan ulang di server Render.

## 4. Alamat publik untuk QR

Selama `PUBLIC_BASE_URL` kosong, aplikasi memakai alamat Render otomatis.
Kalau nanti memakai domain sendiri, tambahkan environment variable:

```text
PUBLIC_BASE_URL=https://sertifikat.domainanda.com
```

Lalu deploy ulang. Terbitkan sertifikat setelah domain tersebut aktif, supaya QR
mengarah ke alamat permanen.

## 5. Batasan Render Free

- Server bisa tidur saat tidak dipakai, lalu bangun lagi saat dibuka.
- File `data/admin.json` dan `data/certificates.json` bisa hilang saat restart/deploy.
- Tidak cocok untuk sertifikat yang sudah dibagikan ke banyak peserta.

Untuk data permanen:

- Render persistent disk (plan berbayar), atau
- VPS/Oracle Cloud Always Free dengan disk sendiri.
