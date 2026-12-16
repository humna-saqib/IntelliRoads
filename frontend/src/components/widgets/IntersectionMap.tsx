import React, { useState, useRef } from 'react';
import { useTraffic } from '../../context/TrafficContext';
import Card from '../ui/Card';
import { Map, Info } from 'lucide-react';
import type { IntersectionData, VehicleData } from '../../types/traffic';

const JUNCTION_SHORT_NAMES: Record<string, string> = {
  junctionA: 'Northwest Square',
  junctionB: 'Northeast Plaza',
  junctionC: 'Southeast Gateway',
  junctionD: 'Southwest Crossing',
};

export default function IntersectionMap() {
  const { intersections, vehicles } = useTraffic();
  const [hoveredJunction, setHoveredJunction] = useState<IntersectionData | null>(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  const junctionCoords: Record<string, { x: number; y: number }> = {
    junctionA: { x: 120, y: 120 },
    junctionB: { x: 280, y: 120 },
    junctionC: { x: 280, y: 280 },
    junctionD: { x: 120, y: 280 },
  };

  const getSignalColor = (signal: string) => {
    switch (signal?.toUpperCase()) {
      case 'GREEN': return '#22C55E';
      case 'YELLOW': return '#F59E0B';
      case 'RED': return '#EF4444';
      default: return '#A1A1AA';
    }
  };

  const handleJunctionHover = (e: React.MouseEvent, junction: IntersectionData) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setHoveredJunction(junction);
    setTooltipPos({
      x: Math.min(Math.max(e.clientX - rect.left + 15, 10), rect.width - 160),
      y: Math.min(Math.max(e.clientY - rect.top + 15, 10), rect.height - 140),
    });
  };

  const getVehicleCoords = (v: VehicleData) => {
    const posX = typeof v.position_x === 'number' ? v.position_x : 0;
    const posY = typeof v.position_y === 'number' ? v.position_y : 0;

    let x = (posX + 500) * 0.4;
    let y = (500 - posY) * 0.4;

    x = Math.min(Math.max(x, 5), 395);
    y = Math.min(Math.max(y, 5), 395);

    const lane = (v.lane_id || '').toLowerCase();
    const isEven = v.vehicle_id.charCodeAt(v.vehicle_id.length - 1) % 2 === 0;
    const offsetVal = isEven ? 3 : -3;

    if (lane.includes('a') || lane.includes('d')) {
      y += offsetVal;
    } else if (lane.includes('b') || lane.includes('c')) {
      x += offsetVal;
    }

    return { x, y };
  };

  const getVehicleColor = (type: string) => {
    switch (type?.toLowerCase()) {
      case 'car': return '#34D399';
      case 'motorcycle': return '#6EE7B7';
      case 'bus': return '#F59E0B';
      case 'emergency': return '#EF4444';
      default: return '#A1A1AA';
    }
  };

  const getDensityColor = (density: number) => {
    if (density < 20) {
      return {
        ring: '#22C55E',
        glow: 'rgba(34, 197, 94, 0.3)',
        label: 'Free Flow'
      };
    } else if (density < 40) {
      return {
        ring: '#F59E0B',
        glow: 'rgba(245, 158, 11, 0.3)',
        label: 'Congested'
      };
    } else {
      return {
        ring: '#EF4444',
        glow: 'rgba(239, 68, 68, 0.3)',
        label: 'Severe'
      };
    }
  };

  return (
    <Card
      title="Interactive Intersection Map"
      subtitle="Live traffic network simulation view"
      icon={<Map size={18} />}
      className="relative"
    >
      <div
        ref={containerRef}
        className="relative border border-on-surface/15 rounded-md overflow-hidden bg-surface-container-low/75 backdrop-blur-md aspect-square max-w-[440px] mx-auto"
      >
        <div
          className="absolute inset-0 opacity-[0.04] pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(circle, #F4F4F5 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />

        <svg viewBox="0 0 400 400" className="w-full h-full" role="img" aria-label="2 by 2 traffic network simulation map">
          <defs>
            <style>{`
              @keyframes density-pulse {
                0%, 100% { opacity: 0.5; }
                50% { opacity: 1; }
              }
              .pulse-animation { animation: density-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
            `}</style>
            <radialGradient id="glow-green" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#22C55E" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#22C55E" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="glow-orange" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="glow-red" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#EF4444" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Roads */}
          <line x1="0" y1="120" x2="400" y2="120" stroke="#2E333A" strokeWidth="24" strokeLinecap="round" />
          <line x1="0" y1="120" x2="400" y2="120" stroke="#52525B" strokeWidth="1" strokeDasharray="6,6" />

          <line x1="0" y1="280" x2="400" y2="280" stroke="#2E333A" strokeWidth="24" strokeLinecap="round" />
          <line x1="0" y1="280" x2="400" y2="280" stroke="#52525B" strokeWidth="1" strokeDasharray="6,6" />

          <line x1="120" y1="0" x2="120" y2="400" stroke="#2E333A" strokeWidth="24" strokeLinecap="round" />
          <line x1="120" y1="0" x2="120" y2="400" stroke="#52525B" strokeWidth="1" strokeDasharray="6,6" />

          <line x1="280" y1="0" x2="280" y2="400" stroke="#2E333A" strokeWidth="24" strokeLinecap="round" />
          <line x1="280" y1="0" x2="280" y2="400" stroke="#52525B" strokeWidth="1" strokeDasharray="6,6" />

          {/* Intersections (Junctions) */}
          {intersections.map((junction) => {
            const coords = junctionCoords[junction.id];
            if (!coords) return null;
            const signalColor = getSignalColor(junction.signal);
            const densityInfo = getDensityColor(junction.density);
            const isHighDensity = junction.density >= 40;

            let gradientId = 'glow-green';
            if (junction.density < 20) {
              gradientId = 'glow-green';
            } else if (junction.density < 40) {
              gradientId = 'glow-orange';
            } else {
              gradientId = 'glow-red';
            }

            return (
              <g
                key={junction.id}
                className="cursor-pointer"
                onMouseEnter={(e) => handleJunctionHover(e, junction)}
                onMouseMove={(e) => handleJunctionHover(e, junction)}
                onMouseLeave={() => setHoveredJunction(null)}
                onClick={(e) => handleJunctionHover(e, junction)}
              >
                <circle
                  cx={coords.x}
                  cy={coords.y}
                  r="32"
                  fill="transparent"
                  pointerEvents="all"
                />

                <circle
                  cx={coords.x}
                  cy={coords.y}
                  r="26"
                  fill={`url(#${gradientId})`}
                  className="pointer-events-none"
                />

                {isHighDensity && (
                  <circle
                    cx={coords.x}
                    cy={coords.y}
                    r="22"
                    fill="none"
                    stroke={densityInfo.ring}
                    strokeWidth="2"
                    className="pulse-animation"
                    opacity="0.5"
                    style={{ transformOrigin: `${coords.x}px ${coords.y}px` }}
                  />
                )}

                <circle
                  cx={coords.x}
                  cy={coords.y}
                  r="16"
                  fill="#1C1F23"
                  stroke={densityInfo.ring}
                  strokeWidth="2.5"
                  className="transition-all duration-300 pointer-events-none"
                />

                <circle
                  cx={coords.x}
                  cy={coords.y}
                  r="6"
                  fill={signalColor}
                  className="pointer-events-none transition-colors duration-300"
                  style={{
                    filter: `drop-shadow(0 0 6px ${signalColor})`
                  }}
                />

                <text
                  x={coords.x}
                  y={coords.y - 22}
                  fill="#F4F4F5"
                  fontSize="11"
                  fontWeight="600"
                  textAnchor="middle"
                  className="pointer-events-none select-none"
                >
                  {JUNCTION_SHORT_NAMES[junction.id] || junction.id}
                </text>
              </g>
            );
          })}

          {/* Live Vehicle Dots */}
          {vehicles.map((v) => {
            const coords = getVehicleCoords(v);
            const color = getVehicleColor(v.vehicle_type);
            return (
              <circle
                key={v.vehicle_id}
                cx={coords.x}
                cy={coords.y}
                r="4"
                fill={color}
                className="pointer-events-none"
                style={{
                  filter: `drop-shadow(0 0 2px ${color})`,
                  transition: 'cx 0.9s linear, cy 0.9s linear'
                }}
              >
                <title>{`${v.vehicle_id} (${v.vehicle_type}): ${v.speed} m/s`}</title>
              </circle>
            );
          })}
        </svg>

        {/* Hover Tooltip Overlay */}
        {hoveredJunction && (
          <div
            className="absolute z-50 p-3 rounded-md border border-on-surface/15 bg-surface-container/90 backdrop-blur-xl glass-card text-label-sm space-y-1.5 text-on-surface pointer-events-none min-w-[165px]"
            style={{ left: `${tooltipPos.x}px`, top: `${tooltipPos.y}px` }}
          >
            <div className="flex items-center gap-1.5 font-semibold text-on-surface">
              <Info className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>{hoveredJunction.name || JUNCTION_SHORT_NAMES[hoveredJunction.id] || hoveredJunction.id}</span>
            </div>
            <div className="border-t border-outline-variant/60 my-1" />
            <div className="flex justify-between items-center gap-3">
              <span className="text-on-surface-variant">Signal:</span>
              <span className="font-semibold" style={{ color: getSignalColor(hoveredJunction.signal) }}>{hoveredJunction.signal}</span>
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-on-surface-variant">Density:</span>
              <span className="font-semibold text-on-surface tabular-nums">{Number(hoveredJunction.density || 0).toFixed(1)} veh/km</span>
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-on-surface-variant">Status:</span>
              <span className={`font-semibold px-2 py-0.5 rounded-full text-label-sm ${
                hoveredJunction.density < 20
                  ? 'bg-status-low/20 text-status-low-text'
                  : hoveredJunction.density < 40
                    ? 'bg-status-medium/20 text-status-medium-text'
                    : 'bg-status-high/20 text-status-high-text'
              }`}>
                {hoveredJunction.density < 20 ? 'Free Flow' : hoveredJunction.density < 40 ? 'Congested' : 'Severe'}
              </span>
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-on-surface-variant">Vehicles:</span>
              <span className="font-semibold text-on-surface tabular-nums">{hoveredJunction.vehicle_count}</span>
            </div>
          </div>
        )}
      </div>

      {/* Map Legend */}
      <div className="flex flex-wrap items-center justify-center gap-gutter-md mt-gutter-md text-label-sm text-on-surface-variant border-t border-outline-variant/60 pt-3">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-primary" />
          <span>Car</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-accent-soft" />
          <span>Motorcycle</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-status-medium" />
          <span>Bus</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-status-high" />
          <span>Emergency</span>
        </div>

        <div className="w-full h-px bg-outline-variant/50 my-0.5" />

        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-status-low bg-surface-container" />
          <span>Green - Free Flow (&lt;20 v/km)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-status-medium bg-surface-container" />
          <span>Amber - Congested (20-40 v/km)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-status-high bg-surface-container" />
          <span>Red - Severe (&gt;40 v/km)</span>
        </div>
      </div>
    </Card>
  );
}
