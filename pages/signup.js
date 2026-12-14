import { useState } from "react";
import Link from "next/link";
import PasswordField from "../components/PasswordField";

async function submitSignup(payload) {
  const response = await fetch("/api/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Signup could not be submitted.");
}

export default function Signup() {
  const [kind, setKind] = useState("RESTAURANT");
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      await submitSignup({
        kind,
        name: form.get("name"),
        businessName: form.get("businessName"),
        location: form.get("location"),
        phone: form.get("phone"),
        email: form.get("email") || "",
        password: form.get("password")
      });
      setSubmitted(true);
      event.currentTarget.reset();
    } catch (signupError) {
      setError(signupError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-art">
        <div className="login-brand"><span className="brand-mark">✳</span> Earthyuja</div>
        <div className="login-quote">
          <p className="eyebrow">Join the fresh supply network</p>
          <h1>Better connections.<br />Better produce.</h1>
          <p>Register your restaurant or vendor business. The Earthyuja administrator will review the request before activating your dashboard.</p>
        </div>
        <div className="login-art-note">Made for the people behind every good meal.</div>
      </div>
      <section className="login-form-wrap">
        {submitted ? (
          <div className="login-form">
            <p className="eyebrow">Request received</p>
            <h2>Thanks for registering</h2>
            <p className="subtitle">Your request is pending administrator approval. Your dashboard will be available after approval.</p>
            <Link className="button button-primary full-width signup-link" href="/login">Return to sign in</Link>
          </div>
        ) : (
          <form className="login-form signup-form" onSubmit={handleSubmit}>
            <p className="eyebrow">Create an account</p>
            <h2>Register with Earthyuja</h2>
            <label className="field">I am registering as
              <select value={kind} onChange={event => setKind(event.target.value)}>
                <option value="RESTAURANT">Restaurant owner</option>
                <option value="VENDOR">Vegetable vendor</option>
              </select>
            </label>
            <label className="field">Your name<input name="name" minLength="2" maxLength="120" required /></label>
            <label className="field">{kind === "RESTAURANT" ? "Restaurant name" : "Vendor / business name"}<input name="businessName" minLength="2" maxLength="120" required /></label>
            <label className="field">Location / address<input name="location" minLength="3" maxLength="300" required /></label>
            <label className="field">Phone number<input name="phone" type="tel" minLength="8" maxLength="20" required /></label>
            <label className="field">Email address <small>Optional</small><input name="email" type="email" maxLength="254" /></label>
            <PasswordField name="password" minLength="12" maxLength="128" autoComplete="new-password" required />
            <small className="field-hint">Use at least 12 characters. Your dashboard activates after admin approval.</small>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-primary full-width" disabled={busy}>{busy ? "Submitting…" : "Submit for approval"}</button>
            <p className="login-footnote">Already registered? <Link href="/login">Sign in</Link></p>
          </form>
        )}
      </section>
    </main>
  );
}
