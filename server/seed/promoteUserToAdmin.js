import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../models/User.js";

dotenv.config();
const [emailArgument, applyFlag] = process.argv.slice(2);
const email = emailArgument?.trim().toLowerCase();

if (!email || applyFlag !== "--apply") {
  console.error("Usage: node seed/promoteUserToAdmin.js <email> --apply");
  process.exitCode = 2;
} else if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is required; use an explicitly selected non-production database.");
  process.exitCode = 2;
} else {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    const user = await User.findOneAndUpdate({ email }, { $set: { role: "admin" } }, { returnDocument: "after" }).select("email role");
    if (!user) {
      console.error("No user found for that email.");
      process.exitCode = 1;
    } else {
      console.log(`Promoted ${user.email} to ${user.role}.`);
    }
  } catch (error) {
    console.error(`Promotion failed: ${error.name ?? "Error"}`);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
