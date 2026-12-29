import { Schema, model, models } from "mongoose";

const AdminSchema = new Schema({
  username: { type: String, required: true, unique: true, trim: true, lowercase: true },
  displayName: { type: String, default: "", trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["superadmin", "user"], default: "user" },
  isActive: { type: Boolean, default: true },
  isDemo: { type: Boolean, default: false },
  demoPassword: { type: String, default: null },
  expiresAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

AdminSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default models.Admin || model("Admin", AdminSchema);
