# Instagram Clone: Teknoloji Analizi, Güvenlik Durumu ve Sistem Mimarisi

Bu dokümanda projenin güncel teknoloji yığını, modernizasyon adımları (stagnant paketlerin yerine aktif standart paketlerin getirilmesi), yerel ağ (LAN/WiFi) ve canlı ortam (Production) dağıtım mimarisi ile uçtan uca sistem çalışma prensipleri yer almaktadır.

---

## 1. Uygulamanın Teknoloji Yığını (Güncel & Optimize Edilmiş)

Sistem; modern, yüksek performanslı ve asenkron I/O yeteneklerine sahip mikro-servis mantığıyla tasarlanmıştır.

### A. Ön Yüz (Frontend)
| Teknoloji | Versiyon | Görevi / Rolü |
|---|---|---|
| **Next.js** | `15.1.0` (App Router) | React tabanlı SSR ve SPA hibrit çatı. Dinamik rota ve sayfa yönetimi. |
| **React & React DOM** | `19.0.0` | Kullanıcı arayüzü bileşen motoru. |
| **TypeScript** | `5.x` | Statik tip güvenliği, sıfır runtime/derleme hatası standardı. |
| **Tailwind CSS** | `3.4.1` | Utility-first CSS tasarımı, Karanlık/Aydınlık mod desteği. |
| **TanStack Query (React Query)**| `5.60.5` | Sunucu durum yönetimi, önbellekleme (caching), optimistic UI ve arka plan veri senkronizasyonu. |
| **Zustand** | `5.0.1` | İstemci taraflı global durum yönetimi (Oturum, kullanıcı profili ve sayaçlar). |
| **Axios** | `1.7.7` | HTTP istemcisi (Dinamik host algılama, FormData multipart boundary ve 401 token yenileme interceptor'ı). |
| **HLS.js** | `1.5.17` | fMP4 tabanlı HTTP Canlı Akış (HLS) oynatıcısı (360p/720p/1080p uyarlanabilir video akışı). |
| **Lucide React** | `0.456.0` | Vektörel ikon kütüphanesi. |
| **React Virtuoso** | `4.12.0` | Binlerce gönderi ve kullanıcının DOM'u yormadan akması için sanal liste (virtual scrolling). |

---

### B. Arka Yüz (Backend)
| Teknoloji | Versiyon | Durum / Değişim | Görevi |
|---|---|---|---|
| **Python** | `3.14.0` | Güncel | Temel çalışma ortamı (yüksek performanslı 64-bit CPython derlemesi). |
| **FastAPI** | `>=0.115.0` | Aktif | Asenkron, OpenAPI/Swagger otomatik dökümantasyonlu REST API framework'ü. |
| **Uvicorn** | `>=0.32.0` | Aktif | ASGI asenkron web sunucusu. |
| **SQLAlchemy** | `>=2.0.36` | Aktif | Asenkron ORM katmanı (`asyncpg` sürücüsüyle non-blocking DB erişimi). |
| **Alembic** | `>=1.14.0` | Aktif | Veritabanı şema versiyonlama ve migration altyapısı. |
| **PyJWT (pyjwt[crypto])**| `>=2.9.0` | 🟢 **Yeni Geçildi** | `python-jose` yerine getirildi. RFC 7518 uyumlu, aktif ve modern JWT standardı. |
| **Bcrypt (Doğrudan)**| `>=4.2.0` | 🟢 **Yeni Geçildi** | 2020'den beri güncellenmeyen `passlib` aradan çıkarıldı; doğrudan C-binding ile güvenli parola tuzlama. |
| **Pydantic v2** | `>=2.10.0` | Aktif (Rust çekirdekli)| Tip doğrulama ve ayar yönetimi (`pydantic-settings`). |
| **ARQ Worker & Cron**| `>=0.26.0` | Genişletildi | Asenkron video/fotoğraf işleme + Her saat başı çalışan otomatik hikaye temizlik görevi. |
| **Pillow (PIL)** | `>=10.0.0` | Düzenli Çeyreklik | Fotoğraf WebP optimizasyonu, EXIF orientation düzeltme ve boyutlandırma. |
| **FFmpeg + MediaFoundation**| `Hardware` | Entegre | Windows MediaFoundation (`h264_mf`) donanım kodlayıcısı ile fMP4 HLS video sıkıştırma. |

---

### C. Altyapı ve Veri Depolama
| Bileşen | Versiyon | Rolü |
|---|---|---|
| **PostgreSQL** | `18.4` (x64) | İlişkisel ana veritabanı (Users, Posts, Media, Likes, Comments, Notifications, Stories). |
| **Redis** | `8.10.3` | Akış önbelleği (Feed Sorted Sets), oturum oran sınırlama (Rate Limiting) ve ARQ iş kuyruğu. |
| **Depolama** | NTFS / Ext4 | Yerel dosya sistemi üzerinde WebP ve parçalı HLS video segmentleri (`media/`). |

---

## 2. Paketlerin Yaşam Döngüsü ve Yapılan Modernizasyon

| Eski / Kaldırılan Paket | Sorun / Risk | Yeni / Getirilen Paket | Sağladığı Avantaj |
|---|---|---|---|
| `passlib[bcrypt]` (1.7.4) | 2020 yılından beri resmi güncelleme almıyordu; Bcrypt 4.x ile uyarılar veriyordu. | **Doğrudan `bcrypt` (4.2+)** | Sıfır ara katman, doğrudan C kütüphanesi, düzenli güvenlik yamaları, 12-round salt desteği. |
| `python-jose[cryptography]` (3.3.0) | Topluluk bakımı durma noktasına gelmişti; bağımlılık çakışmaları yaratıyordu. | **`PyJWT[crypto]` (2.9+)** | Python ekosisteminin altın standardı; RFC 7518 anahtar uzunluğu denetimi ve aktif geliştirme desteği. |
| Statik Hikaye Modeli | Süresi dolan hikayelerin diskte birikmesi riski vardı. | **ARQ Cron Worker** | Her saat başı 24 saati doldurmuş hikaye ve disk dosyalarını otomatik temizleyen cron eklendi. |

---

## 3. Güvenlik Durumu ve Çoklu Ortam (LAN / WiFi / Canlı) Hazırlığı

Sistemin sadece `localhost` üzerinde değil, yerel ağda (okul/ev Wi-Fi) veya genel sunucuda (VPS/Cloud) güvenle çalışabilmesi için uygulanan önlemler:

### A. Uygulanan Güvenlik Önlemleri ✅
1. **Dinamik ve Güvenli CORS Yönetimi:**
   - FastAPI `CORSMiddleware` katmanına regex tabanlı ve ortam kontrollü yapı (`allow_origin_regex`) entegre edildi.
   - Böylece okul Wi-Fi ağından bağlanan cihazlar (örn. `http://192.168.1.50:3000`) CORS hatasına takılmadan oturum çerezleri ve JWT başlıklarıyla çalışabilir.
2. **Akıllı İstemci API Yönlendirmesi (`api.ts`):**
   - Frontend, tarayıcının çalıştığı ana makinenin IP adresini (`window.location.hostname`) dinamik olarak algılar.
   - İster `localhost`, ister yerel Wi-Fi IP'si, isterse canlı alan adı (`your-domain.com`) olsun, backend API portunu (`:8000`) veya reverse proxy yolunu otomatik çözümler.
3. **MIME & Magic Bytes Kontrolü:** Dosya uzantısına güvenilmeyerek dosyanın ilk baytları kontrol edilir; sahte uzantılı zararlı yazılımlar engellenir.
4. **Rate Limiting:** Redis tabanlı token bucket ile kaba kuvvet saldırıları ve flood istekleri engellenir.
5. **EXIF Temizliği:** Kullanıcıların yüklediği fotoğraflardaki GPS konumu ve cihaz kimlik bilgileri silinerek gizlilik korunur.

---

## 4. Sistemin Nasıl Çalıştığı (Uçtan Uca Mimari Akış)

```mermaid
flowchart TD
    subgraph Cihazlar [Kullanıcı Cihazları]
        Mobile[Mobil Tarayıcı / Wi-Fi]
        PC[Masaüstü Tarayıcı / Localhost]
    end

    subgraph Ag [Ağ & Reverse Proxy Katmanı]
        Proxy[Caddy / Nginx :80 / :443]
    end

    subgraph Istemci [Next.js Frontend :3000]
        NextApp[Next.js 15 App]
        ApiLib[Dinamik API Yönlendirici api.ts]
        HlsPlayer[HLS.js Oynatıcı]
    end

    subgraph Sunucu [FastAPI Backend :8000]
        FastAPIApp[FastAPI REST API]
        Security[PyJWT & Bcrypt Güvenlik]
        FeedEngine[Feed Fan-Out Servisi]
    end

    subgraph ArkaPlan [Asenkron Worker]
        ARQ[ARQ Background Worker]
        Cron[Hourly Expired Story Cleanup]
        FFmpeg[FFmpeg HW H.264 Encoder]
        PIL[Pillow WebP Optimizer]
    end

    subgraph Veri [Veri & Dosya Depolama]
        Postgres[(PostgreSQL 18 DB)]
        Redis[(Redis 8 Önbellek & Kuyruk)]
        Storage[(Medya Deposu WebP & HLS)]
    end

    Mobile --> Proxy
    PC --> Proxy
    Proxy -->|/ -> 3000| NextApp
    Proxy -->|/api/* -> 8000| FastAPIApp
    Proxy -->|/media/* -> Disk| Storage

    NextApp --> ApiLib
    ApiLib -->|REST İstekleri + Bearer Token| FastAPIApp
    FastAPIApp --> Security
    FastAPIApp --> Postgres
    FastAPIApp -->|Hız Sınırı & Akış Sorguları| Redis
    FastAPIApp -->|Medya İşleme İşi Ekle| Redis

    Redis -->|İşleri Tüket| ARQ
    ARQ --> FFmpeg
    ARQ --> PIL
    ARQ --> Cron
    FFmpeg --> Storage
    PIL --> Storage
    Cron -->|Süresi Dolanları Sil| Storage
    Cron -->|Veritabanından Düş| Postgres
    ARQ -->|Gönderiyi Hazır Yap| Postgres
    ARQ -->|Takipçilere Dağıt| FeedEngine
    FeedEngine -->|ZADD feed:user_id| Redis
    HlsPlayer -->|HLS fMP4 Segmentlerini Çek| Storage
```

---

## 5. Canlıya Dağıtım (Production Deployment) Şablonları

Proje kök dizinine üretim ortamına hazır yapılandırma şablonları eklenmiştir:

1. **`deploy/Caddyfile`:**
   - Otomatik Let's Encrypt SSL sertifikası üretir ve yeniler.
   - Frontend (`:3000`) ve Backend'i (`:8000`) tek bir domain altında birleştirir.
   - Medya dosyalarını Python'a uğratmadan doğrudan diskten yüksek hızda önbellek başlıklarıyla sunar.
2. **`deploy/nginx.conf`:**
   - Alternatif Nginx ters vekil (reverse proxy) yapılandırması.
3. **`.env.production.example`:**
   - Canlı ortama geçerken ayarlanması gereken gizli anahtarlar, veritabanı bağlantı havuzu ve domain ayarları.

---

## 6. Özet Durum

| Kriter | Durum | Açıklama |
|---|---|---|
| **Kod Tabanı Derleme** | 🟢 0 Hata | Python (`compileall`) ve TypeScript (`npx tsc`) tam uyumlu. |
| **Bağımlılık Sağlığı** | 🟢 Modern | `passlib` ve `python-jose` çıkarıldı; `PyJWT` ve `bcrypt` ile güçlendirildi. |
| **Ağ Uyumluluğu** | 🟢 Tam Uyumlu | Localhost, Okul Wi-Fi / Yerel Ağ IP'leri ve Canlı domain desteği hazır. |
| **Disk Güvenliği** | 🟢 Otomatik | ARQ Cron ile süresi dolan hikayelerin otomatik disk temizliği sağlandı. |
