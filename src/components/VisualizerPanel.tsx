// 频谱 / 波形可视化面板：读取 AudioEngine 的 AnalyserNode 绘制到 Canvas
import { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/AudioEngine';

type VisualizerMode = 'bars' | 'wave';

const BAR_COUNT = 48;

export default function VisualizerPanel({ onClose }: { onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<VisualizerMode>('bars');
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [hasAnalyser, setHasAnalyser] = useState(false);

  useEffect(() => {
    const update = () => setHasAnalyser(!!audioEngine.getAnalyser());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let raf = 0;
    const smooth: number[] = new Array(BAR_COUNT).fill(0);
    // 复用缓冲区，避免每帧分配 1K+ 的 Uint8Array
    let freqBins: Uint8Array<ArrayBuffer> | null = null;
    let timeData: Uint8Array<ArrayBuffer> | null = null;
    const rootStyle = getComputedStyle(document.documentElement);
    const primary = rootStyle.getPropertyValue('--primary').trim() || '#d0bcff';
    const grid = rootStyle.getPropertyValue('--outline-variant').trim() || 'rgba(255,255,255,0.15)';

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const analyser = audioEngine.getAnalyser();
      const ctx = canvas.getContext('2d');
      if (!analyser || !ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, canvas.clientWidth);
      const h = Math.max(1, canvas.clientHeight);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const centerY = h / 2;
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(0, centerY);
      ctx.lineTo(w, centerY);
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (modeRef.current === 'bars') {
        if (!freqBins || freqBins.length !== analyser.frequencyBinCount) {
          freqBins = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(freqBins);
        const bins = freqBins;
        const usable = Math.floor(bins.length * 0.75);
        const step = Math.max(1, Math.floor(usable / BAR_COUNT));
        const barW = w / BAR_COUNT;

        for (let i = 0; i < BAR_COUNT; i += 1) {
          let sum = 0;
          for (let j = 0; j < step; j += 1) sum += bins[i * step + j] ?? 0;
          const value = sum / step / 255;
          smooth[i] = smooth[i] * 0.72 + value * 0.28;
          const amp = Math.pow(smooth[i], 1.4) * (h / 2 - 4);
          if (amp < 1) continue;
          ctx.fillStyle = primary;
          ctx.globalAlpha = 0.35 + smooth[i] * 0.65;
          const x = i * barW + 1;
          const bw = Math.max(1, barW - 2);
          // 以中线为轴上下镜像，形成对称的“双耳”视觉
          ctx.fillRect(x, centerY - amp, bw, amp);
          ctx.fillRect(x, centerY, bw, amp);
        }
        ctx.globalAlpha = 1;
      } else {
        if (!timeData || timeData.length !== analyser.fftSize) {
          timeData = new Uint8Array(analyser.fftSize);
        }
        analyser.getByteTimeDomainData(timeData);
        const data = timeData;
        ctx.strokeStyle = primary;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const stepX = w / Math.max(1, data.length - 1);
        for (let i = 0; i < data.length; i += 1) {
          const v = data[i] / 128 - 1;
          const x = i * stepX;
          const y = centerY + v * (h / 2 - 4);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="flex-shrink-0 h-24 flex flex-col bg-surface-container-high/30 border-b border-outline-variant/40">
      {/* 工具条：模式切换 + 关闭 */}
      <div className="flex items-center gap-2 px-6 h-7 flex-shrink-0">
        <span className="text-[11px] font-medium text-on-surface">频谱可视化</span>
        <div className="flex bg-surface-container rounded-md p-0.5 ml-1">
          {(['bars', 'wave'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`px-2.5 py-0.5 rounded text-[11px] transition-colors ${
                mode === m
                  ? 'bg-primary-container text-on-primary-container'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {m === 'bars' ? '频谱' : '波形'}
            </button>
          ))}
        </div>
        <button
          onClick={onClose}
          className="ml-auto w-6 h-6 rounded-sm text-on-surface-variant hover:text-on-surface transition-colors"
          title="关闭可视化"
        >
          ✕
        </button>
      </div>

      <div className="relative flex-1 min-h-0 px-6 pb-2">
        <canvas ref={canvasRef} className="block w-full h-full" />
        {!hasAnalyser && (
          <div className="absolute inset-x-6 top-0 bottom-2 flex items-center justify-center px-4 text-center text-[11px] text-on-surface-variant bg-surface-container-high/80 rounded-md">
            音频接入 Web Audio 后显示频谱；个别不支持跨域的音源不可用
          </div>
        )}
      </div>
    </div>
  );
}
