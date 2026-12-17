"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  Bug,
  CircleHelp,
  Lightbulb,
  MessageCircle,
  Send,
  X,
  type LucideIcon,
} from "lucide-react";
import { useSession } from "next-auth/react";

type SupportMessage = {
  id: string;
  senderId: string;
  senderEmail: string;
  senderRole: string;
  message: string;
  status: string;
  createdAt: string;
};

const QUICK_PROMPTS: Array<{
  Icon: LucideIcon;
  label: string;
}> = [
  { Icon: Bug, label: "Report a small bug" },
  { Icon: Lightbulb, label: "Suggest a feature idea" },
  { Icon: CircleHelp, label: "Help with an essay / image" },
];

const POLL_MS = 4000;

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function QuickPromptChips({
  onSelect,
}: {
  onSelect: (label: string) => void;
}) {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {QUICK_PROMPTS.map((prompt) => {
        const Icon = prompt.Icon;
        return (
          <button
            key={prompt.label}
            type="button"
            onClick={() => onSelect(prompt.label)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-900/70 px-3 py-1.5 text-xs text-stone-200 transition hover:border-emerald-400/50 hover:text-white"
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" strokeWidth={1.75} />
            {prompt.label}
          </button>
        );
      })}
    </div>
  );
}

export function SupportChatDrawer({
  placement = "default",
}: {
  /** "canvas-rail": compact button in the canvas editor's section rail (lg+). */
  placement?: "default" | "canvas-rail";
} = {}) {
  const { data: session } = useSession();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const userId = session?.user?.id;

  const loadMessages = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/support");
      if (!res.ok) return;
      const data = (await res.json()) as { messages: SupportMessage[] };
      // Active feed only — RESOLVED messages are excluded by the API.
      setMessages(data.messages ?? []);
    } catch {
      // Quiet poll failures; keep last known thread.
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void loadMessages().finally(() => setLoading(false));
    const id = window.setInterval(() => {
      void loadMessages();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [open, loadMessages]);

  // H5.2: modal basics — move focus into the dialog, close on Escape, and give
  // focus back to the button that opened it (it used to fall to <body>).
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      closeRef.current?.focus();
      function onKeyDown(event: KeyboardEvent) {
        if (event.key === "Escape") setOpen(false);
      }
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open || messages.length === 0) return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });
      const data = (await res.json()) as {
        message?: SupportMessage;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not send message.");
        return;
      }
      if (data.message) {
        setMessages((prev) => [...prev, data.message!]);
      }
      setDraft("");
    } catch {
      setError("Network error — please try again.");
    } finally {
      setSending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  function applyQuickPrompt(label: string) {
    setDraft(`${label}: `);
  }

  const showGreeting = !loading && messages.length === 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        data-testid="tech-desk-button"
        data-placement={placement}
        className={`fixed right-4 bottom-4 z-50 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-emerald-500/40 bg-emerald-900/90 px-4 py-3 font-heading text-sm font-semibold text-stone-100 shadow-xl transition-all hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:right-6 sm:bottom-6 ${
          placement === "canvas-rail"
            ? "lg:right-auto lg:bottom-3 lg:left-2 lg:h-[52px] lg:w-[52px] lg:flex-col lg:justify-center lg:gap-0.5 lg:rounded-xl lg:px-0 lg:py-0 lg:text-[10px] lg:leading-3"
            : ""
        }`}
        aria-label="Need Help / Chat with Dev"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <MessageCircle
          className={`h-4 w-4 ${placement === "canvas-rail" ? "lg:h-5 lg:w-5" : ""}`}
          aria-hidden="true"
        />
        {placement === "canvas-rail" ? (
          <>
            <span className="lg:hidden">Need Help / Chat with Dev</span>
            <span className="hidden lg:inline">Help</span>
          </>
        ) : (
          "Need Help / Chat with Dev"
        )}
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex justify-end p-0 sm:p-0" role="presentation">
          <button
            type="button"
            className="absolute inset-0 bg-forest/60 backdrop-blur-[2px]"
            aria-label="Close support chat"
            onClick={() => setOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="support-desk-title"
            className="support-drawer-panel relative flex h-full w-full max-w-full flex-col border-l border-emerald-500/30 bg-emerald-950/95 shadow-2xl sm:max-w-lg"
          >
            <header className="flex items-start justify-between gap-3 border-b border-emerald-500/25 bg-emerald-900/80 px-4 py-4 sm:px-5">
              <div>
                <h2
                  id="support-desk-title"
                  className="font-heading text-lg font-semibold text-stone-100"
                >
                  Flock of Fox Tech Desk
                </h2>
                <p className="mt-1 flex items-center gap-2 text-xs text-emerald-300">
                  <span
                    className="h-2 w-2 animate-pulse rounded-full bg-emerald-400"
                    aria-hidden="true"
                  />
                  Developer Online
                </p>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-emerald-500/30 text-stone-200 hover:border-emerald-400/50 hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            {!showGreeting ? (
              <div className="flex flex-wrap gap-2 border-b border-emerald-500/20 px-4 py-3">
                <QuickPromptChips onSelect={applyQuickPrompt} />
              </div>
            ) : null}

            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {loading && messages.length === 0 ? (
                <p className="text-center text-sm text-emerald-200/60">
                  Loading conversation…
                </p>
              ) : null}

              {showGreeting ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-5 px-2 text-center">
                  <div>
                    <p className="font-heading text-xl font-semibold text-stone-100">
                      How can we help you today?
                    </p>
                    <p className="mt-2 text-sm text-emerald-200/70">
                      Tap a quick prompt or type a note for the developer desk.
                    </p>
                  </div>
                  <QuickPromptChips onSelect={applyQuickPrompt} />
                </div>
              ) : null}

              {messages.map((msg) => {
                const mine = userId
                  ? msg.senderId === userId
                  : msg.senderRole === "EDITOR";
                return (
                  <div
                    key={msg.id}
                    className={`flex ${mine ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${
                        mine
                          ? "rounded-br-md bg-sage/40 text-parchment ring-1 ring-amber-200/25"
                          : "rounded-bl-md bg-[#0f1c1a] text-sage-light ring-1 ring-emerald-500/25"
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.message}</p>
                      <p
                        className={`mt-1.5 text-[10px] ${
                          mine ? "text-amber-200/70" : "text-emerald-200/50"
                        }`}
                      >
                        {formatTime(msg.createdAt)}
                      </p>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            <form
              onSubmit={onSubmit}
              className="border-t border-emerald-500/25 bg-emerald-900/70 px-4 py-3"
            >
              {error ? (
                <p className="mb-2 text-xs text-red-300" role="alert">
                  {error}
                </p>
              ) : null}
              <label className="sr-only" htmlFor="support-chat-input">
                Message
              </label>
              <textarea
                id="support-chat-input"
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type your message…"
                className="mb-2 w-full resize-none rounded-xl border border-emerald-500/30 bg-emerald-950/80 px-3 py-2 text-sm text-stone-100 placeholder:text-emerald-200/40 focus:border-emerald-400/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || draft.trim().length === 0}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-400/40 bg-emerald-700/90 px-4 py-2.5 font-heading text-sm font-semibold text-stone-100 transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {sending ? "Sending…" : "Send Message"}
              </button>
            </form>
          </aside>
        </div>
      ) : null}
    </>
  );
}
