import { AttachmentImage } from "./attachment";
import { api } from "./state";
import { useEffect, useRef, useState } from "react";
import { Phone, Video, Send, Mic, Camera, PhoneOff } from "lucide-react";
import { useShop, get, err } from "./state";
export function Room({ room }: { room: string }) {
  const { socket, user, notify } = useShop();
  const [access, setAccess] = useState<{
    blocked: boolean;
    mine: boolean;
    room: string;
  }>();
  const [messages, M] = useState<any[]>([]),
    [text, T] = useState(""),
    [call, C] = useState<any>(null),
    [status, S] = useState(""),
    [typing, Y] = useState("");
  const [online, Online] = useState(false),
    [seconds, Seconds] = useState(0),
    [devices, Devices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    if (status !== "connected") return;
    Seconds(0);
    const timer = setInterval(() => Seconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [status]);
  const pc = useRef<RTCPeerConnection | null>(null),
    stream = useRef<MediaStream | null>(null),
    current = useRef<any>(null),
    remote = useRef<HTMLVideoElement>(null),
    local = useRef<HTMLVideoElement>(null),
    ice = useRef<RTCIceCandidateInit[]>([]),
    typeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function setCall(c: any) {
    current.current = c;
    C(c);
  }
  function emit(event: string, v: any): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!socket?.connected) {
        reject(Error("Connection unavailable."));
        return;
      }
      socket
        .timeout(8000)
        .emit(event, v, (e: any, r: any) =>
          e || !r?.ok
            ? reject(Error(r?.error || "Connection timed out."))
            : resolve(r.data),
        );
    });
  }
  function cleanup() {
    pc.current?.close();
    pc.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    ice.current = [];
    setCall(null);
    S("");
  }
  async function end() {
    const c = current.current;
    cleanup();
    if (c) await emit("call:end", { id: c._id }).catch(() => {});
  }
  async function media(video: boolean) {
    if (!navigator.mediaDevices)
      throw Error("A secure microphone connection is required.");
    stream.current = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video,
    });
    if (local.current) local.current.srcObject = stream.current;
    Devices(
      (await navigator.mediaDevices.enumerateDevices()).filter(
        (d) => d.kind === "audioinput",
      ),
    );
  }
  async function peer() {
    if (pc.current) return pc.current;
    const p = new RTCPeerConnection({
      iceServers: await emit("rtc:config", {}),
    });
    pc.current = p;
    stream.current?.getTracks().forEach((t) => p.addTrack(t, stream.current!));
    p.ontrack = (e) => {
      if (remote.current) remote.current.srcObject = e.streams[0];
    };
    p.onicecandidate = (e) => {
      if (e.candidate && current.current)
        void emit("webrtc:ice-candidate", {
          id: current.current._id,
          payload: e.candidate.toJSON(),
        }).catch(() => {});
    };
    p.onconnectionstatechange = () => {
      S(p.connectionState);
      if (p.connectionState === "failed") void end();
    };
    return p;
  }
  async function initiate(video: boolean) {
    try {
      await media(video);
      setCall(await emit("call:invite", { room, video }));
      S("Calling…");
    } catch (e) {
      cleanup();
      notify(err(e));
    }
  }
  useEffect(() => {
    if (!socket) return;
    let live = true;
    let sequence = 0;
    async function history() {
      const request = ++sequence;
      try {
        const state = await get("/conversations/" + room + "/block");
        if (!live || request !== sequence) return;
        setAccess({ ...state, room });
        if (state.blocked) {
          cleanup();
          M([]);
          return;
        }
        const messages = await get("/conversations/" + room + "/messages");
        if (live && request === sequence) M(messages);
      } catch (e) {
        if (live) notify(err(e));
      }
    }
    M([]);
    void history();
    const presence = () =>
      emit("room:presence", { room })
        .then((v) => {
          if (live) Online(v);
        })
        .catch(() => {});
    void presence();
    const pulse = setInterval(presence, 20000);
    const handlers: Record<string, (v: any) => void> = {
      connect: () => void history(),
      "room:access": (event) => {
        if (event.room === room) void history();
      },
      disconnect: () => cleanup(),
      "message:new": (m) => {
        if (m.room === room) {
          M((list) => [...list.filter((x) => x._id !== m._id), m]);
          if (String(m.sender) !== user?.id)
            void emit("message:read", { room }).catch(() => {});
        }
      },
      "message:read": (v) => {
        if (v.room === room)
          M((list) =>
            list.map((m) => ({
              ...m,
              readBy: [...new Set([...(m.readBy || []), v.user])],
            })),
          );
      },
      "message:typing": (v) => {
        if (v.room === room) {
          Y("Typing…");
          clearTimeout(typeTimer.current);
          typeTimer.current = setTimeout(() => Y(""), 2000);
        }
      },
      "call:invite": (c) => {
        if (c.room === room) {
          setCall(c);
          S("Incoming " + (c.video ? "video" : "voice") + " call");
        }
      },
      "call:accept": async (v) => {
        if (v.id !== current.current?._id) return;
        try {
          const p = await peer();
          const offer = await p.createOffer();
          await p.setLocalDescription(offer);
          await emit("webrtc:offer", { id: v.id, payload: offer });
          S("Connecting…");
        } catch (e) {
          notify(err(e));
          await end();
        }
      },
      "call:reject": (v) => {
        if (v.id === current.current?._id) cleanup();
      },
      "call:end": (v) => {
        if (v.id === current.current?._id) cleanup();
      },
    };
    for (const event of [
      "webrtc:offer",
      "webrtc:answer",
      "webrtc:ice-candidate",
    ])
      handlers[event] = async (v) => {
        if (v.id !== current.current?._id) return;
        try {
          const p = await peer();
          if (event === "webrtc:ice-candidate") {
            if (p.remoteDescription) await p.addIceCandidate(v.payload);
            else ice.current.push(v.payload);
            return;
          }
          await p.setRemoteDescription(v.payload);
          for (const c of ice.current.splice(0)) await p.addIceCandidate(c);
          if (event === "webrtc:offer") {
            const a = await p.createAnswer();
            await p.setLocalDescription(a);
            await emit("webrtc:answer", { id: v.id, payload: a });
          }
        } catch (e) {
          notify(err(e));
          await end();
        }
      };
    for (const [k, h] of Object.entries(handlers)) socket.on(k, h);
    return () => {
      live = false;
      clearInterval(pulse);
      for (const [k, h] of Object.entries(handlers)) socket.off(k, h);
      clearTimeout(typeTimer.current);
      void end();
    };
  }, [socket, room]);
  if (access?.room === room && access.blocked)
    return (
      <section className="panel">
        <h2>Conversation blocked</h2>
        {access.mine && (
          <button
            onClick={async () => {
              try {
                await api.delete("/conversations/" + room + "/block");
                setAccess({ room, blocked: false, mine: false });
                notify("Block removed");
              } catch (error) {
                notify(err(error));
              }
            }}
          >
            Unblock conversation
          </button>
        )}
      </section>
    );
  return (
    <section className="panel">
      <div className="between">
        <div>
          <h2>Conversation</h2>
          <small>{online ? "Participant online" : "Participant offline"}</small>
        </div>
        <div>
          <button
            disabled={!!call}
            aria-label="Start voice call"
            onClick={() => void initiate(false)}
          >
            <Phone size={18} />
          </button>
          <button
            disabled={!!call}
            aria-label="Start video call"
            onClick={() => void initiate(true)}
          >
            <Video size={18} />
          </button>
        </div>
      </div>
      <div className="messages">
        {messages.map((m) => (
          <p key={m._id}>
            <small>
              {m.name} · {new Date(m.createdAt).toLocaleTimeString()}
            </small>
            {m.text}
            {m.sender === user?.id && (
              <small>{m.readBy?.length > 1 ? "Read" : "Sent"}</small>
            )}
            {m.attachment && <AttachmentImage id={m.attachment} />}
          </p>
        ))}
      </div>
      <small>{typing}</small>
      <label>
        Attach image{" "}
        <input
          aria-label="Attach image"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const data = new FormData();
              data.append("image", f);
              const r = await api.post(
                "/conversations/" + room + "/images",
                data,
              );
              await emit("message:send", {
                room,
                clientId: crypto.randomUUID(),
                attachment: r.data.data.id,
                text: "",
              });
            } catch (x) {
              notify(err(x));
            }
          }}
        />
      </label>
      <form
        className="search"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await emit("message:send", {
              room,
              text,
              clientId: crypto.randomUUID(),
            });
            T("");
          } catch (x) {
            notify(err(x));
          }
        }}
      >
        <input
          required
          aria-label="Message"
          value={text}
          maxLength={3000}
          onChange={(e) => {
            T(e.target.value);
            void emit("message:typing", { room }).catch(() => {});
          }}
        />
        <button aria-label="Send message">
          <Send size={17} />
        </button>
      </form>
      <details>
        <summary>Conversation controls</summary>
        <button
          onClick={async () => {
            try {
              await api.post("/conversations/" + room + "/block");
              cleanup();
              M([]);
              setAccess({ room, blocked: true, mine: true });
              notify("Conversation blocked");
            } catch (e) {
              notify(err(e));
            }
          }}
        >
          Block conversation
        </button>
        <button
          onClick={async () => {
            const reason = window.prompt(
              "Describe the concern for the support team",
            );
            if (reason)
              try {
                await api.post("/conversations/" + room + "/report", {
                  reason,
                });
                notify("Report submitted");
              } catch (e) {
                notify(err(e));
              }
          }}
        >
          Report conversation
        </button>
      </details>
      <div hidden={!call}>
        <h3>
          {status}
          {status === "connected"
            ? " · " +
              Math.floor(seconds / 60) +
              ":" +
              String(seconds % 60).padStart(2, "0")
            : ""}
        </h3>
        {devices.length > 1 && (
          <label>
            Microphone
            <select
              onChange={async (e) => {
                try {
                  const replacement = await navigator.mediaDevices.getUserMedia(
                    { audio: { deviceId: { exact: e.target.value } } },
                  );
                  const track = replacement.getAudioTracks()[0];
                  const old = stream.current?.getAudioTracks()[0];
                  await pc.current
                    ?.getSenders()
                    .find((s) => s.track?.kind === "audio")
                    ?.replaceTrack(track);
                  if (old) {
                    stream.current?.removeTrack(old);
                    old.stop();
                  }
                  stream.current?.addTrack(track);
                } catch (e) {
                  notify(err(e));
                }
              }}
            >
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || "Microphone"}
                </option>
              ))}
            </select>
          </label>
        )}
        <video ref={remote} autoPlay playsInline />
        <video muted ref={local} autoPlay playsInline />
        {status.startsWith("Incoming") && (
          <>
            <button
              onClick={async () => {
                try {
                  await media(call.video);
                  await peer();
                  await emit("call:accept", { id: call._id });
                  S("Connecting…");
                } catch (e) {
                  notify(err(e));
                  await end();
                }
              }}
            >
              Accept
            </button>
            <button
              onClick={async () => {
                await emit("call:reject", { id: call._id });
                cleanup();
              }}
            >
              Reject
            </button>
          </>
        )}
        <button
          onClick={() => {
            stream.current
              ?.getAudioTracks()
              .forEach((t) => (t.enabled = !t.enabled));
          }}
          aria-label="Toggle microphone"
        >
          <Mic />
        </button>
        <button
          onClick={() => {
            stream.current
              ?.getVideoTracks()
              .forEach((t) => (t.enabled = !t.enabled));
          }}
          aria-label="Toggle camera"
        >
          <Camera />
        </button>
        <button onClick={() => void end()} aria-label="End call">
          <PhoneOff />
        </button>
      </div>
    </section>
  );
}
