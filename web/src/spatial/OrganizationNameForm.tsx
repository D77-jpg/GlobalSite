import { useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { errors, messages, type Locale } from "../i18n";

export function OrganizationNameForm({
  initialName,
  locale,
  canEdit,
  onSaved,
}: {
  initialName: string;
  locale: Locale;
  canEdit: boolean;
  onSaved: (name: string) => void | Promise<void>;
}) {
  const copy = messages[locale];
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canEdit || busy || !name.trim()) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const result = await api<{ name: string }>("/organization", "PATCH", {
        name: name.trim(),
      });
      setName(result.name);
      await onSaved(result.name);
      setSaved(true);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(errors[code]?.[locale === "zh" ? 0 : 1] ?? copy.failed);
    } finally {
      setBusy(false);
    }
  }

  if (!canEdit)
    return (
      <p>
        {initialName} · {copy.readOnly}
      </p>
    );
  return (
    <form className="sn-org-form" onSubmit={save}>
      <label className="sn-field">
        <span className="sn-label">{copy.organizationName}</span>
        <input
          className="sn-input"
          name="name"
          required
          disabled={busy}
          value={name}
          onChange={(event) => {
            setName(event.currentTarget.value);
            setError("");
            setSaved(false);
          }}
        />
      </label>
      <div className="sn-page-head-actions">
        {error && <span role="alert">{error}</span>}
        {saved && <span role="status">{copy.saved}</span>}
        <button
          className="sn-btn is-primary"
          type="submit"
          disabled={busy || !name.trim()}
        >
          {busy ? copy.saving : copy.save}
        </button>
      </div>
    </form>
  );
}
