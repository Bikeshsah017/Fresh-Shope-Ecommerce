import { useState } from "react";
import { api, err, useShop } from "./state";
export function Push() {
  const { notify } = useShop(),
    [busy, B] = useState(false);
  if (
    !import.meta.env.VITE_FIREBASE_CONFIG ||
    !import.meta.env.VITE_FIREBASE_VAPID_KEY
  )
    return null;
  return (
    <button
      disabled={busy}
      onClick={async () => {
        B(true);
        try {
          const [
            { initializeApp, getApps },
            { getMessaging, getToken, isSupported },
          ] = await Promise.all([
            import("firebase/app"),
            import("firebase/messaging"),
          ]);
          if (!(await isSupported()))
            throw Error("Push unavailable in this browser.");
          if ((await Notification.requestPermission()) !== "granted")
            throw Error("Notification permission was not granted.");
          const reg = await navigator.serviceWorker.register("/sw.js");
          await navigator.serviceWorker.ready;
          const app =
            getApps()[0] ||
            initializeApp(JSON.parse(import.meta.env.VITE_FIREBASE_CONFIG));
          const token = await getToken(getMessaging(app), {
            vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY,
            serviceWorkerRegistration: reg,
          });
          await api.post("/push", { token });
          notify("Browser notifications enabled");
        } catch (e) {
          notify(err(e));
        } finally {
          B(false);
        }
      }}
    >
      Enable browser notifications
    </button>
  );
}
