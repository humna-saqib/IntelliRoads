import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, Loader2, MessageCircle, SendHorizontal, WifiOff, X } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { askChat, fetchChatOptions } from '../../services/api';
import type { ChatOptions, ChatQuestion, ChatResult } from '../../types/chat';
import { field, primaryButton } from '../ui/buttons';
import ChatReply from './ChatReply';

const ASK_LIMIT_MS = 15_000;
const LOADING = 'Reading the live data';
const WHICH_JUNCTION = 'Which junction do you want to see?';

interface Entry {
  id: number;
  label: string;
  /** Missing while the user still has to pick a junction. */
  ask?: ChatQuestion;
  result?: ChatResult;
  error?: string;
}

// Shown under an answer. The words come from the ready questions of the server.
const FOLLOW_UPS: Record<string, string[]> = {
  traffic_now: ['busiest_junction', 'average_wait', 'last_alerts'],
  busiest_junction: ['junction_status', 'last_alerts', 'average_wait'],
  last_alerts: ['traffic_now', 'junction_status', 'summary'],
  average_wait: ['busiest_junction', 'junction_status', 'summary'],
  emergency_now: ['controller', 'traffic_now'],
  controller: ['emergency_now', 'traffic_now'],
  summary: ['traffic_now', 'last_alerts', 'busiest_junction'],
  junction_status: ['junction_status', 'busiest_junction', 'last_alerts'],
  vehicle_count: ['traffic_now', 'busiest_junction', 'emergency_now'],
};

function ChatButton({ label, busy, onClick }: { label: string; busy: boolean; onClick: () => void }) {
  return (
    // aria-disabled, not disabled, so the keyboard focus is not lost while an answer loads.
    <button
      type="button"
      aria-disabled={busy}
      onClick={busy ? undefined : onClick}
      className="btn-quiet min-h-[44px] rounded px-3 py-gutter-sm text-left text-label-lg aria-disabled:cursor-default aria-disabled:opacity-50"
    >
      {label}
    </button>
  );
}

