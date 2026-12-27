"use client";

import { FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [intro, setIntro] = useState(false);
  const startupAudio = useRef<HTMLAudioElement | null>(null);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");

    // Start audio directly from the user's click so browser autoplay rules allow it.
    const audio = new Audio("/ultron-startup.mp3");
    startupAudio.current = audio;
    audio.volume = 0.82;
    void audio.play().catch((playError) => {
      console.warn("ULTRON startup audio could not autoplay:", playError);
    });

    try {
      const supabase = createClient();
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authError) throw authError;

      setIntro(true);
      await new Promise((resolve) => window.setTimeout(resolve, 3000));
      router.replace("/");
      router.refresh();
    } catch (err) {
      audio.pause();
      audio.currentTime = 0;
      startupAudio.current = null;
      setError(err instanceof Error ? err.message : "Unable to sign in. Check your credentials.");
      setBusy(false);
    }
  }

  if (intro) {
    return (
      <main className="ultron-intro" aria-label="ULTRON startup">
        <div className="intro-grid" />
        <div className="intro-vignette" />
        <div className="intro-content">
          <div className="intro-overline"><i /> PERSONAL INTELLIGENCE SYSTEM <i /></div>
          <h1 className="intro-word">ULTRON</h1>
          <div className="intro-line" />
          <p className="intro-status">SYSTEM ONLINE <span>／</span> ACCESS GRANTED</p>
        </div>
        <div className="intro-corner intro-corner-left">U / 07.0</div>
        <div className="intro-corner intro-corner-right">SECURE SESSION ESTABLISHED</div>
      </main>
    );
  }

  return (
    <main className="auth-shell">
      <form className="auth-card" onSubmit={signIn}>
        <div className="brand-mark auth-mark"><span>U</span></div>
        <div className="auth-eyebrow">PRIVATE ACCESS</div>
        <h1>Welcome back<span>.</span></h1>
        <p>Sign in to your personal ULTRON workspace.</p>
        <label htmlFor="email">EMAIL</label>
        <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} />
        <label htmlFor="password">PASSWORD</label>
        <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={busy} />
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button className="auth-submit" disabled={busy}>{busy ? "AUTHENTICATING..." : "SIGN IN"}</button>
        <small>Account creation is disabled in the app. Create your owner account in Supabase first.</small>
      </form>
    </main>
  );
}
