'use client';

import Image from 'next/image';
import { useState } from 'react';

interface ArtworkImageProps {
  sources: string[];
  className?: string;
  priority?: boolean;
}

export function ArtworkImage({ sources, className = '', priority = false }: ArtworkImageProps) {
  const [index, setIndex] = useState(0);
  if (index >= sources.length) return null;

  return (
    <Image
      alt=""
      src={sources[index]}
      data-field-art={sources[index] === '/duel-field.webp' || undefined}
      fill
      unoptimized
      priority={priority}
      className={`duel-artwork ${className}`}
      onError={() => setIndex(index + 1)}
    />
  );
}
