'use client';

import { useState } from 'react';
import { ChevronDown, Crop, Image as ImageIcon, Monitor, Smartphone } from 'lucide-react';
import type { BackgroundImage, BackgroundSettings, BackgroundView, DeckArchetype, Player } from '@/types';
import { getSharedArtwork } from '@/lib/deckArtwork';
import { BackgroundImageInput } from './BackgroundImageInput';
import { BackgroundCropEditor, frameRatio } from './BackgroundCropEditor';
import { PlayerArtwork } from './PlayerArtwork';
import type { ArtworkVariant } from './ArtworkImage';

const views = [
    { id: 'card', label: 'Podium cards', size: '1920 × 1080 px (16:9)' },
    { id: 'detail', label: 'Player detail', size: '2100 × 600 px (7:2)' },
    { id: 'standings', label: 'Standings', size: '2560 × 160 px (16:1)' },
] as const;

type EditorSource =
    | { player: Pick<Player, 'decks' | 'backgroundImageUrl' | 'backgroundSettings'>; archetypes: DeckArchetype[]; archetype?: never }
    | { archetype: DeckArchetype; player?: never; archetypes?: never };

export function PlayerBackgroundEditor({ player, archetypes, archetype, onChange, onUploadingChange, disabled }: EditorSource & {
    onChange: (url: string, settings: BackgroundSettings | null) => void;
    onUploadingChange: (uploading: boolean) => void;
    disabled?: boolean;
}) {
    const [phone, setPhone] = useState(false);
    const [editing, setEditing] = useState<BackgroundView>();
    const value = player?.backgroundImageUrl ?? archetype?.bossMonsterImageUrl ?? '';
    const settings = (player ?? archetype).backgroundSettings;
    const shared = { url: value, focus: settings?.focus };

    function updateImage(image: BackgroundImage, view?: BackgroundView) {
        if (editing && (!view || editing === view)) setEditing(undefined);
        const variants = { ...settings?.variants };
        if (view) {
            if (image.url.trim()) variants[view] = image;
            else delete variants[view];
        }
        const base = view ? shared : image;
        const next: BackgroundSettings = {};
        if (base.focus) next.focus = base.focus;
        if (Object.keys(variants).length) next.variants = variants;
        onChange(base.url, next.focus || next.variants ? next : null);
    }

    function preview(variant: ArtworkVariant, rank?: string) {
        const view = variant === 'champion' || variant === 'contender' ? 'card' : variant;
        const url = (settings?.variants?.[view]?.url ?? value).trim();
        // Do not request partial URLs as local paths while the editor is typing.
        if (url && (!url.startsWith('https://') || !URL.canParse(url))) return null;
        return (
            <div className="relative overflow-hidden rounded bg-slate-950" style={{ aspectRatio: frameRatio(variant, phone) }}>
                <PlayerArtwork variant={variant} player={player ?? { decks: [], mainDeck: archetype.name }}
                    archetypes={archetypes ?? [archetype]} />
                {rank && <span className="absolute top-0 left-[5%] rounded-b bg-amber-200 px-1.5 py-1 text-xs font-bold text-slate-950">{rank}</span>}
            </div>
        );
    }

    return (
        <fieldset disabled={disabled} className="min-w-0 space-y-3 rounded-lg border border-slate-600/70 p-4 text-sm text-slate-200">
            <legend className="px-2 text-base font-semibold text-white">
                <ImageIcon className="mr-2 inline h-4 w-4 text-amber-300" aria-hidden />
                {archetype ? 'Default card background' : 'Card background'}
            </legend>
            <p className="text-slate-300">
                Start with a <strong className="text-white">1920 × 1080 px (16:9)</strong> landscape image.
                {' '}{archetype ? 'This deck’s artwork applies to players without a custom background.' : 'Leave it blank to use the primary deck’s artwork.'}
            </p>
            <BackgroundImageInput label="Shared image URL" image={shared} archetype={!!archetype}
                onChange={image => updateImage(image)} onUploadingChange={onUploadingChange} />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-600 pt-3">
                <p className="font-semibold text-white">Crop previews</p>
                <div role="group" aria-label="Preview size" className="flex rounded-md bg-slate-950 p-1">
                    {[false, true].map(mobile => {
                        const Icon = mobile ? Smartphone : Monitor;
                        return <button key={String(mobile)} type="button" aria-pressed={phone === mobile} onClick={() => setPhone(mobile)}
                            className="flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-300 aria-pressed:bg-slate-700 aria-pressed:text-amber-200">
                            <Icon size={15} aria-hidden />{mobile ? 'Phone' : 'Desktop'}
                        </button>;
                    })}
                </div>
            </div>
            <p className="text-slate-300">Crop the shared image or upload a separate one for each view. Check both phone and desktop before saving.</p>
            {views.map(({ id, label, size }) => {
                const custom = settings?.variants?.[id];
                const source = custom ?? shared;
                const url = source.url.trim();
                const src = url.startsWith('https://') && URL.canParse(url) && (archetype ? getSharedArtwork(url) : url);
                const sameImage = url === value.trim();
                const cropping = editing === id && src;
                return (
                    <div key={id} role="group" aria-label={label} className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                            <span>
                                <span className="font-semibold text-white">{label}</span>
                                <span className={`ml-2 text-xs ${custom ? 'text-amber-200' : 'text-slate-400'}`}>
                                    {custom?.focus?.zoom ? 'Cropped' : custom ? 'Custom' : value ? 'Shared' : 'Default'}
                                </span>
                                <span className="block text-xs text-slate-400">{size}</span>
                            </span>
                            {src && !cropping && <button type="button" disabled={!!editing}
                                className="flex items-center gap-1.5 rounded border border-slate-500 px-2.5 py-1.5 font-medium text-amber-200 hover:bg-slate-700 disabled:opacity-50"
                                onClick={() => setEditing(id)}>
                                <Crop size={15} aria-hidden />{custom?.focus?.zoom ? 'Edit crop' : 'Crop image'}
                            </button>}
                        </div>
                        <details className="group" hidden={!!cropping}>
                            <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-300">
                                {custom ? 'Edit image' : 'Use separate image'}
                                <ChevronDown size={16} className="group-open:rotate-180" aria-hidden />
                            </summary>
                            <div className="my-2 border-l-2 border-amber-200/50 pl-3">
                                <BackgroundImageInput label={label + ' image URL'} image={custom} archetype={!!archetype}
                                    removeLabel={value ? 'Use shared image' : 'Use default image'}
                                    onChange={image => updateImage(image, id)} onUploadingChange={onUploadingChange} />
                            </div>
                        </details>
                        {cropping ? (
                            <BackgroundCropEditor key={cropping} src={cropping} initial={source.focus}
                                resetFocus={sameImage ? shared.focus : undefined}
                                view={id} phone={phone} disabled={disabled} onCancel={() => setEditing(undefined)}
                                onApply={focus => updateImage(focus ? { url, focus } : { url: sameImage ? '' : url }, id)} />
                        ) : id === 'card' ? (
                            <div className="grid grid-cols-[1fr_1.42fr] items-center gap-2">
                                {preview('champion', '#1')}{preview('contender', '#2–3')}
                            </div>
                        ) : <div className={phone && id === 'detail' ? 'mx-auto max-w-60' : ''}>{preview(id)}</div>}
                    </div>
                );
            })}
            <p className="text-xs text-slate-400">The exact crop depends on screen size and player name length.</p>
        </fieldset>
    );
}
