"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Sparkles, Upload, X } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import ModalBackdrop from "@/components/ui/ModalBackdrop";

interface CreateStoryModalProps {
  onClose: () => void;
}

export default function CreateStoryModal({ onClose }: CreateStoryModalProps) {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const isPremium = !!user?.is_premium;
  const maxMb = isPremium ? 100 : 50;

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [isVideo, setIsVideo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (preview && preview.startsWith("blob:")) {
        URL.revokeObjectURL(preview);
      }
    };
  }, [preview]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (selected.size > maxMb * 1024 * 1024) {
      setError(`Dosya boyutu ${maxMb}MB'tan küçük olmalıdır.`);
      return;
    }

    if (preview && preview.startsWith("blob:")) {
      URL.revokeObjectURL(preview);
    }

    setFile(selected);
    setError(null);
    setIsVideo(selected.type.startsWith("video/"));
    setPreview(URL.createObjectURL(selected));
  };

  const storyMutation = useMutation({
    mutationFn: async () => {
      if (!file) return;
      const formData = new FormData();
      formData.append("file", file);
      const res = await api.post("/stories", formData);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stories-feed"] });
      onClose();
    },
    onError: (err: any) => {
      setError(err?.response?.data?.detail || "Hikaye yüklenemedi.");
    },
  });

  return (
    <ModalBackdrop onClose={onClose} disabled={storyMutation.isPending}>
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-3xl max-w-sm w-full overflow-hidden shadow-2xl animate-modal-in">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <div className="flex items-center gap-1.5 font-bold text-base dark:text-white">
            <Sparkles size={18} className="text-pink-500" />
            <span>Hikaye Paylaş</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5">
          {error && (
            <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {!preview ? (
            <label className="border-2 border-dashed border-gray-300 dark:border-gray-700 hover:border-pink-500 dark:hover:border-pink-500 rounded-2xl aspect-[9/14] flex flex-col items-center justify-center cursor-pointer transition p-6 text-center">
              <div className="w-14 h-14 bg-gradient-to-br from-pink-500 to-purple-600 text-white rounded-2xl flex items-center justify-center shadow-lg mb-3">
                <Upload size={24} />
              </div>
              <p className="font-semibold text-sm dark:text-white mb-1">
                Fotoğraf veya Video Seç
              </p>
              <p className="text-xs text-gray-400">
                {isPremium
                  ? "48 saat boyunca aktif kalır (Premium • maks 100MB)"
                  : "24 saat sonra otomatik kaybolur (maks 50MB)"}
              </p>
              <input
                type="file"
                accept="image/*,video/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          ) : (
            <div className="relative aspect-[9/14] rounded-2xl overflow-hidden bg-black shadow-inner">
              {isVideo ? (
                <video
                  src={preview}
                  controls
                  className="w-full h-full object-contain"
                  autoPlay
                  muted
                  loop
                />
              ) : (
                <Image
                  src={preview}
                  alt="Story preview"
                  fill
                  className="object-contain"
                  unoptimized
                />
              )}
              <button
                onClick={() => {
                  setFile(null);
                  setPreview(null);
                }}
                className="absolute top-3 right-3 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 transition"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {preview && (
            <div className="flex gap-2 mt-4">
              <button
                onClick={onClose}
                className="flex-1 py-3 text-xs font-semibold bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl transition"
              >
                Vazgeç
              </button>
              <button
                onClick={() => storyMutation.mutate()}
                disabled={storyMutation.isPending}
                className="flex-1 py-3 text-xs font-semibold bg-gradient-to-r from-pink-500 to-purple-600 hover:opacity-90 disabled:opacity-50 text-white rounded-xl shadow-md transition"
              >
                {storyMutation.isPending ? "Paylaşılıyor..." : "Hikayene Ekle"}
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
}
