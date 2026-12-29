"use client";

import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { browserApi, errorText } from "@/lib/browser-api";
import type { Day, LocationSuggestion, OfficeHours } from "@/lib/types";

type Office = {
  id: string; name: string; address: string; phone: string | null; notification_email: string | null;
  timezone: string; hours: OfficeHours; is_default: boolean; bookingUrl?: string;
};

const week: [Day, string][] = [
  ["mon", "Monday"], ["tue", "Tuesday"], ["wed", "Wednesday"], ["thu", "Thursday"],
  ["fri", "Friday"], ["sat", "Saturday"], ["sun", "Sunday"],
];

export function LocationsTab() {
  const [locations, setLocations] = useState<Office[]>();
  const [editing, setEditing] = useState<string>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>();
  const [draft, setDraft] = useState<LocationSuggestion>();
  const [detecting, setDetecting] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(true);
  const existing = locations?.find(({ id }) => id === editing);

  useEffect(() => {
    let active = true;
    browserApi<{ locations: Office[] }>("/api/locations").then(
      (data) => { if (active) setLocations(data.locations); },
      (failure) => { if (active) setError(errorText(failure)); },
    );
    browserApi<{ locations: LocationSuggestion[]; cached: boolean }>("/api/locations/extract").then(
      ({ locations, cached }) => { if (active && cached) setSuggestions(locations); },
      (failure) => { if (active) setError(errorText(failure)); },
    ).finally(() => { if (active) setLoadingSuggestions(false); });
    return () => { active = false; };
  }, []);

  function select(id?: string, suggestion?: LocationSuggestion) {
    setEditing(id);
    setDraft(suggestion);
    setError("");
    setNotice("");
    setRevision((value) => value + 1);
  }

  async function detect() {
    setDetecting(true);
    setError("");
    setNotice("");
    setSuggestions(undefined);
    try {
      const { locations: detected } = await browserApi<{ locations: LocationSuggestion[] }>("/api/locations/extract", "POST");
      setSuggestions(detected);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setDetecting(false);
    }
  }

  const addressKey = (value: string) => value.toLowerCase().replace(/[^\p{L}\d]/gu, "");
  const newSuggestions = suggestions?.filter(({ address }) => !locations?.some((office) => addressKey(office.address) === addressKey(address)));

  async function save(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { location } = await browserApi<{ location: Office }>(
        existing ? `/api/locations/${existing.id}` : "/api/locations", existing ? "PATCH" : "POST", body,
      );
      setLocations((previous) => [...(previous ?? []).filter(({ id }) => id !== location.id).map((item) =>
        location.is_default ? { ...item, is_default: false } : item), location].sort((a, b) => a.name.localeCompare(b.name)));
      setEditing(location.id);
      setDraft(undefined);
      setNotice(existing ? "Location updated." : "Location added.");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  async function remove(office: Office) {
    if (!window.confirm(`Delete ${office.name}? Existing inquiries will be kept without this location.`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await browserApi(`/api/locations/${office.id}`, "DELETE");
      setLocations((previous) => previous?.filter(({ id }) => id !== office.id));
      if (editing === office.id) setEditing(undefined);
      setNotice("Location deleted.");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dash-grid">
      <section className="dc-card">
        <h2>Practice locations</h2>
        <p className="dc-muted">Confirmed offices control live open/closed status and lead routing. Review suggested details from your website before saving.</p>
        {notice && <p className="dc-alert" role="status">{notice}</p>}
        {error && <p className="dc-alert dc-error" role="alert">{error}</p>}
        {locations ? (
          locations.length ? <ul className="location-list">
            {locations.map((location) => (
              <li key={location.id}>
                <div><strong>{location.name}</strong> {location.is_default && <span className="dc-badge">Default</span>}<p>{location.address}</p>
                  {location.bookingUrl && <a className="dc-link" href={location.bookingUrl} target="_blank" rel="noopener noreferrer">Online booking</a>}
                </div>
                <div className="dc-actions">
                  <button className="dc-button dc-small" type="button" onClick={() => select(location.id)} disabled={busy} aria-label={`Edit ${location.name}`}>Edit</button>
                  <button className="dc-button dc-small dc-danger" type="button" onClick={() => remove(location)} disabled={busy} aria-label={`Delete ${location.name}`}><Trash2 size={15} aria-hidden="true" /></button>
                </div>
              </li>
            ))}
          </ul> : <p className="empty-state">No locations yet. Add your first office using the form.</p>
        ) : !error && <p className="dc-muted" role="status">Loading locations…</p>}
        <div className="dc-actions">
          <button className="dc-button" type="button" disabled={busy} onClick={() => select()}><Plus size={16} aria-hidden="true" /> New location</button>
          <button className="dc-button" type="button" disabled={busy || detecting || loadingSuggestions} onClick={detect}>{detecting ? "Detecting offices…" : "Detect from crawled site"}</button>
        </div>
        {newSuggestions && (newSuggestions.length ? <ul className="location-list">
          {newSuggestions.map((suggestion) => <li key={suggestion.address}>
            <div><strong>{suggestion.name}</strong><p>{suggestion.address}</p></div>
            <button className="dc-button dc-small" type="button" disabled={busy} onClick={() => select(undefined, suggestion)}>Add office</button>
          </li>)}
        </ul> : <p className="dc-muted" role="status">No new offices found. Crawl your website first or add an office manually.</p>)}
      </section>
      <LocationEditor key={`${existing?.id ?? "new"}:${revision}`} existing={existing} suggestion={draft} busy={busy} save={save} />
    </div>
  );
}

function LocationEditor({ existing, suggestion, busy, save }: { existing?: Office; suggestion?: LocationSuggestion; busy: boolean; save: (body: Record<string, unknown>) => void }) {
  const initial = existing ?? suggestion;
  const [hours, setHours] = useState<OfficeHours>(initial?.hours ?? {});

  function addInterval(day: Day) {
    setHours((current) => ({ ...current, [day]: [...(current[day] ?? []), { open: "09:00", close: "17:00" }] }));
  }

  function removeInterval(day: Day, index: number) {
    setHours((current) => ({ ...current, [day]: current[day]?.filter((_, slot) => slot !== index) ?? [] }));
  }

  function changeInterval(day: Day, index: number, field: "open" | "close", value: string) {
    setHours((current) => ({ ...current, [day]: current[day]?.map((interval, slot) =>
      slot === index ? { ...interval, [field]: value } : interval) ?? [] }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    save({ ...Object.fromEntries(values), hours, is_default: values.has("is_default") });
  }

  return (
    <section className="dc-card">
      <h2>{existing ? `Edit ${existing.name}` : suggestion ? "Review suggested office" : "Add a location"}</h2>
      <form className="dc-form" onSubmit={submit}>
        <label>Location name<input name="name" defaultValue={initial?.name} maxLength={120} required /></label>
        <label>Address<input name="address" defaultValue={initial?.address} maxLength={300} required /></label>
        <label>Online booking URL<input type="url" name="bookingUrl" defaultValue={existing?.bookingUrl} maxLength={2048}
          placeholder="https://... (NexHealth, Zocdoc, Open Dental, etc.)" /></label>
        <div className="paired-fields">
          <label>Phone<input type="tel" name="phone" defaultValue={initial?.phone ?? ""} maxLength={40} /></label>
          <label>Notification email<input type="email" name="notification_email" maxLength={254} defaultValue={existing?.notification_email ?? ""} /></label>
        </div>
        <label>Time zone<input name="timezone" list="location-timezones" defaultValue={initial?.timezone ?? (suggestion ? "" : "America/Chicago")} maxLength={80} required />
          <datalist id="location-timezones">
            {["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "UTC", "Europe/London"].map((tz) => <option key={tz} value={tz} />)}
          </datalist>
        </label>
        <label className="checkbox-field"><input type="checkbox" name="is_default" defaultChecked={existing?.is_default} /> Make this the default location</label>
        <fieldset className="weekly-hours">
          <legend>Weekly office hours</legend>
          {week.map(([day, label]) => {
            const intervals = hours[day] ?? [];
            return (
              <div key={day} className="hours-day">
                <div className="hours-label"><strong>{label}</strong>{intervals.length === 0 && <span>{suggestion ? "No hours entered" : "Closed"}</span>}</div>
                <div className="hours-intervals">
                  {intervals.map((interval, i) => (
                    <div className="hours-interval" key={i}>
                      <input type="time" value={interval.open} aria-label={`${label} opening time ${i + 1}`} required onChange={(event) => changeInterval(day, i, "open", event.target.value)} />
                      <span>–</span>
                      <input type="time" value={interval.close} aria-label={`${label} closing time ${i + 1}`} required onChange={(event) => changeInterval(day, i, "close", event.target.value)} />
                      <button type="button" className="dc-button dc-small dc-danger" onClick={() => removeInterval(day, i)} aria-label={`Remove ${label} hours ${i + 1}`}>×</button>
                    </div>
                  ))}
                  {intervals.length < 5 && <button type="button" className="dc-button dc-small" onClick={() => addInterval(day)} aria-label={`Add ${label} hours`}>Add hours</button>}
                </div>
              </div>
            );
          })}
        </fieldset>
        <button className="dc-button dc-primary" type="submit" disabled={busy}>{busy ? "Saving…" : existing ? "Save location" : "Add location"}</button>
      </form>
    </section>
  );
}
