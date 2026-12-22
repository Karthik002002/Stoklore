// A position's chart on the phone: today's candles, the buy price, the price now, and its stop and target as
// lines you drag up or down (₹0.50 steps). Plain SVG; the scale holds still while a line is dragged.
import { useRef, useState } from 'react'
import type { AlgoBar } from '@/services/api'
import { clock, levelOk } from '@/lib/algos'
import type { Holding } from '@/lib/algos'

const W = 320,
  H = 210,
  PAD_T = 10,
  PAD_B = 22,
  AX = 46
const UP = 'var(--success)',
  DOWN = 'var(--destructive)',
  BUY = 'var(--accent)'

type Kind = 'stop' | 'target'

export default function LevelChart({
  bars,
  h,
  stop,
  target,
  onChange,
}: {
  bars: AlgoBar[]
  h: Holding
  stop: number | null
  target: number | null
  onChange: (kind: Kind, v: number) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<{ kind: Kind; lo: number; hi: number } | null>(null)
  const vals = [
    h.avg,
    h.last,
    ...bars.flatMap((b) => [b.h, b.l]),
    ...(stop ? [stop] : []),
    ...(target ? [target] : []),
  ]
  let lo = drag?.lo ?? Math.min(...vals),
    hi = drag?.hi ?? Math.max(...vals)
  if (!drag) {
    const pad = (hi - lo || hi * 0.01) * 0.12
    lo -= pad
    hi += pad
  }
  const Y = (v: number) => PAD_T + ((hi - v) / (hi - lo)) * (H - PAD_T - PAD_B)
  const V = (y: number) => hi - ((y - PAD_T) / (H - PAD_T - PAD_B)) * (hi - lo)
  const n = Math.max(bars.length, 1),
    step = (W - AX - 6) / n,
    X = (i: number) => 4 + i * step + step / 2
  const entry = h.since ? bars.findIndex((b) => b.t >= h.since - 1) : -1

  const move = (e: React.PointerEvent) => {
    if (!drag || !svg.current) return
    const r = svg.current.getBoundingClientRect()
    const v = Math.round(V(((e.clientY - r.top) / r.height) * H) * 2) / 2
    if (levelOk(drag.kind, v, h)) onChange(drag.kind, v)
  }
  const line = (kind: Kind, v: number | null, color: string) => {
    if (v == null) return null
    const y = Y(v),
      on = drag?.kind === kind
    return (
      <g
        key={kind}
        className="m-drag"
        onPointerDown={(e) => {
          ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
          setDrag({ kind, lo, hi })
        }}
        onPointerMove={move}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
        aria-label={`${kind} ${v}`}
      >
        <rect
          x={0}
          y={Math.min(y, Y(h.avg))}
          width={W - AX}
          height={Math.abs(Y(h.avg) - y)}
          fill={color}
          fillOpacity={0.07}
        />
        <line x1={0} x2={W} y1={y} y2={y} stroke="transparent" strokeWidth={26} />
        <line
          x1={0}
          x2={W - AX}
          y1={y}
          y2={y}
          stroke={color}
          strokeWidth={on ? 2 : 1.2}
          strokeDasharray={on ? undefined : '4 4'}
        />
        <rect x={W - AX + 2} y={y - 9} width={AX - 2} height={18} rx={5} fill={color} />
        <text
          x={W - AX / 2 + 1}
          y={y + 3.5}
          textAnchor="middle"
          fontSize={10}
          fontWeight={700}
          fill="var(--background)"
        >
          {v.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
        </text>
        <circle cx={18} cy={y} r={on ? 9 : 6} fill={color} stroke="var(--background)" strokeWidth={2} />
      </g>
    )
  }
  const tag = (v: number, color: string, dashed: boolean) => {
    const y = Y(v)
    return (
      <g>
        <line
          x1={0}
          x2={W - AX}
          y1={y}
          y2={y}
          stroke={color}
          strokeWidth={1}
          strokeDasharray={dashed ? '2 3' : undefined}
        />
        <rect x={W - AX + 2} y={y - 8} width={AX - 2} height={16} rx={4} fill={color} />
        <text
          x={W - AX / 2 + 1}
          y={y + 3.5}
          textAnchor="middle"
          fontSize={9.5}
          fontWeight={700}
          fill="var(--background)"
        >
          {v.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
        </text>
      </g>
    )
  }
  const marks = bars.length ? [0, Math.floor(n / 3), Math.floor((2 * n) / 3)] : []
  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${W} ${H}`}
      className="mt-1 block w-full select-none"
      role="img"
      aria-label={`${h.sym} today`}
    >
      {bars.map((b, i) => {
        const c = b.c >= b.o ? UP : DOWN,
          y1 = Y(Math.max(b.o, b.c)),
          y2 = Y(Math.min(b.o, b.c))
        return (
          <g key={b.t}>
            <line x1={X(i)} x2={X(i)} y1={Y(b.h)} y2={Y(b.l)} stroke={c} strokeWidth={1} />
            <rect
              x={X(i) - step * 0.32}
              y={y1}
              width={Math.max(1, step * 0.64)}
              height={Math.max(1, y2 - y1)}
              rx={1}
              fill={c}
            />
          </g>
        )
      })}
      {marks.map((i) => (
        <text key={i} x={X(i)} y={H - 6} fontSize={9} fill="var(--muted-foreground)">
          {clock(bars[i].t)}
        </text>
      ))}
      {tag(h.avg, BUY, true)}
      {tag(h.last, 'var(--foreground)', false)}
      {entry >= 0 && (
        <g>
          <circle cx={X(entry)} cy={Y(h.avg)} r={5} fill={BUY} stroke="var(--background)" strokeWidth={2} />
          <text x={X(entry)} y={Y(h.avg) + 17} textAnchor="middle" fontSize={9} fontWeight={700} fill={BUY}>
            {h.qty > 0 ? 'BUY' : 'SHORT'}
          </text>
        </g>
      )}
      {line('target', target, UP)}
      {line('stop', stop, DOWN)}
      {!bars.length && (
        <text x={(W - AX) / 2} y={H / 2} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
          No candles yet today
        </text>
      )}
    </svg>
  )
}
