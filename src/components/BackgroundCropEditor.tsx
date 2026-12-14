'use client';

import Image from 'next/image';
import { useCallback, useId, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { artworkStyle, measureCrop, panCrop, type ArtworkVariant } from '@/lib/backgroundCrop';
import type { BackgroundFocus, BackgroundView } from '@/types';

// Representative public frames at 1440px and 390px. Names and ranked frames affect height.
const frames = {
    champion: ['740 / 440', '358 / 316'],
    contender: ['510 / 213', '358 / 219'],
    detail: ['1264 / 363', '358 / 349'],
    standings: ['1262 / 76', '356 / 79'],
};

export function frameRatio(variant: ArtworkVariant, phone: boolean) {
    return frames[variant][phone ? 1 : 0];
}

type Drag = { pointerId: number; x: number; y: number; start: ReturnType<typeof measureCrop> };

export function BackgroundCropEditor({ src, initial, resetFocus, view, phone, disabled, onApply, onCancel }: {
    src: string;
    initial?: BackgroundFocus;
    resetFocus?: BackgroundFocus;
    view: BackgroundView;
    phone: boolean;
    disabled?: boolean;
    onApply: (crop?: BackgroundFocus) => void;
    onCancel: () => void;
}) {
    const [draft, setDraft] = useState(initial);
    const changed = draft !== initial;
    const [contender, setContender] = useState(false);
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const fail = useCallback(() => setFailed(true), []);
    const variant = view === 'card' ? (contender ? 'contender' : 'champion') : view;
    const image = useRef<HTMLImageElement>(null);
    const drag = useRef<Drag | null>(null);
    const hint = useId();
    const locked = disabled || !ready || failed;

    function measure() {
        const el = image.current!;
        // Measure the unscaled frame, retaining fractional pixels on thin standings rows.
        const { width, height } = el.parentElement!.getBoundingClientRect();
        return measureCrop(variant, draft, width, height, el.naturalWidth / el.naturalHeight);
    }

    return (
        <div className="space-y-3 rounded-md border border-amber-200/50 bg-slate-900 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p id={hint} className="text-xs text-slate-300">Drag or use the arrow keys to move the image. Zoom in to move it further.</p>
                {view === 'card' && <div role="group" aria-label="Card preview" className="flex rounded bg-slate-950 p-1">
                    {[false, true].map(second => <button key={String(second)} type="button" aria-pressed={second === contender}
                        className="rounded px-2 py-1 text-xs aria-pressed:bg-slate-700 aria-pressed:text-amber-200"
                        onClick={() => { drag.current = null; setContender(second); }}>{second ? '#2–3' : '#1'}</button>)}
                </div>}
            </div>
            {failed ? <p role="alert" className="text-amber-200">Couldn’t load the image. Check the URL or upload a file.</p> : (
                <div role="group" tabIndex={locked ? -1 : 0} aria-label="Position image" aria-describedby={hint}
                    className={`flex min-h-16 items-center justify-center rounded bg-slate-950 select-none focus-visible:outline-2 focus-visible:outline-amber-300 ${locked ? '' : 'touch-none cursor-grab active:cursor-grabbing'}`}
                    onPointerDown={event => {
                        if (locked || !event.isPrimary || event.button !== 0) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, start: measure() };
                    }}
                    onPointerMove={event => {
                        const move = drag.current;
                        if (locked || !move || move.pointerId !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                        setDraft(panCrop(move.start, event.clientX - move.x, event.clientY - move.y));
                    }}
                    onLostPointerCapture={() => { drag.current = null; }}
                    onKeyDown={event => {
                        if (locked || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
                        event.preventDefault();
                        drag.current = null;
                        const start = measure();
                        const step = event.shiftKey ? 0.05 : 0.01;
                        setDraft(panCrop(start,
                            start.overflowX * step * (event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0),
                            start.overflowY * step * (event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0)));
                    }}>
                    <span className={`pointer-events-none relative block w-full overflow-hidden rounded ring-1 ring-amber-200/80 [container-type:size] ${phone && view !== 'standings' ? 'max-w-72' : ''}`}
                        style={{ aspectRatio: frameRatio(variant, phone) }}>
                        <Image ref={image} src={src} alt="" fill unoptimized draggable={false} loading="eager"
                            className="duel-artwork" data-variant={variant} style={artworkStyle(variant, draft)}
                            onLoad={() => setReady(true)} onError={fail} />
                    </span>
                </div>
            )}
            <label className="flex items-center gap-3 text-xs font-medium">
                Zoom
                <input type="range" min="100" max="300" value={draft?.zoom ?? 100} disabled={locked}
                    ref={input => input?.setCustomValidity(changed ? 'Apply or cancel this crop before saving.' : '')}
                    aria-valuetext={`${draft?.zoom ?? 100}%`} className="min-w-0 flex-1 accent-amber-300"
                    onChange={event => {
                        drag.current = null;
                        setDraft({ ...measure().crop, zoom: event.target.valueAsNumber });
                    }} />
                <span aria-hidden className="w-10 text-right tabular-nums">{draft?.zoom ?? 100}%</span>
            </label>
            <div className="flex flex-wrap items-center justify-end gap-3 text-sm font-medium">
                <button type="button" className="mr-auto flex items-center gap-1 text-slate-300 hover:text-white"
                    onClick={() => { drag.current = null; setDraft(resetFocus); }}><RotateCcw size={14} aria-hidden /> Reset</button>
                <button type="button" className="py-1.5 hover:underline" onClick={onCancel}>Cancel</button>
                <button type="button" disabled={locked} className="rounded bg-amber-200 px-3 py-1.5 text-slate-950 hover:bg-amber-100 disabled:opacity-50"
                    onClick={() => changed ? onApply(draft?.zoom ? draft : undefined) : onCancel()}>Apply crop</button>
            </div>
        </div>
    );
}
