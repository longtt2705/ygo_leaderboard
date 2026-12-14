'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Save, Users } from 'lucide-react';
import { AdminLogin } from '@/components/auth/AdminLogin';
import { DeckRosterEditor, useDeckArchetypes } from '@/components/DeckRosterEditor';
import { ImageUpload } from '@/components/ImageUpload';
import { PlayerBackgroundEditor } from '@/components/PlayerBackgroundEditor';
import { PublicHeader } from '@/components/PublicHeader';
import { useAuth } from '@/contexts/AuthContext';
import { getPlayerDecks } from '@/lib/decks';
import { createPlayerProfile, getAllLocals, getPlayerByUserId, playerSaveError, updateMyPlayerProfile } from '@/lib/firebaseService';
import type { Local, Player } from '@/types';

function profileFields(player: Player | null, displayName: string) {
    return {
        name: player?.name ?? displayName,
        avatar: player?.avatar ?? '',
        decks: player ? getPlayerDecks(player) : [],
        backgroundImageUrl: player?.backgroundImageUrl ?? '',
        backgroundSettings: player?.backgroundSettings ?? null,
        locals: player?.locals ?? [],
    };
}

export default function ProfilePage() {
    const { currentUser } = useAuth();
    if (!currentUser) return <AdminLogin />;
    return <AccountProfile key={currentUser.uid} uid={currentUser.uid} displayName={currentUser.displayName || ''} />;
}

