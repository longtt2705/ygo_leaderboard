'use client';

import Image from 'next/image';
import React, { useCallback, useState } from 'react';
import type { BackgroundImage } from '@/types';
import { artworkStyle, type ArtworkVariant } from '@/lib/backgroundCrop';

export type { ArtworkVariant };

interface ArtworkImageProps {
  sources: BackgroundImage[];
  variant: ArtworkVariant;
  className?: string;
  priority?: boolean;
}

export function ArtworkImage({ sources, variant, className = '', priority = false }: ArtworkImageProps) {
  const [index, setIndex] = useState(0);
  const showFallback = useCallback(() => setIndex(index + 1), [index]);
  if (index >= sources.length) return null;

  const { url, focus } = sources[index];

  return (
    <span className="absolute inset-0 overflow-hidden [container-type:size]">
      <Image
        alt=""
        src={url}
        data-field-art={url === '/duel-field.webp' || undefined}
        data-variant={variant}
        fill
        unoptimized
        priority={priority}
        className={`duel-artwork ${className}`}
        style={artworkStyle(variant, focus)}
        onError={showFallback}
      />
    </span>
  );
}
