import { Schema, model, models } from "mongoose";

const VisitorSchema = new Schema({
  ip: { type: String, required: true, unique: true, trim: true },
  country: { type: String, default: "Unknown", trim: true },
  countryCode: { type: String, default: "", trim: true },
  city: { type: String, default: "", trim: true },
  region: { type: String, default: "", trim: true },
  userAgent: { type: String, default: "", trim: true },
  visits: { type: Number, default: 1 },
  firstVisitedAt: { type: Date, default: Date.now },
  lastVisitedAt: { type: Date, default: Date.now },
}, { timestamps: true, versionKey: false });

VisitorSchema.index({ country: 1 });
VisitorSchema.index({ lastVisitedAt: -1 });

export default models.Visitor || model("Visitor", VisitorSchema);
