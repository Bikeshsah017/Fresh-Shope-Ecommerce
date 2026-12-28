import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, err, useShop, enterWorkspace } from "./state";
export function GoogleLogin() {
  const ref = useRef<HTMLDivElement>(null),
    { login, notify } = useShop(),
    nav = useNavigate(),
    loc = useLocation();
  useEffect(() => {
    const client_id = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!client_id) return;
    let alive = true;
    function render() {
      if (!alive || !ref.current) return;
      const g = (window as any).google.accounts.id;
      g.initialize({
        client_id,
        callback: async (v: any) => {
          try {
            const result = (
              await api.post("/auth/google", { credential: v.credential })
            ).data.data;
            if (enterWorkspace(result)) return;
            await login(result);
            nav(loc.state?.from || "/");
          } catch (e) {
            notify(err(e));
          }
        },
      });
      g.renderButton(ref.current, { theme: "outline", size: "large" });
    }
    if ((window as any).google) render();
    else {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.onload = render;
      document.head.appendChild(script);
    }
    return () => {
      alive = false;
    };
  }, []);
  return <div ref={ref} />;
}
