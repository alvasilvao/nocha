// One thing on the calendar, opened in place (?open=<id> on /calendar), as a thread opens in its
// channel: phone, the whole screen over the calendar (‹ or a swipe right closes it, back where it
// was); a mid-size screen, a sheet on the right; wide, a pane right of the calendar.
// A to-do opens smaller: on a phone a sheet from the bottom over the calendar (swipe it down, or tap
// the calendar, to close), and anywhere first as what it is (when, its notification, its note), with
// its editor (TodoEditor, as on To-do and in notes) a tap away. A post or reminder shows its text; a
// daily note the whole note, to read and write in (as in the note pane beside a page); a scheduled
// run when it comes again.
// Opening and closing: routes/calendar.tsx.
import {
  Bell,
  BellOff,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquare,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { NoteBody, STATUS_TEXT, useNoteSession } from "#/components/NoteSession";
import { Button } from "#/components/ui/button";
import { getCalendarPost } from "#/functions/calendar";
import { getNote } from "#/functions/notes";
import type { NoteView } from "#/functions/notes";
import {
  TodoEditor,
  useDefaultRemind,
  useServerTodo,
} from "#/components/TodoEditor";
import type { CalItem } from "#/functions/calendar";
import { useInstantDone } from "#/hooks/use-instant-done";
import { hm } from "#/lib/dates";
import { plainLinks } from "#/lib/note-links";
import { haptic } from "#/lib/haptics";
import { hhmm, remindLabel } from "#/lib/todo-fields";
import { SWIPE_EASE } from "#/lib/swipe";
import { useSwipeToClose } from "#/hooks/use-swipe-to-close";
import { isNarrow, prefersReducedMotion } from "#/lib/viewport";
import { cn } from "#/lib/utils";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const KIND_LABEL: Record<CalItem["kind"], string> = {
  note: "Daily note",
  todo: "To-do",
  reminder: "Reminder",
  post: "Post",
  job: "Scheduled run",
  event: "Event",
};

const parseDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const longDay = (day: string) => {
  const d = parseDay(day);
  return `${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

/** Slides in on a phone: from the right, as a page does; a sheet from the bottom. */
function useSlideIn(el: React.RefObject<HTMLElement | null>, sheet: boolean) {
  useLayoutEffect(() => {
    if (!el.current || !isNarrow() || prefersReducedMotion()) return;
    el.current.animate(
      [
        { transform: sheet ? "translateY(100%)" : "translateX(100%)" },
        { transform: "none" },
      ],
      { duration: 320, easing: SWIPE_EASE },
    );
  }, [el, sheet]);
}

/** Phone sheet: dragged down by its top, it follows the finger; let go far enough (or flick) and it closes. */
function useDragDown(
  handle: React.RefObject<HTMLElement | null>,
  box: React.RefObject<HTMLElement | null>,
  close: () => void,
) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const h = handle.current;
    if (!h) return;
    let y0 = 0;
    let dy = 0;
    let t0 = 0;
    let on = false;
    const down = (e: PointerEvent) => {
      if (!isNarrow() || (e.target as Element).closest("button")) return;
      on = true;
      y0 = e.clientY;
      dy = 0;
      t0 = performance.now();
      h.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!on || !box.current) return;
      dy = Math.max(0, e.clientY - y0);
      box.current.style.transform = `translateY(${dy}px)`;
    };
    const up = () => {
      if (!on || !box.current) return;
      on = false;
      const node = box.current;
      const fast = dy / Math.max(1, performance.now() - t0) > 0.5;
      if (dy > node.offsetHeight * 0.3 || (fast && dy > 30)) latest.current();
      else {
        node.style.transform = "";
        node.animate(
          [{ transform: `translateY(${dy}px)` }, { transform: "none" }],
          { duration: 200, easing: SWIPE_EASE },
        );
      }
    };
    h.addEventListener("pointerdown", down);
    h.addEventListener("pointermove", move);
    h.addEventListener("pointerup", up);
    h.addEventListener("pointercancel", up);
    return () => {
      h.removeEventListener("pointerdown", down);
      h.removeEventListener("pointermove", move);
      h.removeEventListener("pointerup", up);
      h.removeEventListener("pointercancel", up);
    };
  }, [handle, box]);
}

export function CalendarItem({
  item,
  items,
  onClose,
  onShowDay,
}: {
  /** The thing open; undefined when it isn't on the days loaded any more (moved, deleted). */
  item: CalItem | undefined;
  /** Everything loaded: a scheduled run lists the job's next runs from these. */
  items: CalItem[];
  onClose: () => void;
  /** A to-do moved to another day here: the calendar goes there, so it stays in sight. */
  onShowDay: (day: string) => void;
}) {
  const box = useRef<HTMLElement>(null);
  const top = useRef<HTMLElement>(null);
  const noBox = useRef<HTMLElement>(null);
  // A to-do: a sheet from the bottom on a phone (what it was when opened, so a delete doesn't flip it).
  const [sheet] = useState(() => item?.kind === "todo");
  useSlideIn(box, sheet);
  // Closing on a phone slides it away first.
  const closing = useRef(false);
  const close = async () => {
    if (closing.current) return;
    closing.current = true;
    const node = box.current;
    if (node && isNarrow() && !prefersReducedMotion())
      await node
        .animate(
          [
            { transform: node.style.transform || "none" },
            { transform: sheet ? "translateY(100%)" : "translateX(100%)" },
          ],
          {
            duration: 240,
            easing: SWIPE_EASE,
            fill: "forwards",
          },
        )
        .finished.catch(() => {});
    onClose();
  };
  // A page swipes right to close; a sheet is dragged down by its top.
  useSwipeToClose(sheet ? noBox : box, onClose);
  useDragDown(sheet ? top : noBox, box, () => void close());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "Escape" && !(t && /^(INPUT|TEXTAREA)$/.test(t.tagName)))
        onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      {sheet && (
        // Phone: the calendar shows dimmed above the sheet; a tap there closes it.
        <div
          aria-hidden
          className="fixed inset-0 z-50 bg-black/30 animate-in fade-in-0 md:hidden"
          onClick={() => void close()}
        />
      )}
      <aside
        ref={box}
        data-no-swipe
        data-swipe-close
        aria-label={item ? KIND_LABEL[item.kind] : "Calendar item"}
        className={cn(
          "bg-background",
          "max-lg:fixed max-lg:z-50 max-lg:overflow-y-auto max-lg:overscroll-contain",
          // Phone: the whole screen, over the tab bar; a to-do a sheet from the bottom, as tall as it needs.
          sheet
            ? "max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[85dvh] max-md:rounded-t-2xl max-md:shadow-[0_-8px_30px_rgb(0_0_0/0.15)]"
            : "max-md:inset-0",
          // Mid-size: a sheet on the right.
          "md:max-lg:inset-y-0 md:max-lg:right-0 md:max-lg:w-[420px] md:max-lg:border-l md:max-lg:shadow-2xl",
          // Wide: a pane beside the calendar.
          "lg:h-full lg:overflow-y-auto lg:border-l",
        )}
      >
        {sheet && (
          <div
            ref={top as React.RefObject<HTMLDivElement>}
            className="sticky top-0 z-10 flex touch-none justify-center bg-background pt-2.5 pb-1 md:hidden"
          >
            <div className="h-1 w-10 rounded-full bg-muted-foreground/30" />
          </div>
        )}
        <header
          className={cn(
            "sticky top-0 z-10 flex h-(--pane-header) items-center gap-1 border-b bg-background/90 px-2 pt-[env(safe-area-inset-top)] backdrop-blur-md",
            sheet && "max-md:hidden",
          )}
        >
          <Button
            variant="ghost"
            size="sm"
            className="gap-0.5 px-1.5 md:hidden"
            onClick={() => void close()}
          >
            <ChevronLeft className="size-5" />
            Calendar
          </Button>
          <span className="hidden px-2 text-sm font-bold md:inline">
            {item ? KIND_LABEL[item.kind] : ""}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto hidden md:inline-flex"
            aria-label="Close"
            title="Close (Esc)"
            onClick={onClose}
          >
            <X />
          </Button>
        </header>
        <div
          className={cn(
            "space-y-5 px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+2rem)]",
            sheet &&
              "max-md:pt-1 max-md:pb-[calc(env(safe-area-inset-bottom)+1rem)]",
          )}
        >
          {!item ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              It's not on these days any more.{" "}
              <button
                type="button"
                className="text-primary hover:underline"
                onClick={onClose}
              >
                Back
              </button>
            </p>
          ) : item.kind === "todo" ? (
            <TodoDetail
              key={item.id}
              item={item}
              onShowDay={onShowDay}
              onGone={onClose}
            />
          ) : item.id.startsWith("rn:") ? (
            <>
              <h3 className="text-lg leading-snug font-semibold">{item.title}</h3>
              <p className="text-sm text-muted-foreground">
                ⏰ Reminder · {longDay(item.day)},{" "}
                <span className="tabular-nums">{item.time !== null ? hm(new Date(item.time)) : ""}</span>
              </p>
              <OpenLink href={item.href!}>
                <ExternalLink className="size-3.5" />
                Open the note
              </OpenLink>
            </>
          ) : item.kind === "reminder" || item.kind === "post" ? (
            <PostDetail key={item.id} item={item} />
          ) : item.kind === "note" ? (
            <NoteDetail key={item.id} item={item} onClose={onClose} />
          ) : item.kind === "event" ? (
            <EventDetail item={item} />
          ) : (
            <JobDetail item={item} items={items} />
          )}
        </div>
      </aside>
    </>
  );
}

function When({ item }: { item: CalItem }) {
  return (
    <p className="text-sm text-muted-foreground">
      {longDay(item.day)}
      {item.time !== null && (
        <>
          {" · "}
          <span className="tabular-nums">
            {hm(new Date(item.time))}
            {item.end ? `–${hm(new Date(item.end))}` : ""}
          </span>
        </>
      )}
    </p>
  );
}

function OpenLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      data-nocha
      className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-accent"
    >
      {children}
    </a>
  );
}

// ── A to-do ─────────────────────────────────────────────────────────────────────────────

function TodoDetail({
  item,
  onShowDay,
  onGone,
}: {
  item: CalItem;
  onShowDay: (day: string) => void;
  onGone: () => void;
}) {
  const server = useServerTodo(item.ref ?? null, !!item.done, {
    // Moved to another day: the calendar goes there, so it stays in sight.
    onSaved: (f) => f.day && f.day !== item.day && onShowDay(f.day),
    onDeleted: onGone,
  });
  // First what it is; its editor a tap away.
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const fallback = useDefaultRemind();
  const [done, instant] = useInstantDone(!!item.done);
  const f = item.fields;
  if (!f) return null;
  const source =
    item.href && item.sub ? { label: item.sub, href: item.href } : undefined;
  if (editing)
    return (
      <TodoEditor
        key={item.ref?.raw}
        fields={f}
        done={!!item.done}
        source={source}
        {...server}
        onDone={() => setEditing(false)}
      />
    );

  const time =
    f.start === null
      ? "All day"
      : `${hhmm(f.start)}${f.end !== null ? `–${hhmm(Math.min(f.end, 24 * 60 - 1))}` : ""}`;
  const remind = f.remind ?? fallback;
  const remindText =
    remind === "off"
      ? "No notification"
      : `${remind === 0 ? "At the start" : `${remindLabel(remind)} before`}${f.remind === null ? " · default" : ""}`;
  const remove = async () => {
    if (!sure) return setSure(true);
    setBusy(true);
    await server.onDelete();
    setBusy(false);
  };
  const row =
    "flex w-full items-center gap-3 rounded-lg px-1 py-2 text-left text-[15px] hover:bg-accent";

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => {
            haptic();
            void instant(!done, server.onToggleDone);
          }}
          aria-label={done ? "Mark as not done" : "Mark as done"}
          className={cn(
            "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 border-muted-foreground/50 text-xs transition-colors hover:border-primary",
            done && "border-primary bg-primary text-primary-foreground",
          )}
        >
          {done ? "✓" : ""}
        </button>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={cn(
            "min-w-0 flex-1 text-left text-lg leading-snug font-semibold",
            done && "text-muted-foreground line-through",
          )}
        >
          {plainLinks(f.text)}
        </button>
      </div>

      <div className="-mx-1">
        <button type="button" className={row} onClick={() => setEditing(true)}>
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            {f.day ? longDay(f.day) : "No date"}
            {f.day && (
              <span className="text-muted-foreground tabular-nums">
                {" "}
                · {time}
              </span>
            )}
          </span>
        </button>
        {f.day && f.start !== null && (
          <button
            type="button"
            className={row}
            onClick={() => setEditing(true)}
          >
            {remind === "off" ? (
              <BellOff className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <Bell className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1">{remindText}</span>
          </button>
        )}
        {source && (
          <a href={source.href} data-nocha className={row}>
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">In {source.label}</span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </a>
        )}
      </div>

      <div className="flex items-center gap-2 pt-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => setEditing(true)}
        >
          <Pencil className="size-3.5" />
          Edit
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(
            "gap-1.5 text-muted-foreground",
            sure && "text-destructive",
          )}
          disabled={busy}
          onClick={() => void remove()}
        >
          {busy ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Trash2 className="size-3.5" />
          )}
          {sure ? "Delete it?" : "Delete"}
        </Button>
      </div>
    </div>
  );
}

// ── A post or a reminder ────────────────────────────────────────────────────────────────

function PostDetail({ item }: { item: CalItem }) {
  const id = Number(item.id.slice(2));
  const [post, setPost] = useState<
    Awaited<ReturnType<typeof getCalendarPost>> | undefined
  >(undefined);
  useEffect(() => {
    let live = true;
    getCalendarPost({ data: id })
      .then((p) => live && setPost(p))
      .catch(() => live && setPost(null));
    return () => {
      live = false;
    };
  }, [id]);

  return (
    <>
      <div>
        <h3 className="text-lg leading-snug font-semibold">
          {item.icon && <span className="mr-1.5">{item.icon}</span>}
          {item.title}
        </h3>
        <p className="text-sm text-muted-foreground">
          {item.kind === "reminder" ? "⏰ Reminder · " : ""}
          {item.sub} · {longDay(item.day)},{" "}
          <span className="tabular-nums">
            {item.time !== null ? hm(new Date(item.time)) : ""}
          </span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <OpenLink href={`/m/${id}`}>
          <ExternalLink className="size-3.5" />
          Open in {item.sub}
        </OpenLink>
        {post && post.replies > 0 && (
          <OpenLink href={`/m/${id}`}>
            <MessageSquare className="size-3.5" />
            {post.replies} {post.replies === 1 ? "reply" : "replies"}
          </OpenLink>
        )}
      </div>
      {post === undefined ? (
        <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />
      ) : post === null ? (
        <p className="text-sm text-muted-foreground">That post is gone.</p>
      ) : (
        <div
          className="md rounded-xl border bg-card p-3 text-[15px]"
          dangerouslySetInnerHTML={{ __html: post.html }}
        />
      )}
    </>
  );
}

// ── A daily note ────────────────────────────────────────────────────────────────────────

/** A daily note, whole: the same editor as its page, saving as it goes. */
function NoteDetail({ item, onClose }: { item: CalItem; onClose: () => void }) {
  const slug = item.href!.replace(/^\/notes\//, "");
  const [note, setNote] = useState<NoteView | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    getNote({ data: slug })
      .then((n) => on && setNote(n))
      .catch(() => on && setNote(null));
    return () => {
      on = false;
    };
  }, [slug]);
  if (note === undefined)
    return (
      <Loader2 className="mx-auto my-8 size-5 animate-spin text-muted-foreground" />
    );
  // Couldn't read it: the summary the calendar has, and the way to it.
  if (!note)
    return (
      <>
        <NoteHead item={item} />
        <p className="rounded-xl border bg-card p-3 text-[15px] leading-relaxed">
          {plainLinks(item.title)}
        </p>
        <OpenLink href={item.href!}>
          <ExternalLink className="size-3.5" />
          Open the note
        </OpenLink>
      </>
    );
  return <FullNote item={item} note={note} onClose={onClose} />;
}

function FullNote({
  item,
  note,
  onClose,
}: {
  item: CalItem;
  note: NoteView;
  onClose: () => void;
}) {
  const s = useNoteSession(note);
  const router = useRouter();
  // Closed: the calendar's summary and to-do counts catch up with what was written.
  useEffect(
    () => () => {
      void s.flush().then(() => router.invalidate());
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on closing: flush reads what's typed through refs, so the first one will do
    [],
  );
  return (
    <>
      <NoteHead item={item} status={STATUS_TEXT[s.status]} />
      <div className="-mx-1 min-h-[40vh]">
        <NoteBody s={s} autoFocus={false} onEscape={onClose} />
      </div>
      <OpenLink href={item.href!}>
        <ExternalLink className="size-3.5" />
        Open as the page
      </OpenLink>
    </>
  );
}

function NoteHead({ item, status }: { item: CalItem; status?: string }) {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <h3 className="text-lg font-semibold">🗒 {longDay(item.day)}</h3>
        {item.sub && (
          <p className="text-sm text-muted-foreground">{item.sub}</p>
        )}
      </div>
      {status && (
        <span className="shrink-0 pt-1.5 text-xs text-muted-foreground tabular-nums">
          {status}
        </span>
      )}
    </div>
  );
}

// ── An event of an outside calendar ─────────────────────────────────────────────────────

/** Read-only: its calendar's app is where it's changed. Its text is other people's: shown as text. */
function EventDetail({ item }: { item: CalItem }) {
  return (
    <>
      <div>
        <h3 className="text-lg leading-snug font-semibold">{item.title}</h3>
        <When item={item} />
        <p className="flex items-center gap-1.5 pt-1 text-sm text-muted-foreground">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
          {item.sub}
        </p>
      </div>
      {item.location && <p className="text-sm break-words">📍 {item.location}</p>}
      {item.description && (
        <p className="rounded-xl border bg-card p-3 text-sm break-words whitespace-pre-wrap">{item.description}</p>
      )}
    </>
  );
}

// ── A scheduled run ─────────────────────────────────────────────────────────────────────

function JobDetail({ item, items }: { item: CalItem; items: CalItem[] }) {
  const job = item.id.split(":")[1];
  const next = items
    .filter(
      (x) =>
        x.kind === "job" && x.id.split(":")[1] === job && x.time! > item.time!,
    )
    .slice(0, 6);
  return (
    <>
      <div>
        <h3 className="text-lg font-semibold">
          {item.icon && <span className="mr-1.5">{item.icon}</span>}
          {item.title}
        </h3>
        <When item={item} />
      </div>
      {next.length > 0 && (
        <div>
          <p className="pb-1 text-xs font-medium text-muted-foreground">Then</p>
          <ul className="space-y-0.5 text-sm tabular-nums">
            {next.map((x) => (
              <li key={x.id}>
                {longDay(x.day)}, {hm(new Date(x.time!))}
              </li>
            ))}
          </ul>
        </div>
      )}
      <OpenLink href={item.href!}>
        <ExternalLink className="size-3.5" />
        {item.href?.startsWith("/agents") ? "Open on Agents" : "Open its channel"}
      </OpenLink>
    </>
  );
}
