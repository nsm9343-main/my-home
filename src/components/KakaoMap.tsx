"use client";

import { useEffect, useRef, useState } from "react";

interface KakaoMapProps {
  lat: number;
  lng: number;
  address?: string;
  title?: string;
  height?: string;
}

declare global {
  interface Window {
    kakao: {
      maps: {
        load: (callback: () => void) => void;
        Map: new (container: HTMLElement, options: { center: unknown; level: number }) => unknown;
        LatLng: new (lat: number, lng: number) => unknown;
        Marker: new (options: { position: unknown; map?: unknown }) => { setMap: (map: unknown) => void };
        InfoWindow: new (options: { content: string }) => { open: (map: unknown, marker: unknown) => void };
      };
    };
  }
}

let sdkLoading: Promise<void> | null = null;

function loadKakaoMapSdk(appKey: string): Promise<void> {
  if (sdkLoading) return sdkLoading;

  sdkLoading = new Promise((resolve, reject) => {
    if (typeof window !== "undefined" && window.kakao?.maps) {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = `//dapi.kakao.com/v2/maps/sdk.js?appkey=${appKey}&autoload=false`;
    script.async = true;
    script.onload = () => {
      window.kakao.maps.load(() => resolve());
    };
    script.onerror = () => reject(new Error("카카오 지도 SDK 로드 실패"));
    document.head.appendChild(script);
  });

  return sdkLoading;
}

export default function KakaoMap({ lat, lng, address, title, height = "240px" }: KakaoMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");

  const appKey = process.env.NEXT_PUBLIC_KAKAO_MAPS_APP_KEY ?? "";

  useEffect(() => {
    if (!appKey) {
      setErrorMsg("NEXT_PUBLIC_KAKAO_MAPS_APP_KEY 환경변수가 설정되지 않았습니다.");
      setStatus("error");
      return;
    }
    if (!lat || !lng) {
      setErrorMsg("좌표 정보가 없습니다.");
      setStatus("error");
      return;
    }

    loadKakaoMapSdk(appKey)
      .then(() => {
        setStatus("ready");
      })
      .catch((err: unknown) => {
        setErrorMsg((err as Error).message ?? "SDK 로드 실패");
        setStatus("error");
      });
  }, [appKey, lat, lng]);

  useEffect(() => {
    if (status !== "ready" || !containerRef.current || !window.kakao?.maps) return;

    const kakao = window.kakao;
    const latLng = new kakao.maps.LatLng(lat, lng);
    const map = new kakao.maps.Map(containerRef.current, {
      center: latLng,
      level: 4,
    });
    const marker = new kakao.maps.Marker({ position: latLng, map });

    if (title) {
      const infowindow = new kakao.maps.InfoWindow({
        content: `<div style="padding:6px 10px;font-size:12px;white-space:nowrap;max-width:200px;overflow:hidden;text-overflow:ellipsis;">${title}</div>`,
      });
      infowindow.open(map, marker);
    }
  }, [status, lat, lng, title]);

  if (status === "error") {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50"
        style={{ height }}
      >
        <div className="text-center">
          <p className="text-xs text-zinc-400">지도를 불러올 수 없습니다</p>
          {errorMsg ? <p className="mt-1 text-[10px] text-zinc-300">{errorMsg}</p> : null}
          {address ? (
            <a
              href={`https://map.kakao.com/link/search/${encodeURIComponent(address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-block text-[11px] text-amber-600 underline"
            >
              카카오맵에서 검색
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-zinc-200" style={{ height }}>
      {status === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-50">
          <p className="text-xs text-zinc-400">지도 불러오는 중...</p>
        </div>
      )}
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
