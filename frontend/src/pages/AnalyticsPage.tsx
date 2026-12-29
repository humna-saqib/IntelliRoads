import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { useTraffic } from '../context/TrafficContext';
import PageHeader from '../components/ui/PageHeader';
import Stats from '../components/ui/Stats';
import { primaryButton } from '../components/ui/buttons';
import SpeedDistribution from '../components/widgets/SpeedDistribution';
import DensityChart from '../components/widgets/DensityChart';
import OccupancyChart from '../components/widgets/OccupancyChart';
import VehicleClassChart from '../components/widgets/VehicleClassChart';
import VehicleTable from '../components/widgets/VehicleTable';
import TrafficEstimate from '../components/widgets/TrafficEstimate';

export default function AnalyticsPage() {
  const { kpis } = useTraffic();

  return (
    <div className="flex flex-col gap-gutter-xl">
      <PageHeader
        title="Analytics"
        note="Live speed, road use and vehicle types."
        action={
          <Link to="/reports" className={primaryButton}>
            <FileText size={20} aria-hidden="true" />
            Open reports
          </Link>
        }
      />

      <Stats
        items={[
          { label: 'Vehicles', value: kpis?.total_vehicles ?? '...' },
          { label: 'Average speed', value: kpis ? `${kpis.average_speed.toFixed(1)} m/s` : '...' },
          { label: 'Average wait', value: kpis ? `${kpis.average_wait_time.toFixed(1)} s` : '...' },
          { label: 'Congestion', value: kpis ? `${Math.round(kpis.congestion_percentage)}%` : '...' },
        ]}
      />

      <TrafficEstimate />

      <SpeedDistribution />

      <div className="grid grid-cols-1 items-start gap-gutter-md xl:grid-cols-2">
        <DensityChart />
        <OccupancyChart />
      </div>

      <div className="grid grid-cols-1 items-start gap-gutter-md xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-4">
          <VehicleClassChart />
        </div>
        <div className="min-w-0 xl:col-span-8">
          <VehicleTable />
        </div>
      </div>
    </div>
  );
}