/** The round button on every page and its chat panel. The history lives here, so signing out clears it. */
export default function TrafficAssistant() {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ChatOptions | null>(null);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  // A full screen sheet on phones, also when the phone is held sideways.
  const sheet = useMediaQuery('(max-width: 639px), (max-height: 479px)');

  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const lastEntry = useRef<HTMLLIElement>(null);
  const request = useRef<AbortController | null>(null);
  const nextId = useRef(1);

  const last = entries[entries.length - 1];
  const loading = (entry?: Entry) => Boolean(entry?.ask && !entry.result && !entry.error);
  const busy = entries.some(loading);

  const loadOptions = useCallback(() => {
    setOptionsFailed(false);
    fetchChatOptions().then(setOptions).catch(() => setOptionsFailed(true));
  }, []);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      request.current?.abort();
    };
  }, []);

  // Asked again on every opening and when the network returns, because free questions can come and go.
  useEffect(() => {
    if (open && online) loadOptions();
  }, [open, online, loadOptions]);

  // On phones it covers the page, so it is modal. On larger screens the page stays usable.
  useEffect(() => {
    const panel = dialog.current;
    if (!open || !panel) return;
    if (sheet) panel.showModal();
    else panel.show();
    // Not the text box on phones, because the keyboard would cover the ready questions.
    (sheet ? log : input).current?.focus();
    return () => panel.close();
  }, [open, sheet]);

  const close = () => {
    setOpen(false);
    // After the render, when the button can be seen again.
    requestAnimationFrame(() => opener.current?.focus());
  };

  // The newest question goes to the top, or as near to it as its answer allows.
  useEffect(() => {
    if (open && log.current && lastEntry.current) log.current.scrollTop = lastEntry.current.offsetTop - 16;
  }, [entries, open]);

  const send = async (entry: Entry, ask: ChatQuestion) => {
    const waiting: Entry = { ...entry, ask, result: undefined, error: undefined };
    setEntries((all) => [...all.filter((e) => e.ask && e.id !== entry.id), waiting]);
    const controller = new AbortController();
    request.current = controller;
    let late = false;
    const timer = window.setTimeout(() => {
      late = true;
      controller.abort();
    }, ASK_LIMIT_MS);
    const finish = (change: Partial<Entry>) =>
      setEntries((all) => all.map((e) => (e.id === entry.id ? { ...e, ...change } : e)));
    try {
      const result = await askChat(ask, controller.signal);
      finish({ result });
      // This reply may mean that the AI service has just stopped, or that it works again.
      if (result.source === 'ai' || result.status === 'unavailable') loadOptions();
    } catch (error) {
      if (controller.signal.aborted && !late) return; // signed out
      // fetch throws a TypeError when the server cannot be reached.
      const lost = error instanceof TypeError;
      finish({
        error: late
          ? 'The answer took too long. Please try again.'
          : lost ? 'The server cannot be reached. Please check your connection and try again.' : (error as Error).message,
      });
    } finally {
      window.clearTimeout(timer);
    }
  };

  const askNew = (label: string, ask: ChatQuestion) => send({ id: nextId.current++, label }, ask);

  // The pressed button may go away, so the focus moves to the conversation.
  const pickQuestion = ({ intent, label, needs_junction }: ChatOptions['questions'][number]) => {
    log.current?.focus({ preventScroll: true });
    if (needs_junction) setEntries((all) => [...all.filter((e) => e.ask), { id: nextId.current++, label }]);
    else askNew(label, { intent });
  };
  const pickJunction = (id: string, name: string) => {
    log.current?.focus({ preventScroll: true });
    askNew(`Traffic at ${name}`, { intent: 'junction_status', junction_id: id });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = text.trim();
    if (!question || busy) return;
    setText('');
    // On phones this closes the keyboard, which would cover the answer.
    if (sheet) log.current?.focus({ preventScroll: true });
    askNew(question, { question });
  };

  const questionButtons = (questions: ChatOptions['questions']) => (
    <div className="flex flex-wrap gap-gutter-sm">
      {questions.map((q) => (
        <ChatButton key={q.intent} label={q.label} busy={busy} onClick={() => pickQuestion(q)} />
      ))}
    </div>
  );
  const junctionButtons = (
    <div className="flex flex-wrap gap-gutter-sm">
      {options?.junctions.map(({ id, name }) => (
        <ChatButton key={id} label={name} busy={busy} onClick={() => pickJunction(id, name)} />
      ))}
    </div>
  );

  const nextSteps = (entry: Entry) => {
    if (!options) return null;
    if (!entry.ask || entry.result?.status === 'need_junction') return junctionButtons;
    if (!entry.result) return null;
    if (entry.result.show_questions) return questionButtons(options.questions);
    const follow = FOLLOW_UPS[entry.result.answers[0]?.intent] ?? [];
    return questionButtons(follow.flatMap((intent) => options.questions.filter((q) => q.intent === intent)));
  };

  const spoken = !last ? '' : !last.ask ? WHICH_JUNCTION : last.error ?? last.result?.reply ?? LOADING;

  return (
    <>
      <button
        ref={opener}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Open traffic assistant"
        title="Traffic assistant"
        // On phones it stands beside the bottom navigation, so it never covers a page.
        className={`btn-main fixed bottom-3 right-gutter-sm z-20 flex h-14 w-14 items-center justify-center rounded-full shadow-card max-[359px]:bottom-gutter-md max-[359px]:h-12 max-[359px]:w-12 lg:bottom-gutter-md lg:right-gutter-md ${open ? 'invisible' : ''}`}
      >
        <MessageCircle size={24} aria-hidden="true" />
      </button>

      {open && (
        <dialog
          ref={dialog}
          aria-labelledby="assistant-title"
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            close();
          }}
          className={`enter fixed z-20 flex-col bg-surface-container p-0 text-body-md text-on-surface open:flex ${
            sheet
              ? 'inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none'
              : 'inset-auto bottom-[88px] right-gutter-md m-0 h-[640px] max-h-[calc(100dvh-184px)] w-[416px] rounded-xl border border-outline-variant shadow-card lg:bottom-gutter-md lg:max-h-[calc(100dvh-112px)]'
          }`}
        >
          <header className="flex shrink-0 items-start justify-between gap-gutter-md border-b border-outline-variant py-gutter-sm pl-gutter-md pr-gutter-sm">
            <div>
              <h2 id="assistant-title" className="text-headline-sm">Traffic assistant</h2>
              <p className="text-on-surface-variant">Live simulation data. Read only.</p>
            </div>
            <button type="button" onClick={close} aria-label="Close traffic assistant" title="Close" className="ghost inline-flex h-11 w-11 shrink-0 items-center justify-center">
              <X size={20} aria-hidden="true" />
            </button>
          </header>

          <div
            ref={log}
            tabIndex={0}
            role="region"
            aria-label="Conversation"
            aria-busy={busy}
            className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-gutter-md focus-visible:-outline-offset-2"
          >
            <p>Hello. I answer from the live simulation. I can only read data, so I cannot change the lights or any setting.</p>
            <div className="mt-gutter-md">
              {options ? (
                questionButtons(options.questions)
              ) : optionsFailed ? (
                <div role="alert">
                  <p className="mb-gutter-sm">The ready questions could not be loaded.</p>
                  <ChatButton label="Load again" busy={false} onClick={() => {
                    log.current?.focus({ preventScroll: true });
                    loadOptions();
                  }} />
                </div>
              ) : (
                <p role="status" className="flex items-center gap-gutter-sm text-on-surface-variant">
                  <Loader2 size={20} aria-hidden="true" className="animate-spin" /> Loading the ready questions
                </p>
              )}
            </div>

            <ol className="flex flex-col gap-gutter-lg empty:hidden [&:not(:empty)]:mt-gutter-lg">
              {entries.map((entry) => (
                <li key={entry.id} ref={entry === last ? lastEntry : undefined} className="flex flex-col gap-gutter-md">
                  <p className="max-w-[85%] self-end rounded-lg bg-surface-container-high px-3 py-gutter-sm [overflow-wrap:anywhere]">
                    <span className="sr-only">You asked: </span>{entry.label}
                  </p>
                  {!entry.ask && <p>{WHICH_JUNCTION}</p>}
                  {loading(entry) && (
                    <p className="flex items-center gap-gutter-sm text-on-surface-variant">
                      <Loader2 size={20} aria-hidden="true" className="animate-spin" /> {LOADING}
                    </p>
                  )}
                  {entry.error && (
                    <div>
                      <p className="flex gap-gutter-sm text-status-high-text">
                        <AlertTriangle size={20} aria-hidden="true" className="mt-0.5 shrink-0" /> {entry.error}
                      </p>
                      <div className="mt-gutter-sm">
                        <ChatButton label="Try again" busy={busy} onClick={() => {
                          log.current?.focus({ preventScroll: true });
                          if (entry.ask) send(entry, entry.ask);
                        }} />
                      </div>
                    </div>
                  )}
                  {entry.result && <ChatReply result={entry.result} />}
                  {entry === last && nextSteps(entry)}
                </li>
              ))}
            </ol>
          </div>
          <p aria-live="polite" className="sr-only">{spoken}</p>

          <form onSubmit={submit} className="shrink-0 border-t border-outline-variant p-gutter-md">
            {!online ? (
              <p role="status" className="mb-gutter-sm flex gap-gutter-sm">
                <WifiOff size={20} aria-hidden="true" className="mt-0.5 shrink-0" /> You are offline. Questions work again when the network is back.
              </p>
            ) : options && !options.free_questions && (
              <p role="status" className="mb-gutter-sm text-on-surface-variant">
                Free questions are not available now. Ready questions and simple words still work.
              </p>
            )}
            <div className="flex gap-gutter-sm">
              <label htmlFor="assistant-question" className="sr-only">Your question about traffic</label>
              <input
                ref={input}
                id="assistant-question"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={options?.max_question_length ?? 300}
                placeholder="Ask about traffic"
                autoComplete="off"
                enterKeyHint="send"
                className={`${field} min-w-0 flex-1`}
              />
              <button type="submit" aria-disabled={busy || !text.trim()} aria-label="Send question" title="Send" className={`${primaryButton} w-12 shrink-0 !px-0 aria-disabled:opacity-50`}>
                <SendHorizontal size={20} aria-hidden="true" />
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
