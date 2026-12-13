import React, { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';

interface SnowfallProps {
  /** Số bông tuyết, mặc định 100 */
  count?: number;
  /** Ẩn hẳn component */
  disabled?: boolean;
}

const FLAKES = ['❄', '❅', '❆', '✻', '✼'];

/**
 * Tuyết rơi Giáng sinh.
 * - Render qua React portal vào document.body để nằm NGOÀI React tree app
 *   → KHÔNG bị card nào trong app đè lên dù card đó có background trong suốt.
 * - z-index: 0 nhưng vì mount sau toàn bộ app nên vẫn nằm DƯỚI cùng về mặt
 *   paint order; đồng thời app root có position relative + z-index 1 trong App.tsx.
 * - pointer-events: none → không chặn click.
 * - Chỉ tạo particles 1 lần khi mount để tránh "nháy loạn" khi state cha re-render.
 */
export const Snowfall: React.FC<SnowfallProps> = ({ count = 100, disabled = false }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Mùa Giáng sinh: 01/12 → 05/01
  const now = new Date();
  const m = now.getMonth();
  const d = now.getDate();
  const inSeason = m === 11 || (m === 0 && d <= 5);

  useEffect(() => {
    if (!inSeason || disabled) return;
    const el = containerRef.current;
    if (!el) return;
    // Clear trước khi tạo lại để không nhân đôi khi deps thay đổi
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
    // Cleanup: clear khi unmount hoặc deps thay đổi
    return () => { if (el) el.innerHTML = ''; };
  }, [count, inSeason, disabled]);

  if (!inSeason || disabled) return null;

  const node = (
    <>
      <style>{`
        .snowfall-root {
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 0;
          overflow: hidden;
          isolation: isolate;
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
      `}</style>
      <div ref={containerRef} className="snowfall-root" aria-hidden="true" />
    </>
  );

  // Portal vào body → nằm sau toàn bộ app
  return ReactDOM.createPortal(node, document.body);
};