function AccountProfile({ uid, displayName }: { uid: string; displayName: string }) {
    const { isAdmin } = useAuth();
    const [player, setPlayer] = useState<Player | null>(null);
    const [form, setForm] = useState(() => profileFields(null, displayName));
    const [locals, setLocals] = useState<Local[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const [creating, setCreating] = useState(false);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    useEffect(() => {
        let active = true;
        setLoading(true);
        setLoadError('');
        Promise.all([getPlayerByUserId(uid), getAllLocals()])
            .then(([linkedPlayer, locations]) => {
                if (!active) return;
                setPlayer(linkedPlayer);
                setForm(profileFields(linkedPlayer, displayName));
                setLocals(locations);
            })
            .catch(reason => {
                if (active) setLoadError(reason instanceof Error ? reason.message : 'Could not load your profile.');
            })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [uid, displayName, attempt]);

    async function save(event: React.FormEvent) {
        event.preventDefault();
        if (saving || uploading) return;
        setSaving(true);
        setError('');
        setSuccess('');
        try {
            if (player) {
                await updateMyPlayerProfile(player, form);
            } else {
                await createPlayerProfile(uid, form);
            }
            // Another tab may have completed the registration first. Show the stored profile.
            const persisted = await getPlayerByUserId(uid);
            if (!persisted) throw new Error('Could not reload your profile. Please try again.');
            setPlayer(persisted);
            setForm(profileFields(persisted, displayName));
            setCreating(false);
            setSuccess(player ? 'Profile updated.' : 'Your player profile is ready.');
        } catch (reason) {
            setError(playerSaveError(reason));
        } finally {
            setSaving(false);
        }
    }

    const editing = !loading && !loadError && (player || creating);
    const archetypes = useDeckArchetypes(!!editing);
    return (
        <div className="duel-page">
            <PublicHeader />
            <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-8 sm:py-12">
                <h1 className="duel-heading mb-6 text-3xl sm:text-4xl">
                    {editing ? player ? 'Edit profile' : 'Create your player profile' : 'My profile'}
                </h1>
                {loading && <p role="status" className="duel-muted">Loading your player profile…</p>}
                {loadError && (
                    <div className="duel-panel space-y-3 rounded-md p-5">
                        <p role="alert">Could not open your player profile. {loadError}</p>
                        <button className="duel-state-button" type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button>
                        {isAdmin && <Link href="/admin/players" className="inline-block text-amber-200 underline">Manage players</Link>}
                    </div>
                )}
                {!loading && !loadError && !player && !creating && (
                    <div className="duel-panel space-y-5 border-l-2 border-l-amber-300 p-5 sm:p-7">
                        <p className="text-slate-200">Your account has no linked player.</p>
                        {isAdmin && <Link href="/admin/players" className="inline-flex items-center gap-2 rounded bg-amber-200 px-4 py-2 font-semibold text-slate-950">
                            <Users size={17} aria-hidden="true" />Manage existing players
                        </Link>}
                        <details className="border-t border-slate-600 pt-4 text-sm text-slate-200">
                            <summary className="cursor-pointer font-medium">Link my existing duelist to this account</summary>
                            <p className="mt-3">Send your player’s public profile link and this account ID to your league organizer. A Firebase project administrator can verify the association and link the existing record.</p>
                            <p className="mt-2">Account ID <code className="select-all break-all rounded bg-slate-900 px-2 py-1">{uid}</code></p>
                            <button className="mt-3 text-amber-200 underline" type="button" onClick={() => setAttempt(value => value + 1)}>Check for a linked profile</button>
                        </details>
                        <div className="border-t border-slate-600 pt-4">
                            <p className="text-sm text-slate-300">Joining the leaderboard as a new duelist?</p>
                            <button type="button" onClick={() => setCreating(true)} className="mt-2 inline-flex items-center gap-1 font-medium text-amber-200">
                                Create my player profile <ChevronRight size={16} aria-hidden="true" />
                            </button>
                        </div>
                    </div>
                )}
                {editing && (
                    <form onSubmit={save} className="duel-panel space-y-5 rounded-md p-4 sm:p-7">
                        {player && <Link className="inline-block text-sm text-amber-200 underline" href={'/player/' + player.id}>View public profile</Link>}
                        {error && <p role="alert" className="text-red-300">{error}</p>}
                        {success && <p role="status" className="text-emerald-300">{success}</p>}
                        <div>
                            <label htmlFor="display-name" className="mb-2 block font-medium">Display name</label>
                            <input id="display-name" type="text" required value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}
                                className="w-full rounded-md border border-slate-500 bg-slate-900 px-3 py-2 text-white" />
                        </div>
                        <DeckRosterEditor archetypes={archetypes} decks={form.decks} disabled={saving} onChange={decks => setForm(prev => ({ ...prev, decks }))} />
                        <fieldset disabled={saving} className="space-y-2">
                            <legend className="mb-1 font-medium">Profile picture</legend>
                            <ImageUpload currentImageUrl={form.avatar} onImageChange={avatar => setForm(prev => ({ ...prev, avatar }))}
                                onUploadingChange={setUploading} disabled={saving || uploading} />
                        </fieldset>
                        <PlayerBackgroundEditor player={form} archetypes={archetypes}
                            disabled={saving || uploading} onUploadingChange={setUploading}
                            onChange={(backgroundImageUrl, backgroundSettings) => setForm(prev => ({ ...prev, backgroundImageUrl, backgroundSettings }))} />
                        {locals.length > 0 && (
                            <fieldset disabled={saving}>
                                <legend className="mb-2 font-medium">Local tournaments</legend>
                                <div className="flex flex-wrap gap-x-4 gap-y-2">
                                    {locals.map(local => (
                                        <label key={local.id} className="flex items-center gap-2 text-sm">
                                            <input type="checkbox" checked={form.locals.includes(local.id)}
                                                onChange={event => {
                                                    const checked = event.target.checked;
                                                    setForm(prev => ({ ...prev, locals: checked ? [...prev.locals, local.id] : prev.locals.filter(id => id !== local.id) }));
                                                }} className="accent-amber-300" />
                                            {local.name}
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                        )}
                        <div className="flex flex-wrap items-center gap-4">
                            <button type="submit" disabled={saving || uploading} className="inline-flex items-center gap-2 rounded bg-amber-200 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">
                                <Save size={16} aria-hidden="true" />{saving ? 'Saving…' : player ? 'Save changes' : 'Create profile'}
                            </button>
                            {creating && <button type="button" disabled={saving || uploading} onClick={() => { setCreating(false); setError(''); }}>Cancel</button>}
                        </div>
                    </form>
                )}
            </main>
        </div>
    );
}
