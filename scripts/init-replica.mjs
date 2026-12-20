import mongoose from "mongoose";
await mongoose.connect("mongodb://127.0.0.1:27018/admin?directConnection=true");
const admin = mongoose.connection.db.admin();
try {
  await admin.command({ replSetGetStatus: 1 });
} catch (e) {
  if (e.code !== 94) throw e;
  await admin.command({
    replSetInitiate: {
      _id: "rs0",
      members: [{ _id: 0, host: "127.0.0.1:27018" }],
    },
  });
}
for (let i = 0; i < 40; i++) {
  if ((await admin.command({ hello: 1 })).isWritablePrimary) break;
  await new Promise((r) => setTimeout(r, 500));
}
await mongoose.disconnect();
