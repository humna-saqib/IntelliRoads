import React from 'react';
import { useTraffic } from '../context/TrafficContext';
import IntersectionMap from '../components/widgets/IntersectionMap';
import Card from '../components/ui/Card';
import Badge from '../components/ui/Badge';
import { Info, TrafficCone } from 'lucide-react';

export default function MapPage() {
  const { intersections } = useTraffic();

  const getSignalColorClass = (signal: string) => {
    switch (signal?.toUpperCase()) {
      case 'GREEN': return 'text-status-low-text font-semibold';
      case 'YELLOW': return 'text-status-medium-text font-semibold';
      case 'RED': return 'text-status-high-text font-semibold';
      default: return 'text-on-surface-variant';
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter-md">
      {/* Intersection Map Widget takes 2/3 width */}
      <div className="xl:col-span-8">
        <IntersectionMap />
      </div>

      {/* Side Panel for Intersection Details takes 1/3 width */}
      <div className="xl:col-span-4 space-y-gutter-md">
        <Card
          title="Intersection Directory"
          subtitle="Monitored junctions status details"
          icon={<TrafficCone size={18} />}
        >
          <div className="space-y-gutter-sm mt-1">
            {intersections.map((intersection) => (
              <article
                key={intersection.id}
                className="p-gutter-md rounded-md bg-surface-container-high/55 border border-on-surface/10 space-y-2 hover:border-on-surface/20 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-title text-title-md text-on-surface">{intersection.name}</h3>
                  <Badge
                    label={intersection.congestion_status}
                    variant={intersection.congestion_status === 'CONGESTED' ? 'danger' : 'success'}
                    size="sm"
                  />
                </div>

                <div className="border-t border-outline-variant/60 my-2" />

                <div className="grid grid-cols-2 gap-2 text-label-sm text-on-surface-variant">
                  <div>
                    Signal state: <span className={getSignalColorClass(intersection.signal)}>{intersection.signal}</span>
                  </div>
                  <div>
                    Vehicles: <span className="font-semibold text-on-surface tabular-nums">{intersection.vehicle_count}</span>
                  </div>
                  <div className="col-span-2">
                    Density: <span className="font-semibold text-on-surface tabular-nums">{intersection.density} veh/km</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </Card>

        <Card
          title="Junction Control Information"
          icon={<Info size={18} />}
        >
          <div className="font-body text-label-sm text-on-surface-variant space-y-2 leading-relaxed">
            <p>
              IntelliRoads employs a rule-based adaptive controller that modifies signal timing according to local lane densities.
            </p>
            <p className="font-semibold text-on-surface">
              Control Rules:
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>Low Density (&lt;20 veh/km): <span className="text-status-low-text font-semibold">20s green phase</span></li>
              <li>Medium Density (20-40 veh/km): <span className="text-status-medium-text font-semibold">35s green phase</span></li>
              <li>High Density (&gt;40 veh/km): <span className="text-status-high-text font-semibold">55s green phase</span></li>
            </ul>
          </div>
        </Card>
      </div>
    </div>
  );
}
