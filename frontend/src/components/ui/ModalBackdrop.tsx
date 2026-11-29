"use client";

import { useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useEscapeKey } from "@/lib/hooks";

interface ModalBackdropProps {
  onClose: () => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}

export default function ModalBackdrop({
  onClose,
  children,
  className = "fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4",
  disabled = false,
}: ModalBackdropProps) {
  const startedOnBackdrop = useRef(false);

  useEscapeKey(() => {
    if (!disabled) onClose();
  }, !disabled);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className={className}
      onMouseDown={(e) => {
        startedOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (!disabled && startedOnBackdrop.current && e.target === e.currentTarget) {
          onClose();
        }
        startedOnBackdrop.current = false;
      }}
    >
      {children}
    </div>,
    document.body
  );
}
