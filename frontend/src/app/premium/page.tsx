"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Crown,
  CheckCircle2,
  Sparkles,
  MessageSquare,
  Clock,
  BarChart3,
  Heart,
  MessageCircle,
  Bookmark,
  Users,
  Film,
  Image as ImageIcon,
  Loader2,
  XCircle,
  Send,
  CreditCard,
  Building2,
  Coins,
  Hourglass,
  FileText,
} from "lucide-react";
import api, { resolveMediaUrl } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import PremiumBadge from "@/components/ui/PremiumBadge";
import type { PremiumRequest, PremiumStats, PremiumStatus, User } from "@/types";

const PLANS = {
  monthly: {
    key: "monthly" as const,
    name: "Aylık Plan",
    duration: "30 Gün",
    priceLabel: "$4.99",
    unitLabel: "/ay",
    badge: null as string | null,
  },
  yearly: {
    key: "yearly" as const,
    name: "Yıllık Plan",
    duration: "365 Gün",
    priceLabel: "$39.99",
    unitLabel: "/yıl",
    badge: "EN POPÜLER • %33 AVANTAJ",
  },
};

const PAYMENT_METHODS = [
  { key: "card" as const, label: "Kredi / Banka Kartı", icon: CreditCard },
  { key: "bank_transfer" as const, label: "Havale / EFT", icon: Building2 },
  { key: "crypto" as const, label: "Kripto (USDT)", icon: Coins },
];

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  pending: {
    label: "Beklemede",
    cls: "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300",
  },
  approved: {
    label: "Onaylandı",
    cls: "bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300",
  },
  rejected: {
    label: "Reddedildi",
    cls: "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300",
  },
  canceled: {
    label: "İptal Edildi",
    cls: "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400",
  },
};

