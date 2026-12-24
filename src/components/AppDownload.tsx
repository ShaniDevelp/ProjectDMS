"use client";

import { CheckIcon, CopyIcon, DownloadIcon, MessageCircleIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/** Android app: download the APK here, or copy / WhatsApp the public download page to the team. */
export function AppDownload({ apkUrl, meta }: { apkUrl: string | null; meta: string }) {
  const [copied, setCopied] = useState(false);
  const pageUrl = () => `${window.location.origin}/download`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pageUrl());
      setCopied(true);
      toast.success("Download link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy. Open the Download page and copy its address.");
    }
  };
  const whatsapp = () => {
    const text = `Download the Bayyan Android app: ${pageUrl()}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  if (!apkUrl) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a href={apkUrl} download className="btn btn-primary">
        <DownloadIcon aria-hidden />
        Android app{meta && <span className="font-normal opacity-80"> · {meta}</span>}
      </a>
      <button type="button" onClick={copy} className="btn" aria-label="Copy download link">
        {copied ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
        Copy link
      </button>
      <button type="button" onClick={whatsapp} className="btn" aria-label="Share on WhatsApp">
        <MessageCircleIcon aria-hidden />
        WhatsApp
      </button>
    </div>
  );
}
