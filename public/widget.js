(function () {
  "use strict";

  const script = document.currentScript;
  const practiceId = script?.dataset.practiceId?.trim();
  if (!practiceId || !script.src) return;
  let apiBase;
  try {
    const source = new URL(script.src, document.baseURI);
    const api = new URL(script.dataset.apiBase || source.origin, document.baseURI);
    if (!["http:", "https:"].includes(api.protocol) || api.username || api.password) return;
    apiBase = api.origin + api.pathname.replace(/\/+$/, "");
  } catch {
    return;
  }

  const css = `
    :host { all: initial; position: fixed; inset: auto max(18px, env(safe-area-inset-right)) max(18px, env(safe-area-inset-bottom)) auto; z-index: 2147483000; color: #18332f; font: 14px/1.45 system-ui, sans-serif; --brand: #0f766e; --on-brand: #fff; }
    *, *::before, *::after { box-sizing: border-box; }
    [hidden] { display: none !important; }
    button, input, select, textarea { font: inherit; }
    button { cursor: pointer; }
    button:disabled { cursor: not-allowed; opacity: .62; }
    :focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
    .launcher, .primary { border: 0; background: var(--brand); color: var(--on-brand); font-weight: 700; }
    .launcher { display: flex; gap: 9px; align-items: center; margin-left: auto; border-radius: 999px; padding: 13px 19px; box-shadow: 0 8px 28px #163a3a40; }
    .launcher-icon { display: inline-grid; place-items: center; width: 21px; height: 18px; border: 1.5px solid currentColor; border-radius: 6px; font-size: 10px; }
    .panel { display: flex; flex-direction: column; width: min(390px, calc(100vw - 36px)); height: min(590px, calc(100vh - 91px)); height: min(590px, calc(100dvh - 91px)); margin-bottom: 12px; background: #fff; border: 1px solid #d7e5e1; border-radius: 18px; box-shadow: 0 18px 64px #163a3a36; overflow: hidden; }
    .head { background: var(--brand); color: var(--on-brand); padding: 15px 17px 13px; }
    .head-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
    .heading { margin: 0; overflow-wrap: anywhere; font-size: 16px; font-weight: 750; }
    .close { display: grid; place-items: center; width: 32px; height: 32px; flex: none; padding: 0; border: 1px solid currentColor; border-radius: 8px; color: inherit; background: transparent; font-size: 22px; line-height: 1; }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin-top: 8px; }
    .office { position: relative; }
    .badge { cursor: pointer; width: fit-content; border-radius: 999px; padding: 3px 8px; background: #f2f8f5; color: #304b46; font-size: 11px; font-weight: 700; }
    .badge[data-status=open] { background: #d1fae5; color: #065f46; }
    .badge[data-status=closed] { background: #fef3c7; color: #78350f; }
    .hours { position: absolute; z-index: 1; top: 24px; inset-inline-start: 0; min-width: 195px; padding: 10px 12px; border: 1px solid #d7e5e1; border-radius: 10px; background: #fff; box-shadow: 0 8px 20px #163a3a22; color: #18332f; white-space: pre-line; font-size: 12px; }
    .head select { max-width: min(215px, 100%); }
    select, input, textarea { min-width: 0; padding: 8px 9px; border: 1px solid #b9ccc7; border-radius: 8px; background: #fff; color: #18332f; }
    .head select { padding: 4px 7px; font-size: 11px; }
    .stream { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 15px 14px; background: #f6faf8; }
    .bubble { width: fit-content; max-width: 94%; margin: 0 0 10px; padding: 9px 12px; border-radius: 12px 12px 12px 4px; background: #e6f2ee; white-space: pre-wrap; overflow-wrap: anywhere; }
    .visitor { margin-left: auto; border-radius: 12px 12px 4px 12px; background: var(--brand); color: var(--on-brand); }
    .status { color: #96532a; margin: 0 0 7px; font-size: 12px; }
    .actions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .chip { border: 1px solid #b9ccc7; border-radius: 999px; background: #fff; color: #18332f; padding: 5px 11px; font-size: 12px; font-weight: 650; }
    .primary { border-radius: 8px; padding: 8px 12px; }
    .bottom { padding: 9px 12px 12px; border-top: 1px solid #d7e5e1; background: #fff; }
    .bottom-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .online-booking { text-decoration: none; background: var(--brand); color: var(--on-brand); }
    .composer { display: flex; gap: 6px; margin-top: 7px; }
    .composer input { flex: 1; }
    .lead { display: grid; gap: 8px; margin: 4px 0 10px; padding: 11px; border: 1px solid #cfe1dc; border-radius: 12px; background: #fff; }
    .lead.sample { gap: 5px; padding: 9px; }
    .lead.sample .fields { gap: 4px; }
    .lead.sample :is(input, select, textarea) { padding: 4px 7px; }
    .lead strong { font-size: 14px; }
    .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
    .field { display: grid; gap: 3px; font-size: 12px; font-weight: 650; }
    .field input, .field select, .field textarea { width: 100%; font-size: 13px; font-weight: 400; }
    .wide { grid-column: 1 / -1; }
    .privacy { color: #42665e; margin: 0; font-size: 11px; }
  `;

  const el = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  };
  const button = (className, text) => {
    const element = el("button", className, text);
    element.type = "button";
    return element;
  };

  function makeVisitorId() {
    const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    try {
      const key = `dentalchat-visitor:${practiceId}`;
      const existing = sessionStorage.getItem(key);
      if (existing) return existing;
      const created = id();
      sessionStorage.setItem(key, created);
      return created;
    } catch {
      return id();
    }
  }

  async function request(path, body) {
    const response = await fetch(apiBase + path, {
      mode: "cors", credentials: "omit",
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
    let data;
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok) throw new Error(data.error || "Please try again in a moment.");
    return data;
  }

  function mount() {
    if ([...document.querySelectorAll("[data-dentalchat-widget]")].some((node) => node.dataset.dentalchatWidget === practiceId)) return;
    const host = el("div");
    host.dataset.dentalchatWidget = practiceId;
    const root = host.attachShadow({ mode: "open" });
    const styles = el("style", "", css);
    const trigger = button("launcher");
    const triggerIcon = el("span", "launcher-icon", "•••");
    triggerIcon.setAttribute("aria-hidden", "true");
    const triggerText = el("span", "", "Chat with us");
    trigger.append(triggerIcon, triggerText);
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", "chat-panel");
    const panel = el("section", "panel");
    panel.id = "chat-panel";
    panel.hidden = true;
    panel.setAttribute("aria-labelledby", "chat-heading");
    const head = el("header", "head");
    const headRow = el("div", "head-row");
    const title = el("h2", "heading", "DentalChat Assistant");
    title.id = "chat-heading";
    const close = button("close", "×");
    close.setAttribute("aria-label", "Close chat");
    headRow.append(title, close);
    const controls = el("div", "controls");
    const office = el("details", "office");
    office.hidden = true;
    const badge = el("summary", "badge");
    const hours = el("div", "hours");
    office.append(badge, hours);
    const picker = el("select");
    picker.hidden = true;
    picker.setAttribute("aria-label", "Choose office location");
    controls.append(office, picker);
    head.append(headRow, controls);
    const stream = el("div", "stream");
    const messages = el("div");
    messages.setAttribute("role", "log");
    messages.setAttribute("aria-live", "polite");
    const status = el("p", "status");
    status.setAttribute("role", "status");
    status.hidden = true;
    const choices = el("div", "actions");
    choices.hidden = true;
    stream.append(messages, status, choices);
    const bottom = el("footer", "bottom");
    const book = button("chip", "Book / Contact Us");
    book.disabled = true;
    const bookOnline = el("a", "chip online-booking", "Book Online");
    bookOnline.hidden = true;
    bookOnline.target = "_blank";
    bookOnline.rel = "noopener noreferrer";
    const bottomActions = el("div", "bottom-actions");
    bottomActions.append(book, bookOnline);
    const composer = el("form", "composer");
    const input = el("input");
    input.placeholder = "Ask a question…";
    input.setAttribute("aria-label", "Your message");
    input.maxLength = 1200;
    input.disabled = true;
    const send = button("primary", "Send");
    send.type = "submit";
    send.disabled = true;
    composer.append(input, send);
    bottom.append(bottomActions, composer);
    panel.append(head, stream, bottom);
    root.append(styles, panel, trigger);
    document.body.append(host);

    let visitorId;
    let sampleOnly = false;
    let conversationId;
    let selectedLocationId;
    let locations = [];
    let configReady = false;
    let loadingConfig = false;
    let busy = false;
    let pendingQuestion = "";
    let detectedIntent = "general";
    let leadForm;

    function announce(text) {
      status.hidden = !text;
      status.textContent = text;
      stream.scrollTop = stream.scrollHeight;
    }

    function bubble(text, fromVisitor = false) {
      messages.append(el("p", fromVisitor ? "bubble visitor" : "bubble", text));
      stream.scrollTop = stream.scrollHeight;
    }

    function revealStart(element) {
      stream.scrollTop += element.getBoundingClientRect().top - stream.getBoundingClientRect().top - 12;
    }

    function fillLocations(select, label) {
      select.replaceChildren();
      const blank = el("option", "", label);
      blank.value = "";
      select.append(blank);
      for (const location of locations) {
        const option = el("option", "", location.name);
        option.value = location.id;
        select.append(option);
      }
      select.value = selectedLocationId || "";
    }

    function showHours(officeStatus) {
      office.hidden = !officeStatus;
      office.open = false;
      if (!officeStatus) return;
      const known = Boolean(officeStatus.hoursSummary) && officeStatus.hoursSummary !== "Office hours not available.";
      badge.dataset.status = !known ? "unknown" : officeStatus.isOpen ? "open" : "closed";
      badge.textContent = !known ? "Hours unavailable" : officeStatus.isOpen ? "Open now" : "Closed now";
      hours.textContent = officeStatus.hoursSummary;
    }

    function updateBookingLink() {
      bookOnline.hidden = true;
      bookOnline.removeAttribute("href");
      if (detectedIntent !== "appointment") return;
      const url = locations.find((location) => location.id === selectedLocationId)?.bookingUrl;
      if (!url) return;
      try {
        const parsed = new URL(url);
        if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) return;
        bookOnline.setAttribute("href", parsed.href);
        bookOnline.hidden = false;
      } catch {
        return;
      }
    }

    function chooseLocation(id) {
      selectedLocationId = id || undefined;
      picker.value = id || "";
      const current = locations.find((location) => location.id === id) || locations.find((location) => location.is_default);
      showHours(current?.officeStatus);
      updateBookingLink();
      if (leadForm?.elements.namedItem("locationId")) leadForm.elements.namedItem("locationId").value = id || "";
      if (pendingQuestion && id) void sendQuestion(pendingQuestion, false);
    }

    async function loadConfig() {
      if (loadingConfig || configReady) return;
      loadingConfig = true;
      announce("Connecting to the practice…");
      try {
        const config = await request(`/api/widget/${encodeURIComponent(practiceId)}/config`);
        title.textContent = config.widget_title || config.practiceName || "DentalChat Assistant";
        if (/^#[a-f\d]{6}$/i.test(config.brand_color)) {
          const channels = config.brand_color.slice(1).match(/../g).map((hex) => Number.parseInt(hex, 16) / 255)
            .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
          const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
          host.style.setProperty("--brand", config.brand_color);
          host.style.setProperty("--on-brand", luminance > 0.179 ? "#000" : "#fff");
        }
        locations = Array.isArray(config.locations) ? config.locations : [];
        sampleOnly = config.sampleOnly === true;
        if (sampleOnly) book.textContent = "Try a sample inquiry";
        else visitorId = makeVisitorId();
        selectedLocationId = locations.length === 1 ? locations[0].id : undefined;
        fillLocations(picker, "Choose location");
        picker.hidden = locations.length < 2;
        chooseLocation(selectedLocationId);
        configReady = true;
        input.disabled = send.disabled = book.disabled = false;
        announce("");
        bubble(config.welcome_message || "Hi! How can we help you today?");
        if (sampleOnly) {
          for (const question of ["Do you offer dental implants?", "Do you accept Delta Dental?", "What are your hours?"]) {
            const chip = button("chip", question);
            chip.addEventListener("click", () => void sendQuestion(question));
            choices.append(chip);
          }
          choices.hidden = false;
        }
      } catch (error) {
        announce(error instanceof Error ? error.message : "Chat is unavailable.");
      } finally {
        loadingConfig = false;
      }
    }

    function toggle(open) {
      panel.hidden = !open;
      triggerText.textContent = open ? "Close chat" : "Chat with us";
      trigger.setAttribute("aria-expanded", String(open));
      if (open) {
        void loadConfig();
        if (sampleOnly && leadForm) focusSample();
        else (configReady ? input : close).focus();
      } else trigger.focus();
    }

    async function sendQuestion(question, echo = true) {
      if (!configReady || busy || !question) return;
      if (sampleOnly && leadForm) closeSample(false);
      busy = true;
      if (sampleOnly) book.disabled = true;
      send.disabled = true;
      picker.disabled = true;
      choices.hidden = true;
      pendingQuestion = "";
      if (echo) bubble(question, true);
      announce("Looking for an answer…");
      try {
        const reply = await request("/api/chat", { practiceId, conversationId, visitorId, locationId: selectedLocationId, message: question });
        conversationId = reply.conversationId;
        detectedIntent = reply.detectedIntent || "general";
        selectedLocationId = reply.selectedLocationId || undefined;
        picker.value = selectedLocationId || "";
        updateBookingLink();
        showHours(reply.officeStatus);
        announce("");
        bubble(reply.reply);
        if (reply.needsLocationSelection) {
          pendingQuestion = question;
          choices.replaceChildren();
          for (const location of reply.locations || locations) {
            const chip = button("chip", location.name);
            chip.addEventListener("click", () => chooseLocation(location.id));
            choices.append(chip);
          }
          choices.hidden = false;
        }
        if (reply.suggestLeadCapture && !sampleOnly) showLead();
        if (pendingQuestion) revealStart(choices);
      } catch (error) {
        if (!input.value) input.value = question;
        announce(error instanceof Error ? error.message : "The message could not be sent.");
      } finally {
        busy = false;
        if (sampleOnly) book.disabled = false;
        send.disabled = false;
        picker.disabled = false;
      }
    }

    function showLead() {
      if (!configReady) return;
      if (leadForm) {
        const location = leadForm.elements.namedItem("locationId");
        if (location && !location.value && selectedLocationId) location.value = selectedLocationId;
        stream.scrollTop = stream.scrollHeight;
        return;
      }
      const form = el("form", sampleOnly ? "lead sample" : "lead");
      leadForm = form;
      const grid = el("div", "fields");
      const field = (label, control, wide = false) => {
        const row = el("label", wide ? "field wide" : "field", label);
        row.append(control);
        grid.append(row);
      };
      for (const [name, label, type, max, autocomplete] of [
        ["name", "Name", "text", 120, "name"], ["phone", "Phone", "tel", 40, "tel"], ["email", "Email", "email", 254, "email"],
      ]) {
        const control = el("input");
        Object.assign(control, { name, type, maxLength: max, required: true, autocomplete });
        field(label, control, name === "email");
      }
      if (locations.length > 1) {
        const location = el("select");
        location.name = "locationId";
        fillLocations(location, "No preference");
        field("Preferred location", location, true);
      }
      const intent = el("select");
      intent.name = "intent";
      for (const [value, label] of [["appointment", "Appointment"], ["new_patient", "New patient"], ["insurance", "Insurance question"], ["general", "General inquiry"]]) {
        const option = el("option", "", label);
        option.value = value;
        intent.append(option);
      }
      intent.value = detectedIntent;
      field("What can we help with?", intent, true);
      const message = el("textarea");
      Object.assign(message, { name: "message", rows: sampleOnly ? 1 : 2, maxLength: 2000, required: true });
      field("Message or reason", message, true);
      const errorMessage = el("p", "status");
      errorMessage.setAttribute("role", "status");
      errorMessage.hidden = true;
      const submitLabel = sampleOnly ? "Preview inquiry" : "Send inquiry";
      const submit = button("primary", submitLabel);
      submit.type = "submit";
      const note = sampleOnly ? "Fictional details only. Nothing will be saved or sent." :
        "The office will follow up. Please do not include sensitive medical details.";
      form.append(el("strong", "", sampleOnly ? "Sample inquiry" : "Leave an inquiry"), grid,
        el("p", "privacy", note), errorMessage, submit);
      if (sampleOnly) {
        book.textContent = "Back to chat";
        form.tabIndex = -1;
        form.setAttribute("aria-label", "Sample inquiry");
        const example = { name: "Alex Sample", phone: "312-555-0100", email: "alex@example.test", message: "Please call me back." };
        for (const [name, value] of Object.entries(example)) {
          Object.assign(form.elements.namedItem(name), { value, readOnly: true, autocomplete: "off" });
        }
      }
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (submit.disabled) return;
        const data = Object.fromEntries(new FormData(form));
        if (sampleOnly) {
          const office = locations.find(({ id }) => id === data.locationId)?.name || "practice";
          closeSample();
          bubble(`Demo: Alex’s callback request would go to the ${office} inbox. Nothing was saved or sent.`);
          return;
        }
        submit.disabled = true;
        submit.textContent = "Sending…";
        errorMessage.hidden = true;
        try {
          await request("/api/leads", {
            ...data, practiceId, conversationId,
            locationId: (locations.length > 1 ? data.locationId : selectedLocationId) || undefined,
          });
          form.remove();
          leadForm = undefined;
          bubble("Thanks! Your inquiry was saved. The practice can follow up using the details you shared.");
        } catch (error) {
          errorMessage.textContent = error instanceof Error ? error.message : "The inquiry could not be sent.";
          errorMessage.hidden = false;
        } finally {
          submit.disabled = false;
          submit.textContent = submitLabel;
        }
      });
      stream.append(form);
      if (sampleOnly) focusSample();
      else stream.scrollTop = stream.scrollHeight;
    }

    function focusSample() {
      leadForm.focus({ preventScroll: true });
      revealStart(leadForm);
    }

    function closeSample(restoreFocus = true) {
      leadForm.remove();
      leadForm = undefined;
      book.textContent = "Try a sample inquiry";
      if (restoreFocus) book.focus({ preventScroll: true });
    }

    trigger.addEventListener("click", () => toggle(panel.hidden));
    close.addEventListener("click", () => toggle(false));
    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") toggle(false);
    });
    picker.addEventListener("change", () => chooseLocation(picker.value));
    book.addEventListener("click", () => sampleOnly && leadForm ? closeSample() : showLead());
    composer.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text || busy) return;
      input.value = "";
      void sendQuestion(text);
    });
    if (script.dataset.open === "true") toggle(true);
    else void loadConfig();
  }

  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
})();
