"use client";

import Link from "next/link";
import { LogIn, UserPlus, X, Lock } from "lucide-react";

interface AuthPromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
}

export default function AuthPromptModal({
  isOpen,
  onClose,
  title = "Hesap Gerekiyor",
  description = "Bu işlemi (beğenme, yorum yapma, kaydetme veya hikaye paylaşma) gerçekleştirmek için giriş yapmanız veya kayıt olmanız gerekmektedir.",
}: AuthPromptModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 select-none">
      <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl max-w-sm w-full p-6 text-center shadow-2xl animate-in fade-in zoom-in-95 duration-150">
        <div className="w-12 h-12 bg-gradient-to-tr from-purple-500 to-pink-500 text-white rounded-full flex items-center justify-center mx-auto mb-4 shadow-md">
          <Lock size={22} />
        </div>

        <h3 className="font-bold text-lg dark:text-white mb-2">{title}</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 mb-6 leading-relaxed">
          {description}
        </p>

        <div className="flex flex-col gap-2.5">
          <Link
            href="/login"
            onClick={onClose}
            className="w-full py-2.5 px-4 bg-blue-500 hover:bg-blue-600 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition shadow-sm"
          >
            <LogIn size={16} /> Giriş Yap
          </Link>

          <Link
            href="/register"
            onClick={onClose}
            className="w-full py-2.5 px-4 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition"
          >
            <UserPlus size={16} /> Yeni Hesap Oluştur
          </Link>

          <button
            onClick={onClose}
            className="mt-1 text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 py-1"
          >
            Vazgeç
          </button>
        </div>
      </div>
    </div>
  );
}

