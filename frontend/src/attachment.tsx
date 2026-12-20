import { useEffect, useState } from "react";
import { api } from "./state";
export function AttachmentImage({ id }: { id: string }) {
  const [url, U] = useState("");
  useEffect(() => {
    let alive = true,
      link = "";
    api
      .get("/images/" + id, { responseType: "blob" })
      .then((r) => {
        if (alive) {
          link = URL.createObjectURL(r.data);
          U(link);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (link) URL.revokeObjectURL(link);
    };
  }, [id]);
  return url ? (
    <img
      src={url}
      alt="Conversation attachment"
      style={{ display: "block", maxWidth: 220, maxHeight: 240 }}
    />
  ) : (
    <small>Loading attachment…</small>
  );
}
