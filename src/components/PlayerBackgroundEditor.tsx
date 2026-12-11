'use client';

import { useId } from 'react';
import { ImageUpload } from '@/components/ImageUpload';

export function PlayerBackgroundEditor({ value, onChange, onUploadingChange, disabled }: {
    value: string;
    onChange: (url: string) => void;
    onUploadingChange: (uploading: boolean) => void;
    disabled?: boolean;
}) {
    const inputId = useId();
    return (
        <fieldset disabled={disabled} className="space-y-3 rounded-lg border border-slate-600/70 p-4">
            <legend className="px-2 font-semibold text-white">Card background</legend>
            <p className="text-sm text-slate-300">Your leaderboard card and player profile use your primary deck’s artwork when available. Upload an image or enter a URL to choose your own background.</p>
            <ImageUpload currentImageUrl={value} variant="background" onImageChange={onChange} onUploadingChange={onUploadingChange} />
            <div>
                <label htmlFor={inputId} className="mb-1 block text-sm font-medium text-slate-200">Image URL</label>
                <input id={inputId} type="url" value={value} onChange={event => onChange(event.target.value)}
                    placeholder="https://…" pattern="https://.+" title="Enter an HTTPS image URL" autoComplete="off"
                    className="w-full rounded-md border border-slate-500 bg-slate-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-amber-300" />
            </div>
        </fieldset>
    );
}
