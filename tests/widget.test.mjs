import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../public/widget.js", import.meta.url), "utf8");

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.style = new Map();
    this.style.setProperty = this.style.set.bind(this.style);
    this.attributes = {};
    this.listeners = {};
    this.value = "";
    this.textContent = "";
  }
  append(...children) {
    for (const child of children) {
      child.parent = this;
      this.children.push(child);
    }
  }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  attachShadow() { this.shadowRoot = new Element("shadow"); return this.shadowRoot; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  emit(name) { return this.listeners[name]?.({ preventDefault() {} }); }
  focus() {}
  remove() { this.parent.children = this.parent.children.filter((child) => child !== this); }
  getBoundingClientRect() { return { top: 0 }; }
  all(predicate) { return this.children.flatMap((child) => [...(predicate(child) ? [child] : []), ...child.all(predicate)]); }
  one(predicate) { return this.all(predicate)[0]; }
  get elements() { return { namedItem: (name) => this.one((element) => element.name === name) }; }
}

function widget({ practiceId = "test-practice", apiBase, serve }) {
  const body = new Element("body");
  const script = { src: "https://widget.example/widget.js", dataset: { practiceId, apiBase } };
  const requests = [];
  runInNewContext(source, {
    URL, crypto, sessionStorage: new Map(),
    document: {
      body, currentScript: script, baseURI: "https://practice.example/",
      createElement: (tag) => new Element(tag), querySelectorAll: () => [],
    },
    fetch: async (url, options) => {
      const values = options.body ? JSON.parse(options.body) : undefined;
      requests.push({ url, values, credentials: options.credentials });
      return serve(url, values);
    },
    FormData: class {
      constructor(form) { return form.all((element) => element.name).map(({ name, value }) => [name, value]); }
    },
  });
  return { root: body.children[0]?.shadowRoot, body, requests };
}

const closed = { isOpen: false, hoursSummary: "Mon: 8:00 AM–5:00 PM" };
const offices = [
  { id: "downtown", name: "Downtown", is_default: true, officeStatus: closed, bookingUrl: "javascript:alert(1)" },
  { id: "westside", name: "Westside", officeStatus: { ...closed, isOpen: true }, bookingUrl: "https://booking.example/westside" },
];
const success = (value) => ({ ok: true, json: async () => value });

test("embedded widget mounts a branded shadow UI, selects an office, and captures a lead", async () => {
  const { body, root, requests } = widget({
    serve(url, data) {
      if (url.endsWith("/config")) return success({ widget_title: "Dental desk", brand_color: "#123456", welcome_message: "Welcome!", locations: offices });
      if (url.endsWith("/chat")) return success(data.locationId
        ? { conversationId: "dialog", selectedLocationId: data.locationId, reply: "Westside has Saturday appointments.", detectedIntent: "appointment", officeStatus: offices[1].officeStatus, suggestLeadCapture: true }
        : { conversationId: "dialog", reply: "Which office?", needsLocationSelection: true, locations: offices, officeStatus: null, detectedIntent: "appointment", suggestLeadCapture: true });
      if (url.endsWith("/leads")) return success({});
      throw new Error("Unexpected request");
    },
  });
  await setImmediate();
  assert.equal(body.children[0].style.get("--brand"), "#123456");
  assert.equal(requests[0].url, "https://widget.example/api/widget/test-practice/config");
  assert.equal(requests[0].credentials, "omit");
  const pick = (className) => root.one((node) => node.className === className);
  assert.equal(pick("panel").hidden, true);
  pick("launcher").emit("click");
  assert.equal(pick("panel").hidden, false);
  assert.equal(pick("heading").textContent, "Dental desk");
  assert.equal(pick("badge").textContent, "Closed now");
  assert.match(pick("hours").textContent, /8:00 AM/);
  assert.equal(pick("bubble").textContent, "Welcome!");
  const online = root.one((node) => node.tag === "a" && node.textContent === "Book Online");
  assert.equal(online.hidden, true);
  const message = pick("composer").one((node) => node.tag === "input");
  message.value = "Book an appointment";
  pick("composer").emit("submit");
  await setImmediate();
  assert.equal(pick("actions").children.length, 2);
  assert.equal(online.hidden, true);
  pick("actions").children[1].emit("click");
  await setImmediate();
  assert.equal(requests[2].values.locationId, "westside");
  assert.equal(requests[2].values.conversationId, "dialog");
  assert.equal(pick("badge").textContent, "Open now");
  assert.equal(pick("lead").elements.namedItem("intent").value, "appointment");
  assert.equal(online.hidden, false);
  assert.equal(online.attributes.href, offices[1].bookingUrl);
  assert.equal(online.target, "_blank");
  assert.equal(online.rel, "noopener noreferrer");
  const lead = pick("lead");
  lead.elements.namedItem("name").value = "Visitor";
  lead.elements.namedItem("phone").value = "312-555-0100";
  lead.elements.namedItem("email").value = "visitor@example.test";
  lead.elements.namedItem("message").value = "Please call.";
  await lead.emit("submit");
  assert.equal(requests.at(-1).values.locationId, "westside");
  assert.equal(requests.at(-1).values.email, "visitor@example.test");
  assert.equal(Boolean(pick("lead")), false);
  assert.ok(root.one((node) => node.textContent.includes("Your inquiry was saved")));
  const picker = root.one((node) => node.attributes["aria-label"] === "Choose office location");
  for (const id of ["downtown", ""]) {
    picker.value = id;
    picker.emit("change");
    assert.equal(online.hidden, true);
    assert.equal(online.attributes.href, undefined);
  }
});

test("widget ignores empty embeds and recovers from a config failure using the API override", async () => {
  assert.equal(widget({ practiceId: "", serve() {} }).root, undefined);
  let attempts = 0;
  const { root, requests } = widget({
    apiBase: "https://api.example/pilot/",
    serve() {
      return ++attempts === 1 ? { ok: false, json: async () => ({ error: "Practice unavailable" }) }
        : success({ welcome_message: "We are back", locations: [] });
    },
  });
  await setImmediate();
  assert.ok(root.one((node) => node.className === "status" && node.textContent === "Practice unavailable"));
  root.one((node) => node.className === "launcher").emit("click");
  await setImmediate();
  assert.equal(requests[1].url, "https://api.example/pilot/api/widget/test-practice/config");
  assert.ok(root.one((node) => node.className === "bubble" && node.textContent === "We are back"));
  assert.equal(root.one((node) => node.tag === "select").hidden, true);
  root.one((node) => node.textContent === "Book / Contact Us").emit("click");
  assert.equal(root.one((node) => node.className === "lead").elements.namedItem("locationId"), undefined);
});
