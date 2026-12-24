import dotenv from "dotenv";
import mongoose from "mongoose";

dotenv.config();
const apply = process.argv.includes("--apply");
const collectionName = "predictions";
const oldIndexName = "matchId_1_userId_1_innings_1_over_1";
const cycleIndexName = "matchId_1_cycleId_1_userId_1_innings_1_over_1";

try {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const collection = mongoose.connection.db.collection(collectionName);
  const indexes = await collection.indexes();
  const oldIndex = indexes.find((index) => index.name === oldIndexName
    && index.unique && !Object.hasOwn(index.key, "cycleId"));
  const cycleIndex = indexes.find((index) => index.name === cycleIndexName
    && index.unique && index.key.cycleId === 1);

  if (cycleIndex) {
    console.log("Cycle-aware unique prediction index is present.");
  } else {
    console.log("Cycle-aware unique prediction index is missing.");
    if (apply) {
      await collection.createIndex(
        { matchId: 1, cycleId: 1, userId: 1, innings: 1, over: 1 },
        { unique: true, name: cycleIndexName },
      );
      console.log("Created cycle-aware unique prediction index.");
    }
  }

  if (oldIndex) {
    if (!cycleIndex && !apply) {
      console.log(`Would create ${cycleIndexName} before dropping ${oldIndexName}.`);
    } else if (apply) {
      await collection.dropIndex(oldIndexName);
      console.log("Removed obsolete unique prediction index; prediction records were preserved.");
    } else {
      console.log(`Would drop obsolete index ${oldIndexName}; no records are changed.`);
    }
  } else {
    console.log("No obsolete unique prediction index found.");
  }
} catch (error) {
  console.error(`Prediction index migration failed (${error.name}: ${String(error.message).replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[redacted]")})`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
