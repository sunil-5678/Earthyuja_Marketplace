import { useState } from "react";
import Link from "next/link";
import { getServerSession } from "next-auth/next";
import { signIn } from "next-auth/react";
import { authOptions } from "../lib/auth";
import PasswordField from "../components/PasswordField";

export async function getServerSideProps(context) {
  const session = await getServerSession(context.req, context.res, authOptions);
  if (session?.user?.id) return { redirect: { destination: "/", permanent: false } };
  return { props: {} };
}

export default function Login() {
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    const form = new FormData(event.currentTarget);
    const result = await signIn("credentials", {
      identifier: form.get("identifier"),
      password: form.get("password"),
      redirect: false
    });
    setSubmitting(false);
    if (result?.error) {
      setError("We couldn't sign you in with those details.");
      return;
    }
    window.location.assign("/");
  }

  return (
    <main className="login-page">
      <div className="login-art">
        <div className="login-brand"><span className="brand-mark">✳</span> Earthyuja</div>
        <div className="login-quote">
          <p className="eyebrow">A better way to stay in supply</p>
          <h1>Fresh produce.<br />Clear communication.</h1>
          <p>One calm place for kitchens, growers, and the people who bring them together.</p>
        </div>
        <div className="login-art-note">Made for the people behind every good meal.</div>
      </div>
      <section className="login-form-wrap">
        <form className="login-form" onSubmit={handleSubmit}>
          <p className="eyebrow">Welcome back</p>
          <h2>Sign in to Earthyuja</h2>
          <p className="subtitle">Use the account details provided by your administrator.</p>
          <label className="field">Email, phone, or username<input name="identifier" type="text" autoComplete="username" required autoFocus /></label>
          <PasswordField name="password" autoComplete="current-password" required />
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button-primary full-width" disabled={submitting}>{submitting ? "Signing in…" : "Sign in"}</button>
          <p className="login-footnote">New to Earthyuja? <Link href="/signup">Register as a restaurant or vendor</Link>.</p>
        </form>
      </section>
    </main>
  );
}
