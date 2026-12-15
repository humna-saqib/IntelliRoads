import React from 'react';
import KPICards from '../components/widgets/KPICards';
import SignalStatusGrid from '../components/widgets/SignalStatusGrid';
import CongestionAlerts from '../components/widgets/CongestionAlerts';
import DensityChart from '../components/widgets/DensityChart';
import OccupancyChart from '../components/widgets/OccupancyChart';
import VehicleClassChart from '../components/widgets/VehicleClassChart';
import VehicleTable from '../components/widgets/VehicleTable';
import EmergencyPriorityBanner from '../components/widgets/EmergencyPriorityBanner';
import ControlModePanel from '../components/widgets/ControlModePanel';

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Emergency vehicle indicator banner */}
      <EmergencyPriorityBanner />

      {/* Top row: KPI cards */}
      <KPICards />

      {/* Grid row 2: Signals (8 cols) and Control Mode & Congestion Alerts (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter-md items-stretch">
        <div className="xl:col-span-8 flex flex-col">
          <SignalStatusGrid />
        </div>
        <div className="xl:col-span-4 flex flex-col gap-gutter-md">
          <ControlModePanel />
          <div className="flex-1">
            <CongestionAlerts />
          </div>
        </div>
      </div>

      {/* Grid row 3: Density and Occupancy Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter-md items-stretch">
        <div className="xl:col-span-6">
          <DensityChart />
        </div>
        <div className="xl:col-span-6">
          <OccupancyChart />
        </div>
      </div>

      {/* Grid row 4: Class Distribution and Vehicle Table */}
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
