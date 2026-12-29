import { Schema, model, models } from "mongoose";

const SalesmanSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Admin", default: null, index: true },
  name: { type: String, required: true, trim: true, index: true },
  phone: { type: String, default: "", trim: true },
  clientUid: { type: String, select: false, index: { sparse: true } },
  expiresAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

SalesmanSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default models.Salesman || model("Salesman", SalesmanSchema);
