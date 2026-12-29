import { AlertTriangle } from 'lucide-react';
import type { ChatAlert, ChatAnswer, ChatResult } from '../../types/chat';

/** Local time, with the date when it is not today. */
function clock(seconds: number) {
  const date = new Date(seconds * 1000);
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString([], {
    ...(today ? {} : { month: 'short', day: 'numeric' }),
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function Alert({ alert }: { alert: ChatAlert }) {
  const end = alert.active ? 'Active now' : alert.cleared_at ? `Cleared ${clock(alert.cleared_at)}` : 'Not active';
  return (
    <li className="border-t border-outline-variant py-gutter-sm">
      <p className="font-bold">{alert.junction}{alert.direction && `, ${alert.direction}`}</p>
      <p>{alert.density.toFixed(1)} vehicles per km, limit {alert.limit}</p>
      <p className="text-on-surface-variant">
        Started {clock(alert.started_at)}.{' '}
        <span className={alert.active ? 'font-bold text-status-high-text' : undefined}>{end}</span>
      </p>
    </li>
  );
}

function Answer({ answer, titled }: { answer: ChatAnswer; titled: boolean }) {
  return (
    <div>
      {titled && <p className="font-bold">{answer.title}</p>}
      <p className={answer.ok ? undefined : 'flex gap-gutter-sm'}>
        {!answer.ok && <AlertTriangle size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-status-medium-text" />}
        {answer.text}
      </p>
      {/* One or two values are already clear from the sentence. */}
      {answer.facts.length > 2 && (
        <dl className="mt-gutter-sm">
          {answer.facts.map(({ label, value }) => (
            <div key={label} className="flex justify-between gap-gutter-md border-t border-outline-variant py-gutter-xs">
              <dt className="text-on-surface-variant">{label}</dt>
              <dd className="text-right font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {answer.items.length > 0 && (
        <ul className="mt-gutter-sm tabular-nums">
          {answer.items.map((alert) => <Alert key={`${alert.lane_id} ${alert.started_at}`} alert={alert} />)}
        </ul>
      )}
      {answer.data_time !== null && (
        <p className="mt-gutter-xs tabular-nums text-on-surface-variant">Data time {clock(answer.data_time)}</p>
      )}
    </div>
  );
}

/** One reply of the server. Every word and number in it was written by the server. */
export default function ChatReply({ result }: { result: ChatResult }) {
  const { answers, reply, source } = result;
  // The reply is all answer texts and then, for some questions, one more sentence such as "I can only read".
  const extra = reply.slice(answers.map((a) => a.text).join(' ').length).trim();
  // The titles show how the question was understood.
  const titled = source === 'ai' || answers.length > 1;
  return (
    <div className="flex flex-col gap-gutter-md">
      {answers.map((answer, i) => <Answer key={i} answer={answer} titled={titled} />)}
      {extra && <p>{extra}</p>}
    </div>
  );
}
