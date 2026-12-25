import type { ReactNode } from "react";
import { Icon } from "./icons";

/** Profile icons for the roles in the app. The key is what is saved. */
export const avatars: Record<string, { label: string; drawing: ReactNode }> = {
  guitar: { label: "Guitar", drawing: <><path d="M11.9 12.1l4.5-4.5" /><path d="M20.1 2.3a1 1 0 0 0-1.4 0l-1.1 1.1A2 2 0 0 0 17 4.8v1.4a2 2 0 0 1-.6 1.4A2 2 0 0 1 17.8 7h1.4a2 2 0 0 0 1.4-.6l1.1-1.1a1 1 0 0 0 0-1.4z" /><path d="M6 16l2 2" /><path d="M8.2 9.9A3 3 0 0 1 11 8a5 5 0 0 1 5 5 3 3 0 0 1-1.9 2.8l-.9.4A2 2 0 0 0 12 18a4 4 0 0 1-4 4 6 6 0 0 1-6-6 4 4 0 0 1 4-4 2 2 0 0 0 1.9-1.2z" /></> },
  bass: { label: "Bass", drawing: <><path d="M4 20.5c-2-2-1.7-5 .7-5.7 1-.3 1.3-1 1-2.2-.3-1.3 1-2 2-1l5 5c1 1 .3 2.3-1 2-1.2-.3-1.9 0-2.2 1-.7 2.4-3.5 2.9-5.5.9z" /><path d="M9 15.5L19 5.5" /><path d="M17.5 4L20 2l2 2-2 2.5z" /><path d="M15.5 5.5L14 4M18.5 8.5L20 10" /></> },
  drums: { label: "Drums", drawing: <><ellipse cx="12" cy="11" rx="9" ry="3.5" /><path d="M3 11v6.5C3 19.4 7 21 12 21s9-1.6 9-3.5V11" /><path d="M8 14.3v6.2M16 14.3v6.2" /><path d="M10 10L4 3M14 10l6-7" /></> },
  keys: { label: "Keys", drawing: <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M7 13v6M12 13v6M17 13v6" /><path d="M5.8 5v8h2.4V5M10.8 5v8h2.4V5M15.8 5v8h2.4V5" /></> },
  mic: { label: "Microphone", drawing: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" /></> },
  music: { label: "Music", drawing: <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></> },
  headphones: { label: "Headphones", drawing: <><path d="M3 15v-3a9 9 0 0 1 18 0v3" /><rect x="3" y="14" width="4.5" height="7" rx="1.5" /><rect x="16.5" y="14" width="4.5" height="7" rx="1.5" /></> },
  mixer: { label: "Mixer", drawing: <><path d="M5 3v9M5 16v5M12 3v3M12 10v11M19 3v10M19 17v4" /><path d="M2.5 14h5M9.5 8h5M16.5 15h5" /></> },
  speaker: { label: "Speaker", drawing: <><rect x="5" y="2" width="14" height="20" rx="2" /><circle cx="12" cy="14.5" r="4" /><circle cx="12" cy="6.5" r="1.5" /></> },
  lights: { label: "Lights", drawing: <><path d="M8 3h8l1 7H7z" /><path d="M12 3V1.5" /><path d="M12 14v7M7 13.5L4 20M17 13.5l3 6.5" /></> },
  camera: { label: "Camera", drawing: <><path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z" /><circle cx="12" cy="13" r="3.5" /></> },
  video: { label: "Live video", drawing: <><rect x="2" y="6" width="13" height="12" rx="2" /><path d="M15 11l7-4v10l-7-4" /></> },
  screen: { label: "Slides", drawing: <><rect x="2" y="3" width="20" height="13" rx="2" /><path d="M12 16v5M8 21h8M7 8h10M9 11.5h6" /></> },
  design: { label: "Design", drawing: <><path d="M12 21a9 9 0 1 1 9-9c0 2.5-1.8 3.5-3.5 3.5H15a2 2 0 0 0-1.3 3.4c.7.8.3 2.1-1.7 2.1z" /><path d="M7.5 12h.01M9.5 7.8h.01M14.5 7.8h.01" strokeWidth="2.6" /></> },
  clipboard: { label: "Coordinator", drawing: <><rect x="4" y="4" width="16" height="18" rx="2" /><path d="M9 2h6v4H9zM8 13.5l2.5 2.5 5-5" /></> },
  tech: { label: "Computer", drawing: <><rect x="4" y="4" width="16" height="11" rx="2" /><path d="M2 19h20M9.5 8L8 9.5 9.5 11M14.5 8L16 9.5 14.5 11" /></> },
};

const initials = (name: string) => {
  const words = name.split(/[\s@.]+/).filter(Boolean);
  return [words[0], words.length > 1 ? words[words.length - 1] : ""].map((word) => [...(word ?? "")][0] ?? "").join("").toUpperCase();
};

/** A person's chosen icon, or their initials. */
export function Avatar({ name, icon }: { name: string; icon: string | null }) {
  const avatar = icon && Object.hasOwn(avatars, icon) ? avatars[icon] : null;
  return <span className="avatar" aria-hidden="true">{avatar ? <Icon>{avatar.drawing}</Icon> : initials(name)}</span>;
}
