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
  { view: "settings", label: "Settings", icon: "⚙" },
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

      <label class="dm-rail-search">
        <span class="sr-only">Search parts</span>
        <input
          type="search"
          data-part-search
          placeholder="Filter parts…"
          autocomplete="off"
          aria-label="Filter assembly parts"
        />
      </label>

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
  const searchInput = container.querySelector<HTMLInputElement>("[data-part-search]");
  let partQuery = "";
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
    const q = partQuery.trim().toLowerCase();
    const visibleParts = q
      ? parts.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.role.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)
        )
      : parts;
    if (visibleParts.length === 0) {
      const empty = document.createElement("div");
      empty.className = "dm-part-empty";
      empty.textContent = "No parts match";
      pillsEl.appendChild(empty);
    }
    for (const part of visibleParts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dm-part-pill";
      const isSelected = part.id === store.project.activePartId;
      btn.classList.toggle("is-active", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
      const roleLabels: Record<string, string> = {
        vaso: "Vase",
        base: "Base",
        cupula: "Shade",
        difusor: "Diffuser",
        canopy: "Canopy",
        arandela: "Sconce",
        tray: "Tray",
        plate: "Plate",
        painel: "Wall Panel",
        clipe: "Wall Clip",
        tampa: "Sand Plug",
        tubo: "LED Tube",
        juncao: "Joint",
        bastao: "LED Rod",
        acessorio: "Accessory",
        imported: "STL Mesh",
      };
      const roleLabel = i18n(roleLabels[part.role] ?? part.role);
      btn.title = `${part.name} · ${roleLabel}`;
      btn.dataset.partId = part.id;
      btn.innerHTML = `
        <span class="dm-part-pill-name">${escapeHtml(part.name)}</span>
        <span class="dm-part-pill-role">${escapeHtml(roleLabel)}</span>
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

  const onSearchInput = () => {
    partQuery = searchInput?.value ?? "";
    refresh();
  };

  for (const btn of navBtns) {
    btn.addEventListener("click", onNavClick);
  }
  pillsEl.addEventListener("click", onPillsClick);
  searchInput?.addEventListener("input", onSearchInput);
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
      searchInput?.removeEventListener("input", onSearchInput);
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
