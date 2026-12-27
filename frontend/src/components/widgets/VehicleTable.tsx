import { useTraffic } from '../../context/TrafficContext';
import { laneName } from '../../utils/labels';
import Card from '../ui/Card';
import StateMessage from '../ui/StateMessage';

function speedState(speed: number) {
  if (speed < 2) return { label: 'Waiting', dot: 'bg-status-high', text: 'text-status-high-text' };
  if (speed < 8) return { label: 'Slow', dot: 'bg-status-medium', text: 'text-status-medium-text' };
  return { label: 'Moving', dot: 'bg-status-low', text: 'text-status-low-text' };
}

const shortId = (id: string) => (id.length > 8 ? `${id.slice(0, 8)}…` : id);

/** The server sends the type in capitals, for example "CAR". */
const typeName = (type: string) => type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();

function Status({ speed }: { speed: number }) {
  const state = speedState(speed);
  return (
    <span className={`inline-flex items-center gap-gutter-sm whitespace-nowrap font-semibold ${state.text}`}>
      <span aria-hidden="true" className={`h-3 w-3 rounded-full ${state.dot}`} />
      {state.label}
    </span>
  );
}

export default function VehicleTable() {
  const { vehicles, isLoading, connectionStatus } = useTraffic();
  const rows = vehicles.slice(0, 15);

  return (
    <Card title="Live vehicles" subtitle={`Showing ${rows.length} of ${vehicles.length} tracked vehicles`}>
      {rows.length === 0 ? (
        isLoading ? (
          <StateMessage kind="loading">Loading vehicles</StateMessage>
        ) : connectionStatus === 'error' ? (
          <StateMessage kind="error">Could not load vehicles</StateMessage>
        ) : (
          <StateMessage kind="empty">No vehicles on the road yet</StateMessage>
        )
      ) : (
        <>
          <ul className="md:hidden">
            {rows.map((v) => (
              <li key={v.vehicle_id} className="border-t border-outline-variant py-gutter-sm">
                <div className="flex justify-between gap-gutter-md">
                  <span className="font-semibold">
                    {typeName(v.vehicle_type)} <span title={v.vehicle_id}>{shortId(v.vehicle_id)}</span>
                  </span>
                  <Status speed={v.speed} />
                </div>
                <dl className="text-label-sm">
                  {[
                    ['Speed', `${v.speed.toFixed(1)} m/s`],
                    ['Lane', laneName(v.lane_id)],
                    ['Road', laneName(v.road_id)],
                  ].map(([term, value]) => (
                    <div key={term} className="flex justify-between gap-gutter-md">
                      <dt className="text-on-surface-variant">{term}</dt>
                      <dd className="min-w-0 break-words text-right">{value}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-label-sm">
              <thead>
                <tr className="border-b border-outline-variant">
                  {['ID', 'Type', 'Speed', 'Lane', 'Road', 'Status'].map((h) => (
                    <th key={h} scope="col" className="px-gutter-sm py-gutter-sm font-semibold text-on-surface-variant">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => (
                  <tr key={v.vehicle_id} className="border-b border-outline-variant last:border-b-0 hover:bg-on-surface/5">
                    <td className="whitespace-nowrap px-gutter-sm py-gutter-sm" title={v.vehicle_id}>{shortId(v.vehicle_id)}</td>
                    <td className="px-gutter-sm py-gutter-sm">{typeName(v.vehicle_type)}</td>
                    <td className="whitespace-nowrap px-gutter-sm py-gutter-sm tabular-nums">{v.speed.toFixed(1)} m/s</td>
                    <td className="px-gutter-sm py-gutter-sm">{laneName(v.lane_id)}</td>
                    <td className="px-gutter-sm py-gutter-sm">{laneName(v.road_id)}</td>
                    <td className="px-gutter-sm py-gutter-sm"><Status speed={v.speed} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
