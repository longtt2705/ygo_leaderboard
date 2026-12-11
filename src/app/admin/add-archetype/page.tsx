'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Layers3 } from 'lucide-react';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { ArchetypePicker } from '@/components/ArchetypePicker';
import seed from '@/data/archetypes.json';
import { ImageUpload } from '@/components/ImageUpload';
import { createDeckArchetype, getAllDeckArchetypes, updateDeckArchetype } from '@/lib/firebaseService';
import type { DeckArchetype } from '@/types';

const fieldClass = 'mt-1 block w-full rounded-md border border-slate-500 bg-slate-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-amber-300';
const buttonClass = 'rounded-md bg-amber-300 px-4 py-2 font-medium text-slate-950 hover:bg-amber-200 disabled:opacity-50';
const nameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();

export default function ArchetypePage() {
    return <ProtectedRoute><ArchetypeManager /></ProtectedRoute>;
}

function ArchetypeManager() {
    const [entries, setEntries] = useState<DeckArchetype[]>([]);
    const [catalog, setCatalog] = useState<string[]>(seed);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    const [query, setQuery] = useState('');
    const [draft, setDraft] = useState<DeckArchetype | null>(null);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        setLoadFailed(false);
        getAllDeckArchetypes()
            .then(data => { if (!controller.signal.aborted) setEntries(data); })
            .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); })
            .finally(() => { if (!controller.signal.aborted) setLoading(false); });
        fetch('/api/archetypes', { signal: controller.signal })
            .then(async response => {
                if (response.ok && !controller.signal.aborted) {
                    const names: string[] = await response.json();
                    if (!controller.signal.aborted) setCatalog(names);
                }
            })
            .catch(() => {}); // Local and manually entered names still work.
        return () => controller.abort();
    }, [retry]);

    const names = new Map(catalog.map(name => [nameKey(name), name]));
    for (const entry of entries) names.set(nameKey(entry.name), entry.name);
    const busy = saving || uploading;

    function openArchetype(event: FormEvent) {
        event.preventDefault();
        if (!query.trim() || busy) return;
        const key = nameKey(query);
        const existing = entries.find(entry => nameKey(entry.name) === key);
        const name = existing?.name || names.get(key) || query.trim();
        setQuery(name);
        setDraft(existing ?? { id: '', name });
        setError('');
        setSuccess('');
    }

    async function saveArchetype(event: FormEvent) {
        event.preventDefault();
        if (!draft || busy) return;
        setSaving(true);
        setError('');
        setSuccess('');
        const data = {
            name: draft.name,
            description: (draft.description || '').trim(),
            imageUrl: (draft.imageUrl || '').trim(),
            bossMonsterImageUrl: (draft.bossMonsterImageUrl || '').trim(),
        };
        try {
            let id = draft.id;
            if (id) await updateDeckArchetype(id, data);
            else id = await createDeckArchetype(data);
            const saved = { ...data, id };
            setEntries(current => [...current.filter(entry => entry.id !== id), saved]);
            setDraft(saved);
            setSuccess(`Saved ${data.name}.`);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save the archetype. Try again.');
        } finally {
            setSaving(false);
        }
    }

    return (
        <main className="mx-auto min-h-screen max-w-3xl space-y-7 px-4 py-8 text-slate-100 sm:px-8">
            <Link href="/admin" className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white">
                <ArrowLeft size={16} aria-hidden="true" /> Admin dashboard
            </Link>
            <h1 className="flex items-center gap-3 text-3xl font-semibold"><Layers3 className="text-amber-300" aria-hidden="true" />Deck archetypes</h1>
            <form onSubmit={openArchetype} className="rounded-xl border border-slate-600 bg-slate-800/70 p-5">
                <label htmlFor="archetype-name" className="font-medium">Find or create an archetype</label>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                    <div className="min-w-0 basis-full sm:min-w-36 sm:flex-1">
                        <ArchetypePicker id="archetype-name" names={[...names.values()].sort((a, b) => a.localeCompare(b))}
                            value={query} onChange={setQuery} placeholder="Search or enter an archetype name"
                            disabled={loading || loadFailed || busy} />
                    </div>
                    <button type="submit" className={buttonClass} disabled={!query.trim() || loading || loadFailed || busy}>Open archetype</button>
                </div>
                {loading && <p role="status" className="mt-2 text-sm text-slate-300">Loading archetypes…</p>}
                {loadFailed && <p role="alert" className="mt-2 text-sm text-red-300">Could not load saved archetypes. <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
            </form>

            {draft && (
                <form onSubmit={saveArchetype} className="space-y-5 rounded-xl border border-slate-600 bg-slate-800/70 p-5">
                    <h2 className="text-2xl font-semibold">{draft.name}</h2>
                    <div>
                        <label htmlFor="description">Description</label>
                        <textarea id="description" rows={2} className={fieldClass} value={draft.description || ''} disabled={busy}
                            onChange={event => setDraft({ ...draft, description: event.target.value })} />
                    </div>
                    <div>
                        <label htmlFor="archetype-image">Archetype image URL</label>
                        <input id="archetype-image" className={fieldClass} type="url" pattern="https://.+" title="Enter an HTTPS image URL"
                            value={draft.imageUrl || ''} disabled={busy} onChange={event => setDraft({ ...draft, imageUrl: event.target.value })} />
                    </div>
                    <fieldset className="space-y-3 rounded-lg border border-slate-600 p-4">
                        <legend className="px-2 font-semibold">Default card background</legend>
                        <p className="text-sm text-slate-300">Used on player cards and profiles when this is their primary deck.</p>
                        <ImageUpload key={draft.name} currentImageUrl={draft.bossMonsterImageUrl} variant="background"
                            disabled={saving} onUploadingChange={setUploading}
                            onImageChange={url => setDraft(current => current && { ...current, bossMonsterImageUrl: url })} />
                        <label className="block" htmlFor="background-url">Background image URL
                            <input id="background-url" className={fieldClass} type="url" pattern="https://.+" title="Enter an HTTPS image URL"
                                value={draft.bossMonsterImageUrl || ''} disabled={busy}
                                onChange={event => setDraft({ ...draft, bossMonsterImageUrl: event.target.value })} />
                        </label>
                    </fieldset>
                    {error && <p role="alert" className="text-red-300">{error}</p>}
                    {success && <p role="status" className="text-emerald-300">{success}</p>}
                    <button type="submit" className={buttonClass} disabled={busy}>{saving ? 'Saving…' : 'Save archetype'}</button>
                </form>
            )}
        </main>
    );
}
