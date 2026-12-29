import { useCallback, useEffect, useRef, useState } from 'react';
import { MonitorPlay, X } from 'lucide-react';
import clsx from 'clsx';
import { fetchSumoFrame } from '../../services/api';
import { quietButton } from '../ui/buttons';
import StateMessage from '../ui/StateMessage';

const FIRST_PICTURE_LIMIT_MS = 20_000;

type State =
  | { kind: 'loading' }
  | { kind: 'live'; url: string; under?: string } // under: the picture before, for the cross fade
  | { kind: 'unavailable'; message: string }
  | { kind: 'error' };

/** The picture itself. Mounted only while the view is open, so the server stops taking pictures on close. */
function LivePicture() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let timer = 0;
    let after = '0'; // the newest picture asked for so far
    let shown = 0;
    let since = Date.now();
    let last: Promise<unknown> = Promise.resolve(); // the picture being downloaded
    const urls: string[] = [];
    const controller = new AbortController();
    setState({ kind: 'loading' });
    const failed = () => {
      if (!controller.signal.aborted) setState({ kind: 'error' });
      controller.abort();
    };

    const show = async (id: string | null, image: Promise<Blob>) => {
      const url = URL.createObjectURL(await image);
      urls.push(url);
      // Decoded first, so the fade does not start on an empty picture.
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      if (controller.signal.aborted || Number(id) < shown) return;
      shown = Number(id);
      since = Date.now();
      setState((old) => ({ kind: 'live', url, under: old.kind === 'live' ? old.url : undefined }));
      // The one under it is still needed for the fade.
      while (urls.length > 3) URL.revokeObjectURL(urls.shift() as string);
    };

    // The server answers when it has a new picture, so the next request goes out as soon as an answer
    // starts. That one can wait there while this picture downloads: two requests at most.
    const next = async () => {
      // A hidden tab asks for nothing.
      if (document.hidden) {
        since = Date.now();
        timer = window.setTimeout(next, 1000);
        return;
      }
      try {
        const asked = Date.now();
        const result = await fetchSumoFrame(after, controller.signal);
        if (controller.signal.aborted) return;
        if ('unavailable' in result) {
          setState({ kind: 'unavailable', message: result.unavailable });
          controller.abort();
          return;
        }
        if (result.image) {
          const before = last;
          last = show(result.id, result.image).catch(failed);
          after = result.id ?? after;
          await before;
        } else if (Date.now() - since > FIRST_PICTURE_LIMIT_MS) {
          failed();
          return;
        }
        // At once after a picture. Otherwise at most once a second.
        const wait = result.image && result.id ? 0 : Math.max(0, 1000 - (Date.now() - asked));
        if (!controller.signal.aborted) timer = window.setTimeout(next, wait);
      } catch {
        failed();
      }
    };
    next();

    return () => {
      controller.abort();
      window.clearTimeout(timer);
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [attempt]);

  const retry = (
    <button type="button" className={quietButton} onClick={() => setAttempt((n) => n + 1)}>
      Try again
    </button>
  );

  if (state.kind === 'loading') return <StateMessage kind="loading">Loading the picture</StateMessage>;
  if (state.kind === 'unavailable') return <StateMessage kind="empty" action={retry}>{state.message}</StateMessage>;
  if (state.kind === 'error') return <StateMessage kind="error" action={retry}>The picture could not be loaded.</StateMessage>;
  return (
    <figure className="flex min-h-0 flex-1 flex-col gap-gutter-sm">
      <div className="relative min-h-0 w-full flex-1">
        {state.under && <img key={state.under} src={state.under} alt="" className="absolute inset-0 h-full w-full object-contain" />}
        <img
          key={state.url}
          src={state.url}
          alt="SUMO simulator picture of the four junctions with their vehicles and signal colours"
          className={clsx('absolute inset-0 h-full w-full object-contain', state.under && 'fade')}
        />
      </div>
      <figcaption role="status" className="flex items-center justify-center gap-gutter-sm text-label-lg">
        <span className="h-3 w-3 rounded-full bg-status-low" />
        Live
      </figcaption>
    </figure>
  );
}

export default function SumoViewButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useCallback(() => dialog.current?.close(), []);

  // showModal keeps the focus inside, closes on Escape and returns the focus afterwards.
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  return (
    <>
      <button type="button" className={clsx(quietButton, className)} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Open SUMO view">
        <MonitorPlay size={20} aria-hidden="true" />
        <span><span className="xl:max-[1399px]:hidden">Open </span>SUMO view</span>
      </button>
      {open && (
        <dialog
          ref={dialog}
          onClose={() => setOpen(false)}
          onClick={(e) => e.target === dialog.current && close()}
          aria-labelledby="sumo-view-title"
          className="m-auto h-[100dvh] max-h-none w-full max-w-none bg-surface-container p-0 text-on-surface backdrop:bg-black/60 sm:h-[92dvh] sm:w-[min(92vw,860px)] sm:rounded-xl sm:border sm:border-outline-variant"
        >
          <div className="flex h-full flex-col gap-gutter-md p-gutter-md">
            <header className="flex items-start justify-between gap-gutter-md">
              <div>
                <h2 id="sumo-view-title" className="text-headline-md">SUMO view</h2>
                <p className="text-label-sm text-on-surface-variant">The simulator's own picture of the live traffic. View only.</p>
              </div>
              <button type="button" onClick={close} aria-label="Close" title="Close" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-on-surface/10">
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            <div className="flex min-h-0 flex-1 flex-col justify-center">
              <LivePicture />
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
