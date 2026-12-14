'use client';

import Image from 'next/image';
import { useCallback, useId, useState } from 'react';
import { Crosshair } from 'lucide-react';
import type { BackgroundFocus, BackgroundImage } from '@/types';
import { getSharedArtwork } from '@/lib/deckArtwork';
import { ImageUpload } from './ImageUpload';

function imageRatio(width: number, height: number) {
    let a = width, b = height;
    while (b) [a, b] = [b, a % b];
    return width / a <= 32 && height / a <= 32 ? `${width / a}:${height / a}` : `${(width / height).toFixed(2)}:1`;
}

function percent(value: number) {
    return Math.max(0, Math.min(100, Math.round(value)));
}

function FocusPicker({ src, focus, onChange }: {
    src: string;
    focus?: BackgroundFocus;
    onChange: (focus?: BackgroundFocus) => void;
}) {
    const [size, setSize] = useState<{ width: number; height: number }>();
    const [failed, setFailed] = useState(false);
    const handleError = useCallback(() => setFailed(true), []);
    const hint = useId();

    function setFocus(x: number, y: number) {
        onChange({ x: percent(x), y: percent(y) });
    }

    if (failed) return <p role="alert" className="text-sm text-amber-200">Couldn’t load this image. Check the URL or upload a file.</p>;

    return (
        <div className="flex flex-wrap items-center gap-3">
            <div className="flex min-w-0 flex-[1.4_1_13rem] justify-center rounded-md bg-slate-950">
                <button type="button" disabled={!size || !!focus?.zoom} aria-describedby={hint}
                    aria-label={focus?.zoom ? 'Original image' : focus ? `Focal point at ${focus.x}% across, ${focus.y}% down` : 'Set focal point'}
                    className="relative block max-w-full cursor-crosshair focus-visible:outline-2 focus-visible:outline-amber-300 disabled:cursor-default"
                    style={{ width: size && 164 * size.width / size.height }}
                    onClick={event => {
                        if (!event.detail) return setFocus(50, 50);
                        const box = event.currentTarget.getBoundingClientRect();
                        setFocus(100 * (event.clientX - box.left) / box.width, 100 * (event.clientY - box.top) / box.height);
                    }}
                    onKeyDown={event => {
                        const { key } = event;
                        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
                        event.preventDefault();
                        const step = event.shiftKey ? 5 : 1;
                        setFocus((focus?.x ?? 50) + (key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0),
                            (focus?.y ?? 50) + (key === 'ArrowDown' ? step : key === 'ArrowUp' ? -step : 0));
                    }}>
                    <Image alt="" src={src} width={size?.width ?? 1920} height={size?.height ?? 1080} unoptimized draggable={false}
                        className="block h-auto w-full" onError={handleError} loading="eager"
                        onLoadCapture={({ currentTarget: image }) => {
                            if (!size && image.naturalWidth && image.naturalHeight) {
                                setSize({ width: image.naturalWidth, height: image.naturalHeight });
                            }
                        }} />
                    {focus && !focus.zoom && <Crosshair aria-hidden size={26} strokeWidth={2.5} className="absolute -translate-x-1/2 -translate-y-1/2 text-amber-300 drop-shadow-[0_0_2px_black]"
                        style={{ left: focus.x + '%', top: focus.y + '%' }} />}
                </button>
            </div>
            <div className="flex-[1_1_11rem] space-y-1">
                {size ? <p className="font-semibold text-white tabular-nums">{size.width} × {size.height} px · {imageRatio(size.width, size.height)}</p>
                    : <p role="status">Loading image…</p>}
                <p id={hint} className="text-slate-300">{focus?.zoom ? 'Use Edit crop to reposition this image.' : 'Tap the monster’s face or use the arrow keys to set the focal point.'}</p>
                {focus && !focus.zoom && <button type="button" className="text-amber-200 hover:underline" onClick={() => onChange()}>Reset focus</button>}
            </div>
        </div>
    );
}

export function BackgroundImageInput({ label, image, archetype, onChange, onUploadingChange, removeLabel }: {
    label: string;
    image?: BackgroundImage;
    archetype: boolean;
    onChange: (image: BackgroundImage) => void;
    onUploadingChange: (uploading: boolean) => void;
    removeLabel?: string;
}) {
    const inputId = useId();
    const value = image?.url ?? '';
    const url = value.trim();
    const src = archetype ? getSharedArtwork(url) : url;

    function changeImage(next: string) {
        onChange(image && next.trim() === url ? { ...image, url: next } : { url: next });
    }

    return (
        <div className="space-y-3">
            <ImageUpload currentImageUrl={value} variant="background" onImageChange={changeImage}
                onUploadingChange={onUploadingChange} removeLabel={removeLabel} />
            <div>
                <label htmlFor={inputId} className="mb-1 block font-medium">{label}</label>
                <input id={inputId} type="url" value={value} onChange={event => changeImage(event.target.value)}
                    placeholder="https://…" pattern="https://.+" title="Enter an HTTPS image URL" autoComplete="off"
                    className="w-full rounded-md border border-slate-500 bg-slate-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-amber-300" />
            </div>
            {url && (url.startsWith('https://') && URL.canParse(url) && src ? (
                <FocusPicker key={src} src={src} focus={image?.focus}
                    onChange={focus => onChange(focus ? { url, focus } : { url })} />
            ) : <p className="text-amber-200">Enter a direct HTTPS image URL to preview the background.</p>)}
        </div>
    );
}
