"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Message = { role: "user" | "assistant"; content: string; id: string };
type Conversation = { id: string; title: string; updatedAt: number; messages: Message[] };
const makeId = () => Math.random().toString(36).slice(2, 10);

export default function Home() {
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [introActive, setIntroActive] = useState(false);
  const introAudioRef = useRef<HTMLAudioElement | null>(null);
  const [userEmail, setUserEmail] = useState("");
  const [voiceMode, setVoiceMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const voiceModeRef = useRef(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const active = useMemo(() => conversations.find((c) => c.id === activeId), [conversations, activeId]);

  useEffect(() => {
    let alive = true;
    async function boot() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!alive) return;
      if (!user) { router.replace("/login"); return; }
      setUserEmail(user.email ?? "Owner");
      const { data: rows, error } = await supabase
        .from("ultron_conversations")
        .select("id,title,updated_at")
        .order("updated_at", { ascending: false });
      if (error) { console.error(error); setLoading(false); return; }

      let items = rows ?? [];
      if (!items.length) {
        const { data: created, error: createError } = await supabase
          .from("ultron_conversations")
          .insert({ user_id: user.id, title: "New conversation" })
          .select("id,title,updated_at")
          .single();
        if (createError) { console.error(createError); setLoading(false); return; }
        items = [created];
      }

      const ids = items.map((item) => item.id);
      const { data: messageRows, error: messageError } = await supabase
        .from("ultron_messages")
        .select("id,conversation_id,role,content,created_at")
        .in("conversation_id", ids)
        .order("created_at", { ascending: true });
      if (messageError) console.error(messageError);

      const mapped: Conversation[] = items.map((item) => ({
        id: item.id,
        title: item.title,
        updatedAt: new Date(item.updated_at).getTime(),
        messages: (messageRows ?? [])
          .filter((message) => message.conversation_id === item.id)
          .map((message) => ({ id: message.id, role: message.role, content: message.content })),
      }));
      if (alive) {
        setConversations(mapped);
        setActiveId(mapped[0]?.id ?? "");
        setLoading(false);
      }
    }
    boot().catch((error) => { console.error(error); if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [router, supabase]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [active?.messages.length, busy]);

  function scheduleListening(delay = 650) {
    if (!voiceModeRef.current) return;
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    restartTimerRef.current = setTimeout(() => {
      if (voiceModeRef.current && !busy) startListening(true);
    }, delay);
  }

  function speakWithBrowser(text: string) {
    if (!("speechSynthesis" in window)) {
      setSpeaking(false);
      console.error("ULTRON: browser speech synthesis is not supported.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find((voice) => voice.lang.toLowerCase() === "en-in")
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith("en-"));
    if (preferredVoice) utterance.voice = preferredVoice;
    utterance.lang = "en-IN";
    utterance.rate = 0.94;
    utterance.pitch = 0.82;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => { setSpeaking(false); scheduleListening(); };
    utterance.onerror = () => { setSpeaking(false); scheduleListening(); };
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
    // Listen while speaking; recognized user speech will stop playback below.
    if (voiceModeRef.current) startListening(true);
  }

  async function speak(text: string) {
    try {
      window.speechSynthesis?.cancel();
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      const response = await fetch("/api/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        cache: "no-store",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || `Cartesia request failed (${response.status}).`);
      }
      const audioBlob = await response.blob();
      const audioUrl = URL.createObjectURL(audioBlob);
      audioUrlRef.current = audioUrl;
      const audio = new Audio(audioUrl);
      audioRef.current = audio;
      audio.onended = () => { setSpeaking(false); URL.revokeObjectURL(audioUrl); scheduleListening(); };
      audio.onerror = () => {
        setSpeaking(false);
        URL.revokeObjectURL(audioUrl);
        console.warn("ULTRON: Cartesia playback failed; using browser voice.");
        speakWithBrowser(text);
      };
      setSpeaking(true);
      await audio.play();
      // Keep speech recognition active during playback so the user can barge in naturally.
      if (voiceModeRef.current) startListening(true);
    } catch (error) {
      console.warn("ULTRON: Cloud voice unavailable; using browser voice.", error);
      speakWithBrowser(text);
    }
  }

  function toggleVoiceMode() {
    if (voiceModeRef.current) {
      voiceModeRef.current = false;
      setVoiceMode(false);
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
      recognitionRef.current?.stop();
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      setListening(false);
      setSpeaking(false);
      return;
    }
    const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      alert("Continuous voice mode is not supported in this browser. Try the latest Google Chrome.");
      return;
    }
    voiceModeRef.current = true;
    setVoiceMode(true);
    startListening(true);
  }

  function startListening(automatic = false) {
    const SpeechRecognitionAPI = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      alert("Voice input is not supported in this browser. Try the latest Google Chrome.");
      return;
    }
    if (recognitionRef.current) {
      if (!automatic) recognitionRef.current.stop();
      return;
    }
    const recognition = new SpeechRecognitionAPI();
    recognition.lang = "en-IN";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognitionRef.current = recognition;
    let finalTranscript = "";
    recognition.onstart = () => setListening(true);
    recognition.onresult = (event: any) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const part = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript += part + " ";
        else interim += part;
      }
      setInput((finalTranscript + interim).trim());
      // Barge-in: stop ULTRON as soon as the browser detects the user's voice.
      if (interim.trim() || finalTranscript.trim()) {
        const audioPlaying = !!audioRef.current && !audioRef.current.paused && !audioRef.current.ended;
        const browserVoicePlaying = "speechSynthesis" in window && window.speechSynthesis.speaking;
        if (audioPlaying) audioRef.current?.pause();
        if (browserVoicePlaying) window.speechSynthesis.cancel();
        if (audioPlaying || browserVoicePlaying) setSpeaking(false);
      }
    };
    recognition.onerror = (event: any) => {
      setListening(false);
      if (event.error !== "no-speech" && event.error !== "aborted") alert("Microphone error: " + event.error);
    };
    recognition.onend = () => {
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setListening(false);
      const spoken = finalTranscript.trim();
      if (spoken) void send(undefined, spoken);
      else if (voiceModeRef.current) scheduleListening(450);
    };
    recognition.start();
  }

  async function newChat() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.replace("/login"); return; }
    const { data, error } = await supabase
      .from("ultron_conversations")
      .insert({ user_id: user.id, title: "New conversation" })
      .select("id,title,updated_at")
      .single();
    if (error) { alert("Could not create conversation: " + error.message); return; }
    const chat: Conversation = { id: data.id, title: data.title, updatedAt: new Date(data.updated_at).getTime(), messages: [] };
    setConversations((old) => [chat, ...old]);
    setActiveId(chat.id);
    setInput("");
    setMenuOpen(false);
  }

  async function send(e?: FormEvent, prompt?: string) {
    e?.preventDefault();
    const text = (prompt ?? input).trim();
    const conversationId = activeId;
    if (!text || busy || !conversationId) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.replace("/login"); return; }

    setInput("");
    setBusy(true);
    const isFirst = (active?.messages.length ?? 0) === 0;
    const title = isFirst ? text.slice(0, 34) : (active?.title ?? "New conversation");

    try {
      const { data: savedUserMessage, error: saveError } = await supabase
        .from("ultron_messages")
        .insert({ conversation_id: conversationId, user_id: user.id, role: "user", content: text })
        .select("id")
        .single();
      if (saveError) throw saveError;

      const userMessage: Message = { role: "user", content: text, id: savedUserMessage.id };
      const updatedMessages = [...(active?.messages ?? []), userMessage];
      setConversations((old) => old.map((c) => c.id === conversationId ? { ...c, title, updatedAt: Date.now(), messages: updatedMessages } : c));
      await supabase.from("ultron_conversations").update({ title, updated_at: new Date().toISOString() }).eq("id", conversationId);

      const remember = text.match(/^remember(?: this)?:\s*(.+)$/i);
      let reply = "";
      if (remember?.[1]) {
        const { error: memoryError } = await supabase.from("ultron_memories").insert({
          user_id: user.id,
          content: remember[1].trim(),
          category: "general",
          source: "user_explicit",
          importance: 3,
        });
        if (memoryError) throw memoryError;
        reply = "Saved to long-term memory. I'll use this as context in future conversations.";
      } else {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: updatedMessages.map(({ role, content }) => ({ role, content })) }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Request failed");
        reply = data.reply;
      }

      const { data: savedAssistantMessage, error: assistantError } = await supabase
        .from("ultron_messages")
        .insert({ conversation_id: conversationId, user_id: user.id, role: "assistant", content: reply })
        .select("id")
        .single();
      if (assistantError) throw assistantError;
      const answer: Message = { role: "assistant", content: reply, id: savedAssistantMessage.id };
      setConversations((old) => old.map((c) => c.id === conversationId ? { ...c, updatedAt: Date.now(), messages: [...c.messages, answer] } : c));
      if (voiceModeRef.current) speak(reply);
      await supabase.from("ultron_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Please try again.";
      const answer: Message = { role: "assistant", content: "I couldn't complete that request. " + message, id: makeId() };
      setConversations((old) => old.map((c) => c.id === conversationId ? { ...c, messages: [...c.messages, answer] } : c));
    } finally {
      setBusy(false);
    }
  }

  async function deleteChat(id: string) {
    const { error: messageError } = await supabase.from("ultron_messages").delete().eq("conversation_id", id);
    if (messageError) { alert(messageError.message); return; }
    const { error } = await supabase.from("ultron_conversations").delete().eq("id", id);
    if (error) { alert(error.message); return; }
    const next = conversations.filter((c) => c.id !== id);
    setConversations(next);
    if (activeId === id) {
      if (next.length) setActiveId(next[0].id);
      else {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data } = await supabase.from("ultron_conversations").insert({ user_id: user.id, title: "New conversation" }).select("id,title,updated_at").single();
          if (data) { setConversations([ { id: data.id, title: data.title, updatedAt: Date.now(), messages: [] } ]); setActiveId(data.id); }
        }
      }
    }
  }

  async function activateUltron() {
    if (introActive) return;
    setIntroActive(true);
    const audio = new Audio("/ultron-startup.mp3");
    introAudioRef.current = audio;
    audio.volume = 0.82;
    void audio.play().catch((error) => console.warn("ULTRON intro audio could not play:", error));
    window.setTimeout(() => {
      audio.pause();
      audio.currentTime = 0;
      introAudioRef.current = null;
      setIntroActive(false);
    }, 3000);
  }

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  if (loading) return <main className="loading-shell"><div className="orb-core" /><p>CONNECTING TO ULTRON...</p></main>;

  return <main className={sidebarCollapsed ? "shell sidebar-collapsed" : "shell"}>
    {introActive && <div className="ultron-intro" role="status" aria-label="ULTRON activation sequence"><div className="intro-grid" /><div className="intro-vignette" /><div className="intro-content"><div className="intro-overline"><i /> PERSONAL INTELLIGENCE SYSTEM <i /></div><h1 className="intro-word">ULTRON</h1><div className="intro-line" /><p className="intro-status">SYSTEM ONLINE <span>／</span> ACCESS GRANTED</p></div><div className="intro-corner intro-corner-left">U / 07.0</div><div className="intro-corner intro-corner-right">SECURE SESSION ESTABLISHED</div></div>}
    <aside className={menuOpen ? "sidebar open" : "sidebar"}>
      <div className="brand"><div className="brand-mark"><span>U</span></div><div><b>ULTRON</b><small>PERSONAL INTELLIGENCE</small></div></div>
      <button className="new-chat" onClick={newChat}><span>＋</span> New conversation <kbd>⌘ K</kbd></button>
      <div className="side-label">WORKSPACE</div><button className="nav-item selected"><span className="nav-icon">◈</span> Assistant <span className="live-dot" /></button>
      <div className="history-head"><span className="side-label">RECENT</span><span>{conversations.length}</span></div>
      <div className="history">{conversations.map((c) => <div className={c.id === activeId ? "history-item active" : "history-item"} key={c.id}><button onClick={() => { setActiveId(c.id); setMenuOpen(false); }}><span className="history-icon">◌</span><span className="history-title">{c.title}</span></button><button className="delete-chat" title="Delete conversation" onClick={() => deleteChat(c.id)}>×</button></div>)}</div>
      <div className="sidebar-bottom"><div className="profile"><div className="avatar">U</div><div className="profile-copy"><b>Owner account</b><small>{userEmail}</small></div><button className="signout" onClick={signOut} title="Sign out">↗</button></div></div>
    </aside>
    <section className="main-panel">
      <header className="topbar"><button className="sidebar-toggle" type="button" onClick={() => { if (window.matchMedia("(max-width: 760px)").matches) setMenuOpen(!menuOpen); else setSidebarCollapsed(!sidebarCollapsed); }} aria-label="Toggle sidebar" title="Toggle sidebar">{sidebarCollapsed ? "☰" : "⟨"}</button><div className="breadcrumb">ULTRON <span>/</span> <b>COMMAND CENTER</b></div><div className="top-right"><span className="system-status"><i /> CLOUD SYNC ON</span><div className="top-avatar">U</div></div></header>
      <div className="conversation">{!active?.messages.length ? <div className="hud-dashboard">
        <div className="hud-topline"><span>ULTRON / ARTIFICIAL INTELLIGENCE</span><span>OS 7.0 <i className="hud-live-dot"/> SYSTEM READY</span></div>
        <div className="hud-grid">
          <div className="hud-column hud-left">
            <section className="hud-panel status-panel"><div className="hud-panel-title">SYSTEM STATUS <span>LIVE</span></div><div className="status-layout"><div className="radar"><i/><i/><i/><b/></div><div className="status-values"><div><span>CORE</span><b>ONLINE</b></div><div><span>AI ENGINE</span><b>READY</b></div><div><span>CLOUD LINK</span><b>SECURE</b></div><div><span>VOICE</span><b>{voiceMode ? "ACTIVE" : "STANDBY"}</b></div></div></div></section>
            <section className="hud-panel capability-panel"><div className="hud-panel-title">AI CAPABILITIES</div>{["REASONING","LEARNING","ADAPTATION","STRATEGY","MEMORY"].map((name,i)=><div className="capability-row" key={name}><span>{name}</span><div><i style={{width:[92,84,88,96,76][i]+"%"}}/></div><b>{["92","84","88","96","76"][i]}%</b></div>)}</section>
            <section className="hud-panel log-panel"><div className="hud-panel-title">SYSTEM LOG <span>SESSION</span></div><p><time>00:01</time> CORE INITIALIZED</p><p><time>00:02</time> SECURE SESSION OPEN</p><p><time>00:03</time> MEMORY LINK READY</p><p><time>00:04</time> AWAITING INPUT</p></section>
          </div>
          <div className="hud-center">
            <div className="hud-core-label"><i/> CENTRAL INTELLIGENCE <i/></div>
            <div className="hud-reactor"><div className="reactor-ring reactor-ring-a"/><div className="reactor-ring reactor-ring-b"/><div className="reactor-ring reactor-ring-c"/><div className="reactor-crosshair"/><div className="reactor-core"><div className="core-inner"/><div className="core-axis core-axis-one"/><div className="core-axis core-axis-two"/></div><div className="reactor-caption">ULTRON <span>CORE</span></div></div>
            <div className="hud-motto">INTELLIGENCE IS THE <b>ULTIMATE ADVANTAGE.</b></div>
            <div className="hud-center-sub">Awaiting your instruction.</div>
            <button type="button" className="activate-button" onClick={activateUltron} disabled={introActive}><span className="activate-symbol">◈</span> ACTIVATE</button>
            <div className="hud-quick-actions"><button onClick={() => send(undefined,"Analyze my current priorities and recommend the best next step.")}>ANALYZE</button><button onClick={() => send(undefined,"Help me develop and build an idea.")}>BUILD</button><button onClick={() => send(undefined,"Research a topic and give me a strategic summary.")}>RESEARCH</button></div>
          </div>
          <div className="hud-column hud-right">
            <section className="hud-panel network-panel"><div className="hud-panel-title">NETWORK OVERVIEW <span>LOCAL</span></div><div className="network-visual"><div className="network-globe"><i/><i/><i/><b/></div><span className="network-point p1"/><span className="network-point p2"/><span className="network-point p3"/><span className="network-point p4"/></div><div className="network-foot"><span>SECURE CHANNEL</span><b>ENCRYPTED</b></div></section>
            <section className="hud-panel objective-panel"><div className="hud-panel-title">CURRENT DIRECTIVE</div><p><b>01</b> &nbsp; THINK WITH PRECISION</p><p><b>02</b> &nbsp; BUILD WITH PURPOSE</p><p><b>03</b> &nbsp; IMPROVE CONTINUOUSLY</p></section>
            <section className="hud-panel power-panel"><div className="hud-panel-title">SYSTEM INTEGRITY</div><div className="power-gauge"><div><strong>READY</strong><small>ALL CORE SERVICES</small></div></div><div className="power-caption">OPERATIONAL STATE</div></section>
          </div>
        </div>
        <div className="hud-footer"><span>ULTRON OS / PERSONAL INTELLIGENCE</span><span>SECURE SESSION <i/> ENCRYPTED</span></div>
      </div> : <div className="messages">{active.messages.map((m) => <article className={m.role === "user" ? "message user-message" : "message assistant-message"} key={m.id}>{m.role === "assistant" && <div className="message-avatar">U</div>}<div className="message-content"><div className="message-label">{m.role === "user" ? "YOU" : "ULTRON"}</div><div className="message-text">{m.content}</div></div></article>)}{busy && <div className="message assistant-message"><div className="message-avatar">U</div><div className="message-content"><div className="message-label">ULTRON</div><div className="typing"><i/><i/><i/></div></div></div>}<div ref={endRef} /></div>}</div>
      <div className={voiceMode ? "composer-area live-voice-area" : "composer-area"}>{voiceMode && <div className="live-voice-status"><span className={listening ? "live-pulse listening" : speaking ? "live-pulse speaking" : "live-pulse"} />{listening ? "ULTRON IS LISTENING — SPEAK NATURALLY" : speaking ? "ULTRON IS SPEAKING" : "VOICE SESSION ACTIVE"}<button type="button" onClick={toggleVoiceMode}>END SESSION</button></div>}<form className="composer" onSubmit={(e) => send(e)}><textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} placeholder="Message ULTRON... (or: Remember this: ...)" rows={1} /><div className="composer-bottom"><div className="composer-actions"><button type="button" className={voiceMode ? "voice-toggle active" : "voice-toggle"} onClick={toggleVoiceMode} title="Toggle voice mode">◖ {voiceMode ? "VOICE ON" : "VOICE MODE"}</button><button type="button" className={listening ? "mic-button listening" : "mic-button"} onClick={() => startListening()} title={listening ? "Stop listening" : "Speak to ULTRON"} disabled={busy}> {listening ? "■" : "🎙"} </button>{speaking && <span className="speaking-label">ULTRON SPEAKING</span>}<span className="composer-hint"><span>↵</span> to send <span>⇧ ↵</span> for new line</span></div><button className="send-button" type="submit" disabled={!input.trim() || busy}>{busy ? <span className="spinner"/> : "↑"}</button></div></form><div className="disclaimer">Chats sync to your private account. Memories are saved only when you explicitly ask.</div></div>
    </section>
  </main>;
}