export default function PremiumPage() {
  const queryClient = useQueryClient();
  const { user: currentUser, isAuthenticated, setUser } = useAuthStore();

  const [selectedPlan, setSelectedPlan] = useState<"monthly" | "yearly">("yearly");
  const [paymentMethod, setPaymentMethod] = useState<"card" | "bank_transfer" | "crypto">("card");
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const { data: statusData, isLoading: loadingStatus } = useQuery<PremiumStatus>({
    queryKey: ["premium-status", currentUser?.id],
    queryFn: async () => {
      const { data } = await api.get("/premium/status");
      return data;
    },
    enabled: isAuthenticated,
  });

  const isPremium = statusData !== undefined ? statusData.is_premium : !!currentUser?.is_premium;
  const canViewStats = isPremium || !!currentUser?.is_admin;
  const pendingReq = statusData?.pending_request || null;

  useEffect(() => {
    if (statusData && currentUser && statusData.is_premium !== !!currentUser.is_premium) {
      setUser({ ...currentUser, is_premium: statusData.is_premium });
    }
  }, [statusData, currentUser, setUser]);

  const { data: requestsHistory = [] } = useQuery<PremiumRequest[]>({
    queryKey: ["premium-requests-me", currentUser?.id],
    queryFn: async () => {
      const { data } = await api.get("/premium/requests/me");
      return data;
    },
    enabled: isAuthenticated,
  });

  const { data: statsData, isLoading: loadingStats } = useQuery<PremiumStats>({
    queryKey: ["premium-stats", currentUser?.id],
    queryFn: async () => {
      const { data } = await api.get("/premium/stats");
      return data;
    },
    enabled: isAuthenticated && canViewStats,
  });

  const syncMe = async () => {
    try {
      const { data: me } = await api.get<User>("/users/me");
      setUser(me);
      queryClient.invalidateQueries({ queryKey: ["profile", me.username] });
    } catch {}
  };

  const invalidateAllPremiumViews = () => {
    queryClient.invalidateQueries({ queryKey: ["premium-status"] });
    queryClient.invalidateQueries({ queryKey: ["premium-requests-me"] });
    queryClient.invalidateQueries({ queryKey: ["premium-stats"] });
    queryClient.invalidateQueries({ queryKey: ["feed"] });
    queryClient.invalidateQueries({ queryKey: ["stories-feed"] });
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    queryClient.invalidateQueries({ queryKey: ["admin-stats"] });
    queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    queryClient.invalidateQueries({ queryKey: ["admin-premium-requests"] });
  };

  const requestMutation = useMutation({
    mutationFn: async () => {
      const { data } = await api.post<PremiumRequest>("/premium/requests", {
        plan: selectedPlan,
        payment_method: paymentMethod,
        note: note.trim() || null,
      });
      return data;
    },
    onSuccess: () => {
      setNote("");
      setFeedback({
        type: "success",
        text: "Premium talebiniz alındı ve yönetici onayına gönderildi.",
      });
      invalidateAllPremiumViews();
    },
    onError: (err: any) => {
      setFeedback({
        type: "error",
        text: err?.response?.data?.detail || "Talep gönderilemedi.",
      });
    },
  });

  const cancelRequestMutation = useMutation({
    mutationFn: async (requestId: number) => {
      const { data } = await api.delete<PremiumRequest>(`/premium/requests/${requestId}`);
      return data;
    },
    onSuccess: () => {
      setFeedback({ type: "success", text: "Bekleyen Premium talebiniz iptal edildi." });
      invalidateAllPremiumViews();
    },
    onError: (err: any) => {
      setFeedback({
        type: "error",
        text: err?.response?.data?.detail || "Talep iptal edilemedi.",
      });
    },
  });

  const cancelMembershipMutation = useMutation({
    mutationFn: async () => {
      const { data } = await api.post<PremiumStatus>("/premium/cancel");
      return data;
    },
    onSuccess: async () => {
      setConfirmCancel(false);
      setFeedback({ type: "success", text: "Premium üyeliğiniz iptal edildi." });
      await syncMe();
      invalidateAllPremiumViews();
    },
    onError: (err: any) => {
      setConfirmCancel(false);
      setFeedback({
        type: "error",
        text: err?.response?.data?.detail || "Üyelik iptal edilemedi.",
      });
    },
  });

  if (!isAuthenticated) {
    return (
      <div className="max-w-lg mx-auto py-20 px-4 text-center">
        <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center mx-auto mb-4 shadow-lg">
          <Crown size={30} />
        </div>
        <h1 className="text-2xl font-bold dark:text-white mb-2">Instaclone Premium</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
          Premium avantajlarını görmek ve başvuru yapmak için lütfen giriş yap.
        </p>
        <Link
          href="/login"
          className="inline-block px-6 py-2.5 bg-blue-500 hover:bg-blue-600 text-white font-semibold rounded-xl text-sm transition"
        >
          Giriş Yap
        </Link>
      </div>
    );
  }

  const formatDate = (iso?: string | null) =>
    iso ? new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }) : "—";

  const activePlan = PLANS[selectedPlan];

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-8">
      {/* Hero / Status Card */}
      <div className="relative overflow-hidden rounded-3xl border border-amber-200 dark:border-amber-900/60 bg-gradient-to-br from-amber-50 via-white to-orange-50 dark:from-amber-950/30 dark:via-gray-900 dark:to-orange-950/20 p-6 md:p-8 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-xs font-bold">
              <Sparkles size={14} />
              <span>{isPremium ? "PREMIUM ÜYELİK AKTİF" : "HESABINI YÜKSELT"}</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-extrabold dark:text-white flex items-center gap-2.5">
              <span>Instaclone Premium</span>
              <PremiumBadge isPremium={isPremium} size="md" showLabel />
            </h1>
            <p className="text-sm text-gray-600 dark:text-gray-300 max-w-xl">
              Sınırsız mesajlaşma, altın profil rozeti, 48 saatlik hikayeler ve içerik etkileşim analizleri için
              aşağıdan plan seçip talep gönderebilirsiniz.
            </p>
            {isPremium && statusData && (
              <p className="text-xs text-amber-700 dark:text-amber-300 font-medium pt-1">
                Başlangıç: {formatDate(statusData.premium_since)} • Bitiş:{" "}
                {statusData.premium_expires_at ? formatDate(statusData.premium_expires_at) : "Süresiz"}
              </p>
            )}
          </div>

          {isPremium && (
            <div className="self-start md:self-center flex items-center gap-2">
              {confirmCancel ? (
                <>
                  <button
                    onClick={() => cancelMembershipMutation.mutate()}
                    disabled={cancelMembershipMutation.isPending}
                    className="px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5"
                  >
                    {cancelMembershipMutation.isPending ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <XCircle size={14} />
                    )}
                    <span>Evet, İptal Et</span>
                  </button>
                  <button
                    onClick={() => setConfirmCancel(false)}
                    disabled={cancelMembershipMutation.isPending}
                    className="px-3 py-2 border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl text-xs font-semibold transition"
                  >
                    Vazgeç
                  </button>
                </>
              ) : (
                <button
                  onClick={() => setConfirmCancel(true)}
                  className="px-4 py-2 border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl text-xs font-semibold transition flex items-center gap-1.5"
                >
                  <XCircle size={14} />
                  <span>Üyeliği İptal Et</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
            feedback.type === "success"
              ? "bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800 text-green-700 dark:text-green-300"
              : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300"
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="ml-3 opacity-70 hover:opacity-100">
            Kapat
          </button>
        </div>
      )}

      {/* Plans Selection (USD) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(["monthly", "yearly"] as const).map((key) => {
          const plan = PLANS[key];
          const isSelected = selectedPlan === key;
          return (
            <div
              key={key}
              onClick={() => setSelectedPlan(key)}
              className={`cursor-pointer bg-white dark:bg-gray-900 rounded-2xl p-6 shadow-sm flex flex-col justify-between relative transition ${
                isSelected
                  ? "border-2 border-amber-500 ring-2 ring-amber-400/30"
                  : "border border-gray-200 dark:border-gray-800 hover:border-amber-300"
              }`}
            >
              {plan.badge && (
                <span className="absolute -top-3 right-5 px-3 py-0.5 bg-gradient-to-r from-amber-500 to-orange-500 text-white text-[11px] font-bold rounded-full shadow">
                  {plan.badge}
                </span>
              )}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h2 className="font-bold text-lg dark:text-white">{plan.name}</h2>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-300">
                    {plan.duration}
                  </span>
                </div>
                <p className="text-3xl font-extrabold dark:text-white mb-4">
                  {plan.priceLabel}
                  <span className="text-sm font-normal text-gray-400"> USD {plan.unitLabel}</span>
                </p>
                <ul className="space-y-2 text-xs text-gray-600 dark:text-gray-300 mb-6">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-amber-500 flex-shrink-0" />
                    Karşılıklı takip olmadan sınırsız DM
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-amber-500 flex-shrink-0" />
                    Altın PRO rozeti ve öne çıkan profil halkası
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-amber-500 flex-shrink-0" />
                    48 saat hikaye &amp; 100MB yükleme limiti
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="text-amber-500 flex-shrink-0" />
                    İçerik üretici istatistikleri ve en popüler gönderiler
                  </li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlan(key)}
                className={`w-full py-2.5 rounded-xl text-sm font-semibold transition ${
                  isSelected
                    ? "bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm"
                    : "bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700"
                }`}
              >
                {isSelected ? "Seçili Plan ✓" : "Bu Planı Seç"}
              </button>
            </div>
          );
        })}
      </div>

      {/* Premium Request Form OR Active Pending Banner */}
      <section className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-6 shadow-sm">
        {loadingStatus ? (
          <div className="py-6 text-center text-sm text-gray-400">Talep durumu kontrol ediliyor...</div>
        ) : pendingReq ? (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-xs font-bold">
                <Hourglass size={13} />
                <span>TALEBİNİZ YÖNETİCİ ONAYI BEKLİYOR</span>
              </div>
              <h3 className="font-bold text-base dark:text-white">
                {pendingReq.plan === "yearly" ? "Yıllık Plan ($39.99 USD)" : "Aylık Plan ($4.99 USD)"}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Ödeme Yöntemi:{" "}
                <span className="font-semibold text-gray-700 dark:text-gray-200">
                  {PAYMENT_METHODS.find((m) => m.key === pendingReq.payment_method)?.label || pendingReq.payment_method}
                </span>{" "}
                • Gönderim: {formatDate(pendingReq.created_at)}
              </p>
              {pendingReq.note && (
                <p className="text-xs text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-800/60 px-3 py-2 rounded-lg">
                  Not: &ldquo;{pendingReq.note}&rdquo;
                </p>
              )}
            </div>
            <button
              onClick={() => cancelRequestMutation.mutate(pendingReq.id)}
              disabled={cancelRequestMutation.isPending}
              className="self-start md:self-center px-4 py-2 border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl text-xs font-semibold transition flex items-center gap-1.5"
            >
              {cancelRequestMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}
              <span>Talebi İptal Et</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              requestMutation.mutate();
            }}
            className="space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 dark:border-gray-800 pb-4">
              <div>
                <h2 className="font-bold text-lg dark:text-white flex items-center gap-2">
                  <FileText size={19} className="text-amber-500" />
                  <span>Premium Üyelik Talep Formu</span>
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Talebiniz yönetici tarafından onaylandığında Premium üyeliğiniz otomatik aktifleşir.
                </p>
              </div>
              <div className="text-left sm:text-right">
                <span className="text-[11px] text-gray-400 block">Seçili Tutar</span>
                <span className="text-lg font-extrabold text-amber-600 dark:text-amber-400">
                  {activePlan.priceLabel} USD
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">
                Ödeme Yöntemi
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {PAYMENT_METHODS.map(({ key, label, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPaymentMethod(key)}
                    className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition ${
                      paymentMethod === key
                        ? "border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300"
                        : "border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
                    }`}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                Açıklama / Ödeme Referansı (Opsiyonel)
              </label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="Örn: İşlem numarası, dekont açıklaması veya yöneticiye iletmek istediğiniz not..."
                className="w-full px-3.5 py-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-amber-500 dark:text-white resize-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-xs text-gray-400">
                Seçilen Plan:{" "}
                <span className="font-semibold text-gray-700 dark:text-gray-200">
                  {activePlan.name} ({activePlan.duration}) — {activePlan.priceLabel} USD
                </span>
              </p>
              <button
                type="submit"
                disabled={requestMutation.isPending}
                className="px-6 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-90 disabled:opacity-50 text-white font-semibold rounded-xl text-sm transition shadow-sm flex items-center justify-center gap-2"
              >
                {requestMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                <span>{isPremium ? "Süre Uzatma Talebi Gönder" : "Premium Talebi Gönder"}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Benefits Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { icon: MessageSquare, title: "Sınırsız DM", desc: "3 mesaj kotasına takılmadan herkese yaz." },
          { icon: Crown, title: "Altın Rozet", desc: "Profil, gönderi ve yorumlarda öne çık." },
          { icon: Clock, title: "48 Saat Hikaye", desc: "Hikayelerin 2 kat daha uzun süre kalsın." },
          { icon: BarChart3, title: "Analitik Panel", desc: "Beğeni, yorum ve kayıt sayılarını izle." },
        ].map(({ icon: Icon, title, desc }) => (
          <div
            key={title}
            className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-4"
          >
            <Icon size={20} className="text-amber-500 mb-2" />
            <h3 className="font-bold text-sm dark:text-white">{title}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{desc}</p>
          </div>
        ))}
      </div>

      {/* Request History */}
      {requestsHistory.length > 0 && (
        <section className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-6 shadow-sm">
          <h2 className="font-bold text-base dark:text-white mb-4">Talep Geçmişin</h2>
          <div className="divide-y divide-gray-100 dark:divide-gray-800 border border-gray-100 dark:border-gray-800 rounded-xl overflow-hidden">
            {requestsHistory.map((r) => {
              const st = STATUS_BADGE[r.status] || STATUS_BADGE.pending;
              return (
                <div key={r.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm dark:text-white">
                        {r.plan === "yearly" ? "Yıllık Plan" : "Aylık Plan"} — ${r.price_usd.toFixed(2)} USD
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                    </div>
                    <p className="text-xs text-gray-400">
                      {PAYMENT_METHODS.find((m) => m.key === r.payment_method)?.label || r.payment_method} •{" "}
                      {formatDate(r.created_at)}
                    </p>
                    {r.admin_note && (
                      <p className="text-xs text-gray-600 dark:text-gray-300">Yönetici Notu: {r.admin_note}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Creator Analytics (Unlocked for Premium / Admin) */}
      <section className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-6 shadow-sm">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="font-bold text-lg dark:text-white flex items-center gap-2">
              <BarChart3 size={20} className="text-amber-500" />
              <span>İçerik İstatistiklerin</span>
            </h2>
            <p className="text-xs text-gray-400">Tüm hazır gönderilerin ve profil etkileşim özeti</p>
          </div>
        </div>

        {!canViewStats ? (
          <div className="py-10 text-center bg-gray-50 dark:bg-gray-800/40 rounded-xl border border-dashed border-gray-200 dark:border-gray-700">
            <Crown size={28} className="mx-auto text-amber-500 mb-2" />
            <p className="font-semibold text-sm dark:text-white">İstatistikler Premium Üyelere Özeldir</p>
            <p className="text-xs text-gray-500 mt-1">
              Toplam beğeni, kaydedilme ve en popüler gönderilerini görmek için yukarıdan Premium talebi gönder.
            </p>
          </div>
        ) : loadingStats ? (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 animate-pulse">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-20 bg-gray-100 dark:bg-gray-800 rounded-xl" />
            ))}
          </div>
        ) : statsData ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {[
                { label: "Gönderiler", value: statsData.total_posts, icon: ImageIcon },
                { label: "Alınan Beğeni", value: statsData.total_likes_received, icon: Heart },
                { label: "Alınan Yorum", value: statsData.total_comments_received, icon: MessageCircle },
                { label: "Kaydedilme", value: statsData.total_saves_received, icon: Bookmark },
                { label: "Takipçi", value: statsData.follower_count, icon: Users },
              ].map(({ label, value, icon: Icon }) => (
                <div
                  key={label}
                  className="p-4 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800"
                >
                  <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400 mb-1">
                    <Icon size={14} />
                    <span>{label}</span>
                  </div>
                  <p className="text-xl font-extrabold dark:text-white">{value.toLocaleString()}</p>
                </div>
              ))}
            </div>

            {statsData.top_posts.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
                  En Çok Etkileşim Alan Gönderiler
                </h3>
                <div className="divide-y divide-gray-100 dark:divide-gray-800 border border-gray-100 dark:border-gray-800 rounded-xl overflow-hidden">
                  {statsData.top_posts.map((p) => (
                    <Link
                      key={p.id}
                      href={`/p/${p.id}`}
                      className="flex items-center justify-between p-3 hover:bg-gray-50 dark:hover:bg-gray-800/40 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-12 rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-800 flex-shrink-0 flex items-center justify-center relative">
                          {p.thumbnail_url ? (
                            <Image
                              src={resolveMediaUrl(p.thumbnail_url)}
                              alt=""
                              fill
                              className="object-cover"
                            />
                          ) : p.post_type === "video" ? (
                            <Film size={18} className="text-gray-400" />
                          ) : (
                            <ImageIcon size={18} className="text-gray-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium dark:text-white truncate">
                            {p.caption || `Gönderi #${p.id}`}
                          </p>
                          <p className="text-xs text-gray-400">
                            {new Date(p.created_at).toLocaleDateString("tr-TR")}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-semibold text-gray-600 dark:text-gray-300 flex-shrink-0 ml-3">
                        <span className="inline-flex items-center gap-1">
                          <Heart size={13} className="text-rose-500" />
                          {p.like_count}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MessageCircle size={13} className="text-blue-500" />
                          {p.comment_count}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
