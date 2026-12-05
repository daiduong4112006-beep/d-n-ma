import React, { useEffect, useRef } from 'react';

interface SnowfallProps {
  /** Số bông tuyết, mặc định 100 */
  count?: number;
  /** Ẩn component (ví dụ trong chế độ thi) */
  disabled?: boolean;
}

const FLAKES = ['❄', '❅', '❆', '✻', '✼'];

/**
 * Hiệu ứng tuyết rơi nhẹ cho Giáng sinh. Chạy ở background (z-index: 0),
 * pointer-events: none nên không chặn bất kỳ tương tác nào.
 * Tự dừng render khi disabled=true hoặc ngoài khoảng 01/12 → 05/01.
 */
export const Snowfall: React.FC<SnowfallProps> = ({ count = 100, disabled = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Mặc định: chỉ hiện từ 01/12 tới 05/01
  const now = new Date();
  const m = now.getMonth(); // 0-based → 11 = Dec
  const d = now.getDate();
  const inSeason = m === 11 || (m === 0 && d <= 5);

  useEffect(() => {
    if (!inSeason || disabled) return;
    const el = containerRef.current;
    if (!el) return;
    el.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const span = document.createElement('span');
      span.className = 'snowfall-flake';
      span.textContent = FLAKES[Math.floor(Math.random() * FLAKES.length)];
      const size = 8 + Math.random() * 16;
      const left = Math.random() * 100;
      const dur = 10 + Math.random() * 12;
      const delay = -Math.random() * dur;
      const drift = (Math.random() - 0.5) * 300;
      const op = 0.35 + Math.random() * 0.4;
      span.style.left = left + '%';
      span.style.fontSize = size + 'px';
      span.style.animationDuration = dur + 's';
      span.style.animationDelay = delay + 's';
      span.style.opacity = String(op);
      span.style.setProperty('--snow-drift', drift + 'px');
      el.appendChild(span);
    }
  }, [count, inSeason, disabled]);

  if (!inSeason || disabled) return null;

  return (
    <>
      <style>{`
        .snowfall-root {
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 0;
          overflow: hidden;
        }
        .snowfall-flake {
          position: absolute;
          top: -20px;
          color: #ffffff;
          text-shadow: 0 0 4px rgba(255,255,255,0.35);
          user-select: none;
          will-change: transform;
          animation: snowfall-drop linear infinite;
        }
        @keyframes snowfall-drop {
          0%   { transform: translate3d(0, -20px, 0) rotate(0deg); }
          100% { transform: translate3d(var(--snow-drift, 30px), 110vh, 0) rotate(360deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .snowfall-root { display: none; }
        }
      `}</style>
      <div ref={containerRef} className="snowfall-root" aria-hidden="true" />
    </>
  );
};
