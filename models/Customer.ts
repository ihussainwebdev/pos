import { Schema, model, models } from "mongoose";

const CustomerSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Admin", default: null, index: true },
  name: { type: String, required: true, trim: true, index: true },
  phone: { type: String, default: "", trim: true },
  address: { type: String, default: "", trim: true },
  percentage: { type: Number, default: 0, min: 0, max: 100 },
  clientUid: { type: String, select: false, index: { sparse: true } },
  expiresAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

CustomerSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default models.Customer || model("Customer", CustomerSchema);
