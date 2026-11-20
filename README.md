<div align="center">

# 📸 Instagram Clone — High Performance & Full-Stack Social Network

[![Next.js](https://img.shields.io/badge/Next.js-15.1.0-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.0.0-blue?style=for-the-badge&logo=react)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18.4-336791?style=for-the-badge&logo=postgresql)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-8.10-DC382D?style=for-the-badge&logo=redis)](https://redis.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-3.4.1-38B2AC?style=for-the-badge&logo=tailwind-css)](https://tailwindcss.com/)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-fMP4_HLS-007808?style=for-the-badge&logo=ffmpeg)](https://ffmpeg.org/)

<p align="center">
  <b>Modern, asenkron ve mikroservis mimarisine sahip uçtan uca Instagram platformu.</b><br>
  Netflix/YouTube düzeyinde fMP4 Adaptive HLS video akışı, Redis Fan-out besleme mimarisi, gerçek zamanlı DM kota yönetimi ve ARQ arka plan medya işleyicisi.
</p>

[Özellikler](#-öne-çıkan-özellikler) • [Mimari](#-sistem-mimarisi) • [Teknoloji Yığını](#-teknoloji-yığını) • [Kurulum](#-kurulum-ve-çalıştırma) • [Canlı Dağıtım](#-canlı-dağıtım-production)

---

</div>

## 🌟 Öne Çıkan Özellikler

### 🎥 Endüstri Standardı Medya Akışı (fMP4 HLS)
- **Uyarlanabilir Bitrate (ABR):** 360p, 720p ve 1080p video varyantları.
- **Düşük Gecikmeli Segmentasyon:** 2 saniyelik sabit GOP ve parçalı MP4 (`.m4s` + `init.mp4`) HLS v7 standardı.
- **Donanım Hızlandırma:** Windows MediaFoundation (`h264_mf`) donanım kodlayıcısı ve CPU (`libx264`) otomatik fallback.
- **Akıllı Mobil Oynatıcı:** Mobil cihazlarda bant genişliğini korumak için 360p ile anında başlama ve Safari/iOS yerel oynatıcı desteği.
- **Görsel Optimizasyonu:** Pillow ile WebP formatına dönüştürme, 3 farklı çözünürlük (`small`, `medium`, `large`), EXIF rotasyon düzeltme ve GPS konum temizliği.

### ⚡ Yüksek Hızlı Akış (Feed) ve Veri Mimarisi
- **Fan-Out on Write:** Gönderi yayınlandığı an takipçilerin Redis Sorted Set (`feed:{user_id}`) akışlarına tek işlemde dağıtılır.
- **Sıfır N+1 Sorgu:** Redis `MGET`, pipeline ve PostgreSQL toplu `IN` sorguları ile tek seferde veri yükleme (`_posts_to_out_batch`).
- **Sanal Liste (Virtual Scrolling):** Binlerce gönderinin DOM'u kasmadan akması için `react-virtuoso` entegrasyonu.

### 💬 Gelişmiş Doğrudan Mesajlaşma (Direct Messages)
- **Sosyal Güvenlik ve Spam Önleme:** Karşılıklı takip etmeyen (non-mutual) kullanıcılar için sıkı **3 mesaj kotası**.
- **Otomatik Kota Kaldırma:** Alıcı kullanıcı cevap verdiğinde veya kullanıcılar karşılıklı takipleştiğinde kota kalkar, sınırsız sohbete dönüşür.
- **Çift Yönlü Engelleme (Block/Unblock):** Engellenen kullanıcının mesaj göndermesi engellenir; engelleyen kişi sohbet geçmişini unblock edene kadar görüntüleyemez.
- **Yanıtlama (Reply):** Mesajlara alıntı yaparak cevap verme (`reply_to_id` ve snippet kartı).
- **Okundu Bilgisi ve Canlı Sayaç:** Okunmamış mesajlar anlık sayaç rozetiyle bildirim çubuğunda gösterilir.

### ⏳ 24 Saatlik Hikayeler (Stories)
- **Dikey Mobil Format:** 9:16 (720x1280) Instagram formatında fotoğraf ve video hikaye yükleme.
- **Otomatik Disk ve Veritabanı Temizliği:** ARQ Cron Worker her saat başı (`cron(minute=0)`) süresi dolan hikayeleri hem diskten hem veritabanından kalıcı olarak temizler.
- **Worker Çökme Koruması:** Sunucu kapandığında yarım kalan video/fotoğraf görevleri worker yeniden başladığında otomatik kurtarılır (`worker_startup`).

### 🛡️ Kurumsal Seviye Güvenlik
- **Modern Kriptografi:** 2020'den beri güncellenmeyen `passlib` yerine saf C-binding `bcrypt` (12-round salt).
- **JWT & Token Rotasyonu:** `python-jose` yerine modern `PyJWT`. Refresh token'lar Redis üzerinde `jti` bazlı saklanır ve her yenilemede rotasyona uğrar (Replay attack koruması).
- **Hız Sınırlama (Rate Limiting):** Redis tabanlı token bucket ile brute-force ve flood koruması.
- **Dinamik CORS & Ağ Desteği:** Localhost, Yerel Wi-Fi ağı (ev/okul) ve Canlı domain adreslerine tam uyumlu esnek CORS politikası.

---

## 🏛 Sistem Mimarisi

```mermaid
flowchart TD
    subgraph Clients [İstemciler]
        Web[Masaüstü Web]
        Mobile[Mobil Tarayıcı / Wi-Fi]
    end

    subgraph ProxyLayer [Ters Vekil / Reverse Proxy]
        Proxy[Caddy / Nginx :80 / :443]
    end

    subgraph FrontendApp [Next.js 15 + React 19]
        NextServer[Next.js App Router :3000]
        HlsPlayer[HLS.js Adaptif Oynatıcı]
        ZustandStore[Zustand Auth Store]
        ReactQuery[TanStack Server Cache]
    end

    subgraph BackendApp [FastAPI Core :8000]
        FastAPI[FastAPI Asenkron REST Motoru]
        Security[PyJWT & Bcrypt]
        FeedEngine[Fan-Out Dağıtım Motoru]
    end

    subgraph WorkerLayer [Asenkron Arka Plan]
        ARQ[ARQ Worker]
        FFmpeg[FFmpeg HW H.264 Encoder]
        Pillow[Pillow WebP Motoru]
        Cron[Hikaye Temizlik Cronu]
    end

    subgraph StorageLayer [Veri ve Medya Deposu]
        PostgreSQL[(PostgreSQL 18 DB)]
        Redis[(Redis 8 Önbellek & Kuyruk)]
        Disk[(Yerel / Canlı Medya Deposu)]
    end

    Clients --> Proxy
    Proxy -->|/ -> :3000| NextServer
    Proxy -->|/api/* -> :8000| FastAPI
    Proxy -->|/media/* -> Statik Disk| Disk

    NextServer --> FastAPI
    FastAPI --> Security
    FastAPI --> PostgreSQL
    FastAPI --> Redis
    FastAPI -->|Medya İşi Kuyruğa Ekle| Redis

    Redis -->|İşleri Tüket| ARQ
    ARQ --> FFmpeg
    ARQ --> Pillow
    ARQ --> Cron
    FFmpeg --> Disk
    Pillow --> Disk
    Cron -->|Süresi Dolanları Sil| Disk
    Cron -->|Veritabanından Düş| PostgreSQL
    ARQ -->|Takipçilere Dağıt| FeedEngine
    FeedEngine -->|ZADD feed:user_id| Redis
    HlsPlayer -->|HLS fMP4 Çek| Disk
```

---

## 💻 Teknoloji Yığını

| Katman | Kütüphaneler & Araçlar |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS, TanStack Query v5, Zustand v5, HLS.js, Lucide React, React Virtuoso |
| **Backend** | Python 3.12+, FastAPI, Uvicorn, SQLAlchemy 2.0 (Async), Pydantic v2, Alembic, PyJWT, Bcrypt, Aiofiles, Structlog |
| **Veritabanı & Önbellek** | PostgreSQL 18 (`pg_trgm` fuzzy text search), Redis 8 (Sorted Sets, String Counters, In-Memory Streams) |
| **Medya İşleme** | FFmpeg (Windows MediaFoundation `h264_mf` / `libx264`), Pillow (PIL) |
| **Görev Kuyruğu** | ARQ (AsyncIO Redis Queue) + Arka Plan Cron |
| **DevOps & Sunucu** | Caddyfile (Otomatik SSL / HTTP3), Nginx, Batch & Shell başlatıcı betikler |
| **Yük Testi** | Locust 2.32+ |

---

## 🚀 Kurulum ve Çalıştırma

### Gereksinimler
- **Node.js** (v20 veya üzeri) & **npm**
- **Python** (3.12 veya üzeri)
- **PostgreSQL 18**
- **Redis 8**
- **FFmpeg & FFprobe** (Sistem PATH'ine ekli olmalı)

### 1. Depoyu Klonlayın
```bash
git clone https://github.com/MuhammetNurmuhammedow/clone-instagram.git
cd clone-instagram
```

### 2. Backend Kurulumu
```bash
cd backend

# Sanal ortam oluşturun ve aktif edin
python -m venv .venv
# Windows:
.venv\Scripts\activate
# Linux/macOS:
source .venv/bin/activate

# Bağımlılıkları yükleyin
pip install -r requirements.txt

# Çevre değişkenlerini yapılandırın
cp .env.example .env
# .env dosyasındaki veritabanı parolanızı ve gizli anahtarınızı düzenleyin

# Veritabanı tablolarını güncelleyin
alembic upgrade head
```

### 3. Frontend Kurulumu
```bash
cd ../frontend

# Bağımlılıkları yükleyin
npm install

# .env.local yapılandırması
echo "NEXT_PUBLIC_API_URL=http://localhost:8000" > .env.local
```

### 4. Tek Tıkla Başlatma (Windows)
Tüm servisleri (PostgreSQL, Redis, FastAPI, ARQ Worker, Next.js) tek bir komutla ayağa kaldırın:
```cmd
run_local.bat
```

> **Linux / macOS kullanıcıları için:**
> ```bash
> chmod +x run_local.sh
> ./run_local.sh
> ```

---

## 🌐 Varsayılan Portlar ve Erişim

| Servis | Adres | Açıklama |
|---|---|---|
| **Frontend Web** | [http://localhost:3000](http://localhost:3000) | Kullanıcı Arayüzü |
| **Backend API** | [http://localhost:8000](http://localhost:8000) | REST API Sunucusu |
| **API Dokümantasyonu** | [http://localhost:8000/docs](http://localhost:8000/docs) | Swagger UI Dokümanı |
| **PostgreSQL** | `localhost:5432` | Ana İlişkisel Veritabanı |
| **Redis** | `localhost:6379` | Önbellek ve ARQ Kuyruğu |

---

## 🧪 Yük ve Performans Testi (Load Testing)

Sistem `locust` entegrasyonu ile yüzlerce eşzamanlı kullanıcı altında test edilebilir:

```bash
cd locust
locust -f locustfile.py --host=http://localhost:8000
```
Tarayıcınızdan `http://localhost:8089` adresini açarak simüle edilecek kullanıcı sayısını ve istek oranını belirleyebilirsiniz.

---

## 🌍 Canlı Dağıtım (Production)

Proje kök dizininde canlı ortama geçiş için hazır yapılandırma şablonları bulunur:

1. **`deploy/Caddyfile`:** Let's Encrypt ile tek satırda otomatik SSL sertifikası üretir, frontend ve backend'i tek domain altında toplar, `/media/` dosyalarını Python'a uğratmadan yüksek hızda 1 yıllık `Cache-Control: immutable` başlığıyla sunar.
2. **`deploy/nginx.conf`:** Alternatif kurumsal Nginx ters vekil konfigürasyonu.
3. **`.env.production.example`:** Canlı ortam için optimize edilmiş veritabanı bağlantı havuzu ve gizli anahtar ayarları.

---

## 📁 Proje Dizin Yapısı

```text
clone-instagram/
├── backend/
│   ├── alembic/              # Veritabanı şema versiyonları (5 migration)
│   ├── app/
│   │   ├── api/v1/endpoints/ # Auth, Posts, Likes, Comments, DM, Stories vb.
│   │   ├── core/             # Güvenlik (PyJWT, Bcrypt), ayarlar ve loglama
│   │   ├── db/               # SQLAlchemy async engine & Redis bağlantısı
│   │   ├── models/           # ORM modelleri
│   │   ├── schemas/          # Pydantic v2 veri şemaları
│   │   ├── services/         # Redis fan-out, counter ve bildirim servisleri
│   │   └── worker/           # ARQ HLS FFmpeg & Pillow medya worker'ı
│   └── requirements.txt      # Backend bağımlılıkları
├── frontend/
│   ├── src/
│   │   ├── app/              # Next.js 15 App Router sayfaları
│   │   ├── components/       # Feed, Story, VideoPlayer, Direct DM bileşenleri
│   │   ├── hooks/            # Özel React kancaları
│   │   ├── lib/              # Dinamik host algılayıcılı Axios API istemcisi
│   │   ├── store/            # Zustand global oturum yönetimi
│   │   └── types/            # TypeScript tip tanımları
│   └── package.json          # Frontend bağımlılıkları
├── deploy/                   # Caddyfile ve Nginx prod yapılandırmaları
├── locust/                   # Performans ve yük testi senaryoları
├── media/                    # HLS segmentleri, WebP fotoğraflar ve hikayeler
├── scripts/                  # Servis başlatma batch betikleri
├── run_local.bat             # Tek tıkla tüm sistemi başlatan orkestratör
└── README.md                 # Proje dokümantasyonu
```

---

## 👤 Geliştirici & Yazar

**Muhammet Nurmuhammedov**  
- **GitHub:** [@MuhammetNurmuhammedow](https://github.com/MuhammetNurmuhammedow)  
- **E-posta:** nurmuhammedowmuhammet06@gmail.com  

---

<div align="center">
  <sub>Lisans: MIT. Eğitim ve araştırma amaçlı geliştirilmiştir.</sub>
</div>

