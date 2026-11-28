<div align="center">

# 📸 Instagram Clone — Full-Stack Social Media Platform

[![Next.js](https://img.shields.io/badge/Next.js-15-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-336791?style=for-the-badge&logo=postgresql)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-8-DC382D?style=for-the-badge&logo=redis)](https://redis.io/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker)](https://www.docker.com/)
[![GitHub Actions](https://img.shields.io/badge/CI%2FCD-GitHub_Actions-2088FF?style=for-the-badge&logo=github-actions)](https://github.com/features/actions)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-fMP4_HLS-007808?style=for-the-badge&logo=ffmpeg)](https://ffmpeg.org/)

<p align="center">
  <b>Modern, asenkron, Docker destekli uçtan uca Instagram platformu.</b><br>
  fMP4 Adaptive HLS video akışı, Redis Fan-Out besleme mimarisi, yanıtlanabilir ve beğenilebilir yorumlar,
  kota kontrollü DM sistemi, Premium üyelik analitiği, Admin moderasyon paneli ve GitHub Actions CI/CD hattı.
</p>

[Özellikler](#-öne-çıkan-özellikler) • [Mimari](#-sistem-mimarisi) • [Teknoloji Yığını](#-teknoloji-yığını) • [Docker ile Kurulum](#-docker-compose-ile-hızlı-kurulum) • [Yerel Kurulum](#-yerel-geliştirme-docker-olmadan) • [Test & CI/CD](#-test-yük-testi-ve-cicd)

</div>

---

## 🌟 Öne Çıkan Özellikler

### 🎥 Endüstri Standardı Medya & Video Akışı (fMP4 HLS)
- **Uyarlanabilir Bitrate (ABR):** 360p, 720p ve 1080p çoklu çözünürlük varyantları; ses kanalı olmayan (audio-less) videolar için otomatik uyum.
- **Parçalı MP4 (fMP4 HLS v7):** 2 saniyelik sabit GOP, `init.mp4` + `.m4s` segmentleri ve akıllı mobil oynatıcı (`hls.js` + iOS Safari yerel desteği).
- **Donanım Hızlandırma & Fallback:** Windows MediaFoundation (`h264_mf`) ve CPU (`libx264`) desteği.
- **Görsel İşleme ve Gizlilik:** Pillow ile `small` / `medium` / `large` WebP üretimi, EXIF yön düzeltmesi, GPS/EXIF meta veri temizliği ve MIME + magic bytes doğrulaması.

### ⚡ Yüksek Hızlı Akış (Feed) ve Etkileşim
- **Fan-Out on Write:** Gönderiler yayınlandığı anda takipçilerin Redis Sorted Set (`feed:{user_id}`) akışlarına dağıtılır; silinen gönderiler anında akıştan temizlenir.
- **Atomik Redis İşlemleri:** Beğeni toggle işlemleri yarış durumunu (race condition) önlemek için atomik Lua script ile yürütülür; N+1 sorgusuz toplu yükleme yapılır.
- **Sanal Liste (Virtual Scrolling):** `react-virtuoso` ile uzun akışlarda akıcı kaydırma deneyimi.
- **Gelişmiş Yorum Sistemi (`CommentSection`):** Yorumlara yanıt verme (düzleştirilmiş thread yapısı), yorum beğenme/beğeniyi geri alma ve silme işlemlerinde kaskad `comment_count` senkronizasyonu.

### 💬 Doğrudan Mesajlaşma (Direct Messages)
- **Akıllı Spam Koruması:** Karşılıklı takipleşmeyen kullanıcılar için **3 mesaj kotası** (Premium kullanıcılar için bu limit kalkar).
- **Otomatik Kota Kaldırma:** Alıcı yanıt verdiğinde veya kullanıcılar karşılıklı takipleştiğinde sohbet sınırsız hale gelir.
- **Yanıtlama, Engelleme ve Okundu Bilgisi:** Mesaj alıntılama (`reply_to_id`), çift yönlü engelleme (block/unblock) ve gerçek zamanlı okunmamış mesaj sayacı.

### ⏳ Hikayeler (Stories) ve ARQ Worker
- **Dikey Mobil Format:** 9:16 (720×1280) fotoğraf ve video hikayeler.
- **Standart ve Premium Limitleri:** Standart hesaplarda 24 saat aktiflik; Premium hesaplarda **48 saate kadar** aktiflik ve **100 MB** hikaye yükleme limiti.
- **Otomatik Temizlik & Çökme Koruması:** ARQ Cron Worker her saat başı süresi dolan hikayeleri veritabanından ve diskten temizler; worker başlangıcında yarıda kalan medya işleri otomatik kurtarılır (`worker_startup`).

### 👑 Premium Üyelik (`/premium`)
- **Plan Yönetimi:** Aylık (`monthly`) ve yıllık (`yearly`) abonelik aktivasyonu, süre uzatma ve iptal (`/api/v1/premium/*`).
- **Ayrıcalıklar:** Profil, gönderi ve yorumlarda altın **Premium Rozeti** (`PremiumBadge`), karşılıklı takip olmadan sınırsız DM, 48 saat / 100 MB hikaye desteği.
- **İçerik Üretici İstatistikleri (`/api/v1/premium/stats`):** Toplam gönderi, alınan beğeni/yorum/kaydetme sayıları, takipçi metrikleri ve en çok etkileşim alan ilk 5 gönderi.

### 🛡️ Admin Paneli (`/admin`)
- **RBAC Koruması & İlk Kullanıcı Bootstrap:** `is_admin` yetki kontrolü (kendi hesabını devre dışı bırakma, silme veya admin yetkisini kaldırma engeli korumalı); migration `006` ilk kayıtlı kullanıcıyı otomatik admin yapar.
- **Platform KPI Özeti (`/api/v1/admin/stats`):** Toplam/aktif/yasaklı/premium/admin kullanıcı sayıları, gönderi durumları (`ready`, `processing`, `failed`), son 24 saatteki yeni kullanıcı ve gönderiler.
- **Tam Moderasyon:** Kullanıcı arama ve filtreleme (`all`, `premium`, `banned`, `admin`), banlama/açma, admin/premium yetkisi verme, gönderi ve yorum silme (disk dosyaları + Redis cache temizliği dahil).

### 🔐 Güvenlik Mimarisi
- **Modern Kriptografi:** `passlib` yerine doğrudan C-binding `bcrypt` (12-round salt).
- **JWT & Token Rotasyonu:** `PyJWT` ve Redis üzerinde `jti` tabanlı tek kullanımlık refresh token rotasyonu (replay attack koruması).
- **Rate Limiting & Dinamik CORS:** Redis token bucket hız sınırlaması ve localhost, yerel Wi-Fi ağı ve canlı domain uyumlu CORS ayarları.

---

## 🏛 Sistem Mimarisi

```mermaid
flowchart TD
    subgraph Clients [İstemciler]
        Web[Masaüstü Web]
        Mobile[Mobil Tarayıcı / LAN]
    end

    subgraph ProxyLayer [Ters Vekil - Opsiyonel]
        Proxy[Nginx / Caddy :80 / :443]
    end

    subgraph FrontendApp [Next.js 15 + React 19]
        NextServer[Next.js Standalone :3000]
        HlsPlayer[HLS.js Adaptif Oynatıcı]
        UI[Feed, Story, DM, Premium & Admin UI]
    end

    subgraph BackendApp [FastAPI Core :8000]
        FastAPI[FastAPI Async REST API]
        Security[PyJWT & Bcrypt + RBAC]
        FeedEngine[Redis Fan-Out & Lua Counters]
    end

    subgraph WorkerLayer [ARQ Arka Plan İşleyicisi]
        ARQ[ARQ Worker]
        FFmpeg[FFmpeg H.264 fMP4 HLS]
        Pillow[Pillow WebP & EXIF Temizleyici]
        Cron[Saatlik Hikaye Temizlik Cronu]
    end

    subgraph StorageLayer [Veri ve Medya Deposu]
        PostgreSQL[(PostgreSQL 18)]
        Redis[(Redis 8 Önbellek & Kuyruk)]
        Disk[(./media Disk Deposu)]
    end

    Clients --> Proxy
    Proxy -->|/ -> :3000| NextServer
    Proxy -->|/api/* -> :8000| FastAPI
    Proxy -->|/media/* -> Disk| Disk

    Clients -.->|Doğrudan Geliştirme / Docker| NextServer
    NextServer -->|/api/* & /media/* Rewrite| FastAPI

    FastAPI --> Security
    FastAPI --> PostgreSQL
    FastAPI --> Redis
    FastAPI -->|Medya İşi Ekle| Redis

    Redis -->|İşleri Tüket| ARQ
    ARQ --> FFmpeg
    ARQ --> Pillow
    ARQ --> Cron
    FFmpeg --> Disk
    Pillow --> Disk
    Cron -->|Süresi Dolanları Sil| Disk
    Cron -->|Kayıtları Düş| PostgreSQL
    ARQ -->|Takipçilere Dağıt| FeedEngine
    FeedEngine -->|ZADD feed:user_id| Redis
    HlsPlayer -->|fMP4 HLS Akışı| Disk
```

---

## 💻 Teknoloji Yığını

| Katman | Teknolojiler |
|---|---|
| **Frontend** | Next.js 15 (App Router, `standalone`), React 19, TypeScript 5, Tailwind CSS 3, TanStack Query v5, Zustand v5, Axios, HLS.js, React Virtuoso, Lucide React |
| **Backend** | Python 3.12+, FastAPI, Uvicorn, SQLAlchemy 2.0 (Async + `asyncpg`), Alembic (6 migration), Pydantic v2, PyJWT, Bcrypt, Aiofiles, Structlog |
| **Veritabanı & Önbellek** | PostgreSQL 18 (`pg_trgm` trigram arama), Redis 8 (Sorted Sets, Lua atomik sayaçlar, Rate Limiting, ARQ kuyruğu) |
| **Medya & Worker** | ARQ (`AsyncIO Redis Queue`), FFmpeg / FFprobe (`h264_mf` / `libx264`), Pillow (WebP & EXIF) |
| **DevOps & CI/CD** | Docker & Docker Compose, Nginx (`deploy/nginx.docker.conf`, `deploy/nginx.conf`), Caddy (`deploy/Caddyfile`), GitHub Actions (CI + GHCR CD) |
| **Test** | `pytest` + `pytest-asyncio` + `httpx` (`ASGITransport`), Locust `2.32+` |

---

## 🐳 Docker Compose ile Hızlı Kurulum

### Gereksinimler
- **Docker** ve **Docker Compose** (v2+)

### 1. Ortam Değişkenlerini Hazırlayın (Opsiyonel)
Varsayılan ayarlar doğrudan yerel çalışma için hazırdır. Özel ayar yapmak isterseniz şablonu kopyalayın:

```bash
cp .env.docker.example .env
# .env içindeki SECRET_KEY ve POSTGRES_PASSWORD değerlerini güncelleyebilirsiniz
```

### 2. Tüm Servisleri Derleyip Başlatın

```bash
docker compose up -d --build
```

> **Not:** `backend` konteyneri başlarken [entrypoint.sh](backend/entrypoint.sh) üzerinden `alembic upgrade head` komutunu otomatik çalıştırır ve `/media` alt klasörlerini oluşturur.

### 3. (Opsiyonel) Nginx Reverse Proxy ile Port 80'den Yayınlayın
`/api/*`, `/media/*` (uzun süreli immutable cache başlıklarıyla) ve Next.js arayüzünü tek portta (`http://localhost`) birleştirmek için:

```bash
docker compose --profile proxy up -d --build
```

### Sık Kullanılan Docker Komutları

```bash
# Konteyner durumlarını ve healthcheck sonuçlarını kontrol et
docker compose ps

# Canlı logları izle
docker compose logs -f backend worker frontend

# Bir kullanıcıya admin yetkisi ver veya geri al
docker compose exec backend python scripts/set_admin.py <kullanici_adi>
docker compose exec backend python scripts/set_admin.py <kullanici_adi> --revoke

# Redis önbelleğini ve feed'leri PostgreSQL'den yeniden doldur
docker compose exec backend python scripts/warm_cache.py

# Servisleri durdur (veritabanı ve Redis verileri korunur)
docker compose down

# Tüm verileri (PostgreSQL + Redis volume'ları dahil) sıfırla
docker compose down -v
```

---

## 🛠️ Yerel Geliştirme (Docker Olmadan)

### Gereksinimler
- **Node.js 20+** & **npm**
- **Python 3.12+**
- **PostgreSQL 18**
- **Redis 8**
- **FFmpeg & FFprobe** (sistem `PATH` üzerinde)

### 1. Backend Kurulumu
```bash
cd backend
python -m venv .venv

# Windows:
.venv\Scripts\activate
# Linux / macOS:
source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env
alembic upgrade head
```

### 2. Frontend Kurulumu
```bash
cd frontend
npm install
echo "NEXT_PUBLIC_API_URL=http://localhost:8000" > .env.local
```

### 3. Tek Komutla Başlatma
- **Windows:**
  ```cmd
  run_local.bat
  ```
- **Linux / macOS:**
  ```bash
  chmod +x run_local.sh
  ./run_local.sh
  ```

---

## 🌐 Portlar ve Uygulama Sayfaları

### Varsayılan Servis Portları

| Servis | Adres | Açıklama |
|---|---|---|
| **Frontend Web** | `http://localhost:3000` | Next.js kullanıcı arayüzü |
| **Backend API** | `http://localhost:8000` | FastAPI REST API (`GET /health`) |
| **API Dokümantasyonu** | `http://localhost:8000/docs` | Swagger UI (`DEBUG=true` iken aktif) |
| **Nginx Proxy (`--profile proxy`)** | `http://localhost` | Tek port üzerinden Frontend + API + Medya |
| **PostgreSQL** | `localhost:5432` | Ana ilişkisel veritabanı |
| **Redis** | `localhost:6379` | Önbellek, sayaçlar ve ARQ kuyruğu |

### Frontend Rotaları

| Rota | Açıklama |
|---|---|
| `/` | Ana akış (Feed) ve Hikaye şeridi |
| `/explore` | Keşfet sayfası |
| `/search` | Kullanıcı ve gönderi arama |
| `/direct` (ve `/messages`) | Doğrudan mesajlaşma (DM) |
| `/friends` | Arkadaşlar ve takip önerileri |
| `/profile` & `/profile/[username]` | Profil, gönderiler, kaydedilenler |
| `/p/[id]` | Tekil gönderi ve yorum detay sayfası |
| `/premium` | Premium üyelik ve içerik üretici istatistikleri |
| `/admin` | Admin KPI ve moderasyon paneli |

---

## 🧪 Test, Yük Testi ve CI/CD

### Backend Entegrasyon Testleri (`pytest`)
Test paketi ([test_api.py](backend/tests/test_api.py)) gerçek PostgreSQL ve Redis üzerinde Auth/Token rotasyonu, profil/avatar doğrulama, beğeni/yorum/yanıt kaskad silme, Premium akışı ve Admin RBAC kurallarını test eder:

```bash
cd backend
pytest -v
```

### Yük ve Performans Testi (`Locust`)
```bash
cd locust
locust -f locustfile.py --host=http://localhost:8000
```
Tarayıcıdan `http://localhost:8089` adresini açarak eşzamanlı kullanıcı senaryolarını çalıştırabilirsiniz.

### GitHub Actions CI/CD
- **CI (`.github/workflows/ci.yml`):** `main` / `master` push ve pull request'lerde sırasıyla:
  1. `backend-test`: PostgreSQL 18 + Redis 8 servisleri ile `alembic upgrade head` ve `pytest -v`.
  2. `frontend-check`: `npx tsc --noEmit` ve `npm run build`.
  3. `docker-build`: `docker compose config --quiet` doğrulaması ile backend ve frontend Docker imajlarının build testi.
- **CD (`.github/workflows/cd.yml`):** `v*` etiketleri (`git tag v1.0.0`) veya manuel tetiklemede (`workflow_dispatch`) backend ve frontend imajlarını `ghcr.io/<owner>/instaclone-backend` ve `ghcr.io/<owner>/instaclone-frontend` olarak yayınlar.

---

## 🌍 Canlı Dağıtım (Production)

Canlı sunucu kurulumu için hazır yapılandırmalar:
- [docker-compose.yml](docker-compose.yml) & [.env.docker.example](.env.docker.example): Container tabanlı dağıtım.
- [deploy/nginx.docker.conf](deploy/nginx.docker.conf): Docker `--profile proxy` Nginx yapılandırması (500M upload limiti, 180s proxy timeout, immutable medya önbelleği).
- [deploy/Caddyfile](deploy/Caddyfile): Otomatik Let's Encrypt HTTPS/HTTP3 ters vekil şablonu.
- [deploy/nginx.conf](deploy/nginx.conf) & [.env.production.example](.env.production.example): Sunucu üzerinde doğrudan kurulum şablonları.

---

## 📁 Proje Dizin Yapısı

```text
clone-instagram/
├── .github/workflows/
│   ├── ci.yml                     # Pytest + TypeScript/Next build + Docker build CI
│   └── cd.yml                     # GHCR imaj yayınlama CD hattı
├── backend/
│   ├── alembic/
│   │   ├── env.py
│   │   └── versions/              # 001_initial .. 006_admin_premium_comments
│   ├── app/
│   │   ├── api/v1/
│   │   │   ├── deps.py            # Auth, CurrentUser, AdminUser & Premium yardımcıları
│   │   │   ├── router.py          # Tüm API v1 yönlendiricileri
│   │   │   └── endpoints/         # auth, users, posts, likes, comments, follows,
│   │   │                          # search, notifications, stories, messages, premium, admin
│   │   ├── core/                  # Ayarlar, PyJWT/Bcrypt güvenlik, structlog
│   │   ├── db/                    # Async SQLAlchemy engine & Redis istemcisi
│   │   ├── models/                # ORM modelleri
│   │   ├── schemas/               # Pydantic v2 şemaları
│   │   ├── services/              # Redis Lua/Fan-out ve bildirim servisleri
│   │   └── worker/                # ARQ FFmpeg fMP4 HLS & Pillow WebP worker + Cron
│   ├── scripts/
│   │   ├── set_admin.py           # Admin rolü verme / geri alma CLI aracı
│   │   └── warm_cache.py          # Redis sayaç ve feed önbelleği ısıtma aracı
│   ├── tests/
│   │   └── test_api.py            # Uçtan uca asenkron API entegrasyon testleri
│   ├── Dockerfile
│   ├── entrypoint.sh
│   ├── pytest.ini
│   └── requirements.txt
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── app/                   # Next.js 15 App Router (feed, explore, search,
│   │   │                          # direct, friends, profile, p/[id], premium, admin)
│   │   ├── components/            # PostCard, CommentSection, Story, VideoPlayer,
│   │   │                          # Navbar, PremiumBadge vb.
│   │   ├── lib/                   # Dinamik host algılayıcılı Axios istemcisi
│   │   ├── store/                 # Zustand auth store
│   │   └── types/                 # TypeScript tip tanımları
│   ├── Dockerfile
│   ├── next.config.mjs            # Standalone build + /api & /media rewrite kuralları
│   └── package.json
├── deploy/                        # Nginx (Docker & bare-metal) ve Caddyfile şablonları
├── locust/                        # Yük testi senaryoları
├── media/                         # Kalıcı medya deposu (hls, photos, stories, uploads)
├── scripts/                       # Yerel Windows başlatma yardımcı betikleri
├── docker-compose.yml             # Postgres 18, Redis 8, Backend, Worker, Frontend, Nginx
├── .env.docker.example
├── .env.production.example
├── run_local.bat
└── run_local.sh
```

---

## 👤 Geliştirici & Lisans

**Muhammet Nurmuhammedov**
- **GitHub:** [@MuhammetNurmuhammedow](https://github.com/MuhammetNurmuhammedow)
- **E-posta:** nurmuhammedowmuhammet06@gmail.com

<sub>Lisans: MIT — Eğitim ve araştırma amaçlı geliştirilmiştir.</sub>
