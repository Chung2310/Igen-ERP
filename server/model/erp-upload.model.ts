import { model, Schema } from "mongoose";
const schema = new Schema({
  companyCode: { type: String, required: true, index: true },
  size: { type: Number, min: 0, required: true },
  url: String,
  driveId: String,
  expiresAt: { type: Date, expires: 0 },
});
export const ErpUpload = model("ErpUpload", schema);
