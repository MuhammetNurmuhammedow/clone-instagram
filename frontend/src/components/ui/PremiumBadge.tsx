"use client";

import { Crown } from "lucide-react";

interface PremiumBadgeProps {
  isPremium?: boolean;
  size?: "xs" | "sm" | "md";
  showLabel?: boolean;
}

export default function PremiumBadge({
  isPremium,
  size = "xs",
  showLabel = false,
}: PremiumBadgeProps) {
  if (!isPremium) return null;

  const iconSize = size === "md" ? 13 : size === "sm" ? 11 : 10;
  const padClass =
    size === "md"
      ? "px-1.5 py-0.5 text-[11px]"
      : size === "sm"
      ? "px-1 py-0.5 text-[10px]"
      : "p-0.5";

  return (
    <span
      title="Premium Üye"
      className={`inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-400 via-yellow-500 to-orange-500 text-white font-bold shadow-sm flex-shrink-0 ${padClass}`}
    >
      <Crown size={iconSize} className="fill-white/90" />
      {showLabel && <span>PRO</span>}
    </span>
  );
}
