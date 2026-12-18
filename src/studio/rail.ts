import type { PartRole } from "../engine/types";
import { t as i18n } from "../i18n/index";
import {
  getCompatibleAddRoles,
  type StudioStore,
  type StudioView,
} from "./store";

export interface RailController {
  refresh(): void;
  dispose(): void;
}

const NAV_ITEMS: Array<{ view: StudioView; label: string; icon: string }> = [
  { view: "studio", label: "Studio", icon: "◈" },
  { view: "library", label: "Library", icon: "▤" },
  { view: "notes", label: "Print Notes", icon: "✎" },
  { view: "help", label: "Help", icon: "?" },
];

export function createRail(
  container: HTMLElement,
  store: StudioStore
): RailController {
  container.innerHTML = `
    <nav class="dm-rail-nav" aria-label="Studio sections">
      ${NAV_ITEMS.map(
        (item) => `
        <button type="button" class="dm-rail-btn" data-nav-view="${item.view}" aria-pressed="false">
          <span class="dm-rail-icon" aria-hidden="true">${item.icon}</span>
          <span class="dm-rail-label">${i18n(item.label)}</span>
        </button>
      `
      ).join("")}
    </nav>

    <div class="dm-rail-divider"></div>

    <section class="dm-multipart-bar" data-multipart-bar aria-label="Assembly parts">
      <div class="dm-multipart-head">
        <span class="dm-multipart-title">${i18n("Parts")}</span>
        <span class="dm-multipart-count" data-parts-count>1</span>
      </div>

      <div class="dm-part-pills" data-part-pills></div>

      <div class="dm-part-add-row">
        <select class="dm-mini-select" data-add-part-role aria-label="Part role to add"></select>
        <button type="button" class="dm-chip-btn dm-chip-primary" data-action="add-part">+ Add part</button>
      </div>

      <div class="dm-part-ops-row">
        <button type="button" class="dm-chip-btn" data-action="duplicate-part">${i18n("Duplicate")}</button>
        <button type="button" class="dm-chip-btn dm-chip-danger" data-action="remove-part">${i18n("Delete")}</button>
      </div>
    </section>
  `;

  const navBtns = Array.from(
    container.querySelectorAll<HTMLButtonElement>("[data-nav-view]")
  );
  const pillsEl = container.querySelector<HTMLElement>("[data-part-pills]")!;
  const countEl = container.querySelector<HTMLElement>("[data-parts-count]")!;
  const addRoleSelect = container.querySelector<HTMLSelectElement>("[data-add-part-role]")!;
  const addPartBtn = container.querySelector<HTMLButtonElement>('[data-action="add-part"]')!;
  const dupBtn = container.querySelector<HTMLButtonElement>('[data-action="duplicate-part"]')!;
  const removeBtn = container.querySelector<HTMLButtonElement>('[data-action="remove-part"]')!;

  const refresh = () => {
    for (const btn of navBtns) {
      const view = btn.dataset.navView as StudioView;
      const active = store.activeView === view;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
      const item = NAV_ITEMS.find((n) => n.view === view);
      const lbl = btn.querySelector<HTMLElement>(".dm-rail-label");
      if (lbl && item) lbl.textContent = i18n(item.label);
    }

    const parts = store.project.parts;
    const activePart = store.getActivePart();
    countEl.textContent = String(parts.length);

    pillsEl.innerHTML = "";
    for (const part of parts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dm-part-pill";
      const isSelected = part.id === store.project.activePartId;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
      btn.dataset.partId = part.id;
      btn.innerHTML = `
        <span class="dm-part-pill-name">${escapeHtml(part.name)}</span>
        <span class="dm-part-pill-role">${escapeHtml(part.role)}</span>
      `;
      pillsEl.appendChild(btn);
    }

    const compatibleRoles = getCompatibleAddRoles(activePart.category);
    const prevVal = addRoleSelect.value;
    addRoleSelect.innerHTML = compatibleRoles
      .map(
        (r) =>
          `<option value="${r.role}">${escapeHtml(i18n(r.label))}</option>`
      )
      .join("");
    if (compatibleRoles.some((r) => r.role === prevVal)) {
      addRoleSelect.value = prevVal;
    }

    dupBtn.textContent = i18n("Duplicate");
    removeBtn.textContent = i18n("Delete");
    removeBtn.disabled = parts.length <= 1;
  };

  const onNavClick = (e: Event) => {
    const btn = (e.currentTarget as HTMLButtonElement);
    const view = btn.dataset.navView as StudioView | undefined;
    if (view) store.setView(view);
  };

  const onPillsClick = (e: Event) => {
    const target = (e.target as Element | null)?.closest<HTMLButtonElement>("[data-part-id]");
    const partId = target?.dataset.partId;
    if (partId) {
      store.selectPart(partId);
    }
  };

  const onAddPart = () => {
    const role = (addRoleSelect.value || undefined) as PartRole | undefined;
    store.addPart(role);
  };

  const onDuplicatePart = () => {
    store.duplicatePart(store.project.activePartId);
  };

  const onRemovePart = () => {
    store.removePart(store.project.activePartId);
  };

  for (const btn of navBtns) {
    btn.addEventListener("click", onNavClick);
  }
  pillsEl.addEventListener("click", onPillsClick);
  addPartBtn.addEventListener("click", onAddPart);
  dupBtn.addEventListener("click", onDuplicatePart);
  removeBtn.addEventListener("click", onRemovePart);

  const unsub = store.subscribe((ev) => {
    if (
      ev.reason === "project" ||
      ev.reason === "selection" ||
      ev.reason === "view" ||
      ev.reason === "prefs"
    ) {
      refresh();
    }
  });

  refresh();

  return {
    refresh,
    dispose() {
      unsub();
      for (const btn of navBtns) {
        btn.removeEventListener("click", onNavClick);
      }
      pillsEl.removeEventListener("click", onPillsClick);
      addPartBtn.removeEventListener("click", onAddPart);
      dupBtn.removeEventListener("click", onDuplicatePart);
      removeBtn.removeEventListener("click", onRemovePart);
    },
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
