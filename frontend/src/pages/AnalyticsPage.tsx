import React from 'react';
import SpeedDistribution from '../components/widgets/SpeedDistribution';
import DensityChart from '../components/widgets/DensityChart';
import OccupancyChart from '../components/widgets/OccupancyChart';
import VehicleClassChart from '../components/widgets/VehicleClassChart';
import VehicleTable from '../components/widgets/VehicleTable';

export default function AnalyticsPage() {
  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Top: Speed timeline distribution */}
      <SpeedDistribution />

      {/* Middle: Lane density and occupancy distribution */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter-md items-stretch">
        <div className="xl:col-span-6">
          <DensityChart />
        </div>
        <div className="xl:col-span-6">
          <OccupancyChart />
        </div>
      </div>

      {/* Bottom: Side-by-side vehicle breakdown and active list */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter-md items-stretch">
        <div className="xl:col-span-4">
          <VehicleClassChart />
        </div>
        <div className="xl:col-span-8">
          <VehicleTable />
        </div>
      </div>
    </div>
  );
}
