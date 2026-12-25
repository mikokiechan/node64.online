"use strict";

// The join guide and header contain the public address and invite.
const addressField = document.querySelector("#address");
const serverAddress = addressField.value.trim();
const inviteCode = new URL(document.querySelector("#invite").href).pathname.split("/").filter(Boolean).pop();
const edition = "java"; // Use "bedrock" for a Bedrock-only server.
const refreshEvery = 60_000;
const countFormat = new Intl.NumberFormat("en-US");

const serverState = document.querySelector("#mc-state");
const playerCount = document.querySelector("#players");
const discordState = document.querySelector("#discord-state");
const refreshButton = document.querySelector(".refresh");
const menuButton = document.querySelector(".menu-button");
const navigation = document.querySelector("#navigation");
const dialog = document.querySelector("#join-dialog");
const copyHelp = document.querySelector(".copy-help");

document.querySelector("#year").textContent = new Date().getFullYear();

// Mobile navigation and join guide
function setMenu(open) {
  navigation.classList.toggle("open", open);
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  menuButton.querySelector("use").setAttribute("href", open ? "#close" : "#menu");
}

menuButton.addEventListener("click", () => setMenu(!navigation.classList.contains("open")));
document.addEventListener("click", (event) => {
  if (!menuButton.contains(event.target)) setMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && navigation.classList.contains("open")) {
    setMenu(false);
    menuButton.focus();
  }
});
document.querySelector(".site-header").addEventListener("focusout", (event) => {
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMenu(false);
});
window.matchMedia("(max-width: 780px)").addEventListener("change", () => setMenu(false));

function markSection() {
  const selected = location.hash === "#about" ? "#about" : "#home";
  navigation.querySelectorAll('a[href^="#"]').forEach((link) => {
    if (link.hash === selected) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
}
window.addEventListener("hashchange", markSection);
markSection();

function openGuide() {
  if (navigation.classList.contains("open")) {
    setMenu(false);
    menuButton.focus();
  }
  if (!dialog.open) dialog.showModal();
}

document.querySelector("[data-join]").addEventListener("click", openGuide);
dialog.querySelector(".close").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => { copyHelp.hidden = true; });
dialog.addEventListener("click", (event) => {
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) {
    dialog.close();
  }
});
addressField.addEventListener("click", () => addressField.select());

// If clipboard access is restricted, leave the real address selected for manual copying.
function showCopied(button) {
  const label = button.querySelector("span");
  const icon = button.querySelector("use");
  const originalLabel = button.dataset.copy;
  copyHelp.hidden = true;
  clearTimeout(button.resetTimer);
  label.textContent = "Copied!";
  icon.setAttribute("href", "#check");
  button.resetTimer = setTimeout(() => {
    label.textContent = originalLabel;
    icon.setAttribute("href", "#copy");
  }, 2100);
}

document.querySelectorAll("[data-copy]").forEach((button) => {
  button.dataset.copy = button.querySelector("span").textContent;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(serverAddress);
      showCopied(button);
    } catch {
      openGuide();
      addressField.focus();
      addressField.select();
      let copied = false;
      try {
        copied = document.execCommand("copy");
      } catch {
        // Keep the selected address available to the visitor.
      }
      if (copied) showCopied(dialog.querySelector("[data-copy]"));
      else copyHelp.hidden = false;
    }
  });
});

// Fetch public status only. A failed HTTP request is not an offline signal.
async function readJSON(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8500);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store"
    });
    if (!response.ok) throw new Error("Status request failed");
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

function setStatus(element, state, text) {
  element.dataset.state = state;
  element.textContent = text;
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

async function checkMinecraft() {
  const address = encodeURIComponent(serverAddress);
  const providers = [
    `https://api.mcstatus.io/v2/status/${edition}/${address}`,
    `https://api.mcsrvstat.us/${edition === "bedrock" ? "bedrock/" : ""}3/${address}`
  ];
  for (const url of providers) {
    let result;
    try {
      result = await readJSON(url);
    } catch {
      continue;
    }
    if (typeof result?.online !== "boolean") continue;

    if (!result.online) {
      setStatus(serverState, "offline", "Offline");
      playerCount.textContent = "0";
      return;
    }

    setStatus(serverState, "online", "Online");
    const players = result.players;
    playerCount.textContent = isCount(players?.online) ? countFormat.format(players.online) : "—";
    if (isCount(players?.online) && isCount(players.max) && players.max > 0) {
      const capacity = document.createElement("small");
      capacity.textContent = " / " + countFormat.format(players.max);
      playerCount.append(capacity);
    }
    return;
  }
  setStatus(serverState, "unknown", "Unavailable");
  playerCount.textContent = "—";
}

async function checkDiscord() {
  try {
    const result = await readJSON(
      `https://discord.com/api/v10/invites/${encodeURIComponent(inviteCode)}?with_counts=true`
    );
    const online = result.approximate_presence_count ?? result.profile?.online_count;
    const total = result.approximate_member_count ?? result.profile?.member_count;
    if (!isCount(online)) throw new Error("Missing Discord presence data");
    setStatus(discordState, "online", countFormat.format(online) + " online");
    discordState.title = isCount(total)
      ? `About ${countFormat.format(online)} online out of ${countFormat.format(total)} members`
      : "Approximate online member count";
  } catch {
    setStatus(discordState, "unknown", "Unavailable");
    discordState.removeAttribute("title");
  }
}

// Update each service independently. Pause polling while the page is hidden.
let updating = false;
let lastCheck = 0;
let nextCheck;
async function refreshStatus() {
  if (updating || document.hidden) return;
  updating = true;
  clearTimeout(nextCheck);
  refreshButton.disabled = true;
  refreshButton.setAttribute("aria-busy", "true");
  await Promise.allSettled([
    checkMinecraft(),
    checkDiscord(),
    new Promise((resolve) => setTimeout(resolve, 1200))
  ]);
  lastCheck = Date.now();
  updating = false;
  refreshButton.disabled = false;
  refreshButton.setAttribute("aria-busy", "false");
  nextCheck = setTimeout(refreshStatus, refreshEvery);
}

refreshButton.addEventListener("click", refreshStatus);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - lastCheck >= refreshEvery) refreshStatus();
});
window.addEventListener("online", refreshStatus);
refreshStatus();
