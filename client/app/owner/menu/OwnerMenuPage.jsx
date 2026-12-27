"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ownerAPI } from "@/lib/axios";
import { categoryMeta, formatINR } from "@/lib/format";
import OwnerShell from "@/components/owner/OwnerShell";
import Spinner from "@/components/ui/Spinner";
import ErrorText from "@/components/ui/ErrorText";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import VegDot from "@/components/ui/VegDot";
import { useConfirm } from "@/components/ui/ConfirmDialog";

const blankForm = () => ({
  name: "",
  description: "",
  category: "",
  image: "",
  variants: [{ label: "Regular", price: "" }],
  isAvailable: true,
  isVeg: true,
  isBestseller: false,
  sortOrder: 0,
});

const slugify = (name) =>
  name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function Toggle({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${
        checked ? "bg-leaf" : "bg-ink/25"
      }`}
    >
      <span
        className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${
          checked ? "left-[22px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

export default function OwnerMenuPage() {
  const confirm = useConfirm();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [togglingId, setTogglingId] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(blankForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteSearch, setDeleteSearch] = useState("");
  const [deleteSelected, setDeleteSelected] = useState([]);
  const [deleteError, setDeleteError] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await ownerAPI.getMenu();
      setItems(data.items || []);
      setError("");
    } catch (err) {
      setError(err.message || "Could not load the menu.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await load();
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const categories = useMemo(
    () => [...new Set(items.map((i) => i.category).filter(Boolean))],
    [items]
  );

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const visible = items
      .filter(
        (i) =>
          !q ||
          i.name?.toLowerCase().includes(q) ||
          i.category?.toLowerCase().includes(q) ||
          i.description?.toLowerCase().includes(q)
      )
      .sort(
        (a, b) =>
          (a.sortOrder ?? a.displayOrder ?? 0) - (b.sortOrder ?? b.displayOrder ?? 0) ||
          (a.name || "").localeCompare(b.name || "")
      );
    const byCategory = new Map();
    for (const item of visible) {
      const key = item.category || "Other";
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key).push(item);
    }
    return [...byCategory.entries()];
  }, [items, search]);

  const toggleAvailability = async (item, isAvailable) => {
    setTogglingId(item._id);
    setError("");
    // Optimistic — flip back if the server says no.
    setItems((list) => list.map((i) => (i._id === item._id ? { ...i, isAvailable } : i)));
    try {
      await ownerAPI.setMenuItemAvailability(item._id, isAvailable);
    } catch (err) {
      setItems((list) =>
        list.map((i) => (i._id === item._id ? { ...i, isAvailable: item.isAvailable } : i))
      );
      setError(err.message || "Could not change availability.");
    } finally {
      setTogglingId("");
    }
  };

  const openAdd = () => {
    setForm(blankForm());
    setFormError("");
    setAdding(true);
  };


  const setField = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));
  const setVariant = (idx, name) => (e) =>
    setForm((f) => ({
      ...f,
      variants: f.variants.map((v, i) => (i === idx ? { ...v, [name]: e.target.value } : v)),
    }));

  const save = async (e) => {
    e.preventDefault();
    const variants = form.variants.map((v) => ({
      label: v.label.trim(),
      price: Number(v.price),
    }));
    if (!form.name.trim()) return setFormError("Give the item a name.");
    if (!form.category.trim()) return setFormError("Pick or type a category.");
    if (variants.some((v) => !v.label || !Number.isFinite(v.price) || v.price <= 0)) {
      return setFormError("Every variant needs a label and a price above ₹0.");
    }
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      category: form.category.trim(),
      image: form.image.trim(),
      variants,
      isAvailable: form.isAvailable,
      isVeg: form.isVeg,
      isBestseller: form.isBestseller,
      sortOrder: Number(form.sortOrder) || 0,
    };
    setSaving(true);
    setFormError("");
    try {
      await ownerAPI.createMenuItem({ ...payload, slug: slugify(payload.name) });
      setAdding(false);
      await load();
    } catch (err) {
      setFormError(err.errors?.[0]?.message || err.message || "Could not save the item.");
    } finally {
      setSaving(false);
    }
  };

  const openDelete = () => {
    setDeleteSearch("");
    setDeleteSelected([]);
    setDeleteError("");
    setDeleting(true);
  };

  const deleteGroups = useMemo(() => {
    const q = deleteSearch.trim().toLowerCase();
    const visible = items.filter(
      (i) =>
        !q ||
        i.name?.toLowerCase().includes(q) ||
        i.category?.toLowerCase().includes(q)
    );
    const byCategory = new Map();
    for (const item of visible) {
      const key = item.category || "Other";
      if (!byCategory.has(key)) byCategory.set(key, []);
      byCategory.get(key).push(item);
    }
    return [...byCategory.entries()];
  }, [items, deleteSearch]);

  const toggleDeleteSelected = (id) =>
    setDeleteSelected((list) =>
      list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
    );

  const confirmDelete = async () => {
    const chosen = items.filter((i) => deleteSelected.includes(i._id));
    if (chosen.length === 0) return;
    const names = chosen.map((i) => `"${i.name}"`).join(", ");
    if (
      !(await confirm({
        title: `Delete ${chosen.length} item${chosen.length > 1 ? "s" : ""} from the menu?`,
        message: `${names} — customers won't see ${chosen.length > 1 ? "them" : "it"} anymore.`,
        confirmLabel: "Yes, delete",
        cancelLabel: "Keep it",
        danger: true,
      }))
    )
      return;
    setDeleteBusy(true);
    setDeleteError("");
    const deletedIds = [];
    try {
      for (const item of chosen) {
        await ownerAPI.deleteMenuItem(item._id);
        deletedIds.push(item._id);
      }
      setItems((list) => list.filter((i) => !deletedIds.includes(i._id)));
      setDeleting(false);
    } catch (err) {
      setItems((list) => list.filter((i) => !deletedIds.includes(i._id)));
      setDeleteSelected((list) => list.filter((id) => !deletedIds.includes(id)));
      setDeleteError(err.message || "Could not delete the item.");
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <OwnerShell
      title="Menu 🍽️"
      subtitle="Prices, availability and what's on the menu today."
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openDelete} disabled={items.length === 0}>
            🗑️ Delete item
          </Button>
          <Button onClick={openAdd}>+ Add new item</Button>
        </div>
      }
    >
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search items or categories…"
        aria-label="Search menu items"
        className="mt-5 w-full rounded-full border-2 border-ink/15 bg-paper px-4 py-2.5 outline-none focus:border-flame sm:max-w-md"
      />

      <div className="mt-5"><ErrorText>{error}</ErrorText></div>

      {loading ? (
        <Spinner label="Loading the menu…" />
      ) : groups.length === 0 ? (
        <div className="mt-2 rounded-3xl border-2 border-dashed border-ink/20 bg-paper px-6 py-14 text-center">
          <p className="text-5xl" aria-hidden>🍽️</p>
          <p className="mt-3 font-display text-xl font-bold">
            {search ? "Nothing matches that search" : "The menu is empty"}
          </p>
          <p className="mt-1 text-ink/60">
            {search ? "Try a different name or category." : "Add your first item to get started."}
          </p>
          {!search && (
            <Button className="mt-5" onClick={openAdd}>+ Add new item</Button>
          )}
        </div>
      ) : (
        groups.map(([category, categoryItems]) => (
          <section key={category} aria-label={category} className="mt-8">
            <h2 className="mb-3 font-display text-2xl font-bold">
              <span aria-hidden>{categoryMeta(category).emoji}</span> {category}
              <span className="ml-2 text-sm font-semibold text-ink/45">
                {categoryItems.length} item{categoryItems.length > 1 ? "s" : ""}
              </span>
            </h2>
            <ul className="space-y-3">
              {categoryItems.map((item) => {
                const meta = categoryMeta(item.category);
                return (
                  <li
                    key={item._id}
                    className={`flex items-center gap-3 rounded-3xl border border-ink/10 bg-paper p-3.5 shadow-[0_10px_30px_-20px_rgba(23,19,16,0.4)] sm:gap-4 sm:p-4 ${
                      item.isAvailable ? "" : "opacity-60"
                    }`}
                  >
                    <span
                      className={`grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-gradient-to-br text-3xl ${meta.gradient}`}
                      aria-hidden
                    >
                      {item.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.image} alt="" className="h-full w-full object-cover" />
                      ) : (
                        meta.emoji
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-1.5 font-display font-bold leading-tight">
                        <VegDot isVeg={item.isVeg} />
                        <span className="truncate">{item.name}</span>
                        {item.isBestseller && (
                          <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-glow">
                            ★ Bestseller
                          </span>
                        )}
                        {!item.isAvailable && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-700">
                            Unavailable
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-sm text-ink/55">
                        {item.variants?.map((v) => `${v.label} ${formatINR(v.price)}`).join(" · ")}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                      <span className="hidden text-xs font-bold text-ink/50 sm:block">
                        {item.isAvailable ? "Available" : "Unavailable"}
                      </span>
                      <Toggle
                        checked={!!item.isAvailable}
                        disabled={togglingId === item._id}
                        label={`${item.name} available`}
                        onChange={(v) => toggleAvailability(item, v)}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add new item"
        wide
      >
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Name" placeholder="Chicken Steam Momo" value={form.name} onChange={setField("name")} required />
            <div className="w-full space-y-1">
              <label htmlFor="owner-menu-category" className="block text-sm font-semibold">Category</label>
              <input
                id="owner-menu-category"
                list="owner-menu-categories"
                placeholder="Momo"
                value={form.category}
                onChange={setField("category")}
                required
                className="w-full rounded-xl border-2 border-ink/15 bg-paper px-3.5 py-2.5 outline-none transition focus:border-flame"
              />
              <datalist id="owner-menu-categories">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="owner-menu-description" className="block text-sm font-semibold">
              Description
            </label>
            <textarea
              id="owner-menu-description"
              rows={2}
              placeholder="Juicy, steamed fresh, spicy chutney on the side…"
              value={form.description}
              onChange={setField("description")}
              className="w-full rounded-xl border-2 border-ink/15 bg-paper px-3.5 py-2.5 outline-none transition focus:border-flame"
            />
          </div>

          <Input
            label="Image URL (optional)"
            placeholder="https://…"
            value={form.image}
            onChange={setField("image")}
          />

          <fieldset>
            <legend className="text-sm font-semibold">Variants &amp; prices</legend>
            <div className="mt-2 space-y-2">
              {form.variants.map((variant, idx) => (
                <div key={idx} className="flex items-end gap-2">
                  <div className="flex-1">
                    <Input
                      label={idx === 0 ? "Label" : undefined}
                      placeholder="Regular / 8 pc / Large…"
                      value={variant.label}
                      onChange={setVariant(idx, "label")}
                      required
                    />
                  </div>
                  <div className="w-28">
                    <Input
                      label={idx === 0 ? "Price ₹" : undefined}
                      type="number"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      placeholder="60"
                      value={variant.price}
                      onChange={setVariant(idx, "price")}
                      required
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove variant ${idx + 1}`}
                    disabled={form.variants.length === 1}
                    onClick={() =>
                      setForm((f) => ({ ...f, variants: f.variants.filter((_, i) => i !== idx) }))
                    }
                    className="grid h-11 w-10 shrink-0 place-items-center rounded-full text-red-600 hover:bg-red-50 disabled:opacity-30"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setForm((f) => ({ ...f, variants: [...f.variants, { label: "", price: "" }] }))
              }
              className="mt-2 text-sm font-bold text-flame hover:underline"
            >
              + Add variant
            </button>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["isVeg", "Vegetarian"],
              ["isBestseller", "★ Bestseller"],
              ["isAvailable", "Available to order"],
            ].map(([key, label]) => (
              <div key={key} className="flex items-center justify-between rounded-2xl border border-ink/10 bg-cream/60 px-4 py-3">
                <span className="font-semibold">{label}</span>
                <Toggle
                  checked={form[key]}
                  label={label}
                  onChange={(v) => setForm((f) => ({ ...f, [key]: v }))}
                />
              </div>
            ))}
            <Input
              label="Sort order (lower shows first)"
              type="number"
              step="1"
              inputMode="numeric"
              value={form.sortOrder}
              onChange={setField("sortOrder")}
            />
          </div>

          <ErrorText>{formError}</ErrorText>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={saving} className="flex-1 py-3 sm:flex-none sm:px-8">
              Add to menu
            </Button>
            <Button variant="outline" onClick={() => setAdding(false)} disabled={saving}>
              Cancel
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={deleting} onClose={() => setDeleting(false)} title="Delete item" wide>
        <p className="text-sm text-ink/60">
          Pick the item{deleteSelected.length > 1 ? "s" : ""} to remove from the menu.
          Customers won&apos;t see deleted items anymore.
        </p>
        <input
          value={deleteSearch}
          onChange={(e) => setDeleteSearch(e.target.value)}
          placeholder="Search items or categories…"
          aria-label="Search items to delete"
          className="mt-4 w-full rounded-full border-2 border-ink/15 bg-paper px-4 py-2.5 outline-none focus:border-flame"
        />
        <div className="mt-4 max-h-[50vh] space-y-5 overflow-y-auto pr-1">
          {deleteGroups.length === 0 ? (
            <p className="py-8 text-center text-ink/55">Nothing matches that search.</p>
          ) : (
            deleteGroups.map(([category, categoryItems]) => (
              <section key={category} aria-label={category}>
                <h3 className="mb-2 font-display font-bold">
                  <span aria-hidden>{categoryMeta(category).emoji}</span> {category}
                </h3>
                <ul className="space-y-2">
                  {categoryItems.map((item) => {
                    const checked = deleteSelected.includes(item._id);
                    return (
                      <li key={item._id}>
                        <label
                          className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 transition ${
                            checked
                              ? "border-red-300 bg-red-50"
                              : "border-ink/10 bg-paper hover:border-ink/25"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDeleteSelected(item._id)}
                            aria-label={`Select ${item.name} for deletion`}
                            className="h-5 w-5 shrink-0 accent-red-600"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{item.name}</span>
                            <span className="block truncate text-sm text-ink/55">
                              {item.variants
                                ?.map((v) => `${v.label} ${formatINR(v.price)}`)
                                .join(" · ")}
                              {!item.isAvailable && " · Unavailable"}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
        <div className="mt-4"><ErrorText>{deleteError}</ErrorText></div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            onClick={confirmDelete}
            loading={deleteBusy}
            disabled={deleteSelected.length === 0}
            variant="danger"
            className="flex-1 py-3 sm:flex-none sm:px-8"
          >
            Delete selected{deleteSelected.length > 0 ? ` (${deleteSelected.length})` : ""}
          </Button>
          <Button variant="outline" onClick={() => setDeleting(false)} disabled={deleteBusy}>
            Cancel
          </Button>
        </div>
      </Modal>
    </OwnerShell>
  );
}
