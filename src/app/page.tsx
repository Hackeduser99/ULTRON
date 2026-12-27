"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

type Message = { role: "user" | "assistant"; content: string; id: string };
type Conversation = { id: string; title: string; updatedAt: number; messages: Message[] };
const STORE = "ultron_conversations_v1";
const makeId = () => Math.random().toString(36).slice(2, 10);

export default function Home() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const active = useMemo(() => conversations.find((c) => c.id === activeId), [conversations, activeId]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORE);
      if (saved) {
        const parsed = JSON.parse(saved) as Conversation[];
        if (Array.isArray(parsed) && parsed.length) {
          setConversations(parsed);
          setActiveId(parsed[0].id);
          return;
        }
      }
    } catch {}
    const first = { id: makeId(), title: "New conversation", updatedAt: Date.now(), messages: [] };
    setConversations([first]);
    setActiveId(first.id);
  }, []);

  useEffect(() => {
    if (conversations.length) localStorage.setItem(STORE, JSON.stringify(conversations));
  }, [conversations]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [active?.messages.length, busy]);

  function newChat() {
    const chat = { id: makeId(), title: "New conversation", updatedAt: Date.now(), messages: [] as Message[] };
    setConversations((old) => [chat, ...old]);
    setActiveId(chat.id);
    setInput("");
    setMenuOpen(false);
  }

  async function send(e?: FormEvent, prompt?: string) {
    e?.preventDefault();
    const text = (prompt ?? input).trim();
    if (!text || busy || !activeId) return;
    const userMessage: Message = { role: "user", content: text, id: makeId() };
    const prior = active?.messages ?? [];
    const updated = [...prior, userMessage];
    setConversations((old) => old.map((c) => c.id === activeId ? {
      ...c, title: c.messages.length ? c.title : text.slice(0, 34), updatedAt: Date.now(), messages: updated
    } : c));
    setInput("");
    setBusy(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: updated.map(({ role, content }) => ({ role, content })) })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Request failed");
      const answer: Message = { role: "assistant", content: data.reply, id: makeId() };
      setConversations((old) => old.map((c) => c.id === activeId ? { ...c, updatedAt: Date.now(), messages: [...c.messages, answer] } : c));
    } catch (error) {
      const answer: Message = { role: "assistant", content: "I couldn't complete that request. " + (error instanceof Error ? error.message : "Please try again."), id: makeId() };
      setConversations((old) => old.map((c) => c.id === activeId ? { ...c, messages: [...c.messages, answer] } : c));
    } finally { setBusy(false); }
  }

  function deleteChat(id: string) {
    const next = conversations.filter((c) => c.id !== id);
    setConversations(next);
    if (activeId === id) {
      if (next.length) setActiveId(next[0].id);
      else {
        const fresh = { id: makeId(), title: "New conversation", updatedAt: Date.now(), messages: [] };
        setConversations([fresh]); setActiveId(fresh.id);
      }
    }
  }

  return (
    <main className="shell">
      <aside className={menuOpen ? "sidebar open" : "sidebar"}>
        <div className="brand"><div className="brand-mark"><span>U</span></div><div><b>ULTRON</b><small>PERSONAL INTELLIGENCE</small></div></div>
        <button className="new-chat" onClick={newChat}><span>＋</span> New conversation <kbd>⌘ K</kbd></button>
        <div className="side-label">WORKSPACE</div>
        <button className="nav-item selected"><span className="nav-icon">◈</span> Assistant <span className="live-dot" /></button>
        <div className="history-head"><span className="side-label">RECENT</span><span>{conversations.length}</span></div>
        <div className="history">
          {conversations.map((c) => <div className={c.id === activeId ? "history-item active" : "history-item"} key={c.id}>
            <button onClick={() => { setActiveId(c.id); setMenuOpen(false); }}><span className="history-icon">◌</span><span className="history-title">{c.title}</span></button>
            <button className="delete-chat" title="Delete conversation" onClick={() => deleteChat(c.id)}>×</button>
          </div>)}
        </div>
        <div className="sidebar-bottom"><div className="profile"><div className="avatar">S</div><div><b>Sarthak</b><small>Personal workspace</small></div><span className="more">•••</span></div></div>
      </aside>

      <section className="main-panel">
        <header className="topbar"><button className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)}>☰</button><div className="breadcrumb">Workspace <span>/</span> <b>Assistant</b></div><div className="top-right"><span className="system-status"><i /> SYSTEM ONLINE</span><div className="top-avatar">S</div></div></header>
        <div className="conversation">
          {!active?.messages.length ? <div className="welcome">
            <div className="orb-wrap"><div className="orb"><div className="orb-core" /><div className="orb-ring ring-one" /><div className="orb-ring ring-two" /><div className="orb-ring ring-three" /></div></div>
            <div className="eyebrow"><span /> YOUR PERSONAL AI SYSTEM</div>
            <h1>At your command<span>.</span></h1>
            <p className="welcome-sub">I'm ULTRON. Your space to think, build, plan, and figure things out.</p>
            <div className="suggestions">
              <button onClick={() => send(undefined, "Help me plan my day.")}><span>◷</span><b>Plan my day</b><small>Turn priorities into a clear plan</small><i>↗</i></button>
              <button onClick={() => send(undefined, "Explain a complex topic in simple terms.")}><span>⌘</span><b>Explain something</b><small>Make complex ideas feel simple</small><i>↗</i></button>
              <button onClick={() => send(undefined, "Help me brainstorm a project idea.")}><span>✳</span><b>Build an idea</b><small>Explore a project or startup concept</small><i>↗</i></button>
              <button onClick={() => send(undefined, "Help me research a topic and identify what to verify.")}><span>◎</span><b>Think it through</b><small>Research, compare, decide</small><i>↗</i></button>
            </div>
          </div> : <div className="messages">
            {active.messages.map((m) => <article className={m.role === "user" ? "message user-message" : "message assistant-message"} key={m.id}>
              {m.role === "assistant" && <div className="message-avatar">U</div>}
              <div className="message-content"><div className="message-label">{m.role === "user" ? "YOU" : "ULTRON"}</div><div className="message-text">{m.content}</div></div>
            </article>)}
            {busy && <div className="message assistant-message"><div className="message-avatar">U</div><div className="message-content"><div className="message-label">ULTRON</div><div className="typing"><i/><i/><i/></div></div></div>}
            <div ref={endRef} />
          </div>}
        </div>
        <div className="composer-area"><form className="composer" onSubmit={(e) => send(e)}>
          <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} placeholder="Message ULTRON..." rows={1} />
          <div className="composer-bottom"><div className="composer-hint"><span>↵</span> to send <span>⇧ ↵</span> for new line</div><button className="send-button" type="submit" disabled={!input.trim() || busy}>{busy ? <span className="spinner"/> : "↑"}</button></div>
        </form><div className="disclaimer">ULTRON can make mistakes. Verify important information.</div></div>
      </section>
    </main>
  );
}