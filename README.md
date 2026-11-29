<div align="center">

# 📸 Instagram Clone — Full-Stack Social Media Platform

[![Next.js](https://img.shields.io/badge/Next.js-15-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react)](https://react.dev/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com/)
[![WebSocket](https://img.shields.io/badge/WebSocket-Redis_Pub%2FSub-4F46E5?style=for-the-badge&logo=socketdotio)](https://fastapi.tiangolo.com/advanced/websockets/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-336791?style=for-the-badge&logo=postgresql)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-8-DC382D?style=for-the-badge&logo=redis)](https://redis.io/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker)](https://www.docker.com/)
[![GitHub Actions](https://img.shields.io/badge/CI%2FCD-GitHub_Actions-2088FF?style=for-the-badge&logo=github-actions)](https://github.com/features/actions)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-fMP4_HLS-007808?style=for-the-badge&logo=ffmpeg)](https://ffmpeg.org/)

<p align="center">
  <b>Modern, gerçek zamanlı, asenkron ve Docker destekli uçtan uca Instagram platformu.</b><br>
  FastAPI WebSocket + Redis Pub/Sub canlı mesajlaşma, küresel ses senkronizasyonlu fMP4 Adaptive HLS video akışı,
  Redis Fan-Out besleme mimarisi, yanıtlanabilir ve beğenilebilir yorumlar, USD talep &amp; onaylı Premium üyelik,
  Admin moderasyon paneli ve GitHub Actions CI/CD hattı.
</p>

[Özellikler](#-öne-çıkan-özellikler) • [Mimari](#-sistem-mimarisi) • [Teknoloji Yığını](#-teknoloji-yığını) • [Docker ile Kurulum](#-docker-compose-ile-hızlı-kurulum) • [Yerel Kurulum](#-yerel-geliştirme-docker-olmadan) • [Test & CI/CD](#-test-yük-testi-ve-cicd)

</div>

---

## 🌟 Öne Çıkan Özellikler

### 💬 Gerçek Zamanlı Mesajlaşma (WebSocket + Redis Pub/Sub)
- **Çift Yönlü Anlık İletişim (`/api/v1/ws`):** HTTP polling yerine JWT doğrulamalı kalıcı WebSocket bağlantısı (`ws_manager.py`, `realtime.tsx`) ve çoklu worker desteği için Redis Pub/Sub (`ws:events`) fan-out mimarisi.
- **Canlı Durumlar:** Anlık mesaj iletimi (`message:new`), anlık okundu bilgisi (`message:read` / çift tik `CheckCheck`), canlı yazıyor göstergesi (`typing:start` / `typing:stop`), çevrimiçi kullanıcı durumu (`presence`) ve gerçek zamanlı engel güncellemeleri (`block:updated`).
- **Standart Sabit Arayüz:** Sohbet geçişlerinde ve uzun mesajlarda büyüyüp küçülmeyen sabit viewport çerçevesi, standartlaştırılmış mesaj balonu sınırları ve N+1 sorgusuz toplu sohbet listesi (`list_conversations`).
- **Akıllı Spam & Güvenlik Koruması:** Karşılıklı takipleşmeyen kullanıcılar için **3 mesaj kotası** (alıcı yanıt verdiğinde, karşılıklı takip sağlandığında veya Premium hesaplarda otomatik sınırsız olur), mesaj alıntılama (`reply_to_id`) ve çift yönlü engelleme (block/unblock).

### 🎥 Endüstri Standardı Medya & Senkronize Video Akışı (fMP4 HLS)
- **Küresel Ses Senkronizasyonu (`mediaStore.ts`):** Akış (`VideoPlayer`), gönderi detayı ve hikayelerdeki (`StoryViewer`) herhangi bir videoda sesi açtığınızda veya kapattığınızda tüm oynatıcılar anında aynı ses durumuna geçer.
- **Uyarlanabilir Bitrate (ABR):** 360p, 720p ve 1080p çoklu çözünürlük varyantları; ses kanalı olmayan (audio-less) videolar için otomatik uyum.
- **Parçalı MP4 (fMP4 HLS v7):** 2 saniyelik sabit GOP, `init.mp4` + `.m4s` segmentleri ve akıllı oynatıcı (`hls.js` + iOS Safari yerel desteği).
- **Donanım Hızlandırma & Görsel İşleme:** Windows MediaFoundation (`h264_mf`) ve CPU (`libx264`) desteği; Pillow ile `small` / `medium` / `large` WebP üretimi, EXIF yön düzeltmesi, GPS/EXIF temizliği ve magic-bytes MIME doğrulaması.

### ⚡ Yüksek Hızlı Akış (Feed), Bildirimler ve Akıcı UX
- **Fan-Out on Write:** Gönderiler yayınlandığı anda takipçilerin Redis Sorted Set (`feed:{user_id}`) akışlarına dağıtılır; silinen gönderiler anında akıştan temizlenir.
- **Atomik Redis İşlemleri:** Beğeni toggle işlemleri yarış durumunu (race condition) önlemek için atomik Lua script ile yürütülür; N+1 sorgusuz toplu yükleme yapılır.
- **Sanal Liste & Çoklu Medya:** `react-virtuoso` ile akıcı kaydırma, gönderi detay sayfasında (`/p/[id]`) kaydetme (Bookmark) ve çoklu medya carousel desteği, `/friends` üzerinde doğrudan takip/mesaj aksiyonları.
- **Gerçek Zamanlı Bildirimler:** Beğeni, yorum, yorum yanıtı, yorum beğenisi, takip ve Premium kararları WebSocket (`notification:new`) ile bildirim rozetini anlık günceller (DM mesajları bildirim çanını kirletmez).
- **Çerçeve Dışı Tıklama & `Escape` Desteği:** Hikaye görüntüleyicide (`StoryViewer`) çerçeve dışına tıklayarak kapatma ve tüm modallarda (`ModalBackdrop` portalı) + açılır menülerde (`useClickOutside` / `useEscapeKey`) tutarlı kapatma deneyimi.
- **Gelişmiş Yorum Sistemi (`CommentSection`):** Yorumlara yanıt verme (düzleştirilmiş thread yapısı), yorum beğenme/beğeniyi geri alma ve silme işlemlerinde kaskad `comment_count` senkronizasyonu.

### ⏳ Hikayeler (Stories) ve ARQ Worker
- **Dikey Mobil Format:** 9:16 (720×1280) fotoğraf ve video hikayeler.
- **Standart ve Premium Limitleri:** Standart hesaplarda 24 saat aktiflik (maks. 50 MB); Premium hesaplarda **48 saate kadar** aktiflik ve **100 MB** hikaye yükleme limiti.
- **Otomatik Temizlik & Çökme Koruması:** ARQ Cron Worker her saat başı süresi dolan hikayeleri veritabanından ve diskten temizler; worker başlangıcında yarıda kalan medya işleri otomatik kurtarılır (`worker_startup`).

### 👑 Premium Üyelik (`/premium`) & 🛡️ Admin Paneli (`/admin`)
- **USD Plan Talebi & Yönetici Onayı:** Aylık (`$4.99 USD`, 30 gün) ve Yıllık (`$39.99 USD`, 365 gün) planlar için ödeme yöntemi (`card`, `bank_transfer`, `crypto`) seçerek talep oluşturma, talep geçmişi görüntüleme/iptal etme ve yönetici onayından sonra otomatik aktivasyon.
- **Premium Ayrıcalıkları:** Altın **PRO** rozeti (`PremiumBadge`), karşılıklı takip olmadan sınırsız DM, 48 saat / 100 MB hikaye ve `/api/v1/premium/stats` içerik üretici analitiği (beğeni, yorum, kaydedilme ve en popüler 5 gönderi).
- **RBAC Admin Paneli:** Platform KPI özeti, bekleyen Premium taleplerini not ile onaylama/reddetme, kullanıcı arama/filtreleme/banlama/yetkilendirme, gönderi & yorum moderasyonu (disk dosyaları + Redis cache temizliği dahil). Migration `006` ilk kayıtlı kullanıcıyı otomatik admin yapar.

### 🔐 Güvenlik Mimarisi
- **Modern Kriptografi:** Doğrudan C-binding `bcrypt` (12-round salt) ve `PyJWT`.
- **Token Rotasyonu:** Redis üzerinde `jti` tabanlı tek kullanımlık refresh token rotasyonu (replay attack koruması) ve WebSocket `4001` otomatik token yenilemesi.
- **Rate Limiting & Dinamik CORS:** Redis token bucket hız sınırlaması ve localhost, yerel Wi-Fi ağı ve canlı domain uyumlu CORS ayarları.

---

## 🏛 Sistem Mimarisi

```mermaid
flowchart TD
    subgraph Clients["İstemciler"]
        Web["Masaüstü Web"]
        Mobile["Mobil Tarayıcı / LAN"]
    end

    subgraph ProxyLayer["Ters Vekil - Opsiyonel"]
        Proxy["Nginx / Caddy :80 / :443"]
    end

    subgraph FrontendApp["Next.js 15 + React 19"]
        NextServer["Next.js Standalone :3000"]
        RealtimeWS["RealtimeProvider WebSocket"]
        MediaStore["Zustand Auth & Global MediaStore"]
        HlsPlayer["HLS.js Adaptif Oynatıcı"]
    end

    subgraph BackendApp["FastAPI Core :8000"]
        FastAPI["FastAPI REST + WebSocket /api/v1/ws"]
        WSManager["WS ConnectionManager"]
        Security["PyJWT & Bcrypt + RBAC"]
        FeedEngine["Redis Fan-Out & Lua Counters"]
    end

    subgraph WorkerLayer["ARQ Arka Plan İşleyicisi"]
        ARQ["ARQ Worker"]
        FFmpeg["FFmpeg H.264 fMP4 HLS"]
        Pillow["Pillow WebP & EXIF Temizleyici"]
        Cron["Saatlik Hikaye Temizlik Cronu"]
    end

    subgraph StorageLayer["Veri ve Medya Deposu"]
        PostgreSQL[("PostgreSQL 18")]
        Redis[("Redis 8 Cache, Queue & Pub/Sub")]
        Disk[("./media Disk Deposu")]
    end

    Clients --> Proxy
    Proxy -->|"/ -> :3000"| NextServer
    Proxy -->|"/api/v1/ws -> Upgrade"| FastAPI
    Proxy -->|"/api/* -> :8000"| FastAPI
    Proxy -->|"/media/* -> Disk"| Disk

    Clients -.->|"Doğrudan Geliştirme / Docker"| NextServer
    NextServer -->|"/api/* & /media/* Rewrite"| FastAPI
    RealtimeWS <-->|"WS /api/v1/ws"| FastAPI

    FastAPI --> WSManager
    FastAPI --> Security
    FastAPI --> PostgreSQL
    WSManager <-->|"Pub/Sub ws:events"| Redis
    FastAPI --> Redis
    FastAPI -->|"Medya İşi Ekle"| Redis

    Redis -->|"İşleri Tüket"| ARQ
    ARQ --> FFmpeg
    ARQ --> Pillow
    ARQ --> Cron
    FFmpeg --> Disk
    Pillow --> Disk
    Cron -->|"Süresi Dolanları Sil"| Disk
    Cron -->|"Kayıtları Düş"| PostgreSQL
    ARQ -->|"Takipçilere Dağıt"| FeedEngine
    FeedEngine -->|"ZADD feed:user_id"| Redis
    HlsPlayer -->|"fMP4 HLS Akışı"| Disk
    HlsPlayer --- MediaStore
```

---

## 💻 Teknoloji Yığını

| Katman | Teknolojiler |
|---|---|
| **Frontend** | Next.js 15 (App Router, `standalone`), React 19, TypeScript 5, Tailwind CSS 3, TanStack Query v5, Zustand v5 (`authStore`, `mediaStore`), Native WebSocket (`RealtimeProvider`), Axios, HLS.js, React Virtuoso, Lucide React |
| **Backend** | Python 3.12+, FastAPI, Uvicorn (`websockets`), SQLAlchemy 2.0 (Async + `asyncpg`), Alembic (7 migration: `001`–`007`), Pydantic v2, PyJWT, Bcrypt, Aiofiles, Structlog |
| **Veritabanı & Önbellek** | PostgreSQL 18 (`pg_trgm` trigram arama), Redis 8 (Sorted Sets, Pub/Sub `ws:events`, Lua atomik sayaçlar, Rate Limiting, ARQ kuyruğu) |
| **Medya & Worker** | ARQ (`AsyncIO Redis Queue`), FFmpeg / FFprobe (`h264_mf` / `libx264`), Pillow (WebP & EXIF) |
| **DevOps & CI/CD** | Docker & Docker Compose, Nginx (`deploy/nginx.docker.conf`, `deploy/nginx.conf` — `/api/v1/ws` WebSocket upgrade destekli), Caddy (`deploy/Caddyfile`), GitHub Actions (CI + GHCR CD) |
| **Test** | `pytest` + `pytest-asyncio` + `httpx` (`ASGITransport`) + `unittest.mock`, Locust `2.32+` |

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
`/api/v1/ws` (WebSocket upgrade), `/api/*`, `/media/*` (uzun süreli immutable cache başlıklarıyla) ve Next.js arayüzünü tek portta (`http://localhost`) birleştirmek için:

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
| **Backend WebSocket** | `ws://localhost:8000/api/v1/ws` | Canlı DM, okundu bilgisi, yazıyor, presence & bildirimler |
| **API Dokümantasyonu** | `http://localhost:8000/docs` | Swagger UI (`DEBUG=true` iken aktif) |
| **Nginx Proxy (`--profile proxy`)** | `http://localhost` | Tek port üzerinden Frontend + REST + WebSocket + Medya |
| **PostgreSQL** | `localhost:5432` | Ana ilişkisel veritabanı |
| **Redis** | `localhost:6379` | Önbellek, Pub/Sub, sayaçlar ve ARQ kuyruğu |

### Frontend Rotaları

| Rota | Açıklama |
|---|---|
| `/` | Ana akış (Feed) ve Hikaye şeridi |
| `/explore` | Keşfet sayfası |
| `/search` | Kullanıcı, etiket ve gönderi arama |
| `/direct` (ve `/messages`) | Gerçek zamanlı WebSocket Direkt Mesajlaşma (DM) |
| `/friends` | Arkadaşlar, takip önerileri ve hızlı takip/mesaj aksiyonları |
| `/profile` & `/profile/[username]` | Profil, gönderiler, kaydedilenler |
| `/p/[id]` | Tekil gönderi, çoklu medya carousel, kaydetme ve yorum detay sayfası |
| `/premium` | USD Premium talep formu, talep geçmişi ve içerik üretici istatistikleri |
| `/admin` | Admin KPI, Premium talep onayı ve moderasyon paneli |

---

## 🧪 Test, Yük Testi ve CI/CD

### Backend Testleri (`pytest`)
Test paketi toplam **9 test** içerir:
- [test_api.py](backend/tests/test_api.py): Gerçek PostgreSQL ve Redis üzerinde Auth/Token rotasyonu, profil/avatar doğrulama, beğeni/yorum/yanıt kaskad silme, Premium talep/onay/red yaşam döngüsü ve Admin RBAC kuralları.
- [test_ws.py](backend/tests/test_ws.py): `ConnectionManager` bağlantı, yerel & Redis Pub/Sub mesaj iletimi, ölü soket temizliği ve Pub/Sub görev iptali birim testleri.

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
- **CD (`.github/workflows/cd.yml`):** `v*` etiketleri (`git tag v1.0.1`) veya manuel tetiklemede (`workflow_dispatch`) repo sahibi adını otomatik küçük harfe çevirerek `ghcr.io/<owner>/instaclone-backend` ve `ghcr.io/<owner>/instaclone-frontend` imajlarını yayınlar.

---

## 🌍 Canlı Dağıtım (Production)

Canlı sunucu kurulumu için hazır yapılandırmalar:
- [docker-compose.yml](docker-compose.yml) & [.env.docker.example](.env.docker.example): Container tabanlı dağıtım.
- [deploy/nginx.docker.conf](deploy/nginx.docker.conf): Docker `--profile proxy` Nginx yapılandırması (`/api/v1/ws` WebSocket upgrade, 500M upload limiti, 180s API timeout, immutable medya önbelleği).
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
│   │   └── versions/              # 001_initial .. 007_premium_requests
│   ├── app/
│   │   ├── api/v1/
│   │   │   ├── deps.py            # Auth, CurrentUser, AdminUser & Premium yardımcıları
│   │   │   ├── router.py          # Tüm API v1 + WebSocket yönlendiricileri
│   │   │   └── endpoints/         # auth, users, posts, likes, comments, follows,
│   │   │                          # search, notifications, stories, messages,
│   │   │                          # premium, admin, ws
│   │   ├── core/                  # Ayarlar, PyJWT/Bcrypt güvenlik, structlog
│   │   ├── db/                    # Async SQLAlchemy engine & Redis istemcisi
│   │   ├── models/                # ORM modelleri
│   │   ├── schemas/               # Pydantic v2 şemaları
│   │   ├── services/              # ws_manager, message_service, redis_service, notification_service
│   │   └── worker/                # ARQ FFmpeg fMP4 HLS & Pillow WebP worker + Cron
│   ├── scripts/
│   │   ├── set_admin.py           # Admin rolü verme / geri alma CLI aracı
│   │   └── warm_cache.py          # Redis sayaç ve feed önbelleği ısıtma aracı
│   ├── tests/
│   │   ├── test_api.py            # Uçtan uca asenkron API entegrasyon testleri
│   │   └── test_ws.py             # WebSocket ConnectionManager birim testleri
│   ├── Dockerfile
│   ├── entrypoint.sh
│   ├── pytest.ini
│   └── requirements.txt
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── app/                   # Next.js 15 App Router (feed, explore, search,
│   │   │                          # direct, friends, profile, p/[id], premium, admin)
│   │   ├── components/            # PostCard, CommentSection, StoryTray, StoryViewer,
│   │   │                          # VideoPlayer, ModalBackdrop, Navbar, PremiumBadge vb.
│   │   ├── lib/                   # api, realtime (WebSocket), hooks, time
│   │   ├── store/                 # Zustand authStore & mediaStore (global mute sync)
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
