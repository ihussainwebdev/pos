import { Schema, model, models } from "mongoose";

const BookSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "Admin", default: null, index: true },
  title: { type: String, required: true, trim: true, index: true },
  price: { type: Number, required: true, min: 0, default: 0 },
  cost: { type: Number, required: true, min: 0, default: 0 },
  stock: { type: Number, required: true, min: 0, default: 0 },
  clientUid: { type: String, select: false, index: { sparse: true } },
  expiresAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

BookSchema.index({ userId: 1, title: 1 });
BookSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default models.Book || model("Book", BookSchema);
