import mongoose from "mongoose";

// Singleton shop settings (key: "shop"), editable by the owner.
// Seeded from SHOP_* env / placeholder on first read; after that the
// owner-set values win and env is only a fallback.
const shopSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: "shop" },
    shopName: { type: String, required: true, trim: true },
    address: { type: String, trim: true, default: "" },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
    // Manual Open/Closed toggle: false blocks ordering even in hours.
    isOpen: { type: Boolean, default: true },
    // Start of the current shop session: set when owner toggles
    // Closed -> Open. Custom-order tabs show only this session.
    openedAt: { type: Date, default: null },
    openHour: { type: Number, default: 11, min: 0, max: 23 },
    // Shop-wide discount (all menu items/sizes). 0 = off. Purpose is
    // the optional label shown in the home marquee ("Eid special").
    discountPercent: { type: Number, default: 0, min: 0, max: 90 },
    discountPurpose: { type: String, trim: true, default: "", maxlength: 60 },
    closeHour: { type: Number, default: 22, min: 1, max: 24 },
  },
  { timestamps: true }
);

shopSettingsSchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret.__v;
    delete ret.key;
    return ret;
  },
});

export default mongoose.model("ShopSettings", shopSettingsSchema);
