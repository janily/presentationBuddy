"use client";

import { type ReactNode, useState } from "react";
import { Check, MessageSquare, PanelsTopLeft, RotateCcw } from "lucide-react";
import type { StudioPhase } from "./use-studio-phase";

interface PresentationWorkspaceProps {
  previewContent: ReactNode;
  agentContent: ReactNode;
  phase: StudioPhase;
  styleSession?: string;
  onStartOver: () => void;
}

export default function PresentationWorkspace({ previewContent, agentContent, phase, styleSession, onStartOver }: PresentationWorkspaceProps) {
  const choosingStyle = Boolean(styleSession);
  const view = choosingStyle ? `styles-${styleSession}` : phase;
  const [tab, setTab] = useState<{ view: string; chat: boolean } | null>(null);
  if (tab && tab.view !== view) setTab(null);
  const showChat = tab?.view === view ? tab.chat : view === "briefing" || view === "error";
  const current = choosingStyle ? 1 : phase === "briefing" ? 0
    : phase === "outlining" || phase === "reviewing" ? 2 : phase === "error" ? -1 : 3;
  const previewLabel = choosingStyle || phase === "briefing" ? "风格" : current === 2 ? "大纲" : "预览";

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border-light bg-white px-4 sm:h-16 sm:px-7">
        <h1 className="flex items-center gap-2.5 text-[21px] font-semibold tracking-tight sm:text-2xl" style={{ fontFamily: "var(--font-fraunces), Georgia, serif" }}>
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <rect x="1" y="7" width="24" height="19" rx="4" transform="rotate(-12 1 7)" fill="#efac86"/>
            <rect x="5" y="8" width="26" height="20" rx="4" fill="var(--accent-terracotta)"/>
            <path d="M11 22v-7m5 7V13m5 9v-4" stroke="white" strokeWidth="2.2" strokeLinecap="round"/>
          </svg>
          Presentation Buddy
        </h1>
        <ol aria-label="制作进度" className="hidden items-center gap-3 text-sm lg:flex">
          {["描述需求", "选择风格", "确认大纲", "生成演示"].map((step, index) => (
            <li key={step} className="flex items-center gap-2 text-text-secondary" aria-current={index === current ? "step" : undefined}>
              {index > 0 && <span className="mr-1 h-px w-6 bg-border-medium" />}
              <span className={`grid size-6 place-items-center rounded-full text-xs font-semibold ${index === current ? "bg-accent-terracotta text-white" : "bg-bg-primary"}`}>
                {index < current ? <Check className="size-3.5" /> : index + 1}
              </span>
              <span className={index === current ? "font-semibold text-accent-terracotta" : ""}>{step}</span>
            </li>
          ))}
        </ol>
        <button type="button" aria-label="重新开始" onClick={onStartOver} className="flex h-10 min-w-10 items-center justify-center gap-2 rounded-lg text-sm text-text-secondary hover:text-accent-terracotta">
          <RotateCcw className="size-4" /><span className="hidden sm:inline">重新开始</span>
        </button>
      </header>
      <div className="grid shrink-0 grid-cols-2 border-b border-border-light bg-white text-sm lg:hidden">
        {[true, false].map(chat => (
          <button key={String(chat)} type="button" aria-pressed={chat === showChat} onClick={() => setTab({ view, chat })}
            className={`flex min-h-11 items-center justify-center gap-2 border-b-2 ${chat === showChat ? "border-accent-terracotta font-semibold text-accent-terracotta" : "border-transparent"}`}>
            {chat ? <><MessageSquare className="size-4" />对话</> : <><PanelsTopLeft className="size-4" />{previewLabel}</>}
          </button>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 lg:grid-cols-[minmax(0,1fr)_clamp(380px,31vw,480px)]">
        <main className={`min-h-0 min-w-0 overflow-y-auto bg-bg-primary lg:block ${showChat ? "hidden" : ""}`}>{previewContent}</main>
        <aside aria-label="创作助手" className={`min-h-0 min-w-0 flex-col overflow-hidden border-border-light bg-white lg:flex lg:border-l ${showChat ? "flex" : "hidden"}`}>{agentContent}</aside>
      </div>
    </div>
  );
}
