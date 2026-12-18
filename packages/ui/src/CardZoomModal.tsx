import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { CardCatalogEntry } from "@open-poke-dojo/cards";
import { CardFace } from "./CardFace.js";
import { UiIcon } from "./UiIcon.js";

export interface CardZoomModalProps {
  card: CardCatalogEntry | null;
  artBaseUrl?: string | undefined;
  onClose: () => void;
  children?: ReactNode;
}

export function CardZoomModal({ card, artBaseUrl, onClose, children }: CardZoomModalProps) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!card) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [card, onClose]);

  if (!card) return null;

  const handleMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -py * 16, ry: px * 18 });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${card.name} 卡面预览`}
      data-testid="card-zoom-modal"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        backgroundColor: "rgba(15, 25, 45, 0.72)",
        backdropFilter: "blur(8px)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 20,
        padding: 20,
      }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        onPointerMove={handleMove}
        onPointerLeave={() => setTilt({ rx: 0, ry: 0 })}
        style={{
          perspective: "1100px",
          touchAction: "none",
          width: "min(82vw, 330px, 51dvh)",
        }}
      >
        <div
          style={{
            transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
            transition:
              tilt.rx === 0 && tilt.ry === 0 ? "transform 0.35s ease" : "transform 0.08s linear",
            transformStyle: "preserve-3d",
            borderRadius: 14,
            boxShadow: "0 28px 60px rgba(8, 16, 36, 0.55)",
          }}
        >
          <CardFace card={card} artBaseUrl={artBaseUrl} density="full" width="100%" />
        </div>
      </div>

      {children && <div onClick={(e) => e.stopPropagation()}>{children}</div>}
      <button
        ref={closeBtnRef}
        type="button"
        onClick={onClose}
        aria-label="关闭卡图预览"
        style={{
          width: 44,
          height: 44,
          borderRadius: "9999px",
          backgroundColor: "rgba(255,255,255,0.94)",
          color: "var(--navy)",
          border: "none",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          boxShadow: "0 8px 20px rgba(15,25,45,0.3)",
        }}
      >
        <UiIcon name="close" size={20} />
      </button>
    </div>
  );
}
