import { Mic } from "lucide-react";
import { useShop } from "./state";
export function VoiceSearch({
  onResult,
}: {
  onResult: (text: string) => void;
}) {
  const { notify } = useShop();
  const Speech =
    (window as any).SpeechRecognition ||
    (window as any).webkitSpeechRecognition;
  if (!Speech) return null;
  return (
    <button
      type="button"
      aria-label="Voice search"
      onClick={() => {
        const sr = new Speech();
        sr.lang = document.documentElement.lang || "en";
        sr.onresult = (e: any) => onResult(e.results[0][0].transcript);
        sr.onerror = () =>
          notify("Voice search unavailable. Type your search instead.");
        sr.start();
      }}
    >
      <Mic size={15} />
    </button>
  );
}
