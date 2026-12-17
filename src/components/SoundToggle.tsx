"use client";

import { Volume2Icon, VolumeXIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { chime, setSoundOn, soundOn } from "@/lib/chime";

/** Speaker button in the bell's header: turns the notification sound on / off (kept on this device). */
export function SoundToggle() {
  const [on, setOn] = useState(true);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved choice after mount
    setOn(soundOn());
  }, []);
  const flip = () => {
    setSoundOn(!on);
    setOn(!on);
    if (!on) chime();
  };
  return (
    <button
      type="button"
      onClick={flip}
      aria-label={on ? "Mute notification sound" : "Turn on notification sound"}
      aria-pressed={on}
      className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      {on ? <Volume2Icon className="size-4" /> : <VolumeXIcon className="size-4" />}
    </button>
  );
}
