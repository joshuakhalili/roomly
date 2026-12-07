"use client";

import { useState } from "react";
import { ImageIcon } from "lucide-react";

export function PhotoThumbnail({ src, alt }: { src?: string; alt: string }) {
  const [failed, setFailed] = useState<string>();
  return (
    <div className="relative grid size-full place-items-center overflow-hidden bg-muted text-muted-foreground">
      <ImageIcon className="size-4" aria-hidden />
      {src && src !== failed && (
        // eslint-disable-next-line @next/next/no-img-element -- local previews and private signed URLs
        <img src={src} alt={alt} loading="lazy" className="absolute inset-0 size-full object-cover"
          onError={() => setFailed(src)}
        />
      )}
    </div>
  );
}
