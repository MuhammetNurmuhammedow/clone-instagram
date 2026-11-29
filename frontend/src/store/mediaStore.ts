import { create } from "zustand";

interface MediaStore {
  isMuted: boolean;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => boolean;
}

export const useMediaStore = create<MediaStore>((set, get) => ({
  isMuted: true,
  setMuted: (muted) => set({ isMuted: muted }),
  toggleMuted: () => {
    const next = !get().isMuted;
    set({ isMuted: next });
    return next;
  },
}));
