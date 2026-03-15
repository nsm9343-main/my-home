"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

interface ToastOptions {
  title: string;
  description?: string;
}

interface ToastItem extends ToastOptions {
  id: string;
  open: boolean;
}

interface ToastContextValue {
  toasts: ToastItem[];
  toast: (options: ToastOptions) => void;
  dismiss: (id: string) => void;
  setOpen: (id: string, open: boolean) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function createId(): string {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function ToastProviderContext({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const setOpen = useCallback((id: string, open: boolean) => {
    setToasts((prev) => prev.map((toast) => (toast.id === id ? { ...toast, open } : toast)));
    if (!open) {
      setTimeout(() => dismiss(id), 150);
    }
  }, [dismiss]);

  const toast = useCallback((options: ToastOptions) => {
    const id = createId();
    setToasts((prev) => [...prev, { id, open: true, ...options }]);
    setTimeout(() => dismiss(id), 3000);
  }, [dismiss]);

  const value = useMemo(() => ({ toasts, toast, dismiss, setOpen }), [dismiss, setOpen, toast, toasts]);

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProviderContext");
  }
  return ctx;
}
