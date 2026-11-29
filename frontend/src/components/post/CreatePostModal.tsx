"use client";

import { useCallback, useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image as ImageIcon, Upload, Video, X } from "lucide-react";
import api from "@/lib/api";
import ModalBackdrop from "@/components/ui/ModalBackdrop";

interface CreatePostModalProps {
  onClose: () => void;
}

export default function CreatePostModal({ onClose }: CreatePostModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    return () => {
      if (preview && preview.startsWith("blob:")) {
        URL.revokeObjectURL(preview);
      }
    };
  }, [preview]);

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Lütfen bir dosya seçin");
      setErrorMessage(null);
      const form = new FormData();
      form.append("file", file);
      if (caption.trim()) form.append("caption", caption.trim());

      return api.post("/posts/", form, {
        timeout: 180000,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["feed"] });
      queryClient.invalidateQueries({ queryKey: ["user-posts"] });
      queryClient.invalidateQueries({ queryKey: ["explore"] });
      onClose();
    },
    onError: (err: any) => {
      const detail = err.response?.data?.detail;
      if (typeof detail === "string") {
        setErrorMessage(detail);
      } else if (Array.isArray(detail)) {
        setErrorMessage(detail.map((d: any) => d.msg).join(", "));
      } else if (err.message) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Yükleme başarısız oldu. Lütfen tekrar deneyin.");
      }
    },
  });

  const handleFileChange = useCallback((selectedFile: File) => {
    setFile(selectedFile);
    const url = URL.createObjectURL(selectedFile);
    setPreview(url);
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      const dropped = e.dataTransfer.files[0];
      if (dropped) handleFileChange(dropped);
    },
    [handleFileChange]
  );

  const isVideo = file?.type.startsWith("video/");

  return (
    <ModalBackdrop onClose={onClose} disabled={createMutation.isPending}>
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-modal-in">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="font-bold text-lg dark:text-white">Yeni Gönderi Paylaş</h2>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 rounded-lg p-1"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* Drop zone */}
          {!file ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
              className={`border-2 border-dashed rounded-xl p-10 text-center transition-colors ${
                isDragging
                  ? "border-blue-500 bg-blue-50 dark:bg-blue-900/20"
                  : "border-gray-300 dark:border-gray-700"
              }`}
            >
              <div className="flex justify-center gap-3 mb-3 text-gray-400">
                <ImageIcon size={28} />
                <Video size={28} />
              </div>
              <p className="text-gray-600 dark:text-gray-400 mb-3 text-sm">
                Fotoğraf veya video sürükleyip bırakın
              </p>
              <label className="cursor-pointer inline-flex items-center gap-2 bg-blue-500 text-white px-4 py-2 rounded-xl hover:bg-blue-600 transition text-sm font-medium">
                <Upload size={16} />
                Dosya Seç
                <input
                  type="file"
                  className="hidden"
                  accept="image/*,video/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileChange(f);
                  }}
                />
              </label>
              <p className="text-xs text-gray-400 mt-2">Maksimum 500MB</p>
            </div>
          ) : (
            <div className="relative">
              <div className="rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-800 aspect-square flex items-center justify-center">
                {isVideo ? (
                  <video src={preview!} className="max-h-full max-w-full object-contain" controls />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview!} alt="" className="max-h-full max-w-full object-contain" />
                )}
              </div>
              <button
                onClick={() => {
                  setFile(null);
                  setPreview(null);
                }}
                className="absolute top-2 right-2 bg-black/60 text-white rounded-full p-1.5 hover:bg-black/80 transition"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {/* Caption */}
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Açıklama yaz... #etiketler"
            maxLength={2200}
            rows={3}
            className="w-full px-3 py-2 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-sm outline-none focus:ring-2 focus:ring-blue-500 dark:text-white resize-none"
          />

          {/* File info */}
          {file && (
            <p className="text-xs text-gray-400">
              {file.name} — {(file.size / 1024 / 1024).toFixed(2)} MB
              {isVideo && " • fMP4 HLS ile optimize edilecek (360p / 720p / 1080p)"}
            </p>
          )}

          {/* Error */}
          {errorMessage && (
            <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-600 dark:text-red-400">
              {errorMessage}
            </div>
          )}

          {/* Submit */}
          <button
            onClick={() => createMutation.mutate()}
            disabled={!file || createMutation.isPending}
            className="w-full bg-blue-500 hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold py-3 rounded-xl transition"
          >
            {createMutation.isPending ? "Yükleniyor..." : "Paylaş"}
          </button>
        </div>
      </div>
    </ModalBackdrop>
  );
}
