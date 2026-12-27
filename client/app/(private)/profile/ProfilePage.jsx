"use client";

import { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { profileAPI } from "@/lib/axios";
import AddressCard from "@/components/profile/AddressCard";
import AddressMapPicker from "@/components/profile/AddressMapPicker";
import WhatsappForm from "@/components/profile/WhatsappForm";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import ErrorText from "@/components/ui/ErrorText";
import { useConfirm } from "@/components/ui/ConfirmDialog";

export default function ProfilePage() {
  const { customer, refreshCustomer, updateProfile } = useAuth();
  const confirm = useConfirm();
  const [picker, setPicker] = useState({ open: false, address: null });
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  if (!customer) return null;
  const values = form || {
    firstName: customer.firstName || "",
    lastName: customer.lastName || "",
    whatsappNumber: customer.whatsappNumber || "",
    ageVerified: Boolean(customer.ageVerified),
  };
  const set = (name) => (e) =>
    setForm({ ...values, [name]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      await updateProfile(values);
      setSaved(true);
    } catch (err) {
      setError(err.errors?.[0]?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  const selectAddress = async (address) => {
    if (address.isDefault) return;
    try {
      await profileAPI.setDefaultAddress(address._id);
      await refreshCustomer();
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteAddress = async (address) => {
    if (!(await confirm({ title: `Delete your ${address.label} address?`, message: "You can add it again anytime.", confirmLabel: "Yes, delete", cancelLabel: "Keep it", danger: true }))) return;
    try {
      await profileAPI.deleteAddress(address._id);
      await refreshCustomer();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="px-4 py-10">
      <h1 className="font-display text-4xl font-extrabold">Profile 👤</h1>
      <p className="mt-1.5 text-ink/60">
        {customer.email}
        {!customer.profileComplete && (
          <span className="ml-2 rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-bold text-amber-800">
            Complete your profile to order
          </span>
        )}
      </p>

      <div className="mt-6"><ErrorText>{error}</ErrorText></div>

      <div className="mt-6 grid gap-5 xl:grid-cols-2">
        <Card>
          <h2 className="font-display text-xl font-bold">Your details</h2>
          <form onSubmit={saveProfile} className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Input label="First name" value={values.firstName} onChange={set("firstName")} required />
              <Input label="Last name" value={values.lastName} onChange={set("lastName")} required />
            </div>
            {customer.whatsappNumber ? (
              <div>
                <Input
                  label="WhatsApp number"
                  value={customer.whatsappNumber}
                  readOnly
                  disabled
                />
                <p className="mt-1 text-xs text-ink/50">
                  Change it in the WhatsApp numbers card — an email OTP confirms it.
                </p>
              </div>
            ) : (
              <Input
                label="WhatsApp number (with country code)"
                placeholder="+919876543210"
                value={values.whatsappNumber}
                onChange={set("whatsappNumber")}
                required
              />
            )}
            <label className="flex items-start gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={values.ageVerified}
                onChange={set("ageVerified")}
                required
                className="mt-0.5 h-4 w-4 accent-[#f04e12]"
              />
              I confirm that I am 18 years or older.
            </label>
            {saved && <p className="text-sm font-semibold text-leaf">✓ Profile saved</p>}
            <Button type="submit" loading={saving}>Save profile</Button>
          </form>
        </Card>

        <Card>
          <h2 className="font-display text-xl font-bold">WhatsApp numbers</h2>
          <p className="mt-1 text-sm text-ink/60">
            Orders can only use numbers saved here — add a backup if you like.
          </p>
          <div className="mt-4">
            <WhatsappForm key={customer.whatsappNumber || "none"} />
          </div>
        </Card>
      </div>

      <Card className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold">📍 Saved addresses</h2>
            <p className="mt-1 text-sm text-ink/60">
              Pick one per order at checkout. The default is your delivery spot.
            </p>
          </div>
          <Button onClick={() => setPicker({ open: true, address: null })}>
            🗺️ Add address on map
          </Button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {(customer.addresses || []).map((a) => (
            <AddressCard
              key={a._id}
              address={a}
              selected={a.isDefault}
              onSelect={selectAddress}
              onEdit={(addr) => setPicker({ open: true, address: addr })}
              onDelete={deleteAddress}
            />
          ))}
          {(customer.addresses || []).length === 0 && (
            <button
              type="button"
              onClick={() => setPicker({ open: true, address: null })}
              className="rounded-2xl border-2 border-dashed border-ink/25 px-4 py-8 text-center font-semibold text-ink/60 hover:border-flame hover:text-flame sm:col-span-2"
            >
              🗺️ No addresses yet — drop a pin on the map
            </button>
          )}
        </div>
      </Card>

      <AddressMapPicker
        open={picker.open}
        address={picker.address}
        onClose={() => setPicker({ open: false, address: null })}
        onSaved={() => refreshCustomer()}
      />
    </div>
  );
}
