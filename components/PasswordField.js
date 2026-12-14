import { useId, useState } from "react";

export default function PasswordField({ label = "Password", id, ...inputProps }) {
  const [visible, setVisible] = useState(false);
  const generatedId = useId();
  const inputId = id || generatedId;

  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      <span className="password-input-wrap">
        <input {...inputProps} id={inputId} type={visible ? "text" : "password"} />
        <button
          type="button"
          className="password-toggle"
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          onClick={() => setVisible(value => !value)}
        >
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
            {visible ? (
              <circle cx="12" cy="12" r="3" />
            ) : (
              <>
                <path d="m3 3 18 18" />
                <path d="M10.6 5.2A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a14.6 14.6 0 0 1-3.1 3.9M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7c1.4 0 2.7-.3 3.8-.8" />
              </>
            )}
          </svg>
        </button>
      </span>
    </div>
  );
}
